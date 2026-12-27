import { test } from "node:test"
import assert from "node:assert/strict"
import { rosterWeek, withAllRevenue } from "./takings"
import { combineUberDays } from "@/lib/uber/combine"

const d = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`)
const TODAY = "2026-12-27"

test("all revenue: tills + Uber ex GST + events, each counted once per venue-day", () => {
  const rows = withAllRevenue(
    [
      { date: d("2026-12-24"), venue: "BEACH_HOUSE", totalRevenueExGst: 16293.26, source: "EMAIL" },
      { date: d("2026-12-24"), venue: "TEA_GARDEN", totalRevenueExGst: 1366.28, source: "EMAIL" },
      { date: d("2026-12-27"), venue: "BEACH_HOUSE", totalRevenueExGst: 20000, source: "API" },
    ],
    [{ date: "2026-12-24", venue: "BEACH_HOUSE", salesIncGst: 300.1 }],
    [
      { date: "2026-12-24", venue: "TEA_GARDEN", exGst: 2163.64 },
      { date: "2026-12-27", venue: "BEACH_HOUSE", exGst: 500 },
    ],
    TODAY
  )
  const by = new Map(rows.map((r) => [`${r.date.toISOString().slice(0, 10)}|${r.venue}`, r]))
  assert.equal(by.get("2026-12-24|BEACH_HOUSE")!.totalRevenueExGst, 16566.08) // 16,293.26 + 300.10 / 1.1
  assert.equal(by.get("2026-12-24|TEA_GARDEN")!.totalRevenueExGst, 3529.92)
  // today's intraday figure stays intraday, with today's function in it
  assert.equal(by.get("2026-12-27|BEACH_HOUSE")!.source, "API")
  assert.equal(by.get("2026-12-27|BEACH_HOUSE")!.totalRevenueExGst, 20500)
  assert.equal(rows.length, 3)
})

test("week of 2 Dec 2026: Currumbin's functions count, including one on a day the tills were shut", () => {
  const rows = withAllRevenue(
    [{ date: d("2026-12-05"), venue: "BEACH_HOUSE", totalRevenueExGst: 20000 }],
    [],
    [
      { date: "2026-12-05", venue: "BEACH_HOUSE", exGst: 2946.37 },
      { date: "2026-12-05", venue: "TEA_GARDEN", exGst: 2163.64 },
      { date: "2026-12-06", venue: "TEA_GARDEN", exGst: 4789.09 },
    ],
    TODAY
  )
  assert.deepEqual(
    rows.map((r) => [r.date.toISOString().slice(0, 10), r.venue, r.totalRevenueExGst, r.source]),
    [
      ["2026-12-05", "BEACH_HOUSE", 22946.37, "EMAIL"],
      // no till row: a closed day with a function, a final figure of the function alone
      ["2026-12-05", "TEA_GARDEN", 2163.64, "EMAIL"],
      ["2026-12-06", "TEA_GARDEN", 4789.09, "EMAIL"],
    ]
  )
})

test("an Uber order that reached Square is counted once: the till leaves it out, Uber's figure has it", () => {
  // Uber's own figure read at 2pm knows the order; Square saw the same order
  const uber = combineUberDays(
    [{ date: "2026-12-23", venue: "BEACH_HOUSE", salesIncGst: 55, orders: 1, asOf: new Date("2026-12-23T04:00:00Z") }],
    [{ date: "2026-12-23", venue: "BEACH_HOUSE", salesIncGst: 55, placedAt: new Date("2026-12-23T01:00:00Z"), closedAt: new Date("2026-12-23T01:20:00Z") }]
  )
  const [row] = withAllRevenue([{ date: d("2026-12-23"), venue: "BEACH_HOUSE", totalRevenueExGst: 1000, source: "EMAIL" }], uber, [], TODAY)
  assert.equal(row.totalRevenueExGst, 1050)
})

test("a day still to report its tills is left missing, not read as a day of Uber alone", () => {
  const rows = withAllRevenue([], [{ date: TODAY, venue: "BURLEIGH", salesIncGst: 110 }], [{ date: "2026-12-29", venue: "BURLEIGH", exGst: 900 }], TODAY)
  assert.deepEqual(rows, [])
})

const WEEK = ["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29"]
const roster = (venue: "BEACH_HOUSE" | "TEA_GARDEN" | "BURLEIGH", amounts: number[]) => amounts.map((amount, i) => ({ date: WEEK[i], venue, amount }))

test("rosterWeek: Currumbin is the Beach House plus the Tea Garden, day by day, Christmas Day at $0", () => {
  const rows = [
    ...roster("BEACH_HOUSE", [15000, 13000, 0, 21500, 24000, 29500, 24500]),
    ...roster("TEA_GARDEN", [2012, 2220, 0, 864, 2096, 0, 0]),
    ...roster("BURLEIGH", [13900, 17100, 0, 27300, 23500, 27000, 22800]),
  ]
  assert.deepEqual(rosterWeek(rows, WEEK, ["BEACH_HOUSE", "TEA_GARDEN"]), [17012, 15220, 0, 22364, 26096, 29500, 24500])
  assert.deepEqual(rosterWeek(rows, WEEK, ["BURLEIGH"]), [13900, 17100, 0, 27300, 23500, 27000, 22800])
})

test("rosterWeek: a venue missing a day, or a week of zeros, is no roster (the wage % rule)", () => {
  const bh = roster("BEACH_HOUSE", [15000, 13000, 0, 21500, 24000, 29500, 24500])
  assert.equal(rosterWeek([...bh, ...roster("TEA_GARDEN", [1, 1, 1, 1, 1, 1, 1]).slice(0, 6)], WEEK, ["BEACH_HOUSE", "TEA_GARDEN"]), null)
  assert.equal(rosterWeek(bh, WEEK, ["BEACH_HOUSE", "TEA_GARDEN"]), null)
  assert.equal(rosterWeek(roster("BURLEIGH", [0, 0, 0, 0, 0, 0, 0]), WEEK, ["BURLEIGH"]), null)
  assert.equal(rosterWeek([], WEEK, ["BURLEIGH"]), null)
  // a negative or broken figure is ignored, so that day is missing
  assert.equal(rosterWeek([...roster("BURLEIGH", [1, 1, 1, 1, 1, 1, 1]).slice(0, 6), { date: WEEK[6], venue: "BURLEIGH", amount: -5 }], WEEK, ["BURLEIGH"]), null)
})
