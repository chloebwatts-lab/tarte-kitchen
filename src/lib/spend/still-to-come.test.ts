import { test } from "node:test"
import assert from "node:assert/strict"
import { usualStillToCome, STILL_TO_COME_MIN_ROW, type SupplierDayRow } from "./still-to-come"
import { weekHolidays } from "./holidays"

// trading-day indices, 0 = Wed
const WED = 0, FRI = 2, SUN = 4, MON = 5, TUE = 6
const none = new Map<string, Set<number>>()

/** The same delivery every history week 0..weeks-1. */
function weekly(supplier: string, day: number, amount: number, weeks = 8): SupplierDayRow[] {
  return Array.from({ length: weeks }, (_, week) => ({ supplier, week, day, amount }))
}

// Burleigh's standing Monday and Tuesday, roughly as the 8 weeks to 14 Oct 2026 had it
const BURLEIGH: SupplierDayRow[] = [
  ...weekly("Bidfood", FRI, 2200),
  ...weekly("Bidfood", MON, 1800),
  ...weekly("Bidfood", TUE, 350),
  ...weekly("Eustralis", MON, 1200),
  ...weekly("Eustralis", TUE, 170),
  ...weekly("Gold Coast Eggs", FRI, 860),
  ...weekly("Gold Coast Eggs", MON, 670),
  ...weekly("Son of a Bunn", MON, 450),
  ...weekly("Pixel Bread", SUN, 356),
  ...weekly("Pixel Bread", MON, 262),
  ...weekly("Pixel Bread", TUE, 290),
  ...weekly("EasyVend", SUN, 1385),
]

const ALL_WEEKS = [0, 1, 2, 3, 4, 5, 6, 7]

test("Sunday: Monday and Tuesday's usual still to come, plus Sunday's from suppliers not in yet", () => {
  // Sunday 5pm: EasyVend's Sunday milk is in, Pixel's Sunday bread is not
  const r = usualStillToCome({
    history: BURLEIGH,
    weeks: ALL_WEEKS,
    scale: 1,
    todayIdx: SUN,
    invoiced: new Map([["EasyVend", new Set([SUN])]]),
  })!
  const by = Object.fromEntries(r.rows.map((x) => [x.supplier, x]))
  assert.equal(by.Bidfood.amount, 2150)
  assert.deepEqual(by.Bidfood.days, ["Mon", "Tue"])
  assert.equal(by.Eustralis.amount, 1370)
  assert.equal(by["Gold Coast Eggs"].amount, 670) // Friday's eggs are not to come
  assert.equal(by["Pixel Bread"].amount, 908)
  assert.deepEqual(by["Pixel Bread"].days, ["Sun", "Mon", "Tue"])
  assert.equal(by.EasyVend, undefined) // already delivered today
  assert.equal(r.total, 2150 + 1370 + 670 + 450 + 908)
  // biggest first
  assert.deepEqual(r.rows.map((x) => x.supplier), ["Bidfood", "Eustralis", "Pixel Bread", "Gold Coast Eggs", "Son of a Bunn"])
})

test("a supplier that has invoiced for today is done for today, not for the days after", () => {
  const before = usualStillToCome({ history: BURLEIGH, weeks: ALL_WEEKS, scale: 1, todayIdx: MON, invoiced: none })!
  const after = usualStillToCome({ history: BURLEIGH, weeks: ALL_WEEKS, scale: 1, todayIdx: MON, invoiced: new Map([["Bidfood", new Set([MON])]]) })!
  const bid = (r: typeof before) => r.rows.find((x) => x.supplier === "Bidfood")!
  assert.equal(bid(before).amount, 2150)
  assert.equal(bid(after).amount, 350)
  assert.deepEqual(bid(after).days, ["Tue"])
  assert.equal(before.total - after.total, 1800)
})

test("Tuesday: only Tuesday's usual is left; with everyone in, nothing is", () => {
  const tue = usualStillToCome({ history: BURLEIGH, weeks: ALL_WEEKS, scale: 1, todayIdx: TUE, invoiced: none })!
  assert.equal(tue.total, 350 + 170 + 290)
  const allIn = new Map(["Bidfood", "Eustralis", "Pixel Bread"].map((s) => [s, new Set([TUE])]))
  assert.deepEqual(usualStillToCome({ history: BURLEIGH, weeks: ALL_WEEKS, scale: 1, todayIdx: TUE, invoiced: allIn }), { total: 0, rows: [] })
})

test("Wednesday morning: the whole usual week is still to come, and it adds up to a usual week", () => {
  const r = usualStillToCome({ history: BURLEIGH, weeks: ALL_WEEKS, scale: 1, todayIdx: WED, invoiced: none })!
  const week = BURLEIGH.reduce((s, x) => s + x.amount, 0) / 8
  assert.equal(r.total, Math.round(week * 100) / 100)
})

test("scaled to this week's trade: a 10% busier week expects 10% more deliveries", () => {
  const base = usualStillToCome({ history: BURLEIGH, weeks: ALL_WEEKS, scale: 1, todayIdx: SUN, invoiced: none })!
  const busy = usualStillToCome({ history: BURLEIGH, weeks: ALL_WEEKS, scale: 1.1, todayIdx: SUN, invoiced: none })!
  assert.ok(Math.abs(busy.total - base.total * 1.1) < 0.05, `${busy.total} vs ${base.total * 1.1}`)
})

test("averages over the weeks given: an occasional supplier counts at its weekly average, left-out weeks do not count", () => {
  // Marrow Meats on two Mondays of eight: $300 a Monday on average
  const rows = [...weekly("Marrow Meats", MON, 1200, 2)]
  const r = usualStillToCome({ history: rows, weeks: ALL_WEEKS, scale: 1, todayIdx: SUN, invoiced: none })!
  assert.equal(r.total, 300)
  // Week 7 left out (takings missing that week): its spend is ignored and the average is over 7 weeks
  const withGap = [...weekly("Bidfood", MON, 1400, 7), { supplier: "Bidfood", week: 7, day: MON, amount: 99999 }]
  const g = usualStillToCome({ history: withGap, weeks: [0, 1, 2, 3, 4, 5, 6], scale: 1, todayIdx: SUN, invoiced: none })!
  assert.equal(g.total, 1400)
})

test("credit notes net off inside a supplier; a net credit or a few cents is not 'still to come'", () => {
  const rows: SupplierDayRow[] = [
    ...weekly("The Provedores", MON, 800),
    ...weekly("The Provedores", MON, -500), // weekly credit on the same run
    ...weekly("Pacific Wholesale", SUN, -62),
    ...weekly("Coastal Fresh", TUE, 0.5),
  ]
  const r = usualStillToCome({ history: rows, weeks: ALL_WEEKS, scale: 1, todayIdx: SUN, invoiced: none })!
  assert.deepEqual(r.rows.map((x) => [x.supplier, x.amount]), [["The Provedores", 300]])
  assert.equal(r.total, 300)
  for (const x of r.rows) assert.ok(x.amount >= STILL_TO_COME_MIN_ROW)
})

test("rows add to the total to the cent, whatever the scale", () => {
  for (const scale of [0.7, 1, 1.0333, 1.37]) {
    for (let todayIdx = WED; todayIdx <= TUE; todayIdx++) {
      const r = usualStillToCome({ history: BURLEIGH, weeks: ALL_WEEKS, scale, todayIdx, invoiced: none })!
      const sum = Math.round(r.rows.reduce((s, x) => s + x.amount, 0) * 100) / 100
      assert.equal(r.total, sum, `scale ${scale} day ${todayIdx}`)
      for (const x of r.rows) assert.ok(Number.isFinite(x.amount) && x.amount > 0)
    }
  }
})

test("no history weeks or a broken scale is no estimate, not zero", () => {
  assert.equal(usualStillToCome({ history: BURLEIGH, weeks: [], scale: 1, todayIdx: SUN, invoiced: none }), null)
  for (const scale of [0, -1, NaN, Infinity]) {
    assert.equal(usualStillToCome({ history: BURLEIGH, weeks: ALL_WEEKS, scale, todayIdx: SUN, invoiced: none }), null, `scale ${scale}`)
  }
})

test("an out-of-range day is clamped, and the input rows are not changed", () => {
  const copy = JSON.parse(JSON.stringify(BURLEIGH))
  const late = usualStillToCome({ history: BURLEIGH, weeks: ALL_WEEKS, scale: 1, todayIdx: 9, invoiced: none })!
  assert.deepEqual(late, usualStillToCome({ history: BURLEIGH, weeks: ALL_WEEKS, scale: 1, todayIdx: TUE, invoiced: none }))
  const early = usualStillToCome({ history: BURLEIGH, weeks: ALL_WEEKS, scale: 1, todayIdx: -3, invoiced: none })!
  assert.deepEqual(early, usualStillToCome({ history: BURLEIGH, weeks: ALL_WEEKS, scale: 1, todayIdx: WED, invoiced: none }))
  assert.deepEqual(BURLEIGH, copy)
})

test("byDay: the order pages' per-day usual, zero for days gone and days already invoiced, adding to the row", () => {
  const r = usualStillToCome({ history: BURLEIGH, weeks: ALL_WEEKS, scale: 1, todayIdx: MON, invoiced: new Map([["Bidfood", new Set([MON])]]) })!
  const bid = r.rows.find((x) => x.supplier === "Bidfood")!
  // Friday is gone, Monday is invoiced, Tuesday is still to come
  assert.deepEqual(bid.byDay, [0, 0, 0, 0, 0, 0, 350])
  for (const row of r.rows) {
    assert.equal(row.byDay?.length, 7)
    const sum = Math.round((row.byDay ?? []).reduce((a, b) => a + b, 0) * 100) / 100
    assert.equal(sum, row.amount, row.supplier)
  }
})

test("Christmas week 2026: Monday's usual is still to come on Tuesday, once, and Friday and Saturday's were stocked on Thursday", () => {
  const holidays = weekHolidays("2026-12-23")
  const sun = usualStillToCome({ history: BURLEIGH, weeks: ALL_WEEKS, scale: 1, todayIdx: SUN, invoiced: none, holidays })!
  const row = (r: typeof sun, s: string) => r.rows.find((x) => x.supplier === s)
  // Bidfood: Monday 1,800 + Tuesday 350 on Tuesday; Friday's 2,200 went to Thursday, gone
  assert.deepEqual([row(sun, "Bidfood")!.amount, row(sun, "Bidfood")!.days], [2150, ["Tue"]])
  assert.deepEqual(row(sun, "Bidfood")!.byDay, [0, 0, 0, 0, 0, 0, 2150])
  // the week's total is the same as without the holidays, less Friday's (gone by Sunday)
  const plain = usualStillToCome({ history: BURLEIGH, weeks: ALL_WEEKS, scale: 1, todayIdx: SUN, invoiced: none })!
  assert.equal(sun.total, plain.total)
  // Tuesday, nothing in: Monday's usual has not been dropped
  const tue = usualStillToCome({ history: BURLEIGH, weeks: ALL_WEEKS, scale: 1, todayIdx: TUE, invoiced: none, holidays })!
  assert.equal(row(tue, "Eustralis")!.amount, 1370)
  // Eustralis invoiced Tuesday: Monday and Tuesday done, not counted again
  const tueIn = usualStillToCome({ history: BURLEIGH, weeks: ALL_WEEKS, scale: 1, todayIdx: TUE, invoiced: new Map([["Eustralis", new Set([TUE])]]), holidays })!
  assert.equal(row(tueIn, "Eustralis"), undefined)
  // Pixel delivered on the Monday holiday itself: its Monday stays done there, only Tuesday is to come
  const pixelMon = usualStillToCome({ history: BURLEIGH, weeks: ALL_WEEKS, scale: 1, todayIdx: TUE, invoiced: new Map([["Pixel Bread", new Set([MON])]]), holidays })!
  assert.equal(row(pixelMon, "Pixel Bread")!.amount, 290)
})

test("New Year's week 2027: Friday's usual comes with Thursday's, and is not still to come again on the Saturday", () => {
  const THU = 1, SAT = 3
  const holidays = weekHolidays("2026-12-30")
  const history = [...BURLEIGH, ...weekly("Bidfood", THU, 1100), ...weekly("Bidfood", SAT, 900)]
  const at = (todayIdx: number, invoiced: Map<string, Set<number>> = none) =>
    usualStillToCome({ history, weeks: ALL_WEEKS, scale: 1, todayIdx, invoiced, holidays })!
  const bidfood = (r: ReturnType<typeof at>) => r.rows.find((x) => x.supplier === "Bidfood")!
  // Thursday morning, nothing in: Thursday 1,100 + Friday 2,200 on the Thursday, nothing on the holiday
  assert.deepEqual(bidfood(at(THU)).byDay, [0, 3300, 0, 900, 0, 1800, 350])
  // Thursday's invoice is in (it carried Friday's): only Saturday, Monday and Tuesday are left.
  // Before 1 Jan 2027 Friday's 2,200 was added to the Saturday as well.
  const thuIn = at(THU, new Map([["Bidfood", new Set([THU])]]))
  assert.deepEqual(bidfood(thuIn).byDay, [0, 0, 0, 900, 0, 1800, 350])
  assert.equal(bidfood(thuIn).amount, 3050)
  // the holiday itself and the Saturday: the same as a week with no holiday, Friday is never added back
  const plain = (todayIdx: number) => usualStillToCome({ history, weeks: ALL_WEEKS, scale: 1, todayIdx, invoiced: none })!
  assert.equal(at(FRI).total, plain(SAT).total)
  assert.equal(at(SAT).total, plain(SAT).total)
  assert.deepEqual(bidfood(at(SAT)).byDay, [0, 0, 0, 900, 0, 1800, 350])
})
