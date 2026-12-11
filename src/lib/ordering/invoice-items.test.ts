import { test } from "node:test"
import assert from "node:assert/strict"
import { buildInvoiceItems, effectivePrice, invoiceKeyFor, isChargeLine, isNoteLine, packAndUnitPrice, type InvoiceItemLine } from "./invoice-items"

const NOW = new Date("2026-12-04T02:00:00Z")
const d = (iso: string) => new Date(`${iso}T00:00:00Z`)
function line(p: Partial<InvoiceItemLine> & { description: string; invoiceDate: Date }): InvoiceItemLine {
  return {
    supplierId: "sup-produce",
    supplierName: "Jensens",
    createdAt: p.invoiceDate,
    productCode: null,
    unit: "ea",
    quantity: 1,
    unitPrice: 1,
    lineTotal: 1,
    ...p,
  }
}

test("price is what we paid per unit, so a standing discount is in it", () => {
  // printed $1.85 a bunch, charged $16.60 for 10 (about 10% off)
  assert.ok(Math.abs((effectivePrice({ quantity: 10, unitPrice: 1.85, lineTotal: 16.6 }) ?? 0) - 1.66) < 1e-9)
  // no line total: the printed price
  assert.equal(effectivePrice({ quantity: 6, unitPrice: 16.6, lineTotal: 0 }), 16.6)
  assert.equal(effectivePrice({ quantity: 0, unitPrice: null, lineTotal: null }), null)
})

test("the latest price wins and carries its date (produce moves weekly)", () => {
  const items = buildInvoiceItems(
    [
      line({ description: "Herbs - Dill", productCode: "h-d-bn", unit: "bun", quantity: 10, unitPrice: 1.85, lineTotal: 16.6, invoiceDate: d("2026-11-10") }),
      line({ description: "Herbs - Dill", productCode: "h-d-bn", unit: "bun", quantity: 10, unitPrice: 5.85, lineTotal: 52.6, invoiceDate: d("2026-11-24") }),
    ],
    NOW
  )
  assert.equal(items.length, 1)
  assert.equal(items[0].packPrice, 5.26)
  assert.equal(items[0].packSize, "bunch")
  assert.equal(items[0].priceDate.toISOString().slice(0, 10), "2026-11-24")
  assert.equal(items[0].category, "Fruit & Veg")
  assert.equal(items[0].invoiceKey, "code:H-D-BN")
})

test("fees and levies are never order items", () => {
  assert.ok(isChargeLine({ description: "Delivery Fee", productCode: null }))
  assert.ok(isChargeLine({ description: "Fuel Levy", productCode: "Charges" }))
  assert.equal(isChargeLine({ description: "Salmon Fillet Skin On", productCode: "FFFSALONH" }), false)
  const items = buildInvoiceItems(
    [
      line({ supplierName: "EasyVend", description: "Delivery Fee", quantity: 1, unitPrice: 5, lineTotal: 5, invoiceDate: d("2026-11-29") }),
      line({ supplierName: "EasyVend", description: "Delivery Fee", quantity: 1, unitPrice: 5, lineTotal: 5, invoiceDate: d("2026-11-22") }),
    ],
    NOW
  )
  assert.equal(items.length, 0)
})

test("a note typed into the description is never an item", () => {
  const items = buildInvoiceItems(
    [
      line({ supplierName: "The Fish Factory", description: "3 kg Fresh Tigers u10- no code? $32 was the price", unit: "kg", invoiceDate: d("2026-11-25") }),
      line({ supplierName: "The Fish Factory", description: "Prawns cheaper to keep our margin", unit: "kg", invoiceDate: d("2026-11-25") }),
      line({ supplierName: "The Fish Factory", description: "Salmon Fillet Skin On Atlantic", productCode: "FFFSALONH", unit: "kg", invoiceDate: d("2026-12-02") }),
    ],
    NOW
  )
  assert.deepEqual(items.map((i) => i.name), ["Salmon Fillet Skin On Atlantic"])
})

test("barista milk goes to Coffee & bar's page", () => {
  const items = buildInvoiceItems([line({ supplierName: "EasyVend", description: "2L CAPO (BROWN)", productCode: "12", invoiceDate: d("2026-11-29") })], NOW)
  assert.equal(items[0].category, "Beverages")
})

test("kept when bought on 2+ days, or once in the last 4 weeks; old one-offs drop", () => {
  const items = buildInvoiceItems(
    [
      line({ description: "Once lately", invoiceDate: d("2026-11-20") }),
      line({ description: "Once long ago", invoiceDate: d("2026-10-15") }),
      line({ description: "Twice", invoiceDate: d("2026-10-15") }),
      line({ description: "Twice", invoiceDate: d("2026-10-22") }),
      line({ description: "Out of window", invoiceDate: d("2026-09-01") }),
      line({ description: "Zero qty", quantity: 0, invoiceDate: d("2026-11-30") }),
    ],
    NOW
  )
  assert.deepEqual(items.map((i) => i.name), ["Once lately", "Twice"])
})

test("only the listed suppliers, by invoice name", () => {
  const items = buildInvoiceItems([line({ supplierName: "Bidfood", description: "Butter", invoiceDate: d("2026-11-30") })], NOW)
  assert.equal(items.length, 0)
})

test("two codes with one description keep apart; no code keys on the description", () => {
  const items = buildInvoiceItems(
    [
      line({ supplierName: "Marrow Meats", description: "Burger Mince", productCode: "1294", unit: "kg", invoiceDate: d("2026-11-30") }),
      line({ supplierName: "Marrow Meats", description: "Burger Mince", productCode: "1300", unit: "kg", invoiceDate: d("2026-11-30") }),
    ],
    NOW
  )
  assert.deepEqual(items.map((i) => i.name).sort(), ["Burger Mince (1294)", "Burger Mince (1300)"])
  assert.equal(invoiceKeyFor({ description: "  Large   Bun ", productCode: null }), "desc:large bun")
})

test("per kg / per litre from the unit or the description, else the count unit", () => {
  assert.deepEqual(packAndUnitPrice("TARTE BLEND BULK 1KG", "kg", 26), { packSize: "kg", unit: "kg", unitPrice: 26 })
  assert.deepEqual(packAndUnitPrice("2L LACTOSE FREE FULL CREAM MILK", "ea", 5.02), { packSize: "each", unit: "L", unitPrice: 2.51 })
  assert.deepEqual(packAndUnitPrice("BROCCOLINI CARTON (3KG)", "carton", 32.35), { packSize: "carton", unit: "kg", unitPrice: 10.7833 })
  assert.deepEqual(packAndUnitPrice("Avocados", "tray", 51.2), { packSize: "tray", unit: "tray", unitPrice: null })
  // the egg grade is not the tray's weight: 15 dozen = 180 eggs
  assert.deepEqual(packAndUnitPrice("Sunny Queen Free Range trays Large 50g 15 dozen", "tray", 75), { packSize: "tray", unit: "each", unitPrice: 0.4167 })
  assert.deepEqual(packAndUnitPrice("Herbs - Dill", "bun", 5.26), { packSize: "bunch", unit: "bunch", unitPrice: null })
})

test("an invoice item keeps the supplier's product code; GCPF cheese lands on Kitchen as dairy", () => {
  const items = buildInvoiceItems(
    [
      line({ supplierName: "The Fish Factory", description: "Salmon Fillet Skin On Atlantic", productCode: " FFFSALONH ", unit: "kg", invoiceDate: d("2026-12-02") }),
      line({ supplierName: "Gold Coast Premium Foods", description: "Haloumi Cheese", unit: "kg", invoiceDate: d("2026-12-01") }),
      line({ supplierName: "Gold Coast Premium Foods", description: "Freight", unit: "ea", invoiceDate: d("2026-12-01") }),
    ],
    NOW
  )
  assert.equal(items.find((i) => i.supplierName === "The Fish Factory")?.supplierCode, "FFFSALONH")
  const gcpf = items.filter((i) => i.supplierName === "Gold Coast Premium Foods")
  assert.deepEqual(gcpf.map((i) => [i.name, i.category, i.supplierCode]), [["Haloumi Cheese", "Dairy", null]])
})

test("invoice notes never become items, a code printed with a space is one product, the usual name wins", () => {
  assert.ok(isNoteLine({ description: "Buffalo Mozzarella (MISSED OFF INV-250365)" }))
  assert.ok(isNoteLine({ description: "Flathead Fillet (A) GURNARD LIMITED FLTHEAD AS TOP UP" }))
  assert.equal(isNoteLine({ description: "Beef Short Rib" }), false)
  const items = buildInvoiceItems(
    [
      line({ supplierName: "The Fish Factory", description: "Gurnard Fillet S/Off NZ", productCode: "FFFGURNOFF NZ", unit: "kg", invoiceDate: d("2026-11-14") }),
      line({ supplierName: "The Fish Factory", description: "Gurnard Fillet S/Off NZ", productCode: "FFFGURNOFFNZ", unit: "kg", invoiceDate: d("2026-11-20") }),
      line({ supplierName: "The Fish Factory", description: "Gurnard Fillet S/Off NZ (extra this week)", productCode: "FFFGURNOFFNZ", unit: "kg", invoiceDate: d("2026-12-02") }),
    ],
    NOW
  )
  assert.equal(items.length, 1)
  assert.equal(items[0].supplierCode, "FFFGURNOFFNZ")
  assert.equal(items[0].name, "Gurnard Fillet S/Off NZ")
})
