import test from "node:test"
import assert from "node:assert/strict"
import { checkAnswerInput, rowToItem, sameItems, staffFlagFor, staffKb, staffVisible, toCheck, type AnswerRow, type AskItem } from "./kb"
import { loadStaffKb } from "./staff"
import { answerSheet } from "./export"

// Ask me anything for all staff (4 Dec 2026). Made-up data only: the real
// answers are never in this (public) repo.

const row = (o: Partial<AnswerRow & { updatedAt: Date }> = {}): AnswerRow & { updatedAt: Date } => ({
  id: "M001", src: "Manager", cat: "Hours & customer basics", venue: "Both", q: "Can people bring their dog?", kw: "dog",
  a: "Yes, outside on a lead.", who: "Venue manager", st: "Draft", rev: "", open: "", confirmedBy: "", staff: true,
  updatedAt: new Date("2026-12-04T01:00:00Z"), ...o,
})
const item = (o: Partial<AnswerRow> = {}): AskItem => rowToItem(row(o))

test("staff see an answer only when it is let through, not waiting on an owner, and has no open note", () => {
  assert.equal(staffVisible(item()), true)
  assert.equal(staffVisible(item({ st: "Verified" })), true)
  assert.equal(staffVisible(item({ staff: false })), false)
  assert.equal(staffVisible(item({ st: "Needs owner check" })), false)
  assert.equal(staffVisible(item({ open: "Waiting on a price" })), false)
  assert.equal(staffVisible(item({ open: "   " })), true)
  // No flag at all (an old copy, a data.js) is managers only.
  assert.equal(staffVisible({ st: "Draft" }), false)
  assert.equal(staffVisible({ st: "Draft", staff: undefined, open: "" }), false)
})

test("the staff copy leaves out hidden answers, the open note, the flag and the Who to ask list", () => {
  const items = [
    item({ id: "M001", st: "Verified", confirmedBy: "Pat Example" }),
    item({ id: "M002", staff: false, a: "Managers only text" }),
    item({ id: "M003", st: "Needs owner check" }),
    item({ id: "M004", open: "A clash" }),
    item({ id: "Q001", who: "Events manager" }),
  ]
  const kb = staffKb(items, { "Venue manager": "Sam Sample", "Events manager": "Alex Example", Owner: "Pat Example" }, "04/12/2026")
  assert.deepEqual(kb.items.map((x) => x.id), ["M001", "Q001"])
  for (const x of kb.items) {
    assert.equal("open" in x, false)
    assert.equal("staff" in x, false)
  }
  // Who confirmed it is a name too: the staff card just says "Confirmed by management".
  assert.equal("by" in kb.items[0], false)
  assert.equal(JSON.stringify(kb).includes("Pat Example"), false)
  assert.deepEqual(kb.contacts, [])
  // Only the names behind the "who" lines staff can see.
  assert.deepEqual(kb.people, { "Venue manager": "Sam Sample", "Events manager": "Alex Example" })
  assert.equal(JSON.stringify(kb).includes("Managers only text"), false)
  assert.equal(JSON.stringify(kb).includes("A clash"), false)
})

test("the staff page loader never returns a hidden row, even if the database sends one", async () => {
  const sent = [row({ id: "M001" }), row({ id: "M002", staff: false }), row({ id: "M003", st: "Needs owner check" }), row({ id: "M004", open: "x" })]
  const kb = await loadStaffKb({ rows: async () => sent, people: async () => ({ "Venue manager": "Sam Sample", Owner: "Pat Example" }) })
  assert.ok(kb)
  assert.deepEqual(kb?.items.map((x) => x.id), ["M001"])
  assert.deepEqual(kb?.contacts, [])
  assert.deepEqual(kb?.people, { "Venue manager": "Sam Sample" })
  assert.equal(kb?.built, "04/12/2026")
})

test("the staff page shows nothing, rather than everything, when there is nothing to show", async () => {
  assert.equal(await loadStaffKb({ rows: async () => [], people: async () => ({}) }), null)
  assert.equal(await loadStaffKb({ rows: async () => [row({ staff: false }), row({ id: "M002", st: "Needs owner check" })], people: async () => ({}) }), null)
})

test("the staff copy is dated by the newest change among the answers it shows", async () => {
  const kb = await loadStaffKb({
    rows: async () => [row({ id: "M001" }), row({ id: "M002", updatedAt: new Date("2026-12-05T14:30:00Z") })],
    people: async () => ({}),
  })
  assert.equal(kb?.built, "06/12/2026")
})

test("only a real true lets staff see a saved answer", () => {
  const base = { q: "Is there a high chair?", a: "Yes, ask at the counter.", who: "Venue manager", st: "Draft", venue: "Both" }
  const v = (staff: unknown) => {
    const r = checkAnswerInput({ ...base, staff })
    return r.ok ? r.value.staff : "refused"
  }
  assert.equal(v(true), true)
  assert.equal(v(false), false)
  assert.equal(v(undefined), false)
  assert.equal(v("true"), false)
  assert.equal(v(1), false)
})

test("owners can list the answers hidden from staff", () => {
  const items = [item({ id: "M001" }), item({ id: "M002", staff: false }), { ...item({ id: "M003" }), staff: undefined }]
  assert.deepEqual(toCheck(items, "Hidden").map((x) => x.id), ["M002", "M003"])
})

test("a change to who may see an answer counts as a change, so a copy is saved before a replace", () => {
  assert.equal(sameItems([item()], [item({ staff: false })]), false)
  assert.equal(sameItems([item()], [item()]), true)
})

test("the Excel backup says whether staff see each answer", () => {
  const s = answerSheet([{ ...item(), updatedBy: "", updatedAt: "" }, { ...item({ id: "M002", staff: false }), updatedBy: "", updatedAt: "" }])
  const col = s.columns.findIndex((c) => c.header === "Staff switch")
  assert.ok(col >= 0)
  assert.equal(s.rows[0][col], "Yes")
  assert.equal(s.rows[1][col], "No")
  assert.equal(s.rows[0].length, s.columns.length)
})

test("a whole-set replace keeps each answer's flag unless the copy carries its own; new ids start hidden", () => {
  const before = new Map([["M001", true], ["M002", false]])
  assert.equal(staffFlagFor({ id: "M001" }, before), true)
  assert.equal(staffFlagFor({ id: "M002" }, before), false)
  assert.equal(staffFlagFor({ id: "M999" }, before), false)
  assert.equal(staffFlagFor({ id: "M001", staff: false }, before), false)
  assert.equal(staffFlagFor({ id: "M999", staff: true }, before), true)
  assert.equal(staffFlagFor({ id: "M001" }, new Map()), false)
})
