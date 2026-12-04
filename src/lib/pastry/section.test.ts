import { test } from "node:test"
import assert from "node:assert/strict"
import { cleanText, dayString, isPrepList, noteVisible, taskOnDay } from "./section"

test("cleanText trims, collapses whitespace and caps length", () => {
  assert.equal(cleanText("  Laminate   croissant\n dough ", 120), "Laminate croissant dough")
  assert.equal(cleanText("   ", 120), "")
  assert.equal(cleanText("abcdef", 3), "abc")
  assert.equal(cleanText("ab   cd", 3), "ab")
})

test("isPrepList only accepts the three lists", () => {
  assert.equal(isPrepList("DAILY"), true)
  assert.equal(isPrepList("AFTERNOON"), true)
  assert.equal(isPrepList("PASTRY_ROOM"), true)
  assert.equal(isPrepList("daily"), false)
  assert.equal(isPrepList(null), false)
})

test("old one-off jobs still show only on their own day", () => {
  const day = "2026-10-05"
  assert.equal(taskOnDay({ isActive: true, onlyDay: new Date("2026-10-05T00:00:00Z") }, day), true)
  assert.equal(taskOnDay({ isActive: true, onlyDay: new Date("2026-10-04T00:00:00Z") }, day), false)
  assert.equal(taskOnDay({ isActive: true, onlyDay: new Date("2026-10-06T00:00:00Z") }, day), false)
  assert.equal(taskOnDay({ isActive: false, onlyDay: null }, day), false)
})

test("a job stays on until it is ticked, then drops off from the next day", () => {
  const job = { isActive: true, onlyDay: null }
  // Shawna's test: mark one job done, add one for tomorrow, move the date forward a day.
  const thu = "2026-12-03"
  const fri = "2026-12-04"
  const done = { ...job, doneDays: [thu] }
  const addedForTomorrow = { ...job, doneDays: [] as string[] }
  const notDone = { ...job, doneDays: [] as string[] }
  // Thursday: the ticked job is still there (crossed out on the page), the others too.
  assert.equal(taskOnDay(done, thu, done.doneDays), true)
  assert.equal(taskOnDay(addedForTomorrow, thu, addedForTomorrow.doneDays), true)
  // Friday: the ticked job has gone; the new one and the unfinished one carry over.
  assert.equal(taskOnDay(done, fri, done.doneDays), false)
  assert.equal(taskOnDay(addedForTomorrow, fri, addedForTomorrow.doneDays), true)
  assert.equal(taskOnDay(notDone, fri, notDone.doneDays), true)
  // And it never comes back on a later day.
  assert.equal(taskOnDay(done, "2026-12-10", done.doneDays), false)
  // Ticked today only: still showing today.
  assert.equal(taskOnDay(job, fri, [fri]), true)
  // Taken off the list: gone whatever its ticks.
  assert.equal(taskOnDay({ isActive: false, onlyDay: null }, fri, []), false)
})

test("job suggestions: one per name, most used spelling, most used first", () => {
  const { jobSuggestions } = require("./section") as typeof import("./section")
  // Newest first, as the page reads them.
  const labels = ["Cruller", "Roll cookies", "cruller", "Crueller", "Cruller", "Roll Cookies", "  Granola ", "", "Roll cookies"]
  assert.deepEqual(jobSuggestions(labels), ["Cruller", "Roll cookies", "Crueller", "Granola"])
  assert.deepEqual(jobSuggestions(labels, 2), ["Cruller", "Roll cookies"])
  assert.deepEqual(jobSuggestions([]), [])
  // A tie keeps the newest spelling.
  assert.deepEqual(jobSuggestions(["Friand", "friand"]), ["Friand"])
})

test("dayString reads a DATE column without shifting the day", () => {
  assert.equal(dayString(new Date("2026-10-05T00:00:00.000Z")), "2026-10-05")
})

test("sorted notes drop off after three days, open notes never do", () => {
  const now = new Date("2026-10-05T02:00:00Z")
  assert.equal(noteVisible({ doneAt: null }, now), true)
  assert.equal(noteVisible({ doneAt: new Date("2026-10-03T03:00:00Z") }, now), true)
  assert.equal(noteVisible({ doneAt: new Date("2026-10-02T01:00:00Z") }, now), false)
})

test("priority: only 1, 2 and 3 count; anything else is medium", () => {
  const { isPriority, toPriority, DEFAULT_PRIORITY } = require("./section") as typeof import("./section")
  assert.equal(isPriority(1), true)
  assert.equal(isPriority(3), true)
  assert.equal(isPriority(0), false)
  assert.equal(isPriority(4), false)
  assert.equal(isPriority("1"), false)
  assert.equal(toPriority("1"), 1)
  assert.equal(toPriority("3"), 3)
  assert.equal(toPriority(7), DEFAULT_PRIORITY)
  assert.equal(toPriority(null), 2)
  assert.equal(toPriority("urgent"), 2)
})

test("priority: tapping walks 1, 2, 3, 1", () => {
  const { nextPriority } = require("./section") as typeof import("./section")
  assert.equal(nextPriority(1), 2)
  assert.equal(nextPriority(2), 3)
  assert.equal(nextPriority(3), 1)
})

test("priority: urgent first, added order kept inside a priority", () => {
  const { byPriority } = require("./section") as typeof import("./section")
  const rows = [
    { id: "a", priority: 2 },
    { id: "b", priority: 3 },
    { id: "c", priority: 1 },
    { id: "d", priority: 2 },
    { id: "e", priority: 1 },
  ]
  assert.deepEqual(byPriority(rows).map((r) => r.id), ["c", "e", "a", "d", "b"])
  assert.deepEqual(byPriority([]), [])
  assert.deepEqual(rows.map((r) => r.id), ["a", "b", "c", "d", "e"], "input untouched")
})

test("list notes keep line breaks, lose trailing space, cap at the limit", () => {
  const { cleanNote, MAX_LIST_NOTE_LENGTH } = require("./section") as typeof import("./section")
  assert.equal(cleanNote("Croissants first  \r\nthen danish   "), "Croissants first\nthen danish")
  assert.equal(cleanNote("   "), "")
  assert.equal(cleanNote("x".repeat(MAX_LIST_NOTE_LENGTH + 50)).length, MAX_LIST_NOTE_LENGTH)
})

// ─── Added by test-guard, 14 Oct 2026 ───────────────────────────────────────

test("toPriority: numeric strings from a form land, everything else is medium", () => {
  const { toPriority } = require("./section") as typeof import("./section")
  assert.equal(toPriority(" 3 "), 3, "Number() trims")
  assert.equal(toPriority("1.0"), 1)
  assert.equal(toPriority(""), 2, "empty string is 0, not a priority")
  assert.equal(toPriority("0"), 2)
  assert.equal(toPriority(1.5), 2)
  assert.equal(toPriority(-1), 2)
  assert.equal(toPriority(true), 2)
  assert.equal(toPriority(undefined), 2)
  assert.equal(toPriority([1]), 2, "an array is not a number")
})

test("byPriority: same priority keeps added order, done state does not reorder", () => {
  const { byPriority } = require("./section") as typeof import("./section")
  const rows = [
    { id: "laminate", priority: 2, done: true },
    { id: "egg wash", priority: 2, done: false },
    { id: "danish", priority: 2, done: true },
  ]
  assert.deepEqual(byPriority(rows).map((r) => r.id), ["laminate", "egg wash", "danish"])
  assert.deepEqual(byPriority([{ id: "only", priority: 1 }]).map((r) => r.id), ["only"])
})

test("cleanNote: inner blank lines and leading indent stay, line-end tabs and CR go", () => {
  const { cleanNote, MAX_LIST_NOTE_LENGTH } = require("./section") as typeof import("./section")
  assert.equal(cleanNote("Bridor croissant x 60\t\r\n\r\n  - proof at 6am\n\n"), "Bridor croissant x 60\n\n  - proof at 6am")
  assert.equal(cleanNote("\r\n"), "")
  assert.equal(cleanNote(""), "")
  const capped = cleanNote("x".repeat(MAX_LIST_NOTE_LENGTH - 1) + "   y")
  assert.equal(capped.length, MAX_LIST_NOTE_LENGTH - 1, "the cap never leaves a trailing space behind")
})

test("emptyLists has one entry per list, pastry room included", () => {
  const { emptyLists, PREP_LISTS } = require("./section") as typeof import("./section")
  const lists = emptyLists<string[]>(() => [])
  assert.deepEqual(Object.keys(lists), PREP_LISTS.map((l) => l.key))
  assert.deepEqual(lists.PASTRY_ROOM, [])
  lists.DAILY.push("x")
  assert.deepEqual(lists.AFTERNOON, [], "each list gets its own value")
})

test("isPrepList accepts exactly the keys in PREP_LISTS and nothing that merely looks like one", () => {
  const { isPrepList, PREP_LISTS } = require("./section") as typeof import("./section")
  for (const l of PREP_LISTS) assert.equal(isPrepList(l.key), true, l.key)
  assert.equal(PREP_LISTS.length, 3)
  assert.equal(isPrepList("PASTRY ROOM"), false)
  assert.equal(isPrepList("pastry_room"), false)
  assert.equal(isPrepList(""), false)
  assert.equal(isPrepList(undefined), false)
  assert.equal(isPrepList({ key: "DAILY" }), false)
  assert.equal(new Set(PREP_LISTS.map((l) => l.key)).size, PREP_LISTS.length, "list keys are unique")
})

test("emptyLists calls the maker once per list and works for primitives", () => {
  const { emptyLists, PREP_LISTS } = require("./section") as typeof import("./section")
  let calls = 0
  const notes = emptyLists<string>(() => {
    calls++
    return ""
  })
  assert.equal(calls, PREP_LISTS.length)
  assert.deepEqual(notes, { DAILY: "", AFTERNOON: "", PASTRY_ROOM: "" })
})

// ─── Added by test-guard, 4 Dec 2026 ────────────────────────────────────────

test("a job ticked late at night drops off at Brisbane midnight, not UTC midnight", () => {
  const { brisbaneDay } = require("../high-tea/prep") as typeof import("../high-tea/prep")
  const { taskOnDay, dayString } = require("./section") as typeof import("./section")
  const job = { isActive: true, onlyDay: null }
  // Ticked 11:50pm Thursday 3 Dec in Brisbane (13:50 UTC), stored as a DATE at UTC midnight.
  const tickDay = brisbaneDay(0, new Date("2026-12-03T13:50:00Z"))
  assert.equal(tickDay, "2026-12-03")
  const stored = dayString(new Date(`${tickDay}T00:00:00.000Z`))
  // 11:59pm Thursday Brisbane: still on, crossed out.
  assert.equal(taskOnDay(job, brisbaneDay(0, new Date("2026-12-03T13:59:00Z")), [stored]), true)
  // 12:10am Friday Brisbane is still Thursday in UTC, but the job has gone.
  const friEarly = brisbaneDay(0, new Date("2026-12-03T14:10:00Z"))
  assert.equal(friEarly, "2026-12-04")
  assert.equal(taskOnDay(job, friEarly, [stored]), false)
  // An unticked job added that night is there in the morning.
  assert.equal(taskOnDay(job, friEarly, []), true)
})

test("taskOnDay: year end, a tick dated ahead, and old one-offs ignore ticks", () => {
  const { taskOnDay } = require("./section") as typeof import("./section")
  const job = { isActive: true, onlyDay: null }
  // Ticked New Year's Eve: gone on 1 Jan, an unticked one carries into the new year.
  assert.equal(taskOnDay(job, "2027-01-01", ["2026-12-31"]), false)
  assert.equal(taskOnDay(job, "2027-01-01", []), true)
  // A tick dated after the day being shown (clock skew) never hides it early.
  assert.equal(taskOnDay(job, "2026-12-04", ["2026-12-05"]), true)
  // Ticked on two days: gone from the day after the first.
  assert.equal(taskOnDay(job, "2026-12-04", ["2026-12-04", "2026-12-02"]), false)
  // Old "just today" job ticked on its own day: still shows that day, crossed out; never after.
  const oneOff = { isActive: true, onlyDay: new Date("2026-12-03T00:00:00Z") }
  assert.equal(taskOnDay(oneOff, "2026-12-03", ["2026-12-03"]), true)
  assert.equal(taskOnDay(oneOff, "2026-12-04", []), false)
})

test("jobSuggestions: spacing variants are one job, the cap holds, zero gives nothing", () => {
  const { jobSuggestions, MAX_JOB_SUGGESTIONS } = require("./section") as typeof import("./section")
  assert.deepEqual(jobSuggestions(["Roll  cookies", "roll cookies ", "Roll cookies"]), ["Roll cookies"])
  assert.deepEqual(jobSuggestions(["   ", "\n"]), [])
  assert.deepEqual(jobSuggestions(["Cruller"], 0), [])
  const many = Array.from({ length: MAX_JOB_SUGGESTIONS + 100 }, (_, i) => `Job ${i}`)
  const out = jobSuggestions(many)
  assert.equal(out.length, MAX_JOB_SUGGESTIONS)
  assert.equal(new Set(out).size, out.length, "no duplicates for the datalist keys")
  assert.equal(out[0], "Job 0", "equal counts keep newest first")
})
