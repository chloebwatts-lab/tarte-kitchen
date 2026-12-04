import { test } from "node:test"
import assert from "node:assert/strict"
import { flagText, orderFlags, type FlagItem } from "./flags"

function item(p: Partial<FlagItem> & { id: string; supplier: string; name: string }): FlagItem {
  return { packSize: null, unit: "kg", unitPrice: null, notes: null, ...p }
}

test("a cheaper supplier for the same product, per kg, is flagged in percent", () => {
  const row = item({ id: "a", supplier: "Jensens", name: "Mushrooms - Swiss Button", unitPrice: 13 })
  const other = item({ id: "b", supplier: "Pacific Wholesale", name: "MUSHROOM SWISS BUTTON", unitPrice: 10 })
  const flags = orderFlags(row, [row, other])
  assert.equal(flags.length, 1)
  assert.equal(flagText(flags[0]), "Pacific Wholesale has it 23% cheaper a kg")
})

test("diced is not whole, and a different unit never compares", () => {
  const row = item({ id: "a", supplier: "Pacific Wholesale", name: "ONION BROWN", unitPrice: 3 })
  const diced = item({ id: "b", supplier: "Coastal Fresh", name: "Onions - Brown - Super Fine Diced - 3mm", unitPrice: 2 })
  const bunch = item({ id: "c", supplier: "Jensens", name: "Onion Brown", unit: "bunch", unitPrice: 1 })
  assert.deepEqual(orderFlags(row, [row, diced, bunch]), [])
})

test("variant words keep products apart (lactose free is not full cream)", () => {
  const row = item({ id: "a", supplier: "EasyVend", name: "2L FULL CREAM MILK", unit: "L", unitPrice: 2.4 })
  const lf = item({ id: "b", supplier: "Bidfood", name: "Milk Full Cream Lactose Free 2L", unit: "L", unitPrice: 1.5 })
  assert.deepEqual(orderFlags(row, [row, lf]), [])
})

test("a house call in the form note is never second-guessed", () => {
  const row = item({ id: "a", supplier: "The Provedores", name: "Creme Fraiche Tatua", unitPrice: 22.4, notes: "Chefs' call: Provedores" })
  const other = item({ id: "b", supplier: "Bidfood", name: "Creme Fraiche Tatua", unitPrice: 20 })
  assert.deepEqual(orderFlags(row, [row, other]).filter((f) => f.kind === "cheaper"), [])
})

test("a dearer pack from the same supplier is flagged (10 L when the 4 L tins are cheaper a litre)", () => {
  const big = item({ id: "a", supplier: "Bidfood", name: "Oil Olive Extra Virgin (Cobram) 10L", packSize: "10 L", unit: "L", unitPrice: 14 })
  const tin = item({ id: "b", supplier: "Bidfood", name: "Oil Olive Extra Virgin (Cobram) 4L", packSize: "4 L", unit: "L", unitPrice: 12 })
  const flags = orderFlags(big, [big, tin])
  assert.equal(flags.length, 1)
  assert.equal(flags[0].kind, "pack")
  assert.equal(flagText(flags[0]), "The 4 L pack is 14% cheaper a litre")
})

test("a few percent is not worth a flag", () => {
  const row = item({ id: "a", supplier: "Jensens", name: "Mushrooms - Swiss Button", unitPrice: 10.3 })
  const other = item({ id: "b", supplier: "Pacific Wholesale", name: "MUSHROOM SWISS BUTTON", unitPrice: 10 })
  assert.deepEqual(orderFlags(row, [row, other]), [])
})

test("the where-to-order sheet comes first when it names another supplier", () => {
  const row = item({ id: "a", supplier: "Bidfood", name: "GHEE NEW ZEALAND PURE 10lt", unit: "L", unitPrice: 16 })
  const flags = orderFlags(row, [row])
  assert.equal(flags[0].kind, "sheet")
  assert.equal(flagText(flags[0]), "Where to order it says The Provedores for this")
})

test("Bidfood is compared net of its 4% rebate", () => {
  const row = item({ id: "a", supplier: "Fermex", name: "Pistachio Kernels", unitPrice: 50 })
  const bid = item({ id: "b", supplier: "Bidfood", name: "Pistachio Kernels", unitPrice: 49 })
  // 49 x 0.96 = 47.04, 5.9% cheaper
  assert.equal(orderFlags(row, [row, bid])[0]?.kind, "cheaper")
})

test("count units never compare different sizes (120 L bags are not 73 L bags)", () => {
  const big = item({ id: "a", supplier: "The Provedores", name: "Bag Garbage Heavy Duty 120L x 25", unit: "unit", unitPrice: 1.29 })
  const small = item({ id: "b", supplier: "The Provedores", name: "Bag Garbage Heavy Duty 73L x 25", unit: "unit", unitPrice: 1.0 })
  assert.deepEqual(orderFlags(big, [big, small]), [])
  // the same tray in a bigger box is a dearer pack, per tray
  const t240 = item({ id: "c", supplier: "The Provedores", name: "TRAY #3 Betaboard Kraft x 240", packSize: "x 240", unit: "unit", unitPrice: 0.1125 })
  const t500 = item({ id: "d", supplier: "The Provedores", name: "TRAY #3 Betaboard Kraft x 500", packSize: "x 500", unit: "unit", unitPrice: 0.084 })
  assert.equal(orderFlags(t240, [t240, t500])[0]?.kind, "pack")
})
