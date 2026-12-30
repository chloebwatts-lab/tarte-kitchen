import { describe, test } from "node:test"
import assert from "node:assert/strict"
import { invoiceState, overdueCheck } from "./flags"
import { addDays, brisbaneDay, brisbaneIso, cleanTime, clock, daysBetween, likelyPm, money, parseTimeLabel, statusTag } from "./shared"

const EN_DASH = String.fromCharCode(0x2013)

describe("Brisbane days around midnight UTC", () => {
  test("Brisbane is UTC+10 all year: the day turns at 14:00 UTC", () => {
    assert.equal(brisbaneDay(new Date("2026-12-03T13:59:59Z")), "2026-12-03")
    assert.equal(brisbaneDay(new Date("2026-12-03T14:00:00Z")), "2026-12-04")
    // The first hourly scan (20:07 UTC) is already the next Brisbane day.
    assert.equal(brisbaneDay(new Date("2026-12-03T20:07:00Z")), "2026-12-04")
    // New Year's Eve, and a NSW daylight saving change day makes no difference here.
    assert.equal(brisbaneDay(new Date("2026-12-31T14:00:00Z")), "2027-01-01")
    assert.equal(brisbaneDay(new Date("2026-10-03T14:30:00Z")), "2026-10-04")
  })

  test("offset days from the Brisbane day, not the UTC day", () => {
    const at = new Date("2026-12-03T14:00:00Z") // 00:00 Fri 4 Dec in Brisbane
    assert.equal(brisbaneDay(at, -1), "2026-12-03")
    assert.equal(brisbaneDay(at, 1), "2026-12-05")
  })

  test("brisbaneIso is wall clock time with +10:00", () => {
    assert.equal(brisbaneIso(new Date("2026-12-03T14:00:00Z")), "2026-12-04T00:00:00+10:00")
    assert.equal(brisbaneIso(new Date("2026-12-04T03:05:09.999Z")), "2026-12-04T13:05:09+10:00")
  })

  test("addDays and daysBetween across months, years and a leap day", () => {
    assert.equal(addDays("2026-12-31", 1), "2027-01-01")
    assert.equal(addDays("2026-03-01", -1), "2026-02-28")
    assert.equal(addDays("2028-02-28", 1), "2028-02-29")
    assert.equal(addDays("2026-12-04", 0), "2026-12-04")
    assert.equal(daysBetween("2026-12-04", "2026-12-04"), 0)
    assert.equal(daysBetween("2026-12-04", "2027-01-08"), 35)
    assert.equal(daysBetween("2026-12-04", "2026-11-20"), -14)
    assert.equal(daysBetween("2026-10-03", "2026-10-05"), 2)
    for (const n of [-45, -1, 7, 400]) assert.equal(daysBetween("2026-12-04", addDays("2026-12-04", n)), n)
  })
})

describe("time labels from invoices", () => {
  test("ranges, dots, caps, an en dash, and 12 o'clock both ways", () => {
    assert.deepEqual(parseTimeLabel("11.30am - 2.30pm"), { start: "11:30", finish: "14:30" })
    assert.deepEqual(parseTimeLabel("11:00 AM - 2:00 PM"), { start: "11:00", finish: "14:00" })
    assert.deepEqual(parseTimeLabel(`1pm ${EN_DASH} 4pm`), { start: "13:00", finish: "16:00" })
    assert.deepEqual(parseTimeLabel("11am till 3pm"), { start: "11:00", finish: "15:00" })
    assert.deepEqual(parseTimeLabel("12pm"), { start: "12:00", finish: "" })
    assert.deepEqual(parseTimeLabel("12am"), { start: "00:00", finish: "" })
    assert.deepEqual(parseTimeLabel("11:30am - 12:30pm"), { start: "11:30", finish: "12:30" })
  })

  test("no finish unless it is a plain range; unsure labels give nothing", () => {
    assert.deepEqual(parseTimeLabel("3:00pm onwards"), { start: "15:00", finish: "" })
    assert.deepEqual(parseTimeLabel("TBC"), { start: "", finish: "" })
    assert.deepEqual(parseTimeLabel("11am or 12pm"), { start: "", finish: "" })
    assert.deepEqual(parseTimeLabel("11:00am to 2:00pm (TBC)"), { start: "11:00", finish: "14:00" })
  })

  test("impossible or 24 hour times are left empty, never guessed", () => {
    assert.deepEqual(parseTimeLabel("13:00"), { start: "", finish: "" })
    assert.deepEqual(parseTimeLabel("1:75pm"), { start: "", finish: "" })
    assert.deepEqual(parseTimeLabel("0am"), { start: "", finish: "" })
    assert.deepEqual(parseTimeLabel(undefined), { start: "", finish: "" })
    assert.deepEqual(parseTimeLabel(1100), { start: "", finish: "" })
  })

  test('"10 - 1pm": the 1pm is the finish, never the start', () => {
    const t = parseTimeLabel("10 - 1pm")
    assert.notEqual(t.start, "13:00")
  })

  test("cleanTime and clock", () => {
    assert.equal(cleanTime("09:45:00"), "09:45")
    assert.equal(cleanTime(" 7:05 "), "07:05")
    assert.equal(cleanTime("24:00"), "")
    assert.equal(cleanTime("12:60"), "")
    assert.equal(cleanTime(945), "")
    assert.equal(clock("00:00"), "12am")
    assert.equal(clock("12:00"), "12pm")
    assert.equal(clock("13:05"), "1:05pm")
    assert.equal(clock(""), "")
  })

  test("likelyPm only offers a fix that lands after the start", () => {
    assert.equal(likelyPm("10:30", "01:30"), "13:30")
    assert.equal(likelyPm("11:00", "12:30"), "")
    // An evening start with a small-hours finish is not turned into the afternoon.
    assert.equal(likelyPm("18:00", "02:00"), "")
    assert.equal(likelyPm("11:00", "11:00"), "")
  })
})

describe("money words and invoice states", () => {
  test("money", () => {
    assert.equal(money(890), "$890")
    assert.equal(money(1780), "$1,780")
    assert.equal(money(617.25), "$617.25")
    assert.equal(money(617.5), "$617.50")
    assert.equal(money(null), "")
    assert.equal(money(Number.NaN), "")
  })

  test("due today is due soon on the page and not overdue in the scan: the two agree", () => {
    const i = { id: "i", functionId: "f", kind: "balance", amount: 890, due: "2026-12-04", status: "outstanding", number: "", file: "" }
    assert.equal(invoiceState(i, "2026-12-04"), "due_soon")
    // $0 on a balance the scan worked out is nothing owing; anywhere else it is an amount not known.
    const zero = { status: "outstanding", due: "", amount: 0, kind: "balance", source: "scan" }
    assert.deepEqual([zero, { ...zero, source: "manual" }, { ...zero, kind: "deposit" }, { ...zero, amount: 5 }, { ...zero, status: "paid" }].map((x) => invoiceState(x, "2026-12-04")), ["nothing", "outstanding", "outstanding", "outstanding", "paid"])
    assert.equal(overdueCheck(i, "F", "2026-12-04", null, "scan"), null)
    assert.equal(invoiceState({ ...i, due: "2026-12-03" }, "2026-12-04"), "overdue")
    assert.ok(overdueCheck({ ...i, due: "2026-12-03" }, "F", "2026-12-04", null, "scan"))
    assert.equal(invoiceState({ ...i, due: "2026-12-11" }, "2026-12-04"), "due_soon")
    assert.equal(invoiceState({ ...i, due: "2026-12-12" }, "2026-12-04"), "outstanding")
    assert.equal(invoiceState({ ...i, due: "" }, "2026-12-04"), "outstanding")
  })

  test("paid wins over everything; says paid wins over overdue; a $0 line is never overdue", () => {
    const i = { amount: 890, due: "2026-11-01", status: "outstanding" }
    assert.equal(invoiceState({ ...i, status: "paid" }, "2026-12-04", true), "paid")
    assert.equal(invoiceState(i, "2026-12-04", true), "says_paid")
    assert.notEqual(invoiceState({ ...i, amount: 0 }, "2026-12-04"), "overdue")
    assert.equal(overdueCheck({ ...i, id: "i", functionId: "f", kind: "balance", amount: 0, number: "", file: "" }, "F", "2026-12-04", null, "scan"), null)
  })

  test("statusTag: deposit in and balance owed is Deposit paid, not Paid", () => {
    const base = { status: "confirmed", date: "2026-12-12", start: "11:00", pax: 20, openFlags: 0 }
    assert.equal(statusTag({ ...base, invoices: [{ kind: "deposit", status: "paid", amount: 890 }, { kind: "balance", status: "outstanding", amount: 890 }] }), "Deposit paid")
    assert.equal(statusTag({ ...base, invoices: [{ kind: "deposit", status: "outstanding", amount: 890 }] }), "Booked")
    assert.equal(statusTag({ ...base, invoices: [{ kind: "other", status: "paid", amount: 1780 }] }), "Paid")
    assert.equal(statusTag({ ...base, pax: null, invoices: [{ kind: "deposit", status: "paid", amount: 890 }] }), "TBC")
    assert.equal(statusTag({ ...base, status: "cancelled", openFlags: 3, invoices: [] }), "Cancelled")
  })
})
