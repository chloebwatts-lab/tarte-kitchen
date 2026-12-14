import { test } from "node:test"
import assert from "node:assert/strict"
import { groupPrices, hasEveryWord, lineMatches, searchWords, suppliersForKind, wordForms, type PriceLine } from "./group"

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

test("frozen strawberries and blueberries find the IQF lines, berry or berries (Shawna, 13 Dec 2026)", () => {
  const fermex = line({ supplier: "Fermex", description: "Strawberry IQF 1kg" })
  const bidfood = line({ supplier: "Bidfood", description: "STRAWBERRIES IQF CATCHOICE 1KG" })
  const blue = line({ supplier: "Bidfood", description: "BLUEBERRIES IQF CATCHOICE 1KG" })
  for (const q of ["frozen strawberries", "strawberry frozen", "strawberries", "iqf strawberry"]) {
    assert.equal(lineMatches(fermex, searchWords(q), []), true, q)
    assert.equal(lineMatches(bidfood, searchWords(q), []), true, q)
  }
  assert.equal(lineMatches(blue, searchWords("frozen blueberries"), []), true)
  assert.equal(lineMatches(blue, searchWords("frozen strawberries"), []), false)
  assert.equal(lineMatches(line({ supplier: "Fermex", description: "Strawberry Puree 1kg" }), searchWords("frozen strawberries"), []), false)
  assert.ok(wordForms("frozen").includes("iqf"))
  assert.deepEqual(wordForms("glass"), ["glass"])
})

test("single wall white paper cups finds the 8oz cups, any word order", () => {
  const hay = "cups paper 237ml 8oz 90mm single wall white caterers c 50's"
  assert.equal(hasEveryWord(hay, searchWords("single wall white paper cups")), true)
  assert.equal(hasEveryWord(hay, searchWords("white paper cup")), true)
  assert.equal(hasEveryWord(hay, searchWords("double wall cups")), false)
  assert.equal(hasEveryWord(hay, []), false)
})

test("the best match leads: a name that starts with the word, plural or not", () => {
  const out = groupPrices(
    [
      line({ supplier: "Fermex", description: "Yoghurt Strawberry 2kg", invoiceDate: d("2026-12-10") }),
      line({ supplier: "Fermex", description: "Strawberry IQF 1kg", invoiceDate: d("2026-12-01") }),
    ],
    "strawberries"
  )
  assert.equal(out[0].name.toLowerCase().startsWith("strawberry"), true)
})

test("word forms: short words and vowel-y words stay as typed, groups work from any member", () => {
  // Too short to flip: "pie", "fries" (searched as "frie") never grow a "fry"/"py" form.
  assert.deepEqual(wordForms("pie"), ["pie"])
  assert.deepEqual(wordForms(searchWords("fries")[0]), ["frie"])
  // Vowel before y: "tray" must not become "traie".
  assert.deepEqual(wordForms("tray"), ["tray"])
  assert.deepEqual(wordForms("berry").sort(), ["berrie", "berry"])
  // IQF or FRZ typed finds a line that says frozen, and the other way round.
  assert.deepEqual(wordForms("iqf").sort(), ["frozen", "frz", "iqf"])
  assert.deepEqual(wordForms("frz").sort(), ["frozen", "frz", "iqf"])
  // Every form is plain letters, so nothing can widen the ILIKE pattern.
  for (const w of searchWords("frozen strawberries blueberries 100%_ cups")) {
    for (const f of wordForms(w)) assert.match(f, /^[a-z0-9&'.-]+$/)
  }
})

test("Where to order it sheet text: frozen finds FRZ, upper case invoice text, empty query finds nothing", () => {
  const hay = "Blueberries FRZ 2kg Bidfood".toLowerCase()
  assert.equal(hasEveryWord(hay, searchWords("Frozen Blueberry")), true)
  assert.equal(hasEveryWord(hay, searchWords("frozen strawberry")), false)
  assert.equal(hasEveryWord(hay, searchWords("   ")), false)
  assert.equal(hasEveryWord(hay, searchWords("%_")), false)
})
