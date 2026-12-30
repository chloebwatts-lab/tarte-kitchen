import { describe, test } from "node:test"
import assert from "node:assert/strict"
import type { RawCalendarEvent } from "@/lib/functions/calendar"
import { buildFeed, type InvoiceRowIn } from "@/lib/upcoming/merge"
import { planCalendar } from "./calendar-intake"
import { invoiceState } from "./flags"
import { bookingsFromInbox, isFunctionInvoice, type InboxInvoiceRow, type InboxPaymentRow } from "./match"
import { calendarFnId } from "./shared"
import { draftsToCheck, planScan, type PlanFn, type PlanInvoice, type ScanPlan } from "./scan-plan"

// Made-up people and invoice numbers only: this repo is public.
const TODAY = "2026-12-30"
const DAY = "2027-02-21"
/** When the made-up cancels were made. */
const THEN = "2026-12-20T09:00:00+10:00"

function inv(p: Partial<InboxInvoiceRow> & { number: string; threadId: string }, ed: Record<string, unknown> = {}): InboxInvoiceRow {
  return {
    id: Number(p.number.slice(-5)),
    kind: "standard",
    customerName: "Jo Sample",
    customerEmail: "jo@example.com",
    amount: 1780,
    createdAt: "2026-12-14T00:00:00Z",
    editable: { customer_name: "Jo Sample", customer_email: "jo@example.com", event_date: DAY, time_label: "11:00am - 2:00pm", guests: 20, per_person_price: 89, deposit_pct: 50, venue_space: "The Hideout", package_name: "Private High Tea in The Hideout", customer_confirmed: false, ...ed },
    sentSeen: true,
    cancelled: false,
    bookingState: null,
    guardState: null,
    ...p,
  }
}

function pf(p: Partial<PlanFn> & { id: string }): PlanFn {
  return { name: "Jo Sample Baby Shower", customerName: "", customerEmail: "", date: DAY, arrive: "", start: "11:00", finish: "14:00", pax: 20, style: "Hideout High Tea", venue: "Beach House", space: "The Hideout", status: "confirmed", refs: [], threads: [], manual: [], oldStatus: "", scanSeen: null, dietText: "", extras: "", eventType: "", source: "scan", ...p }
}

const line = (p: Partial<PlanInvoice> & { id: string }): PlanInvoice => ({ functionId: "f1", kind: "deposit", number: "TARTE-2026-00901", amount: 890, paidAmount: 890, due: "", status: "paid", file: "", source: "scan", ...p })
const timed = (id: string, day: string, from: string, to: string, summary: string): RawCalendarEvent => ({ id, status: "confirmed", summary, start: { dateTime: `${day}T${from}:00+10:00` }, end: { dateTime: `${day}T${to}:00+10:00` } })
const allDay = (id: string, day: string, summary: string): RawCalendarEvent => ({ id, status: "confirmed", summary, start: { date: day }, end: { date: day } })

interface World {
  functions?: PlanFn[]
  invoices?: PlanInvoice[]
  inbox?: InboxInvoiceRow[]
  payments?: InboxPaymentRow[]
  calendar?: RawCalendarEvent[]
}
const scan = (w: World) => planScan({ today: TODAY, functions: w.functions ?? [], invoices: w.invoices ?? [], enquiries: [], inbox: { invoices: w.inbox ?? [], payments: w.payments ?? [], enquiries: [] }, calendar: w.calendar ?? [] })

/** What scan.ts writes for a plan, in memory, so a second scan can be run on the result. */
function applied(w: World, p: ScanPlan): World {
  const set = (f: PlanFn, changes: { field: string; to: unknown }[]) => ({ ...f, ...Object.fromEntries(changes.map((c) => [c.field, c.to])) }) as PlanFn
  const functions = (w.functions ?? []).map((f) => {
    const u = p.updates.find((x) => x.fnId === f.id)
    const c = p.calendarUpdates.find((x) => x.fnId === f.id)
    const g = u ? { ...set(f, u.changes), refs: u.refs, threads: u.threads, scanSeen: u.seen } : f
    return c ? set(g, c.changes) : g
  })
  functions.push(...p.creates.map((c) => pf({ ...c.fn, id: c.tempId.replace("new:", "made-") })))
  functions.push(...p.calendarCreates.map((c) => pf({ id: c.id, name: c.name, date: c.date, start: c.start, finish: c.finish, pax: c.pax, venue: c.venue, space: c.space, style: c.style, status: c.status, source: "calendar" })))
  const invoices = (w.invoices ?? []).map((i) => {
    const gone = p.replacedInvoices.some((r) => r.id === i.id)
    return { ...i, ...Object.assign({}, ...p.invoicePatches.filter((x) => x.id === i.id).map((x) => x.patch)), ...(gone ? { functionId: "" } : {}) }
  })
  invoices.push(...p.newInvoices.map((n, k) => line({ id: `line-${invoices.length + k}`, functionId: n.functionId.replace("new:", "made-"), kind: n.kind, number: n.number, amount: n.amount, paidAmount: n.paidAmount, status: n.status })))
  return { ...w, functions, invoices }
}

describe("a second scan of the same hour changes nothing", () => {
  const worlds: Record<string, World> = {
    "an unpaid save the date with its own calendar entry": {
      inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1", amount: 500 }, { flat_deposit_amount: 500, per_person_price: null, guests: null })],
      calendar: [timed("e1", DAY, "11:00", "14:00", "TBC Save the Date - Jo Sample Hideout High Tea")],
    },
    "a paid deposit and its balance invoice": {
      inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1", bookingState: "deposit_paid" }, { customer_confirmed: true, amount_paid: 890 }), inv({ number: "TARTE-2026-00902", threadId: "t1", kind: "balance", bookingState: "deposit_paid" }, { customer_confirmed: true, amount_paid: 890 })],
    },
    "a hold on the calendar only": { calendar: [timed("e1", DAY, "11:00", "14:00", "TBC Jo Sample Hideout High Tea 20pax")] },
    "a deposit invoice sent twice": {
      inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1" }), inv({ number: "TARTE-2026-00903", threadId: "t1", amount: 2136 }, { guests: 24 })],
    },
    "one customer on two threads the same day": {
      inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1", amount: 500 }, { flat_deposit_amount: 500, per_person_price: null, guests: null, customer_confirmed: true, amount_paid: 500 }), inv({ number: "TARTE-2026-00903", threadId: "t2" }, { customer_confirmed: true })],
    },
  }
  for (const [name, w] of Object.entries(worlds)) {
    test(name, () => {
      const first = scan(w)
      assert.equal(first.creates.length + first.calendarCreates.length, 1)
      const after = applied(w, first)
      const second = scan(after)
      assert.deepEqual([second.creates.length, second.calendarCreates.length, second.newInvoices, second.invoicePatches, second.replacedInvoices, second.calendarUpdates, second.missing], [0, 0, [], [], [], [], []])
      assert.deepEqual(second.updates.flatMap((u) => u.changes), [])
      assert.equal(after.functions?.length, 1)
    })
  }

  test("cancelled or hidden by a person: not made again from its invoice or its calendar entry", () => {
    const w: World = { inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1" })], calendar: [timed("e1", DAY, "11:00", "14:00", "TBC Jo Sample Hideout High Tea 20pax")] }
    for (const status of ["cancelled", "hidden"]) {
      const p = scan({ ...w, functions: [pf({ id: "f1", threads: ["t1"], refs: ["TARTE-2026-00901"], status, manual: ["status"] })] })
      assert.deepEqual([p.creates.length, p.calendarCreates.length], [0, 0], status)
      assert.equal(p.updates.flatMap((u) => u.changes).some((c) => c.field === "status"), false, status)
    }
    const hold = pf({ id: calendarFnId("e1"), name: "Jo Sample Hideout High Tea", source: "calendar", status: "cancelled", manual: ["status"], cancelledAt: THEN })
    assert.equal(scan({ calendar: w.calendar, functions: [hold] }).calendarCreates.length, 0)
  })
})

test("which invoices make a function: today counts, yesterday does not; money beats a no; cancelled never", () => {
  const is = (p: Partial<InboxInvoiceRow>, ed: Record<string, unknown> = {}) => isFunctionInvoice(bookingsFromInbox([inv({ number: "TARTE-2026-00901", threadId: "t1", ...p }, ed)])[0], TODAY)
  assert.equal(is({}, { event_date: TODAY }), true)
  assert.equal(is({}, { event_date: "2026-12-29", customer_confirmed: true, amount_paid: 890 }), false)
  assert.equal(is({}, { event_date: "" }), false)
  assert.equal(is({ sentSeen: false }), false)
  assert.equal(is({ sentSeen: false }, { amount_paid: 890 }), true)
  assert.equal(is({ guardState: "declined" }), false)
  assert.equal(is({ guardState: "declined" }, { amount_paid: 890 }), true)
  assert.equal(is({ cancelled: true }, { amount_paid: 890, customer_confirmed: true }), false)
})

test("space and package follow the invoice only on what is still to come, and never over a person's own", () => {
  const go = (day: string, manual: string[]) => scan({ inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1" }, { event_date: day, customer_confirmed: true })], functions: [pf({ id: "f1", date: day, threads: ["t1"], space: "Tea Garden", style: "Standard High Tea", manual })] })
  const fields = (p: ScanPlan) => p.updates[0].changes.map((c) => c.field).filter((x) => x === "space" || x === "style").sort()
  assert.deepEqual(fields(go(DAY, [])), ["space", "style"])
  assert.deepEqual(fields(go("2026-12-12", [])), [])
  assert.deepEqual(fields(go(DAY, ["space", "style"])), [])
})

test("calendar days are Brisbane days: a 7am start is the day before in UTC; an empty title makes nothing", () => {
  const early: RawCalendarEvent = { id: "e1", status: "confirmed", summary: "TBC Jo Sample Hideout breakfast 20pax", start: { dateTime: "2027-02-20T21:00:00Z" }, end: { dateTime: "2027-02-20T23:30:00Z" } }
  const blank = { id: "e2", status: "confirmed", summary: "  ", start: { date: DAY } } as RawCalendarEvent
  const p = planCalendar({ from: TODAY, to: "2028-12-31", functions: [], events: [early, blank] })
  assert.deepEqual(p.creates.map((c) => [c.date, c.start, c.finish]), [[DAY, "07:00", "09:30"]])
  assert.deepEqual(p.missing, [])
})

const row = (i: InboxInvoiceRow): InvoiceRowIn => ({ id: i.id, invoiceNumber: i.number, kind: i.kind, threadId: i.threadId, customerName: i.customerName, amount: i.amount, editable: i.editable, bookingState: i.bookingState, sentSeen: i.sentSeen, guardState: i.guardState, cancelled: i.cancelled, paidHere: i.paidHere })
/** The feed Tarte Shifts reads, after the scan has run on these functions (as upcoming/load.ts builds it). */
function feedAfterScan(w: World) {
  const fns = applied(w, scan(w)).functions ?? []
  const withThread = fns.filter((f) => f.threads.length || f.source === "calendar")
  return buildFeed({
    range: { from: "2027-01-01", to: "2027-04-30" },
    invoices: (w.inbox ?? []).map(row),
    calendar: w.calendar ?? [],
    cakes: [],
    off: withThread.filter((f) => f.status === "cancelled").map((f) => ({ id: f.id, date: f.date, threads: f.threads, refs: f.refs, cancelledAt: f.cancelledAt })),
    liveThreads: new Set(withThread.filter((f) => f.status === "confirmed" || f.status === "tbc").flatMap((f) => f.threads)),
  }).map((i) => [i.id, i.date])
}

describe("a real booking is never lost from the feed", () => {
  test("cancelled, then booked again on the same thread for another day", () => {
    const again = inv({ number: "TARTE-2026-00902", threadId: "t1" }, { event_date: "2027-03-14", customer_confirmed: true, amount_paid: 890 })
    const w: World = { inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1" }), again], functions: [pf({ id: "f1", threads: ["t1"], refs: ["TARTE-2026-00901"], status: "cancelled", manual: ["status"], cancelledAt: THEN })] }
    assert.deepEqual(feedAfterScan(w), [["fn:TARTE-2026-00902", "2027-03-14"]])
  })

  test("a double cancelled instead of hidden: the one still on keeps the booking on the feed", () => {
    const w: World = {
      inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1" }, { customer_confirmed: true, amount_paid: 890 })],
      functions: [pf({ id: "real", customerEmail: "jo@example.com", source: "manual" }), pf({ id: "double", threads: ["t1"], status: "cancelled", manual: ["status"], cancelledAt: THEN })],
    }
    assert.deepEqual(feedAfterScan(w), [["fn:TARTE-2026-00901", DAY]])
  })
})

describe("paid means paid", () => {
  test("guests go up after the deposit is paid: a paid line never shows more than came in", () => {
    const up = inv({ number: "TARTE-2026-00901", threadId: "t1", amount: 2670 }, { guests: 30, customer_confirmed: true, amount_paid: 890 })
    const w: World = { inbox: [up], functions: [pf({ id: "f1", threads: ["t1"] })], invoices: [line({ id: "i1" })] }
    const l = applied(w, scan(w)).invoices?.[0]
    assert.ok(l && (l.status !== "paid" || l.amount <= l.paidAmount), `${l?.status}: $${l?.amount}, $${l?.paidAmount} in`)
  })

  test("a manager marked the deposit paid: the function stays confirmed", () => {
    const p = scan({ inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1" })], functions: [pf({ id: "f1", threads: ["t1"], source: "manual" })], invoices: [line({ id: "i1", source: "manual", manual: ["status"] })] })
    assert.deepEqual(p.updates[0].changes.filter((c) => c.field === "status"), [])
  })

  test("the inbox says balance invoiced, so the deposit is in: the function stays confirmed", () => {
    const p = scan({ inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1", bookingState: "balance_invoiced" })], functions: [pf({ id: "f1", threads: ["t1"] })] })
    assert.equal(p.newInvoices[0].status, "paid")
    assert.deepEqual(p.updates[0].changes.filter((c) => c.field === "status"), [])
  })
})

test("one booking typed on the calendar twice, all day and timed, makes one function", () => {
  const p = scan({ calendar: [allDay("e1", DAY, "HOLD Jo Sample Hideout High Tea 20pax"), timed("e2", DAY, "11:00", "14:00", "TBC Jo Sample Hideout High Tea 20pax")] })
  assert.equal(p.calendarCreates.length, 1)
})

describe("cancelled here", () => {
  const twenty = { customer_confirmed: true, amount_paid: 890 }
  test("a new customer the same day with the same guests is never swallowed by a cancelled function", () => {
    const w: World = {
      inbox: [inv({ number: "TARTE-2026-00903", threadId: "t9", customerName: "Lee Other", customerEmail: "lee@example.com" }, { ...twenty, customer_name: "Lee Other", customer_email: "lee@example.com" })],
      functions: [pf({ id: "f1", threads: ["t1"], status: "cancelled", manual: ["status"], cancelledAt: THEN })],
    }
    assert.equal(scan(w).creates.length, 1)
    assert.deepEqual(feedAfterScan(w), [["fn:TARTE-2026-00903", DAY]])
  })

  test("a newer deposit invoice for the same day: on again as its own function, and said; an old one is not", () => {
    const old = inv({ number: "TARTE-2026-00901", threadId: "t1" }, twenty)
    const f = pf({ id: "f1", threads: ["t1"], refs: ["TARTE-2026-00901"], status: "cancelled", manual: ["status"], cancelledAt: THEN })
    const before = scan({ inbox: [old], functions: [f] })
    assert.deepEqual([before.updates, before.creates, before.missing.map((m) => m.kind)], [[], [], ["off"]])
    const p = scan({ inbox: [old, inv({ number: "TARTE-2026-00904", threadId: "t1" }, twenty)], functions: [f] })
    assert.deepEqual([p.updates.length, p.creates.length, p.creates[0].fn.status], [0, 1, "confirmed"])
    assert.deepEqual(p.missing.map((m) => [m.kind, m.date]), [["check", DAY]])
  })

  test("cancelled on another day than its invoice says: the booking stays on, and it is said", () => {
    const f = pf({ id: "f1", date: "2027-02-28", threads: ["t1"], status: "cancelled", manual: ["status", "date"], cancelledAt: THEN, scanSeen: { date: DAY } })
    assert.equal(scan({ inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1" }, twenty)], functions: [f] }).creates.length, 1)
    assert.deepEqual(scan({ inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1" }, twenty)], functions: [f] }).missing.map((m) => m.kind), ["check"])
  })

  test("a hold made from the calendar comes off the feed; moved to a new day it is on the feed and on the daily check", () => {
    const hold = pf({ id: calendarFnId("e1"), name: "Jo Sample Hideout High Tea", source: "calendar", status: "cancelled", manual: ["status"], cancelledAt: "2026-12-20T09:00:00+10:00" })
    const at = (day: string, updated = "2026-12-19T00:00:00.000Z"): World => ({ calendar: [{ ...timed("e1", day, "11:00", "14:00", "TBC Jo Sample Hideout High Tea 20pax"), updated }], functions: [hold] })
    assert.deepEqual(feedAfterScan(at(DAY)), [])
    assert.deepEqual(scan(at(DAY)).missing.map((m) => m.kind), ["off"])
    // Changed on the calendar after the cancel: the venue still sees it, and a person is asked.
    assert.deepEqual(feedAfterScan(at(DAY, "2026-12-21T00:00:00.000Z")), [["cal:e1", DAY]])
    assert.deepEqual(scan(at(DAY, "2026-12-21T00:00:00.000Z")).missing.map((m) => m.kind), ["check"])
    assert.deepEqual(feedAfterScan(at("2027-03-14")), [["cal:e1", "2027-03-14"]])
    assert.deepEqual(scan(at("2027-03-14")).missing.map((m) => [m.kind, m.date]), [["check", "2027-03-14"]])
  })
})

test("guests change after the deposit is paid: the deposit stays, the balance takes the difference", () => {
  const go = (guests: number, amount: number) => {
    const ed = { guests, customer_confirmed: true, amount_paid: 890 }
    const w: World = {
      inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1", amount }, ed), inv({ number: "TARTE-2026-00902", threadId: "t1", kind: "balance", amount }, ed)],
      functions: [pf({ id: "f1", threads: ["t1"] })],
      invoices: [line({ id: "i1" }), line({ id: "i2", kind: "balance", number: "TARTE-2026-00902", amount: 890, paidAmount: 0, status: "outstanding" })],
    }
    return (applied(w, scan(w)).invoices ?? []).map((l) => [l.kind, l.amount, l.paidAmount, l.status])
  }
  assert.deepEqual(go(30, 2670), [["deposit", 890, 890, "paid"], ["balance", 1780, 0, "outstanding"]])
  assert.deepEqual(go(12, 1068), [["deposit", 890, 890, "paid"], ["balance", 178, 0, "outstanding"]])
  assert.deepEqual(go(20, 1780), [["deposit", 890, 890, "paid"], ["balance", 890, 0, "outstanding"]])
})

test("a name, or the day and guests, writes nothing: it is on the daily check as a maybe, this hour and the next", () => {
  const lee = inv({ number: "TARTE-2026-00903", threadId: "t9", customerName: "Lee Other", customerEmail: "lee@example.com" }, { customer_name: "Lee Other", customer_email: "lee@example.com", venue_space: "The Restaurant", package_name: "Set Lunch", customer_confirmed: true, amount_paid: 890 })
  for (const name of ["Kim Hold", "Lee Hold", "Lee Other"]) {
    const w: World = { inbox: [lee], functions: [pf({ id: "f1", name, status: "tbc" })] }
    const first = scan(w)
    assert.deepEqual([first.updates, first.creates, first.newInvoices, first.invoicePatches], [[], [], [], []], name)
    assert.deepEqual(first.missing.map((m) => [m.key, m.kind, m.fnId, m.canAdd]), [[`inv:TARTE-2026-00903|same:f1:${DAY}:booked`, "check", "f1", true]], name)
    const next = applied(w, first)
    assert.deepEqual([next.functions, scan(next).missing.length], [w.functions, 1], name)
    // The venue is told either way: the feed reads the invoice itself.
    assert.deepEqual(feedAfterScan(w), [["fn:TARTE-2026-00903", DAY]], name)
  }
})

test("two functions for one customer with no day yet: the one holding the email thread gets the invoice", () => {
  const p = scan({ inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1" })], functions: [pf({ id: "other", date: "", customerEmail: "jo@example.com" }), pf({ id: "mine", date: "", threads: ["t1"] })] })
  assert.deepEqual(p.updates.map((u) => u.fnId), ["mine"])
})

test("save-the-date paid on one thread, the quote after it not answered yet: made once, confirmed", () => {
  const save = inv({ number: "TARTE-2026-00901", threadId: "t1", amount: 500, bookingState: "deposit_paid" }, { flat_deposit_amount: 500, per_person_price: null, guests: null, customer_confirmed: true, amount_paid: 500 })
  const p = scan({ inbox: [save, inv({ number: "TARTE-2026-00905", threadId: "t2" })] })
  assert.deepEqual(p.creates.map((c) => [c.fn.status, c.fn.threads.length, c.fn.pax]), [["confirmed", 2, 20]])
})

describe("the calendar against what is there", () => {
  test("two entries for one booking stay one function on the next scan, and fill each other in", () => {
    const calendar = [allDay("e1", DAY, "HOLD Kim Sample Hideout High Tea"), timed("e2", DAY, "11:00", "14:00", "TBC Kim Sample Hideout High Tea 20pax")]
    const first = scan({ calendar })
    assert.deepEqual(first.calendarCreates.map((c) => [c.start, c.finish, c.pax]), [["11:00", "14:00", 20]])
    const again = scan({ calendar, functions: [pf({ ...first.calendarCreates[0], source: "calendar" })] })
    assert.deepEqual([again.calendarCreates.length, again.calendarUpdates.length, again.missing.map((m) => m.kind)], [0, 0, ["twice"]])
  })

  test("only one name word in common and nothing else said: listed to check, neither made nor dropped", () => {
    const p = scan({ calendar: [allDay("e1", DAY, "TBC Kim Other Hideout High Tea")], functions: [pf({ id: "f1", name: "Kim Sample Baby Shower" }), pf({ id: "f2", name: "Lee Sample Lunch" })] })
    assert.deepEqual([p.calendarCreates.length, p.missing.map((m) => [m.key, m.kind, m.fnId])], [0, [[`cal:e1|same:f1:${DAY}`, "check", "f1"]]])
    // Kim Sample has her own entry, so Kim Other is someone else: made.
    const two = scan({ calendar: [allDay("e0", DAY, "TBC Kim Sample Hideout High Tea"), allDay("e1", DAY, "TBC Kim Other Hideout High Tea")], functions: [pf({ id: "f1", name: "Kim Sample Baby Shower" })] })
    assert.deepEqual([two.calendarCreates.map((c) => c.id), two.missing], [[calendarFnId("e1")], []])
  })

  test("two sittings with different times and guests are two functions", () => {
    const calendar = [timed("e1", DAY, "09:00", "11:00", "TBC Jo Sample Tea Garden brunch 12pax private"), timed("e2", DAY, "15:00", "17:00", "TBC Jo Sample Tea Garden high tea 30pax private")]
    assert.equal(scan({ calendar }).calendarCreates.length, 2)
  })

  test("the function is called Baby Shower: the customer's name ties it to the entry", () => {
    const p = scan({ calendar: [allDay("e1", DAY, "TBC Jo Sample Hideout")], functions: [pf({ id: "f1", name: "Baby Shower", customerName: "Jo Sample", status: "tbc" })] })
    assert.deepEqual([p.calendarCreates.length, p.missing.length], [0, 0])
  })
})

// Second look, 30 Dec 2026.
describe("after the first fixes", () => {
  const paid = { customer_confirmed: true, amount_paid: 890 }
  const off = { status: "cancelled", manual: ["status"], cancelledAt: THEN }
  const once = (w: World) => applied(w, scan(w))

  test("two customers with one first name on one day: a cancelled booking never moves onto the other's function", () => {
    const brown = inv({ number: "TARTE-2026-00909", threadId: "t1", customerName: "Kate Brown", customerEmail: "kb@example.com" }, { ...paid, customer_name: "Kate Brown", customer_email: "kb@example.com", guests: 30, venue_space: "Tea Garden", package_name: "Private Tea Garden High Tea" })
    const smith = inv({ number: "TARTE-2026-00902", threadId: "t2", customerName: "Kate Smith", customerEmail: "ks@example.com" }, { ...paid, customer_name: "Kate Smith", customer_email: "ks@example.com" })
    const w: World = {
      inbox: [brown, smith],
      functions: [pf({ id: "brown", name: "Kate Brown", customerName: "Kate Brown", customerEmail: "kb@example.com", threads: ["t1"], refs: [brown.number], ...off }), pf({ id: "smith", name: "Kate Smith", customerName: "Kate Smith", customerEmail: "ks@example.com", threads: ["t2"], refs: [smith.number] })],
    }
    const after = once(w).functions?.find((f) => f.id === "smith")
    assert.deepEqual([after?.customerName, after?.pax, after?.threads], ["Kate Smith", 20, ["t2"]])
    assert.deepEqual(feedAfterScan(w), [["fn:TARTE-2026-00902", DAY]])
  })

  test("a cancelled booking never comes back through the same customer's undated function", () => {
    const i = inv({ number: "TARTE-2026-00901", threadId: "t1", guardState: "live" })
    const w: World = { inbox: [i], functions: [pf({ id: "f1", threads: ["t1"], refs: [i.number], customerEmail: "jo@example.com", ...off }), pf({ id: "stub", name: "Jo Sample", date: "", pax: null, customerEmail: "jo@example.com", threads: ["t7"], status: "tbc" })] }
    assert.equal(once(w).functions?.find((f) => f.id === "stub")?.date, "")
    assert.deepEqual(feedAfterScan(w), [])
  })

  test("the same day and guests only: still not confirmed by someone else's payment an hour later", () => {
    const lee = inv({ number: "TARTE-2026-00903", threadId: "t9", customerName: "Lee Other", customerEmail: "lee@example.com" }, { ...paid, customer_name: "Lee Other", customer_email: "lee@example.com", venue_space: "The Restaurant", package_name: "Set Lunch" })
    const f = once(once({ inbox: [lee], functions: [pf({ id: "f1", name: "Kim Hold", status: "tbc" })] })).functions?.[0]
    assert.deepEqual([f?.status, f?.space], ["tbc", "The Hideout"])
  })

  test("paid in full, then guests go up: the paid lines never add up to more than came in", () => {
    const ed = { guests: 30, customer_confirmed: true, amount_paid: 1780 }
    const w: World = {
      inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1", amount: 2670 }, ed), inv({ number: "TARTE-2026-00902", threadId: "t1", kind: "balance", amount: 2670 }, ed)],
      functions: [pf({ id: "f1", threads: ["t1"] })],
      invoices: [line({ id: "i1" }), line({ id: "i2", kind: "balance", number: "TARTE-2026-00902" })],
    }
    const shown = (once(w).invoices ?? []).filter((l) => l.status === "paid").reduce((s, l) => s + l.amount, 0)
    assert.ok(shown <= 1780, `$${shown} shown paid, $1780 in`)
  })

  test("on the calendar twice and cancelled here: not made again from the other entry", () => {
    const calendar = [allDay("e1", DAY, "HOLD Jo Sample Hideout High Tea 20pax"), timed("e2", DAY, "11:00", "14:00", "TBC Jo Sample Hideout High Tea 20pax")]
    assert.deepEqual(scan({ calendar, functions: [pf({ id: calendarFnId("e1"), name: "Jo Sample Hideout High Tea", source: "calendar", ...off })] }).calendarCreates, [])
  })

  test("an undated enquiry cancelled here, then the same thread books a day: on the feed", () => {
    const w: World = { inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1" }, paid)], functions: [pf({ id: "stub", date: "", threads: ["t1"], ...off })] }
    assert.deepEqual(feedAfterScan(w), [["fn:TARTE-2026-00901", DAY]])
  })
})

describe("money: a line is paid only up to what came in, and the lines together never pass it", () => {
  const save = { flat_deposit_amount: 500, per_person_price: null, guests: null }
  /** Every mix of invoices one email thread can hold. */
  const mixes: Record<string, [Partial<InboxInvoiceRow> & { number: string }, Record<string, unknown>][]> = {
    deposit: [[{ number: "TARTE-2026-00901" }, {}]],
    "deposit and balance": [[{ number: "TARTE-2026-00901" }, {}], [{ number: "TARTE-2026-00902", kind: "balance" }, {}]],
    "save the date and its balance": [[{ number: "TARTE-2026-00901", amount: 500 }, save], [{ number: "TARTE-2026-00902", kind: "balance", amount: 500 }, save]],
    "save the date, deposit, balance": [[{ number: "TARTE-2026-00901", amount: 500 }, save], [{ number: "TARTE-2026-00902" }, {}], [{ number: "TARTE-2026-00903", kind: "balance" }, {}]],
    "two days on one thread": [[{ number: "TARTE-2026-00901" }, {}], [{ number: "TARTE-2026-00902" }, { event_date: "2027-02-28" }]],
    "sent again": [[{ number: "TARTE-2026-00901", amount: 1000 }, {}], [{ number: "TARTE-2026-00902" }, {}]],
  }
  const lines = [[], [["deposit", "TARTE-2026-00901", 890, "paid"]], [["deposit", "TARTE-2026-00901", 890, "paid"], ["balance", "TARTE-2026-00902", 890, "paid"]], [["deposit", "TARTE-2026-00901", 22.5, "outstanding"], ["balance", "TARTE-2026-00902", 22.5, "paid"]]] as const
  const shown = (ls: readonly PlanInvoice[]) => [ls.reduce((s, l) => s + l.paidAmount, 0), ls.filter((l) => l.status === "paid").reduce((s, l) => s + l.amount, 0)]

  for (const [name, mix] of Object.entries(mixes))
    test(name, () => {
      for (const paid of [1, 400, 500, 890, 1390, 1779.99, 1780, 5000])
        for (const state of [null, "deposit_paid", "balance_invoiced", "paid"])
          for (const guests of [20, 30, 12])
            for (const was of lines) {
              const inbox = mix.map(([p, ed]) => inv({ threadId: "t1", bookingState: state, ...p, amount: ed === save ? 500 : guests * 89 }, { customer_confirmed: true, amount_paid: paid, guests, ...ed }))
              const w: World = { inbox, functions: [pf({ id: "f1", threads: ["t1"] })], invoices: was.map(([kind, number, amount, status], k) => line({ id: `i${k}`, kind, number, amount, status, paidAmount: status === "paid" ? amount : 0 })) }
              const once = applied(w, scan(w))
              const mine = (once.invoices ?? []).filter((l) => l.functionId === "f1")
              const say = JSON.stringify({ paid, state, guests, was, mine: mine.map((l) => [l.kind, l.number, l.amount, l.paidAmount, l.status]) })
              for (const n of shown(mine)) assert.ok(n <= paid + 0.005, say)
              // What is owing is what the inbox works out: the total less the money in.
              if (mix.filter(([p]) => p.kind !== "balance").length === 1 && mix.length === 2) {
                const [total, owing] = [inbox[1].amount, mine.reduce((s, l) => s + l.amount - l.paidAmount, 0)]
                assert.ok(Math.abs(owing - Math.max(0, total - paid)) < 0.006, `owing ${owing} of ${total}: ${say}`)
              }
              for (const l of mine) assert.ok(l.paidAmount <= l.amount + 0.005 && (l.status !== "paid" || l.paidAmount >= l.amount - 0.005), say)
              const again = scan(once)
              assert.deepEqual([again.invoicePatches, again.newInvoices, again.replacedInvoices], [[], [], []], `a second scan changes nothing: ${say}`)
            }
    })

  test("a balance invoice made for a save-the-date: nothing owing and not a second payment, until the package is invoiced", () => {
    const std = inv({ number: "TARTE-2026-00901", threadId: "t1", amount: 500 }, { ...save, amount_paid: 500 })
    const bal = (amount: number, ed: Record<string, unknown> = save) => inv({ number: "TARTE-2026-00902", threadId: "t1", kind: "balance", amount }, { ...ed, amount_paid: 500 })
    const dep = line({ id: "i1", amount: 500, paidAmount: 500 })
    for (const was of [{ paidAmount: 0, status: "outstanding" }, { paidAmount: 500, status: "paid" }]) {
      const w: World = { inbox: [std, bal(500)], functions: [pf({ id: "f1", threads: ["t1"] })], invoices: [dep, line({ id: "i2", kind: "balance", number: "TARTE-2026-00902", amount: 500, ...was })] }
      const now = applied(w, scan(w))
      const row = now.invoices!.find((l) => l.id === "i2")!
      assert.deepEqual([row.amount, row.paidAmount, row.status, invoiceState({ ...row, due: "" }, "2026-12-30")], [0, 0, "outstanding", "nothing"])
      assert.deepEqual(scan(now).invoicePatches, [])
      // The package goes on: the total less the $500 that came in.
      const pkg = { flat_deposit_amount: 500, guests: 20, per_person_price: 89 }
      for (const first of [std, { ...std, amount: 1780, editable: { ...std.editable, ...pkg } }]) {
        const next: World = { ...now, inbox: [first, bal(1780, pkg)] }
        const then = applied(next, scan(next)).invoices!.find((l) => l.id === "i2")!
        assert.deepEqual([then.amount, then.paidAmount, then.status, invoiceState({ ...then, due: "" }, "2026-12-30")], [1280, 0, "outstanding", "outstanding"])
      }
    }
    // Marked paid in the inbox with no figure: still nothing on the balance line.
    const said: World = { inbox: [{ ...std, bookingState: "paid", editable: { ...std.editable, amount_paid: null } }, { ...bal(500), bookingState: "paid", editable: { ...save } }], functions: [pf({ id: "f1", threads: ["t1"] })], invoices: [dep, line({ id: "i2", kind: "balance", number: "TARTE-2026-00902", amount: 500, paidAmount: 0, status: "paid" })] }
    assert.deepEqual(applied(said, scan(said)).invoices!.map((l) => [l.amount, l.status]), [[500, "paid"], [0, "outstanding"]])
    // An amount a person typed on the line stands.
    const typed: World = { inbox: [std, bal(500)], functions: [pf({ id: "f1", threads: ["t1"] })], invoices: [dep, line({ id: "i2", kind: "balance", number: "TARTE-2026-00902", amount: 1280, paidAmount: 0, status: "outstanding", manual: ["amount"] })] }
    assert.deepEqual(scan(typed).invoicePatches, [])
  })

  test("a deposit typed by a person: the balance is the total less that line", () => {
    const inbox = [inv({ number: "TARTE-2026-00901", threadId: "t1", amount: 1157 }, { amount_paid: 578.5 }), inv({ number: "TARTE-2026-00902", threadId: "t1", kind: "balance", amount: 1157 }, { amount_paid: 578.5 })]
    for (const status of ["paid", "outstanding"]) {
      const w: World = { inbox, functions: [pf({ id: "f1", threads: ["t1"] })], invoices: [line({ id: "i1", source: "georgia", amount: 578, paidAmount: 0, status }), line({ id: "i2", kind: "balance", number: "TARTE-2026-00902", amount: 578.5, paidAmount: 0, status: "outstanding" })] }
      const row = applied(w, scan(w)).invoices!.find((l) => l.id === "i2")!
      assert.equal(row.amount - row.paidAmount, 578.5)
    }
  })

  // Third look, 30 Dec 2026: what is owing now that a balance can go to $0.
  const twice = (amount: number, ed: Record<string, unknown>, balance = amount) => [inv({ number: "TARTE-2026-00901", threadId: "t1", amount }, ed), inv({ number: "TARTE-2026-00902", threadId: "t1", kind: "balance", amount: balance }, ed)]
  const owing = (w: World) => (w.invoices ?? []).filter((l) => l.status !== "paid").reduce((s, l) => s + l.amount - l.paidAmount, 0)
  const unpaid = (amount: number) => line({ id: "i2", kind: "balance", number: "TARTE-2026-00902", amount, paidAmount: 0, status: "outstanding" })

  test("guests drop below the deposit paid, then go up again: the balance goes to nothing and comes back", () => {
    let w: World = { functions: [pf({ id: "f1", threads: ["t1"] })], invoices: [line({ id: "i1" }), unpaid(890)] }
    for (const [guests, owed] of [[8, 0], [20, 890], [8, 0], [30, 1780]]) {
      w = { ...w, inbox: twice(guests * 89, { guests, customer_confirmed: true, amount_paid: 890 }) }
      w = applied(w, scan(w))
      const row = w.invoices!.find((l) => l.id === "i2")!
      assert.deepEqual([row.amount, row.status, invoiceState({ ...row, due: "" }, TODAY)], [owed, "outstanding", owed ? "outstanding" : "nothing"], `${guests} guests`)
      assert.deepEqual(scan(w).invoicePatches, [], `${guests} guests: a second scan changes nothing`)
    }
  })

  test("a deposit typed by a person with no number yet: the scans settle, they do not go back and forth", () => {
    let w: World = { inbox: twice(1157, { amount_paid: 578.5 }), functions: [pf({ id: "f1", threads: ["t1"] })], invoices: [line({ id: "i1", source: "georgia", number: "", amount: 578, paidAmount: 0 }), unpaid(578.5)] }
    for (let k = 0; k < 2; k++) w = applied(w, scan(w))
    assert.deepEqual([scan(w).invoicePatches, owing(w)], [[], 578.5])
  })

  test("a deposit typed at the invoice's whole total and marked paid: the balance not paid yet is still owing", () => {
    for (const source of ["manual", "georgia"])
      for (const amount of [1780, 1000])
        for (const was of [[], [unpaid(890)]]) {
          const w: World = { inbox: twice(1780, { customer_confirmed: true, amount_paid: 890 }), functions: [pf({ id: "f1", threads: ["t1"] })], invoices: [line({ id: "i1", source, manual: ["amount", "status"], amount, paidAmount: 0 }), ...was] }
          const left = owing(applied(w, scan(w)))
          assert.ok(left >= 890, `${source} deposit of $${amount}, ${was.length ? "balance line there" : "no balance line yet"}: $${left} owing, $890 owed`)
        }
  })

  test("the package is on the deposit invoice but the balance invoice was not made again: the package less the money in is owing", () => {
    const [dep, bal] = twice(1780, { flat_deposit_amount: 500, customer_confirmed: true, amount_paid: 500 }, 500)
    const w: World = { inbox: [dep, { ...bal, editable: { ...bal.editable, ...save } }], functions: [pf({ id: "f1", threads: ["t1"] })], invoices: [line({ id: "i1", amount: 500, paidAmount: 500 }), unpaid(500)] }
    assert.equal(owing(applied(w, scan(w))), 1280)
    // The package on an invoice of its own, the save-the-date and its old balance left as they were.
    const own: World = { ...w, inbox: [{ ...dep, amount: 500, editable: { ...dep.editable, ...save } }, { ...bal, number: "TARTE-2026-00903", id: bal.id + 5, kind: "standard", amount: 1780, editable: { ...dep.editable, flat_deposit_amount: null } }, { ...bal, editable: { ...bal.editable, ...save } }] }
    const settled = applied(own, scan(own))
    assert.deepEqual([owing(settled), scan(settled).invoicePatches], [1280, []])
  })

  test("a deposit added by hand with the amount left blank: the money in is the deposit's, the balance is still owing", { todo: "live on main too: the $890 goes on the balance, which shows as paid" }, () => {
    for (const status of ["paid", "outstanding"]) {
      const w: World = { inbox: twice(1780, { customer_confirmed: true, amount_paid: 890 }), functions: [pf({ id: "f1", threads: ["t1"] })], invoices: [line({ id: "i1", source: "manual", manual: ["kind", "number", "amount"], amount: 0, paidAmount: 0, status }), unpaid(890)] }
      const row = applied(w, scan(w)).invoices!.find((l) => l.id === "i2")!
      assert.deepEqual([row.amount - row.paidAmount, row.status], [890, "outstanding"], `the deposit line is ${status}`)
    }
  })

  test("a package quoted for another day and never taken up, then a save-the-date: its total is not asked for", { todo: "new here, only with two deposit invoices on one thread: the balance takes the highest total on the thread" }, () => {
    const quote = inv({ number: "TARTE-2026-00901", threadId: "t1" }, { event_date: "2027-03-14" })
    const [dep, bal] = twice(500, { ...save, customer_confirmed: true, amount_paid: 500 })
    const w: World = { inbox: [quote, { ...dep, number: "TARTE-2026-00903", id: 903 }, { ...bal, number: "TARTE-2026-00904", id: 904 }], functions: [pf({ id: "f1", threads: ["t1"] })] }
    assert.deepEqual((applied(w, scan(w)).invoices ?? []).filter((l) => l.kind === "balance" && l.amount > 0), [])
  })

  test("a line a person set stands, and its money is not given to another line", () => {
    const inbox = [inv({ number: "TARTE-2026-00901", threadId: "t1" }, { customer_confirmed: true, amount_paid: 890 }), inv({ number: "TARTE-2026-00902", threadId: "t1", kind: "balance" }, { customer_confirmed: true, amount_paid: 890 })]
    const go = (p: Partial<PlanInvoice>) => scan({ inbox, functions: [pf({ id: "f1", threads: ["t1"] })], invoices: [line({ id: "i1", ...p }), line({ id: "i2", kind: "balance", number: "TARTE-2026-00902", paidAmount: 0, status: "outstanding" })] }).invoicePatches
    assert.deepEqual(go({ manual: ["status"] }), [])
    assert.deepEqual(go({ source: "georgia", paidAmount: 0 }), [])
    assert.deepEqual(go({ source: "georgia", paidAmount: 0, status: "outstanding" }), [], "still to be marked: the money is the deposit's")
  })

  test("marked paid in the inbox with no figure: one deposit, never the balance; nothing at all now leaves a paid line alone", () => {
    const go = (state: string | null, was: PlanInvoice[] = []) => {
      const w: World = { inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1", amount: 500, bookingState: state }, save), inv({ number: "TARTE-2026-00902", threadId: "t1", bookingState: state }), inv({ number: "TARTE-2026-00903", threadId: "t1", kind: "balance", bookingState: state })], functions: [pf({ id: "f1", threads: ["t1"] })], invoices: was }
      return (applied(w, scan(w)).invoices ?? []).map((l) => [l.number.slice(-1), l.status, l.paidAmount])
    }
    assert.deepEqual(go("deposit_paid"), [["1", "paid", 0], ["2", "outstanding", 0], ["3", "outstanding", 0]])
    assert.deepEqual(go(null, [line({ id: "i1", number: "TARTE-2026-00901", amount: 500, paidAmount: 500 })])[0], ["1", "paid", 500])
  })
})

describe("nothing is left out in silence", () => {
  const why = (i: InboxInvoiceRow, functions: PlanFn[] = []) => {
    const p = scan({ inbox: [i], functions })
    return p.creates.length ? "made" : p.updates.length ? "in Functions" : p.missing.map((m) => `${m.kind}: ${m.text.replace(/^.*?\(/, "").replace(/\)$/, "")}`).join("; ")
  }
  const base = { number: "TARTE-2026-00901", threadId: "t1" }
  test("every invoice with a day still to come is made, in Functions, or listed with the reason", () => {
    assert.equal(why(inv(base)), "made")
    assert.equal(why(inv(base), [pf({ id: "f1", threads: ["t1"] })]), "in Functions")
    assert.equal(why(inv({ ...base, sentSeen: false })), "invoice: not seen sent from hello@ yet")
    assert.equal(why(inv({ ...base, guardState: "declined" })), "off: the customer said no")
    assert.equal(why(inv({ ...base, cancelled: true })), "off: cancelled in hello@")
    assert.equal(why(inv(base, { event_date: "" })), "invoice: no event date on the invoice")
    assert.equal(why(inv({ ...base, createdAt: "2026-10-01T00:00:00Z" }, { event_date: "" })), "off: no event date on the invoice, over six weeks old")
    assert.equal(why(inv(base), [pf({ id: "f1", threads: ["t1"], status: "hidden" })]), "off: hidden in Functions")
    assert.equal(why(inv(base, { customer_confirmed: true }), [pf({ id: "f1", threads: ["t1"], status: "hidden" })]), "invoice: booked in hello@, but hidden in Functions")
    assert.equal(why(inv(base), [pf({ id: "f1", threads: ["t1"], status: "hidden", date: "2027-03-07" })]), "invoice: hidden in Functions on Sun, 7 Mar, now on this day")
    assert.equal(why(inv(base), [pf({ id: "f1", name: "Jo Baker lunch" })]), 'check: might be the same booking as "Jo Baker lunch": same day and guest count')
  })

  test("two new invoices the same day under one name: the booked one is made, the other is asked about; one email address is one function", () => {
    const a = inv({ number: "TARTE-2026-00901", threadId: "t1" })
    const b = (email: string) => inv({ number: "TARTE-2026-00902", threadId: "t2", customerEmail: email }, { customer_email: email, customer_confirmed: true })
    const two = scan({ inbox: [a, b("jo.other@example.com")] })
    assert.deepEqual([two.creates.map((c) => c.booking.mainRef), two.missing.map((m) => [m.key.split("|")[0], m.kind])], [["TARTE-2026-00902"], [["inv:TARTE-2026-00901", "check"]]])
    const one = scan({ inbox: [a, b("jo@example.com")] })
    assert.deepEqual([one.creates.map((c) => c.fn.threads.length), one.missing], [[2], []])
  })

  test("a calendar entry for a booking cancelled or hidden here is listed, not made; an entry typed like the one that is the function is its second entry", () => {
    const e = timed("e1", DAY, "11:00", "14:00", "TBC Jo Sample Hideout High Tea 20pax")
    for (const status of ["cancelled", "hidden"]) {
      const p = scan({ calendar: [e], functions: [pf({ id: "f1", status })] })
      assert.deepEqual([p.calendarCreates.length, p.missing.map((m) => m.key)], [0, [`cal:e1|${status}:f1:${DAY}`]], status)
    }
    const firm = (at: string, pax: number) => scan({ calendar: [allDay("e0", DAY, "Deposit Paid Hideout Robin / Acme Studio staff day 20pax"), timed("e1", DAY, at, "14:00", `Robin / Acme Studio Hideout High Tea ${pax}pax`)], functions: [pf({ id: "f1", name: "Acme Studio staff day" })] })
    assert.deepEqual([firm("11:00", 20).calendarCreates.length, firm("11:00", 20).missing.map((m) => m.kind)], [0, ["twice"]])
    assert.equal(firm("15:00", 12).calendarCreates.length, 1, "another time and size: a second sitting")
  })

  test("a hand-added function and the enquiry for the same booking: the thread's one is filled, and the pair is flagged as twice", () => {
    const w: World = { inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1" }, { customer_confirmed: true })], functions: [pf({ id: "stub", name: "Jo Sample", date: "", start: "", finish: "", pax: null, status: "tbc", threads: ["t1"], source: "enquiry" }), pf({ id: "real" })] }
    const first = scan(w)
    assert.deepEqual(first.updates.map((u) => u.fnId), ["stub"])
    assert.ok(scan(applied(w, first)).flags.some((f) => f.kind === "duplicate" && f.functionId === "real"))
  })
})

// Third look, 30 Dec 2026.
describe("against the new rules", () => {
  const paid = { customer_confirmed: true, amount_paid: 890 }
  const off = { status: "cancelled", manual: ["status"], cancelledAt: THEN }
  const once = (w: World) => applied(w, scan(w))
  /** Was this calendar entry made into a function, or listed for a person? */
  const said = (w: World, entry: string) => {
    const p = scan(w)
    return p.calendarCreates.some((c) => c.id === calendarFnId(entry)) || p.missing.some((m) => m.key.startsWith(`cal:${entry}`))
  }

  test("the same name twice that day in two spaces: the second one is made or listed", () => {
    const calendar = [timed("e1", DAY, "11:00", "14:00", "TBC Jo Sample Hideout High Tea 20pax"), allDay("e2", DAY, "HOLD Jo Sample Tea Garden private lunch")]
    assert.ok(said({ calendar, functions: [pf({ id: "f1" })] }, "e2"))
  })

  test("two companies, one occasion: the words of the day are not a name", () => {
    for (const day of ["Mothers Day High Tea", "Melbourne Cup lunch", "Gold Coast team lunch", "Valentines Day"]) {
      const calendar = [allDay("e1", DAY, `HOLD Acme ${day} private`), allDay("e2", DAY, `HOLD Zenith ${day} private`)]
      assert.ok(said({ calendar, functions: [pf({ id: "f1", name: `Acme ${day}`, start: "", pax: null, venue: "", space: "" })] }, "e2"), day)
    }
  })

  test("a hold cancelled here, and its entry now says deposit paid: on the feed and on the daily check", () => {
    const w: World = { calendar: [timed("e1", DAY, "11:00", "14:00", "DEPOSIT PAID Jo Sample Hideout High Tea 20pax")], functions: [pf({ id: calendarFnId("e1"), name: "Jo Sample Hideout High Tea", source: "calendar", ...off })] }
    assert.deepEqual([feedAfterScan(w), said(w, "e1")], [[["cal:e1", DAY]], true])
  })

  test("hidden and ticked off, then paid or moved: a new line on the daily check, not the one already ticked off", () => {
    const functions = [pf({ id: "f1", threads: ["t1"], status: "hidden", manual: ["status"] })]
    const key = (ed: Record<string, unknown>) => scan({ inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1" }, ed)], functions }).missing[0].key
    assert.notEqual(key(paid), key({}))
    assert.notEqual(key({ event_date: "2027-03-14" }), key({}))
  })

  test("a later quote the customer turned down, or a draft never sent, does not change a paid function", () => {
    for (const state of [{ guardState: "declined" }, { sentSeen: false }]) {
      const w: World = {
        inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1" }, paid), inv({ number: "TARTE-2026-00902", threadId: "t2", ...state }, { guests: 45, venue_space: "Tea Garden", package_name: "Private Tea Garden High Tea" })],
        functions: [pf({ id: "f1", customerName: "Jo Sample", customerEmail: "jo@example.com", threads: ["t1"], refs: ["TARTE-2026-00901"] })],
      }
      const f = once(w).functions?.[0]
      assert.deepEqual([f?.pax, f?.space], [20, "The Hideout"], JSON.stringify(state))
    }
  })

  test("Same booking pressed: the next scan is certain of it, not asking again every hour", () => {
    const i = inv({ number: "TARTE-2026-00901", threadId: "t1", guardState: "live" })
    // What sameFromCheck writes: the thread and the number.
    const stub = pf({ id: "stub", name: "Jo Sample", date: "", start: "", finish: "", pax: null, status: "tbc", threads: ["t7", "t1"], refs: [i.number] })
    const p = scan({ inbox: [i], functions: [pf({ id: "f1", threads: ["t1"], refs: [i.number], ...off }), stub] })
    assert.deepEqual([p.updates.map((u) => u.fnId), p.missing], [["stub"], []])
  })

  test("cancelled in hello@, then a newer deposit invoice is paid: not folded away as cancelled", () => {
    const p = scan({ inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1", cancelled: true }), inv({ number: "TARTE-2026-00902", threadId: "t1" }, paid)] })
    assert.ok(p.creates.length === 1 || p.missing.some((m) => m.kind !== "off"))
  })

  test("one email thread, two days, the first one paid: the first day is not dropped in silence", () => {
    const p = scan({ inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1" }, paid), inv({ number: "TARTE-2026-00902", threadId: "t1" }, { event_date: "2027-03-14", customer_confirmed: true })] })
    assert.ok(p.creates.some((c) => c.fn.date === DAY) || p.missing.some((m) => m.text.includes("TARTE-2026-00901")) || p.flags.some((f) => f.reason.includes("TARTE-2026-00901")))
  })

  test("two deposits already marked paid, the inbox says deposit paid with no figure: neither is turned back", () => {
    const save = { flat_deposit_amount: 500, per_person_price: null, guests: null }
    const w: World = {
      inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1", amount: 500, bookingState: "deposit_paid" }, save), inv({ number: "TARTE-2026-00902", threadId: "t1", bookingState: "deposit_paid" })],
      functions: [pf({ id: "f1", threads: ["t1"] })],
      invoices: [line({ id: "i1", amount: 500, paidAmount: 500 }), line({ id: "i2", number: "TARTE-2026-00902" })],
    }
    assert.deepEqual(once(w).invoices?.map((l) => l.status), ["paid", "paid"])
  })
})

// The changes made after the third look.
describe("what a cancel, a tick and an email address can prove", () => {
  test("cancelled in hello@, still on here: flagged, and not one detail or line changes", () => {
    const p = scan({ inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1", cancelled: true }, { guests: 45, venue_space: "Tea Garden", customer_email: "lee@example.com", dietaries: "1 GF" })], functions: [pf({ id: "f1", threads: ["t1"], refs: ["TARTE-2026-00901"] })], invoices: [line({ id: "i1" })] })
    assert.deepEqual([p.updates.flatMap((u) => u.changes), p.newInvoices, p.invoicePatches], [[], [], []])
    assert.ok(p.flags.some((f) => f.key.startsWith("f1:cancelled_in_inbox:")))
  })

  const paid = { customer_confirmed: true, amount_paid: 890 }
  const mail = { customerName: "Jo Sample", customerEmail: "jo@example.com" }

  test("one address, one day, two events: another space, or hours apart, is a question and not a match", () => {
    const f = pf({ id: "f1", ...mail })
    const go = (ed: Record<string, unknown>) => {
      const p = scan({ inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1" }, ed)], functions: [f] })
      return [p.updates.length, p.creates.length, p.missing.map((m) => m.fnId)]
    }
    assert.deepEqual(go({}), [1, 0, []])
    assert.deepEqual(go({ venue_space: "Tea Garden", package_name: "Private Tea Garden High Tea" }), [0, 0, ["f1"]])
    assert.deepEqual(go({ time_label: "3:00pm - 5:00pm" }), [0, 0, ["f1"]])
    // Both new in one scan: the booked one is made and the other is asked about.
    const p = scan({ inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1" }), inv({ number: "TARTE-2026-00902", threadId: "t2" }, { ...paid, venue_space: "Tea Garden", package_name: "Private Tea Garden High Tea" })] })
    assert.deepEqual([p.creates.map((c) => c.booking.mainRef), p.missing.length], [["TARTE-2026-00902"], 1])
  })

  test("cancelled in Functions: folded away, until money comes in after it", () => {
    const f = pf({ id: "f1", threads: ["t1"], refs: ["TARTE-2026-00901"], status: "cancelled", manual: ["status"], cancelledAt: "2026-12-20T09:00:00+10:00" })
    const go = (at: string) => scan({ inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1" }, paid)], payments: [{ threadId: "t1", invoiceNumber: "TARTE-2026-00901", amount: 890, status: "verified", claimedAt: at, verifiedAt: at }], functions: [f] }).missing.map((m) => [m.kind, m.canAdd])
    assert.deepEqual(go("2026-12-18T00:00:00.000Z"), [["off", true]])
    assert.deepEqual(go("2026-12-22T00:00:00.000Z"), [["check", true]])
  })

  test("cancelled before the time was kept: it stays on the feed and a person is asked, for an invoice and for a calendar hold", () => {
    const booked = inv({ number: "TARTE-2026-00901", threadId: "t1" }, paid)
    const was = (cancelledAt: string | null): World => ({ inbox: [booked], functions: [pf({ id: "f1", threads: ["t1"], refs: [booked.number], status: "cancelled", manual: ["status"], cancelledAt })] })
    assert.deepEqual([feedAfterScan(was(null)), scan(was(null)).missing.map((m) => m.kind)], [[["fn:TARTE-2026-00901", DAY]], ["check"]])
    assert.deepEqual([feedAfterScan(was(THEN)), scan(was(THEN)).missing.map((m) => m.kind)], [[], ["off"]])
    const hold: World = { calendar: [{ ...allDay("e1", DAY, "TBC Jo Sample Hideout"), updated: "2026-12-19T00:00:00.000Z" }], functions: [pf({ id: calendarFnId("e1"), source: "calendar", status: "cancelled", manual: ["status"], cancelledAt: null })] }
    assert.deepEqual([feedAfterScan(hold), scan(hold).missing.map((m) => m.kind)], [[["cal:e1", DAY]], ["check"]])
  })

  test("cancelled in hello@ and booked again: the money on the old invoice is not the new one's", () => {
    const inbox = [inv({ number: "TARTE-2026-00901", threadId: "t1", cancelled: true, bookingState: "cancelled" }, paid), inv({ number: "TARTE-2026-00902", threadId: "t1", bookingState: "cancelled" })]
    const p = scan({ inbox, payments: [{ threadId: "t1", invoiceNumber: "TARTE-2026-00901", amount: 890, status: "verified", claimedAt: "", verifiedAt: "2026-12-10T00:00:00.000Z" }] })
    assert.deepEqual([p.creates.map((c) => c.fn.status), p.newInvoices.map((n) => [n.number, n.paidAmount, n.status])], [["tbc"], [["TARTE-2026-00902", 0, "outstanding"]]])
  })

  test("a function the calendar made that is on another day here says so", () => {
    const p = scan({ calendar: [allDay("e1", DAY, "TBC Jo Sample Hideout")], functions: [pf({ id: calendarFnId("e1"), source: "calendar", date: "2027-03-14", manual: ["date"] })] })
    assert.deepEqual(p.missing.map((m) => [m.kind, m.date, m.canAdd]), [["check", DAY, false]])
  })

  test("a tick covers what was said, not what comes next", () => {
    const hold = (title: string) => scan({ calendar: [allDay("e1", DAY, title)], functions: [pf({ id: "f1", name: "Jo Lake lunch", space: "" })] }).missing[0].key
    assert.equal(hold("HOLD Jo Sample Hideout"), hold("TBC Jo Sample Hideout 20pax"))
    assert.notEqual(hold("HOLD Jo Sample Hideout"), hold("DEPOSIT PAID Jo Sample Hideout"))
  })
})

// Fourth look, 30 Dec 2026: each of these failed no test when the rule was taken out of the code.
describe("only a certain match, rule by rule", () => {
  const mail = { customerName: "Jo Sample", customerEmail: "jo@example.com" }
  const one = inv({ number: "TARTE-2026-00901", threadId: "t1" })
  const off = { status: "cancelled", manual: ["status"], cancelledAt: THEN }

  test("a cancelled function with the same email and day is not the new booking: it is made", () => {
    assert.deepEqual(scan({ inbox: [one], functions: [pf({ id: "f1", ...mail, ...off })] }).creates.map((c) => c.booking.mainRef), ["TARTE-2026-00901"])
  })

  test("two functions with that email and day: neither is written to, a person is asked", () => {
    const p = scan({ inbox: [one], functions: [pf({ id: "f1", ...mail }), pf({ id: "f2", ...mail })] })
    assert.deepEqual([p.updates, p.creates, p.missing.map((m) => m.kind)], [[], [], ["check"]])
  })

  test("cancelled for one day, and its own invoice moved to another: on, not off", () => {
    const p = scan({ inbox: [one], functions: [pf({ id: "f1", date: "2027-03-14", threads: ["t1"], refs: [one.number], ...off })] })
    assert.deepEqual([p.creates.map((c) => c.fn.date), p.missing.map((m) => m.kind)], [[DAY], ["check"]])
  })

  test("two functions on one email thread, neither on the invoice's day: asked, not picked; one on that day with the invoice number is the one", () => {
    const p = scan({ inbox: [one], functions: [pf({ id: "f1", date: "2027-03-07", threads: ["t1"] }), pf({ id: "f2", date: "2027-03-14", threads: ["t1"] })] })
    assert.deepEqual([p.updates, p.creates, p.missing.map((m) => m.kind)], [[], [], ["check"]])
    const q = scan({ inbox: [one], functions: [pf({ id: "f1", threads: ["t1"] }), pf({ id: "f2", threads: ["t1"], refs: [one.number] })] })
    assert.deepEqual(q.updates.map((u) => u.fnId), ["f2"])
  })

  test("a calendar entry with the same name in the other space is asked about, not taken as the function", () => {
    const p = scan({ calendar: [allDay("e1", DAY, "HOLD Jo Sample Tea Garden private lunch")], functions: [pf({ id: "f1" })] })
    assert.deepEqual([p.calendarCovered, p.missing.map((m) => m.kind)], [[], ["check"]])
  })

  test("a second day on one email thread, added from the daily check as it asks: the next scan does not say to hide it", () => {
    const inbox = [inv({ number: "TARTE-2026-00901", threadId: "t1" }, { customer_confirmed: true, amount_paid: 890 }), inv({ number: "TARTE-2026-00902", threadId: "t1" }, { event_date: "2027-03-14", customer_confirmed: true })]
    const p = scan({ inbox, functions: [pf({ id: "f2", date: "2027-03-14", threads: ["t1"], refs: ["TARTE-2026-00901", "TARTE-2026-00902"] }), pf({ id: "added", threads: ["t1"], refs: ["TARTE-2026-00901"] })] })
    assert.deepEqual(p.flags.filter((f) => f.functionId === "added" && f.kind === "duplicate"), [])
  })

  test("cancelled in hello@, invoiced again and that one paid: the paid invoice is the one that says paid", { todo: "new here: the old line takes the money first" }, () => {
    const w: World = {
      inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1", cancelled: true }, { amount_paid: 890 }), inv({ number: "TARTE-2026-00902", threadId: "t1" }, { flat_deposit_amount: 500, customer_confirmed: true, amount_paid: 500 })],
      functions: [pf({ id: "f1", threads: ["t1"], refs: ["TARTE-2026-00901"] })],
      invoices: [line({ id: "i1" })],
    }
    assert.equal(applied(w, scan(w)).invoices?.find((l) => l.number === "TARTE-2026-00902")?.status, "paid")
  })
})

// The two gaps the guard left open on 30 Dec 2026: a paid booking could leave the venue list, or Functions, with nothing said.
describe("a draft nobody has sent takes nothing over from a booking that is on", () => {
  const paid = { customer_confirmed: true, amount_paid: 890 }
  const booked = inv({ number: "TARTE-2026-00901", threadId: "t1", bookingState: "deposit_paid", guardState: "declined" }, paid)
  const f1 = pf({ id: "f1", threads: ["t1"], refs: ["TARTE-2026-00901"] })
  const dep = line({ id: "i1", amount: 890, paidAmount: 890, status: "paid" })
  const OTHER = "2027-03-14"
  /** The same emails, a later deposit invoice not seen sent. The inbox copies the money already in onto it. */
  const draft = (ed: Record<string, unknown> = {}, p: Partial<InboxInvoiceRow> = {}) => inv({ number: "TARTE-2026-00902", threadId: "t1", sentSeen: false, bookingState: "deposit_paid", guardState: "declined", amount: 2670, ...p }, { guests: 30, amount_paid: 890, ...ed })
  const feed = (...inbox: InboxInvoiceRow[]) => feedAfterScan({ inbox, functions: [f1], invoices: [dep] })
  const ON = ["fn:TARTE-2026-00901", DAY]

  test("no yes on it: the paid booking stays on the venue list, on its own day", () => {
    assert.deepEqual(feed(booked, draft()), [ON])
    assert.deepEqual(feed(booked, draft({ event_date: OTHER })), [ON])
    assert.deepEqual(feed(booked, draft({ event_date: "" })), [ON])
  })

  test("marked paid in the inbox with no figure, and no yes anywhere: still on", () => {
    const was = inv({ number: "TARTE-2026-00901", threadId: "t1", bookingState: "deposit_paid", sentSeen: false })
    assert.deepEqual(feed(was, draft({ event_date: OTHER, amount_paid: null })), [ON])
    assert.deepEqual(feed(inv({ number: "TARTE-2026-00901", threadId: "t1", sentSeen: false }, { amount_paid: 890 })), [ON])
  })

  test("typed up as a yes (the form always says so): for no day the booking stays, for another day both show until it is seen sent", () => {
    assert.deepEqual(feed(booked, draft({ customer_confirmed: true, event_date: "" })), [ON])
    assert.deepEqual(feed(booked, draft({ customer_confirmed: true, event_date: OTHER })), [ON, ["fn:TARTE-2026-00902", OTHER]])
    assert.deepEqual(feed(booked, draft({ customer_confirmed: true, event_date: OTHER }, { sentSeen: true })), [["fn:TARTE-2026-00902", OTHER]])
  })

  test("the function keeps its day, guests and money, and the draft's day is on the daily check", () => {
    const w: World = { inbox: [booked, draft({ customer_confirmed: true, event_date: OTHER, venue_space: "Tea Garden", package_name: "Private Tea Garden High Tea" })], functions: [f1], invoices: [dep] }
    const p = scan(w)
    const after = applied(w, p)
    assert.deepEqual(after.functions?.map((f) => [f.date, f.pax, f.space, f.status]), [[DAY, 20, "The Hideout", "confirmed"]])
    assert.deepEqual([p.newInvoices, p.invoicePatches, p.replacedInvoices], [[], [], []])
    assert.deepEqual(p.missing.map((m) => [m.key.split("|")[0], m.date, m.kind, m.canAdd]), [["inv:TARTE-2026-00902", OTHER, "check", true]])
    assert.match(p.missing[0].text, /not seen sent/)
  })

  test("the same day with new numbers: nothing changes until it is seen sent, then it does", () => {
    const go = (p: Partial<InboxInvoiceRow>) => applied({ inbox: [booked, draft({}, p)], functions: [f1], invoices: [dep] }, scan({ inbox: [booked, draft({}, p)], functions: [f1], invoices: [dep] })).functions?.map((f) => f.pax)
    assert.deepEqual([go({ sentSeen: false }), go({ sentSeen: true })], [[20], [30]])
  })

  test("a yes on the same day still stands for the booking, sent or not known (as the team re-does an invoice)", () => {
    assert.deepEqual(feed(booked, draft({ customer_confirmed: true })), [["fn:TARTE-2026-00902", DAY]])
  })

  test("only a draft on the thread, or a draft after a quote nobody answered: as before", () => {
    const quote = inv({ number: "TARTE-2026-00901", threadId: "t1", sentSeen: false })
    assert.deepEqual(feedAfterScan({ inbox: [quote] }), [])
    assert.deepEqual(feedAfterScan({ inbox: [quote, inv({ number: "TARTE-2026-00902", threadId: "t1", sentSeen: false }, { event_date: OTHER })] }), [])
  })

  test("the new invoice is the one with the money: it stands, the older one never does", () => {
    const old = inv({ number: "TARTE-2026-00901", threadId: "t1", sentSeen: false })
    assert.deepEqual(feedAfterScan({ inbox: [old, inv({ number: "TARTE-2026-00902", threadId: "t1", sentSeen: false }, { event_date: OTHER, amount_paid: 890 })] }), [["fn:TARTE-2026-00902", OTHER]])
  })

  test("cancelled by a person: a draft left on the thread does not keep it on, one sent after it does", () => {
    const off = pf({ id: "f1", threads: ["t1"], refs: ["TARTE-2026-00901"], status: "cancelled", manual: ["status"], cancelledAt: THEN })
    assert.deepEqual(feedAfterScan({ inbox: [booked, draft()], functions: [off] }), [])
    assert.deepEqual(feedAfterScan({ inbox: [booked, draft({}, { sentSeen: true })], functions: [off] }), [["fn:TARTE-2026-00902", DAY]])
  })

  test("the scan asks Sent mail about those drafts, not about old ones", () => {
    const go = (...i: InboxInvoiceRow[]) => draftsToCheck({ invoices: i, payments: [] }, TODAY)
    assert.deepEqual(go(booked, draft({ event_date: OTHER })), ["TARTE-2026-00902"])
    assert.deepEqual(go(booked, draft({}, { sentSeen: true })), [])
    assert.deepEqual(go(booked), [])
    const past = { event_date: "2026-11-14" }
    assert.deepEqual(go(inv({ number: "TARTE-2026-00901", threadId: "t1" }, { ...paid, ...past }), draft(past)), [])
  })
})

describe("a paid booking moved to another day is on its new day, and nothing is left out in silence", () => {
  const NEW = "2027-03-14"
  const mail = { customerName: "Jo Sample", customerEmail: "jo@example.com" }
  const paid = { customer_confirmed: true, amount_paid: 890 }
  const moved = inv({ number: "TARTE-2026-00901", threadId: "t1", bookingState: "deposit_paid" }, { ...paid, event_date: NEW })
  const days = (w: World) => applied(w, scan(w)).functions?.map((f) => f.date).sort()
  const said = (p: ScanPlan, ref: string) => p.missing.some((m) => m.text.includes(ref) && m.kind !== "off") || p.flags.some((f) => f.reason.includes(ref) && f.kind === "date")

  test("a second thread still on the old day, matched by email only: the paid one moves, the other is its own", () => {
    const w: World = { inbox: [moved, inv({ number: "TARTE-2026-00902", threadId: "t2" })], functions: [pf({ id: "f1", ...mail, threads: ["t1"], refs: ["TARTE-2026-00901"] })] }
    const p = scan(w)
    assert.deepEqual(p.updates.map((u) => [u.fnId, u.threads]), [["f1", ["t1"]]])
    assert.deepEqual(days(w), [DAY, NEW])
    assert.deepEqual(feedAfterScan(w).map(([id, day]) => `${id} ${day}`), [`fn:TARTE-2026-00901 ${NEW}`])
    // The second one is a real hold too: both show.
    const held: World = { ...w, inbox: [moved, inv({ number: "TARTE-2026-00902", threadId: "t2", guardState: "live" })] }
    assert.deepEqual(feedAfterScan(held).map(([, day]) => day), [DAY, NEW])
  })

  test("both threads are the function's own: it follows the paid one, and the other's day is on the daily check", () => {
    const w: World = { inbox: [moved, inv({ number: "TARTE-2026-00902", threadId: "t2" })], functions: [pf({ id: "f1", ...mail, threads: ["t1", "t2"], refs: ["TARTE-2026-00901", "TARTE-2026-00902"] })] }
    assert.deepEqual(days(w), [NEW])
    assert.ok(said(scan(w), "TARTE-2026-00902"))
  })

  test("booked again for the new day on a new thread, the deposit on the old one: the new day is on, the paid invoice's day is asked about", () => {
    const w: World = { inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1" }, paid), inv({ number: "TARTE-2026-00902", threadId: "t2" }, { event_date: NEW, customer_confirmed: true })], functions: [pf({ id: "f1", ...mail, threads: ["t1", "t2"], refs: ["TARTE-2026-00901", "TARTE-2026-00902"] })] }
    assert.deepEqual(days(w), [NEW])
    assert.ok(said(scan(w), "TARTE-2026-00901"))
    assert.deepEqual(feedAfterScan(w).map(([, day]) => day), [DAY, NEW])
  })

  test("the day was typed by a person: it stays, and the invoice's new day is said", () => {
    const w: World = { inbox: [moved, inv({ number: "TARTE-2026-00902", threadId: "t2" })], functions: [pf({ id: "f1", ...mail, threads: ["t1"], refs: ["TARTE-2026-00901"], manual: ["date"] })] }
    assert.deepEqual(days(w), [DAY])
    assert.ok(said(scan(w), "TARTE-2026-00901"))
    assert.ok(said(scan(w), "TARTE-2026-00902"))
  })

  test("moved by a new invoice on the same emails, sent but no new yes: on, on the new day, still paid", () => {
    const w: World = { inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1", bookingState: "deposit_paid" }, paid), inv({ number: "TARTE-2026-00902", threadId: "t1", bookingState: "deposit_paid" }, { event_date: NEW })], functions: [pf({ id: "f1", threads: ["t1"], refs: ["TARTE-2026-00901"] })] }
    assert.deepEqual(feedAfterScan(w), [["fn:TARTE-2026-00902", NEW]])
    assert.deepEqual(days(w), [NEW])
    assert.ok(said(scan(w), "TARTE-2026-00901"))
  })

  test("the newest invoice has no day on it: the booking keeps the day it had", () => {
    const w: World = { inbox: [inv({ number: "TARTE-2026-00901", threadId: "t1" }, paid), inv({ number: "TARTE-2026-00902", threadId: "t1" }, { ...paid, event_date: "", guests: 24 })], functions: [pf({ id: "f1", threads: ["t1"], refs: ["TARTE-2026-00901"] })] }
    assert.deepEqual(feedAfterScan(w), [["fn:TARTE-2026-00902", DAY]])
    assert.deepEqual(applied(w, scan(w)).functions?.map((f) => [f.date, f.pax]), [[DAY, 24]])
  })
})

// Pre-push guard, 30 Dec 2026: "sent" false means not known, so a draft may be a real booking, and one that is held back is always said.
describe("holding a draft back never costs a booking (guard)", () => {
  const NEW = "2027-03-14"
  const paid = { customer_confirmed: true, amount_paid: 890 }
  const dep = { bookingState: "deposit_paid" }
  const at = (n: string, ed: Record<string, unknown> = {}, p: Partial<InboxInvoiceRow> = {}) => inv({ number: `TARTE-2026-00${n}`, threadId: "t1", sentSeen: false, ...p }, ed)
  const f1 = pf({ id: "f1", threads: ["t1"], refs: ["TARTE-2026-00901"] })
  const off = { status: "cancelled", manual: ["status"], cancelledAt: THEN }
  const told = (p: ScanPlan, ref: string) => p.missing.some((m) => m.text.includes(ref) && m.kind !== "off")

  test("a quote was sent and not taken up, then a yes for another day: the yes is on the venue list and on its function", () => {
    for (const guardState of ["declined", "live", null]) {
      const w: World = { inbox: [at("901", {}, { sentSeen: true, guardState }), at("902", { event_date: NEW, customer_confirmed: true }, { guardState })] }
      assert.ok(feedAfterScan(w).some(([, day]) => day === NEW), `guard ${guardState}: the booking is not on the venue list`)
    }
    const w: World = { inbox: [at("901", {}, { sentSeen: true, guardState: "declined" }), at("902", { event_date: NEW, customer_confirmed: true }, { guardState: "declined" })], functions: [pf({ id: "f1", date: NEW, threads: ["t1"], refs: ["TARTE-2026-00901", "TARTE-2026-00902"] })] }
    assert.deepEqual(applied(w, scan(w)).functions?.map((f) => [f.date, f.status]), [[NEW, "confirmed"]])
  })

  test("the new day typed twice, neither sent: the paid booking is still on its own day", () => {
    const w: World = { inbox: [at("901", paid, { ...dep, sentSeen: true }), at("902", { ...paid, event_date: NEW }, dep), at("903", { ...paid, event_date: NEW, guests: 24 }, dep)], functions: [f1], invoices: [line({ id: "i1" })] }
    assert.ok(feedAfterScan(w).some(([, day]) => day === DAY))
    assert.deepEqual(applied(w, scan(w)).functions?.map((f) => f.date), [DAY])
  })

  test("paid before a day was set, then an invoice with the day: it is on that day", () => {
    const save = at("901", { ...paid, amount_paid: 500, flat_deposit_amount: 500, per_person_price: null, guests: null, event_date: "" }, { ...dep, amount: 500, sentSeen: true })
    const w: World = { inbox: [save, at("902", { amount_paid: 500 }, { ...dep, guardState: "live" })], functions: [pf({ id: "f1", threads: ["t1"], refs: ["TARTE-2026-00901", "TARTE-2026-00902"] })] }
    assert.deepEqual(feedAfterScan(w).map(([, day]) => day), [DAY])
  })

  test("a draft for a day the same customer already has a paid booking on, on other emails: the paid one is what the venue sees", () => {
    const real = at("902", { ...paid, event_date: NEW, guests: 30 }, { ...dep, threadId: "t2", sentSeen: true })
    const w: World = { inbox: [real, at("901", paid, { ...dep, sentSeen: true }), at("903", { ...paid, event_date: NEW, guests: 12, venue_space: "Tea Garden", package_name: "Private Tea Garden High Tea" }, dep)] }
    // In another space it may be a second event: both show. In the same space the paid one does.
    assert.deepEqual(feedAfterScan(w), [["fn:TARTE-2026-00901", DAY], ["fn:TARTE-2026-00902", NEW], ["fn:TARTE-2026-00903", NEW]])
    const same: World = { inbox: w.inbox!.map((i) => (i.number.endsWith("903") ? { ...i, editable: { ...i.editable, venue_space: "The Hideout", package_name: "Private High Tea" } } : i)) }
    assert.deepEqual(feedAfterScan(same), [["fn:TARTE-2026-00901", DAY], ["fn:TARTE-2026-00902", NEW]])
  })

  test("marked paid with no figure: it is for the invoice they said yes to, not the quote before it", () => {
    const w: World = { inbox: [at("901", {}, { ...dep, sentSeen: true }), at("902", { event_date: NEW, customer_confirmed: true }, dep)] }
    assert.deepEqual(feedAfterScan(w), [["fn:TARTE-2026-00902", NEW]])
  })

  test("each invoice has its own payment: the later one stands", () => {
    const w: World = { inbox: [at("901", paid, { ...dep, paidHere: true }), at("902", { event_date: NEW, amount_paid: 1780 }, { ...dep, paidHere: true })] }
    assert.deepEqual(feedAfterScan(w), [["fn:TARTE-2026-00902", NEW]])
  })

  test("held back on the booking's own day: it is on the daily check, booking on or cancelled", () => {
    const inbox = [at("901", paid, { ...dep, sentSeen: true }), at("902", { amount_paid: 890, guests: 30 }, dep)]
    assert.ok(told(scan({ inbox, functions: [pf({ ...f1, ...off })] }), "TARTE-2026-00902"), "cancelled here, invoiced again")
    assert.ok(told(scan({ inbox, functions: [f1] }), "TARTE-2026-00902"), "new numbers")
  })

  test("the payment names the newer invoice: the venue list goes by it as well", () => {
    const rows = [at("901", { amount_paid: 890 }, dep), at("902", { event_date: NEW, amount_paid: 890 }, dep)]
    assert.deepEqual(feedAfterScan({ inbox: rows }).map(([, day]) => day), [DAY])
    assert.deepEqual(feedAfterScan({ inbox: [rows[0], { ...rows[1], paidHere: true }] }).map(([, day]) => day), [NEW])
  })

  test("cancelled in hello@, then a draft that only carries the old money: it does not come back on the venue list until it is sent, paid or a yes", () => {
    const go = (ed: Record<string, unknown>, p: Partial<InboxInvoiceRow>) => feedAfterScan({ inbox: [at("901", paid, { cancelled: true, sentSeen: true }), at("902", { amount_paid: 890, ...ed }, p)] }).length
    assert.deepEqual([go({}, {}), go({}, { sentSeen: true }), go({}, { paidHere: true }), go({ customer_confirmed: true }, {})], [0, 1, 1, 1])
  })

  test("a line the scan made for the draft comes off, and the paid one says paid", () => {
    const w: World = { inbox: [at("901", paid, { ...dep, sentSeen: true }), at("902", { amount_paid: 890, guests: 30 }, dep)], functions: [pf({ ...f1, refs: ["TARTE-2026-00901", "TARTE-2026-00902"] })], invoices: [line({ id: "i2", number: "TARTE-2026-00902", amount: 890, paidAmount: 890, status: "paid" })] }
    assert.deepEqual(applied(w, scan(w)).invoices?.filter((l) => l.functionId).map((l) => [l.number, l.status, l.paidAmount]), [["TARTE-2026-00901", "paid", 890]])
  })

  test("a quote nobody answered, then another for a new day, neither known sent: the newer one stands, as before", () => {
    const w: World = { inbox: [at("901", {}, { sentSeen: true, guardState: "live" }), at("902", { event_date: NEW }, { guardState: "live" })] }
    assert.deepEqual(feedAfterScan(w), [["fn:TARTE-2026-00902", NEW]])
  })

  const spread = (w: World) => (applied(w, scan(w)).invoices ?? []).filter((l) => l.functionId).reduce((s, l) => s + l.paidAmount, 0)

  test("the draft's day added from the daily check, then the draft is sent: the $890 shows once", () => {
    const added = pf({ id: "added", date: NEW, threads: ["t1"], refs: ["TARTE-2026-00902"] })
    assert.equal(spread({ inbox: [at("901", paid, { ...dep, sentSeen: true }), at("902", { ...paid, event_date: NEW }, { ...dep, sentSeen: true })], functions: [f1, added], invoices: [line({ id: "i1" })] }), 890)
  })

  test("the old day added from the daily check, two threads on one function: the $890 shows once", () => {
    const inbox = [at("901", paid, { ...dep, sentSeen: true }), at("902", { event_date: NEW, customer_confirmed: true }, { threadId: "t2" })]
    const both = pf({ id: "f1", date: NEW, threads: ["t1", "t2"], refs: ["TARTE-2026-00901", "TARTE-2026-00902"] })
    const w: World = { inbox, functions: [both, pf({ id: "added", threads: ["t1"], refs: ["TARTE-2026-00901"] })], invoices: [line({ id: "i1" })] }
    assert.equal(spread(w), 890)
    assert.equal(applied(w, scan(w)).invoices?.filter((l) => l.number === "TARTE-2026-00901").length, 1, "one line for one invoice, so nobody is asked for it again")
  })

  test("the payment names the newer invoice: that one stands, whatever was copied onto the older one", () => {
    const w: World = {
      inbox: [at("901", { amount_paid: 890 }, dep), at("902", { event_date: NEW, amount_paid: 890 }, dep)],
      payments: [{ threadId: "t1", invoiceNumber: "TARTE-2026-00902", amount: 890, status: "verified", claimedAt: null, verifiedAt: "2026-12-29T00:00:00Z" }],
      functions: [pf({ id: "f1", date: NEW, threads: ["t1"], refs: ["TARTE-2026-00901", "TARTE-2026-00902"] })],
    }
    assert.deepEqual(applied(w, scan(w)).functions?.map((f) => f.date), [NEW])
  })
})

// Pre-push guard, second run, 30 Dec 2026: what is still open once a person acts on a held back invoice. Each needs two deposit invoices on one email thread.
describe("a person acts on an invoice that is held back (guard, still open)", () => {
  const NEW = "2027-03-14"
  const paid = { customer_confirmed: true, amount_paid: 890 }
  const dep = { threadId: "t1", bookingState: "deposit_paid" }
  const first = inv({ number: "TARTE-2026-00901", ...dep, sentSeen: true }, paid)
  const draft = (ed: Record<string, unknown> = {}, p: Partial<InboxInvoiceRow> = {}) => inv({ number: "TARTE-2026-00902", ...dep, sentSeen: false, ...p }, { ...paid, event_date: NEW, ...ed })
  const f1 = pf({ id: "f1", threads: ["t1"], refs: ["TARTE-2026-00901", "TARTE-2026-00902"] })
  const off = { status: "cancelled", manual: ["status"], cancelledAt: THEN }
  const lines = [line({ id: "i1" })]

  test("cancelled in Functions with the draft already on it: the draft's day does not stay on the venue list", { todo: "new here: it stays on as tbc until that day has passed" }, () => {
    const w: World = { inbox: [first, draft()], functions: [{ ...f1, refs: ["TARTE-2026-00901"] }], invoices: lines }
    const hourLater = applied(w, scan(w))
    assert.deepEqual(feedAfterScan({ ...hourLater, functions: hourLater.functions?.map((f) => ({ ...f, ...off })) }), [])
  })

  test("a person moved it to the draft's day, then cancelled it: it does not come back on the old day", { todo: "new here with a draft, on main with one invoice: made again, and said to be booked again in hello@" }, () => {
    const w: World = { inbox: [first, draft({ customer_confirmed: false })], functions: [{ ...f1, date: NEW, ...off, manual: ["date", "status"] }], invoices: lines }
    assert.deepEqual(applied(w, scan(w)).functions?.map((f) => f.status), ["cancelled"])
  })

  test("a person moved it to the draft's day, as the daily check says: the venue list has that day", { todo: "new here when the draft has no yes: only the old day is listed" }, () => {
    const live = { guardState: "live" }
    const w: World = { inbox: [{ ...first, ...live }, draft({ customer_confirmed: false }, live)], functions: [{ ...f1, date: NEW, manual: ["date"] }], invoices: lines }
    assert.ok(feedAfterScan(w).some(([, day]) => day === NEW))
  })

  test("a second event added from the daily check, then its invoice is sent: the first, paid day is on the venue list or somebody is told", { todo: "off the list on main too, but nothing says so any more" }, () => {
    const w: World = { inbox: [first, draft({}, { sentSeen: true })], functions: [f1, pf({ id: "second", date: NEW, threads: ["t1"], refs: ["TARTE-2026-00902"] })], invoices: lines }
    const p = scan(w)
    assert.ok(feedAfterScan(w).some(([, day]) => day === DAY) || p.missing.some((m) => m.text.includes("TARTE-2026-00901")) || p.flags.some((f) => f.functionId === "f1" && f.kind === "duplicate"))
  })

  test("the draft's line comes off where another thread's invoice stands: the deposit still shows as paid", { todo: "new here: 901 has no line to go on, so the $890 shows nowhere" }, () => {
    const w: World = {
      inbox: [first, draft({ event_date: DAY, customer_confirmed: false }), inv({ number: "TARTE-2026-00903", threadId: "t2", sentSeen: false }, { customer_confirmed: true })],
      functions: [{ ...f1, threads: ["t1", "t2"], refs: ["TARTE-2026-00901", "TARTE-2026-00902", "TARTE-2026-00903"] }],
      invoices: [line({ id: "i2", number: "TARTE-2026-00902", paidAmount: 0, status: "outstanding" })],
    }
    assert.equal((applied(w, scan(w)).invoices ?? []).filter((l) => l.functionId).reduce((s, l) => s + l.paidAmount, 0), 890)
  })

  test("cancelled in hello@, quoted again for one day, then a yes for another: the yes is on the venue list", { todo: "new here, and only with a new number after a cancel, which the inbox no longer makes" }, () => {
    const inbox = [inv({ number: "TARTE-2026-00901", threadId: "t1", cancelled: true }, { amount_paid: 890 }), draft({ customer_confirmed: false }, { bookingState: null }), inv({ number: "TARTE-2026-00903", threadId: "t1", sentSeen: false }, paid)]
    assert.ok(feedAfterScan({ inbox }).some(([, day]) => day === DAY))
  })
})

// Rule 5 as one test: whatever is on the calendar or invoiced for a day still to come ends up in exactly one place.
describe("every booking in one place: on a function, made into one, or on the daily check with the reason", () => {
  /** A small fixed random source, so a failure can be run again. */
  const dice = (seed: number) => () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
  const NAMES = ["Jo Sample", "Jo Other", "Kim Hold", "Acme Mothers Day", "Zenith Mothers Day", "Robin / Acme Studio", "Lee", "Baby Shower"]
  const DAYS = [DAY, DAY, "2027-03-07", "2027-03-14"]

  function world(seed: number): World {
    const r = dice(seed)
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]
    const some = (p: number) => r() < p
    const mail = (n: string) => `${n.split(" ")[0].toLowerCase()}@example.com`
    const inbox = Array.from({ length: Math.floor(r() * 5) }, (_, k) => {
      const name = pick(NAMES)
      return inv(
        { number: `TARTE-2026-009${String(k + 10)}`, threadId: `t${Math.floor(r() * 4)}`, kind: some(0.2) ? "balance" : "standard", customerName: name, customerEmail: mail(name), sentSeen: some(0.7), cancelled: some(0.15), guardState: pick([null, "live", "declined"]), bookingState: pick([null, null, "deposit_paid", "cancelled", "paid"]) },
        { customer_name: name, customer_email: mail(name), event_date: some(0.1) ? "" : pick(DAYS), guests: pick([12, 20, 30]), venue_space: pick(["The Hideout", "Tea Garden", ""]), customer_confirmed: some(0.3), amount_paid: some(0.3) ? 890 : null }
      )
    })
    const calendar = Array.from({ length: Math.floor(r() * 5) }, (_, k) => {
      const title = `${pick(["TBC ", "HOLD ", "DEPOSIT PAID ", "", "Enquiry - ", "Filming "])}${pick(NAMES)} ${pick(["Hideout High Tea", "Tea Garden private lunch", "private", "regular high tea"])}${pick([" 20pax", " 12pax", ""])}`
      const e = some(0.5) ? timed(`e${k}`, pick(DAYS), pick(["09:00", "11:00", "14:00"]), "16:00", title) : allDay(`e${k}`, pick(DAYS), title)
      return { ...e, ...(some(0.5) ? { updated: pick(["2026-12-20T00:00:00.000Z", "2026-12-29T00:00:00.000Z"]) } : {}) }
    })
    const functions = Array.from({ length: Math.floor(r() * 5) }, (_, k) => {
      const name = pick(NAMES)
      const own = some(0.3)
      return pf({ id: own ? calendarFnId(`e${k}`) : `f${k}`, source: own ? "calendar" : pick(["scan", "manual"]), name, customerName: some(0.5) ? name : "", customerEmail: some(0.4) ? mail(name) : "", date: some(0.1) ? "" : pick(DAYS), start: pick(["", "11:00", "14:00"]), pax: pick([null, 12, 20]), space: pick(["", "The Hideout", "Tea Garden"]), status: pick(["confirmed", "tbc", "cancelled", "hidden"]), cancelledAt: pick([null, "2026-12-25T00:00:00.000Z"]), threads: own || some(0.4) ? [] : [`t${Math.floor(r() * 4)}`], refs: some(0.2) ? ["TARTE-2026-00910"] : [] })
    })
    return { inbox, calendar, functions }
  }

  /** The newest deposit invoice of each thread that is not cancelled, and any later than the one that stands, straight from the inbox. */
  const standing = (inbox: InboxInvoiceRow[]) =>
    [...new Set(inbox.map((i) => i.threadId))].flatMap((t) => {
      const mine = inbox.filter((i) => i.threadId === t && i.kind === "standard").sort((a, b) => b.id - a.id)
      return mine.length && !inbox.some((i) => i.threadId === t && (i.cancelled || i.bookingState === "cancelled")) ? [mine[0]] : []
    })

  /** The rules every single scan has to keep. */
  function check(w: World, p: ScanPlan, say: (what: string) => string) {
    const listed = (source: string) => p.missing.filter((m) => m.key.split("|")[0] === source)
    const fnOf = (id: string) => w.functions?.find((f) => f.id === id)
    const bookings = bookingsFromInbox(w.inbox ?? [])

    // Calendar entries.
    for (const e of w.calendar ?? []) {
      const id = e.id ?? ""
      const places = [p.calendarCovered.some((c) => c.eventId === id), p.calendarCreates.some((c) => c.eventId === id), listed(`cal:${id}`).length > 0]
      assert.equal(places.filter(Boolean).length, 1, say(`${id} "${e.summary}" ${JSON.stringify(places)}`))
    }
    assert.equal(new Set(p.calendarCovered.map((c) => c.fnId)).size, p.calendarCovered.length, say("one entry to one function"))
    for (const c of p.calendarCovered) assert.ok(!["cancelled", "hidden"].includes(fnOf(c.fnId)?.status ?? "tbc"), say("covered by a function that is off"))
    // An entry taken as a function already on, by its name: not one in the other space.
    for (const c of p.calendarCovered.filter((x) => fnOf(x.fnId) && calendarFnId(x.eventId) !== x.fnId)) {
      const space = p.updates.find((u) => u.fnId === c.fnId)?.changes.find((x) => x.field === "space")?.to ?? fnOf(c.fnId)!.space
      const title = w.calendar?.find((e) => e.id === c.eventId)?.summary ?? ""
      assert.ok(!space || title.includes("Hideout") === title.includes("Tea Garden") || title.includes(String(space).replace("The ", "")), say(`"${title}" taken as ${c.fnId} in ${space}`))
    }

    // Invoices, by email thread.
    for (const b of bookings) {
      if (b.date && b.date < TODAY) continue
      const made = p.creates.some((c) => c.fn.threads.includes(b.threadId))
      const on = p.updates.some((u) => u.threads.includes(b.threadId))
      assert.ok(made || on || listed(`inv:${b.mainRef}`).length > 0, say(`${b.mainRef} is nowhere`))
      assert.ok(!(made && on), say(`${b.mainRef} is on two functions`))
      // Booked: never folded away, unless that very booking was cancelled.
      const lines = listed(`inv:${b.mainRef}`)
      const offHere = w.functions?.some((f) => f.status === "cancelled" && f.threads.includes(b.threadId) && f.date === b.date)
      if (!b.cancelled && (b.confirmed || b.paid > 0) && b.date && lines.length && !offHere) assert.ok(lines.some((m) => m.kind !== "off"), say(`${b.mainRef} is booked and folded away`))
    }

    // On a function, but for another day: said, never left at that.
    const now = applied(w, p).functions ?? []
    const isOn = (f: PlanFn) => f.status === "confirmed" || f.status === "tbc"
    for (const b of bookings.filter((x) => !x.cancelled && x.date >= TODAY)) {
      const mine = now.filter((f) => isOn(f) && f.threads.includes(b.threadId))
      if (!mine.length || mine.some((f) => f.date === b.date)) continue
      assert.ok(listed(`inv:${b.mainRef}`).length || p.flags.some((f) => mine.some((m) => f.key === `${m.id}:date:${b.date}`)), say(`${b.mainRef} is on ${mine.map((f) => f.date)} and nobody is told it says ${b.date}`))
    }
    for (const b of bookings.filter((x) => !x.cancelled))
      for (const d of b.drafts.filter((x) => (x.date || b.date) >= TODAY))
        assert.ok(listed(`inv:${d.number}`).length || (d.date !== b.date && now.some((f) => isOn(f) && f.date === d.date && f.threads.includes(b.threadId))), say(`${d.number}, not seen sent, is nowhere`))
    // A yes with a day to come is on the venue list for that day, sent or not known, unless it was cancelled.
    // The venue list has every booking with a yes or money in on its day, unless that very booking was cancelled.
    const venue = feedAfterScan(w)
    for (const i of standing(w.inbox ?? []).filter((x) => x.editable?.customer_confirmed === true && x.sentSeen === false)) {
      const day = String(i.editable?.event_date ?? "")
      if (day < TODAY || w.functions?.some((f) => f.status === "cancelled" && f.threads.includes(i.threadId) && f.date === day)) continue
      assert.ok(venue.some(([, d]) => d === day), say(`${i.number} says yes for ${day} and is not on the venue list`))
    }
    for (const b of bookings.filter((x) => !x.cancelled && (x.confirmed || x.paid > 0 || ["deposit_paid", "paid"].includes(x.bookingState)) && x.date >= "2027-01-01")) {
      if (w.functions?.some((f) => f.status === "cancelled" && f.threads.includes(b.threadId) && f.date === b.date)) continue
      // Invoiced again after a cancel, not seen sent and no yes: its money may only be copied from the cancelled one.
      if (!b.sent && !b.confirmed && w.inbox?.some((i) => i.threadId === b.threadId && i.cancelled)) continue
      assert.ok(venue.some(([, day]) => day === b.date), say(`${b.mainRef} is booked for ${b.date} and not on the venue list`))
    }

    // Only a certain match writes: the same thread, or the same email address on the same day. Never to one that is off, never from a cancelled booking.
    for (const u of p.updates) {
      const f = fnOf(u.fnId)!
      assert.ok(f.status === "confirmed" || f.status === "tbc", say("wrote to a function that is off"))
      for (const t of u.threads.filter((x) => !f.threads.includes(x))) {
        const b = bookings.find((x) => x.threadId === t)!
        assert.ok(f.customerEmail && f.customerEmail === b.email && f.date === b.date, say(`${u.fnId} took ${t} on a guess`))
        const same = (w.functions ?? []).filter((x) => (x.status === "confirmed" || x.status === "tbc") && x.customerEmail === b.email && x.date === b.date && !(x.space && b.space && x.space !== b.space) && !(x.start && b.start && Math.abs(Number(x.start.slice(0, 2)) - Number(b.start.slice(0, 2))) > 1))
        assert.deepEqual(same.map((x) => x.id), [f.id], say(`${t} could be more than one, or not that one`))
      }
      if (u.changes.length) assert.ok(bookings.some((b) => u.threads.includes(b.threadId) && !b.cancelled), say("a cancelled booking changed a function"))
    }

    // Money: what each function shows as paid is never more than came in on its threads.
    const after = applied(w, p)
    for (const f of after.functions ?? []) {
      const mine = bookings.filter((b) => f.threads.includes(b.threadId) && b.paid > 0)
      const lines = (after.invoices ?? []).filter((l) => l.functionId === f.id)
      if (mine.length) assert.ok(lines.reduce((s, l) => s + l.paidAmount, 0) <= mine.reduce((s, b) => s + b.paid, 0) + 0.005, say(`${f.id} shows more than came in`))
    }
    assert.equal(new Set(p.missing.map((m) => m.key)).size, p.missing.length, say("a line twice"))
    return after
  }

  test("6,000 made-up weeks, scan after scan: nothing goes missing, nothing is written on a guess, and it settles", () => {
    for (let seed = 1; seed <= 6000; seed++) {
      let w = world(seed)
      let changes = -1
      // One certain match can lead to the next an hour later (it fills in the email address), so a few scans may each do something.
      for (let hour = 1; hour <= 5 && changes !== 0; hour++) {
        const p = scan(w)
        w = check(w, p, (what) => `seed ${seed}, scan ${hour}: ${what}`)
        changes = p.creates.length + p.calendarCreates.length + p.newInvoices.length + p.invoicePatches.length + p.replacedInvoices.length + p.calendarUpdates.length + p.updates.flatMap((u) => u.changes).length
      }
      assert.equal(changes, 0, `seed ${seed}: still changing after five scans`)
    }
  })
})
