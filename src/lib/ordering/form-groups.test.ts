import { test } from "node:test"
import assert from "node:assert/strict"
import { groupForForm, matchesSearch, NO_CATEGORY, OPEN_ALL_UP_TO, searchTokens, startOpen, type FormRowLike } from "./form-groups"

let n = 0
const row = (supplierName: string, name: string, category: string | null, quantity: number | null = null): FormRowLike => ({
  approvedItemId: `item-${++n}`,
  supplierId: `sup-${supplierName.toLowerCase().replace(/\s+/g, "-")}`,
  supplierName,
  name,
  category,
  quantity,
})

const ROWS: FormRowLike[] = [
  row("Wholesaler", "Sanitiser Food Grade 5 L", "Cleaning"),
  row("Wholesaler", "butter salted 5 kg", "Dairy", 2),
  row("Wholesaler", "Cheese Mascarpone 1 kg", "Dairy"),
  row("Wholesaler", "Butter Salted 500 g", "Dairy"),
  row("Wholesaler", "Mystery Item", null),
  row("Wholesaler", "Flour Bakers 12.5 kg", "Pantry", 1),
  row("Butcher", "Chicken Breast Butterflied", "Meat"),
  row("Butcher", "Chicken Breast", "Meat", 0),
  row("Dairy Farm", "Butter Cultured 250 g", "Dairy"),
]

test("suppliers come A to Z, with kinds A to Z and items A to Z inside", () => {
  const groups = groupForForm(ROWS, { query: "", onlyAdded: false })
  assert.deepEqual(groups.map((g) => g.supplierName), ["Butcher", "Dairy Farm", "Wholesaler"])
  const w = groups[2]
  assert.deepEqual(w.sections.map((s) => s.category), ["Cleaning", "Dairy", "Pantry", NO_CATEGORY])
  // capitals don't matter, and a 5 kg pack sorts before a 500 g one
  assert.deepEqual(w.sections[1].rows.map((r) => r.name), ["butter salted 5 kg", "Butter Salted 500 g", "Cheese Mascarpone 1 kg"])
  assert.equal(w.total, 6)
  assert.equal(w.shown, 6)
})

test("every item is listed exactly once", () => {
  const groups = groupForForm(ROWS, { query: "", onlyAdded: false })
  const listed = groups.flatMap((g) => g.sections.flatMap((s) => s.rows.map((r) => r.approvedItemId)))
  assert.deepEqual([...listed].sort(), ROWS.map((r) => r.approvedItemId).sort())
  assert.equal(groups.reduce((sum, g) => sum + g.shown, 0), ROWS.length)
})

test("items with no kind sit last, under Other", () => {
  const w = groupForForm(ROWS, { query: "", onlyAdded: false })[2]
  assert.equal(w.sections.at(-1)?.category, NO_CATEGORY)
  assert.deepEqual(w.sections.at(-1)?.rows.map((r) => r.name), ["Mystery Item"])
})

test("search cuts across suppliers and leaves out a supplier with no match", () => {
  const groups = groupForForm(ROWS, { query: "butter", onlyAdded: false })
  assert.deepEqual(groups.map((g) => [g.supplierName, g.shown, g.total]), [
    ["Butcher", 1, 2],
    ["Dairy Farm", 1, 1],
    ["Wholesaler", 2, 6],
  ])
})

test("search takes the supplier and the kind too, and every word has to match", () => {
  assert.deepEqual(searchTokens("  Wholesaler   BUTTER "), ["wholesaler", "butter"])
  const groups = groupForForm(ROWS, { query: "wholesaler butter", onlyAdded: false })
  assert.deepEqual(groups.map((g) => g.supplierName), ["Wholesaler"])
  assert.equal(groups[0].shown, 2)
  assert.equal(groupForForm(ROWS, { query: "cleaning", onlyAdded: false })[0].sections[0].rows[0].name, "Sanitiser Food Grade 5 L")
  assert.equal(groupForForm(ROWS, { query: "butter zzz", onlyAdded: false }).length, 0)
  assert.equal(matchesSearch({ name: "Milk", supplierName: "Dairy Farm", category: null }, []), true)
})

test("on my order shows only lines with a quantity, and a supplier with none drops out", () => {
  const groups = groupForForm(ROWS, { query: "", onlyAdded: true })
  assert.deepEqual(groups.map((g) => g.supplierName), ["Wholesaler"])
  assert.deepEqual(groups[0].sections.flatMap((s) => s.rows.map((r) => r.name)), ["butter salted 5 kg", "Flour Bakers 12.5 kg"])
  // a zero is not on the order
  assert.equal(groupForForm(ROWS, { query: "chicken", onlyAdded: true }).length, 0)
})

test("the on order count is the whole supplier's, whatever the search is showing", () => {
  const w = groupForForm(ROWS, { query: "sanitiser", onlyAdded: false })[0]
  assert.equal(w.shown, 1)
  assert.equal(w.onOrder.length, 2)
  assert.equal(w.total, 6)
})

test("with nothing typed, a supplier with no lines on order still shows", () => {
  const groups = groupForForm(ROWS, { query: "   ", onlyAdded: false })
  assert.equal(groups.length, 3)
})

test("a long form starts closed, a short one or a single supplier starts open", () => {
  assert.deepEqual(startOpen(ROWS).sort(), ["sup-butcher", "sup-dairy-farm", "sup-wholesaler"])
  const long: FormRowLike[] = []
  for (let i = 0; i <= OPEN_ALL_UP_TO; i++) long.push(row(i % 2 ? "Wholesaler" : "Butcher", `Item ${i}`, "Pantry"))
  assert.deepEqual(startOpen(long), [])
  const single = long.map((r) => ({ ...r, supplierId: "sup-one", supplierName: "One" }))
  assert.deepEqual(startOpen(single), ["sup-one"])
  assert.deepEqual(startOpen([]), [])
})

test("a blank or spaced kind counts as no kind, and padded kinds join their own", () => {
  const rows = [row("Wholesaler", "Blank Kind", "   "), row("Wholesaler", "Padded", " Dairy "), row("Wholesaler", "Plain", "Dairy"), row("Wholesaler", "Empty", "")]
  const w = groupForForm(rows, { query: "", onlyAdded: false })[0]
  assert.deepEqual(w.sections.map((s) => [s.category, s.rows.length]), [["Dairy", 2], [NO_CATEGORY, 2]])
  assert.equal(w.shown, 4)
})

test("two suppliers with the same name but different ids stay as two groups, nothing lost", () => {
  const a = { ...row("Wholesaler", "Item A", "Dairy", 1), supplierId: "sup-1" }
  const b = { ...row("Wholesaler", "Item B", "Dairy"), supplierId: "sup-2" }
  const groups = groupForForm([a, b], { query: "", onlyAdded: false })
  assert.equal(groups.length, 2)
  assert.equal(groups.reduce((s, g) => s + g.shown, 0), 2)
})

test("a section with no rows has no groups and opens nothing", () => {
  assert.deepEqual(groupForForm([], { query: "", onlyAdded: false }), [])
  assert.deepEqual(groupForForm([], { query: "milk", onlyAdded: true }), [])
})

test("a fractional or null quantity: 0.5 is on the order, null is not", () => {
  const rows = [row("Wholesaler", "Cream", "Dairy", 0.5), row("Wholesaler", "Milk", "Dairy", null)]
  const w = groupForForm(rows, { query: "", onlyAdded: true })[0]
  assert.deepEqual(w.sections[0].rows.map((r) => r.name), ["Cream"])
  assert.equal(w.onOrder.length, 1)
})
