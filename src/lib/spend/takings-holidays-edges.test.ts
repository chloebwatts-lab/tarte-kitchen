import { test } from "node:test"
import assert from "node:assert/strict"
import { onHolidays, weekHolidays } from "./holidays"
import { rosterRevenueToCome } from "./projection"
import { withAllRevenue } from "./takings"
import { buildSpendSnapshot, type SpendSnapshotRows } from "./snapshot"
import { checkSpendSnapshot } from "./guards"

// Edges of the 27 Dec 2026 takings + holidays change (test guard).
// trading-day indices, 0 = Wed
const WED = 0, THU = 1, FRI = 2, SAT = 3, SUN = 4, MON = 5, TUE = 6

// ---------------------------------------------------------------- holidays

test("holidays: a run that spills into next week lands on the open day before in this week, the open day after in the next", () => {
  // made-up Mon 14, Tue 15 and Wed 16 Jun 2027
  const list = ["2027-06-14", "2027-06-15", "2027-06-16"]
  const thisWeek = weekHolidays("2027-06-09", list)
  assert.deepEqual([...thisWeek.days].sort(), [MON, TUE])
  assert.deepEqual(Object.fromEntries(thisWeek.landing), { [MON]: SUN, [TUE]: SUN })
  // next week: the Sunday before is last week, so Thursday
  const nextWeek = weekHolidays("2027-06-16", list)
  assert.deepEqual(Object.fromEntries(nextWeek.landing), { [WED]: THU })
})

test("holidays: a single Wednesday goes to Thursday; an empty list is no holidays", () => {
  assert.deepEqual(Object.fromEntries(weekHolidays("2027-06-09", ["2027-06-09"]).landing), { [WED]: THU })
  assert.equal(weekHolidays("2026-12-23", []).days.size, 0)
})

test("holidays: a whole week of holidays has nowhere to land, so its usual is dropped, never NaN", () => {
  const all = ["2027-06-08", "2027-06-09", "2027-06-10", "2027-06-11", "2027-06-12", "2027-06-13", "2027-06-14", "2027-06-15", "2027-06-16"]
  const h = weekHolidays("2027-06-09", all)
  assert.equal(h.days.size, 7)
  assert.equal(h.landing.size, 0)
  assert.deepEqual(onHolidays([100, 200, 300, 400, 500, 600, 700], h), [0, 0, 0, 0, 0, 0, 0])
})

test("onHolidays: a supplier that invoiced Christmas Day keeps it, Boxing Day still moves to Thursday; the input is not changed", () => {
  const h = weekHolidays("2026-12-23")
  const usual = [1000, 500, 2000, 800, 0, 1800, 350]
  const out = onHolidays(usual, h, new Set([FRI]))
  assert.deepEqual(out, [1000, 1300, 2000, 0, 0, 0, 2150])
  assert.deepEqual(usual, [1000, 500, 2000, 800, 0, 1800, 350])
  // the week adds to the same either way
  assert.equal(out.reduce((a, b) => a + b, 0), usual.reduce((a, b) => a + b, 0))
})

// ---------------------------------------------------------------- roster takings

test("rosterRevenueToCome: today's final figure is in, so nothing is added for today; a negative roster day counts as zero", () => {
  const days = [6000, 6000, 6000, 6000, 6000, -500, 6000]
  const counted = [true, true, true, true, true, false, false]
  // Sunday's EMAIL figure is in (counted): the stale intraday so far is not added again
  assert.equal(rosterRevenueToCome({ days, counted, todayIdx: SUN, todaySoFar: 4000, shareOfDayDone: 0.5 }), 6000)
  // a refund-heavy morning (so far below zero) is nothing taken yet: the roster's whole day
  assert.equal(rosterRevenueToCome({ days: [0, 0, 0, 0, 6000, 0, 0], counted: [true, true, true, true, false, false, false], todayIdx: SUN, todaySoFar: -20, shareOfDayDone: 0.5 }), 6000)
})

// ---------------------------------------------------------------- all revenue

test("withAllRevenue: Uber alone on a past day with no till row is not a day; Decimal-like amounts read; history rows are final", () => {
  const rows = withAllRevenue(
    [{ date: new Date("2027-02-03T00:00:00.000Z"), venue: "BURLEIGH", totalRevenueExGst: { toString: () => "5123.45" } }],
    [
      { date: "2027-02-03", venue: "BURLEIGH", salesIncGst: 110 },
      { date: "2027-02-04", venue: "BURLEIGH", salesIncGst: 220 },
    ],
    [],
    "2027-02-07"
  )
  assert.equal(rows.length, 1)
  assert.equal(rows[0].totalRevenueExGst, 5223.45)
  assert.equal(rows[0].source, "EMAIL")
})

// ---------------------------------------------------------------- snapshot wiring
// An ordinary week (Wed 3 Feb 2027, no holidays), Burleigh only, $5,000 a day
// for 8 weeks of history and a flat $6,000 a day roster. Sunday 11am AEST:
// Wed to Sat in at $5,000, Sunday's tills $2,000 so far. On the four Sundays
// before, half the day's takings were in by 11am (7am to 3pm, $100 an hour).

const DAY = 24 * 60 * 60 * 1000
const FEB3 = Date.UTC(2027, 1, 3)
const dateOf = (w: number, d: number) => new Date(FEB3 - w * 7 * DAY + d * DAY)
const ymd = (w: number, d: number) => dateOf(w, d).toISOString().slice(0, 10)
const SUNDAY_11AM = new Date(Date.UTC(2027, 1, 7, 1, 0)) // 11:00 AEST

function rows(over: Partial<SpendSnapshotRows> = {}): SpendSnapshotRows {
  const hours = [7, 8, 9, 10, 11, 12, 13, 14]
  return {
    invoices: [],
    forecasts: [{ venue: "BURLEIGH", amount: 42000 }],
    targets: [{ venue: "BURLEIGH", targetPct: 25 }],
    cogsSupplierHistory: [],
    unassignedRaw: [],
    latestInvoiceByAlias: [],
    salesSummaries: [
      ...[WED, THU, FRI, SAT].map((d) => ({ date: dateOf(0, d), venue: "BURLEIGH" as const, totalRevenueExGst: 5000, source: "EMAIL" as const })),
      { date: dateOf(0, SUN), venue: "BURLEIGH" as const, totalRevenueExGst: 2000, source: "API" as const },
    ],
    salesHistory: [1, 2, 3, 4, 5, 6, 7, 8].flatMap((w) => [WED, THU, FRI, SAT, SUN, MON, TUE].map((d) => ({ date: dateOf(w, d), venue: "BURLEIGH" as const, totalRevenueExGst: 5000 }))),
    invoiceHistory: [],
    rosterDays: [WED, THU, FRI, SAT, SUN, MON, TUE].map((d) => ({ date: ymd(0, d), venue: "BURLEIGH" as const, amount: 6000 })),
    hourlyHistory: [
      ...[1, 2, 3, 4].flatMap((w) => hours.map((hour) => ({ date: ymd(w, SUN), venue: "BURLEIGH" as const, hour, revenueIncGst: 100 }))),
      // Currumbin's evening trade must not move Burleigh's share of the day
      ...[1, 2, 3, 4].map((w) => ({ date: ymd(w, SUN), venue: "BEACH_HOUSE" as const, hour: 20, revenueIncGst: 5000 })),
    ],
    ...over,
  }
}

const burleigh = (r: SpendSnapshotRows, holidays?: string[]) => {
  const snap = buildSpendSnapshot(r, SUNDAY_11AM, holidays ? { holidays } : {})
  assert.deepEqual(checkSpendSnapshot(snap), [])
  return snap.buckets.find((b) => b.bucket === "BURLEIGH")!
}

test("snapshot: today's takings so far plus the roster's rest of the day, at 11am AEST, from Burleigh's own hourly history", () => {
  const b = burleigh(rows())
  assert.equal(b.revenueToDateExGst, 20000)
  assert.equal(b.todaySoFarExGst, 2000)
  assert.equal(b.revenueProjectionMethod, "roster")
  // 20,000 in + (2,000 + 6,000 x 0.5) today + 6,000 Mon + 6,000 Tue
  assert.equal(b.projectedRevenueExGst, 37000)
})

test("snapshot: a partial past day is left out and the roster's figure stands in for it", () => {
  const r = rows()
  r.salesSummaries = r.salesSummaries.map((s) => (s.date.getTime() === dateOf(0, THU).getTime() ? { ...s, totalRevenueExGst: 1000 } : s))
  const b = burleigh(r)
  assert.equal(b.revenueToDateExGst, 15000)
  assert.equal(b.revenueNotes.length, 1)
  // 15,000 in + Thursday at the roster's 6,000 + 5,000 today + 12,000 Mon and Tue
  assert.equal(b.projectedRevenueExGst, 38000)
})

test("snapshot: a partial figure on a holiday the venue trades is still left out; on a day the roster has at $0 it is real", () => {
  const r = rows()
  r.salesSummaries = r.salesSummaries.map((s) => (s.date.getTime() === dateOf(0, THU).getTime() ? { ...s, totalRevenueExGst: 1000 } : s))
  // a holiday the roster has at $6,000 (open, like Mon 28 Dec): checked as usual
  const open = burleigh(r, [ymd(0, THU)])
  assert.equal(open.revenueToDateExGst, 15000)
  assert.equal(open.revenueNotes.length, 1)
  assert.equal(open.projectedRevenueExGst, 38000)
  // the roster has Thursday at $0 (shut, like Christmas Day): $1,000 is what it took
  const shut = { ...r, rosterDays: r.rosterDays!.map((x) => (x.date === ymd(0, THU) ? { ...x, amount: 0 } : x)) }
  const b = burleigh(shut, [ymd(0, THU)])
  assert.equal(b.revenueToDateExGst, 16000)
  assert.deepEqual(b.revenueNotes, [])
  assert.equal(b.projectedRevenueExGst, 33000)
  // no roster at all: any public holiday counts as it is
  const noRoster = burleigh({ ...r, rosterDays: [] }, [ymd(0, THU)])
  assert.equal(noRoster.revenueToDateExGst, 16000)
  assert.deepEqual(noRoster.revenueNotes, [])
})

test("snapshot: no roster for one day of the week falls back to the forecast's share, never half and half", () => {
  const r = rows()
  r.rosterDays = r.rosterDays!.filter((x) => x.date !== ymd(0, TUE))
  const b = burleigh(r)
  assert.equal(b.revenueProjectionMethod, "forecast")
  // flat history: Sun to Tue are 3/7 of the $42,000 forecast; today's so far is not used
  assert.equal(b.projectedRevenueExGst, 38000)
})

test("snapshot: Currumbin needs the Tea Garden's roster as well as the Beach House's", () => {
  const cur = (rosterVenues: Array<"BEACH_HOUSE" | "TEA_GARDEN">) => {
    const r = rows({
      forecasts: [{ venue: "BEACH_HOUSE", amount: 42000 }],
      targets: [{ venue: "BEACH_HOUSE", targetPct: 26 }],
      salesSummaries: [WED, THU, FRI, SAT].map((d) => ({ date: dateOf(0, d), venue: "BEACH_HOUSE" as const, totalRevenueExGst: 5000, source: "EMAIL" as const })),
      salesHistory: [1, 2, 3, 4, 5, 6, 7, 8].flatMap((w) => [WED, THU, FRI, SAT, SUN, MON, TUE].map((d) => ({ date: dateOf(w, d), venue: "BEACH_HOUSE" as const, totalRevenueExGst: 5000 }))),
      rosterDays: rosterVenues.flatMap((venue) => [WED, THU, FRI, SAT, SUN, MON, TUE].map((d) => ({ date: ymd(0, d), venue, amount: venue === "BEACH_HOUSE" ? 6000 : 500 }))),
      hourlyHistory: [],
    })
    const snap = buildSpendSnapshot(r, SUNDAY_11AM)
    assert.deepEqual(checkSpendSnapshot(snap), [])
    return snap.buckets.find((b) => b.bucket === "CURRUMBIN")!
  }
  assert.equal(cur(["BEACH_HOUSE"]).revenueProjectionMethod, "forecast")
  const both = cur(["BEACH_HOUSE", "TEA_GARDEN"])
  assert.equal(both.revenueProjectionMethod, "roster")
  // 20,000 in + Sun to Tue at 6,500 a day, no takings yet today
  assert.equal(both.projectedRevenueExGst, 39500)
})
