import { test } from "node:test"
import assert from "node:assert/strict"
import {
  aboveUsual,
  deliveryDays,
  forecastScale,
  historyWeek,
  itemUsual,
  nextDelivery,
  roundOrderQty,
  suggestQty,
  tradingDayIdx,
  usualWeekTakings,
} from "./usual"

// This week starts Wed 2 Dec 2026 (a @db.Date: UTC midnight of the AEST day).
const WEEK = new Date("2026-12-02T00:00:00Z")
const day = (iso: string) => new Date(`${iso}T00:00:00Z`)
/** The same weekday in each of the n weeks before WEEK; offset 0 = Wed. */
function everyWeek(offset: number, n = 8): Date[] {
  return Array.from({ length: n }, (_, w) => new Date(WEEK.getTime() - (w + 1) * 7 * 86_400_000 + offset * 86_400_000))
}

test("trading days run Wed 0 to Tue 6", () => {
  assert.equal(tradingDayIdx(day("2026-12-02")), 0) // Wed
  assert.equal(tradingDayIdx(day("2026-12-03")), 1) // Thu
  assert.equal(tradingDayIdx(day("2026-12-08")), 6) // Tue
})

test("history weeks: 0 is the week just gone, this week and older than 8 are out", () => {
  assert.equal(historyWeek(day("2026-12-01"), WEEK), 0) // Tue just gone
  assert.equal(historyWeek(day("2026-11-25"), WEEK), 0) // last Wed
  assert.equal(historyWeek(day("2026-11-24"), WEEK), 1)
  assert.equal(historyWeek(day("2026-12-02"), WEEK), -1) // this week
  assert.equal(historyWeek(day("2026-10-06"), WEEK), -1) // 9 weeks back
})

test("coffee: 48 kg most Wednesdays averages over all 8 weeks", () => {
  const kg = [48, 48, 48, 42, 36, 54, 60, 72]
  const u = itemUsual(everyWeek(0).map((date, i) => ({ date, qty: kg[i] })), WEEK)
  assert.equal(u.weeksSeen[0], 8)
  assert.equal(u.perDay[0], 51)
  assert.equal(u.weekly, 51)
  const s = suggestQty(u, 0, 1, "kg")
  assert.equal(s.suggested, 51)
  assert.ok(aboveUsual(72, s), "72 kg is flagged against a usual 51")
  assert.equal(aboveUsual(52, s), null)
})

test("a weekday it came on only twice gets no suggestion, but the weekly usual stays", () => {
  const u = itemUsual(everyWeek(2, 2).map((date) => ({ date, qty: 4 })), WEEK)
  const s = suggestQty(u, 2, 1, null)
  assert.equal(s.suggested, null)
  assert.equal(s.usual, null)
  assert.equal(s.weekly, 1)
  // 6 against a usual week of 1 is well above
  assert.ok(aboveUsual(6, s))
})

test("suggestions follow the forecast, clamped, and round to packs", () => {
  const u = itemUsual(everyWeek(1).map((date) => ({ date, qty: 10 })), WEEK)
  assert.equal(suggestQty(u, 1, 0.8, null).suggested, 8)
  assert.equal(suggestQty(u, 1, 0.83, "kg").suggested, 8.5)
  assert.equal(forecastScale(70_000, 100_000), 0.7)
  assert.equal(forecastScale(10_000, 100_000), 0.5)
  assert.equal(forecastScale(300_000, 100_000), 1.5)
  assert.equal(forecastScale(null, 100_000), 1)
  assert.equal(forecastScale(90_000, null), 1)
  assert.equal(roundOrderQty(2.4, null), 2)
  assert.equal(roundOrderQty(2.3, "kg"), 2.5)
})

test("delivery days need 3 of 8 weeks; the next one wraps into next week after Tuesday", () => {
  const dates = [...everyWeek(1), ...everyWeek(5, 2)] // Thu every week, Mon twice
  const days = deliveryDays(dates, WEEK)
  assert.deepEqual(days, [false, true, false, false, false, false, false])
  assert.deepEqual(nextDelivery(days, 0), { idx: 1, nextWeek: false }) // Wed -> Thu
  assert.deepEqual(nextDelivery(days, 1), { idx: 1, nextWeek: true }) // Thu -> next Thu
  assert.deepEqual(nextDelivery(days, 6), { idx: 1, nextWeek: true }) // Tue -> Thu
  assert.equal(nextDelivery([false, false, false, false, false, false, false], 3), null)
})

test("a usual week of takings only counts weeks with 6+ days on file", () => {
  const rows = [
    ...everyWeek(0).flatMap((wed) => Array.from({ length: 7 }, (_, d) => ({ date: new Date(wed.getTime() + d * 86_400_000), amount: 1000 }))),
  ]
  assert.equal(usualWeekTakings(rows, WEEK), 7000)
  // a gappy week (2 days) is left out instead of dragging the usual down
  const gappy = rows.filter((r) => !(historyWeek(r.date, WEEK) === 0 && tradingDayIdx(r.date) > 1))
  assert.equal(usualWeekTakings(gappy, WEEK), 7000)
  assert.equal(usualWeekTakings([], WEEK), null)
})

test("every weekday maps to its trading day, and the 8-week window ends on the right Wednesday", () => {
  // Wed 2 Dec ... Tue 8 Dec 2026
  const idx = ["02", "03", "04", "05", "06", "07", "08"].map((dd) => tradingDayIdx(day(`2026-12-${dd}`)))
  assert.deepEqual(idx, [0, 1, 2, 3, 4, 5, 6])
  // Oldest day in: Wed 7 Oct (8 weeks back); Tue 6 Oct is out
  assert.equal(historyWeek(day("2026-10-07"), WEEK), 7)
  assert.equal(historyWeek(day("2026-10-06"), WEEK), -1)
  // An item bought only on the oldest Wednesday still averages over all 8 weeks
  const u = itemUsual([{ date: day("2026-10-07"), qty: 16 }, { date: day("2026-10-06"), qty: 99 }], WEEK)
  assert.equal(u.perDay[0], 2)
  assert.equal(u.weeksSeen[0], 1)
  assert.equal(u.weekly, 2)
})

test("a credit line (negative quantity) never adds to the usual", () => {
  const u = itemUsual([...everyWeek(1).map((date) => ({ date, qty: 4 })), { date: everyWeek(1)[0], qty: -4 }], WEEK)
  assert.equal(u.perDay[1], 4)
  assert.equal(u.weeksSeen[1], 8)
})
