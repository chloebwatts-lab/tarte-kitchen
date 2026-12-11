import { test } from "node:test"
import assert from "node:assert/strict"
import { MAX_OTHERS, otherSuppliers, tone, type Charged, type PriceItem } from "./other-suppliers"

const d = (iso: string) => new Date(`${iso}T00:00:00Z`)
function item(p: Partial<PriceItem> & { id: string; supplier: string; name: string }): PriceItem {
  return { supplierId: `sup-${p.supplier}`, packSize: null, packPrice: 10, unit: "kg", unitPrice: 10, priceSource: "FORM", active: true, ...p }
}

// Salted butter: the chosen 5 kg carton and the suppliers we chose not to use.
const ANCHOR = item({ id: "anchor", supplier: "Bidfood", name: "Butter Salted (Anchor)", packSize: "5 kg", packPrice: 88.84, unitPrice: 17.768 })
const FERMEX_25 = item({ id: "fx25", supplier: "Fermex", name: "Butter Salted 25kg (Fermex)", packSize: "25 kg", packPrice: 354, unitPrice: 14.16, active: false })
const FERMEX_WG = item({ id: "fxwg", supplier: "Fermex", name: "Butter Salted Westgold 10 x 1kg (Fermex)", packSize: "10 x 1 kg ctn", packPrice: 182.5, unitPrice: 18.25, active: false })
const PROV = item({ id: "prov", supplier: "The Provedores", name: "Butter Salted Block 5kg", packSize: "5 kg", packPrice: 95, unitPrice: 19, active: false })
const UNSALTED = item({ id: "uns", supplier: "Fermex", name: "Butter Unsalted NZ 25KG", packSize: "25 kg", packPrice: 295, unitPrice: 11.8 })
const PEANUT = item({ id: "pb", supplier: "The Provedores", name: "Peanut Butter Smooth 2kg", packPrice: 21, unitPrice: 10.5 })
const ALL = [ANCHOR, FERMEX_25, FERMEX_WG, PROV, UNSALTED, PEANUT]

test("other suppliers of the same product, cheaper first, never unsalted or peanut butter", () => {
  const others = otherSuppliers(ANCHOR, ALL, new Map())
  assert.deepEqual(others.map((o) => [o.supplier, o.price, o.per, o.invoiced]), [
    ["Fermex", 14.16, "a kg", false],
    ["The Provedores", 19, "a kg", false],
  ])
  assert.equal(tone(others[0]), "cheaper")
  assert.equal(tone(others[1]), "dearer")
})

test("one line per supplier: its cheapest pack", () => {
  const fermex = otherSuppliers(ANCHOR, ALL, new Map()).filter((o) => o.supplier === "Fermex")
  assert.equal(fermex.length, 1)
  assert.equal(fermex[0].name, "Butter Salted 25kg (Fermex)")
})

test("our side is what we were last charged, not the quote", () => {
  // Bidfood has gone up to $99.90 a carton (19.98 a kg): Provedores at 19 a kg is now cheaper.
  const charged = new Map<string, Charged>([["anchor", { pack: 99.9, unit: 19.98, date: d("2026-12-09") }]])
  const others = otherSuppliers(ANCHOR, ALL, charged)
  const prov = others.find((o) => o.supplier === "The Provedores")!
  assert.equal(tone(prov), "cheaper")
  assert.equal(prov.pct, -4.9)
})

test("their side is their invoice price when we have one, else their quote", () => {
  const charged = new Map<string, Charged>([["fx25", { pack: 375, unit: 15, date: d("2026-12-01") }]])
  const fx = otherSuppliers(ANCHOR, ALL, charged).find((o) => o.supplier === "Fermex")!
  assert.equal(fx.price, 15)
  assert.equal(fx.invoiced, true)
})

test("a price within half a percent is the same: no colour", () => {
  const twin = item({ id: "twin", supplier: "The Provedores", name: "Butter Salted Block 5kg", packPrice: 88.9, unitPrice: 17.78 })
  const [o] = otherSuppliers(ANCHOR, [ANCHOR, twin], new Map())
  assert.equal(tone(o), "same")
})

test("the same supplier's other pack is not another supplier", () => {
  const small = item({ id: "small", supplier: "Bidfood", name: "Butter Salted Yardefarm 500g", packSize: "500 g", packPrice: 7.69, unitPrice: 15.38 })
  assert.deepEqual(otherSuppliers(ANCHOR, [ANCHOR, small], new Map()), [])
})

test("count units compare only when the printed size is the same", () => {
  const cups8 = item({ id: "c8", supplier: "Bidfood", name: "Cups Paper 8oz Single Wall White", unit: "each", unitPrice: 0.09 })
  const cups12 = item({ id: "c12", supplier: "The Provedores", name: "Cups Paper 12oz Single Wall White", unit: "each", unitPrice: 0.11 })
  const cups8b = item({ id: "c8b", supplier: "The Provedores", name: "Cups Paper 8oz Single Wall White", unit: "each", unitPrice: 0.08 })
  const others = otherSuppliers(cups8, [cups8, cups12, cups8b], new Map())
  assert.deepEqual(others.map((o) => [o.supplier, o.price, o.per]), [["The Provedores", 0.08, "each"]])
})

test("no unit price on our line: nothing to compare", () => {
  const bare = item({ id: "bare", supplier: "Bidfood", name: "Butter Salted (Anchor)", unitPrice: null })
  assert.deepEqual(otherSuppliers(bare, ALL, new Map()), [])
})

test("eggs: both suppliers show, no colour until both box sizes are known", () => {
  const gce = item({ id: "gce", supplier: "Gold Coast Eggs", name: "Sunny Queen Free Range trays Large 50g 15 dozen", packSize: "tray", unit: "tray", packPrice: 75, unitPrice: null, priceSource: "INVOICE" })
  const kf = item({ id: "kf", supplier: "Knotsbury Farm", name: "XL CATERING", packSize: "each", unit: "each", packPrice: 68, unitPrice: null, priceSource: "INVOICE" })
  const yolk = item({ id: "yolk", supplier: "Bidfood", name: "Egg Yolk Reduced Solids Frozen (Sunnyqueen)", packPrice: 128.74, unitPrice: 12.87 })
  const fromGce = otherSuppliers(gce, [gce, kf, yolk], new Map())
  assert.deepEqual(fromGce.map((o) => [o.supplier, o.price, o.per, o.pct]), [["Knotsbury Farm", 68, "a box", null]])
  assert.equal(tone(fromGce[0]), "unknown")
  const fromKf = otherSuppliers(kf, [gce, kf, yolk], new Map([["gce", { pack: 68, unit: null, date: d("2026-12-11") }]]))
  assert.deepEqual(fromKf.map((o) => [o.supplier, o.price, o.invoiced]), [["Gold Coast Eggs", 68, true]])
})

test("never more than a few, and never ourselves", () => {
  const many = Array.from({ length: 6 }, (_, i) => item({ id: `m${i}`, supplier: `Supplier ${i}`, name: "Butter Salted Block 5kg", unitPrice: 15 + i }))
  const others = otherSuppliers(ANCHOR, [ANCHOR, ...many], new Map())
  assert.equal(others.length, MAX_OTHERS)
  assert.ok(others.every((o) => o.supplier !== "Bidfood"))
  assert.deepEqual(others.map((o) => o.price), [15, 16, 17])
})
