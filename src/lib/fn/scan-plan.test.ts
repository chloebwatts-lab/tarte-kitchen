import { describe, test } from "node:test"
import assert from "node:assert/strict"
import { bookingsFromInbox, compareWithInvoice, functionFromBooking, type InboxInvoiceRow, type InboxPaymentRow } from "./match"
import { planScan, rowFromInbox, type PlanFn, type PlanInvoice, type ScanInput } from "./scan-plan"

// Made-up people only: this repo is public. 20 guests x $89 high tea = $1,780, 50% deposit = $890.
const TODAY = "2026-12-04"
const DEP = "TARTE-2026-00068"
const BAL = "TARTE-2026-00069"

const ED = {
  customer_name: "Pat Example",
  customer_email: "pat@example.com",
  event_date: "2026-12-12",
  time_label: "11:00am - 2:00pm",
  guests: 20,
  per_person_price: 89,
  deposit_pct: 50,
  venue_space: "The Hideout",
  package_name: "Private High Tea in The Hideout",
  customer_confirmed: true,
}

function inv(p: Partial<InboxInvoiceRow> & { number: string }): InboxInvoiceRow {
  return {
    id: Number(p.number.slice(-5)),
    threadId: "t1",
    kind: "standard",
    customerName: "Pat Example",
    customerEmail: "pat@example.com",
    amount: 1780,
    createdAt: "2026-11-01T00:00:00Z",
    editable: { ...ED },
    sentSeen: true,
    cancelled: false,
    bookingState: null,
    guardState: null,
    ...p,
  }
}

/** One booking: the deposit invoice and (optionally) the balance invoice on one hello@ thread. */
function booking(ed: Record<string, unknown>, opts: { state?: string | null; balance?: boolean; payments?: InboxPaymentRow[] } = {}) {
  const rows = [inv({ number: DEP, editable: { ...ED, ...ed }, bookingState: opts.state ?? null })]
  if (opts.balance !== false) rows.push(inv({ number: BAL, kind: "balance", editable: { ...ED, ...ed }, bookingState: opts.state ?? null }))
  const [b] = bookingsFromInbox(rows, opts.payments ?? [])
  return b
}

const depOf = (b: ReturnType<typeof booking>) => rowFromInbox(b, b.invoices.find((i) => i.kind === "standard")!)
const balOf = (b: ReturnType<typeof booking>) => rowFromInbox(b, b.invoices.find((i) => i.kind === "balance")!)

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
    manual: [],
    oldStatus: "upcoming",
    scanSeen: null,
    dietText: "",
    extras: "",
    eventType: "",
    source: "georgia",
    ...p,
  }
}

function row(p: Partial<PlanInvoice> & { id: string; kind: string }): PlanInvoice {
  return { functionId: "f1", number: "", amount: 890, paidAmount: 0, due: "", status: "outstanding", file: "", source: "georgia", ...p }
}

function plan(p: Partial<ScanInput> & { functions: PlanFn[] }) {
  return planScan({ today: TODAY, invoices: [], enquiries: [], inbox: { invoices: [], payments: [], enquiries: [] }, ...p })
}

const notice = (amount: number, at = "2026-11-02T01:00:00Z", payer = "Pat Example") => ({ id: `m${amount}${at}`, at, payer, amount, link: "" })

describe("rowFromInbox: deposit and balance amounts", () => {
  test("50% deposit seen in the bank feed: deposit paid, the balance is the other half and still owed", () => {
    const b = booking({ amount_paid: 890 }, { state: "deposit_paid" })
    const d = depOf(b)
    const r = balOf(b)
    assert.deepEqual([d.kind, d.amount, d.paidAmount, d.status, d.paidHow], ["deposit", 890, 890, "paid", "Xero bank feed (inbox)"])
    assert.equal(d.label, "Deposit (50% of $1,780)")
    assert.deepEqual([r.kind, r.amount, r.paidAmount, r.status, r.paidHow], ["balance", 890, 0, "outstanding", ""])
  })

  test("paid in full in one transfer: both paid, and the money is counted once across the two lines", () => {
    const b = booking({ amount_paid: 1780 }, { state: "paid" })
    const d = depOf(b)
    const r = balOf(b)
    assert.equal(d.status, "paid")
    assert.equal(r.status, "paid")
    assert.equal(r.paidHow, "Xero bank feed or verified payment (inbox)")
    assert.equal(d.paidAmount, 890)
    assert.equal(r.paidAmount, 890)
    assert.equal(d.paidAmount + r.paidAmount, 1780)
  })

  test("the inbox marked it paid with no amount on file: paid by the mark, and no money claimed", () => {
    const r = balOf(booking({}, { state: "paid" }))
    assert.equal(r.status, "paid")
    assert.equal(r.paidAmount, 0)
    assert.equal(r.paidHow, `the inbox marked ${DEP} paid`)
  })

  test("deposit_paid state only covers the deposit, never the balance", () => {
    const b = booking({}, { state: "deposit_paid" })
    const d = depOf(b)
    assert.equal(d.status, "paid")
    assert.equal(d.paidHow, `the inbox marked ${DEP} "deposit paid"`)
    assert.equal(balOf(b).status, "outstanding")
  })

  test("part payment under the deposit: deposit still owed, nothing goes to the balance, never negative", () => {
    const b = booking({ amount_paid: 400 })
    const d = depOf(b)
    const r = balOf(b)
    assert.deepEqual([d.status, d.paidAmount], ["outstanding", 400])
    assert.deepEqual([r.status, r.paidAmount], ["outstanding", 0])
  })

  test("a flat deposit on a priced package is the deposit; the balance is the rest", () => {
    const b = booking({ flat_deposit_amount: 500, deposit_pct: null })
    assert.equal(b.saveTheDate, false)
    assert.equal(depOf(b).amount, 500)
    assert.equal(balOf(b).amount, 1280)
  })

  test("a save-the-date hold: the hold amount, no guest count taken from it", () => {
    const ed = { flat_deposit_amount: 300, per_person_price: null, guests: null, deposit_pct: null }
    const [b] = bookingsFromInbox([inv({ number: DEP, amount: 300, editable: { ...ED, ...ed } })])
    assert.equal(b.saveTheDate, true)
    const d = rowFromInbox(b, b.invoices[0])
    assert.deepEqual([d.amount, d.label], [300, "Save the date deposit"])
    assert.equal(functionFromBooking(b).pax, null)
    const cmp = compareWithInvoice(fn({ id: "f1", pax: 24 }), b, null)
    assert.equal(cmp.fill.some((c) => c.field === "pax"), false)
  })

  test("cents: 50% of $1,234.50 splits to the cent and adds back to the total", () => {
    const rows = [inv({ number: DEP, amount: 1234.5 }), inv({ number: BAL, kind: "balance", amount: 1234.5 })]
    const [b] = bookingsFromInbox(rows)
    assert.equal(depOf(b).amount, 617.25)
    assert.equal(balOf(b).amount, 617.25)
    assert.equal(depOf(b).amount + balOf(b).amount, 1234.5)
  })

  // tarte-inbox treats a missing deposit % as 50% everywhere (deposit-sweep expectedAmounts,
  // the invoice PDF, the deposit email: `x.deposit_pct ?? 50`), and its extraction leaves it null.
  test("no deposit % on the invoice: the inbox's 50% default, not the whole total", () => {
    const b = booking({ deposit_pct: null, amount_paid: 890 }, { state: "deposit_paid" })
    assert.equal(depOf(b).amount, 890)
    assert.equal(balOf(b).amount, 890)
  })

  // The inbox's balance PDF is that invoice's own total less what was received (deposit-sweep draftBalanceInvoice).
  test("final numbers drop to 15 on the balance invoice: the balance owed is $1,335 less the $890 paid", () => {
    const rows = [
      inv({ number: DEP, editable: { ...ED, amount_paid: 890 }, bookingState: "deposit_paid" }),
      inv({ number: BAL, kind: "balance", amount: 1335, editable: { ...ED, guests: 15, amount_paid: 890 }, bookingState: "deposit_paid" }),
    ]
    const [b] = bookingsFromInbox(rows)
    assert.equal(rowFromInbox(b, b.invoices.find((i) => i.kind === "balance")!).amount, 445)
  })

  // The inbox's digest sweep records the balance as a verified inbox_payments row; amount_paid stays the deposit.
  test("balance verified in the inbox's payments: the scan-made balance line turns paid", () => {
    const payments: InboxPaymentRow[] = [
      { threadId: "t1", invoiceNumber: DEP, amount: 890, status: "verified", claimedAt: null, verifiedAt: "2026-11-05T00:00:00Z" },
      { threadId: "t1", invoiceNumber: BAL, amount: 890, status: "verified", claimedAt: null, verifiedAt: "2026-12-01T00:00:00Z" },
    ]
    const r = balOf(booking({ amount_paid: 890 }, { state: "deposit_paid", payments }))
    assert.equal(r.status, "paid")
  })
})

describe("planScan: paid, overdue, or money found", () => {
  test("balance past due and no money anywhere: an overdue flag, never marked paid", () => {
    const p = plan({ functions: [fn({ id: "f1" })], invoices: [row({ id: "d", kind: "deposit", status: "paid", due: "2026-11-01" }), row({ id: "b", kind: "balance", due: "2026-12-03" })] })
    const f = p.flags.find((x) => x.key === "f1:overdue:b:2026-12-03")
    assert.equal(f?.kind, "overdue")
    assert.deepEqual(f?.fixes?.map((x) => x.label), ["Mark paid", "Still owed"])
    assert.equal(p.invoicePatches.length, 0)
  })

  test("due today is not overdue yet", () => {
    const p = plan({ functions: [fn({ id: "f1" })], invoices: [row({ id: "b", kind: "balance", due: TODAY })] })
    assert.equal(p.flags.some((x) => x.kind === "overdue"), false)
  })

  test("deposit unpaid in Functions, a matching Xero notice in accounts@: a one-tap Mark paid dated from the notice", () => {
    const p = plan({ functions: [fn({ id: "f1" })], invoices: [row({ id: "d", kind: "deposit", due: "2026-11-20" })], accounts: [notice(890)] })
    const f = p.flags.find((x) => x.key === "f1:paid_found:d")
    assert.equal(f?.kind, "payment")
    const fix = f?.fixes?.[0]
    assert.ok(fix && fix.kind === "invoice")
    assert.equal(fix.patch.status, "paid")
    assert.equal(fix.patch.paidAt, "2026-11-02T01:00:00Z")
    assert.equal(p.paymentLinks.length, 1)
  })

  test("a notice from someone else is not this customer's money", () => {
    const p = plan({ functions: [fn({ id: "f1" })], invoices: [row({ id: "d", kind: "deposit", due: "2026-11-20" })], accounts: [notice(890, "2026-11-02T01:00:00Z", "Jordan Unrelated")] })
    assert.ok(p.flags.some((x) => x.key === "f1:overdue:d:2026-11-20"))
    assert.equal(p.paymentLinks.length, 0)
  })

  test("inbox says deposit paid with no amount: the deposit is a check-Xero flag with no date, the balance stays overdue", () => {
    const rows = [inv({ number: DEP, bookingState: "deposit_paid" })]
    const p = plan({
      functions: [fn({ id: "f1", refs: [DEP], threads: ["t1"] })],
      invoices: [row({ id: "d", kind: "deposit", number: DEP, due: "2026-11-20" }), row({ id: "b", kind: "balance", due: "2026-12-03" })],
      inbox: { invoices: rows, payments: [], enquiries: [] },
    })
    const d = p.flags.find((x) => x.key === "f1:paid_found:d")
    assert.equal(d?.kind, "payment")
    assert.match(d?.detail ?? "", /check Xero before marking it paid/)
    const fix = d?.fixes?.[0]
    assert.ok(fix && fix.kind === "invoice" && !("paidAt" in fix.patch))
    assert.ok(p.flags.some((x) => x.key === "f1:overdue:b:2026-12-03"))
  })

  test("paid in full per the bank feed, deposit already marked: the rest covers the balance", () => {
    const rows = [inv({ number: DEP, editable: { ...ED, amount_paid: 1780 }, bookingState: "paid" })]
    const p = plan({
      functions: [fn({ id: "f1", refs: [DEP], threads: ["t1"] })],
      invoices: [row({ id: "d", kind: "deposit", number: DEP, status: "paid", due: "2026-11-01" }), row({ id: "b", kind: "balance", due: "2026-12-03" })],
      inbox: { invoices: rows, payments: [], enquiries: [] },
    })
    const f = p.flags.find((x) => x.key === "f1:paid_found:b")
    assert.equal(f?.kind, "payment")
    assert.equal(f?.fixes?.[0]?.label, "Mark paid")
  })

  test("a line the scan made is never turned back from paid to owed, and never raised overdue by the scan", () => {
    const rows = [inv({ number: DEP })] // no money, no state in the inbox now
    const p = plan({
      functions: [fn({ id: "f1", refs: [DEP], threads: ["t1"] })],
      invoices: [row({ id: "s", kind: "deposit", number: DEP, status: "paid", paidAmount: 890, source: "scan", due: "2026-11-20" })],
      inbox: { invoices: rows, payments: [], enquiries: [] },
    })
    for (const ip of p.invoicePatches) assert.equal("status" in ip.patch, false)
    assert.equal(p.flags.some((x) => x.key.includes(":s")), false)
  })

  test("customer says they paid, nothing found: a says_paid flag; once a notice turns up, no flag", () => {
    const rows = [inv({ number: DEP })]
    const payments: InboxPaymentRow[] = [{ threadId: "t1", invoiceNumber: DEP, amount: 890, status: "claimed", claimedAt: "2026-12-01T03:00:00Z", verifiedAt: null }]
    const base = { functions: [fn({ id: "f1", refs: [DEP], threads: ["t1"] })], invoices: [row({ id: "d", kind: "deposit", number: DEP, due: "2026-12-10" })], inbox: { invoices: rows, payments, enquiries: [] } }
    assert.ok(plan(base).flags.some((x) => x.kind === "says_paid"))
    assert.equal(plan({ ...base, accounts: [notice(890)] }).flags.some((x) => x.kind === "says_paid"), false)
  })

  test("hidden functions raise no money flags", () => {
    const p = plan({ functions: [fn({ id: "f1", status: "hidden" })], invoices: [row({ id: "b", kind: "balance", due: "2026-12-01" })] })
    assert.equal(p.flags.length, 0)
  })

  test("a new function from the inbox never gets a $0 balance line", () => {
    const rows = [inv({ number: DEP, threadId: "n1", editable: { ...ED, deposit_pct: 100, event_date: "2027-02-20" } }), inv({ number: BAL, threadId: "n1", kind: "balance", editable: { ...ED, deposit_pct: 100, event_date: "2027-02-20" } })]
    const p = plan({ functions: [fn({ id: "g1", date: "2026-12-20", name: "Somebody Else Lunch" })], inbox: { invoices: rows, payments: [], enquiries: [] } })
    assert.equal(p.creates.length, 1)
    assert.deepEqual(p.newInvoices.map((n) => [n.functionId, n.kind, n.amount]), [[p.creates[0].tempId, "deposit", 1780]])
  })

  // 50% deposits make the deposit and the balance the same amount, so the deposit's own notice matches the balance exactly.
  test("the deposit's $890 notice is not also the balance's money", () => {
    const p = plan({
      functions: [fn({ id: "f1" })],
      invoices: [row({ id: "d", kind: "deposit", status: "paid", paidAmount: 890, due: "2026-11-01" }), row({ id: "b", kind: "balance", due: "2026-12-03" })],
      accounts: [notice(890)],
    })
    assert.equal(p.flags.some((x) => x.key === "f1:paid_found:b"), false)
    assert.ok(p.flags.some((x) => x.key === "f1:overdue:b:2026-12-03"))
  })

  test("one $890 payment is evidence for one invoice, not for the deposit and the balance both", () => {
    const rows = [inv({ number: DEP, editable: { ...ED, amount_paid: 890 } })]
    const p = plan({
      functions: [fn({ id: "f1", refs: [DEP], threads: ["t1"] })],
      invoices: [row({ id: "d", kind: "deposit", number: DEP, due: "2026-11-01" }), row({ id: "b", kind: "balance", due: "2026-12-03" })],
      inbox: { invoices: rows, payments: [], enquiries: [] },
    })
    assert.ok(p.flags.some((x) => x.key === "f1:paid_found:d"))
    assert.equal(p.flags.some((x) => x.key === "f1:paid_found:b"), false)
  })

  test("a manager's 'outstanding' on a line the scan made stays outstanding", () => {
    const rows = [inv({ number: DEP, bookingState: "deposit_paid" })]
    const mine = { ...row({ id: "s", kind: "deposit", number: DEP, source: "scan" }), manual: ["status"] } as PlanInvoice
    const p = plan({ functions: [fn({ id: "f1", refs: [DEP], threads: ["t1"] })], invoices: [mine], inbox: { invoices: rows, payments: [], enquiries: [] } })
    for (const ip of p.invoicePatches) assert.equal(ip.patch.status, undefined)
  })
})

describe("planScan: a field a person set is never overwritten", () => {
  // The invoice disagrees on every field the scan compares.
  const said = { ...ED, event_date: "2026-12-13", time_label: "12:00pm - 3:00pm", guests: 24, venue_space: "Tea Garden", package_name: "Private Tea Garden High Tea", customer_name: "Pat Example", customer_email: "pat@example.com" }
  const inbox = { invoices: [inv({ number: DEP, editable: said })], payments: [], enquiries: [] }
  const mine = { refs: [DEP], threads: ["t1"], customerName: "Patricia Example", customerEmail: "pat.home@example.com", dietText: "2 coeliac", extras: "Balloons", eventType: "Baby shower" }
  const COMPARED = ["date", "start", "finish", "pax", "venue", "space", "style", "customerName", "customerEmail"]

  test("set by hand: nothing changes; each disagreement is a flag with both values", () => {
    const p = plan({ functions: [fn({ id: "f1", ...mine, manual: [...COMPARED, "dietText", "extras", "eventType"] })], inbox: { ...inbox, invoices: [inv({ number: DEP, editable: { ...said, dietaries: "1 vegan", add_ons: ["Flowers"], event_type: "Birthday" } })] } })
    assert.equal(p.updates.length, 1)
    assert.deepEqual(p.updates[0].changes, [])
    const keys = p.flags.filter((x) => x.functionId === "f1").map((x) => x.key).sort()
    assert.deepEqual(keys, ["f1:date:2026-12-13", "f1:finish:15:00", "f1:pax:24", "f1:start:12:00", "f1:venue:Tea Garden"])
  })

  test("not set by hand: the invoice fills them", () => {
    const p = plan({ functions: [fn({ id: "f1", ...mine, manual: [] })], inbox })
    const changed = p.updates[0].changes.map((c) => c.field).sort()
    assert.deepEqual(changed, [...COMPARED].sort())
  })

  test("dietaries, extras and event type are only filled when empty", () => {
    const ed = { ...ED, dietaries: "1 vegan", add_ons: ["Flowers"], event_type: "Birthday" }
    const full = plan({ functions: [fn({ id: "f1", refs: [DEP], threads: ["t1"], dietText: "2 coeliac", extras: "Balloons", eventType: "Baby shower" })], inbox: { invoices: [inv({ number: DEP, editable: ed })], payments: [], enquiries: [] } })
    const notes = (u: { changes: { field: string; to: unknown }[] }) => u.changes.filter((c) => ["dietText", "extras", "eventType"].includes(c.field))
    assert.deepEqual(notes(full.updates[0]), [])
    const empty = plan({ functions: [fn({ id: "f1", refs: [DEP], threads: ["t1"] })], inbox: { invoices: [inv({ number: DEP, editable: ed })], payments: [], enquiries: [] } })
    assert.deepEqual(notes(empty.updates[0]).map((c) => [c.field, c.to]), [["dietText", "1 vegan"], ["extras", "Flowers"], ["eventType", "Birthday"]])
  })

  test("a function that has been and gone: a person's values are not flagged again", () => {
    const pastSaid = { ...said, event_date: "2026-11-20" }
    const p = plan({ functions: [fn({ id: "f1", ...mine, date: "2026-11-20", manual: COMPARED })], inbox: { invoices: [inv({ number: DEP, editable: pastSaid })], payments: [], enquiries: [] } })
    assert.deepEqual(p.updates[0].changes, [])
    assert.equal(p.flags.some((x) => ["time", "pax", "venue", "date"].includes(x.kind) && x.functionId === "f1"), false)
  })
})
