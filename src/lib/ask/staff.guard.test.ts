import test from "node:test"
import assert from "node:assert/strict"
import { parseAskKb, rowToItem, sameItems, staffKb, staffVisible, type AnswerRow, type AskItem } from "./kb"
import { loadStaffKb } from "./staff"

// Test guard extras for the all-staff Ask me anything page (4 Dec 2026).
// Made-up data only: the real answers and names are never in this public repo.

const row = (o: Partial<AnswerRow> = {}): AnswerRow => ({
  id: "M001", src: "Manager", cat: "Hours & customer basics", venue: "Both", q: "Is there a high chair?", kw: "high chair baby",
  a: "Yes, two at each venue. Ask at the counter.", who: "Venue manager", st: "Verified", rev: "01/12/2026", open: "", confirmedBy: "",
  staff: true, ...o,
})
const item = (o: Partial<AnswerRow> = {}): AskItem => rowToItem(row(o))

const PLAIN = new Set(["id", "src", "cat", "venue", "q", "kw", "a", "who", "st", "rev"])

test("each answer on the staff copy carries only the plain answer fields, whatever else is on the row", () => {
  const busy = { ...item({ id: "M010" }), open: "", staff: true, updatedBy: "Pat Example", sort: 4, contacts: ["x"] } as unknown as AskItem
  const kb = staffKb([busy, item({ id: "M011", st: "Draft" })], {}, "04/12/2026")
  assert.deepEqual(kb.items.map((x) => x.id), ["M010", "M011"])
  for (const x of kb.items) for (const k of Object.keys(x)) assert.ok(PLAIN.has(k), `unexpected key ${k} on ${x.id}`)
})

test("a name behind a role only a hidden answer uses never reaches the staff copy", () => {
  const items = [
    item({ id: "M001", who: "Venue manager" }),
    item({ id: "M002", who: "Events manager", staff: false }),
    item({ id: "M003", who: "Head chef", st: "Needs owner check" }),
    item({ id: "M004", who: "Office", open: "Waiting on the new price" }),
  ]
  const people = { "Venue manager": "Sam Sample", "Events manager": "Alex Example", "Head chef": "Jo Placeholder", Office: "Lee Madeup" }
  const kb = staffKb(items, people, "04/12/2026")
  assert.deepEqual(kb.people, { "Venue manager": "Sam Sample" })
  assert.deepEqual(kb.contacts, [])
  const text = JSON.stringify(kb)
  for (const hidden of ["Alex Example", "Jo Placeholder", "Lee Madeup", "Waiting on the new price", "Events manager", "Head chef"]) {
    assert.equal(text.includes(hidden), false, hidden)
  }
})

test("a missing or odd staff flag stays managers only", () => {
  // An old copy or a row read without the column.
  const { staff: _gone, ...noFlag } = row()
  assert.equal(rowToItem(noFlag).staff, false)
  assert.equal(staffVisible(rowToItem(noFlag)), false)
  for (const odd of ["true", "yes", 1, null, {}]) {
    assert.equal(staffVisible({ staff: odd as unknown as boolean, st: "Verified", open: "" }), false, String(odd))
    assert.equal(rowToItem({ ...row(), staff: odd as unknown as boolean }).staff, false, String(odd))
  }
  assert.equal(staffKb([{ ...item(), staff: undefined }], {}, "04/12/2026").items.length, 0)
})

test("an open note of any length or a line break keeps an answer off the staff page", () => {
  assert.equal(staffVisible(item({ open: "x" })), false)
  assert.equal(staffVisible(item({ open: "\nAsk the owner first" })), false)
  assert.equal(staffVisible(item({ open: "\n\t " })), true)
})

test("a data.js cannot open an answer to staff by carrying its own flag", () => {
  const file = `window.TARTE_KB = ${JSON.stringify({
    built: "01/12/2026",
    items: [{ id: "M001", src: "Manager", cat: "General", venue: "Both", q: "Can people bring their dog?", kw: "dog", a: "Yes, outside on a lead.", who: "Venue manager", st: "Verified", rev: "", staff: true }],
    contacts: [],
    people: {},
  })};`
  const r = parseAskKb(file)
  assert.equal(r.ok, true)
  if (!r.ok) return
  assert.equal("staff" in r.data.items[0], false)
  assert.equal(staffVisible(r.data.items[0]), false)
})

test("an uploaded copy and the same answers, all managers only, count as the same", () => {
  const fromFile: AskItem = { id: "M001", src: "Manager", cat: "General", venue: "Both", q: "Q one", kw: "", a: "A one", who: "Venue manager", st: "Draft", rev: "" }
  const live = rowToItem({ ...row(), cat: "General", q: "Q one", kw: "", a: "A one", st: "Draft", rev: "", staff: false })
  assert.equal(sameItems([fromFile], [live]), true)
  assert.equal(sameItems([fromFile], [{ ...live, staff: true }]), false)
})

test("making the staff copy leaves the managers' answers as they were", () => {
  const items = [item({ id: "M001", open: "A clash", confirmedBy: "Pat Example" }), item({ id: "M002" })]
  const before = JSON.stringify(items)
  staffKb(items, { "Venue manager": "Sam Sample" }, "04/12/2026")
  assert.equal(JSON.stringify(items), before)
  assert.equal(items[0].open, "A clash")
  assert.equal(items[0].staff, true)
})

test("the staff loader keeps the database's order and never asks for names when there is nothing to show", async () => {
  let asked = 0
  const people = async () => { asked++; return { "Venue manager": "Sam Sample" } }
  assert.equal(await loadStaffKb({ rows: async () => [], people }), null)
  assert.equal(asked, 0)
  const at = new Date("2026-12-03T22:00:00Z")
  const kb = await loadStaffKb({ rows: async () => [{ ...row({ id: "M009" }), updatedAt: at }, { ...row({ id: "M002" }), updatedAt: at }], people })
  assert.deepEqual(kb?.items.map((x) => x.id), ["M009", "M002"])
  // 22:00 UTC on the 3rd is 08:00 on the 4th in Brisbane.
  assert.equal(kb?.built, "04/12/2026")
})
