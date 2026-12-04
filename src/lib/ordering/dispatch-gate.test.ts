/**
 * test-guard, 4 Dec 2026: the sending gate in raiseAndSend. With live off
 * (the switch off, ?dry=1, SUPPLIER_ORDER_DRY_RUN or a preview) or a sample,
 * it must return the email it would send before any database write or
 * Gmail call. Prisma is pointed at a closed port first, so if either ever
 * happened this test would reject instead of touching a real database.
 */
import { test } from "node:test"
import assert from "node:assert/strict"

process.env.DATABASE_URL = "postgresql://nobody:nobody@127.0.0.1:1/none"

const supplier = {
  id: "s-test",
  name: "Test Supplier",
  to: "orders@example.com",
  cc: "cc@example.com",
  orderNote: null,
  sendMode: "ON_APPROVE" as const,
  venues: { BURLEIGH: { account: "T-1", schedule: { cutoff: null, cutoffSameDay: false, sendMode: "ON_APPROVE" as const, batchAt: null, deliveryDays: [] } } },
}
const lines = [
  { id: "l1", dept: "KITCHEN" as const, quantity: 2, note: null, approvedItemId: "i1", item: { name: "Test Butter", packSize: "5 kg", packPrice: 50, supplierCode: "C1", ingredientId: null } },
]
const delivery = { date: "2026-12-07", cutoffAt: null, sendAt: null }
const now = new Date("2026-12-04T05:00:00Z")

test("live off: a dry run with the order address, no write and no send", async () => {
  const { raiseAndSend } = await import("./dispatch")
  const r = await raiseAndSend({ supplier, venue: "BURLEIGH", lines, delivery, by: "test", live: false, now })
  assert.equal(r.outcome, "dry")
  assert.equal(r.orderId, undefined)
  assert.equal(r.to, "orders@example.com")
  assert.equal(r.cc, "cc@example.com")
  assert.equal(r.lines, 1)
  assert.match(r.subject, /account T-1, delivery Mon 7 Dec/)
  assert.match(r.body, /2 x 5 kg {2}\[C1\] Test Butter/)
})

test("a sample (preview with nothing approved) never sends even when live", async () => {
  const { raiseAndSend } = await import("./dispatch")
  const r = await raiseAndSend({ supplier, venue: "BURLEIGH", lines, delivery, by: "preview", live: true, now, sample: true })
  assert.equal(r.outcome, "dry")
  assert.equal(r.orderId, undefined)
})
