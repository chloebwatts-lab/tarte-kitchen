import { test } from "node:test"
import assert from "node:assert/strict"
import { cogsTargetFor, isSummerWeek, SUMMER_BANDS, summerBand } from "./summer"

test("a week is summer when its Saturday is between 26 Dec and 25 Jan", () => {
  assert.equal(isSummerWeek("2026-12-16"), false) // Sat 19 Dec
  assert.equal(isSummerWeek("2026-12-23"), true) // Sat 26 Dec
  assert.equal(isSummerWeek("2026-12-30"), true)
  assert.equal(isSummerWeek("2027-01-20"), true) // Sat 23 Jan
  assert.equal(isSummerWeek("2027-01-27"), false) // Sat 30 Jan
  assert.equal(isSummerWeek(new Date("2026-12-23T00:00:00Z")), true)
  assert.equal(isSummerWeek(null), false)
  assert.equal(isSummerWeek("not a date"), false)
})

test("summer bands add up under the all-in ceilings (Burleigh 35, Currumbin 36)", () => {
  const sum = (v: "BURLEIGH" | "BEACH_HOUSE") => Object.values(SUMMER_BANDS[v]!).reduce((s, b) => s + b.max, 0)
  assert.ok(sum("BURLEIGH") < 35)
  assert.ok(sum("BEACH_HOUSE") < 36)
  for (const v of ["BURLEIGH", "BEACH_HOUSE"] as const) for (const b of Object.values(SUMMER_BANDS[v]!)) assert.ok(b.min <= b.max)
})

test("summerBand and cogsTargetFor only change summer weeks", () => {
  assert.deepEqual(summerBand("BURLEIGH", "chefsKp", "2026-12-30"), SUMMER_BANDS.BURLEIGH!.chefsKp)
  assert.equal(summerBand("BURLEIGH", "chefsKp", "2026-12-16"), null)
  assert.equal(summerBand("TEA_GARDEN", "chefsKp", "2026-12-30"), null)
  assert.equal(summerBand("BURLEIGH", "other", "2026-12-30"), null)
  assert.equal(cogsTargetFor("BURLEIGH", "2026-12-30", 27), 25)
  assert.equal(cogsTargetFor("BEACH_HOUSE", "2026-12-30", 28), 26)
  assert.equal(cogsTargetFor("TEA_GARDEN", "2026-12-30", 28), 26)
  assert.equal(cogsTargetFor("BURLEIGH", "2027-01-27", 27), 27)
  assert.equal(cogsTargetFor("BOTH", "2026-12-30", null), null)
})
