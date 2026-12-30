import { describe, test } from "node:test"
import assert from "node:assert/strict"
import type { RawCalendarEvent } from "@/lib/functions/calendar"
import { classifyEntry, entryName, planCalendar, type IntakeFn } from "./calendar-intake"
import type { InboxInvoiceRow } from "./match"
import { planScan, type PlanFn, type ScanInput } from "./scan-plan"
import { calendarFnId, invoiceNumber } from "./shared"

// Made-up people only: this repo is public.
const TODAY = "2026-12-30"
const RANGE = { from: TODAY, to: "2028-12-31" }

const timed = (id: string, day: string, from: string, to: string, summary: string): RawCalendarEvent =>
  ({ id, status: "confirmed", summary, start: { dateTime: `${day}T${from}:00+10:00` }, end: { dateTime: `${day}T${to}:00+10:00` } }) as RawCalendarEvent
const allDay = (id: string, day: string, summary: string): RawCalendarEvent => ({ id, status: "confirmed", summary, start: { date: day }, end: { date: day } }) as RawCalendarEvent

const fnOf = (p: Partial<IntakeFn> & { id: string }): IntakeFn =>
  ({ name: "Pat Example Baby Shower", date: "2027-01-31", arrive: "", start: "12:30", finish: "", pax: 20, venue: "Beach House", space: "The Hideout", status: "confirmed", refs: [], source: "manual", manual: [], ...p }) as IntakeFn

const plan = (events: RawCalendarEvent[], functions: IntakeFn[] = []) => planCalendar({ ...RANGE, functions, events })

describe("what a calendar title says it is", () => {
  const cases: [string, string, string][] = [
    ["TBC Save the Date - Jo Sample Hideout High Tea 12:30pm", "booking", "tbc"],
    ["HOLD Jo Sample Tea Garden 30pax", "booking", "tbc"],
    ["Tentative: Jo Sample, Tea Garden and Hideout", "booking", "tbc"],
    ["DEPOSIT PAID Jo Sample Hideout High Tea 20pax", "booking", "confirmed"],
    ["Jo Sample Hideout Family Lunch 12 pax", "booking", "tbc"],
    ["Enquiry: Jo Sample Hideout 20 pax", "enquiry", "tbc"],
    ["TBC Option 2 Jo Sample Hideout", "enquiry", "tbc"],
    ["Jo Sample regular high tea 14 pax", "high_tea", "tbc"],
    ["Filming in the Hideout", "other", "tbc"],
  ]
  for (const [title, kind, status] of cases) test(title, () => assert.deepEqual(classifyEntry(title), { kind, status }))
})

test("the name comes out of the title without the hold words, time or guests", () => {
  assert.equal(entryName("TBC Save the Date - Jo Sample Hideout High Tea 12:30pm"), "Jo Sample Hideout High Tea")
})

test("a save the date with no invoice becomes a TBC function, once", () => {
  const e = timed("evt1", "2027-01-31", "12:30", "15:30", "TBC Save the Date - Jo Sample Hideout High Tea 20pax")
  const p = plan([e])
  assert.equal(p.creates.length, 1)
  const c = p.creates[0]
  assert.deepEqual([c.id, c.date, c.start, c.finish, c.pax, c.venue, c.space, c.status], [calendarFnId("evt1"), "2027-01-31", "12:30", "15:30", 20, "Beach House", "The Hideout", "tbc"])
  assert.deepEqual(p.missing, [])
  // The next run finds the function it made, by name and by the entry's own id.
  const made = fnOf({ ...c, source: "calendar" })
  assert.deepEqual([plan([e], [made]).creates.length, plan([e], [{ ...made, name: "Renamed by Sam" }]).creates.length], [0, 0])
})

test("a hold someone already added by hand makes no second one", () => {
  const p = plan([timed("evt1", "2027-01-31", "12:30", "15:30", "TBC Save the Date - Jo Sample Hideout High Tea")], [fnOf({ id: "f1", name: "Jo Sample High Tea", pax: null })])
  assert.deepEqual([p.creates.length, p.missing.length], [0, 0])
})

test("one a person hid is not made again", () => {
  const p = plan([timed("evt1", "2027-01-31", "12:30", "15:30", "TBC Save the Date - Jo Sample Hideout High Tea")], [fnOf({ id: "f1", name: "Jo Sample High Tea", pax: null, status: "hidden" })])
  assert.equal(p.creates.length, 0)
})

test("enquiries, regular high teas and filming are listed, never made", () => {
  const p = plan([allDay("a", "2027-02-01", "Enquiry: Jo Sample Hideout 20 pax"), timed("b", "2027-02-02", "10:00", "12:00", "Kim Sample regular high tea 14 pax"), timed("c", "2027-02-03", "10:00", "12:00", "Filming in the Hideout")])
  assert.equal(p.creates.length, 0)
  assert.deepEqual(p.missing.map((m) => [m.key, m.kind]), [["cal:a|kind:2027-02-01", "enquiry"], ["cal:b|kind:2027-02-02", "high_tea"], ["cal:c|kind:2027-02-03", "other"]])
})

test("a hold moved on the calendar moves here, unless a person set the field or an invoice is linked", () => {
  const moved = timed("evt1", "2027-02-07", "11:00", "14:00", "TBC Save the Date - Jo Sample Hideout High Tea 24pax")
  const f = fnOf({ id: calendarFnId("evt1"), name: "Jo Sample Hideout High Tea", source: "calendar", finish: "15:30", status: "tbc" })
  assert.deepEqual(plan([moved], [f]).updates[0].changes.map((c) => [c.field, c.to]), [["date", "2027-02-07"], ["start", "11:00"], ["finish", "14:00"], ["pax", 24]])
  assert.deepEqual(plan([moved], [{ ...f, manual: ["date", "pax"] }]).updates[0].changes.map((c) => c.field), ["start", "finish"])
  assert.deepEqual(plan([moved], [{ ...f, hasInvoice: true }]).updates, [])
})

test("CANCELLED on the calendar, or gone from it, is flagged and never cancelled by itself", () => {
  const f = fnOf({ id: "f1", name: "Jo Sample High Tea" })
  const p = plan([timed("evt1", "2027-01-31", "12:30", "15:30", "CANCELLED Jo Sample Hideout High Tea")], [f])
  assert.deepEqual(p.flags.map((x) => [x.functionId, x.kind]), [["f1", "calendar"]])
  assert.match(p.flags[0].reason, /says this is cancelled/)
  assert.deepEqual([p.creates, p.updates], [[], []])
  const gone = plan([], [fnOf({ id: calendarFnId("evt9"), name: "Jo Sample High Tea", source: "calendar", status: "tbc" })])
  assert.match(gone.flags[0].reason, /no longer there/)
})

test("an invoice number as people type it", () => {
  const known = ["TARTE-2026-00955", "TARTE-2025-00955", "TARTE-2026-00957"]
  for (const t of ["TARTE-2026-00955", "tarte-2026-00955", "Tarte 2026 00955", " TARTE202600955 ", "2026-00955", "955", "00955", "#955"]) assert.equal(invoiceNumber(t, known), "TARTE-2026-00955", t)
  assert.equal(invoiceNumber("", known), "")
  for (const t of ["999", "INV-0001", "TARTE-26-955", "abc"]) assert.equal(invoiceNumber(t, known), null, t)
})

// ---- the whole scan ---------------------------------------------------------

function inv(p: Partial<InboxInvoiceRow> & { number: string; threadId: string }, ed: Record<string, unknown> = {}): InboxInvoiceRow {
  return {
    id: Number(p.number.slice(-5)),
    kind: "standard",
    customerName: "Jo Sample",
    customerEmail: "jo@example.com",
    amount: 1780,
    createdAt: "2026-12-14T00:00:00Z",
    editable: { customer_name: "Jo Sample", customer_email: "jo@example.com", event_date: "2027-02-21", time_label: "11:00am - 2:00pm", guests: 20, per_person_price: 89, deposit_pct: 50, venue_space: "The Hideout", package_name: "Private High Tea in The Hideout", customer_confirmed: false, ...ed },
    sentSeen: true,
    cancelled: false,
    bookingState: null,
    guardState: null,
    ...p,
  }
}

function pf(p: Partial<PlanFn> & { id: string }): PlanFn {
  return { name: "Jo Sample Baby Shower", customerName: "", customerEmail: "", date: "2027-02-21", arrive: "", start: "11:00", finish: "14:00", pax: 20, style: "Hideout High Tea", venue: "Beach House", space: "The Hideout", status: "confirmed", refs: [], threads: [], manual: [], oldStatus: "", scanSeen: null, dietText: "", extras: "", eventType: "", source: "manual", ...p }
}

const scan = (p: Partial<ScanInput> & { inv?: InboxInvoiceRow[] }) => planScan({ today: TODAY, functions: [], invoices: [], enquiries: [], inbox: { invoices: p.inv ?? [], payments: [], enquiries: [] }, calendar: [], ...p })

test("a save-the-date invoice nobody has paid makes a TBC function with its $500 line", () => {
  const std = inv({ number: "TARTE-2026-00904", threadId: "t1", amount: 500 }, { flat_deposit_amount: 500, per_person_price: null, guests: null })
  const p = scan({ inv: [std] })
  assert.deepEqual(p.creates.map((c) => [c.fn.date, c.fn.status, c.fn.space]), [["2027-02-21", "tbc", "The Hideout"]])
  assert.deepEqual(p.newInvoices.map((n) => [n.number, n.amount, n.status, n.label]), [["TARTE-2026-00904", 500, "outstanding", "Save the date deposit"]])
  assert.deepEqual(p.enquiries, [])
  assert.deepEqual(p.missing, [])
})

test("the save-the-date's own calendar entry and invoice are one function", () => {
  const std = inv({ number: "TARTE-2026-00904", threadId: "t1", amount: 500 }, { flat_deposit_amount: 500, per_person_price: null, guests: null })
  const p = scan({ inv: [std], calendar: [timed("evt1", "2027-02-21", "11:00", "14:00", "TBC Save the Date - Jo Sample Hideout High Tea")] })
  assert.deepEqual([p.creates.length, p.calendarCreates.length, p.missing.length], [1, 0, 0])
})

test("not seen sent, or turned down: no function; both are on the daily check, the dead one folded away", () => {
  const draft = inv({ number: "TARTE-2026-00905", threadId: "t2", sentSeen: false })
  const no = inv({ number: "TARTE-2026-00906", threadId: "t3", guardState: "declined" })
  const p = scan({ inv: [draft, no] })
  assert.equal(p.creates.length, 0)
  assert.deepEqual(p.missing.map((m) => [m.key, m.kind, m.canAdd]), [["inv:TARTE-2026-00905|unsent:2027-02-21", "invoice", true], ["inv:TARTE-2026-00906|declined:2027-02-21", "off", false]])
  assert.deepEqual(scan({ inv: [draft], dismissed: ["inv:TARTE-2026-00905|unsent:2027-02-21"] }).missing, [])
})

test("an enquiry made into a function has the email thread, so it gets the invoice and the right space; a second one added by hand is flagged, not written to", () => {
  const std = inv({ number: "TARTE-2026-00905", threadId: "t1" }, { customer_confirmed: true })
  const stub = pf({ id: "stub", name: "Jo Sample", date: "", start: "", finish: "", pax: null, venue: "Tea Garden", space: "Tea Garden", style: "", status: "tbc", threads: ["t1"], source: "enquiry" })
  const p = scan({ inv: [std], functions: [stub, pf({ id: "real" })] })
  assert.deepEqual(p.updates.map((u) => u.fnId), ["stub"])
  assert.deepEqual(p.newInvoices.map((n) => [n.functionId, n.number]), [["stub", "TARTE-2026-00905"]])
  assert.deepEqual(p.updates[0].changes.filter((c) => ["date", "space", "status"].includes(c.field)).map((c) => c.to).sort(), ["2027-02-21", "The Hideout", "confirmed"])
})

test("added by hand as confirmed by default: TBC until money or a yes comes in, then confirmed; a person's say stands", () => {
  const unpaid = inv({ number: "TARTE-2026-00904", threadId: "t1" })
  const status = (f: PlanFn, i: InboxInvoiceRow) => scan({ inv: [i], functions: [f] }).updates[0]?.changes.find((c) => c.field === "status")?.to
  assert.equal(status(pf({ id: "f1", threads: ["t1"] }), unpaid), "tbc")
  assert.equal(status(pf({ id: "f1", threads: ["t1"], manual: ["status"] }), unpaid), undefined)
  assert.equal(status(pf({ id: "f1", threads: ["t1"], source: "georgia" }), unpaid), undefined)
  assert.equal(status(pf({ id: "f1", threads: ["t1"], status: "tbc" }), inv({ number: "TARTE-2026-00904", threadId: "t1", bookingState: "deposit_paid" })), "confirmed")
  assert.equal(status(pf({ id: "f1", status: "cancelled", threads: ["t1"], refs: ["TARTE-2026-00904"] }), unpaid), undefined)
})

test("a deposit invoice sent again: only the later one stands, and one payment recorded on both is counted once", () => {
  const a = inv({ number: "TARTE-2026-00901", threadId: "t1", amount: 1425 }, { deposit_pct: 100, customer_confirmed: true })
  const b = inv({ number: "TARTE-2026-00903", threadId: "t1", amount: 1425 }, { deposit_pct: 100, customer_confirmed: true })
  const pay = (invoiceNumber: string) => ({ threadId: "t1", invoiceNumber, amount: 1425, status: "verified", claimedAt: "", verifiedAt: "2026-12-14T00:00:00Z" })
  const row = (id: string, number: string) => ({ id, functionId: "f1", kind: "deposit", number, amount: 1425, paidAmount: 1425, due: "", status: "paid", file: "", source: "scan" })
  const p = planScan({ today: TODAY, functions: [pf({ id: "f1", threads: ["t1"] })], invoices: [row("i1", a.number), row("i3", b.number)], enquiries: [], inbox: { invoices: [a, b], payments: [pay(a.number), pay(b.number)], enquiries: [] }, calendar: [] })
  assert.deepEqual(p.replacedInvoices, [{ id: "i1", functionId: "f1", number: a.number, by: b.number }])
  assert.deepEqual([p.invoicePatches, p.newInvoices], [[], []])
})

test("a paid save-the-date and the deposit after it both stand; so does an earlier one paid on its own", () => {
  const save = inv({ number: "TARTE-2026-00901", threadId: "t1", amount: 500 }, { flat_deposit_amount: 500, per_person_price: null, guests: null, customer_confirmed: true })
  const dep = inv({ number: "TARTE-2026-00903", threadId: "t1" }, { customer_confirmed: true })
  assert.deepEqual(scan({ inv: [save, dep], functions: [pf({ id: "f1", threads: ["t1"] })] }).newInvoices.map((n) => [n.number, n.amount]).sort(), [["TARTE-2026-00901", 500], ["TARTE-2026-00903", 890]])
  const paid = inv({ number: "TARTE-2026-00901", threadId: "t1" }, { customer_confirmed: true, amount_paid: 890 })
  assert.equal(scan({ inv: [paid, dep], functions: [pf({ id: "f1", threads: ["t1"] })] }).newInvoices.length, 2)
})

test("an invoice edited after it was sent: the scan's line follows, a person's amount does not move", () => {
  const std = inv({ number: "TARTE-2026-00907", threadId: "t1", amount: 1068 }, { customer_confirmed: true })
  const row = { id: "i1", functionId: "f1", kind: "deposit", number: std.number, amount: 22.5, paidAmount: 0, due: "", status: "outstanding", file: "", source: "scan" }
  const go = (manual: string[], source = "scan") => scan({ inv: [std], functions: [pf({ id: "f1", threads: ["t1"] })], invoices: [{ ...row, manual, source }] }).invoicePatches
  assert.deepEqual(go([]).map((x) => x.patch.amount), [534])
  assert.deepEqual(go(["amount"]), [])
  assert.deepEqual(go([], "manual"), [])
})

test("no calendar this run: nothing is made or concluded from it", () => {
  const p = scan({ calendar: null, functions: [pf({ id: calendarFnId("evt1"), source: "calendar", status: "tbc" })] })
  assert.deepEqual([p.calendarCreates, p.calendarUpdates, p.missing], [[], [], []])
  assert.equal(p.flags.some((f) => f.kind === "calendar"), false)
})

test("booked in hello@ but hidden here: never made again, always on the daily check", () => {
  const std = inv({ number: "TARTE-2026-00908", threadId: "t1" }, { customer_confirmed: true })
  const p = scan({ inv: [std], functions: [pf({ id: "f1", threads: ["t1"], status: "hidden" })] })
  assert.equal(p.creates.length, 0)
  assert.deepEqual(p.missing.map((m) => [m.key, m.canAdd]), [["inv:TARTE-2026-00908|hidden:2027-02-21:booked", true]])
})
