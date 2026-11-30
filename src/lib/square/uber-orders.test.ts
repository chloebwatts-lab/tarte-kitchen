import { test } from "node:test"
import assert from "node:assert/strict"
import Decimal from "decimal.js"
import { aggregateOrders, aggregatePayments, type SquareOrder, type SquarePayment } from "./client"
import { computeDayBreakdown } from "./breakdown"
import { dayOrderRows } from "./day-orders"
import {
  UBER_SPLIT_FROM, afterRefunds, isUberOrder, isUberSource, squareUberRefunds, squareUberRows, takeOutUber, tillSummary, uberCountedBySquare,
  uberInsideEmail, uberSplitOn, type UberInside,
} from "./uber-orders"

// Made-up orders and figures throughout.
const DAY = "2026-12-02"
const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00+10:00`).toISOString()
const m = (d: number) => ({ amount: Math.round(d * 100), currency: "AUD" })
type Order = SquareOrder & Record<string, unknown>
type Payment = SquarePayment & Record<string, unknown>

const till = (id: string, total: number, hhmm: string): Order => ({
  id, state: "COMPLETED", source: { name: "Point of Sale" }, created_at: at(hhmm), closed_at: at(hhmm),
  total_money: m(total), total_tax_money: m(total / 11), line_items: [{ name: "Toastie", quantity: "1", total_money: m(total) }],
})
const tillPay = (id: string, total: number, hhmm: string): Payment => ({
  id: `p-${id}`, status: "COMPLETED", source_type: "CARD", order_id: id, amount_money: m(total), created_at: at(hhmm), device_details: { device_name: "Register 2 - Cafe" },
})
/** `total` is after the offer, as Square sends it. */
const uberOrder = (id: string, total: number, offer: number, hhmm: string, over: Partial<Order> = {}): Order => ({
  id, state: "COMPLETED", source: { name: "Uber Eats" }, ticket_name: "Uber", created_at: at(hhmm), closed_at: at(hhmm),
  total_money: m(total), total_tax_money: m(total / 11), total_discount_money: m(offer), net_amount_due_money: m(0),
  tenders: [{ type: "OTHER", amount_money: m(total), other_details: { source: "UBEREATS" } }],
  line_items: [{ name: "Bagel", quantity: "1", total_money: m(total) }], ...over,
})
const uberPay = (id: string, total: number, hhmm: string): Payment => ({
  id: `p-${id}`, status: "COMPLETED", source_type: "EXTERNAL", order_id: id, amount_money: m(total), created_at: at(hhmm), external_details: { type: "EXTERNAL", source: "UBEREATS" },
})
const breakdown = (d: { sales: SquareOrder[]; openUnpaid: SquareOrder[]; payments: SquarePayment[] }) =>
  computeDayBreakdown(DAY, [...d.sales, ...d.openUnpaid], d.payments, () => undefined, () => undefined)

const tillSales = [till("t1", 110, "09:00"), till("t2", 55, "10:00")]
const tillPays = [tillPay("t1", 110, "09:00"), tillPay("t2", 55, "10:00")]

test("isUberSource / isUberOrder: by source name or the UBEREATS tender, not other channels", () => {
  for (const n of ["Uber Eats", "UBER EATS", "uber", "UberEats", "UBER_EATS"]) assert.equal(isUberSource(n), true, n)
  for (const n of ["Bopple", "Point of Sale", "giftcard", "Tuber Shop", "", undefined, null]) assert.equal(isUberSource(n), false, String(n))
  assert.equal(isUberOrder({ id: "a", source: { name: "Delivery" }, tenders: [{ type: "OTHER", other_details: { source: "UBEREATS" } }] }), true)
  assert.equal(isUberOrder({ id: "b", source: { name: "Bopple" }, tenders: [{ type: "OTHER", other_details: { source: "BOPPLE" } }] }), false)
  assert.equal(isUberOrder({ id: "c" }), false)
})

test("no Uber in Square: every order and payment is kept, in order (Burleigh is unchanged)", () => {
  const open: Order = { id: "o1", state: "OPEN", created_at: at("11:00"), total_money: m(40), ticket_name: "T4" }
  const refund: Order = { id: "r1", state: "COMPLETED", created_at: at("11:30"), closed_at: at("11:30"), returns: [{ source_order_id: "t1" }], return_amounts: { total_money: m(11), tax_money: m(1) } }
  const day = { sales: [...tillSales, refund], openUnpaid: [open], payments: tillPays }
  const r = takeOutUber(day)
  assert.deepEqual({ sales: r.sales, openUnpaid: r.openUnpaid, payments: r.payments }, day)
  assert.deepEqual(r.uber, [])
  assert.deepEqual(breakdown(r), breakdown(day))
  assert.deepEqual(squareUberRows(r.uber), [])
})

test("Uber in Square: totals, items, channels, hours and day orders all match a day without it", () => {
  const without = { sales: tillSales, openUnpaid: [] as Order[], payments: tillPays }
  const r = takeOutUber({
    sales: [tillSales[0], uberOrder("u1", 39, 5, "09:30"), tillSales[1], uberOrder("u2", 22, 0, "12:00")],
    openUnpaid: [],
    payments: [...tillPays, uberPay("u1", 39, "09:05"), uberPay("u2", 22, "11:40")],
  })
  const agg = aggregateOrders(r.sales)
  assert.equal(agg.totalIncGst.toNumber(), 165)
  assert.equal(agg.orderCount, 2)
  assert.deepEqual(agg.items.map((i) => i.name), ["Toastie"])
  assert.deepEqual(breakdown(r), breakdown(without))
  assert.equal(breakdown(r).channels.OTHER.sales, 0)
  assert.deepEqual(dayOrderRows(DAY, r.sales, r.payments), dayOrderRows(DAY, without.sales, without.payments))
  assert.equal(aggregatePayments(r.payments).cardTakings.toNumber(), 165)
  assert.deepEqual(r.uber.map((o) => o.id), ["u1", "u2"])
})

test("an Uber payment never comes back as a stray sale, even when Square has not returned its order", () => {
  const r = takeOutUber({ sales: tillSales, openUnpaid: [], payments: [...tillPays, uberPay("not-seen-yet", 48, "13:00")] })
  const b = breakdown(r)
  assert.equal(b.paidIncGst, 165)
  assert.equal(b.unmatchedPayments, 0)
  // An external payment that is not Uber still counts, as before.
  const other: Payment = { ...uberPay("x", 10, "13:00"), external_details: { source: "Voucher" } }
  assert.equal(breakdown(takeOutUber({ sales: tillSales, openUnpaid: [], payments: [...tillPays, other] })).paidIncGst, 175)
})

test("an Uber order still being made is not a till sale, not an open table, and not an Uber sale yet", () => {
  const paidOpen = uberOrder("u3", 30, 0, "14:00", { state: "OPEN", closed_at: undefined })
  const unpaidOpen = uberOrder("u4", 20, 0, "14:05", { state: "OPEN", closed_at: undefined, tenders: [], net_amount_due_money: m(20) })
  const r = takeOutUber({ sales: [...tillSales, paidOpen], openUnpaid: [unpaidOpen], payments: [...tillPays, uberPay("u3", 30, "14:00")] })
  const b = breakdown(r)
  assert.deepEqual([b.paidIncGst, b.openTablesIncGst, b.openTables], [165, 0, 0])
  assert.deepEqual(squareUberRows(r.uber), [])
})

test("a refund of an Uber order is not taken off the till; a till refund still is", () => {
  const back = (id: string, of: string): Order => ({ id, state: "COMPLETED", created_at: at("15:00"), closed_at: at("15:00"), returns: [{ source_order_id: of }], return_amounts: { total_money: m(22), tax_money: m(2) } })
  const sameDay = takeOutUber({ sales: [...tillSales, uberOrder("u1", 22, 0, "12:00"), back("r1", "u1")], openUnpaid: [], payments: tillPays })
  assert.equal(aggregateOrders(sameDay.sales).totalIncGst.toNumber(), 165)
  // The Uber order was on an earlier day, known from the saved orders.
  const later = takeOutUber({ sales: [...tillSales, back("r2", "old-uber")], openUnpaid: [], payments: tillPays }, ["old-uber"])
  assert.equal(aggregateOrders(later.sales).totalIncGst.toNumber(), 165)
  const tillRefund = takeOutUber({ sales: [...tillSales, back("r3", "t1")], openUnpaid: [], payments: tillPays }, ["old-uber"])
  assert.equal(aggregateOrders(tillRefund.sales).totalIncGst.toNumber(), 143)
})

test("squareUberRows: menu value adds the offer back, Square's own figures are after it, each order once", () => {
  const u = uberOrder("u1", 33, 5, "12:00", { total_tip_money: m(0) })
  const rows = squareUberRows([u, u, uberOrder("bad", 10, 0, "12:00", { closed_at: "not a date" })])
  assert.deepEqual(
    rows.map((r) => [r.orderId, r.closedAt.toISOString(), r.salesIncGst.toNumber(), r.paidIncGst.toNumber(), r.paidExGst.toNumber()]),
    [["u1", at("12:00"), 38, 33, 30]],
  )
})

// ─── Daily email ────────────────────────────────────────────────────────────

const D = (n: number) => new Decimal(n)
const src = (name: string, orders: number, net: number) => ({ name, orders, netSalesExGst: D(net) })
const saved = (incGst: number, exGst: number, orders: number): UberInside => ({ incGst: D(incGst), exGst: D(exGst), orders })
const nums = (u: UberInside) => [u.incGst.toNumber(), u.exGst.toNumber(), u.orders]
const email = { grossSales: D(1210), netSalesExGst: D(1100), totalOrders: 22, averageOrder: D(50) }
const tillNums = (t: ReturnType<typeof tillSummary>) => [t.totalRevenue.toNumber(), t.totalRevenueExGst.toNumber(), t.totalOrders, t.averageSpend.toNumber()]

test("email with Uber: the order source line comes out of all four headline figures", () => {
  const uber = uberInsideEmail({ date: DAY, orderSources: [src("Point of Sale", 18, 900), src("Uber Eats", 2, 100), src("Bopple", 2, 100)] }, null)
  assert.deepEqual(nums(uber), [110, 100, 2])
  assert.deepEqual(tillNums(tillSummary(email, uber)), [1100, 1000, 20, 50])
})

test("email with Uber: the saved orders give the exact inc GST figure, but only when they agree with the email", () => {
  const sources = { date: DAY, orderSources: [src("Uber Eats", 2, 99.99)] }
  assert.deepEqual(nums(uberInsideEmail(sources, saved(110, 100, 2))), [110, 99.99, 2])
  assert.deepEqual(nums(uberInsideEmail(sources, saved(165, 150, 3))), [109.99, 99.99, 2])
})

test("email with no Uber line is left exactly as Square sent it (Burleigh)", () => {
  const uber = uberInsideEmail({ date: DAY, orderSources: [src("Point of Sale", 22, 1100)] }, null)
  assert.deepEqual(nums(uber), [0, 0, 0])
  const t = tillSummary(email, uber)
  assert.equal(t.totalRevenue, email.grossSales)
  assert.equal(t.averageSpend, email.averageOrder)
  assert.deepEqual(tillNums(t), [1210, 1100, 22, 50])
})

test("email with no order source table at all falls back to the saved orders", () => {
  assert.deepEqual(nums(uberInsideEmail({ date: DAY, orderSources: [] }, saved(55, 50, 1))), [55, 50, 1])
  assert.deepEqual(nums(uberInsideEmail({ date: DAY, orderSources: [] }, null)), [0, 0, 0])
})

test("a day of nothing but Uber leaves a $0 till, no divide by zero", () => {
  const t = tillSummary({ grossSales: D(110), netSalesExGst: D(100), totalOrders: 2, averageOrder: D(50) }, saved(110, 100, 2))
  assert.deepEqual(tillNums(t), [0, 0, 0, 0])
})

test("days before the split keep their saved figures", () => {
  assert.equal(uberSplitOn(UBER_SPLIT_FROM), true)
  assert.equal(uberSplitOn("2026-11-28"), false)
  assert.deepEqual(nums(uberInsideEmail({ date: "2026-11-28", orderSources: [src("Uber Eats", 2, 100)] }, saved(110, 100, 2))), [0, 0, 0])
})

// ─── Placed day, refunds ────────────────────────────────────────────────────

const NEXT = "2026-12-03"
const on = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+10:00`).toISOString()

test("an order belongs to the Brisbane day it was placed; Square's own totals count it the day it closed", () => {
  const late = uberOrder("late", 33, 0, "16:50", { closed_at: on(NEXT, "06:30") })
  const rows = squareUberRows([late])
  assert.deepEqual([rows[0].date, rows[0].placedAt.toISOString(), rows[0].closedAt.toISOString()], [DAY, at("16:50"), on(NEXT, "06:30")])
  assert.equal(uberCountedBySquare(rows, DAY), null)
  assert.deepEqual(nums(uberCountedBySquare(rows, NEXT)!), [33, 30, 1])
  // 00:01 in Brisbane is still the day before in UTC.
  assert.equal(squareUberRows([uberOrder("early", 11, 0, "00:01")])[0].date, DAY)
  // No placed time at all: the closing time stands in.
  assert.equal(squareUberRows([uberOrder("x", 11, 0, "10:00", { created_at: undefined })])[0].date, DAY)
})

test("refunds: kept by refund id against the order they refund, and taken out of Square's day they were given", () => {
  const refund: Order = { id: "r1", state: "COMPLETED", source: { name: "Uber Eats" }, created_at: on(NEXT, "09:00"), closed_at: on(NEXT, "09:00"), returns: [{ source_order_id: "u1" }], return_amounts: { total_money: m(11), tax_money: m(1) } }
  assert.deepEqual([...squareUberRefunds([refund, refund])], [["u1", { r1: { incGst: 11, exGst: 10, date: NEXT } }]])
  assert.deepEqual(squareUberRows([refund]), [])
  const [row] = squareUberRows([uberOrder("u1", 33, 0, "12:00"), refund])
  assert.equal(row.salesIncGst.toNumber(), 22)
  assert.deepEqual(nums(uberCountedBySquare([row], DAY)!), [33, 30, 1])
  assert.deepEqual(nums(uberCountedBySquare([row], NEXT)!), [-11, -10, 0])
})

test("afterRefunds: a full refund leaves nothing even with an offer, part refunds come off in proportion, never below zero", () => {
  const r = (incGst: number) => ({ r1: { incGst, exGst: incGst / 1.1, date: DAY } })
  assert.equal(afterRefunds(D(40), D(30), r(30)).toNumber(), 0)
  assert.equal(afterRefunds(D(40), D(30), r(15)).toNumber(), 20)
  assert.equal(afterRefunds(D(40), D(30), r(99)).toNumber(), 0)
  assert.equal(afterRefunds(D(40), D(30), {}).toNumber(), 40)
  // Fully covered by an offer: nothing was paid, so there is nothing to refund.
  assert.equal(afterRefunds(D(22), D(0), {}).toNumber(), 22)
})

test("email with no Uber line but saved Uber orders: the saved ones come out, so Uber cannot stay in", () => {
  assert.deepEqual(nums(uberInsideEmail({ date: DAY, orderSources: [src("Point of Sale", 22, 1100)] }, saved(55, 50, 1))), [55, 50, 1])
})

test("only a live Uber payment marks an order as Uber; a cancelled one leaves a till sale alone", () => {
  const t = till("t9", 44, "12:00")
  const cancelled: Payment = { ...uberPay("t9", 44, "12:00"), id: "pc", status: "CANCELED" }
  const r = takeOutUber({ sales: [t], openUnpaid: [], payments: [cancelled, tillPay("t9", 44, "12:00")] })
  assert.deepEqual([r.sales.map((o) => o.id), r.payments.map((p) => p.id), r.uber.length], [["t9"], ["p-t9"], 0])
})
