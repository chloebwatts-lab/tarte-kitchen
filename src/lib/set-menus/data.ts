/**
 * Reads the Now Book It bookings that may be set lunches or brunches from
 * inbox_nbi_bookings (written by Tarte Inbox from the Daily Summary email,
 * same database, not in the Prisma schema). Read only. Never returns the
 * email or phone columns: the email is only compared as a hash with the
 * hello@ replies (./mail.ts). The SQL only narrows the rows; the rules are
 * in ./rules.ts and ./mail.ts.
 */

import { db } from "@/lib/db"
import { Prisma } from "@/generated/prisma/client"
import { addDays } from "@/lib/pastry-orders/shared"
import { bookedAgain } from "@/lib/fn/match"
import { standingInvoices, validDay } from "@/lib/fn/shared"
import { cancelThreads, matchNbi, resolveMailSetMenu, withTaskSetMenus, type CancelledBooking } from "./mail"
import { readMailStore } from "./mail-run"
import { mergeSetMenus, type NbiBookingIn, type SetMenuBooking } from "./rules"

interface Row {
  booking_ref: string
  booking_date: string
  booking_time: string
  service: string
  pax: number | string
  first_name: string | null
  last_name: string | null
  notes: string | null
  tags: string | null
  status: string
  seat_location: string | null
}

/** Bookings dated from..to (Brisbane days) that mention a set lunch or brunch anywhere. Empty when the table is missing. */
export async function readSetMenuBookings(from: string, to: string): Promise<NbiBookingIn[]> {
  let rows: Row[]
  try {
    rows = await db.$queryRaw<Row[]>(Prisma.sql`
      SELECT booking_ref, booking_date::text AS booking_date, booking_time::text AS booking_time, service, pax,
             first_name, last_name, notes, tags, status, seat_location
        FROM inbox_nbi_bookings
       WHERE booking_date BETWEEN ${from}::date AND ${to}::date
         AND (coalesce(notes, '') || ' ' || coalesce(tags, '') || ' ' || coalesce(service, '')) ~* '(set[[:space:]-]*(lunch|brunch))|((lunch|brunch)[[:space:]]+set)'
       ORDER BY booking_date, booking_time`)
  } catch (e) {
    // Tarte Inbox not installed here: no bookings, not an error.
    if (String(e).includes("inbox_nbi_bookings")) return []
    throw e
  }
  return rows.map(toBooking)
}

function toBooking(r: Row): NbiBookingIn {
  return {
    ref: String(r.booking_ref),
    date: r.booking_date,
    time: r.booking_time,
    service: r.service ?? "",
    pax: Number(r.pax) || 0,
    firstName: r.first_name,
    lastName: r.last_name,
    notes: r.notes,
    tags: r.tags,
    status: r.status ?? "",
    seat: r.seat_location,
  }
}

/** These bookings by reference, whatever they say now (a set menu line whose booking changed). */
export async function readBookingsByRef(refs: readonly string[]): Promise<NbiBookingIn[]> {
  if (!refs.length) return []
  let rows: Row[]
  try {
    rows = await db.$queryRaw<Row[]>(Prisma.sql`
      SELECT booking_ref, booking_date::text AS booking_date, booking_time::text AS booking_time, service, pax,
             first_name, last_name, notes, tags, status, seat_location
        FROM inbox_nbi_bookings
       WHERE booking_ref IN (${Prisma.join([...refs])})`)
  } catch (e) {
    if (String(e).includes("inbox_nbi_bookings")) return []
    throw e
  }
  return rows.map(toBooking)
}

/**
 * Every set menu booking for these days: Now Book It bookings whose notes
 * say so, and the hello@ replies that booked one (all of those kept, so a
 * line whose booking moved is still found), each matched to its Now Book It
 * booking where there is one.
 */
export async function loadSetMenuBookings(from: string, to: string): Promise<SetMenuBooking[]> {
  const [notes, store, tasks, cancelled] = await Promise.all([readSetMenuBookings(from, to), readMailStore(), readSetMenuTasks(), readCancelledThreads()])
  const { recs } = cancelThreads(withTaskSetMenus(Object.values(store.threads), tasks), cancelled)
  if (!recs.length) return mergeSetMenus(notes, [])
  const dates = recs.map((r) => r.date).sort()
  const lo = addDays(dates[0], -7)
  const hi = addDays(dates[dates.length - 1], 7)
  const hashes = [...new Set(recs.map((r) => r.emailHash).filter((h): h is string => !!h))]
  let rows: (Row & { email_hash: string | null })[] = []
  try {
    rows = await db.$queryRaw<(Row & { email_hash: string | null })[]>(Prisma.sql`
      SELECT booking_ref, booking_date::text AS booking_date, booking_time::text AS booking_time, service, pax,
             first_name, last_name, notes, tags, status, seat_location,
             CASE WHEN email IS NULL OR email = '' THEN NULL ELSE encode(sha256(convert_to(lower(trim(email)), 'UTF8')), 'hex') END AS email_hash
        FROM inbox_nbi_bookings
       WHERE booking_date BETWEEN ${lo}::date AND ${hi}::date
         AND (booking_date::text IN (${Prisma.join([...new Set(dates)])})
              OR encode(sha256(convert_to(lower(trim(coalesce(email, ''))), 'UTF8')), 'hex') IN (${Prisma.join(hashes.length ? hashes : ["-"])}))`)
  } catch (e) {
    if (!String(e).includes("inbox_nbi_bookings")) throw e
  }
  const nbi = rows.map((r) => ({ ...toBooking(r), emailHash: r.email_hash }))
  return mergeSetMenus(notes, recs.map((r) => ({ ...resolveMailSetMenu(r, matchNbi(r, nbi)), sentAt: r.sentAt })))
}

/** Set menus kept on although something on their email thread was cancelled, and any taken off with a to-do still open: for the Functions daily check. */
export async function readSetMenuDoubts(from: string): Promise<{ thread: string; date: string; name: string; menu: string; why: string; on: boolean }[]> {
  const [store, tasks, cancelled] = await Promise.all([readMailStore(), readSetMenuTasks(), readCancelledThreads()])
  return cancelThreads(withTaskSetMenus(Object.values(store.threads), tasks), cancelled)
    .unsure.filter((u) => u.rec.date >= from)
    .map((u) => ({ thread: u.rec.thread, date: u.rec.date, name: u.rec.name, menu: u.rec.menu, why: u.why, on: u.on }))
}

/**
 * hello@ threads whose booking is off: cancelled in Tarte Inbox (the Cancel
 * Function label), or its function cancelled in Functions by a person. The
 * inbox's to-do for the booking stays on the thread after that, so without this
 * a cancelled set brunch kept showing (10 Jan 2027). A deposit invoice newer than the
 * cancel means it was booked again (`again`): that one is not off.
 */
async function readCancelledThreads(): Promise<CancelledBooking[]> {
  const out: CancelledBooking[] = []
  const numbers = new Map<string, string[]>()
  try {
    const rows = await db.$queryRaw<{ thread_id: string; id: bigint; kind: string | null; number: string | null; day: string | null; at: Date | null; off: boolean }[]>(Prisma.sql`
      SELECT thread_id, id, kind, invoice_number AS number, editable->>'event_date' AS day, cancelled_at AS at, cancelled_at IS NOT NULL AS off FROM inbox_invoices WHERE thread_id <> '' AND invoice_number <> 'PENDING'
      UNION ALL
      SELECT b.thread_id, b.id, NULL, NULL, b.event_date::date::text, NULL, true FROM inbox_bookings b
       WHERE b.state = 'cancelled' AND b.id = (SELECT max(id) FROM inbox_bookings x WHERE x.thread_id = b.thread_id)`)
    for (const r of rows) if (r.number && r.kind === "standard") numbers.set(r.thread_id, [...(numbers.get(r.thread_id) ?? []), r.number])
    const dated = new Set(rows.filter((r) => r.off && r.at && validDay(r.day)).map((r) => r.thread_id))
    for (const r of rows) {
      if (!r.off) continue
      // The booking's own mark has no day or time: only worth saying when no cancelled invoice gives them.
      if (!r.number && dated.has(r.thread_id)) continue
      const { again } = standingInvoices(rows.filter((x) => x.number && x.thread_id === r.thread_id).map((x) => ({ id: Number(x.id), kind: x.kind ?? "", cancelled: x.off })))
      out.push({ thread: r.thread_id, date: validDay(r.day), at: r.at ? r.at.toISOString() : "", again })
    }
  } catch (e) {
    if (!/inbox_(invoices|bookings)/.test(String(e))) throw e
  }
  const fns = await db.fnFunction.findMany({ where: { NOT: { threads: { isEmpty: true } } }, select: { date: true, status: true, threads: true, refs: true, cancelledAt: true } })
  // The same booking twice in Functions, one copy cancelled: the other one is still on.
  const live = new Set(fns.filter((f) => f.status === "confirmed" || f.status === "tbc").flatMap((f) => f.threads))
  for (const f of fns) {
    if (f.status !== "cancelled") continue
    for (const t of f.threads) if (!live.has(t)) out.push({ thread: t, date: f.date, at: f.cancelledAt ?? "", again: bookedAgain(f, numbers.get(t) ?? []) })
  }
  return out
}

/** Tarte Inbox's booking tasks that name a set menu, from threads seen in the last 120 days. */
async function readSetMenuTasks(): Promise<{ thread: string; processedIso: string; tasks: string[] }[]> {
  try {
    const rows = await db.$queryRaw<{ thread_id: string; processed: Date | null; tasks: unknown }[]>(Prisma.sql`
      SELECT thread_id, last_processed_at AS processed, meta->'bookingTasks' AS tasks
        FROM inbox_threads
       WHERE last_processed_at > now() - interval '120 days'
         AND jsonb_typeof(meta->'bookingTasks') = 'array'
         AND (meta->'bookingTasks')::text ~* 'set[[:space:]-]*(lunch|brunch)'`)
    return rows
      .filter((r) => r.processed && Array.isArray(r.tasks))
      .map((r) => ({ thread: r.thread_id, processedIso: (r.processed as Date).toISOString(), tasks: (r.tasks as unknown[]).map((t) => String(t ?? "")) }))
  } catch (e) {
    if (String(e).includes("inbox_threads")) return []
    throw e
  }
}
