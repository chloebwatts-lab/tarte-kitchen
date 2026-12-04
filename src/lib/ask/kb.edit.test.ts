import test from "node:test"
import assert from "node:assert/strict"
import { checkAnswerInput, nextAnswerId, revDate, rowToItem, sameItems, stampFor, toCheck, type AskItem } from "./kb"
import { answerSheet, contactSheet, exportFileName, safeCell } from "./export"

// Made-up data only. The real answers are never in this (public) repo.
const input = (o: Record<string, unknown> = {}) => ({
  q: "Can people bring their dog?", a: "Yes, dogs are welcome outside on a lead.", kw: "dog; pets", who: "Venue manager",
  st: "Draft", venue: "Both", cat: "Hours & customer basics", open: "", ...o,
})
const item = (o: Partial<AskItem> = {}): AskItem => ({
  id: "M001", src: "Manager", cat: "General", venue: "Both", q: "Q?", kw: "", a: "A.", who: "Owner", st: "Draft", rev: "", ...o,
})

test("a good answer is trimmed and saved as typed", () => {
  const r = checkAnswerInput(input({ q: "  Can people bring their dog?  ", a: "Line one\r\nLine two\r", cat: "" }))
  assert.ok(r.ok)
  if (!r.ok) return
  assert.equal(r.value.q, "Can people bring their dog?")
  assert.equal(r.value.a, "Line one\nLine two")
  assert.equal(r.value.cat, "General")
})

test("refuses an answer with no question, no answer, no one to ask, or an odd status or venue", () => {
  for (const bad of [input({ q: "  " }), input({ a: "" }), input({ who: "" }), input({ st: "Done" }), input({ st: "" }), input({ venue: "Sydney" })]) {
    assert.equal(checkAnswerInput(bad).ok, false, JSON.stringify(bad))
  }
})

test("refuses something that is not text, or far too long", () => {
  assert.equal(checkAnswerInput(null).ok, false)
  assert.equal(checkAnswerInput([input()]).ok, false)
  assert.equal(checkAnswerInput(input({ a: 42 })).ok, false)
  assert.equal(checkAnswerInput(input({ q: { x: 1 } })).ok, false)
  const long = checkAnswerInput(input({ a: "x".repeat(6001) }))
  assert.equal(long.ok, false)
  if (!long.ok) assert.match(long.error, /too long/)
  assert.ok(checkAnswerInput(input({ a: "x".repeat(6000) })).ok)
})

test("every save gets the secret check, in any field", () => {
  const cases: Record<string, unknown>[] = [
    { a: "The alarm code is 4821#" },
    { a: "Call her on 0412 345 678" },
    { a: "Pay into BSB 123-456" },
    { a: "Juniors are paid $14.20 an hour" },
    { a: "TFN 123 456 789" },
    { kw: "alarm; pin is 9911" },
    { open: "Safe code: 2468" },
    { who: "Sam on 0412345678" },
    { q: "What is the wifi password: tarte1234" },
  ]
  for (const c of cases) {
    const r = checkAnswerInput(input(c))
    assert.equal(r.ok, false, JSON.stringify(c))
    if (!r.ok) assert.match(r.error, /^Not saved/)
  }
  // Ordinary money and numbers still go through.
  assert.ok(checkAnswerInput(input({ a: "Set lunch is $69 a head, minimum 20 guests, deposit $500." })).ok)
  assert.ok(checkAnswerInput(input({ a: "Call the office on 07 5555 0000 or email hello@example.com" })).ok)
})

test("a new question gets the next free M number", () => {
  assert.equal(nextAnswerId(["M001", "M240", "Q088", "P15", "S10"]), "M241")
  assert.equal(nextAnswerId([]), "M001")
  assert.equal(nextAnswerId(["Q001", "M12a", "XM400"]), "M001")
  assert.equal(nextAnswerId(["M999"]), "M1000")
  assert.equal(nextAnswerId(["M007"]), "M008")
})

test("checked dates are Brisbane days, dd/mm/yyyy", () => {
  assert.equal(revDate(new Date("2026-12-04T13:59:00Z")), "04/12/2026")
  // 00:30 on 5 Dec in Brisbane is still 4 Dec in UTC.
  assert.equal(revDate(new Date("2026-12-04T14:30:00Z")), "05/12/2026")
  assert.equal(revDate(new Date("2026-12-31T14:00:00Z")), "01/01/2027")
})

test("saving as confirmed stamps who and today; anything else clears the name and keeps the date", () => {
  const now = new Date("2026-12-04T01:00:00Z")
  assert.deepEqual(stampFor("Verified", { rev: "27/11/2026" }, "Pat Example", now), { rev: "04/12/2026", confirmedBy: "Pat Example" })
  assert.deepEqual(stampFor("Draft", { rev: "27/11/2026" }, "Pat Example", now), { rev: "27/11/2026", confirmedBy: "" })
  assert.deepEqual(stampFor("Needs owner check", null, "Pat Example", now), { rev: "", confirmedBy: "" })
  assert.deepEqual(stampFor("Verified", null, "Office", now), { rev: "04/12/2026", confirmedBy: "Office" })
})

test("a stored row reads back in Georgia's shape, empty extras left off", () => {
  const row = { id: "M002", src: "Manager", cat: "General", venue: "Both", q: "Q?", kw: "", a: "A.", who: "Owner", st: "Draft", rev: "", open: "", confirmedBy: "" }
  const it = rowToItem(row)
  assert.equal("open" in it, false)
  assert.equal("by" in it, false)
  const full = rowToItem({ ...row, open: "Waiting on a price", confirmedBy: "Pat Example", st: "Verified" })
  assert.equal(full.open, "Waiting on a price")
  assert.equal(full.by, "Pat Example")
})

test("same answers compare equal whatever the key order; one change does not", () => {
  const a = [item(), item({ id: "M002", open: "x" })]
  const shuffled = a.map((x) => Object.fromEntries(Object.entries(x).reverse()) as unknown as AskItem)
  assert.ok(sameItems(a, shuffled))
  assert.equal(sameItems(a, [item(), item({ id: "M002", open: "y" })]), false)
  assert.equal(sameItems(a, [a[1], a[0]]), false)
  assert.equal(sameItems(a, [a[0]]), false)
  assert.equal(sameItems([item({ by: "" })], [item()]), true)
})

test("the To check list keeps file order and one status at a time", () => {
  const items = [item({ id: "M001", st: "Verified" }), item({ id: "M002" }), item({ id: "M003", st: "Needs owner check" }), item({ id: "Q001" })]
  assert.deepEqual(toCheck(items, "Draft").map((x) => x.id), ["M002", "Q001"])
  assert.deepEqual(toCheck(items, "Needs owner check").map((x) => x.id), ["M003"])
  assert.deepEqual(toCheck(items, "Verified").map((x) => x.id), ["M001"])
  assert.deepEqual(toCheck(items, "Not confirmed").map((x) => x.id), ["M002", "M003", "Q001"])
  assert.deepEqual(toCheck([], "Draft"), [])
})

test("the Excel backup has a column for every field, and formulas stay text", () => {
  const s = answerSheet([{ ...item({ open: "Open", by: "Pat Example", st: "Verified", rev: "04/12/2026" }), updatedBy: "Pat Example", updatedAt: "2026-12-04" }])
  assert.equal(s.rows[0].length, s.columns.length)
  assert.deepEqual(s.rows[0].slice(0, 3), ["M001", "General", "Both"])
  assert.ok(s.rows[0].includes("Confirmed"))
  const [who, people] = contactSheet([{ role: "Owner", name: "Pat Example", reach: "hello@example.com", when: "Final say" }], { Owner: "Pat" })
  assert.equal(who.rows[0].length, who.columns.length)
  assert.deepEqual(people.rows, [["Owner", "Pat"]])
  assert.equal(safeCell("=HYPERLINK(\"x\")"), "'=HYPERLINK(\"x\")")
  assert.equal(safeCell("-5 degrees"), "'-5 degrees")
  assert.equal(safeCell("$69 a head"), "$69 a head")
  assert.equal(exportFileName(new Date("2026-12-04T14:30:00Z")), "Ask me anything 2026-12-05.xlsx")
})
