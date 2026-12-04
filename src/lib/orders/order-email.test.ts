import { test } from "node:test"
import assert from "node:assert/strict"
import { orderEmailSnapshot } from "./order-email"

test("the order email lists each line, the total and the venue", () => {
  const { subject, body } = orderEmailSnapshot({
    venue: "BEACH_HOUSE",
    orderDate: new Date("2026-12-04T00:00:00Z"),
    expectedDate: null,
    subtotal: 64.65,
    supplier: { name: "Pacific Wholesale" },
    lines: [
      { quantity: 6, unit: "pack", description: "LEEK BUNCH (bunch)", ingredient: null },
      { quantity: 2.5, unit: "pack", description: "x", ingredient: { name: "Onion brown", supplierProductCode: "ONB" } },
    ],
  })
  assert.equal(subject, "Order: Pacific Wholesale: 2026-12-04")
  assert.match(body, /Please deliver the below to Tarte \(BEACH HOUSE\):/)
  assert.match(body, /  6 pack × LEEK BUNCH \(bunch\)/)
  assert.match(body, /  2\.5 pack × Onion brown \[ONB\]/)
  assert.match(body, /Total \(ex GST\): \$64\.65/)
  assert.doesNotMatch(body, /Required by/)
})
