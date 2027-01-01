/**
 * Public holidays in the spend tracker. No supplier is taken to deliver on
 * one: the order pages' rule, read from the same Queensland list
 * (QLD_PUBLIC_HOLIDAYS in src/lib/ordering/schedule.ts), so the usual
 * deliveries the order pages stand an order in for (still-to-come byDay)
 * fall on the days the order pages say a delivery can come.
 *
 * Where a holiday's usual deliveries go, from the invoices: the open day
 * before, when the kitchens stock up, unless that day is a Sunday, when few
 * suppliers deliver, and then the next open day.
 *  - Christmas Day and Boxing Day, Fri 25 and Sat 26 Dec 2026: $0 both days
 *    at both venues, after Burleigh's $22,337 Wednesday and $9,381 Thursday.
 *  - New Year's Day, Fri 1 Jan 2027: on Thu 31 Dec each Friday supplier
 *    invoiced its Thursday and its Friday together (Burleigh: Bidfood $3,262
 *    against a usual $1,118 Thursday and $1,942 Friday, The Provedores
 *    $1,974 against $614 and $1,322, Gold Coast Eggs $1,564 against $255 and
 *    $609; $11,172 in all against a usual $5,449 and $6,396). Until 1 Jan
 *    2027 a single holiday always moved to the next open day, so that Friday
 *    was counted again on the Saturday: about $10k too much still to come at
 *    each venue, Burleigh 26.7% shown against about 21%.
 *  - a Monday holiday comes the Tuesday, the Sunday before not being a
 *    delivery day. King's Birthday, Mon 5 Oct 2026: Burleigh invoiced $494
 *    on the Monday against a usual $4k to $11k, then $6,752 on the Tuesday
 *    against a usual $1k to $2k (Currumbin $1,990 then $7,518). So Mon 28
 *    Dec 2026 (Boxing Day observed) moves to Tue 29.
 * When that day falls in another week, the open day on the other side is
 * used, if it is in this one (Australia Day, Tue 26 Jan 2027, goes to the
 * Monday). Pure, so the tests run the rule that ships.
 */

import { QLD_PUBLIC_HOLIDAYS } from "@/lib/ordering/schedule"

const DAY_MS = 24 * 60 * 60 * 1000

export interface WeekHolidays {
  /// Trading days of the week that are public holidays, 0 = Wed ... 6 = Tue
  days: ReadonlySet<number>
  /// Holiday trading day -> the trading day its usual deliveries come on.
  /// Absent when neither side is in this week.
  landing: ReadonlyMap<number, number>
}

export const NO_HOLIDAYS: WeekHolidays = { days: new Set(), landing: new Map() }

const addDays = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10)

/** The holidays of the trading week starting `weekStartWed` (yyyy-mm-dd, a Wednesday). */
export function weekHolidays(weekStartWed: string, holidays: readonly string[] = QLD_PUBLIC_HOLIDAYS): WeekHolidays {
  const set = new Set(holidays)
  const idxOf = (ymd: string) => Math.round((Date.parse(`${ymd}T00:00:00Z`) - Date.parse(`${weekStartWed}T00:00:00Z`)) / DAY_MS)
  const days = new Set<number>()
  const landing = new Map<number, number>()
  for (let i = 0; i < 7; i++) {
    const ymd = addDays(weekStartWed, i)
    if (!set.has(ymd)) continue
    days.add(i)
    // The run of holidays this one sits in, by date, across weeks if need be
    let first = ymd
    while (set.has(addDays(first, -1))) first = addDays(first, -1)
    let last = ymd
    while (set.has(addDays(last, 1))) last = addDays(last, 1)
    const before = idxOf(addDays(first, -1))
    const after = idxOf(addDays(last, 1))
    // The open day before, unless it is a Sunday (getUTCDay 0)
    const beforeIsSunday = new Date(`${addDays(first, -1)}T00:00:00Z`).getUTCDay() === 0
    const order = beforeIsSunday ? [after, before] : [before, after]
    const land = order.find((d) => d >= 0 && d <= 6)
    if (land != null) landing.set(i, land)
  }
  return { days, landing }
}

/**
 * One supplier's usual per trading day (0 = Wed) with the week's holidays
 * applied: nothing on a holiday, its usual added to the day it lands on. A
 * holiday the supplier did invoice for is left where it is: it delivered,
 * so moving its usual as well would count that day twice.
 */
export function onHolidays(usual: readonly number[], hol: WeekHolidays, invoiced?: ReadonlySet<number>): number[] {
  if (hol.days.size === 0) return [...usual]
  const out = [...usual]
  for (const h of hol.days) {
    if (invoiced?.has(h)) continue
    const v = out[h] ?? 0
    out[h] = 0
    const land = hol.landing.get(h)
    // The landing day is never a holiday, so nothing moves twice
    if (land != null) out[land] = (out[land] ?? 0) + v
  }
  return out
}
