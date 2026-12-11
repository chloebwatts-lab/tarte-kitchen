import { test } from "node:test"
import assert from "node:assert/strict"
import { groupPrices, lineMatches, searchWords, suppliersForKind, type PriceLine } from "./group"

const d = (iso: string) => new Date(`${iso}T00:00:00Z`)
function line(p: Partial<PriceLine> & { description: string; supplier: string }): PriceLine {
  return {
    ingredientId: null,
    ingredientName: null,
    venue: "BEACH_HOUSE",
    supplierId: `sup-${p.supplier}`,
    productCode: null,
    unit: "ea",
    unitPrice: 10,
    quantity: 1,
    lineTotal: 10,
    invoiceDate: d("2026-12-01"),
    ...p,
  }
}

test("plural or not, every word has to be there", () => {
  assert.deepEqual(searchWords("Paper  CUPS"), ["paper", "cup"])
  assert.deepEqual(searchWords("eggs"), ["egg"])
  // "glass" stays glass
  assert.deepEqual(searchWords("glass"), ["glass"])
  const cups = line({ supplier: "Bidfood", description: "CUPS PAPER 237ML 8OZ 90MM SINGLE WALL WHITE" })
  assert.equal(lineMatches(cups, searchWords("paper cups"), []), true)
  assert.equal(lineMatches(cups, searchWords("paper plates"), []), false)
})

test("eggs finds both egg farms, even the one whose invoice never says egg", () => {
  const kinds = suppliersForKind("eggs")
  assert.ok(kinds.includes("Knotsbury Farm"))
  assert.ok(kinds.includes("Gold Coast Eggs"))
  const kf = line({ supplier: "Knotsbury Farm", description: "XL CATERING", unitPrice: 68, lineTotal: 680, quantity: 10 })
  assert.equal(lineMatches(kf, searchWords("eggs"), kinds), true)
  // a kind of more than one word is never searched this way: "fruit" is not every line from the grocer
  assert.deepEqual(suppliersForKind("fruit"), [])
  assert.deepEqual(suppliersForKind("free range eggs"), [])
})

test("lines with no ingredient group by the supplier's product, latest price per venue and supplier", () => {
  const lines = [
    line({ supplier: "Gold Coast Eggs", description: "Sunny Queen Free Range trays Large 50g 15 dozen", unit: "tray", unitPrice: 82, lineTotal: 82, invoiceDate: d("2026-11-16") }),
    line({ supplier: "Gold Coast Eggs", description: "Sunny Queen Free Range trays Large 50g 15 dozen", unit: "tray", unitPrice: 75, lineTotal: 75, invoiceDate: d("2026-12-11") }),
    line({ supplier: "Gold Coast Eggs", description: "Sunny Queen Free Range trays Large 50g 15 dozen", unit: "tray", unitPrice: 68, lineTotal: 68, invoiceDate: d("2026-12-11"), venue: "BURLEIGH" }),
    line({ supplier: "Knotsbury Farm", description: "XL CATERING", unitPrice: 68, quantity: 10, lineTotal: 680, invoiceDate: d("2026-12-12") }),
  ]
  const items = groupPrices(lines, "eggs")
  assert.equal(items.length, 2)
  const gce = items.find((i) => i.name.startsWith("Sunny Queen"))!
  assert.deepEqual(gce.rows.map((r) => [r.venue, r.unitPrice]), [["BURLEIGH", 68], ["BEACH_HOUSE", 75]])
  assert.equal(gce.varies, true)
  const kf = items.find((i) => i.name === "XL CATERING")!
  assert.equal(kf.rows[0].supplier, "Knotsbury Farm")
  // most recently bought first when neither name says the words
  assert.equal(items[0].name, "XL CATERING")
})

test("a linked ingredient groups every supplier's line under it", () => {
  const lines = [
    line({ supplier: "Bidfood", ingredientId: "ing-butter", ingredientName: "Butter salted", description: "BUTTER SALTED ANCHOR 5KG", unitPrice: 88.84, lineTotal: 88.84 }),
    line({ supplier: "Fermex", ingredientId: "ing-butter", ingredientName: "Butter salted", description: "Butter Salted 25kg", unitPrice: 354, lineTotal: 354, unit: "ctn" }),
  ]
  const [item] = groupPrices(lines, "butter")
  assert.equal(item.name, "Butter salted")
  assert.deepEqual(item.rows.map((r) => r.supplier), ["Bidfood", "Fermex"])
  // a per carton line is never set against a per each one
  assert.equal(item.varies, false)
})

test("the price is what we paid: line total over quantity, so a discount is in it", () => {
  const [item] = groupPrices([line({ supplier: "Jensens", description: "Avocados", unitPrice: 56, quantity: 2, lineTotal: 100.8 })], "avocado")
  assert.equal(item.rows[0].unitPrice, 50.4)
})

test("delivery fees and zero lines never show", () => {
  const items = groupPrices(
    [
      line({ supplier: "Knotsbury Farm", description: "Delivery fee", unitPrice: 15, lineTotal: 15 }),
      line({ supplier: "Knotsbury Farm", description: "XL CATERING", unitPrice: 0, lineTotal: 0 }),
    ],
    "eggs",
  )
  assert.deepEqual(items, [])
})

test("eggs: the egg farms first, never eggplant or a biscuit with egg in it", () => {
  const items = groupPrices(
    [
      line({ supplier: "Pacific Wholesale", description: "EGGPLANT GLASSHOUSE KG", invoiceDate: d("2026-12-12") }),
      line({ supplier: "Bidfood", description: "BISCUITS ARROWROOT EGG DAIRY GLUTEN FREE", invoiceDate: d("2026-12-12") }),
      line({ supplier: "Bidfood", description: "EGG YOLK REDUCED SOLIDS FROZEN", invoiceDate: d("2026-12-03") }),
      line({ supplier: "Knotsbury Farm", description: "XL CATERING", invoiceDate: d("2026-12-01") }),
      line({ supplier: "Gold Coast Eggs", description: "Sunny Queen Free Range trays Large 50g 15 dozen", invoiceDate: d("2026-11-30") }),
    ],
    "eggs",
  )
  assert.deepEqual(items.slice(0, 3).map((i) => i.name), ["XL CATERING", "Sunny Queen Free Range trays Large 50g 15 dozen", "EGG YOLK REDUCED SOLIDS FROZEN"])
})

test("a name that says the words comes first", () => {
  const items = groupPrices(
    [
      line({ supplier: "Bidfood", description: "TRAY CARRY 2-4 CUP PAPER BIOCUP", invoiceDate: d("2026-12-11") }),
      line({ supplier: "Bidfood", description: "CUPS PAPER 237ML 8OZ", invoiceDate: d("2026-11-01") }),
    ],
    "paper cups",
  )
  assert.equal(items[0].name, "CUPS PAPER 237ML 8OZ")
})

test("search words never carry SQL wildcards or separators into the ILIKE patterns", () => {
  assert.deepEqual(searchWords("100%_ cups; DROP"), ["100", "cup", "drop"])
  assert.deepEqual(searchWords("%%  __"), [])
})
