import { test } from "node:test"
import assert from "node:assert/strict"
import { emailSupplierFrom, mergeLines, parseSending, type PendingLine } from "./dispatch-rules"

const row = {
  id: "s1",
  name: "Bidfood",
  orderChannel: "EMAIL",
  orderEmail: "Sales.goldcoast@bidfood.com.au",
  orderCc: null,
  orderNote: null,
  orderCutoff: "16:00",
  cutoffSameDay: false,
  orderSendMode: "BATCH",
  orderBatchAt: "15:30",
  orderVenues: {
    BEACH_HOUSE: { account: "100001", deliveryDays: [1, 2, 3, 4, 5, 7] },
    BURLEIGH: { account: "100002", deliveryDays: [1, 2, 3, 4, 5] },
    TEA_GARDEN: { account: "x", deliveryDays: [1] },
  },
}

test("the switch is off unless it says live with a time", () => {
  assert.deepEqual(parseSending(null), { live: false, since: null })
  assert.deepEqual(parseSending("test"), { live: false, since: null })
  assert.deepEqual(parseSending("live:nonsense"), { live: false, since: null })
  const on = parseSending("live:2026-12-05T00:00:00.000Z")
  assert.equal(on.live, true)
  assert.equal(on.since?.toISOString(), "2026-12-05T00:00:00.000Z")
})

test("an email supplier carries its schedule per venue; venues with no delivery site are left out", () => {
  const s = emailSupplierFrom(row)!
  assert.equal(s.to, "Sales.goldcoast@bidfood.com.au")
  assert.equal(s.sendMode, "BATCH")
  assert.deepEqual(Object.keys(s.venues).sort(), ["BEACH_HOUSE", "BURLEIGH"])
  assert.equal(s.venues.BEACH_HOUSE?.account, "100001")
  assert.deepEqual(s.venues.BURLEIGH?.schedule.deliveryDays, [1, 2, 3, 4, 5])
  assert.equal(s.venues.BURLEIGH?.schedule.batchAt, "15:30")
})

test("not an email supplier, or no valid order address: never sent", () => {
  assert.equal(emailSupplierFrom({ ...row, orderChannel: "FRESHO" }), null)
  assert.equal(emailSupplierFrom({ ...row, orderEmail: null }), null)
  assert.equal(emailSupplierFrom({ ...row, orderEmail: "not an email" }), null)
})

test("no send mode means on approve; junk venue config is ignored", () => {
  const s = emailSupplierFrom({ ...row, orderSendMode: null, orderVenues: [1, 2] as unknown as null })!
  assert.equal(s.sendMode, "ON_APPROVE")
  assert.deepEqual(s.venues, {})
})

const item = (name: string, code: string | null) => ({ name, packSize: "1 kg", packPrice: 10, supplierCode: code, ingredientId: null })
const line = (id: string, itemId: string, qty: number, note: string | null = null, name = "Butter"): PendingLine => ({
  id,
  dept: "KITCHEN",
  quantity: qty,
  note,
  approvedItemId: itemId,
  item: item(name, "125104"),
})

test("two sections asking for the same item make one order line", () => {
  const merged = mergeLines([line("a", "i1", 2, "for brunch"), line("b", "i1", 1.5), line("c", "i2", 1, null, "Acai")])
  assert.equal(merged.length, 2)
  const butter = merged.find((m) => m.approvedItemId === "i1")!
  assert.equal(butter.quantity, 3.5)
  assert.equal(butter.note, "for brunch")
  assert.equal(butter.supplierCode, "125104")
  assert.deepEqual(merged.map((m) => m.name), ["Acai", "Butter"])
})

// ─── test-guard, 4 Dec 2026: who an order can ever go to ────────────────────

const synth = {
  id: "s9",
  name: "Test Supplier",
  orderChannel: "EMAIL",
  orderEmail: "orders@example.com",
  orderCc: null,
  orderNote: null,
  orderCutoff: null,
  cutoffSameDay: false,
  orderSendMode: null,
  orderBatchAt: null,
  orderVenues: { BURLEIGH: { account: "T-1", deliveryDays: [1] } },
}

test("the invoice sender (Supplier.email) is never an order address", () => {
  // a full Supplier row carries `email` too; only orderEmail may be used
  const withInvoice = { ...synth, email: "invoices@example.com" }
  assert.equal(emailSupplierFrom(withInvoice)?.to, "orders@example.com")
  assert.equal(emailSupplierFrom({ ...withInvoice, orderEmail: null }), null)
  assert.equal(emailSupplierFrom({ ...withInvoice, orderEmail: "   " }), null)
})

test("only the exact EMAIL channel sends", () => {
  assert.equal(emailSupplierFrom({ ...synth, orderChannel: "email" }), null)
  assert.equal(emailSupplierFrom({ ...synth, orderChannel: null }), null)
  assert.equal(emailSupplierFrom({ ...synth, orderChannel: "PHONE" }), null)
})

test("blank cc and account are dropped, days outside 1 to 7 are ignored, no venues = never auto-sent", () => {
  const s = emailSupplierFrom({
    ...synth,
    orderCc: "   ",
    orderVenues: { BURLEIGH: { account: "  ", deliveryDays: [0, 8, 2.5, "3", 1] as unknown as number[] } },
  })!
  assert.equal(s.cc, null)
  assert.equal(s.venues.BURLEIGH?.account, null)
  assert.deepEqual(s.venues.BURLEIGH?.schedule.deliveryDays, [1])
  assert.equal(emailSupplierFrom({ ...synth, orderCc: " cc@example.com " })?.cc, "cc@example.com")
  assert.deepEqual(emailSupplierFrom({ ...synth, orderVenues: null })?.venues, {})
})

test("the switch: anything but 'live:<valid time>' is off", () => {
  for (const v of ["", "live:", " live:2026-12-05T00:00:00.000Z", "LIVE:2026-12-05T00:00:00.000Z", "on", "true", "1"]) {
    assert.equal(parseSending(v).live, false, JSON.stringify(v))
  }
})

test("merging: no lines is no order; float quantities come out clean", () => {
  assert.deepEqual(mergeLines([]), [])
  const m = mergeLines([line("a", "i1", 0.1), line("b", "i1", 0.2)])
  assert.equal(m.length, 1)
  assert.equal(m[0].quantity, 0.3)
  assert.equal(m[0].note, null)
})
