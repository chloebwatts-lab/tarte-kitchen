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
  aestDateOf, cents, fetchDayOrders, listPayments, returnOnlyAmount,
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

/** Square's order source name, also how the daily email lists it ("Uber Eats", or run together as "UberEats"). */
export function isUberSource(name: string | undefined | null): boolean {
  return /\buber/i.test(name ?? "")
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
  /** Everything Uber taken out: orders, completed or still being made, and refunds of them. */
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
  const payments = day.payments as PaymentLike[]
  // Some orders are only known to be Uber from their payment.
  const paidByUber = new Set(
    payments
      .filter((p) => isUberPaySource(p.external_details?.source) && p.status !== "CANCELED" && p.status !== "FAILED")
      .map((p) => p.order_id)
  )
  const all = [...day.sales, ...day.openUnpaid]
  const ids = new Set<string>([...all.filter((o) => isUberOrder(o) || paidByUber.has(o.id)).map((o) => o.id), ...knownUberIds])
  const refundsUber = (o: SquareOrder) =>
    returnOnlyAmount(o) !== null && (o.returns ?? []).some((r) => r.source_order_id !== undefined && ids.has(r.source_order_id))
  const keep = (o: SquareOrder) => !ids.has(o.id) && !refundsUber(o)
  return {
    sales: day.sales.filter(keep),
    openUnpaid: day.openUnpaid.filter(keep),
    payments: payments.filter((p) => !(p.order_id && ids.has(p.order_id)) && !isUberPaySource(p.external_details?.source)),
    uber: all.filter((o) => !keep(o)),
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

/** Refunds of one Uber order, by Square's refund order id, so a repeat sync cannot take one off twice. */
export type UberRefunds = Record<string, { incGst: number; exGst: number; /** Brisbane day it was given. */ date: string }>

export interface SquareUberRow {
  orderId: string
  /**
   * Brisbane day the order was placed. Square can close it later, even the
   * next day, and Square's totals follow the closing time, so both are kept.
   * Which of the two days Uber counts such an order on is not known;
   * combine.ts is right either way.
   */
  date: string
  placedAt: Date
  closedAt: Date
  /**
   * Menu value inc GST, before Uber offers: the same basis as Uber's own
   * figure. Square's total is after offers, so they go back on (checked to
   * the cent against Uber's figure for the same orders, 30 Nov 2026).
   */
  menuIncGst: Decimal
  /** menuIncGst less refunds. */
  salesIncGst: Decimal
  /** What Square counted (after offers, before refunds), inc and ex GST. */
  paidIncGst: Decimal
  paidExGst: Decimal
  refunds: UberRefunds
}

/** Pure. Menu value left after refunds. A refund is money after offers, so it comes off in proportion. */
export function afterRefunds(menuIncGst: Decimal, paidIncGst: Decimal, refunds: UberRefunds): Decimal {
  if (paidIncGst.lte(0)) return menuIncGst
  const back = Object.values(refunds).reduce((s, r) => s.plus(r.incGst), new Decimal(0))
  const kept = Decimal.max(0, paidIncGst.minus(back))
  return menuIncGst.times(kept).div(paidIncGst).toDecimalPlaces(2)
}

/** Pure. Refunds in a day's Uber list, by the order each one refunds. */
export function squareUberRefunds(uber: SquareOrder[]): Map<string, UberRefunds> {
  const out = new Map<string, UberRefunds>()
  for (const o of uber) {
    const back = returnOnlyAmount(o)
    const of = (o.returns ?? []).find((r) => r.source_order_id)?.source_order_id
    const date = aestDateOf(o.closed_at) ?? aestDateOf(o.created_at)
    if (!back || back.incGst.lte(0) || !of || !date) continue
    const refunds = out.get(of) ?? {}
    refunds[o.id] = { incGst: back.incGst.toNumber(), exGst: back.incGst.minus(back.tax).toNumber(), date }
    out.set(of, refunds)
  }
  return out
}

/**
 * Pure. The completed Uber orders as rows to keep, less any refund in the
 * same list (a refund is never an order itself). Uber counts an order when
 * it is finished, so one still being made is not a sale yet on either side.
 */
export function squareUberRows(uber: SquareOrder[]): SquareUberRow[] {
  const refundsOf = squareUberRefunds(uber)
  const out: SquareUberRow[] = []
  const seen = new Set<string>()
  for (const o of uber) {
    if (o.state !== "COMPLETED" || !o.closed_at || seen.has(o.id) || returnOnlyAmount(o)) continue
    const closedAt = new Date(o.closed_at)
    if (!Number.isFinite(closedAt.getTime())) continue
    const placedDay = aestDateOf(o.created_at)
    const placedAt = placedDay ? new Date(o.created_at!) : closedAt
    seen.add(o.id)
    const paidIncGst = cents(o.total_money).minus(cents(o.total_tip_money))
    const menuIncGst = paidIncGst.plus(cents(o.total_discount_money))
    const refunds = refundsOf.get(o.id) ?? {}
    out.push({
      orderId: o.id,
      date: placedDay ?? aestDateOf(o.closed_at)!,
      placedAt,
      closedAt,
      menuIncGst,
      salesIncGst: afterRefunds(menuIncGst, paidIncGst, refunds),
      paidIncGst,
      paidExGst: paidIncGst.minus(cents(o.total_tax_money)),
      refunds,
    })
  }
  return out
}

export interface UberInside { incGst: Decimal; exGst: Decimal; orders: number }

const NO_UBER = (): UberInside => ({ incGst: new Decimal(0), exGst: new Decimal(0), orders: 0 })

/** Pure. What Square's totals for a Brisbane day held of the saved Uber orders: closed that day, less refunds given that day. */
export function uberCountedBySquare(
  rows: Array<{ closedAt: Date; paidIncGst: Decimal; paidExGst: Decimal; refunds: UberRefunds }>,
  day: string
): UberInside | null {
  const out = NO_UBER()
  let any = false
  for (const r of rows) {
    if (aestDateOf(r.closedAt.toISOString()) === day) {
      any = true
      out.incGst = out.incGst.plus(r.paidIncGst)
      out.exGst = out.exGst.plus(r.paidExGst)
      out.orders++
    }
    for (const back of Object.values(r.refunds)) {
      if (back.date !== day) continue
      any = true
      out.incGst = out.incGst.minus(back.incGst)
      out.exGst = out.exGst.minus(back.exGst)
    }
  }
  return any ? out : null
}

/**
 * Pure. How much of Square's daily email total is Uber. The email's own
 * "Order source" line decides it; its net sales include that line. Not the
 * "Uber Eats" category, which does not match the Uber orders.
 *
 * The email gives net only. The GST inc figure is the saved Square orders'
 * when they agree with it, else net x 1.1. If the email has no Uber line but
 * Uber orders were saved for the day (the line was missing, renamed or not
 * readable), the saved orders stand in. The email row is final, so if this
 * has to be wrong it should leave revenue low, never Uber in it twice.
 */
export function uberInsideEmail(summary: Pick<SquareDailySummary, "date" | "orderSources">, saved: UberInside | null): UberInside {
  if (!uberSplitOn(summary.date)) return NO_UBER()
  const rows = summary.orderSources.filter((s) => isUberSource(s.name))
  // Above zero only: a day whose saved figure is just a refund would add money.
  if (!rows.length) return saved && saved.exGst.gt(0) ? saved : NO_UBER()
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
