import { test } from "node:test"
import assert from "node:assert/strict"
import { duplicateChecks, overdueCheck, rowChecks } from "./flags"
import { bookingsFromInbox, compareWithInvoice, linkBookings, parseXeroPayment, payerMatches, type InboxInvoiceRow } from "./match"
import { planScan, rowFromInbox, type PlanFn, type PlanInvoice } from "./scan-plan"
import { likelyPm, nameWords, parseTimeLabel, refsIn, statusTag, styleFromPackage, venueOf } from "./shared"

// Made-up people only: this repo is public.
const TODAY = "2026-12-04"

function inv(p: Partial<InboxInvoiceRow> & { number: string; threadId: string }): InboxInvoiceRow {
  return {
    id: Number(p.number.slice(-5)),
    kind: "standard",
    customerName: "Pat Example",
    customerEmail: "pat@example.com",
    amount: 1780,
    createdAt: "2026-11-01T00:00:00Z",
    editable: { customer_name: "Pat Example", customer_email: "pat@example.com", event_date: "2026-12-12", time_label: "11:00am - 2:00pm", guests: 20, per_person_price: 89, deposit_pct: 50, venue_space: "The Hideout", package_name: "Private High Tea in The Hideout", customer_confirmed: true },
    sentSeen: true,
    cancelled: false,
    bookingState: null,
    guardState: null,
    ...p,
  }
}

function fn(p: Partial<PlanFn> & { id: string }): PlanFn {
  return {
    name: "Pat Example Baby Shower",
    customerName: "",
    customerEmail: "",
    date: "2026-12-12",
    arrive: "10:30",
    start: "11:00",
    finish: "14:00",
    pax: 20,
    style: "Hideout High Tea",
    venue: "Beach House",
    space: "The Hideout",
    status: "confirmed",
    refs: [],
    threads: [],
    manual: ["date", "start", "finish", "pax", "venue", "name"],
    oldStatus: "upcoming",
    scanSeen: null,
    dietText: "",
    extras: "",
    eventType: "",
    source: "georgia",
    ...p,
  }
}

test("parseTimeLabel: a finish only from a plain range", () => {
  assert.deepEqual(parseTimeLabel("11:00am - 2:00pm"), { start: "11:00", finish: "14:00" })
  assert.deepEqual(parseTimeLabel("12:00pm (arrival from 11:30am)"), { start: "12:00", finish: "" })
  assert.deepEqual(parseTimeLabel("11:30am or 12:00pm (TBC)"), { start: "", finish: "" })
  assert.deepEqual(parseTimeLabel("10am to 1pm"), { start: "10:00", finish: "13:00" })
  assert.deepEqual(parseTimeLabel(null), { start: "", finish: "" })
})

test("likelyPm: Georgia's 12 hour finish times", () => {
  assert.equal(likelyPm("10:30", "01:30"), "13:30")
  assert.equal(likelyPm("11:00", "14:00"), "")
  assert.equal(likelyPm("", "02:00"), "")
})

test("refs, venues, styles", () => {
  assert.deepEqual(refsIn("x/1-TARTE-2026-00061 - Someone (1).pdf"), ["TARTE-2026-00061"])
  assert.equal(venueOf("Private High Tea in The Hideout").venue, "Beach House")
  assert.equal(venueOf("Pat TG Private Section").venue, "Tea Garden")
  assert.equal(styleFromPackage("Family Style Lunch in The Hideout"), "Family Style Lunch")
  assert.equal(styleFromPackage("Full Tea Garden Venue Hire"), "Whole Venue High Tea + Drinks")
  assert.equal(styleFromPackage("something else"), "")
})

test("rowChecks: impossible values are flagged with a one-tap fix, never changed", () => {
  const flags = rowChecks({ id: "a", name: "A", date: "2026-12-12", arrive: "10:00", start: "10:30", finish: "01:30", pax: 1, status: "confirmed", oldStatus: "completed" }, TODAY, "import")
  const kinds = flags.map((f) => f.kind).sort()
  assert.deepEqual(kinds, ["pax", "status", "time"])
  const time = flags.find((f) => f.kind === "time")!
  assert.deepEqual(time.fixes?.[0], { label: "Use 1:30pm", kind: "set", field: "finish", value: "13:30" })
})

test("rowChecks: a date years out, the sample rows, and nothing for a past function's times", () => {
  const far = rowChecks({ id: "b", name: "B", date: "2028-08-28", arrive: "", start: "12:00", finish: "15:00", pax: 20, status: "confirmed", oldStatus: "" }, TODAY, "import")
  assert.ok(far.some((f) => f.kind === "date" && f.fixes?.some((x) => x.kind === "set" && x.value === "2027-08-28")))
  const sample = rowChecks({ id: "00000000-0000-0000-0000-000000000002", name: "S", date: "2026-08-31", arrive: "", start: "09:30", finish: "02:00", pax: 22, status: "confirmed", oldStatus: "completed" }, TODAY, "import")
  assert.deepEqual(sample.map((f) => f.kind), ["sample"])
})

test("duplicateChecks: two name words on one day, not one shared first name", () => {
  const rows = [
    { id: "1", name: "Sam Rivers Set Lunch", date: "2026-12-05", arrive: "", start: "13:00", finish: "", pax: 17, status: "confirmed", oldStatus: "", words: nameWords("Sam Rivers Set Lunch") },
    { id: "2", name: "Sam Rivers Restaurant Set Lunch", date: "2026-12-05", arrive: "", start: "13:30", finish: "", pax: 17, status: "confirmed", oldStatus: "", words: nameWords("Sam Rivers Restaurant Set Lunch") },
    { id: "3", name: "Sam Brook Brunch", date: "2026-12-05", arrive: "", start: "12:30", finish: "", pax: 10, status: "confirmed", oldStatus: "", words: nameWords("Sam Brook Brunch") },
  ]
  const d = duplicateChecks(rows, "scan")
  assert.equal(d.length, 1)
  assert.equal(d[0].key, "1:duplicate:2")
})

test("linkBookings: the same thread, or the same email on the same day; another customer's PDF is said", () => {
  const b = bookingsFromInbox([inv({ number: "TARTE-2026-00911", threadId: "t1" }), inv({ number: "TARTE-2026-00912", threadId: "t2", customerName: "Lee Other", customerEmail: "lee@example.com", editable: { customer_name: "Lee Other", customer_email: "lee@example.com", event_date: "2027-01-09", guests: 14, customer_confirmed: true } })])
  const f = fn({ id: "f1", refs: ["TARTE-2026-00911", "TARTE-2026-00912"], threads: ["t1"] })
  const { links, maybes, wrongRefs } = linkBookings([f], b)
  assert.deepEqual(links.map((l) => [l.fnId, l.threadId, l.how]), [["f1", "t1", "thread"]])
  assert.deepEqual(maybes, [])
  assert.deepEqual(wrongRefs.map((w) => w.ref), ["TARTE-2026-00912"])
  const mail = (date: string) => linkBookings([fn({ id: "f2", name: "Birthday", date, customerEmail: "Lee@Example.com" })], b.slice(1)).links.map((l) => l.how)
  assert.deepEqual([mail("2027-01-09"), mail(""), mail("2027-01-10")], [["email"], [], []])
})

test("linkBookings: a name, a guest count, an invoice number or an email with no day links nothing; it is only a maybe", () => {
  const b = bookingsFromInbox([inv({ number: "TARTE-2026-00913", threadId: "t3", customerName: "Robin Q", customerEmail: "robin@example.com", editable: { customer_name: "Robin Q", customer_email: "robin@example.com", event_date: "2026-12-12", guests: 20, customer_confirmed: true } })])
  const go = (p: Parameters<typeof fn>[0]) => {
    const r = linkBookings([fn(p)], b)
    return [r.links.length, r.maybes[0]?.why ?? ""]
  }
  assert.deepEqual(go({ id: "f2", name: "Morning tea for Alex" }), [0, "same day and guest count"])
  assert.deepEqual(go({ id: "f3", name: "Robin Q 30th" }), [0, "same name and day"])
  assert.deepEqual(go({ id: "f3", name: "Robin Lake 30th" }), [0, "a name in common, same day"])
  assert.deepEqual(go({ id: "f4", name: "Robin Q 30th", refs: ["TARTE-2026-00913"] }), [0, "its invoice number is on that one"])
  assert.deepEqual(go({ id: "f5", name: "Birthday", date: "", customerEmail: "robin@example.com" }), [0, "same email, but one has no day"])
  assert.deepEqual(go({ id: "f6", name: "Robin Q 30th", status: "cancelled" }), [0, ""], "never held back by a cancelled one")
  assert.deepEqual(go({ id: "f7", name: "Robin Lake", threads: ["t9"], customerEmail: "lake@example.com" }), [0, ""], "a first name in common with someone who has their own thread")
})

test("compareWithInvoice: empty fields fill, a person's value raises a flag with both choices", () => {
  const [b] = bookingsFromInbox([inv({ number: "TARTE-2026-00068", threadId: "t1" })])
  const f = fn({ id: "f1", pax: 18, start: "", manual: ["pax", "start"] })
  const r = compareWithInvoice(f, b, null)
  assert.ok(r.fill.some((c) => c.field === "start" && c.to === "11:00"))
  const pax = r.flags.find((x) => x.kind === "pax")!
  assert.equal(pax.key, "f1:pax:20")
  assert.deepEqual(pax.fixes?.map((x) => x.label), ["Use 20", "Keep 18"])
  // Not set by a person: the invoice wins quietly.
  const g = compareWithInvoice(fn({ id: "f2", pax: 18, manual: [] }), b, null)
  assert.ok(g.fill.some((c) => c.field === "pax" && c.to === 20))
  assert.equal(g.flags.length, 0)
})

test("Xero payment notices: subject parsing and payer matching", () => {
  assert.deepEqual(parseXeroPayment("Fwd: Payment has been made by Sunny Days Pty Ltd for Tarte Currumbin Pty Ltd ATF The Saltwater Currumbin Trust for 1,530.00 AUD"), { payer: "Sunny Days Pty Ltd", amount: 1530 })
  assert.equal(parseXeroPayment("Invoice 123 from someone"), null)
  const p = { id: "m", at: "2026-11-21T00:00:00Z", payer: "Sunny Days Pty Ltd", amount: 890, link: "" }
  assert.equal(payerMatches({ name: "Nina Hideout Lunch", customerName: "", customerEmail: "nina@sunnydays.com" }, p), true)
  assert.equal(payerMatches({ name: "Nina Hideout Lunch", customerName: "", customerEmail: "nina@gmail.com" }, p), false)
  assert.equal(payerMatches({ name: "Sam Sunny", customerName: "", customerEmail: "" }, p), true)
})

test("rowFromInbox: the deposit asked for, the balance is the rest", () => {
  const [b] = bookingsFromInbox([inv({ number: "TARTE-2026-00082", threadId: "t", amount: 1780 }), inv({ number: "TARTE-2026-00087", threadId: "t", kind: "balance", amount: 1780 })])
  const dep = rowFromInbox(b, b.invoices.find((i) => i.kind === "standard")!)
  const bal = rowFromInbox(b, b.invoices.find((i) => i.kind === "balance")!)
  assert.equal(dep.kind, "deposit")
  assert.equal(dep.amount, 890)
  assert.equal(bal.amount, 890)
  assert.equal(dep.status, "outstanding")
})

test("overdueCheck: money found elsewhere turns overdue into a check, never a silent change", () => {
  const i = { id: "i1", functionId: "f1", kind: "deposit", amount: 890, due: "2026-11-20", status: "outstanding", number: "", file: "" }
  assert.equal(overdueCheck(i, "F", TODAY, null, "scan")?.kind, "overdue")
  assert.equal(overdueCheck(i, "F", TODAY, { amount: 890, how: "a notice" }, "scan")?.kind, "payment")
  assert.equal(overdueCheck({ ...i, status: "paid" }, "F", TODAY, null, "scan"), null)
  assert.equal(overdueCheck({ ...i, due: "2026-12-20" }, "F", TODAY, null, "scan"), null)
})

test("planScan: every sent invoice with a day to come becomes a function, booked or TBC, flagged; one with no day is an enquiry", () => {
  const invoices = [
    inv({ number: "TARTE-2026-00200", threadId: "n1", customerName: "Kim New", editable: { customer_name: "Kim New", event_date: "2027-02-20", guests: 16, customer_confirmed: true, package_name: "Family Style Lunch in The Hideout" } }),
    inv({ number: "TARTE-2026-00201", threadId: "q1", customerName: "Lou Quote", sentSeen: true, guardState: "live", editable: { customer_name: "Lou Quote", event_date: "2027-03-01", guests: 30, customer_confirmed: false } }),
    inv({ number: "TARTE-2026-00202", threadId: "q2", customerName: "Max Noday", sentSeen: true, guardState: "live", editable: { customer_name: "Max Noday", event_date: null, guests: 30, customer_confirmed: false } }),
  ]
  const plan = planScan({ today: TODAY, functions: [fn({ id: "g1" })], invoices: [], enquiries: [], inbox: { invoices, payments: [], enquiries: [] } })
  assert.deepEqual(plan.creates.map((c) => [c.booking.name, c.fn.status]), [["Kim New", "confirmed"], ["Lou Quote", "tbc"]])
  assert.equal(plan.creates[0].fn.style, "Family Style Lunch")
  for (const c of plan.creates) assert.ok(plan.flags.some((f) => f.kind === "new" && f.functionId === c.tempId))
  assert.deepEqual(plan.enquiries.map((e) => [e.name, e.status]), [["Max Noday", "quote_sent"]])
})

test("planScan: the deposit already marked paid is not counted again against the balance", () => {
  const invoices = [inv({ number: "TARTE-2026-00068", threadId: "t1", editable: { customer_name: "Pat Example", event_date: "2026-12-12", guests: 20, customer_confirmed: true, amount_paid: 890 } })]
  const rows: PlanInvoice[] = [
    { id: "d", functionId: "f1", kind: "deposit", number: "TARTE-2026-00068", amount: 890, paidAmount: 0, due: "2026-11-01", status: "paid", file: "", source: "georgia" },
    { id: "b", functionId: "f1", kind: "balance", number: "", amount: 1246, paidAmount: 0, due: "2026-12-03", status: "outstanding", file: "", source: "georgia" },
  ]
  const plan = planScan({ today: TODAY, functions: [fn({ id: "f1", refs: ["TARTE-2026-00068"] })], invoices: rows, enquiries: [], inbox: { invoices, payments: [], enquiries: [] } })
  const b = plan.flags.find((f) => f.key.includes(":b"))
  assert.equal(b?.kind, "overdue")
})

test("statusTag: the one tag on a Coming up row", () => {
  const base = { status: "confirmed", date: "2026-12-12", start: "11:00", pax: 20, openFlags: 0 }
  assert.equal(statusTag({ ...base, invoices: [] }), "No invoice")
  assert.equal(statusTag({ ...base, openFlags: 2, invoices: [] }), "Check")
  assert.equal(statusTag({ ...base, invoices: [{ kind: "deposit", status: "paid", amount: 890 }] }), "Deposit paid")
  assert.equal(statusTag({ ...base, invoices: [{ kind: "deposit", status: "paid", amount: 890 }, { kind: "balance", status: "paid", amount: 890 }] }), "Paid")
  assert.equal(statusTag({ ...base, invoices: [{ kind: "deposit", status: "paid", amount: 500 }, { kind: "balance", status: "outstanding", amount: 0 }] }), "Deposit paid")
  assert.equal(statusTag({ ...base, status: "tbc", invoices: [] }), "TBC")
})
