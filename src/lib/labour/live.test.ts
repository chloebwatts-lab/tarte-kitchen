import { test, describe } from "node:test"
import assert from "node:assert/strict"
import { buildLiveLabourSnapshot, shareOfDayDone, type LiveLabourRows } from "./live"
import { labourRowsFromFeed, parseRosterDays } from "../shifts/labour"

/**
 * Trading week Wed 11 to Tue 17 Nov 2026. "Now" is Sunday 15 Nov, 10:00 am
 * in Brisbane (00:00 UTC), so Wed to Sat are finished days.
 */
const NOW = new Date("2026-11-15T00:00:00Z")
const MULT = 1.12
const WEEK = ["2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14", "2026-11-15", "2026-11-16", "2026-11-17"]
const LOCKED = WEEK.slice(0, 4)

/** An instant from a Brisbane date and clock time. */
const at = (date: string, hhmm: string) => new Date(new Date(`${date}T${hhmm}:00Z`).getTime() - 10 * 3600_000)

type Shift = LiveLabourRows["labourShifts"][number]
const sheet = (date: string, from: string, to: string, cost: number, area = "Kitchen"): Shift => ({ venue: "BURLEIGH", area, cost, source: "TIMESHEET", shiftStart: at(date, from), shiftEnd: at(date, to) })
const roster = (date: string, from: string, to: string, cost: number, area = "Kitchen"): Shift => ({ venue: "BURLEIGH", area, cost, source: "ROSTER", shiftStart: at(date, from), shiftEnd: at(date, to) })
const salary = (date: string, cost: number): Shift => ({ venue: "BURLEIGH", area: "Salary BOH BURLEIGH", cost, source: "ROSTER", shiftStart: at(date, "00:00"), shiftEnd: at(date, "01:00") })

/** Four earlier weeks at a flat $5,000 a day, so every weekday median is $5,000. */
function history(): LiveLabourRows["pos"] {
  const out: LiveLabourRows["pos"] = []
  for (let i = 1; i <= 28; i++) {
    const d = new Date("2026-11-11T00:00:00Z")
    d.setUTCDate(d.getUTCDate() - i)
    out.push({ date: d.toISOString().split("T")[0], venue: "BURLEIGH", exGst: 5000, source: "EMAIL" })
  }
  return out
}
const lockedPos = (): LiveLabourRows["pos"] => LOCKED.map((date) => ({ date, venue: "BURLEIGH" as const, exGst: 5000, source: "EMAIL" as const }))

/** Two earlier Sundays trading 6 am to 2 pm at an even $110 an hour inc GST. */
function sundayShape(): NonNullable<LiveLabourRows["hourlyHistory"]> {
  const out: NonNullable<LiveLabourRows["hourlyHistory"]> = []
  for (const date of ["2026-11-08", "2026-11-01"]) for (let hour = 6; hour < 14; hour++) out.push({ date, venue: "BURLEIGH", hour, revenueIncGst: 110 })
  return out
}

function rows(over: Partial<LiveLabourRows> = {}): LiveLabourRows {
  return {
    labourShifts: [
      ...LOCKED.map((d) => sheet(d, "06:00", "14:00", 1000)),
      ...WEEK.map((d) => salary(d, 200)),
    ],
    pos: [...history(), ...lockedPos()],
    uber: [],
    events: [],
    forecasts: [],
    hourlyHistory: sundayShape(),
    labourMultiplier: MULT,
    ...over,
  }
}
const burleigh = (r: LiveLabourRows, now = NOW) => buildLiveLabourSnapshot(r, now).venues.find((v) => v.venue === "BURLEIGH")!
const near = (a: number | null, b: number, msg?: string) => assert.ok(a != null && Math.abs(a - b) < 0.011, `${msg ?? ""} got ${a}, want ${b}`)

describe("live wages: locked (finished days, actual against actual)", () => {
  test("timesheets and that day's salary over the same days' revenue, on-costs included", () => {
    const v = burleigh(rows())
    assert.equal(v.locked.days, 4)
    near(v.locked.labour, (4 * 1000 + 4 * 200) * MULT) // 5,376
    near(v.locked.revenue, 20000)
    near(v.locked.pct, 26.88)
  })

  test("Uber and event revenue on a finished day count in the locked revenue", () => {
    const v = burleigh(rows({ uber: [{ date: "2026-11-12", venue: "BURLEIGH", salesIncGst: 1100 }], events: [{ date: "2026-11-13", venue: "BURLEIGH", exGst: 2000 }] }))
    near(v.locked.revenue, 23000)
  })

  test("a single salary row on the Wednesday is that day's salary, locked in full once Wednesday is done", () => {
    const base = rows()
    const v = burleigh({ ...base, labourShifts: [...LOCKED.map((d) => sheet(d, "06:00", "14:00", 1000)), salary("2026-11-11", 350)] })
    near(v.locked.labour, (4000 + 350) * MULT)
    near(v.labourProjected, (4000 + 350) * MULT)
  })

  test("today's wages and takings are never in the locked figure", () => {
    const v = burleigh(rows({
      labourShifts: [...rows().labourShifts, sheet("2026-11-15", "06:00", "10:00", 100)],
      pos: [...rows().pos, { date: "2026-11-15", venue: "BURLEIGH", exGst: 1500, source: "API" }],
    }))
    near(v.locked.labour, 5376)
    near(v.locked.revenue, 20000)
    near(v.today.labourSoFar, 100 * MULT)
    near(v.today.revenueSoFar, 1500)
  })

  test("Wednesday: nothing is locked yet, so no locked %", () => {
    const v = burleigh(rows({ labourShifts: [sheet("2026-11-11", "06:00", "09:00", 90)], pos: history() }), at("2026-11-11", "09:00"))
    assert.equal(v.locked.days, 0)
    assert.equal(v.locked.pct, null)
  })

  test("a rostered shift that finished with nobody clocked is not wages", () => {
    const v = burleigh(rows({ labourShifts: [...rows().labourShifts, roster("2026-11-13", "06:00", "14:00", 250)] }))
    near(v.locked.labour, 5376)
    near(v.labourProjected, (4000 + 1400) * MULT)
  })
})

describe("live wages: today counts as a whole day on both sides", () => {
  const today = (): LiveLabourRows =>
    rows({
      labourShifts: [
        ...rows().labourShifts,
        sheet("2026-11-15", "06:00", "10:00", 100), // clocked on, live
        roster("2026-11-15", "06:00", "14:00", 200), // the same shift, half still to run
        roster("2026-11-15", "12:00", "16:00", 80), // not started
        roster("2026-11-16", "06:00", "14:00", 300),
        roster("2026-11-17", "06:00", "14:00", 300),
      ],
      pos: [...rows().pos, { date: "2026-11-15", venue: "BURLEIGH", exGst: 1500, source: "API" }],
    })

  test("intraday takings + the usual rest of the day (half of a $5,000 Sunday at 10 am)", () => {
    const v = burleigh(today())
    assert.equal(v.today.live, true)
    near(v.today.shareOfDayDone, 0.5)
    near(v.today.revenueRestOfDay, 2500)
    // 20,000 locked + 1,500 so far + 2,500 rest of today + Mon and Tue at 5,000.
    near(v.revenueProjected, 34000)
    near(v.revenueToDate, 21500)
  })

  test("wages: clocked so far + the rest of shifts underway + shifts not started + the week's salaries", () => {
    const v = burleigh(today())
    near(v.today.labourRestOfDay, (100 + 80) * MULT)
    near(v.labourToDate, 4100 * MULT)
    near(v.labourProjected, (4100 + 100 + 80 + 600 + 1400) * MULT) // 7,033.60
    near(v.overallProjectedPct, ((6280 * MULT) / 34000) * 100)
  })

  test("the chefs' band reads off the same projected revenue", () => {
    const v = burleigh(today())
    const chefs = v.buckets.find((b) => b.key === "chefsKp")!
    near(chefs.projectedTotal, 6280 * MULT)
    near(chefs.projectedPct, ((6280 * MULT) / 34000) * 100)
    assert.equal(chefs.status, "red")
  })

  test("a final (EMAIL) figure for today adds nothing for the rest of the day", () => {
    const r = today()
    r.pos = r.pos.map((p) => (p.date === "2026-11-15" ? { ...p, exGst: 4200, source: "EMAIL" as const } : p))
    const v = burleigh(r)
    assert.equal(v.today.live, false)
    near(v.today.revenueRestOfDay, 0)
    near(v.revenueProjected, 20000 + 4200 + 10000)
  })

  test("after close the usual share is 100%, so a slow day is not padded back up", () => {
    const r = today()
    r.labourShifts = rows().labourShifts
    const v = burleigh(r, at("2026-11-15", "20:00"))
    near(v.today.shareOfDayDone, 1)
    near(v.today.revenueRestOfDay, 0)
    near(v.revenueProjected, 20000 + 1500 + 10000)
  })

  test("no till figure yet today: the whole day is forecast from its weekday", () => {
    const v = burleigh(rows(), at("2026-11-15", "05:30"))
    near(v.today.revenueSoFar, 0)
    near(v.today.revenueRestOfDay, 5000)
    near(v.revenueProjected, 35000)
  })

  test("no hourly history: intraday takings stand as they are, nothing invented", () => {
    const v = burleigh({ ...today(), hourlyHistory: [] })
    assert.equal(v.today.shareOfDayDone, null)
    near(v.today.revenueRestOfDay, 0)
    near(v.revenueProjected, 31500)
  })

  test("a strong week scales the rest of today and the days to come", () => {
    const r = today()
    r.pos = r.pos.map((p) => (LOCKED.includes(p.date) ? { ...p, exGst: 6000 } : p))
    const v = burleigh(r)
    // Locked days ran at 1.2 times their medians.
    near(v.today.revenueRestOfDay, 3000)
    near(v.revenueProjected, 24000 + 1500 + 3000 + 12000)
  })

  test("no rows at all: zeros and nulls, never a divide by zero", () => {
    const v = burleigh({ labourShifts: [], pos: [], uber: [], events: [], forecasts: [], labourMultiplier: MULT })
    assert.equal(v.overallProjectedPct, null)
    assert.equal(v.locked.pct, null)
    assert.equal(v.labourProjected, 0)
    assert.equal(v.revenueProjected, 0)
  })
})

describe("live wages: day by day", () => {
  const r = (): LiveLabourRows =>
    rows({
      labourShifts: [
        ...rows().labourShifts,
        sheet("2026-11-15", "06:00", "10:00", 100),
        roster("2026-11-15", "06:00", "14:00", 200),
        roster("2026-11-15", "12:00", "16:00", 80),
        roster("2026-11-16", "06:00", "14:00", 300),
      ],
      pos: [...rows().pos, { date: "2026-11-15", venue: "BURLEIGH", exGst: 1500, source: "API" }],
    })

  test("seven rows Wed to Tue: four locked, today, two ahead", () => {
    const d = burleigh(r()).days
    assert.deepEqual(d.map((x) => x.dayName), ["Wed", "Thu", "Fri", "Sat", "Sun", "Mon", "Tue"])
    assert.deepEqual(d.map((x) => x.state), ["locked", "locked", "locked", "locked", "today", "ahead", "ahead"])
  })

  test("a finished day is its own timesheets + salary on its own revenue", () => {
    const thu = burleigh(r()).days[1]
    near(thu.labour, 1200 * MULT)
    near(thu.revenue, 5000)
    near(thu.pct, ((1200 * MULT) / 5000) * 100)
  })

  test("the locked days add up to the locked figure, and every day to the week", () => {
    const v = burleigh(r())
    near(v.days.filter((x) => x.state === "locked").reduce((s, x) => s + x.labour, 0), v.locked.labour)
    near(v.days.reduce((s, x) => s + x.labour, 0), v.labourProjected)
  })

  test("today: wages for the whole day (clocked + salary + still to run) on the takings so far", () => {
    const sun = burleigh(r()).days[4]
    near(sun.labourSoFar ?? null, (100 + 200) * MULT)
    near(sun.labour, (100 + 200 + 100 + 80) * MULT) // 537.60
    near(sun.revenue, 1500)
    near(sun.pct, ((480 * MULT) / 1500) * 100)
  })

  test("a day ahead is its roster + salary on its forecast; no takings today yet gives no %", () => {
    const v = burleigh(r())
    near(v.days[5].labour, (300 + 200) * MULT)
    near(v.days[5].revenue, 5000)
    near(v.days[6].labour, 200 * MULT)
    const early = burleigh(rows(), at("2026-11-15", "05:30")).days[4]
    assert.equal(early.revenue, 0)
    assert.equal(early.pct, null)
  })
})

describe("live wages: day by day, edges (test guard, 15 Nov 2026)", () => {
  const sumAll = (v: ReturnType<typeof burleigh>) => v.days.reduce((s, x) => s + x.labour, 0)
  const sumLocked = (v: ReturnType<typeof burleigh>) => v.days.filter((x) => x.state === "locked").reduce((s, x) => s + x.labour, 0)

  test("an overnight shift underway (Sat 10 pm to Sun 2 am, now Sun 12:30 am): clocked part stays on Saturday, the rest lands on today, sums hold", () => {
    const now = at("2026-11-15", "00:30")
    const v = burleigh(
      rows({
        labourShifts: [
          ...rows().labourShifts,
          { venue: "BURLEIGH", area: "Bar", cost: 75, source: "TIMESHEET", shiftStart: at("2026-11-14", "22:00"), shiftEnd: at("2026-11-15", "00:30") },
          { venue: "BURLEIGH", area: "Bar", cost: 120, source: "ROSTER", shiftStart: at("2026-11-14", "22:00"), shiftEnd: at("2026-11-15", "02:00") },
        ],
      }),
      now
    )
    const sat = v.days[3]
    const sun = v.days[4]
    assert.equal(sat.state, "locked")
    assert.equal(sun.state, "today")
    near(sat.labour, (1000 + 200 + 75) * MULT)
    // 1.5 of the 4 rostered hours still to run = $45, plus Sunday's salary.
    near(sun.labour, (200 + 45) * MULT)
    near(sun.labourSoFar ?? null, 200 * MULT)
    near(sumLocked(v), v.locked.labour)
    near(sumAll(v), v.labourProjected)
    near(v.today.labourRestOfDay, 45 * MULT)
  })

  test("one minute either side of Brisbane midnight: the day flips from today to locked and nothing is counted twice", () => {
    const r = rows({
      labourShifts: [...rows().labourShifts, sheet("2026-11-15", "06:00", "14:00", 900), roster("2026-11-15", "06:00", "14:00", 900)],
      pos: [...rows().pos, { date: "2026-11-15", venue: "BURLEIGH", exGst: 4000, source: "EMAIL" }],
    })
    const before = burleigh(r, at("2026-11-15", "23:59"))
    assert.deepEqual(before.days.map((x) => x.state), ["locked", "locked", "locked", "locked", "today", "ahead", "ahead"])
    near(before.days[4].labour, (900 + 200) * MULT) // the finished roster row adds nothing
    near(before.days[4].labourSoFar ?? null, (900 + 200) * MULT)

    const after = burleigh(r, at("2026-11-16", "00:01"))
    assert.deepEqual(after.days.map((x) => x.state), ["locked", "locked", "locked", "locked", "locked", "today", "ahead"])
    near(after.days[4].labour, (900 + 200) * MULT)
    near(after.days[4].pct, ((1100 * MULT) / 4000) * 100)
    assert.equal(after.days[4].labourSoFar, undefined)
    for (const v of [before, after]) {
      near(sumLocked(v), v.locked.labour)
      near(sumAll(v), v.labourProjected)
    }
  })

  test("Wednesday 12:05 am and Tuesday 11:55 pm: still seven rows of the right week", () => {
    const wed = burleigh(rows({ pos: history() }), at("2026-11-11", "00:05"))
    assert.deepEqual(wed.days.map((x) => x.date), WEEK)
    assert.deepEqual(wed.days.map((x) => x.state), ["today", "ahead", "ahead", "ahead", "ahead", "ahead", "ahead"])
    near(sumLocked(wed), 0)
    near(wed.locked.labour, 0)
    near(sumAll(wed), wed.labourProjected)

    const tue = burleigh(rows(), at("2026-11-17", "23:55"))
    assert.deepEqual(tue.days.map((x) => x.date), WEEK)
    assert.deepEqual(tue.days.map((x) => x.state), ["locked", "locked", "locked", "locked", "locked", "locked", "today"])
    near(sumLocked(tue), tue.locked.labour)
    near(sumAll(tue), tue.labourProjected)
  })

  test("a finished day with no takings in, and a week with no rows: no %, never Infinity or NaN", () => {
    const r = rows()
    r.pos = r.pos.filter((p) => p.date !== "2026-11-13")
    const fri = burleigh(r).days[2]
    near(fri.labour, 1200 * MULT)
    assert.equal(fri.revenue, 0)
    assert.equal(fri.pct, null)

    const empty = burleigh({ labourShifts: [], pos: [], uber: [], events: [], forecasts: [], labourMultiplier: MULT })
    assert.equal(empty.days.length, 7)
    for (const d of empty.days) {
      assert.equal(d.labour, 0)
      assert.equal(d.revenue, 0)
      assert.equal(d.pct, null)
    }
  })

  test("days ahead use the same forecast as the week: today so far + rest of today + the ahead rows = revenueProjected", () => {
    const r = rows({ pos: [...rows().pos.map((p) => (LOCKED.includes(p.date) ? { ...p, exGst: 6000 } : p)), { date: "2026-11-15", venue: "BURLEIGH", exGst: 1500, source: "API" }] })
    const v = burleigh(r)
    near(v.days[5].revenue, 6000)
    near(v.days[6].revenue, 6000)
    near(v.days.reduce((s, x) => s + x.revenue, 0) + v.today.revenueRestOfDay, v.revenueProjected)
  })

  test("a credit (negative timesheet correction) on a finished day lowers that day and the sums still hold", () => {
    const v = burleigh(rows({ labourShifts: [...rows().labourShifts, sheet("2026-11-12", "06:00", "07:00", -50)] }))
    near(v.days[1].labour, (1000 + 200 - 50) * MULT)
    near(sumLocked(v), v.locked.labour)
    near(sumAll(v), v.labourProjected)
  })

  test("another venue's shifts never leak into Burleigh's days", () => {
    const base = burleigh(rows())
    const other = burleigh(rows({ labourShifts: [...rows().labourShifts, { ...sheet("2026-11-12", "06:00", "14:00", 5000), venue: "BEACH_HOUSE" as const }] }))
    assert.deepEqual(other.days, base.days)
  })
})

describe("shareOfDayDone", () => {
  const day = (date: string, hours: Record<number, number>) => Object.entries(hours).map(([h, v]) => ({ date, hour: Number(h), revenueIncGst: v }))
  const two = [...day("2026-11-08", { 7: 100, 8: 300, 9: 600 }), ...day("2026-11-01", { 7: 100, 8: 300, 9: 600 })]

  test("counts whole hours before now and the elapsed part of the current hour", () => {
    assert.equal(shareOfDayDone(two, 8 * 60), 0.1)
    assert.equal(shareOfDayDone(two, 8 * 60 + 30), 0.25)
    assert.equal(shareOfDayDone(two, 10 * 60), 1)
    assert.equal(shareOfDayDone(two, 0), 0)
  })

  test("one day of history is not a pattern", () => {
    assert.equal(shareOfDayDone(day("2026-11-08", { 7: 100, 8: 300 }), 8 * 60), null)
    assert.equal(shareOfDayDone([], 8 * 60), null)
  })

  test("median across days, empty days and bad hours ignored", () => {
    const rows = [...two, ...day("2026-10-25", { 7: 500, 8: 300, 9: 200 }), ...day("2026-10-18", { 9: 0 }), { date: "2026-10-25", hour: 24, revenueIncGst: 999 }]
    // Shares at 8 am: 0.1, 0.1, 0.5. Median 0.1.
    assert.equal(shareOfDayDone(rows, 8 * 60), 0.1)
  })
})

describe("live wages: paid leave shown apart (Chloe, 15 Nov 2026)", () => {
  const leaveRow = (date: string, cost: number): Shift => ({ ...salary(date, cost), leave: true })

  test("a salaried person away all week: still in the old figures, out of the working ones", () => {
    const base = rows()
    // $100 a day of the head chef's salary is paid leave, on top of the $200 working salary.
    const v = burleigh({ ...base, labourShifts: [...base.labourShifts, ...WEEK.map((d) => leaveRow(d, 100))] })
    near(v.paidLeave, 7 * 100 * MULT) // 784
    near(v.locked.paidLeave, 4 * 100 * MULT)
    // Leave in: unchanged meaning.
    near(v.locked.labour, (4 * 1000 + 4 * 300) * MULT)
    // Working: exactly what the week reads with no leave rows at all.
    const plain = burleigh(base)
    near(v.locked.workingPct, plain.locked.pct!)
    near(v.workingProjectedPct, plain.overallProjectedPct!)
    near(v.labourProjected - v.paidLeave, plain.labourProjected)
    assert.ok(v.overallProjectedPct! > v.workingProjectedPct!)
    // Team: the leave sits in Chefs + KP only, and the band is judged without it.
    const chefs = v.buckets.find((b) => b.key === "chefsKp")!
    near(chefs.paidLeave, 784)
    near(chefs.workingPct, plain.buckets.find((b) => b.key === "chefsKp")!.projectedPct!)
    assert.equal(v.buckets.find((b) => b.key === "pastry")!.paidLeave, 0)
    // Days: every day carries its own leave, and working days add to the working week.
    assert.ok(v.days.every((d) => Math.abs(d.paidLeave - 112) < 0.011))
    near(v.days.reduce((s, d) => s + d.labour - d.paidLeave, 0), v.labourProjected - v.paidLeave)
  })

  test("no leave rows: working figures equal the old ones and paid leave is 0", () => {
    const v = burleigh(rows())
    assert.equal(v.paidLeave, 0)
    assert.equal(v.locked.paidLeave, 0)
    near(v.workingProjectedPct, v.overallProjectedPct!)
    near(v.locked.workingPct, v.locked.pct!)
    for (const b of v.buckets) {
      assert.equal(b.paidLeave, 0)
      assert.equal(b.workingStatus, b.status)
    }
    for (const d of v.days) assert.equal(d.workingPct, d.pct)
  })

  test("a leave flag on anything but a salary row is ignored", () => {
    const base = rows()
    const v = burleigh({ ...base, labourShifts: [...base.labourShifts, { ...sheet("2026-11-12", "06:00", "10:00", 500), leave: true }] })
    assert.equal(v.paidLeave, 0)
  })
})

describe("live wages: the days still to come stand on the roster's own forecast (6 Dec 2026)", () => {
  // History says $5,000 a day; the roster (a manager's typed week) says $7,000.
  const rosterDays = (amounts: number[]): NonNullable<LiveLabourRows["rosterDays"]> => WEEK.map((date, i) => ({ venue: "BURLEIGH" as const, date, amount: amounts[i] }))

  test("today not yet trading and the days ahead take the roster's figure, not the 4 week median", () => {
    const v = burleigh(rows({ rosterDays: rosterDays([7000, 7000, 7000, 7000, 7000, 6000, 4000]) }))
    assert.equal(v.forecastFrom, "roster")
    // Wed to Sat actual 4 x 5,000; Sun 7,000 + Mon 6,000 + Tue 4,000 from the roster.
    assert.equal(v.revenueProjected, 20000 + 17000)
    assert.equal(v.revenueStillToCome, 17000)
    assert.deepEqual(v.days.slice(4).map((d) => d.revenue), [0, 6000, 4000])
  })

  test("the week adds up to the roster's: actual for the days traded plus its forecast for the rest", () => {
    const days = [5200, 5100, 6900, 8800, 9100, 4300, 3900]
    const v = burleigh(rows({ rosterDays: rosterDays(days) }))
    assert.equal(v.revenueProjected, 20000 + days[4] + days[5] + days[6])
  })

  test("a day the venue does not trade (0 on the roster) adds nothing", () => {
    const v = burleigh(rows({ rosterDays: rosterDays([7000, 7000, 7000, 7000, 7000, 0, 4000]) }))
    assert.equal(v.revenueStillToCome, 11000)
  })

  test("while today trades, the rest of the day is the roster's day at the usual share still to come", () => {
    // 10 am Sunday, tills live at $2,000; the two Sundays before had 4 of 8 trading hours in by now.
    const pos = [...history(), ...lockedPos(), { date: "2026-11-15", venue: "BURLEIGH" as const, exGst: 2000, source: "API" as const }]
    const v = burleigh(rows({ pos, rosterDays: rosterDays([7000, 7000, 7000, 7000, 8000, 6000, 4000]) }))
    assert.equal(v.today.shareOfDayDone, 0.5)
    assert.equal(v.today.revenueRestOfDay, 4000)
    assert.equal(v.revenueProjected, 20000 + 2000 + 4000 + 10000)
  })

  test("today's row carries the whole day's forecast beside the takings so far (7 Dec 2026)", () => {
    // Chloe read the so-far takings on today's row as the forecast.
    const pos = [...history(), ...lockedPos(), { date: "2026-11-15", venue: "BURLEIGH" as const, exGst: 2000, source: "API" as const }]
    const v = burleigh(rows({ pos, rosterDays: rosterDays([7000, 7000, 7000, 7000, 8000, 6000, 4000]) }))
    const today = v.days[4]
    assert.equal(today.state, "today")
    assert.equal(today.revenue, 2000)
    assert.equal(today.forecast, 8000)
    // Only today: a finished day is actual and a day ahead already shows its forecast as revenue.
    assert.deepEqual(v.days.filter((d) => d.forecast != null).map((d) => d.date), [today.date])
    // No roster forecast: the usual takings for that weekday stand in.
    const usual = burleigh(rows({ pos }))
    assert.equal(usual.forecastFrom, "usual")
    assert.equal(usual.days[4].forecast, 5000)
    // The roster puts $0 on today (shut): no forecast on the row, so the page never prints "$0 for the whole day".
    const shut = burleigh(rows({ pos, rosterDays: rosterDays([7000, 7000, 7000, 7000, 0, 6000, 4000]) }))
    assert.equal(shut.forecastFrom, "roster")
    assert.equal("forecast" in shut.days[4], false)
  })

  test("no roster forecast, or only part of the week: the page's own usual takings, as before", () => {
    const none = burleigh(rows())
    assert.equal(none.forecastFrom, "usual")
    assert.equal(none.revenueProjected, 35000)
    const part = burleigh(rows({ rosterDays: rosterDays([7000, 7000, 7000, 7000, 7000, 6000, 4000]).slice(0, 5) }))
    assert.equal(part.forecastFrom, "usual")
    assert.equal(part.revenueProjected, 35000)
    const zeros = burleigh(rows({ rosterDays: rosterDays([0, 0, 0, 0, 0, 0, 0]) }))
    assert.equal(zeros.forecastFrom, "usual")
  })

  test("another venue's roster forecast is never used", () => {
    const v = burleigh(rows({ rosterDays: WEEK.map((date) => ({ venue: "BEACH_HOUSE" as const, date, amount: 9000 })) }))
    assert.equal(v.forecastFrom, "usual")
  })
})

describe("live wages: roster forecast edges (test-guard, 6 Dec 2026)", () => {
  const forWeek = (dates: string[], amounts: number[], venue: "BURLEIGH" | "TEA_GARDEN" = "BURLEIGH"): NonNullable<LiveLabourRows["rosterDays"]> => dates.map((date, i) => ({ venue, date, amount: amounts[i] }))
  const NEXT_WEEK = ["2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22", "2026-11-23", "2026-11-24"]
  const LAST_WEEK = ["2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08", "2026-11-09", "2026-11-10"]
  const flat = (n: number) => [n, n, n, n, n, n, n]

  test("stored forecasts left over from last week are not this week's: the usual takings stand", () => {
    const v = burleigh(rows({ rosterDays: forWeek(LAST_WEEK, flat(9000)) }))
    assert.equal(v.forecastFrom, "usual")
    assert.equal(v.revenueProjected, 35000)
  })

  test("Tuesday 11:30 pm Brisbane still reads this week's days; half past midnight reads next week's", () => {
    const stored = [...forWeek(WEEK, flat(7000)), ...forWeek(NEXT_WEEK, flat(9000))]
    const late = buildLiveLabourSnapshot(rows({ rosterDays: stored }), at("2026-11-17", "23:30"))
    assert.equal(late.weekStart, "2026-11-11")
    const tue = late.venues.find((x) => x.venue === "BURLEIGH")!
    assert.equal(tue.forecastFrom, "roster")
    // Tuesday's tills not in yet: the roster's Tuesday, nothing after it.
    assert.equal(tue.revenueStillToCome, 7000)
    assert.equal(tue.revenueProjected, 20000 + 7000)

    const early = buildLiveLabourSnapshot(rows({ rosterDays: stored }), at("2026-11-18", "00:30"))
    assert.equal(early.weekStart, "2026-11-18")
    const wed = early.venues.find((x) => x.venue === "BURLEIGH")!
    assert.equal(wed.forecastFrom, "roster")
    assert.equal(wed.revenueProjected, 7 * 9000)
    assert.deepEqual(wed.days.map((d) => d.date), NEXT_WEEK)
  })

  test("today's tills are final (the emailed close): nothing more is forecast for today, whatever the roster said", () => {
    const pos = [...history(), ...lockedPos(), { date: "2026-11-15", venue: "BURLEIGH" as const, exGst: 6500, source: "EMAIL" as const }]
    const v = burleigh(rows({ pos, rosterDays: forWeek(WEEK, [7000, 7000, 7000, 7000, 8000, 6000, 4000]) }))
    assert.equal(v.today.live, false)
    assert.equal(v.today.revenueRestOfDay, 0)
    assert.equal(v.revenueStillToCome, 10000)
    assert.equal(v.revenueProjected, 20000 + 6500 + 10000)
  })

  test("Tea Garden shut today and tomorrow (0 on the roster): no takings forecast for them, not a seventh of the week", () => {
    const snap = buildLiveLabourSnapshot(
      rows({ forecasts: [{ venue: "TEA_GARDEN", amount: 14000 }], rosterDays: forWeek(WEEK, [1500, 1500, 2000, 2500, 0, 0, 1200], "TEA_GARDEN") }),
      NOW
    )
    const tg = snap.venues.find((x) => x.venue === "TEA_GARDEN")!
    assert.equal(tg.forecastFrom, "roster")
    assert.equal(tg.today.revenueRestOfDay, 0)
    assert.equal(tg.revenueStillToCome, 1200)
    assert.deepEqual(tg.days.slice(5).map((d) => d.revenue), [0, 1200])
    // Burleigh sent nothing, so it keeps its own forecast.
    assert.equal(snap.venues.find((x) => x.venue === "BURLEIGH")!.forecastFrom, "usual")
  })

  test("a strong week does not scale the roster's figure (only the usual takings are scaled)", () => {
    const pos = [...history(), ...LOCKED.map((date) => ({ date, venue: "BURLEIGH" as const, exGst: 6000, source: "EMAIL" as const }))]
    assert.equal(burleigh(rows({ pos })).revenueProjected, 24000 + 3 * 6000)
    const v = burleigh(rows({ pos, rosterDays: forWeek(WEEK, [7000, 7000, 7000, 7000, 7000, 6000, 4000]) }))
    assert.equal(v.revenueProjected, 24000 + 17000)
  })

  test("one unreadable or negative day makes the week incomplete: all usual, never half and half", () => {
    for (const bad of [Number.NaN, -500, Number.POSITIVE_INFINITY]) {
      const v = burleigh(rows({ rosterDays: forWeek(WEEK, [7000, 7000, 7000, 7000, 7000, bad, 4000]) }))
      assert.equal(v.forecastFrom, "usual")
      assert.equal(v.revenueProjected, 35000)
    }
  })

  test("wage % for the week moves with the roster's takings, wages unchanged", () => {
    const usual = burleigh(rows())
    const v = burleigh(rows({ rosterDays: forWeek(WEEK, [7000, 7000, 7000, 7000, 10000, 10000, 10000]) }))
    assert.equal(v.labourProjected, usual.labourProjected)
    near(v.labourProjected, (4000 + 1400) * MULT) // 6,048
    near(v.overallProjectedPct, (6048 / 50000) * 100)
    // Finished days are actual against actual: the roster never touches them.
    assert.deepEqual(v.locked, usual.locked)
  })

  test("feed to stored setting to the page: a null day comes through as a shut day", () => {
    const mapped = labourRowsFromFeed(
      {
        ok: true,
        from: "2026-11-04",
        to: "2026-12-09",
        shifts: [],
        timesheets: [],
        dayForecasts: [
          { venue: "BURLEIGH", weekStartWed: "2026-11-11", days: [7000, 7000, 7000, 7000, 7000, null, 4000] },
          { venue: "BURLEIGH", weekStartWed: "2026-11-18", days: flat(9000) },
        ],
      },
      []
    )
    const v = burleigh(rows({ rosterDays: parseRosterDays(JSON.stringify(mapped.rosterDays)) }))
    assert.equal(v.forecastFrom, "roster")
    assert.equal(v.revenueStillToCome, 7000 + 0 + 4000)
    assert.equal(v.revenueProjected, 31000)
  })
})
