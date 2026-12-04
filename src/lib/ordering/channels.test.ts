import { test } from "node:test"
import assert from "node:assert/strict"
import { emailOrderTarget, isEmailAddress, orderText, placeInstruction, placedViaFor, supplierOrderDryRunForced } from "./channels"

test("the app emails only an EMAIL supplier with a real order address", () => {
  assert.equal(emailOrderTarget({ orderChannel: "EMAIL", orderEmail: " orders@example.com " }), "orders@example.com")
  assert.equal(emailOrderTarget({ orderChannel: "EMAIL", orderEmail: null }), null)
  assert.equal(emailOrderTarget({ orderChannel: "EMAIL", orderEmail: "not an email" }), null)
  assert.equal(emailOrderTarget({ orderChannel: "FRESHO", orderEmail: "orders@example.com" }), null)
  assert.equal(emailOrderTarget({ orderChannel: null, orderEmail: "orders@example.com" }), null)
})

test("everyone else is placed by hand, with where to place it", () => {
  assert.equal(placeInstruction({ orderChannel: "FRESHO", orderNote: null }), "Order in the Fresho app")
  assert.equal(placeInstruction({ orderChannel: "FRESHO", orderNote: "Order in Fresho by 2pm" }), "Order in Fresho by 2pm")
  assert.match(placeInstruction({ orderChannel: null, orderNote: null }), /usual way/)
  assert.equal(placedViaFor("FRESHO"), "FRESHO")
  assert.equal(placedViaFor(null), "BY_HAND")
  assert.equal(placedViaFor("EMAIL"), "BY_HAND")
})

test("the dry-run switch is opt in", () => {
  assert.equal(supplierOrderDryRunForced({}), false)
  assert.equal(supplierOrderDryRunForced({ SUPPLIER_ORDER_DRY_RUN: "1" }), true)
  assert.equal(supplierOrderDryRunForced({ SUPPLIER_ORDER_DRY_RUN: "true" }), true)
  assert.equal(supplierOrderDryRunForced({ SUPPLIER_ORDER_DRY_RUN: "0" }), false)
})

test("order text for pasting into an app or a text", () => {
  assert.equal(
    orderText({ supplierName: "Pacific Wholesale", venueLabel: "Beach House", lines: [{ name: "Leek bunch", packSize: "bunch", quantity: 6 }, { name: "Onions brown", packSize: "kg", quantity: 2.5 }] }),
    "Pacific Wholesale order for Tarte Beach House\n\n6 x Leek bunch (bunch)\n2.5 x Onions brown (kg)"
  )
  // VENUE_LABEL already says Tarte: never "Tarte Tarte Tea Garden" (prod, 4 Dec 2026)
  assert.match(orderText({ supplierName: "Bidfood", venueLabel: "Tarte Tea Garden", lines: [] }), /^Bidfood order for Tarte Tea Garden$/m)
  assert.ok(isEmailAddress("a@b.co"))
  assert.equal(isEmailAddress("a@b"), false)
})

test("an order address must be one plain address: lists and display names never go", () => {
  assert.equal(emailOrderTarget({ orderChannel: "EMAIL", orderEmail: "orders@example.com, accounts@example.com" }), null)
  assert.equal(emailOrderTarget({ orderChannel: "EMAIL", orderEmail: "Orders <orders@example.com>" }), null)
  assert.equal(emailOrderTarget({ orderChannel: "EMAIL", orderEmail: "" }), null)
  // a supplier with no confirmed channel is never emailed, even with an address on file
  assert.equal(emailOrderTarget({ orderChannel: "PHONE", orderEmail: "orders@example.com" }), null)
  assert.equal(emailOrderTarget({ orderChannel: "email", orderEmail: "orders@example.com" }), null)
})
