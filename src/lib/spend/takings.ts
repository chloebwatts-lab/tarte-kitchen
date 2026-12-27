/**
 * The takings COGS % is measured on: the wage % basis, all revenue (Chloe,
 * 12 Nov 2026), so Live spend, the Sunday email, Shifts' owner note and the
 * Wages + COGS page divide by the same takings the wage % does.
 *
 * Until 27 Dec 2026 COGS divided by the tills alone (DailySalesSummary), so
 * Uber Eats and Xero function invoices were spend with no takings against
 * them. Currumbin's functions in the week of 2 Dec 2026 were $8,080 at the
 * Beach House and $6,953 at the Tea Garden; none of it was counted.
 *
 * Revenue per venue-day is allRevenueByDay (src/lib/sales/all-revenue.ts):
 * tills + Uber (Uber's own figure filled in with Square's Uber orders,
 * src/lib/uber/combine.ts) + events dated the event day. Uber orders that
 * reach Square come out of the till figure (src/lib/square/uber-orders.ts),
 * so Currumbin's Uber is counted once. Pure.
 */

import type { Venue } from "@/generated/prisma/client"
import { allRevenueByDay } from "@/lib/sales/all-revenue"

type Amount = { toString(): string } | number | null

export interface TillRow {
  /// @db.Date: UTC midnight of the AEST day
  date: Date
  venue: Venue
  totalRevenueExGst: Amount
  /// API = today's intraday Square figure; EMAIL = a final figure
  source?: "API" | "EMAIL"
}

export interface UberDay {
  /// yyyy-mm-dd
  date: string
  venue: Venue
  salesIncGst: number
}

export interface EventDay {
  /// yyyy-mm-dd
  date: string
  venue: Venue
  exGst: number
}

export interface RosterDay {
  /// yyyy-mm-dd
  date: string
  venue: Venue
  /// The roster's sales forecast for the day, ex GST
  amount: number
}

const iso = (d: Date) => d.toISOString().slice(0, 10)

/**
 * The till rows with each day's Uber and events added, one row per
 * venue-day, keeping the till row's source (today's intraday figure stays
 * intraday). A past day with an event and no till row was a closed day with
 * a function: it comes back as a final row of the event alone. Today or later
 * with no till row stays missing, as the wage % has it.
 */
export function withAllRevenue(tills: TillRow[], uber: UberDay[], events: EventDay[], todayAest: string): Array<Required<TillRow> & { totalRevenueExGst: number }> {
  const sourceOf = new Map<string, "API" | "EMAIL">()
  for (const t of tills) sourceOf.set(`${iso(t.date)}|${t.venue}`, t.source ?? "EMAIL")
  return allRevenueByDay(
    tills.map((t) => ({ date: iso(t.date), venue: t.venue, exGst: Number(t.totalRevenueExGst) })),
    uber,
    events,
    todayAest
  ).map((d) => ({
    date: new Date(`${d.date}T00:00:00.000Z`),
    venue: d.venue as Venue,
    totalRevenueExGst: d.totalExGst,
    source: sourceOf.get(`${d.date}|${d.venue}`) ?? "EMAIL",
  }))
}

/**
 * The roster's forecast for each day of the week (0 = Wed), summed over the
 * bucket's venues, or null unless every one of them has all seven days and
 * some day is above zero: the wage % rule (src/lib/labour/live.ts), so a
 * week is never half the roster and half something else.
 */
export function rosterWeek(rows: RosterDay[], weekDays: readonly string[], venues: readonly Venue[]): number[] | null {
  const by = new Map<string, number>()
  for (const r of rows) if (Number.isFinite(r.amount) && r.amount >= 0) by.set(`${r.date}|${r.venue}`, r.amount)
  const out = weekDays.map(() => 0)
  for (const v of venues) {
    for (const [i, d] of weekDays.entries()) {
      const amt = by.get(`${d}|${v}`)
      if (amt == null) return null
      out[i] += amt
    }
  }
  return out.some((x) => x > 0) ? out : null
}
