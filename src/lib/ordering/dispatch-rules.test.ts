import { test } from "node:test"
import assert from "node:assert/strict"
import { classifyReply, closedDatesFor, emailSupplierFrom, groupByOutlet, mergeLines, orderMessageId, orderRef, outletFor, parseSending, DOUBT_MARK, IN_DOUBT_MS, IN_FLIGHT_MS, mayHaveGone, scheduleProblem, sendInDoubt, sortPending, trialRecipient, tryInAir, type PendingLine } from "./dispatch-rules"
import { aestInstant, parseHm, type SupplierSchedule } from "./schedule"

const row = {
  id: "s1",
  name: "Bidfood",
  orderChannel: "EMAIL",
  orderEmail: "Sales.goldcoast@bidfood.com.au",
  orderCc: null,
  orderNote: null,
  orderCutoff: "16:00",
  cutoffSameDay: false,
  orderSendMode: "BATCH",
  orderBatchAt: "15:30",
  orderVenues: {
    BEACH_HOUSE: { account: "100001", deliveryDays: [1, 2, 3, 4, 5, 7] },
    BURLEIGH: { account: "100002", deliveryDays: [1, 2, 3, 4, 5] },
    TEA_GARDEN: { account: "x", deliveryDays: [1] },
  },
}

test("the switch is off unless it says live or trial with a time", () => {
  const off = { mode: "off", live: false, active: false, since: null }
  assert.deepEqual(parseSending(null), off)
  assert.deepEqual(parseSending("test"), off)
  assert.deepEqual(parseSending("live:nonsense"), off)
  assert.deepEqual(parseSending("LIVE:2026-12-05T00:00:00.000Z"), off)
  const on = parseSending("live:2026-12-05T00:00:00.000Z")
  assert.equal(on.live, true)
  assert.equal(on.active, true)
  assert.equal(on.since?.toISOString(), "2026-12-05T00:00:00.000Z")
})

test("a trial runs everything but is never live: no supplier is emailed", () => {
  const t = parseSending("trial:2026-12-10T04:00:00.000Z")
  assert.equal(t.mode, "trial")
  assert.equal(t.active, true)
  assert.equal(t.live, false)
  // and its emails go to our own mailbox
  assert.equal(trialRecipient({}), "accounts@tarte.com.au")
  assert.equal(trialRecipient({ SUPPLIER_ORDER_TRIAL_TO: " test@example.com " }), "test@example.com")
})

test("an email supplier carries its schedule per venue; venues with no delivery site are left out", () => {
  const s = emailSupplierFrom(row)!
  assert.equal(s.to, "Sales.goldcoast@bidfood.com.au")
  assert.equal(s.sendMode, "BATCH")
  assert.deepEqual(Object.keys(s.venues).sort(), ["BEACH_HOUSE", "BURLEIGH"])
  assert.equal(s.venues.BEACH_HOUSE?.account, "100001")
  assert.deepEqual(s.venues.BURLEIGH?.schedule.deliveryDays, [1, 2, 3, 4, 5])
  assert.equal(s.venues.BURLEIGH?.schedule.batchAt, "15:30")
})

test("not an email supplier, or no valid order address: never sent", () => {
  assert.equal(emailSupplierFrom({ ...row, orderChannel: "FRESHO" }), null)
  assert.equal(emailSupplierFrom({ ...row, orderEmail: null }), null)
  assert.equal(emailSupplierFrom({ ...row, orderEmail: "not an email" }), null)
})

test("no send mode means on approve; junk venue config is ignored", () => {
  const s = emailSupplierFrom({ ...row, orderSendMode: null, orderVenues: [1, 2] as unknown as null })!
  assert.equal(s.sendMode, "ON_APPROVE")
  assert.deepEqual(s.venues, {})
})

const item = (name: string, code: string | null) => ({ name, packSize: "1 kg", packPrice: 10, supplierCode: code, ingredientId: null })
const line = (id: string, itemId: string, qty: number, note: string | null = null, name = "Butter"): PendingLine => ({
  id,
  dept: "KITCHEN",
  quantity: qty,
  note,
  approvedItemId: itemId,
  approvedAt: null,
  lateOkFor: null,
  item: item(name, "125104"),
})

test("two sections asking for the same item make one order line", () => {
  const merged = mergeLines([line("a", "i1", 2, "for brunch"), line("b", "i1", 1.5), line("c", "i2", 1, null, "Acai")])
  assert.equal(merged.length, 2)
  const butter = merged.find((m) => m.approvedItemId === "i1")!
  assert.equal(butter.quantity, 3.5)
  assert.equal(butter.note, "for brunch")
  assert.equal(butter.supplierCode, "125104")
  assert.deepEqual(merged.map((m) => m.name), ["Acai", "Butter"])
})

// ─── test-guard, 4 Dec 2026: who an order can ever go to ────────────────────

const synth = {
  id: "s9",
  name: "Test Supplier",
  orderChannel: "EMAIL",
  orderEmail: "orders@example.com",
  orderCc: null,
  orderNote: null,
  orderCutoff: null,
  cutoffSameDay: false,
  orderSendMode: null,
  orderBatchAt: null,
  orderVenues: { BURLEIGH: { account: "T-1", deliveryDays: [1] } },
}

test("the invoice sender (Supplier.email) is never an order address", () => {
  // a full Supplier row carries `email` too; only orderEmail may be used
  const withInvoice = { ...synth, email: "invoices@example.com" }
  assert.equal(emailSupplierFrom(withInvoice)?.to, "orders@example.com")
  assert.equal(emailSupplierFrom({ ...withInvoice, orderEmail: null }), null)
  assert.equal(emailSupplierFrom({ ...withInvoice, orderEmail: "   " }), null)
})

test("only the exact EMAIL channel sends", () => {
  assert.equal(emailSupplierFrom({ ...synth, orderChannel: "email" }), null)
  assert.equal(emailSupplierFrom({ ...synth, orderChannel: null }), null)
  assert.equal(emailSupplierFrom({ ...synth, orderChannel: "PHONE" }), null)
})

test("blank cc and account are dropped, days outside 1 to 7 are ignored, no venues = never auto-sent", () => {
  const s = emailSupplierFrom({
    ...synth,
    orderCc: "   ",
    orderVenues: { BURLEIGH: { account: "  ", deliveryDays: [0, 8, 2.5, "3", 1] as unknown as number[] } },
  })!
  assert.equal(s.cc, null)
  assert.equal(s.venues.BURLEIGH?.account, null)
  assert.deepEqual(s.venues.BURLEIGH?.schedule.deliveryDays, [1])
  assert.equal(emailSupplierFrom({ ...synth, orderCc: " cc@example.com " })?.cc, "cc@example.com")
  assert.deepEqual(emailSupplierFrom({ ...synth, orderVenues: null })?.venues, {})
})

test("the switch: anything but 'live:<valid time>' is off", () => {
  for (const v of ["", "live:", " live:2026-12-05T00:00:00.000Z", "LIVE:2026-12-05T00:00:00.000Z", "on", "true", "1"]) {
    assert.equal(parseSending(v).live, false, JSON.stringify(v))
  }
})

test("merging: no lines is no order; float quantities come out clean", () => {
  assert.deepEqual(mergeLines([]), [])
  const m = mergeLines([line("a", "i1", 0.1), line("b", "i1", 0.2)])
  assert.equal(m.length, 1)
  assert.equal(m[0].quantity, 0.3)
  assert.equal(m[0].note, null)
})


// ─── 10 Dec 2026: made safe to rely on ──────────────────────────────────────

test("a supplier is only emailed by the app once it is confirmed", () => {
  assert.equal(emailSupplierFrom(row)!.confirmed, false)
  const at = new Date("2026-12-10T02:00:00Z")
  const s = emailSupplierFrom({ ...row, orderConfirmedAt: at })!
  assert.equal(s.confirmed, true)
  assert.equal(s.confirmedAt?.toISOString(), at.toISOString())
})

test("public holidays are closed for every supplier; its own closures add to them; + opens one", () => {
  const hol = ["2026-12-25", "2026-12-26", "2027-01-01"]
  assert.deepEqual(closedDatesFor(null, hol), hol)
  assert.deepEqual(closedDatesFor(["2026-12-27", " 2026-12-25 ", "rubbish"], hol), ["2026-12-25", "2026-12-26", "2026-12-27", "2027-01-01"])
  // Independent Dairy runs a limited Boxing Day service
  assert.deepEqual(closedDatesFor(["+2026-12-26"], hol), ["2026-12-25", "2027-01-01"])
  const s = emailSupplierFrom({ ...row, orderDeskDays: [1, 2, 3, 4, 5, 9], orderClosedDates: ["2026-12-27"] })!
  assert.deepEqual(s.venues.BURLEIGH?.schedule.deskDays, [1, 2, 3, 4, 5])
  assert.ok(s.venues.BURLEIGH?.schedule.closedDates?.includes("2026-12-25"))
  assert.ok(s.venues.BURLEIGH?.schedule.closedDates?.includes("2026-12-27"))
})

// A produce supplier with a bakery account and a cafe account at each venue.
const twoAccounts = {
  ...synth,
  name: "Produce Co",
  orderVenues: {
    BEACH_HOUSE: { account: "A1", name: "Tarte Beach House", deliveryDays: [1, 2, 3, 4, 5, 6, 7], depts: { PASTRY: { account: "A2", name: "Tarte Bakery - Currumbin" } } },
    BURLEIGH: { account: "B1", name: "Tarte Cafe", deliveryDays: [1, 2, 3, 4, 5, 6, 7], depts: { PASTRY: { account: "B2" }, NONSENSE: { account: "zz" } } },
  },
}

test("a section with its own supplier account orders on it: pastry on the bakery account, the kitchen on the venue's", () => {
  const s = emailSupplierFrom(twoAccounts)!
  const bh = s.venues.BEACH_HOUSE!
  assert.deepEqual(outletFor(bh, "KITCHEN"), { account: "A1", name: "Tarte Beach House" })
  assert.deepEqual(outletFor(bh, "PASTRY"), { account: "A2", name: "Tarte Bakery - Currumbin" })
  assert.deepEqual(outletFor(bh, "COFFEE_BAR"), { account: "A1", name: "Tarte Beach House" })
  // no name given for a section's account: our own name for the venue
  assert.deepEqual(outletFor(s.venues.BURLEIGH!, "PASTRY"), { account: "B2", name: "Tarte Bakery" })
  assert.deepEqual(Object.keys(s.venues.BURLEIGH!.depts), ["PASTRY"])
})

test("one order per supplier account: kitchen and pastry lines never share an email when their accounts differ", () => {
  const bh = emailSupplierFrom(twoAccounts)!.venues.BEACH_HOUSE!
  const lines: PendingLine[] = [line("a", "i1", 2), { ...line("b", "i2", 1), dept: "PASTRY" }, { ...line("c", "i3", 4), dept: "COFFEE_BAR" }]
  const groups = groupByOutlet(bh, lines)
  assert.equal(groups.length, 2)
  assert.deepEqual(groups.find((g) => g.outlet.account === "A1")!.lines.map((l) => l.id), ["a", "c"])
  assert.deepEqual(groups.find((g) => g.outlet.account === "A2")!.lines.map((l) => l.id), ["b"])
  // a supplier with one account per venue: one group, as before
  assert.equal(groupByOutlet(emailSupplierFrom(row)!.venues.BURLEIGH!, lines).length, 1)
})

// Thursday 10 Dec 2026, Brisbane.
const thu = (hm: string) => aestInstant("2026-12-10", parseHm(hm)!)
const friAt = (hm: string) => aestInstant("2026-12-11", parseHm(hm)!)
const BATCH: SupplierSchedule = { cutoff: "16:00", cutoffSameDay: false, sendMode: "BATCH", batchAt: "15:30", deliveryDays: [1, 2, 3, 4, 5], deskDays: [1, 2, 3, 4, 5] }
const AT_ONCE: SupplierSchedule = { cutoff: "11:30", cutoffSameDay: false, sendMode: "ON_APPROVE", batchAt: null, deliveryDays: [2, 5] }
const L = (id: string, approvedAt: Date | null, lateOkFor: string | null = null) => ({ id, approvedAt, lateOkFor })

test("approved in time: a batch waits for its time, then goes; an at-once supplier goes straight away", () => {
  const before = sortPending(BATCH, [L("a", thu("14:00"))], thu("14:05"), new Set())
  assert.equal(before.waiting, true)
  assert.equal(before.delivery.date, "2026-12-11")
  assert.deepEqual(before.ready.map((l) => l.id), ["a"])
  assert.equal(before.held.length, 0)
  const atTime = sortPending(BATCH, [L("a", thu("14:00"))], thu("15:30"), new Set())
  assert.equal(atTime.waiting, false)
  assert.equal(atTime.extra, false)
  const once = sortPending(AT_ONCE, [L("a", thu("11:00"))], thu("11:00"), new Set())
  assert.equal(once.waiting, false)
  assert.equal(once.delivery.date, "2026-12-11")
  assert.equal(once.ready.length, 1)
})

test("approved after the batch but before the cut-off: it goes now, as an extra order", () => {
  const s = sortPending(BATCH, [L("late", thu("15:45"))], thu("15:45"), new Set(["2026-12-11"]))
  assert.equal(s.waiting, false)
  assert.equal(s.extra, true)
  assert.equal(s.ready.length, 1)
  assert.equal(s.held.length, 0)
})

test("approved after the cut-off: HELD for a person, never quietly moved to the next delivery", () => {
  // 4:30pm Thursday: Friday's Bidfood email closed at 4pm. The next an email reaches is Monday.
  const s = sortPending(BATCH, [L("a", thu("16:30"))], thu("16:31"), new Set())
  assert.equal(s.ready.length, 0)
  assert.equal(s.delivery.date, "2026-12-14")
  assert.deepEqual(s.held.map((h) => [h.line.id, h.why, h.wanted]), [["a", "late", "2026-12-11"]])
  // still held the next morning, and after the weekend: it never sends itself
  assert.equal(sortPending(BATCH, [L("a", thu("16:30"))], friAt("09:00"), new Set()).held[0].why, "late")
  // Fermex, twice a week: approved Thursday noon for Friday is too late, and must not slip to Tuesday on its own
  const f = sortPending(AT_ONCE, [L("f", thu("12:00"))], thu("12:00"), new Set())
  assert.equal(f.ready.length, 0)
  assert.deepEqual([f.held[0].why, f.held[0].wanted, f.delivery.date], ["late", "2026-12-11", "2026-12-15"])
})

test("the chef says 'email it for the later day': the held line is released for exactly that delivery", () => {
  const ok = sortPending(BATCH, [L("a", thu("16:30"), "2026-12-14")], thu("16:35"), new Set())
  assert.equal(ok.held.length, 0)
  assert.equal(ok.ready.length, 1)
  // Monday's batch goes Friday 3:30pm (the desk is shut at the weekend), so it waits for that
  assert.equal(ok.waiting, true)
  assert.equal(ok.delivery.sendAt?.toISOString(), friAt("15:30").toISOString())
  // ...and if even that is missed, it is held again, in red, as missed
  const again = sortPending(BATCH, [L("a", thu("16:30"), "2026-12-14")], friAt("16:05"), new Set())
  assert.deepEqual([again.held[0].why, again.held[0].wanted], ["missed", "2026-12-14"])
})

test("approved in time but nothing went (the sender was down): held as missed once the cut-off passes", () => {
  const s = sortPending(BATCH, [L("a", thu("14:00"))], thu("16:10"), new Set())
  assert.deepEqual([s.held[0].why, s.held[0].wanted], ["missed", "2026-12-11"])
  assert.equal(s.ready.length, 0)
  // right up to the cut-off it is still sendable
  assert.equal(sortPending(BATCH, [L("a", thu("14:00"))], thu("15:59"), new Set()).ready.length, 1)
})

test("one section late, another on time: the on-time lines still go, only the late ones are held", () => {
  // Kitchen approved Thursday 4:30pm (too late for Friday); Pastry approves Friday 2pm for Monday.
  const s = sortPending(BATCH, [L("kitchen", thu("16:30")), L("pastry", friAt("14:00"))], friAt("15:30"), new Set())
  assert.deepEqual(s.ready.map((l) => l.id), ["pastry"])
  assert.deepEqual(s.held.map((h) => h.line.id), ["kitchen"])
  assert.equal(s.waiting, false)
})

test("the order's reference and message id are stable, so a retry can find the first try in Sent", () => {
  assert.equal(orderRef("cmabc123xyz7f3k9q"), "TK-7F3K9Q")
  assert.equal(orderMessageId("cmabc123", 2), "<order-cmabc123-2@kitchen.tarte.com.au>")
  assert.notEqual(orderMessageId("cmabc123", 1), orderMessageId("cmabc123", 2))
})

test("what comes back on an order's thread: a bounce, an auto-reply, or a person", () => {
  assert.equal(classifyReply("Mail Delivery Subsystem <mailer-daemon@googlemail.com>", "Delivery Status Notification (Failure)"), "bounce")
  assert.equal(classifyReply("postmaster@example.com", "Undeliverable: Order: Tarte Bakery"), "bounce")
  assert.equal(classifyReply("Orders <orders@example.com>", "Automatic reply: Order: Tarte Bakery"), "auto")
  assert.equal(classifyReply("Orders <orders@example.com>", "Out of office"), "auto")
  assert.equal(classifyReply("Sam <orders@example.com>", "RE: Order: Tarte Bakery, account 1, delivery Fri 11 Dec"), "reply")
})

// Gold Coast Premium Foods: order by 9am for the same day, Monday to Friday, office shut at the weekend.
const SAME_DAY: SupplierSchedule = { cutoff: "09:00", cutoffSameDay: true, sendMode: "ON_APPROVE", batchAt: null, deliveryDays: [1, 2, 3, 4, 5], deskDays: [1, 2, 3, 4, 5] }

test("a same-morning cut-off: the evening order for tomorrow just goes, it is never held as late for today", () => {
  const evening = sortPending(SAME_DAY, [L("a", thu("18:00"))], thu("18:00"), new Set())
  assert.equal(evening.held.length, 0)
  assert.equal(evening.ready.length, 1)
  assert.equal(evening.delivery.date, "2026-12-11")
  // before 9am it goes for today
  const early = sortPending(SAME_DAY, [L("a", thu("08:30"))], thu("08:30"), new Set())
  assert.deepEqual([early.ready.length, early.delivery.date], [1, "2026-12-10"])
  // just after 9am it goes for tomorrow, and says so on the card
  const after = sortPending(SAME_DAY, [L("a", thu("09:30"))], thu("09:30"), new Set())
  assert.deepEqual([after.ready.length, after.held.length, after.delivery.date], [1, 0, "2026-12-11"])
  // Friday evening: Monday is the next delivery and an email still makes it
  const fri = sortPending(SAME_DAY, [L("a", friAt("18:00"))], friAt("18:00"), new Set())
  assert.deepEqual([fri.ready.length, fri.held.length, fri.delivery.date], [1, 0, "2026-12-14"])
})

test("a same-morning cut-off still holds a real miss: approved in time for today, nothing went by 9am", () => {
  const s = sortPending(SAME_DAY, [L("a", thu("08:30"))], thu("09:05"), new Set())
  assert.deepEqual([s.held[0]?.why, s.held[0]?.wanted, s.ready.length], ["missed", "2026-12-10", 0])
  // and a Saturday delivery with a weekday-only desk: Friday evening is too late for it
  const satToo: SupplierSchedule = { ...SAME_DAY, deliveryDays: [1, 2, 3, 4, 5, 6] }
  const late = sortPending(satToo, [L("a", friAt("18:00"))], friAt("18:00"), new Set())
  assert.deepEqual([late.held[0]?.why, late.held[0]?.wanted, late.delivery.date], ["late", "2026-12-12", "2026-12-14"])
})


// ─── A mistyped setting never switches emails on ────────────────────────────

test("the switch only reads the exact value it writes: a hand-typed one is off", () => {
  for (const v of ["live:1", "live:0", "live:2026", "live:Dec 5", "live:2026-12-10", "live:2026-12-10T08:00:00", "live:2026-12-10 08:00:00Z", "trial:yesterday", "LIVE:2026-12-10T08:00:00.000Z", " live:2026-12-10T08:00:00.000Z"]) {
    assert.equal(parseSending(v).mode, "off", v)
    assert.equal(parseSending(v).active, false, v)
  }
  const iso = new Date("2026-12-10T08:03:09.533Z").toISOString()
  assert.equal(parseSending(`live:${iso}`).live, true)
  assert.equal(parseSending(`trial:${iso}`).mode, "trial")
  assert.equal(parseSending("live:2026-12-10T08:03:09Z").since?.toISOString(), "2026-12-10T08:03:09.000Z")
})

test("a ticked supplier is still not emailed while its settings cannot be relied on", () => {
  const at = new Date("2026-12-10T02:00:00Z")
  const ok = { ...row, orderConfirmedAt: at }
  assert.equal(scheduleProblem(ok), null)
  assert.equal(emailSupplierFrom(ok)!.confirmed, true)
  const bad: Array<[string, Record<string, unknown>]> = [
    ["no cut-off", { orderCutoff: null }],
    ["cut-off typed as 4pm", { orderCutoff: "4pm" }],
    ["batch with no time", { orderBatchAt: null }],
    ["batch time typed as 3:30pm", { orderBatchAt: "3:30pm" }],
    ["batch after the cut-off", { orderBatchAt: "17:00" }],
    ["batch at the cut-off", { orderBatchAt: "16:00" }],
    ["no venues", { orderVenues: null }],
    ["venues a string", { orderVenues: "BURLEIGH" }],
    ["only an unknown venue", { orderVenues: { NOWHERE: { account: "1" } } }],
    ["delivery days a string", { orderVenues: { BURLEIGH: { account: "1", deliveryDays: "2,5" } } }],
    ["delivery day 8", { orderVenues: { BURLEIGH: { account: "1", deliveryDays: [1, 8] } } }],
    ["a venue that is not an object", { orderVenues: { BURLEIGH: "x" } }],
  ]
  for (const [why, patch] of bad) {
    const r = { ...ok, ...patch } as unknown as Parameters<typeof emailSupplierFrom>[0]
    assert.ok(scheduleProblem(r), why)
    const s = emailSupplierFrom(r)
    assert.ok(s, why)
    assert.equal(s!.confirmed, false, why)
    // The date it was ticked is kept, so fixing the setting does not reach back to older approvals.
    assert.equal(s!.confirmedAt?.toISOString(), at.toISOString(), why)
  }
  // An emailed-on-approval supplier needs no batch time, and no delivery days listed means any day.
  assert.equal(scheduleProblem({ orderCutoff: "11:30", orderSendMode: "ON_APPROVE", orderBatchAt: null, orderVenues: { BURLEIGH: { account: null } } }), null)
})

test("a person replying about a failed delivery is a reply to read, not a bounce", () => {
  assert.equal(classifyReply("Sam <orders@example.com>", "Re: Order: Tarte Bakery, delivery failed to arrive"), "reply")
  assert.equal(classifyReply("Sam <orders@example.com>", "RE: Order: Tarte Bakery, account blocked"), "reply")
  assert.equal(classifyReply("Sam <orders@example.com>", "Fwd: address not found for the driver"), "reply")
  assert.equal(classifyReply("Mail Delivery Subsystem <mailer-daemon@googlemail.com>", "Re: anything"), "bounce")
  assert.equal(classifyReply("noreply@example.com", "Undeliverable: Order: Tarte Bakery"), "bounce")
  assert.equal(classifyReply("noreply@example.com", "Message blocked"), "bounce")
})

test("after a failed try: a plain refusal is a clean no, anything else may have gone", () => {
  // Gmail answered no: it did not take the email.
  for (const e of ["Gmail send failed (400): bad request", "Gmail send failed (401): invalid credentials", "Gmail send failed (403): rate limit", "Gmail send failed (429): slow down", "No Gmail connection, connect in Settings", "Could not check Sent: Gmail search failed: 500", "The order has no email on it", "Supplier emails were switched off before this went"]) {
    assert.equal(sendInDoubt(e), false, e)
  }
  // A timeout, a dropped line, a server error: Gmail may have it. Nobody sends again until Sent has had time to show it.
  for (const e of ["The operation was aborted due to timeout", "fetch failed", "Gmail send failed (500): backend error", "Gmail send failed (503): unavailable", "socket hang up", "something nobody expected"]) {
    assert.equal(sendInDoubt(e), true, e)
  }
  assert.equal(sendInDoubt(null), false)
  assert.equal(sendInDoubt(""), false)
})

test("a try that could still be landing blocks every other move on the order", () => {
  const now = new Date("2026-12-10T05:00:00Z")
  const ago = (ms: number) => new Date(now.getTime() - ms)
  // Never tried: nothing in the air.
  assert.equal(tryInAir({ emailTriedAt: null, emailError: null }, now), false)
  // Claimed, neither sent nor failed: in the air for the whole window, then not.
  assert.equal(tryInAir({ emailTriedAt: ago(1_000), emailError: null }, now), true)
  assert.equal(tryInAir({ emailTriedAt: ago(IN_FLIGHT_MS - 1), emailError: null }, now), true)
  assert.equal(tryInAir({ emailTriedAt: ago(IN_FLIGHT_MS), emailError: null }, now), false)
  assert.equal(tryInAir({ emailTriedAt: ago(1_000), emailError: "  " }, now), true)
  // Timed out a moment ago: Gmail may have it. Nobody hands it back or orders it by hand yet.
  assert.equal(tryInAir({ emailTriedAt: ago(10_000), emailError: "The operation was aborted due to timeout" }, now), true)
  assert.equal(tryInAir({ emailTriedAt: ago(IN_DOUBT_MS - 1), emailError: "fetch failed" }, now), true)
  assert.equal(tryInAir({ emailTriedAt: ago(IN_DOUBT_MS), emailError: "fetch failed" }, now), false)
  // A plain refusal: Gmail did not take it, the order is free straight away.
  assert.equal(tryInAir({ emailTriedAt: ago(1_000), emailError: "Gmail send failed (400): bad request" }, now), false)
  assert.equal(tryInAir({ emailTriedAt: ago(1_000), emailError: "No Gmail connection, connect in Settings" }, now), false)
  // The doubt window is the shorter one, and both are long enough to matter.
  assert.ok(IN_DOUBT_MS >= 60_000 && IN_FLIGHT_MS > IN_DOUBT_MS)
})

test("a send mode nobody can read is a problem, never a quiet email on approval", () => {
  const ok = { orderCutoff: "16:00", orderSendMode: "BATCH", orderBatchAt: "15:30", orderVenues: { BURLEIGH: { account: "000", deliveryDays: [1, 2, 3] } } }
  assert.equal(scheduleProblem(ok), null)
  assert.equal(scheduleProblem({ ...ok, orderSendMode: "ON_APPROVE" }), null)
  assert.equal(scheduleProblem({ ...ok, orderSendMode: null }), null)
  for (const bad of ["batch", "Batch", "BATCH ", "ONAPPROVE", "", "DAILY"]) {
    assert.match(scheduleProblem({ ...ok, orderSendMode: bad }) ?? "", /send mode/, bad)
  }
})

test("a later plain failure does not wipe out the doubt from an earlier try", () => {
  // Never tried: it cannot have gone.
  assert.equal(mayHaveGone({ emailAttempts: 0, emailError: null }), false)
  assert.equal(mayHaveGone({ emailAttempts: 0, emailError: "fetch failed" }), false)
  // Tried and no word at all (the email went but could not be written down, or the server stopped mid-try).
  assert.equal(mayHaveGone({ emailAttempts: 1, emailError: null }), true)
  // Tried and timed out.
  assert.equal(mayHaveGone({ emailAttempts: 1, emailError: "The operation was aborted due to timeout" }), true)
  // Tried and plainly refused: it did not go.
  assert.equal(mayHaveGone({ emailAttempts: 2, emailError: "Gmail send failed (403): rate limit" }), false)
  assert.equal(mayHaveGone({ emailAttempts: 1, emailError: "Could not check Sent: Gmail search failed: 500" }), false)
  // The same plain failures, on an order whose earlier try may have gone: still in doubt.
  for (const e of [`Could not check Sent (${DOUBT_MARK}): Gmail search failed: 500`, `Supplier emails were switched off before this went (${DOUBT_MARK})`]) {
    assert.equal(sendInDoubt(e), true, e)
    assert.equal(mayHaveGone({ emailAttempts: 1, emailError: e }), true, e)
  }
})
