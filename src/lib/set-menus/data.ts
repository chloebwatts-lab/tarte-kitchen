/**
 * Reads the Now Book It bookings that may be set lunches or brunches from
 * inbox_nbi_bookings (written by Tarte Inbox from the Daily Summary email,
 * same database, not in the Prisma schema). Read only. Never reads the
 * email or phone columns. The SQL only narrows the rows; the rules are in
 * ./rules.ts.
 */

import { db } from "@/lib/db"
import { Prisma } from "@/generated/prisma/client"
import type { NbiBookingIn } from "./rules"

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
