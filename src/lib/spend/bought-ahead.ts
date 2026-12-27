/**
 * Stock bought ahead, spread over the weeks it is used (Chloe, 27 Dec 2026:
 * "Spread it"). Every purchase counts the week it is invoiced, except a
 * stock-up of something that keeps.
 *
 * The case: Parallel Roasters' holiday order, invoiced Wed 23 Dec 2026, was
 * $7,802 at Burleigh against a usual $2,853 a week (246 kg of the Tarte blend
 * against a usual 72 kg) and $6,988 at Beach House against a usual $1,988,
 * plus chai, chocolate and syrups. Counted the week it was invoiced, it put
 * about $10k of January's coffee on Christmas week: Burleigh read 32.1% and
 * Currumbin 31.6%, and the empty weeks after would have read low.
 *
 * The rule, per supplier and COGS bucket, week by week from the oldest:
 *  - usual = the average of its last 8 weeks as counted (so neither an
 *    earlier spike nor the empty weeks after one move it);
 *  - a stock-up is a week of a supplier whose stock keeps (`keeps` in
 *    expected-suppliers.ts: coffee, dry goods, liquor), bought from in at
 *    least 6 of those 8 weeks, over 1.75 times its usual and at least $1,000
 *    over it. Eggs, meat, bread and produce never qualify: a big week of
 *    those is a busy week, and counts as it is. Parallel's 23 Dec is 2.7 and
 *    3.5 times. Nothing before the week of 23 Dec 2026 is treated as one;
 *    those weeks count as invoiced, as they were reported;
 *  - that week counts only its usual; the extra is carried;
 *  - each week after, the supplier counts what it invoiced plus a top-up from
 *    the carried stock, min(carried, max(0, usual - invoiced)), until it is
 *    used up. A quiet week after reads its usual, not $0, and if the supplier
 *    delivers again early nothing is counted twice;
 *  - anything still carried 6 weeks on counts that week, so every dollar is
 *    counted once and within 6 weeks.
 * Pure; snapshot.ts applies it to this week and to the 8 weeks of history the
 * usual deliveries are read from.
 */

import { STILL_TO_COME_MIN_ROW, type StillToCome } from "./still-to-come"

/** A week over this many times the usual can be a stock-up. */
export const STOCK_UP_RATIO = 1.75
/** ... and only when at least this much (ex GST) over the usual. */
export const STOCK_UP_MIN_EXTRA = 1000
/** The usual is the average of this many weeks as counted. */
export const USUAL_WEEKS = 8
/** Bought from in at least this many of those weeks: a weekly supplier. */
export const STEADY_WEEKS = 6
/** Stock still carried this many weeks after it was bought counts then. */
export const MAX_SPREAD_WEEKS = 6
/** The first trading week (Wednesday) a stock-up can be found in. */
export const BOUGHT_AHEAD_FROM = "2026-12-23"

const cents = (n: number) => Math.round(n * 100) / 100
const EPS = 0.005

export interface StockWeek {
  /// Invoiced that week, ex GST, this bucket's share (so far, for this week)
  raw: number
  /// What the week counts
  counted: number
  /// The usual it was judged against (average of the 8 weeks before, as
  /// counted); null with no weeks before
  usual: number | null
  /// Bought ahead this week: the extra over the usual, carried forward
  boughtAhead: number
  /// Counted this week from stock bought ahead in an earlier week
  fromStock: number
  /// Still carried after this week
  carried: number
  /// Stock-up weeks: about how many weeks the carried stock lasts at the
  /// usual (1 to MAX_SPREAD_WEEKS); 0 otherwise
  weeks: number
  /// Index of the week the stock counted or carried here was bought in
  stockWeek: number | null
}

/**
 * One supplier's weeks, oldest first, the last one this week (so far).
 * `firstStockUpWeek` is the first index a stock-up can be found at;
 * `keeps` false gives every week as invoiced.
 */
export function stockLedger(raw: readonly number[], firstStockUpWeek: number, keeps = true): StockWeek[] {
  const out: StockWeek[] = []
  let carry = 0
  let expires = -1
  let from: number | null = null
  for (let i = 0; i < raw.length; i++) {
    const r = Number.isFinite(raw[i]) ? raw[i] : 0
    const prior = out.slice(Math.max(0, i - USUAL_WEEKS), i).map((w) => w.counted)
    const usual = prior.length ? prior.reduce((a, b) => a + b, 0) / prior.length : null
    const steady = prior.length === USUAL_WEEKS && prior.filter((v) => v > 0).length >= STEADY_WEEKS
    if (
      keeps &&
      i >= firstStockUpWeek &&
      steady &&
      usual != null &&
      usual > 0 &&
      r > STOCK_UP_RATIO * usual &&
      r - usual >= STOCK_UP_MIN_EXTRA
    ) {
      const extra = r - usual
      carry += extra
      expires = i + MAX_SPREAD_WEEKS
      from = i
      out.push({
        raw: r,
        counted: usual,
        usual,
        boughtAhead: extra,
        fromStock: 0,
        carried: carry,
        weeks: Math.min(MAX_SPREAD_WEEKS, Math.max(1, Math.ceil(carry / usual - 1e-9))),
        stockWeek: i,
      })
      continue
    }
    if (carry > EPS) {
      const topUp = i >= expires || usual == null ? carry : Math.min(carry, Math.max(0, usual - r))
      carry -= topUp
      if (carry <= EPS) carry = 0
      out.push({ raw: r, counted: r + topUp, usual, boughtAhead: 0, fromStock: topUp, carried: carry, weeks: 0, stockWeek: from })
      continue
    }
    carry = 0
    out.push({ raw: r, counted: r, usual, boughtAhead: 0, fromStock: 0, carried: 0, weeks: 0, stockWeek: null })
  }
  return out
}

/** This week's stock line for one supplier in one bucket. */
export interface StockLine {
  supplier: string
  /// Bought ahead this week, not counted this week
  boughtAhead: number
  /// Counted this week from stock bought ahead earlier
  fromStock: number
  /// Stock-up weeks: about how many weeks it lasts at the usual
  weeks: number
  /// Still carried after this week
  carried: number
  /// Its usual week, ex GST
  usual: number
  /// Invoiced this week so far
  invoiced: number
  /// The Wednesday of the week the stock was bought
  stockWeekStartWed: string
  /// The stock stands in for the rest of this supplier's usual week: none of
  /// it is still to come, overdue or grossed up for invoices not in yet
  coversWeek: boolean
}

/** A ledger's last week as a StockLine, or null when stock plays no part in it. */
export function stockLineFor(supplier: string, ledger: readonly StockWeek[], weekStartWed: (index: number) => string): StockLine | null {
  const w = ledger[ledger.length - 1]
  if (!w || (w.boughtAhead <= EPS && w.fromStock <= EPS) || w.stockWeek == null) return null
  const usual = w.usual ?? 0
  return {
    supplier,
    boughtAhead: cents(w.boughtAhead),
    fromStock: cents(w.fromStock),
    weeks: w.weeks,
    carried: cents(w.carried),
    usual: cents(usual),
    invoiced: cents(w.raw),
    stockWeekStartWed: weekStartWed(w.stockWeek),
    coversWeek: w.boughtAhead > EPS || w.raw + w.fromStock >= usual - EPS,
  }
}

/**
 * Still to come less the stock: a supplier whose stock covers the rest of
 * its usual week has nothing still to come; one whose stock runs out this
 * week has the top-up taken off its days, earliest first, but never below
 * what the stock leaves of its usual week (usual less invoiced less the
 * top-up), which is still to come by Tuesday close even once its usual day
 * has gone. A supplier on stock is out of the gross-up and the overdue gap,
 * so without that floor the week would read low by the shortfall until the
 * invoice landed (test guard, 27 Dec 2026: about $790 at Burleigh in the
 * week of 6 Jan 2027 if Parallel has not ordered by then).
 */
export function stillToComeLessStock(stc: StillToCome, lines: readonly StockLine[]): StillToCome {
  const bySupplier = new Map(lines.map((l) => [l.supplier, l]))
  if (!lines.length) return stc
  const rows: StillToCome["rows"] = []
  for (const r of stc.rows) {
    const line = bySupplier.get(r.supplier)
    if (!line) {
      rows.push(r)
      continue
    }
    if (line.coversWeek) continue
    let take = line.fromStock
    const byDay = (r.byDay ?? []).map((v) => {
      const off = Math.min(v, take)
      take -= off
      return cents(v - off)
    })
    let amount = r.byDay ? cents(byDay.reduce((a, b) => a + b, 0)) : cents(Math.max(0, r.amount - line.fromStock))
    // Never less than what the stock leaves of its usual week (shortfall)
    const short = shortfall(line)
    if (amount < short) {
      if (r.byDay) byDay[6] = cents(byDay[6] + short - amount)
      amount = short
    }
    if (!(amount >= STILL_TO_COME_MIN_ROW)) continue
    rows.push(r.byDay ? { ...r, amount, byDay, days: byDay.flatMap((v, i) => (v >= STILL_TO_COME_MIN_ROW ? [DAY_NAMES[i]] : [])) } : { ...r, amount })
  }
  // A supplier whose usual days have all gone by with the stock short: the
  // rest of its usual week is still to come by Tuesday close
  const listed = new Set(stc.rows.map((r) => r.supplier))
  for (const line of lines) {
    if (line.coversWeek || listed.has(line.supplier)) continue
    const short = shortfall(line)
    if (!(short >= STILL_TO_COME_MIN_ROW)) continue
    rows.push({ supplier: line.supplier, amount: short, days: ["Tue"], byDay: [0, 0, 0, 0, 0, 0, short] })
  }
  rows.sort((a, b) => b.amount - a.amount || a.supplier.localeCompare(b.supplier))
  return { total: cents(rows.reduce((a, r) => a + r.amount, 0)), rows }
}

const DAY_NAMES = ["Wed", "Thu", "Fri", "Sat", "Sun", "Mon", "Tue"]

/** What the stock leaves of a supplier's usual week once it runs out: still to come from it. */
const shortfall = (l: StockLine) => cents(Math.max(0, l.usual - l.invoiced - l.fromStock))

const money = (n: number) => `$${Math.round(n).toLocaleString("en-AU")}`
const shortDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "UTC" })

/**
 * One plain line per supplier for every page and email that shows the
 * week's COGS, beside the invoices: "Includes $4,948 of Parallel Roasters
 * bought ahead, spread over the next 2 weeks" (invoiced, not counted this
 * week), and in the weeks after, "Plus $2,863 of Parallel Roasters bought
 * ahead in the week of 23 Dec" (counted this week, not invoiced in it).
 */
export function stockNotes(lines: readonly StockLine[]): string[] {
  const out: string[] = []
  for (const l of lines) {
    if (l.boughtAhead >= 1)
      out.push(`Includes ${money(l.boughtAhead)} of ${l.supplier} bought ahead, spread over the next ${l.weeks === 1 ? "week" : `${l.weeks} weeks`}`)
    if (l.fromStock >= 1)
      out.push(`Plus ${money(l.fromStock)} of ${l.supplier} bought ahead in the week of ${shortDate(l.stockWeekStartWed)}`)
  }
  return out
}
