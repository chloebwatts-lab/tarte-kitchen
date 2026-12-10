import { test } from "node:test"
import assert from "node:assert/strict"
import { aestInstant, aestParts, batchState, closesAt, cutoffText, deliveryOn, fmtClock, fmtDay, fmtDayRel, fmtDeadline, fmtTime, isoWeekday, nextDelivery, parseHm, soonestDelivery, type SupplierSchedule } from "./schedule"

// Friday 4 Dec 2026 at a Brisbane wall-clock time
const fri = (hm: string) => aestInstant("2026-12-04", parseHm(hm)!)

const BIDFOOD_BH: SupplierSchedule = { cutoff: "16:00", cutoffSameDay: false, sendMode: "BATCH", batchAt: "15:30", deliveryDays: [1, 2, 3, 4, 5, 7] }
const BIDFOOD_BURLEIGH: SupplierSchedule = { ...BIDFOOD_BH, deliveryDays: [1, 2, 3, 4, 5] }
const FERMEX: SupplierSchedule = { cutoff: "11:30", cutoffSameDay: false, sendMode: "ON_APPROVE", batchAt: null, deliveryDays: [2, 5] }
const GCPF: SupplierSchedule = { cutoff: "09:00", cutoffSameDay: true, sendMode: "ON_APPROVE", batchAt: null, deliveryDays: [1, 2, 3, 4, 5] }
const PACIFIC: SupplierSchedule = { cutoff: null, cutoffSameDay: false, sendMode: "ON_APPROVE", batchAt: null, deliveryDays: [] }

test("Brisbane wall clock, no daylight saving", () => {
  assert.deepEqual(aestParts(fri("15:30")), { date: "2026-12-04", minutes: 930 })
  assert.equal(fri("00:30").toISOString(), "2026-12-03T14:30:00.000Z")
  assert.equal(isoWeekday("2026-12-04"), 5)
  assert.equal(isoWeekday("2026-12-06"), 7)
})

test("Bidfood Beach House: Friday before 4pm is Saturday? No: Beach House has no Saturday, so Sunday", () => {
  const d = nextDelivery(BIDFOOD_BH, fri("10:00"))
  assert.equal(d.date, "2026-12-06")
  // Sunday's cut-off is Saturday 4pm, the batch Saturday 3:30pm
  assert.equal(d.cutoffAt?.toISOString(), aestInstant("2026-12-05", 960).toISOString())
  assert.equal(d.sendAt?.toISOString(), aestInstant("2026-12-05", 930).toISOString())
})

test("Bidfood Burleigh: Friday's order lands Monday, cut-off Sunday 4pm", () => {
  const d = nextDelivery(BIDFOOD_BURLEIGH, fri("10:00"))
  assert.equal(d.date, "2026-12-07")
})

test("Bidfood batch: waits before 3:30, sends once in the window, then later lines go on the next one", () => {
  const thu = (hm: string) => aestInstant("2026-12-03", parseHm(hm)!)
  assert.equal(batchState(BIDFOOD_BURLEIGH, thu("14:00"), new Set()).state, "waiting")
  const s = batchState(BIDFOOD_BURLEIGH, thu("15:31"), new Set())
  assert.equal(s.state, "send")
  assert.equal(s.delivery.date, "2026-12-04")
  // after the batch a late line still goes at once, as an extra, right up to the cut-off
  const extra = batchState(BIDFOOD_BURLEIGH, thu("15:55"), new Set(["2026-12-04"]))
  assert.equal(extra.state, "send")
  assert.equal(extra.state === "send" && extra.extra, true)
  assert.equal(extra.delivery.date, "2026-12-04")
  // a first batch that is late (the 3:30 run was missed) still goes right up to the cut-off
  const first = batchState(BIDFOOD_BURLEIGH, thu("15:58"), new Set())
  assert.equal(first.state === "send" && first.extra, false)
  // after 4pm the next delivery is the following one, and its batch waits
  const late = batchState(BIDFOOD_BURLEIGH, thu("17:00"), new Set(["2026-12-04"]))
  assert.equal(late.state, "waiting")
  assert.equal(late.delivery.date, "2026-12-07")
})

test("Fermex delivers Tue and Fri, cut-off 11:30am the day before", () => {
  assert.equal(nextDelivery(FERMEX, aestInstant("2026-12-03", parseHm("11:00")!)).date, "2026-12-04")
  assert.equal(nextDelivery(FERMEX, aestInstant("2026-12-03", parseHm("12:00")!)).date, "2026-12-08")
})

test("Gold Coast Premium Foods: 9am same day, Monday to Friday", () => {
  assert.equal(nextDelivery(GCPF, fri("08:30")).date, "2026-12-04")
  assert.equal(nextDelivery(GCPF, fri("09:30")).date, "2026-12-07")
})

test("no known cut-off or days: tomorrow", () => {
  const d = nextDelivery(PACIFIC, fri("21:00"))
  assert.equal(d.date, "2026-12-05")
  assert.equal(d.cutoffAt, null)
})

test("words for the sheet", () => {
  assert.equal(fmtTime("16:00"), "4pm")
  assert.equal(fmtTime("11:30"), "11:30am")
  assert.equal(fmtTime("09:00"), "9am")
  assert.equal(fmtDay("2026-12-05"), "Sat 5 Dec")
  assert.equal(cutoffText(BIDFOOD_BH), "Cut-off 4pm the day before")
  assert.equal(cutoffText(GCPF), "Cut-off 9am on the day")
  assert.equal(cutoffText(PACIFIC), "")
})

// ─── test-guard, 4 Dec 2026: the edges a wrong send would cost money on ─────

const at = (date: string, hm: string) => aestInstant(date, parseHm(hm)!)

test("Beach House Bidfood: no Friday batch; Saturday 3:30 sends for Sunday, then Sunday 3:30 for Monday", () => {
  const none = new Set<string>()
  // Friday 3:30pm: no Saturday delivery, so nothing goes; Sunday's batch is Saturday 3:30
  const fri = batchState(BIDFOOD_BH, at("2026-12-04", "15:30"), none)
  assert.equal(fri.state, "waiting")
  assert.equal(fri.delivery.date, "2026-12-06")
  assert.equal(fri.delivery.sendAt?.toISOString(), at("2026-12-05", "15:30").toISOString())
  assert.equal(batchState(BIDFOOD_BH, at("2026-12-05", "15:29"), none).state, "waiting")
  const sat = batchState(BIDFOOD_BH, at("2026-12-05", "15:30"), none)
  assert.equal(sat.state, "send")
  assert.equal(sat.delivery.date, "2026-12-06")
  // a line approved at 3:45 after Saturday's batch went still goes, as an extra for Sunday
  const extra = batchState(BIDFOOD_BH, at("2026-12-05", "15:45"), new Set(["2026-12-06"]))
  assert.equal(extra.state === "send" && extra.extra, true)
  assert.equal(extra.delivery.date, "2026-12-06")
  // nothing approved by Saturday 4pm: Sunday is missed, Monday's batch is Sunday 3:30
  const after = batchState(BIDFOOD_BH, at("2026-12-05", "16:00"), none)
  assert.equal(after.state, "waiting")
  assert.equal(after.delivery.date, "2026-12-07")
  assert.equal(after.delivery.sendAt?.toISOString(), at("2026-12-06", "15:30").toISOString())
  assert.equal(batchState(BIDFOOD_BH, at("2026-12-06", "15:30"), none).state, "send")
})

test("Burleigh Bidfood: no batch Friday or Saturday; Monday's goes Sunday 3:30", () => {
  const none = new Set<string>()
  for (const [date, hm] of [["2026-12-04", "15:30"], ["2026-12-05", "15:30"], ["2026-12-06", "15:29"]]) {
    const s = batchState(BIDFOOD_BURLEIGH, at(date, hm), none)
    assert.equal(s.state, "waiting", `${date} ${hm}`)
    assert.equal(s.delivery.date, "2026-12-07")
  }
  assert.equal(batchState(BIDFOOD_BURLEIGH, at("2026-12-06", "15:30"), none).state, "send")
})

test("the 4pm cut-off: 3:59:59pm still makes tomorrow, 4:00:00pm does not", () => {
  const thu = aestInstant("2026-12-03", 16 * 60)
  assert.equal(nextDelivery(BIDFOOD_BURLEIGH, new Date(thu.getTime() - 1000)).date, "2026-12-04")
  assert.equal(nextDelivery(BIDFOOD_BURLEIGH, thu).date, "2026-12-07")
  // and a batch never "sends" for a delivery whose cut-off has passed
  assert.notEqual(batchState(BIDFOOD_BURLEIGH, thu, new Set()).delivery.date, "2026-12-04")
})

test("midnight UTC is 10am Brisbane; 2pm UTC is Brisbane midnight", () => {
  assert.deepEqual(aestParts(new Date("2026-12-04T13:59:59Z")), { date: "2026-12-04", minutes: 1439 })
  assert.deepEqual(aestParts(new Date("2026-12-04T14:00:00Z")), { date: "2026-12-05", minutes: 0 })
  assert.deepEqual(aestParts(new Date("2026-12-05T00:00:00Z")), { date: "2026-12-05", minutes: 600 })
  // a 9am same-day cut-off checked just after Brisbane midnight is today's
  assert.equal(nextDelivery(GCPF, new Date("2026-12-06T14:30:00Z")).date, "2026-12-07")
})

test("same-day 9am: Friday 8:59:59 is today, Saturday rolls to Monday", () => {
  assert.equal(nextDelivery(GCPF, new Date(fri("09:00").getTime() - 1000)).date, "2026-12-04")
  assert.equal(nextDelivery(GCPF, at("2026-12-05", "07:00")).date, "2026-12-07")
})

test("weekly deliveries and the new year", () => {
  const SUNDAY_ONLY: SupplierSchedule = { cutoff: null, cutoffSameDay: false, sendMode: "ON_APPROVE", batchAt: null, deliveryDays: [7] }
  assert.equal(nextDelivery(SUNDAY_ONLY, at("2026-12-07", "10:00")).date, "2026-12-13")
  // Thursday 31 Dec after 4pm: next Burleigh delivery is Friday 1 Jan 2027
  assert.equal(nextDelivery(BIDFOOD_BURLEIGH, at("2026-12-31", "15:00")).date, "2027-01-01")
  assert.equal(nextDelivery(BIDFOOD_BURLEIGH, at("2026-12-31", "16:00")).date, "2027-01-04")
})

test("a batch supplier with no send time sends at the next run (and only once per delivery)", () => {
  const NO_TIME: SupplierSchedule = { ...BIDFOOD_BURLEIGH, batchAt: null }
  const s = batchState(NO_TIME, at("2026-12-03", "09:00"), new Set())
  assert.equal(s.state, "send")
  const again = batchState(NO_TIME, at("2026-12-03", "09:15"), new Set([s.delivery.date]))
  assert.equal(again.state === "send" && again.extra, true)
})

test("a desk that shuts for the weekend: Monday's order has to be in by Friday's cut-off", () => {
  const WEEKDAY_DESK: SupplierSchedule = { ...BIDFOOD_BH, deskDays: [1, 2, 3, 4, 5] }
  // Friday 10am: Sunday's delivery, emailed Friday 3:30pm for the Friday 4pm cut-off
  const d = nextDelivery(WEEKDAY_DESK, fri("10:00"))
  assert.equal(d.date, "2026-12-06")
  assert.equal(d.cutoffAt?.toISOString(), aestInstant("2026-12-04", 960).toISOString())
  assert.equal(d.sendAt?.toISOString(), aestInstant("2026-12-04", 930).toISOString())
  // Saturday: nobody reads Sunday's or Monday's email any more, so email lands Tuesday
  const sat = nextDelivery(WEEKDAY_DESK, at("2026-12-05", "10:00"))
  assert.equal(sat.date, "2026-12-08")
  assert.equal(sat.cutoffAt?.toISOString(), aestInstant("2026-12-07", 960).toISOString())
  // ...while the truck still comes Sunday: the sheet has to say "use the website"
  assert.equal(soonestDelivery(WEEKDAY_DESK, at("2026-12-05", "10:00")), "2026-12-06")
  // midweek the two agree
  assert.equal(soonestDelivery(WEEKDAY_DESK, at("2026-12-02", "10:00")), nextDelivery(WEEKDAY_DESK, at("2026-12-02", "10:00")).date)
})

test("Christmas: no delivery and nobody on the desk on a closed date", () => {
  const XMAS: SupplierSchedule = { ...BIDFOOD_BURLEIGH, deskDays: [1, 2, 3, 4, 5], closedDates: ["2026-12-25", "2026-12-26", "2026-12-28"] }
  // Wed 23 Dec 10am: Thursday 24th as normal
  assert.equal(nextDelivery(XMAS, at("2026-12-23", "10:00")).date, "2026-12-24")
  // Thu 24 Dec 10am: Friday 25th and Monday 28th are closed, so Tuesday 29th,
  // and its cut-off is today 4pm (the desk is shut from the 25th to the 28th)
  const d = nextDelivery(XMAS, at("2026-12-24", "10:00"))
  assert.equal(d.date, "2026-12-29")
  assert.equal(d.cutoffAt?.toISOString(), aestInstant("2026-12-24", 960).toISOString())
  // Thu 24 Dec 5pm: Tuesday's email has closed too, so Wednesday 30th
  assert.equal(nextDelivery(XMAS, at("2026-12-24", "17:00")).date, "2026-12-30")
  assert.equal(soonestDelivery(XMAS, at("2026-12-24", "17:00")), "2026-12-29")
})

test("no cut-off time on file: a desk day already behind us cannot take the order", () => {
  const NO_CUTOFF: SupplierSchedule = { cutoff: null, cutoffSameDay: false, sendMode: "ON_APPROVE", batchAt: null, deliveryDays: [1, 2, 3, 4, 5, 6], deskDays: [1, 2, 3, 4, 5] }
  // Saturday: Monday's order had to be in on Friday, so Tuesday
  assert.equal(nextDelivery(NO_CUTOFF, at("2026-12-05", "10:00")).date, "2026-12-08")
  // Friday: Saturday's order goes today
  assert.equal(nextDelivery(NO_CUTOFF, fri("10:00")).date, "2026-12-05")
})

test("one delivery's own cut-off, and when an unsent order for it is no use any more", () => {
  const d = deliveryOn(BIDFOOD_BURLEIGH, "2026-12-07")
  assert.equal(d.cutoffDay, "2026-12-06")
  assert.equal(closesAt(d).toISOString(), aestInstant("2026-12-06", 960).toISOString())
  const WEEKDAY_DESK: SupplierSchedule = { ...BIDFOOD_BURLEIGH, deskDays: [1, 2, 3, 4, 5] }
  assert.equal(deliveryOn(WEEKDAY_DESK, "2026-12-07").cutoffDay, "2026-12-04")
  // no time on file: the end of the cut-off day
  assert.equal(closesAt(deliveryOn(PACIFIC, "2026-12-05")).toISOString(), aestInstant("2026-12-05", 0).toISOString())
})

test("times and days in words", () => {
  assert.equal(fmtClock(aestInstant("2026-12-04", 942)), "3:42pm")
  assert.equal(fmtDayRel("2026-12-04", fri("10:00")), "today")
  assert.equal(fmtDayRel("2026-12-05", fri("10:00")), "tomorrow")
  assert.equal(fmtDayRel("2026-12-08", fri("10:00")), "Tue 8 Dec")
  assert.equal(fmtDeadline(aestInstant("2026-12-04", 960), fri("10:00")), "4pm today")
})
