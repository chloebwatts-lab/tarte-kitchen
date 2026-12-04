import { test } from "node:test"
import assert from "node:assert/strict"
import { GEORGIA_MANUAL, planImport } from "./georgia"

// A tiny made-up export in Georgia's shape (her Supabase column names).
const file = {
  source: "test",
  exported_at: "2026-12-04T00:00:00Z",
  tables: {
    functions: [
      { id: "f-1", client_name: "Avery Test Baby Shower", customer_name: "Avery Test", customer_email: "Avery@Example.com", event_type: "High Tea", style_label: "Hideout High Tea", event_date: "2026-12-12", arrive_time: "10:00:00", start_time: "10:30:00", finish_time: "01:30:00", pax: 20, kids_pax: 0, status: "upcoming", setup_notes: null, setup_image_url: null, numbers_generated_at: null },
      { id: "f-2", client_name: "Blake TG Private Section", style_label: "Hideout High Tea", event_date: "2028-08-28", start_time: "12:00:00", finish_time: "15:00:00", pax: 1, status: "upcoming" },
    ],
    invoices: [
      { id: "i-1", function_id: "f-1", label: "Deposit", amount: 890, due_date: "2026-10-21", status: "paid", file_url: "f-1/1-TARTE-2026-00068 - Avery Test.pdf", kind: "deposit" },
      { id: "i-2", function_id: "missing", label: "Orphan", amount: 1, status: "paid", kind: "other" },
    ],
    function_order_items: [{ id: "o-1", function_id: "f-1", category: "Sweet", item_name: "Financier", ratio_per_guest: 0.59, computed_qty: 12, prep_role: "pastry", included: true, allergens: ["nuts"], allergens_confirmed: true, is_allergy_plate: false, sort_order: 1 }],
    order_item_ratios: [{ id: "r-1", style_label: "Hideout High Tea", category: "Sweet", item_name: "Financier", ratio_per_guest: 0.59, prep_role: "pastry", allergens: ["nuts"], allergens_confirmed: true, optional: false, sort_order: 1 }],
    menu_packages: [{ id: "p-1", name: "Celebration Cake", price: 155, category: "Pastry & Cakes", sort_order: 1 }],
    profiles: [{ id: "u", full_name: "someone@example.com", role: "foh" }],
    auth_users: [{ id: "u", email: "someone@example.com" }],
  },
}

test("planImport keeps ids, cleans times and marks Georgia's fields as a person's", () => {
  const p = planImport(file, "2026-12-04")
  assert.equal(p.functions.length, 2)
  const f = p.functions[0]
  assert.equal(f.id, "f-1")
  assert.equal(f.start, "10:30")
  assert.equal(f.finish, "01:30")
  assert.equal(f.customerEmail, "avery@example.com")
  assert.equal(f.venue, "Beach House")
  assert.deepEqual(f.manual, GEORGIA_MANUAL)
  assert.deepEqual(f.refs, ["TARTE-2026-00068"])
  // A TG name beats the Hideout style for the venue.
  assert.equal(p.functions[1].venue, "Tea Garden")
})

test("planImport drops rows whose function is not in the file, and leaves Georgia's logins behind", () => {
  const p = planImport(file, "2026-12-04")
  assert.deepEqual(p.invoices.map((i) => i.id), ["i-1"])
  assert.equal(p.invoices[0].number, "TARTE-2026-00068")
  assert.equal(p.invoices[0].paidHow, "Georgia's app")
  assert.ok(p.leftBehind.some((l) => l.startsWith("profiles (1)")))
  assert.ok(p.setups.length >= 4)
})

test("planImport flags Step 5 problems without changing them", () => {
  const p = planImport(file, "2026-12-04")
  const kinds = p.flags.map((f) => `${f.functionId}:${f.kind}`).sort()
  assert.ok(kinds.includes("f-1:time"))
  assert.ok(kinds.includes("f-2:date"))
  assert.ok(kinds.includes("f-2:pax"))
  assert.ok(p.flags.some((f) => f.kind === "package"))
  assert.equal(p.packages[0].unit, "pp")
  assert.equal(p.functions[0].finish, "01:30")
})
