/**
 * Runs the Cake orders to Pastry Orders cross-check (rules in cross-check.ts)
 * after each Cake orders import, on the cron /api/cron/cake-orders. It only
 * adds lines and writes the flag on a line; it never deletes, never touches
 * staff fields, and sends no pushes: the card shows NEW and Needs attention,
 * and since Cake orders retired (4 Dec 2026) a missed order reaches staff
 * through Pastry Orders' own 6:30am and 2pm pushes and the Shifts feed.
 */

import { db } from "@/lib/db"
import type { PastryOrder } from "@/generated/prisma/client"
import { brisbaneDay, brisbaneIso, logId, type PastryLine } from "./shared"
import { CHECK_BY, crossCheck, type CakeIn } from "./cross-check"

export interface CrossCheckReport {
  checked: number
  added: number
  flagged: number
  details: string[]
}

function toLine(o: PastryOrder): PastryLine {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { createdAt, ...rest } = o
  return rest
}

export async function crossCheckCakeOrders(opts: { dryRun?: boolean; now?: Date } = {}): Promise<CrossCheckReport> {
  const now = opts.now ?? new Date()
  const today = brisbaneDay(now)
  const rows = await db.cakeOrder.findMany({
    where: {
      status: { notIn: ["CANCELLED", "COLLECTED"] },
      OR: [{ pickupDate: null }, { pickupDate: { gte: new Date(`${today}T00:00:00.000Z`) } }],
    },
  })
  const cakes: CakeIn[] = rows.map((r) => ({
    id: r.id,
    venue: r.venue,
    pickupDate: r.pickupDate ? r.pickupDate.toISOString().slice(0, 10) : null,
    pickupTime: r.pickupTime,
    customerName: r.customerName,
    customerEmail: r.customerEmail,
    customerPhone: r.customerPhone,
    product: r.product,
    details: r.details,
    quantity: r.quantity,
    message: r.message,
    dietary: r.dietary,
    notes: r.notes,
    paid: r.paid,
    source: r.source,
    orderRef: r.orderRef,
    sourceRef: r.sourceRef,
    checkNote: r.checkNote,
    status: r.status,
    orderedAt: r.orderedAt.toISOString(),
  }))
  const report: CrossCheckReport = { checked: cakes.length, added: 0, flagged: 0, details: [] }
  if (!cakes.length) return report

  const refs = [...new Set(cakes.map((c) => c.orderRef).filter((r): r is string => !!r))]
  const ids = cakes.flatMap((c) => [c.sourceRef, `CO-${c.id}`]).filter((r): r is string => !!r)
  const lines = (
    await db.pastryOrder.findMany({
      where: { OR: [{ date: "" }, { date: { gte: today } }, { order: { in: refs } }, { id: { in: ids } }] },
    })
  ).map(toLine)

  const actions = crossCheck(cakes, lines, now)
  if (!actions.length) return report

  // One log line per order and wording: a flag the scan wiped and the check put back is not logged twice.
  const said = new Set(
    (
      await db.pastryLog.findMany({
        where: { by: CHECK_BY, order: { in: [...new Set(actions.map((a) => (a.kind === "add" ? a.line.order : a.order)))] } },
        select: { order: true, action: true, detail: true },
      })
    ).map((e) => `${e.order}|${e.action}|${e.detail}`)
  )
  let tick = 0
  const log = async (order: string, customer: string, action: string, detail: string) => {
    if (said.has(`${order}|${action}|${detail}`)) return
    said.add(`${order}|${action}|${detail}`)
    const at = new Date(now.getTime() + tick++)
    await db.pastryLog
      .create({ data: { id: logId(at.getTime(), order), at: brisbaneIso(at), order, customer, action, detail, by: CHECK_BY, byId: "" } })
      .catch(() => undefined)
  }

  for (const a of actions) {
    if (a.kind === "add") {
      report.details.push(`${a.line.order}: ${opts.dryRun ? "would add" : "added"} ${a.line.id}, flagged`)
      if (opts.dryRun) {
        report.added++
        continue
      }
      // An id someone else just made (the scan, a second run) is left alone.
      const made = await db.pastryOrder.create({ data: a.line }).then(
        () => true,
        () => false
      )
      if (!made) continue
      report.added++
      await log(a.line.order, a.line.customer, "Added", a.detail)
      await log(a.line.order, a.line.customer, "Flagged", a.line.flag)
    } else {
      report.details.push(`${a.order}: ${opts.dryRun ? "would flag" : "flagged"} ${a.id} (${a.detail})`)
      if (opts.dryRun) {
        report.flagged++
        continue
      }
      // Only while the flag is still open: a resolve that lands mid-run wins.
      const r = await db.pastryOrder.updateMany({
        where: { id: a.id, flagResolved: false },
        data: { flag: a.flag, flagKind: a.flagKind, updatedAt: brisbaneIso(now) },
      })
      if (!r.count) continue
      report.flagged++
      await log(a.order, a.customer, "Flagged", a.detail)
    }
  }
  return report
}
