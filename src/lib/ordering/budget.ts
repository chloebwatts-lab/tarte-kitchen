/**
 * "Left this week" on the order pages. Pure, no database, used on the
 * server and live in the browser as quantities change.
 *
 * It starts from Live spend's own headline, leftToSpend
 * (src/lib/spend/snapshot.ts): budget (forecast x COGS target) minus spent
 * so far, minus overdue invoices, minus the usual deliveries still to come
 * this week. An order the chef is building stands in for one of those usual
 * deliveries: the supplier's usual for the day it will land. So:
 *
 *   left after = leftToSpend
 *                - for each supplier and day, whatever the order (with
 *                  orders placed but not yet invoiced) comes to OVER that
 *                  day's usual delivery
 *
 * Ordering the usual or less leaves Live spend's figure where it is; more
 * than usual takes it down. Less never puts room back: an order is often
 * built a section at a time, and one $11 Bidfood line must not read as the
 * whole $1,200 Sunday delivery saved (seen on prod, 4 Dec 2026). The
 * saving shows on Live spend once the invoice lands. An order that lands
 * after Tuesday is next week's spend and does not touch this week's
 * figure. Red when it goes below zero: the order takes the venue over budget.
 */

export interface StillToComeDays {
  /** Canonical supplier (spendSupplierKey). */
  supplier: string
  /** Usual still to come per trading day this week, 0 = Wed. */
  byDay: number[]
}

export interface OrderPart {
  /** Canonical supplier (spendSupplierKey). */
  supplier: string
  amount: number
  /** Trading day it lands, 0 = Wed; null = no usual day known (counted this week). */
  deliveryIdx: number | null
  nextWeek: boolean
}

export interface OrderBudget {
  /** Order dollars landing this week. */
  thisWeek: number
  /** Order dollars landing next week (not in this week's figure). */
  nextWeek: number
  /** The usual deliveries these orders stand in for. */
  usualReplaced: number
  /** What the orders come to over those usual deliveries: the amount off Live spend's figure. */
  overUsual: number
  /** Left this week after these orders and the usual deliveries still to come. Null without a budget. */
  leftAfter: number | null
  /** True when leftAfter is below zero. */
  over: boolean
}

const cents = (n: number) => Math.round(n * 100) / 100

export function orderBudget(input: {
  leftToSpend: number | null
  stillToCome: StillToComeDays[]
  parts: OrderPart[]
  /**
   * Today, 0 = Wed. With it, an order from a supplier with no regular
   * delivery day stands in for that supplier's next usual delivery still
   * to come (Live spend has already taken it off), rather than coming off
   * in full on top of it.
   */
  todayIdx?: number | null
}): OrderBudget {
  const usualBy = new Map(input.stillToCome.map((r) => [r.supplier, r.byDay]))
  const nextUsualDay = (supplier: string): number | null => {
    if (input.todayIdx == null) return null
    const days = usualBy.get(supplier) ?? []
    for (let i = input.todayIdx + 1; i < 7; i++) if ((days[i] ?? 0) >= 1) return i
    return null
  }
  let thisWeek = 0
  let nextWeek = 0
  // One usual delivery per supplier and day, however many orders or sections make it up.
  const groups = new Map<string, { usual: number; amount: number }>()
  for (const p of input.parts) {
    if (!(p.amount > 0)) continue
    if (p.nextWeek) {
      nextWeek += p.amount
      continue
    }
    thisWeek += p.amount
    const day = p.deliveryIdx ?? nextUsualDay(p.supplier)
    const k = `${p.supplier}|${day ?? "-"}`
    const g = groups.get(k) ?? { usual: day == null ? 0 : usualBy.get(p.supplier)?.[day] ?? 0, amount: 0 }
    g.amount += p.amount
    groups.set(k, g)
  }
  let usualReplaced = 0
  let overUsual = 0
  for (const g of groups.values()) {
    usualReplaced += g.usual
    overUsual += Math.max(0, g.amount - g.usual)
  }
  const leftAfter = input.leftToSpend == null ? null : cents(input.leftToSpend - overUsual)
  return {
    thisWeek: cents(thisWeek),
    nextWeek: cents(nextWeek),
    usualReplaced: cents(usualReplaced),
    overUsual: cents(overUsual),
    leftAfter,
    over: leftAfter != null && leftAfter < 0,
  }
}
