import { test } from "node:test"
import assert from "node:assert/strict"
import { NO_HOLIDAYS, onHolidays, weekHolidays } from "./holidays"
import { buildSpendSnapshot, type SpendSnapshotRows } from "./snapshot"
import { checkSpendSnapshot } from "./guards"

// trading-day indices, 0 = Wed
const WED = 0, THU = 1, FRI = 2, SAT = 3, SUN = 4, MON = 5, TUE = 6

const landing = (weekStart: string, list?: string[]) => Object.fromEntries(weekHolidays(weekStart, list).landing)

test("Christmas week 2026: Christmas Day and Boxing Day are stocked on the Thursday, Boxing Day observed moves to Tuesday", () => {
  const h = weekHolidays("2026-12-23")
  assert.deepEqual([...h.days].sort(), [FRI, SAT, MON])
  assert.deepEqual(landing("2026-12-23"), { [FRI]: THU, [SAT]: THU, [MON]: TUE })
})

test("New Year's Day 2027, a single Friday, is stocked on the Thursday; the weeks after work the same way", () => {
  // Thu 31 Dec 2026: every Friday supplier invoiced its Thursday and Friday together
  assert.deepEqual(landing("2026-12-30"), { [FRI]: THU })
  // Australia Day, Tue 26 Jan 2027: stocked on the Monday
  assert.deepEqual(landing("2027-01-20"), { [TUE]: MON })
  // Easter 2027, Good Friday to Easter Monday: four in a row, stocked on the Thursday
  assert.deepEqual(landing("2027-03-24"), { [FRI]: THU, [SAT]: THU, [SUN]: THU, [MON]: THU })
  // Labour Day, Mon 3 May 2027
  assert.deepEqual(landing("2027-04-28"), { [MON]: TUE })
  // an ordinary week
  assert.equal(weekHolidays("2027-02-03").days.size, 0)
  // Anzac Day 2027 is Mon 26 April (25 April is a Sunday): to the Tuesday
  assert.deepEqual(landing("2027-04-21"), { [MON]: TUE })
  // Christmas 2027 on a weekend: Sat 25 to Tue 28 Dec, all stocked on the Friday
  assert.deepEqual(landing("2027-12-22"), { [SAT]: FRI, [SUN]: FRI, [MON]: FRI, [TUE]: FRI })
})

test("a run of holidays across the week start lands on the open day after it when the day before is last week", () => {
  // made-up Tuesday and Wednesday holidays: the Wednesday's deliveries come Thursday
  assert.deepEqual(landing("2027-06-09", ["2027-06-08", "2027-06-09"]), { [WED]: THU })
})

test("onHolidays: nothing on a holiday, its usual once on the landing day, and a holiday the supplier did invoice stays put", () => {
  const h = weekHolidays("2026-12-23")
  const usual = [100, 200, 300, 400, 500, 600, 700]
  // Fri 300 + Sat 400 onto Thursday, Mon 600 onto Tuesday: the week still adds to 2,800
  assert.deepEqual(onHolidays(usual, h), [100, 900, 0, 0, 500, 0, 1300])
  // invoiced Monday: it delivered on the holiday, so Monday is not moved as well
  assert.deepEqual(onHolidays(usual, h, new Set([MON])), [100, 900, 0, 0, 500, 600, 700])
  assert.deepEqual(onHolidays(usual, NO_HOLIDAYS), usual)
})

// ---------------------------------------------------------------------------
// Sunday 27 Dec 2026, end to end through the code that ships. A Burleigh-shaped
// week, every history week the same so each figure can be worked by hand:
//   Bidfood Wed $1,000, Fri $2,000 (invoiced Sunday), Mon $1,800
//   Gold Coast Eggs Sat $800 and Mon $700, both invoiced Monday
//   The Provedores Thu $500, invoiced the same morning
//   Pixel Bread $300 every day, invoiced the same evening
// = $8,900 a week on $35,000 of takings ($5,000 a day).
// Christmas week: Bidfood's Wednesday, then a $3,000 Thursday stock-up, the
// Provedores and the eggs on Thursday; nothing Friday or Saturday; Pixel
// silent since Wednesday. Takings: Wed $5,000, Thu $4,000 tills + a $2,000 function,
// Christmas Day $35, Sat $7,965 tills + $1,100 Uber inc GST. The roster has
// Sun $8,000, Mon $7,000, Tue $7,000, so the week is $42,000: 1.2 usual weeks.

const DAY = 24 * 60 * 60 * 1000
const H = 60 * 60 * 1000
const WEEK_START = Date.UTC(2026, 11, 23) // Wed 23 Dec 2026, AEST date at UTC midnight
const at = (w: number, day: number, hour: number) => new Date(WEEK_START - w * 7 * DAY + day * DAY + hour * H - 10 * H)
const dateOf = (w: number, day: number) => new Date(WEEK_START - w * 7 * DAY + day * DAY)
const ymd = (w: number, day: number) => dateOf(w, day).toISOString().slice(0, 10)

type Inv = SpendSnapshotRows["invoiceHistory"][number]
const inv = (supplierName: string, w: number, day: number, amount: number, created: Date): Inv => ({
  supplierName, invoiceDate: dateOf(w, day), createdAt: created, venue: "BURLEIGH", subtotal: amount, total: amount * 1.1, gst: amount * 0.1,
})

function usualWeek(w: number): Inv[] {
  return [
    inv("Bidfood", w, WED, 1000, at(w, WED, 8)),
    inv("Bidfood", w, FRI, 2000, at(w, SUN, 12)),
    inv("Bidfood", w, MON, 1800, at(w, MON, 8)),
    inv("Gold Coast Eggs", w, SAT, 800, at(w, MON, 12)),
    inv("Gold Coast Eggs", w, MON, 700, at(w, MON, 12)),
    inv("The Provedores", w, THU, 500, at(w, THU, 10)),
    ...[WED, THU, FRI, SAT, SUN, MON, TUE].map((d) => inv("Pixel Bread", w, d, 300, at(w, d, 18))),
  ]
}

const CHRISTMAS_WEEK: Inv[] = [
  inv("Bidfood", 0, WED, 1000, at(0, WED, 8)),
  inv("Pixel Bread", 0, WED, 300, at(0, WED, 18)),
  inv("Bidfood", 0, THU, 3000, at(0, THU, 8)),
  inv("Gold Coast Eggs", 0, THU, 800, at(0, THU, 12)),
  inv("The Provedores", 0, THU, 500, at(0, THU, 10)),
]

const TILLS: Array<[number, number]> = [[WED, 5000], [THU, 4000], [FRI, 35], [SAT, 7965]]
const ROSTER = [5000, 6000, 0, 9000, 8000, 7000, 7000]

function christmasRows(now: Date, extra: Inv[] = []): SpendSnapshotRows {
  const weeks = [1, 2, 3, 4, 5, 6, 7, 8]
  return {
    invoices: [...CHRISTMAS_WEEK, ...extra].filter((i) => i.createdAt <= now),
    forecasts: [{ venue: "BURLEIGH", amount: 42000 }],
    targets: [{ venue: "BURLEIGH", targetPct: 25 }],
    cogsSupplierHistory: [],
    unassignedRaw: [],
    latestInvoiceByAlias: [],
    salesSummaries: TILLS.map(([d, amt]) => ({ date: dateOf(0, d), venue: "BURLEIGH" as const, totalRevenueExGst: amt, source: "EMAIL" as const })),
    salesHistory: weeks.flatMap((w) => [WED, THU, FRI, SAT, SUN, MON, TUE].map((d) => ({ date: dateOf(w, d), venue: "BURLEIGH" as const, totalRevenueExGst: 5000 }))),
    invoiceHistory: weeks.flatMap(usualWeek),
    uber: [{ date: ymd(0, SAT), venue: "BURLEIGH", salesIncGst: 1100 }],
    events: [{ date: ymd(0, THU), venue: "BURLEIGH", exGst: 2000 }],
    rosterDays: ROSTER.map((amount, d) => ({ date: ymd(0, d), venue: "BURLEIGH" as const, amount })),
  }
}

const christmas = (now: Date, extra: Inv[] = []) => {
  const snap = buildSpendSnapshot(christmasRows(now, extra), now)
  assert.deepEqual(checkSpendSnapshot(snap), [])
  return snap.buckets.find((b) => b.bucket === "BURLEIGH")!
}

test("27 Dec 2026, Sunday 5pm: no gross-up or gap for Christmas Day and Boxing Day, Monday's deliveries come Tuesday", () => {
  const b = christmas(at(0, SUN, 17))
  // Takings: tills + the function + Uber ex GST, and Christmas Day's $35 is
  // real, not an "incomplete" day priced at a usual Friday
  assert.equal(b.revenueToDateExGst, 20000)
  assert.equal(b.revenueDaysReported, 4)
  assert.deepEqual(b.revenueNotes, [])
  // the roster's Sunday to Tuesday: 8,000 + 7,000 + 7,000
  assert.equal(b.revenueProjectionMethod, "roster")
  assert.equal(b.projectedRevenueExGst, 42000)
  // Was +$1,211: the profile of a usual Wednesday to Saturday, whose Saturday
  // eggs are still out on a Sunday, grossed up days nobody delivered on.
  // Wednesday and Thursday are all in by Sunday, so nothing is added.
  assert.equal(b.spentToDate, 5600)
  assert.equal(b.estimatedSpentToDate, 5600)
  // Pixel's Thursday only, at 1.2 x $300 (was Thursday to Saturday)
  assert.deepEqual(b.overdueGapRows.map((r) => [r.supplier, r.amount, r.days.join("/")]), [["Pixel Bread", 360, "Thu"]])
  // Still to come: Pixel's Sunday, and Monday's Bidfood, eggs and bread on Tuesday.
  // Saturday's eggs were stocked on Thursday: not added again.
  assert.deepEqual(
    b.stillToCome.map((r) => [r.supplier, r.amount, r.days.join("/")]),
    [["Bidfood", 2160, "Tue"], ["Pixel Bread", 1080, "Sun/Tue"], ["Gold Coast Eggs", 840, "Tue"]]
  )
  assert.equal(b.usualStillToCome, 4080)
  assert.equal(b.projectedEndOfWeek, 10040)
})

test("Christmas week: Monday (the holiday) and Tuesday read the same week as Sunday; Monday's deliveries are never dropped or doubled", () => {
  const sun = christmas(at(0, SUN, 17))
  const mon = christmas(at(0, MON, 9))
  // Sunday's bread moved from still to come to the gap overnight; nothing else moved
  assert.equal(mon.overdueGap, 720)
  assert.equal(mon.usualStillToCome, 3720)
  assert.equal(mon.projectedEndOfWeek, sun.projectedEndOfWeek)
  // Tuesday morning, nothing new: Monday's usual is still to come on Tuesday
  const tueEmpty = christmas(at(0, TUE, 9))
  assert.equal(tueEmpty.projectedEndOfWeek, sun.projectedEndOfWeek)
  assert.equal(tueEmpty.stillToCome.find((r) => r.supplier === "Bidfood")?.amount, 2160)
  // Bidfood's Tuesday drop is in: Monday and Tuesday are done for Bidfood, once
  const tue = christmas(at(0, TUE, 9), [inv("Bidfood", 0, TUE, 2000, at(0, TUE, 8))])
  assert.equal(tue.stillToCome.find((r) => r.supplier === "Bidfood"), undefined)
  assert.equal(tue.usualStillToCome, 1560)
  assert.equal(tue.projectedEndOfWeek, 9880)
})

test("Christmas week with no roster from Shifts: the weekday share still counts Christmas Day's $35 as it is", () => {
  const now = at(0, SUN, 17)
  const snap = buildSpendSnapshot({ ...christmasRows(now), rosterDays: [] }, now)
  const b = snap.buckets.find((x) => x.bucket === "BURLEIGH")!
  assert.equal(b.revenueProjectionMethod, "forecast")
  // flat history: Sun to Tue are 3/7 of the $42,000 forecast, Friday is not forecast again
  assert.equal(b.projectedRevenueExGst, 38000)
})

// ---------------------------------------------------------------------------
// The rule since 1 Jan 2027 (test guard): every holiday, single or a run, is
// stocked on the open day before; only when that day is a Sunday does it come
// the next open day. Made-up holidays in the week of Wed 9 Jun 2027.

test("a single holiday on each weekday: the day before, except Monday (Sunday before, so Tuesday) and the week's first day", () => {
  const one = (ymd: string) => landing("2027-06-09", [ymd])
  assert.deepEqual(one("2027-06-10"), { [THU]: WED })
  assert.deepEqual(one("2027-06-11"), { [FRI]: THU })
  // not the Sunday after
  assert.deepEqual(one("2027-06-12"), { [SAT]: FRI })
  assert.deepEqual(one("2027-06-13"), { [SUN]: SAT })
  // the Sunday before is not a delivery day
  assert.deepEqual(one("2027-06-14"), { [MON]: TUE })
  assert.deepEqual(one("2027-06-15"), { [TUE]: MON })
  // Wednesday: the Tuesday before is last week, so Thursday
  assert.deepEqual(one("2027-06-09"), { [WED]: THU })
})

test("runs: Sunday and Monday are stocked on the Saturday; Monday and Tuesday have only the Sunday left in the week", () => {
  assert.deepEqual(landing("2027-06-09", ["2027-06-13", "2027-06-14"]), { [SUN]: SAT, [MON]: SAT })
  // the Sunday before is skipped for the day after, but that is next week's Wednesday
  assert.deepEqual(landing("2027-06-09", ["2027-06-14", "2027-06-15"]), { [MON]: SUN, [TUE]: SUN })
})

test("a holiday listed twice, or one in another week, changes nothing", () => {
  const h = weekHolidays("2027-06-09", ["2027-06-11", "2027-06-11", "2027-06-02", "2027-06-16"])
  assert.deepEqual([...h.days], [FRI])
  assert.deepEqual(Object.fromEntries(h.landing), { [FRI]: THU })
})

test("every week of the real list to the end of 2027: a holiday lands in the week, never on a holiday, and the usual week still adds up", () => {
  const usual = [1000, 500, 2000, 800, 356, 1800, 350]
  const total = usual.reduce((a, b) => a + b, 0)
  for (let t = Date.UTC(2026, 11, 23); t <= Date.UTC(2027, 11, 29); t += 7 * 24 * 60 * 60 * 1000) {
    const week = new Date(t).toISOString().slice(0, 10)
    const h = weekHolidays(week)
    for (const d of h.days) {
      const land = h.landing.get(d)
      assert.ok(land != null && land >= 0 && land <= 6, `${week} day ${d} has nowhere to land`)
      assert.ok(!h.days.has(land), `${week} day ${d} lands on a holiday`)
    }
    const out = onHolidays(usual, h)
    assert.equal(out.reduce((a, b) => a + b, 0), total, week)
    for (const d of h.days) assert.equal(out[d], 0, week)
  }
})

test("New Year's week 2027: Friday's usual is on the Thursday, once, and nothing is added to the Saturday", () => {
  const h = weekHolidays("2026-12-30")
  // Bidfood-shaped: Thu 1,118, Fri 1,942, Sat 900
  assert.deepEqual(onHolidays([0, 1118, 1942, 900, 0, 1800, 350], h), [0, 3060, 0, 900, 0, 1800, 350])
})
