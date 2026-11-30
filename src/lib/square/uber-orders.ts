/**
 * Uber Eats orders that arrive in Square (30 Nov 2026). They started reaching
 * Square at Currumbin on 29 Nov 2026, and Square's order search and its daily
 * email both count them as till sales. Kitchen already counts
 * Uber from Uber's own figures (DailyUberSales), so leaving them in the till
 * total counted them twice and made the wage % look too low.
 *
 * The rule: the venue total never includes Uber (Chloe, 6 Oct 2026) and the
 * wage % includes it exactly once. So Uber orders come out of the till here,
 * once, for every reader, and are kept on their own (SquareUberOrder). Which
 * figure is the Uber line is decided in src/lib/uber/combine.ts.
 *
 * Every venue goes through this, so a venue connected later needs no change;
 * a venue with no Uber orders in Square gets exactly what it had before.
 */
import Decimal from "decimal.js"
import {
  cents, fetchDayOrders, listPayments, returnOnlyAmount,
  type SquareOrder, type SquarePayment,
} from "./client"
import type { SquareDailySummary } from "./email-parser"

/**
 * First trading day Uber is taken out of the till figures. Earlier days keep
 * the figures they were saved with; Currumbin's 29 Nov 2026 is only corrected
 * with Chloe's yes.
 */
export const UBER_SPLIT_FROM = "2026-11-30"

export function uberSplitOn(dateStr: string): boolean {
  return dateStr >= UBER_SPLIT_FROM
}

/** Square's order source name, also how the daily email lists it ("Uber Eats"). */
export function isUberSource(name: string | undefined | null): boolean {
  return /\buber\b/i.test(name ?? "")
}

/** Tender / external payment source, e.g. "UBEREATS". */
function isUberPaySource(source: string | undefined | null): boolean {
  return /^uber/i.test((source ?? "").trim())
}

export function isUberOrder(o: SquareOrder): boolean {
  return isUberSource(o.source?.name) || (o.tenders ?? []).some((t) => isUberPaySource(t.other_details?.source))
}

type PaymentLike = SquarePayment & { order_id?: string; external_details?: { source?: string } }

export interface TillDay {
  sales: SquareOrder[]
  openUnpaid: SquareOrder[]
  payments: SquarePayment[]
  /** Every Uber order taken out, completed or still being made. */
  uber: SquareOrder[]
}

/**
 * Pure. Takes the Uber orders out of a day, with their payments and any
 * refunds of them. The payments have to go too: the day breakdown counts a
 * payment with no matching order as a sale, so leaving them would put Uber
 * straight back into the total.
 */
export function takeOutUber(
  day: { sales: SquareOrder[]; openUnpaid: SquareOrder[]; payments: SquarePayment[] },
  /** Uber orders from earlier days, so a later refund of one is not a till refund. */
  knownUberIds: Iterable<string> = []
): TillDay {
  const uber = [...day.sales, ...day.openUnpaid].filter(isUberOrder)
  const ids = new Set<string>([...uber.map((o) => o.id), ...knownUberIds])
  const refundsUber = (o: SquareOrder) =>
    returnOnlyAmount(o) !== null && (o.returns ?? []).some((r) => r.source_order_id !== undefined && ids.has(r.source_order_id))
  const keep = (o: SquareOrder) => !ids.has(o.id) && !refundsUber(o)
  return {
    sales: day.sales.filter(keep),
    openUnpaid: day.openUnpaid.filter(keep),
    payments: (day.payments as PaymentLike[]).filter(
      (p) => !(p.order_id && ids.has(p.order_id)) && !isUberPaySource(p.external_details?.source)
    ),
    uber,
  }
}

/** A day's till orders and payments, Uber taken out. Use this, not fetchDayOrders, for any sales figure. */
export async function fetchTillDay(
  accessToken: string,
  locationId: string,
  dateStr: string,
  knownUberIds: Iterable<string> = []
): Promise<TillDay> {
  const [{ sales, openUnpaid }, payments] = await Promise.all([
    fetchDayOrders(accessToken, locationId, dateStr),
    listPayments(accessToken, locationId, dateStr),
  ])
  if (!uberSplitOn(dateStr)) return { sales, openUnpaid, payments, uber: [] }
  return takeOutUber({ sales, openUnpaid, payments }, knownUberIds)
}

export interface SquareUberRow {
  orderId: string
  closedAt: Date
  /**
   * Menu value inc GST, before Uber offers: the same basis as Uber's own
   * figure. Square's total is after offers, so they go back on (checked to
   * the cent against Uber's figure for the same orders, 30 Nov 2026).
   */
  salesIncGst: Decimal
  /** What Square counted (after offers), inc and ex GST. */
  paidIncGst: Decimal
  paidExGst: Decimal
}

/**
 * Pure. The completed Uber orders as rows to keep. Uber counts an order when
 * it is finished, so one still being made is not a sale yet on either side.
 */
export function squareUberRows(uber: SquareOrder[]): SquareUberRow[] {
  const out: SquareUberRow[] = []
  const seen = new Set<string>()
  for (const o of uber) {
    if (o.state !== "COMPLETED" || !o.closed_at || seen.has(o.id)) continue
    const closedAt = new Date(o.closed_at)
    if (!Number.isFinite(closedAt.getTime())) continue
    seen.add(o.id)
    const paidIncGst = cents(o.total_money).minus(cents(o.total_tip_money))
    out.push({
      orderId: o.id,
      closedAt,
      salesIncGst: paidIncGst.plus(cents(o.total_discount_money)),
      paidIncGst,
      paidExGst: paidIncGst.minus(cents(o.total_tax_money)),
    })
  }
  return out
}

export interface UberInside { incGst: Decimal; exGst: Decimal; orders: number }

const NO_UBER = (): UberInside => ({ incGst: new Decimal(0), exGst: new Decimal(0), orders: 0 })

/**
 * Pure. How much of Square's daily email total is Uber. The email's own
 * "Order source" table decides it; its net sales include that line. Not the
 * "Uber Eats" category, which does not match the Uber orders.
 *
 * The email gives net only. The GST inc figure is the saved Square orders'
 * when they agree with it, else net x 1.1. If the email has no order source
 * table at all (Square changed its layout), the saved orders stand in.
 */
export function uberInsideEmail(summary: Pick<SquareDailySummary, "date" | "orderSources">, saved: UberInside | null): UberInside {
  if (!uberSplitOn(summary.date)) return NO_UBER()
  if (summary.orderSources.length === 0) return saved ?? NO_UBER()
  const rows = summary.orderSources.filter((s) => isUberSource(s.name))
  if (!rows.length) return NO_UBER()
  const exGst = rows.reduce((s, r) => s.plus(r.netSalesExGst), new Decimal(0))
  const orders = rows.reduce((s, r) => s + r.orders, 0)
  const agrees = saved !== null && saved.orders === orders && saved.exGst.minus(exGst).abs().lte(0.05)
  return { incGst: agrees ? saved.incGst : exGst.times(1.1).toDecimalPlaces(2), exGst, orders }
}

/** Pure. The email's headline figures with Uber taken out. */
export function tillSummary(
  summary: Pick<SquareDailySummary, "grossSales" | "netSalesExGst" | "totalOrders" | "averageOrder">,
  uber: UberInside
): { totalRevenue: Decimal; totalRevenueExGst: Decimal; totalOrders: number; averageSpend: Decimal } {
  if (uber.orders === 0 && uber.exGst.eq(0)) {
    return {
      totalRevenue: summary.grossSales,
      totalRevenueExGst: summary.netSalesExGst,
      totalOrders: summary.totalOrders,
      averageSpend: summary.averageOrder,
    }
  }
  const totalRevenueExGst = summary.netSalesExGst.minus(uber.exGst)
  const totalOrders = Math.max(0, summary.totalOrders - uber.orders)
  return {
    totalRevenue: summary.grossSales.minus(uber.incGst),
    totalRevenueExGst,
    totalOrders,
    averageSpend: totalOrders > 0 ? totalRevenueExGst.div(totalOrders).toDecimalPlaces(2) : new Decimal(0),
  }
}
