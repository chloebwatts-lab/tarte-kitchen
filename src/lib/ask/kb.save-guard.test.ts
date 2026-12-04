import test from "node:test"
import assert from "node:assert/strict"
import { checkAnswerInput, nextAnswerId, revDate, rowToItem, sameItems, screenItem, stampFor, type AskItem } from "./kb"
import { exportFileName } from "./export"

// Test guard extras for in-app editing (4 Dec 2026). Made-up data only: the
// real answers are never in this (public) repo.

const input = (o: Record<string, unknown> = {}) => ({
  q: "Is there a high chair?", a: "Yes, ask at the counter.", kw: "baby; kids", who: "Venue manager",
  st: "Draft", venue: "Both", cat: "Hours & customer basics", open: "", ...o,
})

// "staff" joined on 4 Dec 2026 (the all-staff page): an owner's switch, not text.
const EDITABLE = ["a", "cat", "kw", "open", "q", "st", "staff", "venue", "who"]

test("a save can only change the nine editable fields, whatever else is sent", () => {
  // saveAskAnswer spreads the checked value straight into the row, so nothing
  // else (id, who confirmed it, the checked date, the order) may get through.
  const r = checkAnswerInput(input({
    id: "M999", src: "Functions", rev: "01/01/2020", confirmedBy: "Someone Else", updatedBy: "Someone Else",
    sort: -1, createdAt: "2020-01-01", by: "Someone Else",
  }))
  assert.ok(r.ok)
  if (!r.ok) return
  assert.deepEqual(Object.keys(r.value).sort(), EDITABLE)
})

test("missing or null optional fields save as empty, a missing question or answer does not", () => {
  const r = checkAnswerInput({ q: "Do you take cash?", a: "Yes.", who: "Venue manager", st: "Draft", venue: "Burleigh", kw: null })
  assert.ok(r.ok)
  if (r.ok) {
    assert.equal(r.value.kw, "")
    assert.equal(r.value.open, "")
    assert.equal(r.value.cat, "General")
  }
  assert.equal(checkAnswerInput(input({ q: null })).ok, false)
  assert.equal(checkAnswerInput(input({ a: undefined })).ok, false)
  assert.equal(checkAnswerInput({}).ok, false)
  assert.equal(checkAnswerInput("q=hello").ok, false)
})

test("the secret check reads the text after Windows line endings are tidied", () => {
  for (const c of [{ a: "Call her on 0412\r\n345 678" }, { open: "Alarm code is\r\n4821#" }, { kw: "  safe code: 1357  " }]) {
    const r = checkAnswerInput(input(c))
    assert.equal(r.ok, false, JSON.stringify(c))
    if (!r.ok) assert.match(r.error, /^Not saved/)
  }
})

test("no status gets past the secret check, Confirmed included", () => {
  for (const st of ["Verified", "Draft", "Needs owner check"]) {
    const r = checkAnswerInput(input({ st, a: "The door code is 2580" }))
    assert.equal(r.ok, false, st)
  }
})

test("Mark confirmed screens the stored row as it is, every field", () => {
  // The shape confirmAskAnswer reads back: open is an empty string, never missing.
  const row = { q: "Where is the spare key?", a: "Ask the opening manager.", open: "", who: "Venue manager", kw: "key; spare" }
  assert.equal(screenItem(row), null)
  assert.ok(screenItem({ ...row, open: "Lock box code is 7391" }))
  assert.ok(screenItem({ ...row, kw: "spare key; pin 4826" }))
  assert.ok(screenItem({ ...row, who: "Alex 0400 111 222" }))
  assert.ok(screenItem({ ...row, a: "Base rate is $31.50 an hour" }))
})

test("checked dates turn over at Brisbane midnight to the millisecond", () => {
  assert.equal(revDate(new Date("2026-12-04T13:59:59.999Z")), "04/12/2026")
  assert.equal(revDate(new Date("2026-12-04T14:00:00.000Z")), "05/12/2026")
  // Midnight UTC is 10am in Brisbane, same day.
  assert.equal(revDate(new Date("2026-12-04T00:00:00.000Z")), "04/12/2026")
})

test("Brisbane, not Sydney: no daylight saving shift in January", () => {
  // 23:30 on 15 Jan in Brisbane is 00:30 on 16 Jan in Sydney (AEDT).
  const d = new Date("2027-01-15T13:30:00Z")
  assert.equal(revDate(d), "15/01/2027")
  assert.equal(exportFileName(d), "Ask me anything 2027-01-15.xlsx")
  assert.deepEqual(stampFor("Verified", { rev: "" }, "Pat Example", d), { rev: "15/01/2027", confirmedBy: "Pat Example" })
})

test("confirming late at night stamps the Brisbane day, not the UTC day", () => {
  assert.equal(stampFor("Verified", null, "Office", new Date("2026-12-04T13:59:59.999Z")).rev, "04/12/2026")
  assert.equal(stampFor("Verified", null, "Office", new Date("2026-12-04T14:00:00.000Z")).rev, "05/12/2026")
  // Not confirmed: the old date stays even across midnight.
  assert.equal(stampFor("Draft", { rev: "01/12/2026" }, "Office", new Date("2026-12-04T14:00:00.000Z")).rev, "01/12/2026")
})

test("a new id is never one already in use, however the old ids are padded", () => {
  const lists = [
    ["M1", "M01", "M001"],
    ["M2", "M010"],
    ["M000"],
    ["M0099", "M100"],
    ["M9999"],
    ["Q001", "P01", "S01", "M255", "M256"],
  ]
  for (const ids of lists) {
    const next = nextAnswerId(ids)
    assert.equal(ids.includes(next), false, `${next} from ${ids.join(",")}`)
    // Georgia's id rule, so an export and re-upload keeps it.
    assert.match(next, /^[A-Za-z0-9_-]{1,20}$/)
  }
  assert.equal(nextAnswerId(["M1", "M01", "M001"]), "M002")
  assert.equal(nextAnswerId(["M2", "M010"]), "M011")
  assert.equal(nextAnswerId(["M000"]), "M001")
  assert.equal(nextAnswerId(["M9999"]), "M10000")
  assert.equal(nextAnswerId(new Set(["M005", "M003"])), "M006")
  // Lower case m is a different id (ids are case sensitive), so it is not counted.
  assert.equal(nextAnswerId(["m300"]), "M001")
})

test("an answer stored as a row reads back the same, so a repeat upload saves no extra copy", () => {
  const up: AskItem = { id: "Q010", src: "Functions", cat: "Pricing & payments", venue: "Functions", q: "Is there a deposit?", kw: "deposit", a: "Yes, $500 to hold the date.", who: "Events manager", st: "Draft", rev: "" }
  // As replaceLive stores it: empty open and confirmedBy.
  const row = { ...up, open: "", confirmedBy: "" }
  assert.ok(sameItems([up], [rowToItem(row)]))
  assert.ok(sameItems([{ ...up, open: "" }], [up]))
  // A confirmed in-app answer differs from Georgia's copy of it by who confirmed.
  assert.equal(sameItems([up], [rowToItem({ ...row, st: "Verified", rev: "04/12/2026", confirmedBy: "Pat Example" })]), false)
})
