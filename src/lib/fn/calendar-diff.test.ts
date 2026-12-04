import { describe, test } from "node:test"
import assert from "node:assert/strict"
import type { RawCalendarEvent } from "@/lib/functions/calendar"
import { calendarDiff, linkScore, wordStartLink, type DiffFunction } from "./calendar-diff"

// Made-up names only: this repo is public.

const RANGE = { from: "2026-12-01", to: "2026-12-31" }
/** Long dashes, built from char codes so none sits in this file (house rule). */
const EM = String.fromCharCode(0x2014)
const EN = String.fromCharCode(0x2013)

/** A timed entry on hello@'s calendar at a Brisbane day and time. */
function ev(id: string, summary: string, day: string, time?: string, end?: string): RawCalendarEvent {
  if (!time) return { id, summary, start: { date: day }, end: { date: day } }
  const iso = (t: string) => new Date(`${day}T${t}:00+10:00`).toISOString()
  return { id, summary, start: { dateTime: iso(time) }, end: end ? { dateTime: iso(end) } : undefined }
}

function fn(p: Partial<DiffFunction> & { id: string; name: string; date: string }): DiffFunction {
  return { start: "", pax: null, venue: "Tea Garden", status: "confirmed", ...p }
}

describe("calendar differences", () => {
  test("a function on the calendar with the same day, time and guests is not a difference", () => {
    const out = calendarDiff({
      ...RANGE,
      functions: [fn({ id: "f1", name: "Quillon 60th Birthday", date: "2026-12-05", start: "11:00", pax: 42, venue: "Beach House", space: "The Hideout" })],
      events: [ev("e1", "Quillon 60th hideout 42pax", "2026-12-05", "11:00", "13:30")],
    })
    assert.deepEqual(out, [])
  })

  test("guest numbers that disagree are listed with both figures", () => {
    const out = calendarDiff({
      ...RANGE,
      functions: [fn({ id: "f1", name: "Quillon 60th Birthday", date: "2026-12-05", start: "11:00", pax: 42 })],
      events: [ev("e1", "Quillon 60th 38 pax", "2026-12-05", "11:00")],
    })
    assert.equal(out.length, 1)
    assert.equal(out[0].kind, "pax")
    assert.equal(out[0].functionId, "f1")
    assert.equal(out[0].calendarId, "e1")
    assert.match(out[0].text, /calendar says 38 guests, Functions says 42/)
    assert.match(out[0].text, /^Sat,? 5 Dec: /)
  })

  test("a different start time is listed; an arrival time on the calendar is not", () => {
    const diff = calendarDiff({
      ...RANGE,
      functions: [fn({ id: "f1", name: "Brindlewood family lunch", date: "2026-12-06", start: "12:00", pax: 18 })],
      events: [ev("e1", "Brindlewood lunch 18pax", "2026-12-06", "12:30")],
    })
    assert.equal(diff.length, 1)
    assert.equal(diff[0].kind, "time")
    assert.match(diff[0].text, /calendar has a different time: 12:30pm on the calendar, 12pm in Functions/)

    const arrival = calendarDiff({
      ...RANGE,
      functions: [fn({ id: "f1", name: "Brindlewood family lunch", date: "2026-12-06", start: "12:00", arrive: "11:45", pax: 18 })],
      events: [ev("e1", "Brindlewood lunch 18pax", "2026-12-06", "11:45")],
    })
    assert.deepEqual(arrival, [])
  })

  test("no start time in Functions but one on the calendar says so", () => {
    const out = calendarDiff({
      ...RANGE,
      functions: [fn({ id: "f1", name: "Okonkwo bridal shower", date: "2026-12-20", pax: 24 })],
      events: [ev("e1", "Okonkwo bridal shower 24 pax", "2026-12-20", "11:00")],
    })
    assert.equal(out.length, 1)
    assert.match(out[0].text, /Functions has no start time, the calendar says 11am/)
  })

  test("an all-day entry has no time to compare", () => {
    const out = calendarDiff({
      ...RANGE,
      functions: [fn({ id: "f1", name: "Okonkwo bridal shower", date: "2026-12-20", start: "11:00", pax: 24 })],
      events: [ev("e1", "Okonkwo bridal shower", "2026-12-20")],
    })
    assert.deepEqual(out, [])
  })

  test("each side alone is listed: calendar only and Functions only", () => {
    const out = calendarDiff({
      ...RANGE,
      functions: [fn({ id: "f1", name: "Fairhaven Engagement", date: "2026-12-19", start: "17:00", pax: 36, venue: "Beach House" })],
      events: [ev("e1", "Marchetti office lunch", "2026-12-23", "12:00")],
    })
    assert.deepEqual(
      out.map((d) => [d.kind, d.date]),
      [
        ["functions_only", "2026-12-19"],
        ["calendar_only", "2026-12-23"],
      ]
    )
    assert.match(out[0].text, /Fairhaven Engagement is in Functions but not on the calendar\./)
    assert.match(out[1].text, /"Marchetti office lunch" is on the calendar but not in Functions\./)
  })

  test("the same name on a different day is not a match", () => {
    const out = calendarDiff({
      ...RANGE,
      functions: [fn({ id: "f1", name: "Quillon 60th", date: "2026-12-05", start: "11:00", pax: 42 })],
      events: [ev("e1", "Quillon 60th 42pax", "2026-12-06", "11:00")],
    })
    assert.deepEqual(out.map((d) => d.kind).sort(), ["calendar_only", "functions_only"])
  })

  test("a name word at the start of a calendar word matches (Quillons, Quillon)", () => {
    assert.equal(wordStartLink("QUILLONS hideout lunch", ["quillon"]), true)
    assert.equal(wordStartLink("Aquillon lunch", ["quillon"]), false)
    assert.ok(linkScore("QUILLONS hideout lunch", ["quillon"]) > 0)
    const out = calendarDiff({
      ...RANGE,
      functions: [fn({ id: "f1", name: "Quillon Family Lunch", date: "2026-12-06", start: "12:00", pax: 18, venue: "Beach House", space: "The Hideout" })],
      events: [ev("e1", "QUILLONS hideout lunch 18pax", "2026-12-06", "12:00")],
    })
    assert.deepEqual(out, [])
  })

  test("best name match wins when two functions share a day", () => {
    const out = calendarDiff({
      ...RANGE,
      functions: [
        fn({ id: "f1", name: "Tamsin Okafor baby shower", date: "2026-12-12", start: "10:00", pax: 20 }),
        fn({ id: "f2", name: "Tamsin Bellweather 30th", date: "2026-12-12", start: "14:00", pax: 30 }),
      ],
      events: [ev("e1", "Tamsin Bellweather 30th 30pax", "2026-12-12", "14:00"), ev("e2", "Okafor shower TG 20pax", "2026-12-12", "10:00")],
    })
    assert.deepEqual(out, [])
  })

  test("a booking reference on the calendar entry is a certain match", () => {
    const out = calendarDiff({
      ...RANGE,
      functions: [fn({ id: "f1", name: "Corporate lunch", date: "2026-12-10", start: "12:00", pax: 25, refs: ["TARTE-2026-00999"] })],
      events: [{ ...ev("e1", "Lunch booking 30pax", "2026-12-10", "12:00"), description: "Invoice TARTE-2026-00999 sent" }],
    })
    assert.equal(out.length, 1)
    assert.equal(out[0].kind, "pax")
  })

  test("one each side on a day with the same start pairs up even with a different name", () => {
    const out = calendarDiff({
      ...RANGE,
      functions: [fn({ id: "f1", name: "Christmas Party", date: "2026-12-18", start: "18:00", pax: 40, venue: "Beach House" })],
      events: [ev("e1", "Harbourline staff party", "2026-12-18", "18:00")],
    })
    assert.deepEqual(out, [])
  })

  test("a cancelled function still on the calendar is listed; one off the calendar is not", () => {
    const out = calendarDiff({
      ...RANGE,
      functions: [
        fn({ id: "f1", name: "Penhallow baby shower", date: "2026-12-13", start: "10:00", status: "cancelled" }),
        fn({ id: "f2", name: "Vasquez-Lind lunch", date: "2026-12-14", start: "12:00", status: "cancelled" }),
      ],
      events: [ev("e1", "Penhallow baby shower", "2026-12-13", "10:00")],
    })
    assert.equal(out.length, 1)
    assert.equal(out[0].kind, "cancelled")
    assert.match(out[0].text, /Penhallow baby shower is cancelled in Functions but still on the calendar\./)
  })

  test("a TBC hold on the calendar says it is held", () => {
    const out = calendarDiff({ ...RANGE, functions: [], events: [ev("e1", "TBC - Pemberley hideout 40pax", "2026-12-09", "11:00")] })
    assert.equal(out.length, 1)
    assert.match(out[0].text, /\(held, TBC\) is on the calendar but not in Functions/)
  })

  test("Now Book It groups and dated enquiries on the calendar are not differences", () => {
    const out = calendarDiff({
      ...RANGE,
      functions: [],
      events: [ev("e1", "High tea Ravensworth 12 pax", "2026-12-16", "10:00"), ev("e2", "ENQUIRY Delacroix 21st", "2026-12-09", "18:00")],
      others: [
        { date: "2026-12-16", name: "Now Book It group", pax: 12, start: "10:00" },
        { date: "2026-12-09", name: "Delacroix 21st", pax: 20 },
      ],
    })
    assert.deepEqual(out, [])
  })

  test("hidden functions, dateless ones and days outside the range are left out", () => {
    const out = calendarDiff({
      ...RANGE,
      functions: [
        fn({ id: "f1", name: "Sample row", date: "2026-12-05", status: "hidden" }),
        fn({ id: "f2", name: "Date TBC party", date: "" }),
        fn({ id: "f3", name: "January lunch", date: "2027-01-04" }),
      ],
      events: [ev("e1", "Somerset lunch", "2027-01-05", "12:00")],
    })
    assert.deepEqual(out, [])
  })

  test("cancelled and outside bookings on the calendar are ignored, and no text has a long dash", () => {
    const out = calendarDiff({
      ...RANGE,
      functions: [fn({ id: "f1", name: "Quillon 60th", date: "2026-12-05", start: "11:00", pax: 42 })],
      events: [
        ev("e1", `Quillon 60th ${EM} 38 pax`, "2026-12-05", "10:30"),
        ev("e2", "Cancelled: Thornbury lunch", "2026-12-07", "12:00"),
        { ...ev("e3", "Paddle board hire", "2026-12-07", "09:00") },
        { ...ev("e4", "Team call", "2026-12-08", "09:00"), organizer: { email: "someone@example.com" } },
        ev("e5", `Waverley ${EN} Hollis lunch`, "2026-12-21", "12:00"),
      ],
    })
    assert.deepEqual(out.map((d) => d.kind), ["pax", "time", "calendar_only"])
    for (const d of out) assert.doesNotMatch(d.text, new RegExp(`[${EN}${EM}]`))
  })
})
