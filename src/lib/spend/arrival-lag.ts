/**
 * Invoices trail deliveries: on a Monday evening roughly a tenth of what has
 * already been delivered that week has not been invoiced yet. This asks the
 * last 8 weeks "at this same point in the week, what share of the spend dated
 * up to today had actually arrived?" so the live page can show real spend to
 * date, not just the invoices in hand.
 */

const BRISBANE_OFFSET_MS = 10 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * An invoice that reached the system more than this long after its date was
 * imported, not slow: on 16 Oct 2026 eight weeks of Currumbin's Parallel
 * Roasters invoices ($15k) were backfilled, and counted as lag they told the
 * profile 7% of Currumbin's spend turns up two weeks late, so every day's
 * spend was grossed up about $2k too far. Real lag is days: 0.1% of
 * Burleigh's spend took longer than this.
 */
export const BACKFILL_AFTER_DAYS = 14

export interface ArrivalLagRow {
  /// Wed 00:00 of the row's trading week (UTC midnight of the AEST date)
  weekStartMs: number
  /// invoiceDate (UTC midnight of the AEST date)
  invoiceDateMs: number
  /// When the invoice row was created, real instant
  createdAtMs: number
  amount: number
}

/**
 * Share (0.4 to 1) of spend dated within the first `daysThroughToday` days of
 * a week that had been ingested `elapsedMs` into that week. Null when there
 * is not enough history to trust.
 *
 * `skipDays` (0 = Wed) are this week's public holidays: nothing is delivered
 * on one (holidays.ts), so its usual late invoices are not waited for. On
 * Sunday 27 Dec 2026 the profile still asked how much of a usual Wednesday
 * to Saturday is in by Sunday, and Friday and Saturday are the late ones, so
 * it grossed Christmas Day and Boxing Day up for deliveries that never came:
 * Burleigh +$1,473, Currumbin +$5,339. Asked of the Wednesday and Thursday
 * only: Burleigh +$124, Currumbin +$3,364 (most of that is Parallel
 * Roasters' weekly invoice, which usually lands after Sunday).
 */
export function arrivalCompleteness(
  rows: ArrivalLagRow[],
  elapsedMs: number,
  daysThroughToday: number,
  skipDays?: ReadonlySet<number>
): number | null {
  let arrived = 0
  let eventual = 0
  let counted = 0
  for (const r of rows) {
    const dayIdx = Math.floor((r.invoiceDateMs - r.weekStartMs) / DAY_MS)
    if (dayIdx < 0 || dayIdx >= daysThroughToday) continue
    if (skipDays?.has(dayIdx)) continue
    if (r.createdAtMs - r.invoiceDateMs > BACKFILL_AFTER_DAYS * DAY_MS) continue
    counted++
    eventual += r.amount
    if (r.createdAtMs + BRISBANE_OFFSET_MS - r.weekStartMs <= elapsedMs) arrived += r.amount
  }
  if (counted < 14 || eventual <= 0) return null
  return Math.min(1, Math.max(0.4, arrived / eventual))
}
