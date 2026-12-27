/**
 * Set lunch and set brunch desserts into Pastry Orders (Shawna, 26 Dec
 * 2026): every guest on a set menu booked in Now Book It gets one normal
 * size assorted pastry, so each booking is one line, qty = guests, on its
 * day and venue. Rules in src/lib/set-menus/rules.ts; this is the database
 * side, run after each Cake orders import on the cron /api/cron/cake-orders
 * (every 10 minutes; Now Book It's bookings land once a morning).
 *
 * Like the Cake orders check it only adds lines and changes its own lines'
 * fields; it never deletes, never touches staff fields, and sends no pushes
 * of its own: the line shows NEW, counts in the to-make totals and the
 * 6:30am list, and never reaches Tarte Shifts as a cake pickup (the booking
 * itself is in Shifts as a set menu).
 */

import { db } from "@/lib/db"
import type { PastryOrder } from "@/generated/prisma/client"
import { readBookingsByRef, readSetMenuBookings } from "@/lib/set-menus/data"
import { SET_MENU_BY, SET_MENU_ORDER_PREFIX, planSetMenuLines } from "@/lib/set-menus/rules"
import { addDays, brisbaneDay, brisbaneIso, logId, type PastryLine } from "./shared"

/** How far ahead bookings are brought in. */
export const SET_MENU_AHEAD_DAYS = 45

export interface SetMenuSyncReport {
  bookings: number
  added: number
  updated: number
  cancelled: number
  details: string[]
}

function toLine(o: PastryOrder): PastryLine {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { createdAt, ...rest } = o
  return rest
}

export async function syncSetMenuPastry(opts: { dryRun?: boolean; now?: Date } = {}): Promise<SetMenuSyncReport> {
  const now = opts.now ?? new Date()
  const today = brisbaneDay(now)
  const nowIso = brisbaneIso(now)
  const found = await readSetMenuBookings(today, addDays(today, SET_MENU_AHEAD_DAYS))
  // Our own lines still to come: their bookings are read too, so one that was
  // moved, or no longer says set lunch, updates or cancels the line.
  const mine = (await db.pastryOrder.findMany({ where: { order: { startsWith: SET_MENU_ORDER_PREFIX }, date: { gte: today } } })).map(toLine)
  const have = new Set(found.map((r) => r.ref))
  const missing = [...new Set(mine.map((l) => l.order.slice(SET_MENU_ORDER_PREFIX.length)).filter((ref) => ref && !have.has(ref)))]
  const rows = [...found, ...(await readBookingsByRef(missing))]
  const report: SetMenuSyncReport = { bookings: found.length, added: 0, updated: 0, cancelled: 0, details: [] }
  if (!rows.length) return report

  const refs = [...new Set(rows.map((r) => r.ref))]
  const scan = await db.pastryOrder.findMany({ where: { order: { in: refs.map((r) => `NBI-${r}`) } }, select: { order: true } })
  const actions = planSetMenuLines(rows, mine, new Set(scan.map((s) => s.order)), today, nowIso)
  if (!actions.length) return report

  let tick = 0
  const log = async (order: string, customer: string, action: string, detail: string) => {
    const at = new Date(now.getTime() + tick++)
    await db.pastryLog
      .create({ data: { id: logId(at.getTime(), order), at: brisbaneIso(at), order, customer, action, detail, by: SET_MENU_BY, byId: "" } })
      .catch(() => undefined)
  }

  for (const a of actions) {
    if (a.kind === "add") {
      report.details.push(`${a.line.order}: ${opts.dryRun ? "would add" : "added"} ${a.line.qty} on ${a.line.date}`)
      if (opts.dryRun) {
        report.added++
        continue
      }
      // An id a second run just made is left alone.
      const made = await db.pastryOrder.create({ data: a.line }).then(
        () => true,
        () => false
      )
      if (!made) continue
      report.added++
      await log(a.line.order, a.line.customer, "Added", a.detail)
      continue
    }
    report.details.push(`${a.order}: ${opts.dryRun ? "would update" : "updated"} (${a.detail})`)
    if (opts.dryRun) {
      if (a.cancelled) report.cancelled++
      else report.updated++
      continue
    }
    // Only while staff have not taken the line out themselves in the meantime.
    const r = await db.pastryOrder.updateMany({ where: { id: a.id, staffStatus: "", NOT: { source: "Manual" } }, data: a.patch })
    if (!r.count) continue
    if (a.cancelled) report.cancelled++
    else report.updated++
    await log(a.order, a.customer, a.cancelled ? "Cancelled" : a.restored ? "Restored" : "Changed", a.detail)
  }
  return report
}
