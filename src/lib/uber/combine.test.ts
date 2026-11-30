import { test } from "node:test"
import assert from "node:assert/strict"
import { combineUberDay, combineUberDays, withSquareUber } from "./combine"
import { allRevenueByDay } from "@/lib/sales/all-revenue"

// Made-up figures throughout.
const DAY = "2026-12-02"
const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00+10:00`)
const sq = (salesIncGst: number, closed: string) => ({ salesIncGst, closedAt: at(closed) })

test("feed only (no Uber in Square): Uber's figure stands, as it always has", () => {
  assert.deepEqual(combineUberDay({ salesIncGst: 110, orders: 3, asOf: at("14:00") }, []), { salesIncGst: 110, orders: 3 })
})

test("Uber in Square, Uber's figure up to date: the same orders are not added again", () => {
  assert.deepEqual(
    combineUberDay({ salesIncGst: 99, orders: 2, asOf: at("14:00") }, [sq(44, "10:00"), sq(55, "13:59")]),
    { salesIncGst: 99, orders: 2 },
  )
})

test("a mix: some orders only in Uber's figure, some in both, none dropped or doubled", () => {
  // Five orders in all, two of them also in Square.
  assert.deepEqual(
    combineUberDay({ salesIncGst: 275, orders: 5, asOf: at("15:00") }, [sq(44, "10:00"), sq(55, "11:00")]),
    { salesIncGst: 275, orders: 5 },
  )
})

test("a mix with an old Uber figure: only orders finished after it was read are added", () => {
  assert.deepEqual(
    combineUberDay({ salesIncGst: 275, orders: 5, asOf: at("12:00") }, [sq(44, "10:00"), sq(55, "12:00"), sq(33, "12:01"), sq(22, "14:30")]),
    { salesIncGst: 330, orders: 7 },
  )
})

test("no Uber figure at all: Square's Uber orders are the day's Uber; nothing anywhere is $0", () => {
  assert.deepEqual(combineUberDay(null, [sq(44, "10:00"), sq(55, "11:00")]), { salesIncGst: 99, orders: 2 })
  assert.deepEqual(combineUberDay(null, []), { salesIncGst: 0, orders: 0 })
})

test("Uber answers $0 or too few orders by mistake: never less than Square shows", () => {
  const square = [sq(44, "10:00"), sq(55, "11:00")]
  assert.deepEqual(combineUberDay({ salesIncGst: 0, orders: 0, asOf: at("15:00") }, square), { salesIncGst: 99, orders: 2 })
  assert.deepEqual(combineUberDay({ salesIncGst: 44, orders: 1, asOf: at("15:00") }, square), { salesIncGst: 99, orders: 2 })
})

test("Uber knows every order but a lower value (its own refund): Uber's figure stands", () => {
  assert.deepEqual(
    combineUberDay({ salesIncGst: 80, orders: 2, asOf: at("15:00") }, [sq(44, "10:00"), sq(55, "11:00")]),
    { salesIncGst: 80, orders: 2 },
  )
})

test("combineUberDays keeps venues and days apart", () => {
  const rows = combineUberDays(
    [
      { date: DAY, venue: "BEACH_HOUSE", salesIncGst: 99, orders: 2, asOf: at("15:00") },
      { date: DAY, venue: "BURLEIGH", salesIncGst: 66, orders: 2, asOf: at("15:00") },
    ],
    [
      { date: DAY, venue: "BEACH_HOUSE", ...sq(44, "10:00") },
      { date: "2026-12-03", venue: "BEACH_HOUSE", salesIncGst: 22, closedAt: new Date("2026-12-03T10:00:00+10:00") },
    ],
  )
  assert.deepEqual(rows, [
    { date: DAY, venue: "BEACH_HOUSE", salesIncGst: 99, orders: 2 },
    { date: DAY, venue: "BURLEIGH", salesIncGst: 66, orders: 2 },
    { date: "2026-12-03", venue: "BEACH_HOUSE", salesIncGst: 22, orders: 1 },
  ])
})

test("wage % revenue: till without Uber plus the Uber figure counts Uber once; a venue with none in Square is unchanged", () => {
  const uber = combineUberDays(
    [
      { date: DAY, venue: "BEACH_HOUSE", salesIncGst: 110, orders: 3, asOf: at("15:00") },
      { date: DAY, venue: "BURLEIGH", salesIncGst: 55, orders: 1, asOf: at("15:00") },
    ],
    [{ date: DAY, venue: "BEACH_HOUSE", ...sq(44, "10:00") }],
  )
  const rows = allRevenueByDay(
    [
      { date: DAY, venue: "BEACH_HOUSE", exGst: 1000, incGst: 1100 },
      { date: DAY, venue: "BURLEIGH", exGst: 2000, incGst: 2200 },
    ],
    uber, [], DAY,
  )
  assert.deepEqual(rows.map((r) => [r.venue, r.posExGst, r.uberExGst, r.totalExGst]), [
    ["BEACH_HOUSE", 1000, 100, 1100],
    ["BURLEIGH", 2000, 50, 2050],
  ])
})

test("withSquareUber: the page's Uber line fills in the same way, and an untouched day is returned as is", () => {
  const live = { sales: 99, orders: 2, status: "LIVE" as const, fetchedAt: at("12:00").toISOString(), error: null }
  assert.equal(withSquareUber(live, []), live)
  assert.deepEqual(withSquareUber(live, [sq(44, "10:00"), sq(33, "12:30")]), { ...live, sales: 132, orders: 3 })
  // Nothing known from Uber: Square's orders show instead of "nothing known", and the error stays visible.
  const none = { sales: 0, orders: 0, status: "NONE" as const, fetchedAt: null, error: "expired" }
  assert.deepEqual(withSquareUber(none, [sq(44, "10:00")]), { sales: 44, orders: 1, status: "STORED", fetchedAt: null, error: "expired" })
})
