import { test } from "node:test"
import assert from "node:assert/strict"
import { linesByItem, type ItemForLines } from "./item-lines"
import type { InvoiceItemLine } from "./invoice-items"

const d = (iso: string) => new Date(`${iso}T00:00:00Z`)
function line(p: Partial<InvoiceItemLine> & { supplierId: string; supplierName: string; description: string }): InvoiceItemLine {
  const invoiceDate = p.invoiceDate ?? d("2026-11-20")
  return { createdAt: invoiceDate, invoiceDate, productCode: null, unit: "ea", quantity: 2, unitPrice: 10, lineTotal: 20, ...p }
}
function item(p: Partial<ItemForLines> & { id: string; supplierId: string; supplierName: string; name: string }): ItemForLines {
  return { packPrice: 10, unit: null, unitPrice: null, priceSource: "FORM", invoiceKey: null, ...p }
}

test("an invoice-priced item takes its own product's lines by key", () => {
  const items = [item({ id: "coffee", supplierId: "pr", supplierName: "Parallel Roasters", name: "TARTE BLEND BULK 1KG", priceSource: "INVOICE", invoiceKey: "code:BL-TARTE-BULK1KG" })]
  const lines = [
    line({ supplierId: "pr", supplierName: "Parallel Roasters", description: "TARTE BLEND BULK 1KG", productCode: "BL-TARTE-BULK1KG", unit: "kg", quantity: 48, unitPrice: 26, lineTotal: 1248 }),
    line({ supplierId: "pr", supplierName: "Parallel Roasters", description: "DECAF | ESPRESSO 1kg", productCode: "SO-DECA001-1KG", unit: "kg", quantity: 3, unitPrice: 36, lineTotal: 108 }),
  ]
  const m = linesByItem(items, lines)
  assert.deepEqual(m.get("coffee")?.map((l) => l.qty), [48])
})

test("an order-form item matches its supplier's invoice lines by name, brand and price", () => {
  const items = [
    item({ id: "pb", supplierId: "bid", supplierName: "Bidfood", name: "Peanut Butter Smooth (Bega)", packPrice: 21.5 }),
    item({ id: "bu", supplierId: "bid", supplierName: "Bidfood", name: "Butter Salted (Anchor)", packPrice: 88.84 }),
  ]
  const lines = [
    line({ supplierId: "bid", supplierName: "Bidfood", description: "PEANUT BUTTER SMOOTH BEGA 2kg", productCode: "123", unit: "TUB", quantity: 3, unitPrice: 21.9, lineTotal: 65.7 }),
    line({ supplierId: "bid", supplierName: "Bidfood", description: "BUTTER SALTED ANCHOR 5kg", productCode: "456", unit: "CTN", quantity: 1, unitPrice: 88.84, lineTotal: 88.84 }),
    // another supplier's peanut butter never counts for Bidfood's row
    line({ supplierId: "prov", supplierName: "The Provedores", description: "PEANUT BUTTER SMOOTH BEGA 2kg", unit: "ea", quantity: 9, unitPrice: 21, lineTotal: 189 }),
  ]
  const m = linesByItem(items, lines)
  assert.deepEqual(m.get("pb")?.map((l) => l.qty), [3])
  assert.deepEqual(m.get("bu")?.map((l) => l.qty), [1])
})

test("a different pack (price well outside 1.5x) is not the form item", () => {
  const items = [item({ id: "pk", supplierId: "fx", supplierName: "Fermex", name: "Pistachio Kernels Raw 13.61kg", packPrice: 520 })]
  const lines = [line({ supplierId: "fx", supplierName: "Fermex", description: "PISTACHIO KERNELS 3KG", unit: "BAG", quantity: 1, unitPrice: 115, lineTotal: 115 })]
  assert.equal(linesByItem(items, lines).get("pk"), undefined)
})

test("order-form rows take the supplier's product code from its invoices, never another supplier's", async () => {
  const { formItemCodes } = await import("./item-lines")
  const items = [
    item({ id: "pb", supplierId: "bid", supplierName: "Bidfood", name: "Peanut Butter Smooth (Bega)", packPrice: 21.5 }),
    item({ id: "none", supplierId: "bid", supplierName: "Bidfood", name: "Saffron Threads (Rare)", packPrice: 99 }),
  ]
  const lines = [
    line({ supplierId: "bid", supplierName: "Bidfood", description: "PEANUT BUTTER SMOOTH BEGA 2kg", productCode: "123456", unit: "TUB", quantity: 3, unitPrice: 21.9, lineTotal: 65.7 }),
    line({ supplierId: "prov", supplierName: "The Provedores", description: "PEANUT BUTTER SMOOTH BEGA 2kg", productCode: "PB2", unit: "ea", quantity: 9, unitPrice: 21, lineTotal: 189 }),
  ]
  const codes = formItemCodes(items, lines)
  assert.equal(codes.get("pb"), "123456")
  assert.equal(codes.has("none"), false)
})

test("charged price: the latest invoice, on the basis the quote was matched on", async () => {
  const { chargedPriceByItem } = await import("./item-lines")
  const items = [
    item({ id: "bu", supplierId: "bid", supplierName: "Bidfood", name: "Butter Salted (Anchor)", packPrice: 88.84, unit: "kg", unitPrice: 17.768 }),
    // billed per kg, quoted per 4.5 kg piece
    item({ id: "gp", supplierId: "bid", supplierName: "Bidfood", name: "Cheese Grana Padano (Alfinasovr)", packPrice: 151.88, unit: "kg", unitPrice: 33.75 }),
    item({ id: "eg", supplierId: "kf", supplierName: "Knotsbury Farm", name: "XL CATERING", priceSource: "INVOICE", invoiceKey: "desc:xl catering", packPrice: 68 }),
  ]
  const lines = [
    line({ supplierId: "bid", supplierName: "Bidfood", description: "BUTTER SALTED ANCHOR 5kg", unit: "CTN", quantity: 1, unitPrice: 88.84, lineTotal: 88.84, invoiceDate: d("2026-11-20") }),
    line({ supplierId: "bid", supplierName: "Bidfood", description: "BUTTER SALTED ANCHOR 5kg", unit: "CTN", quantity: 2, unitPrice: 93.5, lineTotal: 187, invoiceDate: d("2026-12-09") }),
    line({ supplierId: "bid", supplierName: "Bidfood", description: "CHEESE GRANA PADANO ALFINASOVR", unit: "KG", quantity: 4.6, unitPrice: 35, lineTotal: 161, invoiceDate: d("2026-12-02") }),
    line({ supplierId: "kf", supplierName: "Knotsbury Farm", description: "XL CATERING", unit: "ea", quantity: 10, unitPrice: 68, lineTotal: 680, invoiceDate: d("2026-12-12") }),
  ]
  const m = chargedPriceByItem(items, lines)
  const bu = m.get("bu")!
  assert.equal(bu.pack, 93.5)
  assert.equal(bu.unit, 18.7)
  assert.equal(bu.date.toISOString().slice(0, 10), "2026-12-09")
  const gp = m.get("gp")!
  assert.equal(gp.unit, 35)
  assert.equal(gp.pack, 157.51) // 151.88 x 35 / 33.75
  assert.equal(m.get("eg")!.pack, 68)
  assert.equal(m.get("eg")!.unit, null)
})
