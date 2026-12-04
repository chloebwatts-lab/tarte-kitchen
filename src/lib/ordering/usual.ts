/**
 * Usual quantities and suggested orders for the department order pages.
 * Pure, no database (./insights.ts loads the rows).
 *
 * Usual = the item's 8-week average quantity delivered on that trading
 * weekday (Wed to Tue), over the 8 full weeks before this one, weeks with
 * none counted as none. The suggestion is the usual for the day this order
 * will land on, scaled by the week's sales forecast against a usual week
 * of takings. So when trade drops, the suggested order drops with it,
 * which is the habit the 4 Dec 2026 COGS audit found missing (orders
 * stayed the same while Currumbin's sales fell).
 */

export const USUAL_WEEKS = 8
/** A weekday counts as a delivery day for a supplier when it delivered on it in this many of the 8 weeks. */
export const DELIVERY_DAY_MIN_WEEKS = 3
/** An item gets a suggestion for a weekday it came on in this many of the 8 weeks. */
export const SUGGEST_MIN_WEEKS = 3
/** "Well above usual": this many times the usual... */
export const ABOVE_USUAL_RATIO = 1.4
/** ...and at least this many packs more. */
export const ABOVE_USUAL_MIN_EXTRA = 1
/** The forecast never moves a suggestion further than this from the usual. */
export const SCALE_MIN = 0.5
export const SCALE_MAX = 1.5

export const DAY_NAMES = ["Wed", "Thu", "Fri", "Sat", "Sun", "Mon", "Tue"] as const
export const DAY_LONG = ["Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "Monday", "Tuesday"] as const

const DAY = 86_400_000

/** Trading day of a @db.Date (UTC midnight of the AEST day): 0 = Wed ... 6 = Tue. */
export function tradingDayIdx(d: Date): number {
  return (d.getUTCDay() + 4) % 7
}

/** History week of a date: 0 = the week just gone ... 7, or -1 outside the 8 weeks. */
export function historyWeek(d: Date, weekStart: Date, weeks = USUAL_WEEKS): number {
  const diff = weekStart.getTime() - d.getTime()
  if (diff <= 0) return -1
  const w = Math.floor((diff - 1) / (7 * DAY))
  return w < weeks ? w : -1
}

export interface ItemUsual {
  /** Average quantity per trading weekday, 0 = Wed. */
  perDay: number[]
  /** Weeks (of 8) it came on each weekday. */
  weeksSeen: number[]
  /** Average quantity a week. */
  weekly: number
}

export function itemUsual(lines: Array<{ date: Date; qty: number }>, weekStart: Date, weeks = USUAL_WEEKS): ItemUsual {
  const total = new Array<number>(7).fill(0)
  const seen = Array.from({ length: 7 }, () => new Set<number>())
  for (const l of lines) {
    const w = historyWeek(l.date, weekStart, weeks)
    if (w < 0 || !(l.qty > 0)) continue
    const d = tradingDayIdx(l.date)
    total[d] += l.qty
    seen[d].add(w)
  }
  const perDay = total.map((t) => t / weeks)
  return { perDay, weeksSeen: seen.map((s) => s.size), weekly: perDay.reduce((a, b) => a + b, 0) }
}

/** Weekdays a supplier usually delivers on (came on in DELIVERY_DAY_MIN_WEEKS of the 8). */
export function deliveryDays(dates: Date[], weekStart: Date, weeks = USUAL_WEEKS, minWeeks = DELIVERY_DAY_MIN_WEEKS): boolean[] {
  const seen = Array.from({ length: 7 }, () => new Set<number>())
  for (const d of dates) {
    const w = historyWeek(d, weekStart, weeks)
    if (w >= 0) seen[tradingDayIdx(d)].add(w)
  }
  return seen.map((s) => s.size >= minWeeks)
}

export interface NextDelivery {
  /** Trading day it lands on, 0 = Wed. */
  idx: number
  /** True when that day is in next trading week (after Tuesday). */
  nextWeek: boolean
}

/**
 * The first usual delivery day after today. An order placed today lands
 * tomorrow at the earliest. Null when the supplier has no regular day.
 */
export function nextDelivery(days: boolean[], todayIdx: number): NextDelivery | null {
  for (let k = 1; k <= 7; k++) {
    const d = todayIdx + k
    if (days[d % 7]) return { idx: d % 7, nextWeek: d > 6 }
  }
  return null
}

/**
 * This week's takings forecast over a usual week of takings, clamped. 1
 * when there is no forecast or no usual week to compare with.
 */
export function forecastScale(forecast: number | null, usualWeekTakings: number | null): number {
  if (!(forecast != null && forecast > 0) || !(usualWeekTakings != null && usualWeekTakings > 0)) return 1
  const s = forecast / usualWeekTakings
  return Math.min(SCALE_MAX, Math.max(SCALE_MIN, s))
}

/**
 * A usual week of takings: the average of the history weeks with takings
 * on 6 or more days (a week with gaps in the feed would read low).
 */
export function usualWeekTakings(rows: Array<{ date: Date; amount: number }>, weekStart: Date, weeks = USUAL_WEEKS): number | null {
  const byWeek = new Map<number, { sum: number; days: Set<number> }>()
  for (const r of rows) {
    const w = historyWeek(r.date, weekStart, weeks)
    if (w < 0 || !(r.amount > 0)) continue
    const cur = byWeek.get(w) ?? { sum: 0, days: new Set<number>() }
    cur.sum += r.amount
    cur.days.add(tradingDayIdx(r.date))
    byWeek.set(w, cur)
  }
  const full = [...byWeek.values()].filter((w) => w.days.size >= 6)
  if (full.length === 0) return null
  return full.reduce((a, w) => a + w.sum, 0) / full.length
}

/** Order quantities are packs: kg and litres to the half, everything else whole. */
export function roundOrderQty(n: number, unit: string | null): number {
  const metric = /^(kg|l)$/i.test((unit ?? "").trim())
  return metric ? Math.round(n * 2) / 2 : Math.round(n)
}

export interface Suggestion {
  /** The usual for the delivery day at this week's trade, unrounded. Null = no regular pattern for that day. */
  usual: number | null
  /** What to order, rounded to packs. Null = no suggestion. */
  suggested: number | null
  /** The usual week at this week's trade, for items with no regular day. */
  weekly: number | null
}

export function suggestQty(u: ItemUsual | null, deliveryIdx: number | null, scale: number, packUnit: string | null): Suggestion {
  if (!u) return { usual: null, suggested: null, weekly: null }
  const weekly = u.weekly > 0 ? u.weekly * scale : null
  if (deliveryIdx == null || u.weeksSeen[deliveryIdx] < SUGGEST_MIN_WEEKS) return { usual: null, suggested: null, weekly }
  const usual = u.perDay[deliveryIdx] * scale
  const rounded = roundOrderQty(usual, packUnit)
  return { usual, suggested: rounded > 0 ? rounded : null, weekly }
}

/**
 * Well above usual: the quantity is ABOVE_USUAL_RATIO times what usually
 * comes that day (or in a whole week, when there is no regular day) and at
 * least ABOVE_USUAL_MIN_EXTRA packs more. 72 kg of coffee when 48 is usual
 * is flagged; 52 is not.
 */
export function aboveUsual(qty: number, s: Suggestion): { base: number; per: "day" | "week" } | null {
  if (!(qty > 0)) return null
  const base = s.usual != null && s.usual > 0 ? { base: s.usual, per: "day" as const } : s.weekly != null && s.weekly > 0 ? { base: s.weekly, per: "week" as const } : null
  if (!base) return null
  if (qty >= base.base * ABOVE_USUAL_RATIO && qty - base.base >= ABOVE_USUAL_MIN_EXTRA) return base
  return null
}
