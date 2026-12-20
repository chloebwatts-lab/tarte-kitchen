import { test } from "node:test"
import assert from "node:assert/strict"
import { capRows, capSectionsFor, dollars, parseSpendCaps, sectionOfSupplier, todayAest, weekSpan } from "./spend-caps"

const raw = JSON.stringify({
  weeks: [
    { weekStartWed: "2026-12-30", label: "New Year week", caps: { KITCHEN: 3000, PASTRY: 300 } },
    { weekStartWed: "2026-12-23", label: "Christmas week", caps: { KITCHEN: 2000, PASTRY: 200 } },
    { weekStartWed: "2026-12-24", label: "Not a Wednesday", caps: { KITCHEN: 1 } },
    { weekStartWed: "2027-01-06", label: "Week after", caps: { KITCHEN: 2000, PASTRY: -5 } },
  ],
  pastrySuppliers: ["Fermex", "eustralis"],
  leftOut: ["Parallel", "paramount"],
  rules: { KITCHEN: ["Check the cool room first.", 7], PASTRY: ["Use the nuts already here."] },
})

test("parseSpendCaps sorts weeks, drops a week that is not a Wednesday and a cap that is not a positive number", () => {
  const c = parseSpendCaps(raw)
  assert.ok(c)
  assert.deepEqual(c.weeks.map((w) => w.weekStartWed), ["2026-12-23", "2026-12-30", "2027-01-06"])
  assert.equal(c.weeks[2].caps.PASTRY, undefined)
  assert.deepEqual(c.pastrySuppliers, ["fermex", "eustralis"])
  assert.deepEqual(c.rules.KITCHEN, ["Check the cool room first."])
})

test("parseSpendCaps fails closed", () => {
  assert.equal(parseSpendCaps(null), null)
  assert.equal(parseSpendCaps("{"), null)
  assert.equal(parseSpendCaps("{}"), null)
  assert.equal(parseSpendCaps(JSON.stringify({ weeks: [] })), null)
})

test("sectionOfSupplier: pastry by name, left out is nobody's, the rest is kitchen", () => {
  const c = parseSpendCaps(raw)!
  assert.equal(sectionOfSupplier(c, "Fermex Distributors"), "PASTRY")
  assert.equal(sectionOfSupplier(c, "Bidfood"), "KITCHEN")
  assert.equal(sectionOfSupplier(c, "Parallel Roasters"), null)
  assert.equal(sectionOfSupplier(c, "Paramount Liquor QLD"), null)
  assert.equal(sectionOfSupplier(c, ""), null)
  assert.equal(sectionOfSupplier(c, null), null)
})

test("capRows counts Wed to Tue for the section, credits come off, and says when a week is over", () => {
  const c = parseSpendCaps(raw)!
  const inv = [
    { supplierName: "Bidfood", invoiceDate: "2026-12-22", exGst: 900 }, // Tuesday before: not counted
    { supplierName: "Bidfood", invoiceDate: "2026-12-23", exGst: 1200.4 },
    { supplierName: "Jensens", invoiceDate: "2026-12-29", exGst: 1000 },
    { supplierName: "Jensens", invoiceDate: "2026-12-28", exGst: -100 },
    { supplierName: "Fermex", invoiceDate: "2026-12-24", exGst: 150 },
    { supplierName: "Parallel Roasters", invoiceDate: "2026-12-24", exGst: 5000 },
    { supplierName: "Bidfood", invoiceDate: "2026-12-30", exGst: 500 },
  ]
  const k = capRows(c, "KITCHEN", inv, "2026-12-31")
  assert.equal(k.length, 3)
  assert.deepEqual([k[0].spent, k[0].left, k[0].over, k[0].state], [2100, -100, true, "done"])
  assert.equal(k[0].fill, 1)
  assert.deepEqual([k[1].spent, k[1].left, k[1].over, k[1].state], [500, 2500, false, "now"])
  assert.deepEqual([k[2].spent, k[2].state], [0, "coming"])
  const p = capRows(c, "PASTRY", inv, "2026-12-23")
  assert.equal(p.length, 2) // the week with no pastry cap has no row
  assert.deepEqual([p[0].spent, p[0].left, p[0].state], [150, 50, "now"])
})

test("todayAest rolls over at 2pm UTC", () => {
  assert.equal(todayAest(new Date("2026-12-22T13:59:00Z")), "2026-12-22")
  assert.equal(todayAest(new Date("2026-12-22T14:00:00Z")), "2026-12-23")
})

test("weekSpan and dollars read plainly", () => {
  assert.equal(weekSpan("2026-12-23"), "Wed 23 to Tue 29 Dec")
  assert.equal(weekSpan("2026-12-30"), "Wed 30 Dec to Tue 5 Jan")
  assert.equal(dollars(24200), "$24,200")
  assert.equal(dollars(-149.6), "$150")
})

test("capSectionsFor: owners both, Jose kitchen, Jess pastry, anyone else nothing", () => {
  assert.deepEqual(capSectionsFor({ owner: true, currumbin: true, pastry: true }), ["KITCHEN", "PASTRY"])
  assert.deepEqual(capSectionsFor({ owner: false, currumbin: true, pastry: false }), ["KITCHEN"])
  assert.deepEqual(capSectionsFor({ owner: false, currumbin: false, pastry: true }), ["PASTRY"])
  assert.deepEqual(capSectionsFor({ owner: false, currumbin: false }), [])
})
