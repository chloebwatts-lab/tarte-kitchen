import { test, before, beforeEach, after } from "node:test"
import assert from "node:assert/strict"
import Decimal from "decimal.js"
import { db } from "@/lib/db"
import { withSquareUber } from "@/lib/uber/combine"
import { loadUberDays, squareUberOrdersOn } from "@/lib/uber/days"
import { allRevenueByDay } from "@/lib/sales/all-revenue"
import { aggregateOrders, type SquareOrder, type SquarePayment } from "./client"
import { parseSquareDailySummaryText } from "./email-parser"
import { importSquareDailySummary } from "./import"
import { squareUberRefunds, squareUberRows } from "./uber-orders"
import { fetchVenueTillDay, savedUberInside, saveSquareUberOrders, saveSquareUberRefunds } from "./uber-store"

/**
 * The Square fetch, the saved Uber orders, the email import and the Uber
 * reader run together against a fake Square and fake tables. No network, no
 * database: global fetch and the Prisma delegates used here are swapped for
 * the length of this file. Every order and figure is made up.
 */

const DAY = "2026-12-02"
const NEXT = "2026-12-03"
const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+10:00`).toISOString()
const m = (d: number) => ({ amount: Math.round(d * 100), currency: "AUD" })
type Order = SquareOrder & Record<string, unknown>
type Payment = SquarePayment & Record<string, unknown>

const till = (id: string, total: number, iso: string): Order => ({
  id, state: "COMPLETED", source: { name: "Point of Sale" }, created_at: iso, closed_at: iso,
  total_money: m(total), total_tax_money: m(total / 11), line_items: [{ name: "Toastie", quantity: "1", total_money: m(total) }],
})
const uber = (id: string, total: number, offer: number, iso: string): Order => ({
  id, state: "COMPLETED", source: { name: "Uber Eats" }, created_at: iso, closed_at: iso,
  total_money: m(total), total_tax_money: m(total / 11), total_discount_money: m(offer),
  tenders: [{ type: "OTHER", amount_money: m(total), other_details: { source: "UBEREATS" } }],
  line_items: [{ name: "Bagel", quantity: "1", total_money: m(total) }],
})
const refund = (id: string, of: string, total: number, iso: string): Order => ({
  id, state: "COMPLETED", created_at: iso, closed_at: iso, returns: [{ source_order_id: of }],
  return_amounts: { total_money: m(total), tax_money: m(total / 11) },
})

// ─── Fakes ──────────────────────────────────────────────────────────────────

type DateWhere = Date | { gte?: Date; lte?: Date; lt?: Date }
interface UberRow { id?: string; venue: string; date: Date; orderId: string; closedAt: Date; salesIncGst: Decimal; paidIncGst: Decimal; paidExGst: Decimal; refunds?: unknown }
interface FeedRow { venue: string; date: Date; salesIncGst: Decimal; orders: number; updatedAt: Date }

let orders: Order[] = []
let payments: Payment[] = []
let uberTable: UberRow[] = []
let feedTable: FeedRow[] = []
let summaries = new Map<string, Record<string, unknown>>()
let uberLookups = 0

const dateOk = (d: Date, w: DateWhere | undefined) => {
  if (!w) return true
  if (w instanceof Date) return d.getTime() === w.getTime()
  return (!w.gte || d >= w.gte) && (!w.lte || d <= w.lte) && (!w.lt || d < w.lt)
}
const match = <T extends { venue: string; date: Date }>(rows: T[], where: { venue?: string; date?: DateWhere }) =>
  rows.filter((r) => (!where.venue || r.venue === where.venue) && dateOk(r.date, where.date))

/** The refunds column is JSON, so it goes through JSON on the way in. */
const stored = <T extends { refunds?: unknown }>(d: T): T => ("refunds" in d ? { ...d, refunds: JSON.parse(JSON.stringify(d.refunds)) } : d)

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const dbAny = db as any
const realFetch = globalThis.fetch
const FAKED: Array<[string, string, (a: never) => unknown]> = [
  ["squareUberOrder", "findMany", (a: { where: { venue?: string; date?: DateWhere; orderId?: { in: string[] } }; select?: Record<string, boolean> }) => {
    uberLookups++
    const rows = match(uberTable, a.where).filter((r) => !a.where.orderId || a.where.orderId.in.includes(r.orderId))
    // Only the columns asked for come back, as in Prisma.
    return rows.map((r) => (a.select ? Object.fromEntries(Object.entries(r).filter(([k]) => a.select![k])) : r))
  }],
  ["squareUberOrder", "update", (a: { where: { id: string }; data: Partial<UberRow> }) => {
    const row = uberTable.find((r) => r.id === a.where.id)
    assert.ok(row, `no saved row ${a.where.id}`)
    return Object.assign(row, stored(a.data))
  }],
  ["squareUberOrder", "upsert", (a: { where: { venue_date_orderId: { venue: string; date: Date; orderId: string } }; update: Partial<UberRow>; create: UberRow }) => {
    const k = a.where.venue_date_orderId
    const row = uberTable.find((r) => r.venue === k.venue && r.orderId === k.orderId && r.date.getTime() === k.date.getTime())
    if (row) return Object.assign(row, stored(a.update))
    uberTable.push({ id: `row-${a.create.orderId}`, ...stored(a.create) })
    return a.create
  }],
  ["dailyUberSales", "findMany", (a: { where: { venue?: string; date?: DateWhere } }) => match(feedTable, a.where)],
  ["dailySalesSummary", "upsert", (a: { where: { date_venue: { date: Date; venue: string } }; update: Record<string, unknown>; create: Record<string, unknown> }) => {
    const k = `${a.where.date_venue.date.toISOString().slice(0, 10)}|${a.where.date_venue.venue}`
    const row = summaries.has(k) ? { ...summaries.get(k), ...a.update } : { ...a.create }
    summaries.set(k, row)
    return row
  }],
  ["dailyCategorySales", "deleteMany", () => ({ count: 0 })],
  ["dailyCategorySales", "createMany", () => ({ count: 0 })],
  ["squareReportImport", "upsert", () => ({})],
] as Array<[string, string, (a: never) => unknown]>
const real = new Map<string, unknown>()

before(() => {
  for (const [model, fn, fake] of FAKED) {
    real.set(`${model}.${fn}`, dbAny[model][fn])
    dbAny[model][fn] = async (a: never) => fake(a)
  }
  // Honours the state, source and date filters, so Brisbane day bounds are tested too.
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url)
    if (url.pathname.endsWith("/orders/search")) {
      const { filter } = (JSON.parse(String(init?.body)) as { query: { filter: {
        state_filter: { states: string[] }
        source_filter?: { source_names: string[] }
        date_time_filter: Partial<Record<"closed_at" | "created_at", { start_at: string; end_at: string }>>
      } } }).query
      const field = filter.date_time_filter.closed_at ? "closed_at" : "created_at"
      const range = filter.date_time_filter[field]!
      return Response.json({ orders: orders.filter((o) => {
        const t = Date.parse(o[field] ?? "")
        return filter.state_filter.states.includes(o.state ?? "")
          && (!filter.source_filter || filter.source_filter.source_names.includes(o.source?.name ?? ""))
          && t >= Date.parse(range.start_at) && t < Date.parse(range.end_at)
      }) })
    }
    if (url.pathname.endsWith("/payments")) {
      const from = Date.parse(url.searchParams.get("begin_time")!)
      const to = Date.parse(url.searchParams.get("end_time")!)
      return Response.json({ payments: payments.filter((p) => Date.parse(p.created_at ?? "") >= from && Date.parse(p.created_at ?? "") < to) })
    }
    return new Response("unexpected", { status: 500 })
  }) as typeof fetch
})

after(() => {
  globalThis.fetch = realFetch
  for (const [model, fn] of FAKED) dbAny[model][fn] = real.get(`${model}.${fn}`)
})

beforeEach(() => {
  orders = []
  payments = []
  uberTable = []
  feedTable = []
  summaries = new Map()
  uberLookups = 0
})

/** The Square half of one sync run for a venue-day. */
async function squareSync(venue: "BEACH_HOUSE" | "BURLEIGH", day: string) {
  const r = await fetchVenueTillDay("test-token", "LOC-TEST", venue, day)
  await saveSquareUberOrders(venue, day, squareUberRows(r.uber))
  return aggregateOrders(r.sales)
}

/** squareSync plus the refund step, the two saves in the order sync.ts makes them. */
async function fullSync(day: string) {
  const r = await fetchVenueTillDay("test-token", "LOC-TEST", "BEACH_HOUSE", day)
  await saveSquareUberOrders("BEACH_HOUSE", day, squareUberRows(r.uber))
  await saveSquareUberRefunds("BEACH_HOUSE", day, squareUberRefunds(r.uber))
  return aggregateOrders(r.sales).totalIncGst.toNumber()
}

const emailText = (sources: string) => `Net sales
$1,000.00
Taxes
$100.00
Gross sales
$1,100.00
Total orders
20
Average order
$50.00
Total covers
9
Sales breakdown
Category
Items sold
Net sales
Cafe Food
20.0
$1,000.00
n/a
Order source
Orders
Net sales
Avg. order
${sources}
Square AU Pty. Ltd.`
const email = (location: string, sources: string) =>
  parseSquareDailySummaryText(emailText(sources), { subject: `${location} – your daily sales summary report for 2 December 2026` })
const num = (v: unknown) => Number(String(v))

// ─── Tests ──────────────────────────────────────────────────────────────────

test("half-hourly sync: running it again saves each Uber order once and refreshes it", async () => {
  orders = [till("t1", 110, at(DAY, "09:00")), uber("u1", 33, 5.5, at(DAY, "10:00"))]
  assert.equal((await squareSync("BEACH_HOUSE", DAY)).totalIncGst.toNumber(), 110)
  assert.equal((await squareSync("BEACH_HOUSE", DAY)).totalIncGst.toNumber(), 110)
  orders.push(uber("u2", 22, 0, at(DAY, "11:00")))
  orders[1] = uber("u1", 22, 5.5, at(DAY, "10:00"))
  assert.equal((await squareSync("BEACH_HOUSE", DAY)).totalIncGst.toNumber(), 110)
  assert.deepEqual(
    uberTable.map((r) => [r.orderId, r.venue, r.date.toISOString().slice(0, 10), r.salesIncGst.toNumber(), r.paidIncGst.toNumber(), r.paidExGst.toNumber()]),
    [["u1", "BEACH_HOUSE", DAY, 27.5, 22, 20], ["u2", "BEACH_HOUSE", DAY, 22, 22, 20]],
  )
})

test("an Uber order is saved only once it is finished, and is never in the till at either point", async () => {
  orders = [{ ...uber("u1", 44, 0, at(DAY, "10:00")), state: "OPEN", closed_at: undefined, net_amount_due_money: m(0) }]
  assert.equal((await squareSync("BEACH_HOUSE", DAY)).totalIncGst.toNumber(), 0)
  assert.equal(uberTable.length, 0)
  orders = [uber("u1", 44, 0, at(DAY, "10:20"))]
  assert.equal((await squareSync("BEACH_HOUSE", DAY)).totalIncGst.toNumber(), 0)
  assert.deepEqual(uberTable.map((r) => r.orderId), ["u1"])
})

test("the day before the split is untouched: Uber stays in, nothing is saved or looked up; the first day is split", async () => {
  orders = [
    till("t1", 110, at("2026-11-29", "09:00")), uber("u1", 33, 0, at("2026-11-29", "23:59")),
    till("t2", 55, at("2026-11-30", "09:00")), uber("u2", 22, 0, at("2026-11-30", "00:01")),
  ]
  assert.equal((await squareSync("BEACH_HOUSE", "2026-11-29")).totalIncGst.toNumber(), 143)
  assert.deepEqual([uberTable.length, uberLookups], [0, 0])
  // 00:01 in Brisbane is still 29 Nov in UTC; it belongs to the 30 Nov trading day.
  assert.equal((await squareSync("BEACH_HOUSE", "2026-11-30")).totalIncGst.toNumber(), 55)
  assert.deepEqual(uberTable.map((r) => [r.orderId, r.date.toISOString()]), [["u2", "2026-11-30T00:00:00.000Z"]])
})

test("a later refund of a saved Uber order is not a till refund; another venue's order, or one past 60 days, still is", async () => {
  const save = (venue: string, orderId: string, day: string) =>
    uberTable.push({ venue, orderId, date: new Date(day), closedAt: new Date(at(day, "10:00")), salesIncGst: new Decimal(22), paidIncGst: new Decimal(22), paidExGst: new Decimal(20) })
  save("BEACH_HOUSE", "mine", DAY)
  save("BURLEIGH", "other-venue", DAY)
  save("BEACH_HOUSE", "too-old", "2026-10-03") // 61 days before NEXT
  const day = till("t1", 110, at(NEXT, "09:00"))
  orders = [day, refund("r1", "mine", 22, at(NEXT, "12:00"))]
  assert.equal((await squareSync("BEACH_HOUSE", NEXT)).totalIncGst.toNumber(), 110)
  orders = [day, refund("r2", "other-venue", 22, at(NEXT, "12:00"))]
  assert.equal((await squareSync("BEACH_HOUSE", NEXT)).totalIncGst.toNumber(), 88)
  orders = [day, refund("r3", "too-old", 22, at(NEXT, "12:00"))]
  assert.equal((await squareSync("BEACH_HOUSE", NEXT)).totalIncGst.toNumber(), 88)
})

test("email import: Uber comes out of the stored day, and importing the same email again changes nothing", async () => {
  orders = [uber("u1", 66, 0, at(DAY, "10:00")), uber("u2", 44, 10, at(DAY, "11:00"))]
  await squareSync("BEACH_HOUSE", DAY)
  const summary = email("Tarte Beach House", "Point of Sale\n18\n$900.00\n$50.00\nUber Eats\n2\n$100.00\n$50.00")
  const first = await importSquareDailySummary(summary, { gmailMessageId: "msg-1" })
  const row = { ...summaries.get(`${DAY}|BEACH_HOUSE`) }
  assert.deepEqual([num(row.totalRevenue), num(row.totalRevenueExGst), row.totalOrders, num(row.averageSpend), row.totalCovers, row.source], [990, 900, 18, 50, 9, "EMAIL"])
  assert.equal(first.grossSales, 990)
  const second = await importSquareDailySummary(summary, { gmailMessageId: "msg-2" })
  assert.deepEqual(second, first)
  const again = summaries.get(`${DAY}|BEACH_HOUSE`)!
  for (const k of ["totalRevenue", "totalRevenueExGst", "averageSpend", "totalOrders"]) assert.equal(num(again[k]), num(row[k]), k)
})

test("email before the Square sync or after it: the same ex GST till either way", async () => {
  const summary = email("Tarte Beach House", "Point of Sale\n18\n$900.00\n$50.00\nUber Eats\n2\n$100.00\n$50.00")
  await importSquareDailySummary(summary)
  const before = num(summaries.get(`${DAY}|BEACH_HOUSE`)!.totalRevenueExGst)
  orders = [uber("u1", 66, 0, at(DAY, "10:00")), uber("u2", 44, 10, at(DAY, "11:00"))]
  await squareSync("BEACH_HOUSE", DAY)
  await importSquareDailySummary(summary)
  assert.deepEqual([before, num(summaries.get(`${DAY}|BEACH_HOUSE`)!.totalRevenueExGst)], [900, 900])
})

test("email for a venue with no Uber in Square: every headline figure exactly as Square sent it, whatever another venue has saved", async () => {
  orders = [uber("u1", 66, 0, at(DAY, "10:00"))]
  await squareSync("BEACH_HOUSE", DAY)
  const summary = email("Tarte Bakery Burleigh", "Point of Sale\n20\n$1,000.00\n$50.00")
  const r = await importSquareDailySummary(summary)
  assert.equal(r.venue, "BURLEIGH")
  const row = summaries.get(`${DAY}|BURLEIGH`)!
  // The same Decimal objects the parser produced: no arithmetic was done on them.
  assert.equal(row.totalRevenue, summary.grossSales)
  assert.equal(row.totalRevenueExGst, summary.netSalesExGst)
  assert.equal(row.averageSpend, summary.averageOrder)
  assert.equal(row.totalOrders, summary.totalOrders)
  assert.equal(await savedUberInside("BURLEIGH", new Date(DAY)), null)
})

test("a venue connected later needs no code change: once its Uber orders reach Square its wage % revenue still counts Uber once", async () => {
  const feed = (venue: string, sales: number, n: number) =>
    feedTable.push({ venue, date: new Date(DAY), salesIncGst: new Decimal(sales), orders: n, updatedAt: new Date(at(NEXT, "09:00")) })
  feed("BURLEIGH", 110, 2)
  orders = [till("t1", 1100, at(DAY, "09:00"))]
  const run = async () => {
    const agg = await squareSync("BURLEIGH", DAY)
    const uberDays = await loadUberDays({ gte: new Date(DAY), lte: new Date(DAY) }, "BURLEIGH")
    const pos = [{ date: DAY, venue: "BURLEIGH", exGst: agg.totalIncGst.minus(agg.totalTax).toNumber(), incGst: agg.totalIncGst.toNumber() }]
    return allRevenueByDay(pos, uberDays, [], NEXT).map((d) => [d.posIncGst, d.uberIncGst, d.totalExGst])
  }
  assert.deepEqual(await run(), [[1100, 110, 1100]])
  // Uber connects: one order reaches Square, then both. Nothing moves.
  orders.push(uber("u1", 44, 11, at(DAY, "10:00")))
  assert.deepEqual(await run(), [[1100, 110, 1100]])
  orders.push(uber("u2", 55, 0, at(DAY, "11:00")))
  assert.deepEqual(await run(), [[1100, 110, 1100]])
})

test("a refund the next day comes off the Uber order once, however often either day is synced, and never off the till", async () => {
  const sales = () => uberTable.map((r) => [r.orderId, r.date.toISOString().slice(0, 10), r.salesIncGst.toNumber()])
  // $40 of food, $10 Uber offer, $30 paid.
  orders = [till("t1", 110, at(DAY, "09:00")), uber("u1", 30, 10, at(DAY, "10:00")), till("t2", 55, at(NEXT, "09:00"))]
  assert.deepEqual([await fullSync(DAY), await fullSync(NEXT)], [110, 55])
  assert.deepEqual(sales(), [["u1", DAY, 40]])
  orders.push(refund("r1", "u1", 15, at(NEXT, "12:00")))
  // Yesterday then today, the order sync.ts uses, three runs over.
  for (let run = 0; run < 3; run++) {
    assert.deepEqual([await fullSync(DAY), await fullSync(NEXT)], [110, 55])
    assert.deepEqual(sales(), [["u1", DAY, 20]])
  }
  // A second refund takes the rest; the order is then no Uber order at all.
  orders.push(refund("r2", "u1", 15, at(NEXT, "13:00")))
  await fullSync(NEXT)
  await fullSync(DAY)
  assert.deepEqual(sales(), [["u1", DAY, 0]])
  assert.deepEqual((await loadUberDays({ gte: new Date(DAY), lte: new Date(DAY) })).map((d) => [d.salesIncGst, d.orders]), [[0, 0]])
  // Square's own totals: the sale on the day it closed, both refunds on the day they were given.
  const inside = async (day: string) => {
    const u = await savedUberInside("BEACH_HOUSE", new Date(day))
    return u && [u.incGst.toNumber(), u.orders]
  }
  assert.deepEqual([await inside(DAY), await inside(NEXT)], [[30, 1], [-30, 0]])
})

test("an order left open overnight: out of the till both days, saved once under the day it was placed, and out of the email of the day it closed", async () => {
  const open: Order = { ...uber("late", 110, 0, at("2026-12-01", "16:50")), state: "OPEN", closed_at: undefined, net_amount_due_money: m(0) }
  payments = [{ id: "p1", status: "COMPLETED", source_type: "EXTERNAL", order_id: "late", amount_money: m(110), created_at: at("2026-12-01", "16:50"), external_details: { source: "UBEREATS" } }]
  orders = [open]
  assert.equal(await fullSync("2026-12-01"), 0)
  assert.equal(uberTable.length, 0)
  orders = [{ ...open, state: "COMPLETED", closed_at: at(DAY, "06:30") }]
  for (let run = 0; run < 2; run++) assert.deepEqual([await fullSync("2026-12-01"), await fullSync(DAY)], [0, 0])
  assert.deepEqual(uberTable.map((r) => [r.orderId, r.date.toISOString().slice(0, 10)]), [["late", "2026-12-01"]])
  assert.equal(await savedUberInside("BEACH_HOUSE", new Date("2026-12-01")), null)
  // The 2 Dec email holds it, but with no Uber line to read.
  await importSquareDailySummary(email("Tarte Beach House", "Point of Sale\n19\n$900.00\n$47.37"))
  const row = summaries.get(`${DAY}|BEACH_HOUSE`)!
  assert.deepEqual([num(row.totalRevenue), num(row.totalRevenueExGst), row.totalOrders], [990, 900, 19])
})

test("both readers of the saved orders know when an order was closed, so an overnight one never lifts Uber's own figure", async () => {
  orders = [uber("d1", 44, 0, at(DAY, "10:00")), { ...uber("ahead", 33, 0, at(DAY, "21:00")), closed_at: at(NEXT, "08:20") }]
  await fullSync(DAY)
  await fullSync(NEXT)
  assert.deepEqual(uberTable.map((r) => [r.orderId, r.date.toISOString().slice(0, 10)]), [["d1", DAY], ["ahead", DAY]])
  const updatedAt = new Date(at("2026-12-04", "09:00"))
  feedTable = [
    { venue: "BEACH_HOUSE", date: new Date(DAY), salesIncGst: new Decimal(44), orders: 1, updatedAt },
    { venue: "BEACH_HOUSE", date: new Date(NEXT), salesIncGst: new Decimal(33), orders: 1, updatedAt },
  ]
  const days = await loadUberDays({ gte: new Date(DAY), lte: new Date(NEXT) }, "BEACH_HOUSE")
  assert.deepEqual(days.map((d) => [d.date, d.salesIncGst, d.orders]), [[DAY, 44, 1], [NEXT, 33, 1]])
  // The Sales page line reads them its own way.
  const page = withSquareUber({ sales: 44, orders: 1, status: "STORED" as const, fetchedAt: updatedAt.toISOString() }, await squareUberOrdersOn("BEACH_HOUSE", DAY))
  assert.deepEqual([page.sales, page.orders], [44, 1])
})
