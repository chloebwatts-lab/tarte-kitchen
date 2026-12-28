/**
 * Pure comparison maths for the Sales insights page. Inputs are plain rows
 * (dates as YYYY-MM-DD Brisbane, money inc GST); no I/O.
 */
import { shiftDate, pctChange } from "./compare"

export type CompareMode = "LAST_WEEK" | "WEEKS_4" | "WEEKS_8"

export interface HourlyRow { date: string; hour: number; revenueIncGst: number; orders: number; source: string }
export interface DailyRow { date: string; revenueIncGst: number; orders: number | null }
export interface ChannelRow { date: string; channel: string; revenueIncGst: number; orders: number }

/** The same weekday on the previous 1, 4 or 8 weeks (most recent first). */
export function comparisonDates(date: string, mode: CompareMode): string[] {
  const n = mode === "LAST_WEEK" ? 1 : mode === "WEEKS_4" ? 4 : 8
  return Array.from({ length: n }, (_, i) => shiftDate(date, -7 * (i + 1)))
}

export interface HourlyComparison {
  /** Average revenue per hour across the comparison days that have data. */
  avgHourly: number[]
  /** Average full-day total across those days. */
  avgDay: number | null
  /** Average revenue at this time of day: exact where the day's orders are known, else the hourly shape pro rata. */
  avgToNow: number | null
  daysUsed: number
  /** True when any day in the mix was estimated (a Lightspeed day, or a Square day without its orders). */
  estimated: boolean
}

/**
 * `nowMinutes` = minutes since Brisbane midnight for "at this time of day";
 * pass null for a closed day (compare whole days). `exactToNow` holds, per
 * Square day, what was paid by that minute plus tables open at that minute;
 * those days are not estimated. Days without it fall back to the hourly
 * shape pro rata and mark the comparison "(est.)".
 */
export function compareHourly(rows: HourlyRow[], dates: string[], nowMinutes: number | null, exactToNow: Map<string, number> = new Map()): HourlyComparison {
  const byDate = new Map<string, HourlyRow[]>()
  for (const r of rows) if (dates.includes(r.date)) (byDate.get(r.date) ?? byDate.set(r.date, []).get(r.date)!).push(r)
  const used = dates.filter((d) => byDate.has(d))
  const avgHourly = new Array(24).fill(0) as number[]
  let dayTotals = 0, toNow = 0, estimated = false
  for (const d of used) {
    const hrs = byDate.get(d)!
    const exact = nowMinutes !== null ? exactToNow.get(d) : undefined
    if (exact !== undefined) toNow += exact
    else if (nowMinutes !== null) estimated = true
    for (const h of hrs) {
      avgHourly[h.hour] += h.revenueIncGst / used.length
      dayTotals += h.revenueIncGst
      if (h.source === "ESTIMATE") estimated = true
      if (exact !== undefined) continue
      if (nowMinutes !== null) {
        const hourStart = h.hour * 60
        if (hourStart + 60 <= nowMinutes) toNow += h.revenueIncGst
        else if (hourStart < nowMinutes) toNow += h.revenueIncGst * ((nowMinutes - hourStart) / 60)
      } else toNow += h.revenueIncGst
    }
  }
  const n = used.length
  return {
    avgHourly: avgHourly.map((v) => Math.round(v * 100) / 100),
    avgDay: n ? Math.round((dayTotals / n) * 100) / 100 : null,
    avgToNow: n ? Math.round((toNow / n) * 100) / 100 : null,
    daysUsed: n,
    estimated,
  }
}

/**
 * A comparison day with an end-of-day total but no hourly rows (a Lightspeed
 * day the hourly export missed, or a venue still on Lightspeed) gets
 * ESTIMATE rows: the venue's same-weekday hourly shape, averaged over
 * `shapeRows` (real rows only), scaled to that day's total. Days that already
 * have rows are left alone; with no real shape to borrow nothing is added.
 */
export function fillMissingHourly(rows: HourlyRow[], dates: string[], totals: DailyRow[], shapeRows: HourlyRow[]): HourlyRow[] {
  const have = new Set(rows.map((r) => r.date))
  const missing = dates.filter((d) => !have.has(d))
  if (!missing.length) return rows
  const byDay = new Map<string, number[]>()
  for (const r of shapeRows) {
    if (r.source === "ESTIMATE" || r.revenueIncGst <= 0) continue
    const h = byDay.get(r.date) ?? new Array(24).fill(0)
    h[r.hour] += r.revenueIncGst
    byDay.set(r.date, h)
  }
  const profile = new Array(24).fill(0) as number[]
  let days = 0
  for (const h of byDay.values()) {
    const t = h.reduce((s, v) => s + v, 0)
    if (t <= 0) continue
    for (let i = 0; i < 24; i++) profile[i] += h[i] / t
    days++
  }
  if (!days) return rows
  const totalByDate = new Map(totals.map((t) => [t.date, t.revenueIncGst]))
  const out = [...rows]
  for (const d of missing) {
    const total = totalByDate.get(d)
    if (!total || total <= 0) continue
    for (let hour = 0; hour < 24; hour++) {
      const share = profile[hour] / days
      if (share <= 0) continue
      out.push({ date: d, hour, revenueIncGst: Math.round(total * share * 100) / 100, orders: 0, source: "ESTIMATE" })
    }
  }
  return out
}

/**
 * "On pace for", steadied (Chloe, 28 Dec 2026: "the pace isn't always 100%
 * accurate"). Sales so far divided by the usual share of the day done is
 * jumpy while little of the day is in: at 9am one big table moves the answer
 * by thousands. So until PACE_TRUST_SHARE of a usual day is done the figure
 * leans on the usual day for this weekday, lifted or lowered by how the last
 * week has run against its own usual (recentTrend); from there on it is
 * sales so far over the share, as before.
 *
 * Back-tested on hourly sales, 20 Nov to 27 Dec 2026, average miss against
 * the day's final: Beach House 9am 15.7% to 8.4%, 10am 11.1% to 7.6%;
 * Burleigh 8am 14.8% to 10.5%, 9am 7.5% to 6.0%; no change from midday.
 * Leaning on the roster forecast was tried and dropped: it is ex GST all
 * revenue, not the tills, and ran 15 to 21% under in Christmas week.
 */
export const PACE_TRUST_SHARE = 0.4
export function blendedPace(todayRevenue: number, shareDone: number, usualDay: number): number {
  const straight = todayRevenue / shareDone
  if (!(usualDay > 0)) return straight
  const w = Math.min(1, Math.max(0, shareDone / PACE_TRUST_SHARE))
  return w * straight + (1 - w) * usualDay
}

export const TREND_MIN = 0.7
export const TREND_MAX = 1.5
/**
 * How the last 7 days ran against their own usual: each day's total over the
 * average of the same weekday in the 4 weeks before it, summed. 1.15 = the
 * venue is running 15% up (school holidays). A day with no usual, or a shut
 * day (under a quarter of its usual: Christmas Day), is left out; fewer than
 * 3 days left, or a silly answer, and there is no trend to speak of.
 */
export function recentTrend(totals: DailyRow[], date: string): number {
  const byDate = new Map(totals.map((t) => [t.date, t.revenueIncGst]))
  let actual = 0, usual = 0, days = 0
  for (let i = 1; i <= 7; i++) {
    const d = shiftDate(date, -i)
    const t = byDate.get(d)
    if (!t || t <= 0) continue
    const had = [1, 2, 3, 4].map((w) => byDate.get(shiftDate(d, -7 * w))).filter((v): v is number => !!v && v > 0)
    // A shut day among the earlier weeks (Christmas Day, for the four
    // Fridays after it) is no part of the usual either.
    const top = Math.max(0, ...had)
    const prior = had.filter((v) => v >= top * 0.25)
    if (prior.length < 2) continue
    const avg = prior.reduce((s, v) => s + v, 0) / prior.length
    if (t < avg * 0.25) continue
    actual += t; usual += avg; days++
  }
  if (days < 3 || !(usual > 0)) return 1
  return Math.min(TREND_MAX, Math.max(TREND_MIN, actual / usual))
}

export interface HeadlineComparison {
  vsAvgPct: number | null
  vsAvgDollars: number | null
  vsAvgNoSurchargePct: number | null
  onPaceFor: number | null
  /** Change vs the most recent comparison day (last same weekday) at this time. */
  vsLastWeekPct: number | null
  vsLastWeekDollars: number | null
}

/**
 * `todayRevenue` is the card's headline: paid sales plus the bills sitting
 * on open tables, so a full lunch service reads as sales now rather than
 * as a drop until the tables settle. The comparison days are hourly rows
 * keyed by the hour each order closed, so an open table today is measured
 * against money that was banked by this time on those days; the two meet
 * once the day closes.
 */
export function headline(
  todayRevenue: number,
  todaySurcharge: number,
  cmp: HourlyComparison,
  lastWeek: HourlyComparison,
  trend = 1
): HeadlineComparison {
  const vsAvgPct = pctChange(todayRevenue, cmp.avgToNow)
  const vsAvgDollars = cmp.avgToNow !== null ? Math.round((todayRevenue - cmp.avgToNow) * 100) / 100 : null
  const vsAvgNoSurchargePct = pctChange(todayRevenue - todaySurcharge, cmp.avgToNow)
  let onPaceFor: number | null = null
  if (cmp.avgDay && cmp.avgToNow && cmp.avgToNow > 0) {
    const share = cmp.avgToNow / cmp.avgDay
    // Nothing in yet (shut, a late open, the till feed down) stays at $0, as
    // it always has: no leaning on the usual day until there are sales.
    if (share > 0.05) onPaceFor = todayRevenue <= 0 ? 0 : Math.round(blendedPace(todayRevenue, share, cmp.avgDay * trend) / 100) * 100
  }
  return {
    vsAvgPct, vsAvgDollars, vsAvgNoSurchargePct, onPaceFor,
    vsLastWeekPct: pctChange(todayRevenue, lastWeek.avgToNow),
    vsLastWeekDollars: lastWeek.avgToNow !== null ? Math.round((todayRevenue - lastWeek.avgToNow) * 100) / 100 : null,
  }
}

export interface ChannelTypical { channel: string; typicalSharePct: number | null; typicalAvgSale: number | null }

/** Typical share and avg sale per channel over the comparison days. */
export function typicalChannels(rows: ChannelRow[], dates: string[]): ChannelTypical[] {
  const inRange = rows.filter((r) => dates.includes(r.date) && r.channel !== "OTHER")
  const total = inRange.reduce((s, r) => s + r.revenueIncGst, 0)
  const by = new Map<string, { rev: number; n: number }>()
  for (const r of inRange) { const a = by.get(r.channel) ?? { rev: 0, n: 0 }; a.rev += r.revenueIncGst; a.n += r.orders; by.set(r.channel, a) }
  return [...by.entries()].map(([channel, a]) => ({
    channel,
    typicalSharePct: total > 0 ? Math.round((a.rev / total) * 1000) / 10 : null,
    typicalAvgSale: a.n > 0 ? Math.round((a.rev / a.n) * 100) / 100 : null,
  }))
}

/** Daily series for 1W / 1M views: each day's total and the comparison average for that weekday. */
export function dailySeries(daily: DailyRow[], days: string[], mode: CompareMode): Array<{ date: string; actual: number | null; compare: number | null }> {
  const byDate = new Map(daily.map((d) => [d.date, d]))
  return days.map((date) => {
    const cmpDates = comparisonDates(date, mode).filter((d) => byDate.has(d))
    const compare = cmpDates.length ? Math.round((cmpDates.reduce((s, d) => s + byDate.get(d)!.revenueIncGst, 0) / cmpDates.length) * 100) / 100 : null
    return { date, actual: byDate.get(date)?.revenueIncGst ?? null, compare }
  })
}

/** Minutes since Brisbane midnight for an instant, and the Brisbane date. */
export function brisbaneNow(now = new Date()): { date: string; minutes: number } {
  const t = new Date(now.getTime() + 10 * 3600e3)
  return { date: t.toISOString().slice(0, 10), minutes: t.getUTCHours() * 60 + t.getUTCMinutes() }
}

/**
 * Whether a venue's open orders count in the big revenue figure (Chloe,
 * 19 Nov 2026). Burleigh is counter service: an open order there is a
 * ticket nobody has paid, often never will, so the headline is paid only
 * and the open orders sit in the line under it. Currumbin's open orders are
 * restaurant tables still eating, so they stay in.
 */
export function openCountsInHeadline(venue: string): boolean {
  return venue !== "BURLEIGH"
}

/** The big revenue figure: paid, plus open orders where they count. */
export function headlineRevenueIncGst(venue: string, paidIncGst: number, openIncGst: number): number {
  return openCountsInHeadline(venue) ? paidIncGst + openIncGst : paidIncGst
}

/**
 * Beach House and Tea Garden as one, the way Square's dashboard adds them up
 * on All locations (both sit in the one Square account): each venue's paid
 * plus what is still owing on its open tables. A refund-only day at the
 * other venue (paid below zero) still counts, as it does on Square. Null
 * when the other venue has nothing at all that day (Tea Garden is shut Mon
 * and Tue), so the card does not repeat its own total.
 */
export function currumbinTogether(
  self: { paidIncGst: number; openTablesIncGst: number },
  other: { paidIncGst: number; openTablesIncGst: number } | null
): { total: number; paid: number; open: number } | null {
  const otherPaid = other?.paidIncGst ?? 0, otherOpen = other?.openTablesIncGst ?? 0
  if (otherPaid === 0 && otherOpen === 0) return null
  const r2 = (n: number) => Math.round(n * 100) / 100
  const paid = r2(self.paidIncGst + otherPaid), open = r2(self.openTablesIncGst + otherOpen)
  return { total: r2(paid + open), paid, open }
}
