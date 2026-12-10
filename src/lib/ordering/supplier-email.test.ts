import { test } from "node:test"
import assert from "node:assert/strict"
import { qtyText, supplierOrderEmail } from "./supplier-email"

test("Bidfood gets the account, codes, quantities with pack, date and address", () => {
  const { subject, body } = supplierOrderEmail({
    supplierName: "Bidfood",
    venueName: "Tarte Beach House",
    address: "2-4 Thrower Drive, Currumbin QLD 4223",
    account: "100001",
    deliveryDate: "2026-12-06",
    lines: [
      { code: "125104", name: "Butter Salted Yardefarm 500g", packSize: "500 g", quantity: 5 },
      { code: "228937", name: "Chips 6x6mm Stealth Skin On (Lamb Weston)", packSize: "4 x 2.5 kg ctn", quantity: 2 },
    ],
  })
  assert.equal(subject, "Order: Tarte Beach House, account 100001, delivery Sun 6 Dec")
  assert.match(body, /^Hi Bidfood,/)
  assert.match(body, /Account: 100001/)
  assert.match(body, /Delivery date: Sunday 6 December 2026/)
  assert.match(body, /Deliver to: 2-4 Thrower Drive, Currumbin QLD 4223/)
  assert.match(body, /5 x 500 g  \[125104\] Butter Salted Yardefarm 500g/)
  assert.match(body, /2 x 4 x 2\.5 kg ctn  \[228937\] Chips/)
  assert.doesNotMatch(body, /\$/)
  assert.doesNotMatch(body, /—/)
})

test("Fish Factory: account code TARTE and the delivery date are in the subject", () => {
  const { subject } = supplierOrderEmail({
    supplierName: "The Fish Factory",
    venueName: "Tarte Beach House",
    address: "x",
    account: "TARTE",
    deliveryDate: "2026-12-05",
    lines: [{ code: "FFFSALONH", name: "Salmon Fillet Skin On Atlantic", packSize: "kg", quantity: 2.5 }],
  })
  assert.match(subject, /account TARTE/)
  assert.match(subject, /delivery Sat 5 Dec/)
})

test("no account and no code: still a clean order", () => {
  const { subject, body } = supplierOrderEmail({
    supplierName: "Fermex",
    venueName: "Tarte Beach House",
    address: "2-4 Thrower Drive, Currumbin QLD 4223",
    account: null,
    deliveryDate: "2026-12-08",
    lines: [{ code: null, name: "Bakers Flour (Manildra)", packSize: "12.5 kg", quantity: 4, note: "  before  10am " }],
    notes: "Back door is open from 6am",
  })
  assert.equal(subject, "Order: Tarte Beach House, delivery Tue 8 Dec")
  assert.doesNotMatch(body, /Account:/)
  assert.match(body, /4 x 12\.5 kg  Bakers Flour \(Manildra\) \(before 10am\)/)
  assert.match(body, /Notes: Back door is open from 6am/)
})

test("quantities read the way a supplier keys them", () => {
  assert.equal(qtyText(2.5, "kg"), "2.5 kg")
  assert.equal(qtyText(6, "bunch"), "6 bunch")
  assert.equal(qtyText(24, "each"), "24")
  assert.equal(qtyText(3, null), "3")
  assert.equal(qtyText(2, "10 L"), "2 x 10 L")
})

test("house style and greetings: no long dashes, no 'Hi The', platform names replaced", () => {
  const { body } = supplierOrderEmail({
    supplierName: "The Fish Factory",
    venueName: "Tarte Beach House",
    address: "x",
    account: null,
    deliveryDate: "2026-12-05",
    lines: [{ code: null, name: "Vinegar White Imitation (Edlyn) — 4 L", packSize: "4 L", quantity: 1, note: "a – b" }],
  })
  assert.match(body, /^Hi Fish Factory,/)
  assert.match(body, /Vinegar White Imitation \(Edlyn\) - 4 L \(a - b\)/)
  assert.doesNotMatch(body, /[–—]/)
  const milk = supplierOrderEmail({ supplierName: "EasyVend", greeting: "Independent Dairy Co", venueName: "V", address: "x", account: null, deliveryDate: "2026-12-06", lines: [] })
  assert.match(milk.body, /^Hi Independent Dairy Co,/)
})


test("the order's reference is on the email, at the foot", () => {
  const { body } = supplierOrderEmail({
    supplierName: "Bidfood",
    venueName: "Tarte Bakery",
    address: "2 West Street, Burleigh Heads QLD 4220",
    account: "100002",
    deliveryDate: "2026-12-11",
    lines: [{ code: "125104", name: "Butter", packSize: "500 g", quantity: 5 }],
    orderRef: "TK-7F3K9Q",
  })
  assert.match(body, /Thanks,\nTarte Bakery\n\nOur ref: TK-7F3K9Q$/)
})

test("the supplier's own name for the outlet and its account head the order (a bakery account at a cafe venue)", () => {
  const { subject, body } = supplierOrderEmail({
    supplierName: "Produce Co",
    venueName: "Tarte Bakery - Currumbin",
    address: "2-4 Thrower Drive, Currumbin QLD 4223",
    account: "A2",
    deliveryDate: "2026-12-11",
    lines: [{ code: null, name: "Lemons", packSize: "kg", quantity: 3 }],
  })
  assert.equal(subject, "Order: Tarte Bakery - Currumbin, account A2, delivery Fri 11 Dec")
  assert.match(body, /Venue: Tarte Bakery - Currumbin\nAccount: A2/)
})
