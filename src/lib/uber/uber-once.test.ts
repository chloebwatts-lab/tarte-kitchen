import { test } from "node:test"
import assert from "node:assert/strict"
import Decimal from "decimal.js"
import { aggregateOrders, mergeDayOrders, type SquareOrder, type SquarePayment } from "@/lib/square/client"
import { squareUberRows, takeOutUber, tillSummary, uberInsideEmail } from "@/lib/square/uber-orders"
import { combineUberDay, combineUberDays } from "./combine"

/**
 * test-guard, 30 Nov 2026: inputs where Uber is still counted twice or the
 * revenue comes out too high. Each runs the real path (Square orders, taken
 * out of the till, saved as rows, combined with Uber's figure). Every order
 * and figure is made up.
 */

const DAY = "2026-12-02"
const NEXT = "2026-12-03"
const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+10:00`)
const m = (d: number) => ({ amount: Math.round(d * 100), currency: "AUD" })
type Order = SquareOrder & Record<string, unknown>
type Payment = SquarePayment & Record<string, unknown>

const uber = (id: string, total: number, placed: Date, closed: Date, over: Partial<Order> = {}): Order => ({
  id, state: "COMPLETED", source: { name: "Uber Eats" }, created_at: placed.toISOString(), closed_at: closed.toISOString(),
  total_money: m(total), total_tax_money: m(total / 11), net_amount_due_money: m(0),
  tenders: [{ type: "OTHER", amount_money: m(total), other_details: { source: "UBEREATS" } }],
  line_items: [{ name: "Bagel", quantity: "1", total_money: m(total) }], ...over,
})
const refund = (id: string, of: string, total: number, when: Date, over: Partial<Order> = {}): Order => ({
  id, state: "COMPLETED", created_at: when.toISOString(), closed_at: when.toISOString(),
  returns: [{ source_order_id: of }], return_amounts: { total_money: m(total), tax_money: m(total / 11) }, ...over,
})
/** Square orders to saved rows, the way the sync does it. */
const savedRows = (sales: Order[]) =>
  squareUberRows(takeOutUber({ sales, openUnpaid: [], payments: [] }).uber).map((r) => ({ ...r, salesIncGst: r.salesIncGst.toNumber() }))
const two = () => [uber("u1", 44, at(DAY, "10:00"), at(DAY, "10:20")), uber("u2", 55, at(DAY, "11:00"), at(DAY, "11:20"))]

test("a refund Square files under Uber Eats is not another Uber order, so Uber's own refunded figure stands", () => {
  // Uber refunded $19 of u2, so Uber says $80 for 2 orders. Square agrees: 99 - 19.
  const rows = savedRows([...two(), refund("r1", "u2", 19, at(DAY, "12:00"), { source: { name: "Uber Eats" } })])
  assert.equal(rows.length, 2)
  assert.deepEqual(combineUberDay({ salesIncGst: 80, orders: 2, asOf: at(NEXT, "09:00") }, rows), { salesIncGst: 80, orders: 2 })
})

test("an Uber order refunded in full in Square is not revenue, with Uber's figure or without it", () => {
  // Uber has dropped u2 and says $44 for 1 order; Square shows the refund too.
  const rows = savedRows([...two(), refund("r1", "u2", 55, at(DAY, "12:00"))])
  assert.equal(combineUberDay({ salesIncGst: 44, orders: 1, asOf: at(NEXT, "09:00") }, rows).salesIncGst, 44)
  assert.equal(combineUberDay(null, rows).salesIncGst, 44)
})

test("an Uber order placed one day and only closed in Square the next is counted once across the two days", () => {
  const late = uber("late", 33, at(DAY, "16:50"), at(NEXT, "06:30"))
  const onDay = mergeDayOrders(DAY, [uber("d1", 66, at(DAY, "10:00"), at(DAY, "10:20"))], []).sales as Order[]
  const onNext = mergeDayOrders(NEXT, [late, uber("n1", 44, at(NEXT, "10:00"), at(NEXT, "10:20")), uber("n2", 55, at(NEXT, "11:00"), at(NEXT, "11:20"))], []).sales as Order[]
  const asOf = at("2026-12-04", "09:00")
  const days = combineUberDays(
    [{ date: DAY, venue: "BEACH_HOUSE", salesIncGst: 99, orders: 2, asOf }, { date: NEXT, venue: "BEACH_HOUSE", salesIncGst: 99, orders: 2, asOf }],
    [...savedRows(onDay), ...savedRows(onNext)].map((r) => ({ venue: "BEACH_HOUSE", ...r })),
  )
  assert.deepEqual(days.map((d) => [d.date, d.salesIncGst]), [[DAY, 99], [NEXT, 99]])
})

test("orders Uber already has, closed in Square after Uber was read, are not added a second time", () => {
  // Placed 10:00 to 12:00 and all in Uber's 2pm figure; Square closes them at 2:05pm.
  const rows = savedRows(["10:00", "11:00", "12:00"].map((p, i) => uber(`b${i}`, 50, at(DAY, p), at(DAY, "14:05"))))
  assert.deepEqual(combineUberDay({ salesIncGst: 150, orders: 3, asOf: at(DAY, "14:00") }, rows), { salesIncGst: 150, orders: 3 })
})

const D = (n: number) => new Decimal(n)
const saved = { incGst: D(110), exGst: D(100), orders: 2 }
const summary = { grossSales: D(1100), netSalesExGst: D(1000), totalOrders: 20, averageOrder: D(50) }
const line = (name: string, orders: number, net: number) => ({ name, orders, netSalesExGst: D(net) })

test("email: Uber written as one word (UberEats, UBEREATS) still comes out of the till", () => {
  for (const name of ["UberEats", "UBEREATS"]) {
    const t = tillSummary(summary, uberInsideEmail({ date: DAY, orderSources: [line("Point of Sale", 18, 900), line(name, 2, 100)] }, null))
    assert.equal(t.totalRevenueExGst.toNumber(), 900, name)
  }
})

test("email: the order sources do not add up and no Uber line was read, so the saved Uber orders still come out", () => {
  // $1,000 net but the sources read add up to $900: the missing $100 is the saved Uber.
  const t = tillSummary(summary, uberInsideEmail({ date: DAY, orderSources: [line("Point of Sale", 18, 900)] }, saved))
  assert.equal(t.totalRevenueExGst.toNumber(), 900)
})

test("an order known to be Uber only from its payment comes out of the till along with the payment", () => {
  const order = uber("x1", 48, at(DAY, "10:00"), at(DAY, "10:20"), { source: {}, tenders: [{ type: "OTHER", amount_money: m(48) }] })
  const pay: Payment = { id: "p1", status: "COMPLETED", source_type: "EXTERNAL", order_id: "x1", amount_money: m(48), created_at: at(DAY, "10:00").toISOString(), external_details: { source: "UBEREATS" } }
  const r = takeOutUber({ sales: [order], openUnpaid: [], payments: [pay] })
  assert.equal(r.payments.length, 0)
  assert.equal(aggregateOrders(r.sales).totalIncGst.toNumber(), 0)
})

test("an order placed one evening for the next morning never lifts either day above Uber's own figure, whichever day Uber counts it on", () => {
  // Every order is in Square. "ahead" is scheduled: placed 9pm, made and closed the next morning.
  const rows = savedRows([
    uber("d1", 44, at(DAY, "10:00"), at(DAY, "10:20")), uber("d2", 55, at(DAY, "11:00"), at(DAY, "11:20")),
    uber("ahead", 33, at(DAY, "21:00"), at(NEXT, "08:20")),
    uber("n1", 66, at(NEXT, "10:00"), at(NEXT, "10:20")),
  ]).map((r) => ({ venue: "BEACH_HOUSE", ...r }))
  const asOf = at("2026-12-04", "09:00")
  const day = (date: string, salesIncGst: number, orders: number) => ({ date, venue: "BEACH_HOUSE", salesIncGst, orders, asOf })
  const total = (feed: Array<ReturnType<typeof day>>) => combineUberDays(feed, rows).map((d) => [d.date, d.salesIncGst])
  // Uber counts it when it is finished.
  assert.deepEqual(total([day(DAY, 99, 2), day(NEXT, 99, 2)]), [[DAY, 99], [NEXT, 99]])
  // Uber counts it when it is placed.
  assert.deepEqual(total([day(DAY, 132, 3), day(NEXT, 66, 1)]), [[DAY, 132], [NEXT, 66]])
})

test("email with no Uber line: the saved figure never adds money to the till, even on a day with only an Uber refund", () => {
  const refundOnly = { incGst: D(-11), exGst: D(-10), orders: 0 }
  const t = tillSummary(summary, uberInsideEmail({ date: DAY, orderSources: [line("Point of Sale", 20, 1000)] }, refundOnly))
  assert.ok(t.totalRevenueExGst.lte(summary.netSalesExGst), `ex GST till ${t.totalRevenueExGst} is above Square's own ${summary.netSalesExGst}`)
  assert.ok(t.totalRevenue.lte(summary.grossSales), `inc GST till ${t.totalRevenue} is above Square's own ${summary.grossSales}`)
})
