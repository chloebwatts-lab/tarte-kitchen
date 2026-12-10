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
  confirmed: true,
  confirmedAt: null,
  venues: { BURLEIGH: { account: "T-1", name: "Tarte Bakery", depts: {}, schedule: { cutoff: null, cutoffSameDay: false, sendMode: "ON_APPROVE" as const, batchAt: null, deliveryDays: [] } } },
}
const outlet = { account: "T-1", name: "Tarte Bakery" }
const lines = [
  { id: "l1", dept: "KITCHEN" as const, quantity: 2, note: null, approvedItemId: "i1", approvedAt: null, lateOkFor: null, item: { name: "Test Butter", packSize: "5 kg", packPrice: 50, supplierCode: "C1", ingredientId: null } },
]
const delivery = { date: "2026-12-07", cutoffDay: "2026-12-06", cutoffAt: null, sendAt: null }
const now = new Date("2026-12-04T05:00:00Z")

test("live off: a dry run with the order address, no write and no send", async () => {
  const { raiseAndSend } = await import("./dispatch")
  const r = await raiseAndSend({ supplier, venue: "BURLEIGH", outlet, lines, delivery, extra: false, by: "test", mode: "dry", now })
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
  const r = await raiseAndSend({ supplier, venue: "BURLEIGH", outlet, lines, delivery, extra: false, by: "preview", mode: "live", now, sample: true })
  assert.equal(r.outcome, "dry")
  assert.equal(r.orderId, undefined)
})


test("a trial's email is addressed to our own mailbox, never the supplier, and says so", async () => {
  const { raiseAndSend } = await import("./dispatch")
  // a sample stops before any write, so this only shows who a trial email would be addressed to
  const r = await raiseAndSend({ supplier, venue: "BURLEIGH", outlet, lines, delivery, extra: false, by: "preview", mode: "trial", now, sample: true })
  assert.equal(r.outcome, "dry")
  assert.equal(r.trial, true)
  assert.equal(r.to, "accounts@tarte.com.au")
  assert.equal(r.cc, null)
  assert.match(r.subject, /^TRIAL, not sent to Test Supplier: Order: Tarte Bakery/)
  assert.match(r.body, /^TRIAL RUN\. This email was NOT sent to the supplier\. It would have gone to orders@example\.com\./)
})

test("an extra order says so, so the supplier adds it rather than replaces", async () => {
  const { raiseAndSend } = await import("./dispatch")
  const r = await raiseAndSend({ supplier, venue: "BURLEIGH", outlet, lines, delivery, extra: true, by: "test", mode: "dry", now })
  assert.match(r.subject, /^Extra order: Tarte Bakery, account T-1/)
  assert.match(r.body, /add the order below to the one we sent earlier/)
})
