import { test } from "node:test"
import assert from "node:assert/strict"
import { bouncedWords, deadlineWords, heldWords, OVERDUE_MIN, readyWords, sentWords, trialPendingWords, trialWords, unsentWords, waitingWords } from "./card-text"
import { classifyReply, closedDatesFor, emailSupplierFrom, orderMessageId, orderRef, parseSending, scheduleProblem, sendInDoubt, sortPending } from "./dispatch-rules"
import { addDays, aestInstant, aestParts, batchState, closesAt, deliveryOn, fmtClock, fmtDayRel, fmtTime, isoWeekday, nextDelivery, parseHm, QLD_PUBLIC_HOLIDAYS, soonestDelivery, type SupplierSchedule } from "./schedule"
import { supplierOrderEmail } from "./supplier-email"

// test-guard, 10 Dec 2026: edges where a wrong answer loses an order or shows a failed one as fine.
// Made-up suppliers and accounts only (the repo is public).

const at = (date: string, hm: string) => aestInstant(date, parseHm(hm)!)
const ms = (d: Date, n: number) => new Date(d.getTime() + n)

const HOLIDAYS = [...QLD_PUBLIC_HOLIDAYS]
const WEEKDAY_BATCH: SupplierSchedule = { cutoff: "16:00", cutoffSameDay: false, sendMode: "BATCH", batchAt: "15:30", deliveryDays: [1, 2, 3, 4, 5], deskDays: [1, 2, 3, 4, 5], closedDates: HOLIDAYS }
const TWICE_WEEK: SupplierSchedule = { cutoff: "11:30", cutoffSameDay: false, sendMode: "ON_APPROVE", batchAt: null, deliveryDays: [2, 5], closedDates: HOLIDAYS }
const NINE_AM: SupplierSchedule = { cutoff: "09:00", cutoffSameDay: true, sendMode: "ON_APPROVE", batchAt: null, deliveryDays: [1, 2, 3, 4, 5], deskDays: [1, 2, 3, 4, 5], closedDates: HOLIDAYS }
const NO_DAYS_NO_CUTOFF: SupplierSchedule = { cutoff: null, cutoffSameDay: false, sendMode: "ON_APPROVE", batchAt: null, deliveryDays: [] }

// ─── Brisbane day boundaries ────────────────────────────────────────────────

test("Brisbane midnight: the last millisecond of a day and the first of the next", () => {
  assert.deepEqual(aestParts(new Date("2026-12-31T13:59:59.999Z")), { date: "2026-12-31", minutes: 1439 })
  assert.deepEqual(aestParts(new Date("2026-12-31T14:00:00.000Z")), { date: "2027-01-01", minutes: 0 })
  assert.equal(addDays("2026-12-31", 1), "2027-01-01")
  assert.equal(addDays("2027-03-01", -1), "2027-02-28")
  assert.equal(isoWeekday("2026-12-27"), 7)
  assert.equal(fmtTime("00:00"), "12am")
  assert.equal(fmtTime("12:00"), "12pm")
  assert.equal(fmtClock(aestInstant("2026-12-05", 0)), "12am")
  // a UTC evening is already the next Brisbane day: "today" for the cards is Brisbane's
  assert.equal(fmtDayRel("2026-12-05", new Date("2026-12-04T15:00:00Z")), "today")
})

test("a same-day 9am supplier at its exact minute: 8:59:59.999 is today, 9:00:00.000 is the next open day", () => {
  const nine = at("2026-12-10", "09:00")
  assert.equal(nextDelivery(NINE_AM, ms(nine, -1)).date, "2026-12-10")
  assert.equal(soonestDelivery(NINE_AM, ms(nine, -1)), "2026-12-10")
  assert.equal(nextDelivery(NINE_AM, nine).date, "2026-12-11")
  assert.equal(soonestDelivery(NINE_AM, nine), "2026-12-11")
  // a line approved at 8:59:59.999 and still unsent at 9:00 is MISSED, never quietly moved
  const s = sortPending(NINE_AM, [{ id: "a", approvedAt: ms(nine, -1), lateOkFor: null }], nine, new Set())
  assert.equal(s.ready.length, 0)
  assert.deepEqual([s.held[0].why, s.held[0].wanted], ["missed", "2026-12-10"])
  // a line approved at exactly 9:00 is late for today, not ready for tomorrow's first call
  const late = sortPending(NINE_AM, [{ id: "a", approvedAt: nine, lateOkFor: null }], nine, new Set())
  assert.equal(late.held.length, 0)
  assert.equal(late.delivery.date, "2026-12-11")
})

test("a batch supplier exactly at its batch time and exactly at its cut-off", () => {
  const batchTime = at("2026-12-10", "15:30")
  const cutoff = at("2026-12-10", "16:00")
  const none = new Set<string>()
  assert.equal(batchState(WEEKDAY_BATCH, ms(batchTime, -1), none).state, "waiting")
  assert.equal(batchState(WEEKDAY_BATCH, batchTime, none).state, "send")
  const last = batchState(WEEKDAY_BATCH, ms(cutoff, -1), none)
  assert.equal(last.state, "send")
  assert.equal(last.delivery.date, "2026-12-11")
  // at the cut-off the next delivery takes over and its batch waits (desk shut at the weekend: Friday 3:30pm)
  const over = batchState(WEEKDAY_BATCH, cutoff, none)
  assert.equal(over.state, "waiting")
  assert.equal(over.delivery.date, "2026-12-14")
  assert.equal(over.delivery.sendAt?.toISOString(), at("2026-12-11", "15:30").toISOString())
  // sortPending agrees: a line approved at 15:59:59.999 and unsent at 16:00 is held as missed
  const s = sortPending(WEEKDAY_BATCH, [{ id: "a", approvedAt: ms(cutoff, -1), lateOkFor: null }], cutoff, none)
  assert.deepEqual([s.ready.length, s.held[0]?.why, s.held[0]?.wanted], [0, "missed", "2026-12-11"])
  // approved at exactly 16:00 it is late (needs a person), never silently sent for Monday
  const l = sortPending(WEEKDAY_BATCH, [{ id: "a", approvedAt: cutoff, lateOkFor: null }], cutoff, none)
  assert.deepEqual([l.ready.length, l.held[0]?.why, l.held[0]?.wanted], [0, "late", "2026-12-11"])
})

// ─── Christmas 2026 and the days around a holiday ───────────────────────────

test("Christmas: Christmas Eve evening, then every closed day in a row, lands on the next real delivery", () => {
  // Thu 24 Dec 4pm closes Tuesday 29th's email too (the desk is shut 25th to 28th)
  const eve = nextDelivery(WEEKDAY_BATCH, at("2026-12-24", "09:00"))
  assert.equal(eve.date, "2026-12-29")
  assert.equal(eve.cutoffDay, "2026-12-24")
  assert.equal(eve.sendAt?.toISOString(), at("2026-12-24", "15:30").toISOString())
  // Christmas Day itself, boxing day, the 28th: nothing can be emailed, next day is Tuesday 29th's only if the desk day has not passed
  for (const d of ["2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28"]) {
    const n = nextDelivery(WEEKDAY_BATCH, at(d, "10:00"))
    assert.ok(n.date >= "2026-12-30", `${d} -> ${n.date}`)
    assert.ok(!HOLIDAYS.includes(n.date), n.date)
    assert.ok(n.cutoffAt && n.cutoffAt.getTime() > at(d, "10:00").getTime(), `${d} cut-off must be ahead`)
  }
  // the chef's expectation (soonest the truck comes) is still the first open weekday
  assert.equal(soonestDelivery(WEEKDAY_BATCH, at("2026-12-25", "10:00")), "2026-12-29")
})

test("a Friday-only supplier skips two closed Fridays in a row (25 Dec and 1 Jan)", () => {
  const FRI_ONLY: SupplierSchedule = { cutoff: "12:00", cutoffSameDay: false, sendMode: "ON_APPROVE", batchAt: null, deliveryDays: [5], closedDates: HOLIDAYS }
  const d = nextDelivery(FRI_ONLY, at("2026-12-20", "09:00"))
  assert.equal(d.date, "2027-01-08")
  assert.equal(d.cutoffDay, "2027-01-07")
  assert.equal(soonestDelivery(FRI_ONLY, at("2026-12-20", "09:00")), "2027-01-08")
})

test("the delivery the day after a public holiday: the cut-off falls back past the holiday to the last open day", () => {
  // Fri 1 Jan 2027 is a holiday. A Mon-Fri desk delivering Sat is unusual; use Mon 4 Jan with a weekday desk.
  const d = deliveryOn(WEEKDAY_BATCH, "2027-01-04")
  // Sun 3rd, Sat 2nd shut, Fri 1st holiday, so Thursday 31 Dec
  assert.equal(d.cutoffDay, "2026-12-31")
  assert.equal(d.cutoffAt?.toISOString(), at("2026-12-31", "16:00").toISOString())
  // Wed 30 Dec 5pm: Thursday's email closed at 4pm that day... no, Wed 30 4pm. So the next that still makes it is Mon 4 Jan, by Thu 31 Dec 4pm
  const n = nextDelivery(WEEKDAY_BATCH, at("2026-12-30", "17:00"))
  assert.equal(n.date, "2027-01-04")
  assert.equal(n.cutoffAt?.toISOString(), at("2026-12-31", "16:00").toISOString())
  // Thu 31 Dec at 4pm sharp: Monday's email has closed, Tuesday 5 Jan takes over (cut-off Monday 4 Jan 4pm)
  assert.equal(nextDelivery(WEEKDAY_BATCH, at("2026-12-31", "16:00")).date, "2027-01-05")
})

test("Anzac Day 2027 is a Sunday, Monday 26 Apr is the holiday: the Monday's order is due the Thursday before", () => {
  const d = deliveryOn(WEEKDAY_BATCH, "2027-04-27")
  // Tue 27 Apr: cut-off Mon 26 (holiday) -> Sun -> Sat -> Fri 23 Apr
  assert.equal(d.cutoffDay, "2027-04-23")
})

test("a same-day supplier on Christmas Eve evening goes to the first open weekday", () => {
  const n = nextDelivery(NINE_AM, at("2026-12-24", "18:00"))
  assert.equal(n.date, "2026-12-29")
  assert.equal(n.cutoffDay, "2026-12-29")
})

test("the supplier's own '+' reopens a public holiday for delivery and for the desk", () => {
  const open = closedDatesFor(["+2026-12-26"])
  const s: SupplierSchedule = { ...TWICE_WEEK, deliveryDays: [6], closedDates: open }
  // Sat 26 Dec delivers because this supplier said so
  assert.equal(nextDelivery(s, at("2026-12-24", "09:00")).date, "2026-12-26")
})

// ─── no delivery days, no cut-off ───────────────────────────────────────────

test("a supplier with no delivery days and no cut-off: tomorrow, open until the end of today, never earlier", () => {
  for (const hm of ["00:00", "12:00", "23:59"]) {
    const d = nextDelivery(NO_DAYS_NO_CUTOFF, at("2026-12-10", hm))
    assert.equal(d.date, "2026-12-11", hm)
    assert.equal(d.cutoffAt, null)
    assert.equal(closesAt(d).toISOString(), at("2026-12-11", "00:00").toISOString())
  }
  // a minute after Brisbane midnight it is the next day's order
  assert.equal(nextDelivery(NO_DAYS_NO_CUTOFF, at("2026-12-11", "00:01")).date, "2026-12-12")
  assert.equal(soonestDelivery(NO_DAYS_NO_CUTOFF, at("2026-12-10", "23:59")), "2026-12-11")
})

test("no delivery days listed still skips a closed day", () => {
  const s: SupplierSchedule = { ...NO_DAYS_NO_CUTOFF, closedDates: ["2026-12-11"] }
  assert.equal(nextDelivery(s, at("2026-12-10", "10:00")).date, "2026-12-12")
  assert.equal(soonestDelivery(s, at("2026-12-10", "10:00")), "2026-12-12")
})

test("no cut-off, a line approved just before midnight and still unsent after it is held as missed, not sent", () => {
  const approved = at("2026-12-10", "23:59")
  const early = sortPending(NO_DAYS_NO_CUTOFF, [{ id: "a", approvedAt: approved, lateOkFor: null }], at("2026-12-10", "23:59"), new Set())
  assert.deepEqual([early.ready.length, early.delivery.date], [1, "2026-12-11"])
  const next = sortPending(NO_DAYS_NO_CUTOFF, [{ id: "a", approvedAt: approved, lateOkFor: null }], at("2026-12-11", "00:05"), new Set())
  assert.deepEqual([next.ready.length, next.held[0]?.why, next.held[0]?.wanted], [0, "missed", "2026-12-11"])
})

test("a cut-off with no delivery days: any day, but the cut-off still applies", () => {
  const s: SupplierSchedule = { ...NO_DAYS_NO_CUTOFF, cutoff: "14:00" }
  assert.equal(nextDelivery(s, at("2026-12-10", "13:59")).date, "2026-12-11")
  assert.equal(nextDelivery(s, at("2026-12-10", "14:00")).date, "2026-12-12")
})

// ─── sortPending with mixed lines ───────────────────────────────────────────

test("mixed lines at once: on time, late, missed, released and no approval time", () => {
  const now = at("2026-12-10", "16:05") // Thu, just past Bidfood-style 4pm
  const lines = [
    { id: "no-approval-time", approvedAt: null as Date | null, lateOkFor: null as string | null }, // no approval time = approved now (after 4pm), so late for Friday
    { id: "late", approvedAt: at("2026-12-10", "16:01"), lateOkFor: null },
    { id: "missed", approvedAt: at("2026-12-10", "10:00"), lateOkFor: null },
    { id: "released-mon", approvedAt: at("2026-12-10", "16:01"), lateOkFor: "2026-12-14" },
    { id: "released-stale", approvedAt: at("2026-12-09", "16:01"), lateOkFor: "2026-12-11" },
  ]
  const s = sortPending(WEEKDAY_BATCH, lines, now, new Set())
  assert.equal(s.delivery.date, "2026-12-14")
  assert.deepEqual(s.ready.map((l) => l.id).sort(), ["released-mon"])
  assert.deepEqual(
    s.held.map((h) => [h.line.id, h.why, h.wanted]).sort(),
    [["late", "late", "2026-12-11"], ["missed", "missed", "2026-12-11"], ["no-approval-time", "late", "2026-12-11"], ["released-stale", "missed", "2026-12-11"]]
  )
  // every line lands in exactly one bucket
  assert.equal(s.ready.length + s.held.length, lines.length)
})

test("nothing to sort is nothing to send", () => {
  const s = sortPending(WEEKDAY_BATCH, [], at("2026-12-10", "10:00"), new Set())
  assert.deepEqual([s.ready.length, s.held.length], [0, 0])
})

test("lateOkFor for a day earlier than the next delivery is held, one for exactly the next delivery is ready", () => {
  const now = at("2026-12-10", "16:30")
  const s = sortPending(WEEKDAY_BATCH, [
    { id: "exact", approvedAt: at("2026-12-10", "16:10"), lateOkFor: "2026-12-14" },
    { id: "stale", approvedAt: at("2026-12-10", "16:10"), lateOkFor: "2026-12-11" },
  ], now, new Set())
  assert.deepEqual(s.ready.map((l) => l.id), ["exact"])
  assert.deepEqual(s.held.map((h) => [h.line.id, h.why]), [["stale", "missed"]])
})

test("the extra flag follows the delivery an email can still reach, not the day the line was wanted", () => {
  const now = at("2026-12-10", "16:30")
  const s = sortPending(WEEKDAY_BATCH, [{ id: "a", approvedAt: at("2026-12-10", "16:10"), lateOkFor: "2026-12-14" }], now, new Set(["2026-12-11"]))
  assert.equal(s.extra, false)
  assert.equal(sortPending(WEEKDAY_BATCH, [{ id: "a", approvedAt: at("2026-12-10", "16:10"), lateOkFor: "2026-12-14" }], now, new Set(["2026-12-14"])).extra, true)
})

// ─── parseSending with junk ─────────────────────────────────────────────────

test("parseSending: junk is always off", () => {
  const junk: Array<string | null | undefined> = [undefined, null, "", " ", "live", "live:", "trial:", "live: ", "off", "live:nonsense", "trial:nonsense", "live:2026-13-45T00:00:00Z", " live:2026-12-05T00:00:00.000Z", "live :2026-12-05T00:00:00.000Z", "Live:2026-12-05T00:00:00.000Z", "TRIAL:2026-12-05T00:00:00.000Z", "other:2026-12-05T00:00:00.000Z", "live:live:2026-12-05T00:00:00.000Z"]
  for (const j of junk) {
    const p = parseSending(j)
    assert.deepEqual([p.mode, p.live, p.active, p.since], ["off", false, false, null], JSON.stringify(j))
  }
})

test("parseSending: a trial is never live, a live is never a trial", () => {
  const t = parseSending("trial:2026-12-05T00:00:00.000Z")
  assert.deepEqual([t.mode, t.live, t.active], ["trial", false, true])
  const l = parseSending("live:2026-12-05T00:00:00.000Z")
  assert.deepEqual([l.mode, l.live, l.active], ["live", true, true])
})

// ─── emailSupplierFrom with malformed config ────────────────────────────────

const baseRow = {
  id: "sup-1",
  name: "Example Produce Co",
  orderChannel: "EMAIL",
  orderEmail: "orders@example.com",
  orderCc: null,
  orderNote: null,
  orderCutoff: "11:30",
  cutoffSameDay: false,
  orderSendMode: "ON_APPROVE",
  orderBatchAt: null,
  orderVenues: { BURLEIGH: { account: "ACC-1", deliveryDays: [2, 5] } },
}

test("malformed orderVenues never throws and never invents a venue", () => {
  const bad: unknown[] = [null, "a string", "{\"BURLEIGH\":{}}", 42, true, [], [{ BURLEIGH: {} }], {}, { BURLEIGH: null }, { BURLEIGH: "x" }, { BURLEIGH: 7 }, { BURLEIGH: [] }, { NOWHERE: { account: "z" } }, { burleigh: { account: "z" } }]
  for (const b of bad) {
    const s = emailSupplierFrom({ ...baseRow, orderVenues: b as null })
    assert.ok(s, JSON.stringify(b))
    for (const v of Object.keys(s!.venues)) assert.ok(v === "BURLEIGH", `${JSON.stringify(b)} made ${v}`)
  }
  // a JSON string (not an object) is not parsed for them: no venues, so the app can never auto-send it
  assert.deepEqual(emailSupplierFrom({ ...baseRow, orderVenues: "{\"BURLEIGH\":{\"account\":\"A\"}}" as unknown as null })!.venues, {})
  assert.deepEqual(emailSupplierFrom({ ...baseRow, orderVenues: null })!.venues, {})
})

test("malformed venue fields fall back to safe values", () => {
  const s = emailSupplierFrom({
    ...baseRow,
    orderVenues: {
      BURLEIGH: { account: 12345, name: ["x"], deliveryDays: "2,5", depts: "KITCHEN" },
      BEACH_HOUSE: { account: "  ", name: "  ", deliveryDays: [0, 8, 1.5, "3", null, 4], depts: { KITCHEN: null, PASTRY: "x", COFFEE_BAR: { account: 5 }, FRONT_OF_HOUSE: { account: " F1 ", name: " Front " } } },
    } as unknown as null,
  })!
  const bu = s.venues.BURLEIGH!
  assert.equal(bu.account, null)
  assert.equal(bu.name, "Tarte Bakery")
  assert.deepEqual(bu.schedule.deliveryDays, [])
  assert.deepEqual(bu.depts, {})
  const bh = s.venues.BEACH_HOUSE!
  assert.equal(bh.account, null)
  assert.equal(bh.name, "Tarte Beach House")
  assert.deepEqual(bh.schedule.deliveryDays, [4])
  assert.deepEqual(Object.keys(bh.depts).sort(), ["COFFEE_BAR", "FRONT_OF_HOUSE"])
  assert.deepEqual(bh.depts.COFFEE_BAR, { account: null, name: "Tarte Beach House" })
  assert.deepEqual(bh.depts.FRONT_OF_HOUSE, { account: "F1", name: "Front" })
})

test("an unconfirmed supplier is never confirmed by its config alone", () => {
  assert.equal(emailSupplierFrom({ ...baseRow })!.confirmed, false)
  assert.equal(emailSupplierFrom({ ...baseRow, orderConfirmedAt: undefined })!.confirmed, false)
  assert.equal(emailSupplierFrom({ ...baseRow, orderConfirmedAt: null })!.confirmed, false)
  assert.equal(emailSupplierFrom({ ...baseRow, orderConfirmedAt: new Date("2026-12-01T00:00:00Z") })!.confirmed, true)
})

test("no usable order address or channel: never an email supplier", () => {
  assert.equal(emailSupplierFrom({ ...baseRow, orderEmail: null }), null)
  assert.equal(emailSupplierFrom({ ...baseRow, orderEmail: "not an address" }), null)
  assert.equal(emailSupplierFrom({ ...baseRow, orderChannel: null }), null)
  assert.equal(emailSupplierFrom({ ...baseRow, orderChannel: "email" }), null)
})

test("send mode text is exact: only BATCH batches", () => {
  assert.equal(emailSupplierFrom({ ...baseRow, orderSendMode: "BATCH", orderBatchAt: "15:30" })!.sendMode, "BATCH")
  assert.equal(emailSupplierFrom({ ...baseRow, orderSendMode: "ON_APPROVE" })!.sendMode, "ON_APPROVE")
  assert.equal(emailSupplierFrom({ ...baseRow, orderSendMode: "" })!.sendMode, "ON_APPROVE")
})

test("closed dates: dedupe, sort, ignore junk, and a '+' for a day that was never a holiday changes nothing", () => {
  const hol = ["2026-12-25", "2026-12-26"]
  assert.deepEqual(closedDatesFor(["2026-12-25", "2026-12-25"], hol), ["2026-12-25", "2026-12-26"])
  assert.deepEqual(closedDatesFor(["+2026-12-30"], hol), ["2026-12-25", "2026-12-26"])
  assert.deepEqual(closedDatesFor(["2026-2-5", "25/12/2026", "", "   ", "+", "+junk"], hol), ["2026-12-25", "2026-12-26"])
  assert.deepEqual(closedDatesFor([], hol), ["2026-12-25", "2026-12-26"])
  assert.deepEqual(closedDatesFor(undefined, []), [])
  // Christmas 2026 as shipped
  for (const d of ["2026-12-25", "2026-12-26", "2026-12-28"]) assert.ok(closedDatesFor(null).includes(d), d)
})

// ─── reply classifier, refs ─────────────────────────────────────────────────

test("classifyReply: odd inputs do not throw and a normal supplier reply is a reply", () => {
  assert.equal(classifyReply("", ""), "reply")
  assert.equal(classifyReply("MAILER-DAEMON@example.com", ""), "bounce")
  assert.equal(classifyReply("Sam <sam@example.com>", "Re: Order: Tarte Bakery, delivery Fri 11 Dec"), "reply")
  assert.equal(classifyReply("Sam <sam@example.com>", "Out of Office: Order"), "auto")
  assert.equal(classifyReply("Sam <sam@example.com>", "Autoreply: Order"), "auto")
  assert.equal(classifyReply("Sam <sam@example.com>", "Delivery has failed: Order"), "bounce")
})

test("orderRef and message id survive odd ids", () => {
  assert.equal(orderRef("ab"), "TK-AB")
  assert.equal(orderRef("a-b_c d1234567"), "TK-234567")
  assert.equal(orderMessageId("a b-c", 1), "<order-abc-1@kitchen.tarte.com.au>")
})

// ─── card words: nothing that failed reads as fine ──────────────────────────

test("every failed or unsent state is red or amber with something to do, whatever the inputs", () => {
  const now = at("2026-12-10", "16:30")
  for (const fallback of [null, "", "   ", "Order on the supplier's website."]) {
    for (const sendingOn of [true, false]) {
      for (const attempts of [0, 1, 5]) {
        const w = unsentWords({ supplier: "Example Produce Co", attempts, closes: null, sendingOn, fallback, now })
        assert.equal(w.tone, "bad")
        assert.match(w.headline, /^NOT sent/)
        assert.ok(w.detail && w.detail.length > 0)
        assert.doesNotMatch(w.detail!, /undefined|null/)
      }
    }
    for (const why of ["late", "missed"] as const) {
      const w = heldWords({ supplier: "Example Produce Co", why, wanted: "2026-12-11", next: "2026-12-14", fallback, now })
      assert.equal(w.tone, "bad")
      assert.match(w.headline, /^NOT sent/)
      assert.doesNotMatch(w.detail ?? "", /undefined|null|\(\)/)
    }
    const b = bouncedWords({ supplier: "Example Produce Co", fallback })
    assert.equal(b.tone, "bad")
    assert.doesNotMatch(b.detail ?? "", /undefined|null|\(\)/)
  }
  // switched off: the card never promises a retry
  assert.doesNotMatch(unsentWords({ supplier: "X", attempts: 2, closes: now, sendingOn: false, fallback: null, now }).detail!, /keeps trying/)
  // a reply from the supplier is never plain green
  assert.equal(sentWords({ supplier: "X", at: now, deliveryDate: null, now, reply: true }).tone, "wait")
  // a trial is never green and says the supplier did not get it
  const t = trialWords({ supplier: "X", at: now, now })
  assert.equal(t.tone, "wait")
  assert.match(t.headline, /has NOT got/)
})

test("ready and waiting cards for a delivery with no send time do not print 'undefined' or an invalid date", () => {
  const d = deliveryOn(NO_DAYS_NO_CUTOFF, "2026-12-11")
  const now = at("2026-12-10", "10:00")
  const w = waitingWords({ supplier: "X", delivery: d, now })
  assert.match(w.headline, /on the next run/)
  assert.doesNotMatch(w.headline, /undefined|NaN|Invalid/)
  for (const cronStale of [true, false]) {
    const r = readyWords({ supplier: "X", delivery: d, now, cronStale })
    assert.equal(r.tone, "wait")
    assert.doesNotMatch(`${r.headline} ${r.detail}`, /undefined|NaN|Invalid/)
  }
})

test("the approve-by line is red whenever email can no longer make the day the truck comes", () => {
  // Thursday 12:00, Friday delivery from a Tue/Fri 11:30 supplier: email lands the next Tuesday, truck still Friday
  const w = deadlineWords({ supplier: "X", schedule: TWICE_WEEK, now: at("2026-12-10", "12:00"), fallback: null })
  assert.equal(w.tone, "bad")
  assert.match(w.text, /Too late/)
  // one minute before the cut-off it is plain, and names the cut-off
  const ok = deadlineWords({ supplier: "X", schedule: TWICE_WEEK, now: at("2026-12-10", "11:29"), fallback: null })
  assert.equal(ok.tone, "plain")
  assert.match(ok.text, /11:30am/)
  // exactly at the cut-off it is red
  assert.equal(deadlineWords({ supplier: "X", schedule: TWICE_WEEK, now: at("2026-12-10", "11:30"), fallback: null }).tone, "bad")
  // no cut-off known: no invented time
  const none = deadlineWords({ supplier: "X", schedule: NO_DAYS_NO_CUTOFF, now: at("2026-12-10", "12:00"), fallback: null })
  assert.equal(none.tone, "plain")
  assert.doesNotMatch(none.text, /undefined|NaN|Invalid/)
})

// ─── supplier email ─────────────────────────────────────────────────────────

const mail = {
  supplierName: "The Example Fish Co",
  venueName: "Tarte Bakery",
  address: "1 Test Street, Testville QLD 4000",
  account: "TEST01",
  deliveryDate: "2026-12-11",
  lines: [{ code: "T-1", name: "Fish — fillet", packSize: "5 kg", quantity: 2 }],
}

test("a trial email says in both subject and body that the supplier did not get it, extra or not", () => {
  for (const extra of [false, true]) {
    const e = supplierOrderEmail({ ...mail, extra, trialFor: "orders@example.com" })
    assert.match(e.subject, /^TRIAL, not sent to Example Fish Co: /)
    assert.match(e.body, /^TRIAL RUN\. This email was NOT sent to the supplier\. It would have gone to orders@example\.com\./)
    assert.equal(e.subject.includes("Extra order"), extra)
  }
  // blank trial address is not a trial
  assert.doesNotMatch(supplierOrderEmail({ ...mail, trialFor: "   " }).subject, /TRIAL/)
})

test("an extra order says add, never replace; a normal one says deliver", () => {
  assert.match(supplierOrderEmail({ ...mail, extra: true }).body, /add the order below to the one we sent earlier.*extra, not a replacement/)
  assert.doesNotMatch(supplierOrderEmail({ ...mail }).body, /extra, not a replacement/)
})

test("blank account, whitespace ref and long notes: a clean email with no long dashes", () => {
  const e = supplierOrderEmail({ ...mail, account: "   ", orderRef: "  ", notes: "Leave at back door — ring twice", lines: [{ code: "  ", name: "A–B", packSize: null, quantity: 1, note: "x".repeat(300) }] })
  assert.doesNotMatch(e.subject, /account/)
  assert.doesNotMatch(e.body, /Account:|Our ref:/)
  assert.doesNotMatch(e.body + e.subject, /[–—]/)
  assert.match(e.body, /Notes: Leave at back door - ring twice/)
  const row = e.body.split("\n").find((l) => l.includes("A - B"))!
  assert.ok(row.length < 200, "a note is cut to 160 characters")
  assert.doesNotMatch(row, /\[/)
})

test("an order with no lines still carries the date and address (the sender must never build one, but it must not crash)", () => {
  const e = supplierOrderEmail({ ...mail, lines: [] })
  assert.match(e.body, /Delivery date: Friday 11 December 2026/)
  assert.match(e.body, /Deliver to: 1 Test Street/)
})

// ─── Second pass (test-guard, 10 Dec 2026): settings and failures that must never quietly switch emails on ───

test("parseSending: trailing space or newline, a lowercase z, extra digits, an impossible date: all off", () => {
  const good = "2026-12-10T08:03:09.533Z"
  assert.equal(parseSending(`live:${good}`).live, true)
  for (const v of [`live:${good} `, `live:${good}\n`, `live:${good.toLowerCase()}`, "live:2026-12-10T08:03:09.5339Z", "live:2026-13-10T08:03:09.000Z", "live:2026-12-10T25:03:09.000Z", "live:", "live", "live:live:2026-12-10T08:03:09.000Z", "live:+2026-12-10T08:03:09.000Z", `trial:${good}+10:00`]) {
    const p = parseSending(v)
    assert.equal(p.live, false, v)
    assert.equal(p.active, false, v)
    assert.equal(p.mode, "off", v)
    assert.equal(p.since, null, v)
  }
})

const sched = (over: Record<string, unknown> = {}) =>
  ({ orderCutoff: "16:00", orderSendMode: "BATCH", orderBatchAt: "15:30", orderVenues: { BURLEIGH: { account: "100002", deliveryDays: [1, 2, 3] } }, ...over }) as Parameters<typeof scheduleProblem>[0]

test("scheduleProblem: midnight cut-off, a batch one minute before, a batch one minute after", () => {
  // 00:00 is a real time (zero minutes), not "missing".
  assert.equal(scheduleProblem(sched({ orderCutoff: "00:00", orderSendMode: "ON_APPROVE", orderBatchAt: null })), null)
  // A batch cannot be before a midnight cut-off.
  assert.ok(scheduleProblem(sched({ orderCutoff: "00:00", orderBatchAt: "00:00" })))
  assert.equal(scheduleProblem(sched({ orderBatchAt: "15:59" })), null)
  assert.ok(scheduleProblem(sched({ orderBatchAt: "16:01" })))
  assert.ok(scheduleProblem(sched({ orderBatchAt: "16:00" })))
  // Unreadable times and clock values off the dial.
  for (const t of ["24:00", "16:60", "", "  ", "16", "4pm"]) {
    assert.ok(scheduleProblem(sched({ orderCutoff: t })), `cutoff ${JSON.stringify(t)}`)
    assert.ok(scheduleProblem(sched({ orderBatchAt: t })), `batch ${JSON.stringify(t)}`)
  }
  // A batch time left over from an older setup does not matter once it sends on approval.
  assert.equal(scheduleProblem(sched({ orderSendMode: "ON_APPROVE", orderBatchAt: "99:99" })), null)
})

test("scheduleProblem: venues that are empty, wrong shape, or half-broken", () => {
  assert.ok(scheduleProblem(sched({ orderVenues: null })))
  assert.ok(scheduleProblem(sched({ orderVenues: undefined })))
  assert.ok(scheduleProblem(sched({ orderVenues: {} })))
  assert.ok(scheduleProblem(sched({ orderVenues: [] })))
  assert.ok(scheduleProblem(sched({ orderVenues: [{ BURLEIGH: {} }] })))
  assert.ok(scheduleProblem(sched({ orderVenues: 5 })))
  assert.ok(scheduleProblem(sched({ orderVenues: { BURLEIGH: null } })))
  assert.ok(scheduleProblem(sched({ orderVenues: { BURLEIGH: [] } })))
  // One good venue does not hide a broken one next to it.
  assert.ok(scheduleProblem(sched({ orderVenues: { BURLEIGH: { deliveryDays: [1] }, BEACH_HOUSE: { deliveryDays: "mon" } } })))
  // An unknown venue key beside a good one is ignored (it is never emailed anyway).
  assert.equal(scheduleProblem(sched({ orderVenues: { BURLEIGH: { deliveryDays: [1] }, NOWHERE: { deliveryDays: "mon" } } })), null)
  // Delivery days: missing, null and an empty list all mean "any day" (the app treats them the same way); bad entries do not.
  for (const d of [undefined, null, []]) assert.equal(scheduleProblem(sched({ orderVenues: { BURLEIGH: { deliveryDays: d } } })), null, JSON.stringify(d))
  for (const d of [[0], [8], [1.5], ["1"], [null], [1, "2"], {}, 3, true]) assert.ok(scheduleProblem(sched({ orderVenues: { BURLEIGH: { deliveryDays: d } } })), JSON.stringify(d))
})

test("a supplier with an unreadable schedule is never confirmed, even with the tick", () => {
  const base = { id: "s9", name: "Test Produce Co", orderChannel: "EMAIL", orderEmail: "orders@example.com", orderCc: null, orderNote: null, cutoffSameDay: false, orderConfirmedAt: new Date("2026-12-01T00:00:00Z"), ...sched() } as unknown as Parameters<typeof emailSupplierFrom>[0]
  assert.equal(emailSupplierFrom(base)!.confirmed, true)
  assert.equal(emailSupplierFrom({ ...base, orderCutoff: "00:00", orderBatchAt: "00:00" })!.confirmed, false)
  assert.equal(emailSupplierFrom({ ...base, orderVenues: null })!.confirmed, false)
  assert.equal(emailSupplierFrom({ ...base, orderConfirmedAt: null })!.confirmed, false)
})

test("sendInDoubt: only an exact plain refusal is a clean no; case, prefixes and odd spacing lean towards 'maybe sent'", () => {
  // Surrounding whitespace is ignored.
  assert.equal(sendInDoubt("  Gmail send failed (400): bad request \n"), false)
  // A 5xx, a 3-digit code that is not 4xx, or a code with no number: in doubt.
  for (const e of ["Gmail send failed (500)", "Gmail send failed (302)", "Gmail send failed (4): x", "Gmail send failed (4000)", "Gmail send failed 400", "Gmail send failed ()"]) assert.equal(sendInDoubt(e), true, e)
  // Different case or a wrapper in front: cannot be sure it was a refusal, so in doubt (the safe way round: no second email).
  for (const e of ["gmail send failed (400): x", "GMAIL SEND FAILED (400)", "Error: Gmail send failed (400): x", "Order 12: Gmail send failed (400)", "no gmail connection", "Request timed out. Gmail send failed (400)"]) assert.equal(sendInDoubt(e), true, e)
  // Whitespace-only is the same as nothing: not in doubt.
  assert.equal(sendInDoubt("   "), false)
  assert.equal(sendInDoubt(undefined), false)
})

test("readyWords: red exactly at the overdue limit, not a second before, and never from junk", () => {
  const d = nextDelivery(WEEKDAY_BATCH, at("2026-12-10", "15:40"))
  const now = at("2026-12-10", "16:00")
  const w = (overdueMin?: number) => readyWords({ supplier: "Test Dairy", delivery: d, now, cronStale: false, overdueMin })
  assert.equal(OVERDUE_MIN, 20)
  assert.equal(w(19.99).tone, "wait")
  assert.equal(w(20).tone, "bad")
  assert.equal(w(20.01).tone, "bad")
  assert.equal(w(0).tone, "wait")
  assert.equal(w(-5).tone, "wait")
  assert.equal(w(undefined).tone, "wait")
  assert.equal(w(Number.NaN).tone, "wait")
  assert.equal(w(Infinity).tone, "bad")
  // The red card never promises it is on its way.
  assert.doesNotMatch(`${w(20).headline} ${w(20).detail}`, /next run|within 15 minutes|undefined|NaN/)
  // 20.4 minutes is shown as 20, never as a figure that contradicts the limit.
  assert.match(w(20.4).detail!, /waiting 20 minutes/)
})

test("trial wording: no time and a time, neither ever says it went to the supplier", () => {
  const now = at("2026-12-10", "15:40")
  const withTime = trialWords({ supplier: "Test Dairy", at: ms(now, -5 * 60_000), now })
  const noTime = trialWords({ supplier: "Test Dairy", at: null, now })
  for (const x of [withTime, noTime, trialPendingWords({ supplier: "Test Dairy" })]) {
    assert.match(x.headline, /^TRIAL\./)
    assert.match(x.headline, /NOT/)
    assert.notEqual(x.tone, "ok")
    assert.doesNotMatch(`${x.headline} ${x.detail}`, /undefined|null|Invalid Date|NaN/)
  }
})

test("classifyReply: spacing, case and sender decide bounce versus a person", () => {
  // "RE :" with a space: still a person replying, so not a bounce by subject.
  assert.equal(classifyReply("Sam <orders@example.com>", "RE : Order, delivery failed to arrive"), "reply")
  assert.equal(classifyReply("Sam <orders@example.com>", "  re: address not found"), "reply")
  assert.equal(classifyReply("Sam <orders@example.com>", "FW: Undeliverable"), "reply")
  // A mailer-daemon sender is a bounce whatever the subject says, in any case.
  assert.equal(classifyReply("MAILER-DAEMON@mail.example.com", "Re: Order: Tarte Bakery"), "bounce")
  assert.equal(classifyReply("Postmaster <postmaster@example.com>", "RE: hello"), "bounce")
  // A "Re:" buried later in the subject does not excuse a bounce.
  assert.equal(classifyReply("noreply@example.com", "Undeliverable: Re: Order"), "bounce")
  // "blocked" on its own no longer makes a bounce.
  assert.equal(classifyReply("Sam <orders@example.com>", "Thanks, the lane was blocked this morning"), "reply")
  assert.equal(classifyReply("", ""), "reply")
})

test("scheduleProblem: a send mode that is not exactly BATCH or ON_APPROVE is a problem", () => {
  for (const m of ["batch", "Batch", "on_approve", "ON APPROVE", " BATCH", "BATCH ", "IMMEDIATE"]) {
    assert.ok(scheduleProblem(sched({ orderSendMode: m, orderBatchAt: null })), `mode ${JSON.stringify(m)}`)
  }
  // No mode at all still means on approval, and the two real modes pass.
  assert.equal(scheduleProblem(sched({ orderSendMode: null, orderBatchAt: null })), null)
  assert.equal(scheduleProblem(sched({ orderSendMode: "ON_APPROVE", orderBatchAt: null })), null)
  assert.equal(scheduleProblem(sched({ orderSendMode: "BATCH" })), null)
})
