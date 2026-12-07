import { test } from "node:test"
import assert from "node:assert/strict"
import { cogsTargetFor, isSummerWeek, SUMMER_BANDS } from "./summer"
import { bucketTargets } from "@/lib/labour/buckets"
import { venueWageTarget } from "@/lib/labour/recovery"
import { buildLiveLabourSnapshot, type LiveLabourRows } from "@/lib/labour/live"
import { currentTarteWeekRange, lastCompletedTarteWeek, startOfTarteWeekUtc, weekStartWedIso } from "@/lib/dates"

/** An instant from a Brisbane date and clock time. */
const at = (date: string, hhmm: string) => new Date(new Date(`${date}T${hhmm}:00Z`).getTime() - 10 * 3600_000)

const USUAL = {
  BURLEIGH: [
    ["chefsKp", 11.5, 12],
    ["fohBarista", 20.5, 21],
    ["pastry", 4.75, 5.25],
  ],
  BEACH_HOUSE: [
    ["chefsKp", 12.5, 13.5],
    ["fohBarista", 21.5, 22.5],
    ["pastry", 2.5, 3],
  ],
} as const

const bands = (v: "BURLEIGH" | "BEACH_HOUSE", wk?: string | Date | null) => bucketTargets(v, wk).map((t) => [t.key, t.min, t.max])

test("bucketTargets: no week, null, and every week outside the window keep the usual bands", () => {
  for (const v of ["BURLEIGH", "BEACH_HOUSE"] as const) {
    assert.deepEqual(bands(v), USUAL[v])
    assert.deepEqual(bands(v, null), USUAL[v])
    for (const wk of ["2026-12-02", "2026-12-09", "2026-12-16", "2027-01-27", "2027-02-03", "2025-12-24"]) assert.deepEqual(bands(v, wk), USUAL[v], `${v} ${wk}`)
  }
  assert.deepEqual(bucketTargets("TEA_GARDEN", "2026-12-30"), [])
  assert.deepEqual(bucketTargets("BOTH", "2026-12-30"), [])
})

test("bucketTargets: summer weeks get the summer bands, labels and order unchanged", () => {
  const b = bucketTargets("BURLEIGH", "2026-12-23")
  assert.deepEqual(b.map((t) => [t.key, t.label, t.min, t.max]), [
    ["chefsKp", "Chefs + KP", 10, 10.5],
    ["fohBarista", "FOH + Barista", 18, 18.5],
    ["pastry", "Pastry", 4, 4.5],
  ])
  assert.deepEqual(bands("BEACH_HOUSE", "2027-01-20"), [
    ["chefsKp", 11.5, 12],
    ["fohBarista", 20, 20.5],
    ["pastry", 2.25, 2.5],
  ])
  // Never mutates the usual list for the next caller.
  assert.deepEqual(bands("BURLEIGH"), USUAL.BURLEIGH)
})

test("venueWageTarget: 38.25 / 39 outside summer, 33.5 / 35 inside", () => {
  assert.equal(venueWageTarget("BURLEIGH"), 38.25)
  assert.equal(venueWageTarget("BEACH_HOUSE"), 39)
  assert.equal(venueWageTarget("BURLEIGH", "2026-12-16"), 38.25)
  assert.equal(venueWageTarget("BURLEIGH", "2026-12-23"), 33.5)
  assert.equal(venueWageTarget("BEACH_HOUSE", "2027-01-20"), 35)
  assert.equal(venueWageTarget("BEACH_HOUSE", "2027-01-27"), 39)
  assert.equal(venueWageTarget("TEA_GARDEN", "2026-12-30"), null)
})

test("week keys from the real date helpers: Wednesday early hours AEST are Tuesday in UTC", () => {
  // Last minute of Tue 22 Dec AEST: still the week of Wed 16 Dec (Sat 19 Dec), not summer.
  assert.equal(weekStartWedIso(at("2026-12-22", "23:59")), "2026-12-16")
  assert.equal(isSummerWeek(startOfTarteWeekUtc(at("2026-12-22", "23:59"))), false)
  // 12:30 am Wed 23 Dec AEST is 2:30 pm Tue 22 Dec UTC: the summer week already.
  assert.equal(isSummerWeek(startOfTarteWeekUtc(at("2026-12-23", "00:30"))), true)
  assert.equal(isSummerWeek(weekStartWedIso(at("2026-12-23", "00:30"))), true)
  // Last minute of Tue 26 Jan AEST: still the week of Wed 20 Jan, summer.
  assert.equal(isSummerWeek(currentTarteWeekRange(at("2027-01-26", "23:59")).start), true)
  // Wed 27 Jan 4 am bakery start: back on the usual targets.
  assert.equal(isSummerWeek(currentTarteWeekRange(at("2027-01-27", "04:00")).start), false)
  // A timestamped key string reads its date part only.
  assert.equal(isSummerWeek("2026-12-23T00:00:00.000Z"), true)
  assert.equal(isSummerWeek(new Date("not a date")), false)
  assert.equal(isSummerWeek(""), false)
})

test("digest COGS target: the Friday digests that close summer weeks use 25 / 26", () => {
  const friday = (date: string) => lastCompletedTarteWeek(at(date, "07:00")).start
  // Fri 25 Dec digest closes the week of Wed 16 Dec: usual.
  assert.equal(cogsTargetFor("BURLEIGH", friday("2026-12-25"), 27), 27)
  // Fri 1 Jan closes Wed 23 Dec to Tue 29 Dec: summer.
  assert.equal(cogsTargetFor("BURLEIGH", friday("2027-01-01"), 27), 25)
  assert.equal(cogsTargetFor("BEACH_HOUSE", friday("2027-01-01"), 28), 26)
  // Fri 29 Jan closes Wed 20 Jan: still summer. Fri 5 Feb closes Wed 27 Jan: usual.
  assert.equal(cogsTargetFor("BURLEIGH", friday("2027-01-29"), 27), 25)
  assert.equal(cogsTargetFor("BURLEIGH", friday("2027-02-05"), 27), 27)
  // No stored row and not summer: stays null (renderer shows a dash).
  assert.equal(cogsTargetFor("BURLEIGH", friday("2027-02-05"), null), null)
  // No stored row in summer: the summer number still applies.
  assert.equal(cogsTargetFor("BURLEIGH", friday("2027-01-01"), null), 25)
})

function emptyRows(): LiveLabourRows {
  return { labourShifts: [], pos: [], uber: [], events: [], forecasts: [], hourlyHistory: [], labourMultiplier: 1.12 }
}

test("live wages grade the summer week on the summer bands, the week before on the usual ones", () => {
  const bandsAt = (now: Date, venue: "BURLEIGH" | "BEACH_HOUSE") =>
    buildLiveLabourSnapshot(emptyRows(), now).venues.find((v) => v.venue === venue)!.buckets.map((b) => [b.key, b.target?.min, b.target?.max])
  // Tue 22 Dec 9 pm AEST: week of 16 Dec.
  assert.deepEqual(bandsAt(at("2026-12-22", "21:00"), "BURLEIGH"), USUAL.BURLEIGH)
  // Wed 23 Dec 5 am AEST (Tue 7 pm UTC): summer week.
  const s = bandsAt(at("2026-12-23", "05:00"), "BURLEIGH")
  assert.deepEqual(s, Object.entries(SUMMER_BANDS.BURLEIGH!).map(([k, b]) => [k, b.min, b.max]))
  assert.deepEqual(bandsAt(at("2027-01-21", "12:00"), "BEACH_HOUSE"), Object.entries(SUMMER_BANDS.BEACH_HOUSE!).map(([k, b]) => [k, b.min, b.max]))
  assert.deepEqual(bandsAt(at("2027-01-27", "06:00"), "BEACH_HOUSE"), USUAL.BEACH_HOUSE)
  // The snapshot's weekStart, which the numbers page hands to venueWageTarget, agrees.
  const snap = buildLiveLabourSnapshot(emptyRows(), at("2026-12-23", "05:00"))
  assert.equal(snap.weekStart, "2026-12-23")
  assert.equal(venueWageTarget("BURLEIGH", snap.weekStart), 33.5)
})
