import { test } from "node:test"
import assert from "node:assert/strict"
import Decimal from "decimal.js"
import { computeDayBreakdown } from "./breakdown"
import type { SquareOrder, SquarePayment } from "./client"
import { parseSquareDailySummaryHtml, parseSquareDailySummaryText } from "./email-parser"
import { squareUberRows, takeOutUber, tillSummary, uberInsideEmail } from "./uber-orders"

// Made-up orders and figures throughout.
const DAY = "2026-12-02"
const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00+10:00`).toISOString()
const m = (d: number) => ({ amount: Math.round(d * 100), currency: "AUD" })
type Order = SquareOrder & Record<string, unknown>
type Payment = SquarePayment & Record<string, unknown>

const SUBJECT = "Tarte Beach House – your daily sales summary report for 2 December 2026"
const emailText = (sources: string[]) =>
  ["Net sales", "$2,000.00", "n/a WoW", "Taxes", "$200.00", "Gross sales", "$2,200.00", "Total orders", "40", "Average order", "$50.00",
    "Sales breakdown", "Category", "Items sold", "Net sales", "Uber Eats", "3.0", "$75.00", "n/a", "Cafe Food", "60.0", "$1,925.00", "+4.2%",
    "Order source", "Orders", "Net sales", "Avg. order", ...sources, "Square AU Pty. Ltd."].join("\n")

test("real email layout, text and HTML: the order source line decides it, never the Uber Eats category", () => {
  const text = emailText(["Point of Sale", "32", "$1,600.00", "$50.00", "Uber Eats", "5", "$250.00", "$50.00", "Bopple", "3", "$150.00", "$50.00"])
  const html = `<html><body><table>${text.split("\n").map((l) => `<tr><td><span>${l}</span></td></tr>`).join("")}</table></body></html>`
  for (const s of [parseSquareDailySummaryText(text, { subject: SUBJECT }), parseSquareDailySummaryHtml(html, { subject: SUBJECT })]) {
    assert.equal(s.categories.find((c) => c.name === "Uber Eats")?.netSalesExGst.toNumber(), 75)
    const t = tillSummary(s, uberInsideEmail(s, null))
    assert.deepEqual(
      [t.totalRevenue.toNumber(), t.totalRevenueExGst.toNumber(), t.totalOrders, t.averageSpend.toNumber()],
      [1925, 1750, 35, 50],
    )
  }
})

test("email with an Uber Eats category but no Uber order source: nothing comes out", () => {
  const s = parseSquareDailySummaryText(emailText(["Point of Sale", "40", "$2,000.00", "$50.00"]), { subject: SUBJECT })
  const t = tillSummary(s, uberInsideEmail(s, null))
  assert.equal(t.totalRevenueExGst, s.netSalesExGst)
  assert.equal(t.totalRevenue, s.grossSales)
})

test("email where Uber had only a refund that day: the refund goes back on to the till, orders unchanged", () => {
  const s = parseSquareDailySummaryText(emailText(["Point of Sale", "40", "$2,020.00", "$50.50", "Uber Eats", "0", "($20.00)", "$0.00"]), { subject: SUBJECT })
  const t = tillSummary(s, uberInsideEmail(s, null))
  assert.deepEqual([t.totalRevenue.toNumber(), t.totalRevenueExGst.toNumber(), t.totalOrders], [2222, 2020, 40])
})

test("email listing Uber on two lines takes both out, and more Uber orders than the total never goes below zero", () => {
  const two = { date: DAY, orderSources: [{ name: "Uber Eats", orders: 2, netSalesExGst: new Decimal(100) }, { name: "Uber", orders: 1, netSalesExGst: new Decimal(50) }] }
  const u = uberInsideEmail(two, null)
  assert.deepEqual([u.incGst.toNumber(), u.exGst.toNumber(), u.orders], [165, 150, 3])
  const t = tillSummary({ grossSales: new Decimal(165), netSalesExGst: new Decimal(150), totalOrders: 2, averageOrder: new Decimal(75) }, u)
  assert.deepEqual([t.totalRevenue.toNumber(), t.totalOrders, t.averageSpend.toNumber()], [0, 0, 0])
})

test("a part-paid till table and its payments are left alone beside Uber orders; an Uber payment Square cancelled is not a sale", () => {
  const table: Order = { id: "table", state: "OPEN", ticket_name: "T4", created_at: at("11:00"), total_money: m(90), net_amount_due_money: m(60), tenders: [{ type: "CARD", amount_money: m(30) }] }
  const uber: Order = { id: "u1", state: "COMPLETED", source: { name: "Uber Eats" }, created_at: at("11:00"), closed_at: at("11:20"), total_money: m(44), line_items: [{ name: "Bagel", quantity: "1", total_money: m(44) }] }
  const payments: Payment[] = [
    { id: "p1", status: "COMPLETED", source_type: "CARD", order_id: "table", amount_money: m(30), created_at: at("11:30") },
    { id: "p2", status: "COMPLETED", source_type: "EXTERNAL", order_id: "u1", amount_money: m(44), created_at: at("11:00"), external_details: { source: "UBEREATS" } },
    { id: "p3", status: "CANCELED", source_type: "EXTERNAL", order_id: "u2", amount_money: m(22), created_at: at("11:05"), external_details: { source: "UBEREATS" } },
  ]
  const r = takeOutUber({ sales: [uber], openUnpaid: [table], payments })
  assert.deepEqual(r.payments.map((p) => p.id), ["p1"])
  const b = computeDayBreakdown(DAY, [...r.sales, ...r.openUnpaid], r.payments, () => undefined, () => undefined)
  assert.deepEqual([b.paidIncGst, b.partPaidIncGst, b.openTablesIncGst, b.paidOrders, b.unmatchedPayments], [30, 30, 60, 0, 0])
})

test("squareUberRows: a tip is never Uber sales, and an order fully paid by an offer keeps its menu value", () => {
  const base: Order = { id: "u1", state: "COMPLETED", source: { name: "Uber Eats" }, created_at: at("10:00"), closed_at: at("10:20"), line_items: [{ name: "Bagel", quantity: "1" }] }
  const tipped = squareUberRows([{ ...base, total_money: m(38), total_tip_money: m(5), total_tax_money: m(3), total_discount_money: m(0) }])[0]
  assert.deepEqual([tipped.salesIncGst.toNumber(), tipped.paidIncGst.toNumber(), tipped.paidExGst.toNumber()], [33, 33, 30])
  const free = squareUberRows([{ ...base, total_money: m(0), total_discount_money: m(22) }])[0]
  assert.deepEqual([free.salesIncGst.toNumber(), free.paidIncGst.toNumber(), free.paidExGst.toNumber()], [22, 0, 0])
})
