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
import { matchNbi, resolveMailSetMenu, withTaskSetMenus } from "./mail"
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
  const [notes, store, tasks] = await Promise.all([readSetMenuBookings(from, to), readMailStore(), readSetMenuTasks()])
  const recs = withTaskSetMenus(Object.values(store.threads), tasks)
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
