import { test } from "node:test"
import assert from "node:assert/strict"
import { bouncedWords, deadlineWords, heldWords, manualWords, OVERDUE_MIN, placedWords, readyWords, sentWords, trialPendingWords, trialWords, unsentWords, waitingWords, whenText } from "./card-text"
import { aestInstant, nextDelivery, parseHm, type SupplierSchedule } from "./schedule"

// Thursday 10 Dec 2026, Brisbane.
const thu = (hm: string) => aestInstant("2026-12-10", parseHm(hm)!)
const BIDFOOD: SupplierSchedule = { cutoff: "16:00", cutoffSameDay: false, sendMode: "BATCH", batchAt: "15:30", deliveryDays: [1, 2, 3, 4, 5], deskDays: [1, 2, 3, 4, 5] }
const FERMEX: SupplierSchedule = { cutoff: "11:30", cutoffSameDay: false, sendMode: "ON_APPROVE", batchAt: null, deliveryDays: [2, 5] }
const NO_CUTOFF: SupplierSchedule = { cutoff: null, cutoffSameDay: false, sendMode: "ON_APPROVE", batchAt: null, deliveryDays: [] }

test("green only when it has really gone", () => {
  const sent = sentWords({ supplier: "Bidfood", at: thu("15:31"), deliveryDate: "2026-12-11", now: thu("15:40"), reply: false })
  assert.equal(sent.tone, "ok")
  assert.equal(sent.headline, "Emailed to Bidfood at 3:31pm for delivery tomorrow.")
  assert.equal(placedWords({ by: "Jose", at: thu("14:05"), via: "FRESHO", now: thu("15:00") }).headline, "Placed by Jose at 2:05pm (Fresho app).")
  assert.equal(placedWords({ by: null, at: thu("14:05"), via: "BY_HAND", now: thu("15:00") }).tone, "ok")
  // nothing else is ever green
  for (const w of [
    heldWords({ supplier: "Bidfood", why: "late", wanted: "2026-12-11", next: "2026-12-14", fallback: null, now: thu("16:30") }),
    heldWords({ supplier: "Bidfood", why: "missed", wanted: "2026-12-11", next: "2026-12-14", fallback: null, now: thu("16:30") }),
    unsentWords({ supplier: "Bidfood", attempts: 1, closes: thu("16:00"), sendingOn: true, fallback: null, now: thu("15:35") }),
    bouncedWords({ supplier: "Bidfood", fallback: null }),
    waitingWords({ supplier: "Bidfood", delivery: nextDelivery(BIDFOOD, thu("14:00")), now: thu("14:00") }),
    readyWords({ supplier: "Bidfood", delivery: nextDelivery(BIDFOOD, thu("15:40")), now: thu("15:40"), cronStale: false }),
    trialWords({ supplier: "Bidfood", at: thu("15:31"), now: thu("15:40") }),
    manualWords({ placeHow: "Order in the Fresho app" }),
  ]) {
    assert.notEqual(w.tone, "ok", w.headline)
  }
})

test("anything that will not arrive as expected is red and says what to do", () => {
  const late = heldWords({ supplier: "Bidfood", why: "late", wanted: "2026-12-11", next: "2026-12-14", fallback: "Bidfood website, open until 8pm.", now: thu("16:30") })
  assert.equal(late.tone, "bad")
  assert.equal(late.headline, "NOT sent. It was approved after Bidfood's email cut-off for tomorrow.")
  assert.equal(late.detail, "Choose one: email it for Mon 14 Dec instead, or order it another way now (Bidfood website, open until 8pm).")
  const missed = heldWords({ supplier: "Fermex", why: "missed", wanted: "2026-12-11", next: "2026-12-15", fallback: null, now: thu("12:00") })
  assert.equal(missed.headline, "NOT sent. This should have been emailed for tomorrow and was not.")
  assert.match(missed.detail!, /email it for Tue 15 Dec instead, or order it another way now\.$/)
  const unsent = unsentWords({ supplier: "Bidfood", attempts: 3, closes: thu("16:00"), sendingOn: true, fallback: null, now: thu("15:35") })
  assert.equal(unsent.tone, "bad")
  assert.equal(unsent.headline, "NOT sent. The email to Bidfood has not gone after 3 tries.")
  assert.match(unsent.detail!, /keeps trying until 4pm today\. Tap Send again, or order it another way now and tap "I ordered it another way"\.$/)
  // sending switched off with an order stuck: it will not go on its own
  assert.match(unsentWords({ supplier: "Bidfood", attempts: 1, closes: null, sendingOn: false, fallback: null, now: thu("15:35") }).detail!, /^Supplier emails are switched off, so it will not go\. Order it another way now/)
  const bounced = bouncedWords({ supplier: "Bidfood", fallback: "Bidfood website" })
  assert.equal(bounced.tone, "bad")
  assert.equal(bounced.detail, 'Order it another way now (Bidfood website), then tap "I ordered it another way".')
})

test("a trial never reads as sent: the supplier has NOT got it", () => {
  const t = trialWords({ supplier: "Bidfood", at: thu("15:31"), now: thu("15:40") })
  assert.equal(t.tone, "wait")
  assert.equal(t.headline, "TRIAL. Bidfood has NOT got this order.")
  assert.match(t.detail!, /our own inbox at 3:31pm as a test\. Place this order the usual way\.$/)
})

test("a supplier's reply turns a sent order amber so it is read", () => {
  assert.equal(sentWords({ supplier: "Bidfood", at: thu("15:31"), deliveryDate: "2026-12-11", now: thu("16:10"), reply: true }).tone, "wait")
})

test("waiting for the batch says when it goes and what day it lands", () => {
  const w = waitingWords({ supplier: "Bidfood", delivery: nextDelivery(BIDFOOD, thu("14:00")), now: thu("14:00") })
  assert.equal(w.headline, "Goes to Bidfood at 3:30pm today for delivery tomorrow.")
  assert.equal(w.tone, "plain")
})

test("the sender has gone quiet: an order that is due says to tap Send now", () => {
  const d = nextDelivery(BIDFOOD, thu("15:40"))
  assert.match(readyWords({ supplier: "Bidfood", delivery: d, now: thu("15:40"), cronStale: true }).detail!, /not running\. Tap Send now\./)
  assert.match(readyWords({ supplier: "Bidfood", delivery: d, now: thu("15:40"), cronStale: false }).detail!, /within 15 minutes/)
})

test("times read as a clock today and carry the day otherwise", () => {
  assert.equal(whenText(thu("15:31"), thu("16:00")), "3:31pm")
  assert.equal(whenText(thu("15:31"), aestInstant("2026-12-11", 540)), "3:31pm Thu 10 Dec")
})

test("the line over a supplier's items: approve by when, for which day", () => {
  assert.deepEqual(deadlineWords({ supplier: "Bidfood", schedule: BIDFOOD, now: thu("10:00"), fallback: null }), { text: "Approve by 3:30pm today for delivery tomorrow.", tone: "plain" })
  // after the batch time, the real cut-off
  assert.deepEqual(deadlineWords({ supplier: "Bidfood", schedule: BIDFOOD, now: thu("15:40"), fallback: null }), {
    text: "Approve by 4pm today for delivery tomorrow. Emailed as soon as you approve.",
    tone: "plain",
  })
  assert.deepEqual(deadlineWords({ supplier: "Fermex", schedule: FERMEX, now: thu("09:00"), fallback: null }), {
    text: "Approve by 11:30am today for delivery tomorrow. Emailed as soon as you approve.",
    tone: "plain",
  })
  assert.deepEqual(deadlineWords({ supplier: "Pacific", schedule: NO_CUTOFF, now: thu("09:00"), fallback: null }), { text: "Emailed as soon as you approve, for delivery tomorrow.", tone: "plain" })
})

test("past the cut-off the section is told BEFORE it approves, in red, with the way to get it sooner", () => {
  const w = deadlineWords({ supplier: "Bidfood", schedule: BIDFOOD, now: thu("16:05"), fallback: "Bidfood website, open until 8pm." })
  assert.equal(w.tone, "bad")
  assert.equal(w.text, "Too late to email Bidfood for tomorrow. By email it now lands Mon 14 Dec. Sooner: Bidfood website, open until 8pm.")
  // Saturday, weekday-only desk: Monday's email closed on Friday
  const sat = deadlineWords({ supplier: "Bidfood", schedule: BIDFOOD, now: aestInstant("2026-12-12", 600), fallback: null })
  assert.equal(sat.tone, "bad")
  assert.equal(sat.text, "Too late to email Bidfood for Mon 14 Dec. By email it now lands Tue 15 Dec.")
})

test("a same-morning cut-off reads plainly in the evening: tomorrow, by 9am", () => {
  const GCPF: SupplierSchedule = { cutoff: "09:00", cutoffSameDay: true, sendMode: "ON_APPROVE", batchAt: null, deliveryDays: [1, 2, 3, 4, 5], deskDays: [1, 2, 3, 4, 5] }
  assert.deepEqual(deadlineWords({ supplier: "Gold Coast Premium Foods", schedule: GCPF, now: thu("18:00"), fallback: "Phone the office." }), {
    text: "Approve by 9am tomorrow for delivery tomorrow. Emailed as soon as you approve.",
    tone: "plain",
  })
  assert.deepEqual(deadlineWords({ supplier: "Gold Coast Premium Foods", schedule: GCPF, now: thu("08:00"), fallback: null }), {
    text: "Approve by 9am today for delivery today. Emailed as soon as you approve.",
    tone: "plain",
  })
})


test("a due order that has sat for 20 minutes is NOT sent, in red; before that it is a wait", () => {
  const d = nextDelivery(BIDFOOD, thu("15:40"))
  const soon = readyWords({ supplier: "Bidfood", delivery: d, now: thu("15:40"), cronStale: false, overdueMin: OVERDUE_MIN - 1 })
  assert.equal(soon.tone, "wait")
  assert.match(soon.headline, /^Not sent yet\./)
  const late = readyWords({ supplier: "Bidfood", delivery: d, now: thu("15:55"), cronStale: false, overdueMin: 25 })
  assert.equal(late.tone, "bad")
  assert.match(late.headline, /^NOT sent\. Bidfood's order for tomorrow has not gone\./)
  assert.match(late.detail!, /waiting 25 minutes\. Tap Send now, or order it another way/)
  // No figure given: never red by accident.
  assert.equal(readyWords({ supplier: "Bidfood", delivery: d, now: thu("15:40"), cronStale: true }).tone, "wait")
})

test("in a trial nothing reads as going to the supplier", () => {
  const pending = trialPendingWords({ supplier: "Bidfood" })
  assert.equal(pending.headline, "TRIAL. Bidfood will NOT get this from the app.")
  assert.equal(pending.detail, "Place this order the usual way, then tap Placed.")
  assert.notEqual(pending.tone, "ok")
  // A trial order whose test email has not reached our inbox yet is still just a trial order to the chef.
  const unsent = trialWords({ supplier: "Bidfood", at: null, now: thu("15:40") })
  assert.equal(unsent.headline, "TRIAL. Bidfood has NOT got this order.")
  assert.equal(unsent.detail, "Place this order the usual way, then tap Placed.")
  assert.notEqual(unsent.tone, "ok")
  for (const w of [pending, unsent]) assert.doesNotMatch(`${w.headline} ${w.detail}`, /Goes to|Emailed to|undefined|null/)
})

test("an unsent order the app is not retrying never says it keeps trying", () => {
  const base = { supplier: "Bidfood", attempts: 1, closes: thu("16:00"), fallback: "Bidfood website, open until 8pm", now: thu("15:40") }
  const live = unsentWords({ ...base, sendingOn: true })
  assert.match(live.detail!, /The app keeps trying until/)
  const stale = unsentWords({ ...base, sendingOn: true, stale: true })
  assert.doesNotMatch(stale.detail!, /keeps trying/)
  assert.match(stale.detail!, /not trying this one again by itself\. Tap Send again, or /)
  const off = unsentWords({ ...base, sendingOn: false, stale: true })
  assert.match(off.detail!, /switched off, so it will not go/)
  for (const w of [live, stale, off]) assert.equal(w.tone, "bad")
})
