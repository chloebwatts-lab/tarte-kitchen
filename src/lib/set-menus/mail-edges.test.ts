import { test } from "node:test"
import assert from "node:assert/strict"
import { cancelThreads, resolveMailSetMenu, type MailSetMenu } from "./mail"
import { mergeSetMenus, planSetMenuLines, setMenuFeedItems, setMenuPastryLine, type NbiBookingIn, type SetMenuBooking } from "./rules"

// Made-up guests only: this repo is public.
const rec: MailSetMenu = { thread: "t1", msg: "m1", sentAt: "2026-12-30T09:00:00.000Z", menu: "lunch", date: "2027-01-16", startMinutes: 720, pax: 12, name: "Jo Sample", venue: "BEACH_HOUSE", space: null, emailHash: null, sentence: "booked in with the set lunch", cancelledAt: null }
const nbi: NbiBookingIn = { ref: "N1", date: "2027-01-16", time: "12:00:00", service: "Lunch", pax: 12, firstName: "Jo", lastName: "Sample", notes: "set lunch", tags: null, status: "Confirmed", seat: null }
const NOW = "2026-12-30T21:00:00+10:00"
const feed = (rows: SetMenuBooking[]) => setMenuFeedItems(rows, "2027-01-01", "2027-01-31").map((i) => [i.id, i.status])
const plan = (b: SetMenuBooking, was: SetMenuBooking) => planSetMenuLines([b], [setMenuPastryLine({ ...was, firm: true }, NOW)!], new Set(), "2026-12-30", NOW)

test("a to-do set menu that is only waiting for Now Book It leaves its pastry line alone; cancelled, the line is cancelled and keeps its words", () => {
  const todo = { ...rec, msg: "tasks" }
  const waiting = resolveMailSetMenu(todo, null)
  assert.deepEqual([waiting.live, waiting.firm], [true, false])
  assert.deepEqual(plan(waiting, waiting), [])
  const off = resolveMailSetMenu(cancelThreads([todo], [{ thread: "t1", date: rec.date, at: NOW }]).recs[0], null)
  const [a] = plan(off, waiting)
  assert.ok(a.kind === "update" && a.cancelled)
  assert.deepEqual(a.patch, { status: "cancelled", updatedAt: NOW })
})

test("pending turns to booked when it lands in Now Book It, on the same card and the same pastry line", () => {
  const before = resolveMailSetMenu(rec, null)
  const after = resolveMailSetMenu(rec, nbi)
  assert.deepEqual([feed([before]), feed([after])], [[["mail:t1", "lunch_pending"]], [["mail:t1", "lunch"]]])
  const [a] = plan(after, before)
  assert.ok(a.kind === "update" && !a.cancelled)
  assert.equal(a.patch.customer, "Set lunch: Jo Sample")
  assert.equal(a.patch.qty, undefined)
})

test("a function on another day cancelled after the same guest booked a set lunch: the set lunch stays on", () => {
  // The Hideout high tea on Sun 10 Jan is dropped; the reply books Sat 16 Jan instead; the manager presses Cancel an hour later.
  const { recs: [r], unsure } = cancelThreads([rec], [{ thread: "t1", date: "2027-01-10", at: "2026-12-30T20:00:00+10:00" }])
  assert.deepEqual(unsure, [])
  assert.deepEqual(feed(mergeSetMenus([nbi], [{ ...resolveMailSetMenu(r, nbi), sentAt: r.sentAt }])), [["mail:t1", "lunch"]])
})

test("a cancel with no day or no time, or before the booking: the set menu stays on and is said on the daily check", () => {
  const go = (c: { date: string; at: string }) => {
    const { recs, unsure } = cancelThreads([rec], [{ thread: "t1", ...c }])
    return [recs[0].cancelledAt, unsure.map((u) => u.why)]
  }
  const later = "2026-12-31T09:00:00.000Z"
  assert.deepEqual(go({ date: rec.date, at: later }), [later, []])
  assert.deepEqual(go({ date: "", at: later }), [null, ["a booking on the same email thread was cancelled, and it does not say which day"]])
  assert.deepEqual(go({ date: "", at: "" }), [null, ["a booking on the same email thread was cancelled, and it does not say which day"]])
  assert.deepEqual(go({ date: rec.date, at: "2026-12-28T09:00:00.000Z" }), [null, ["cancelled, then booked again in hello@"]])
})

// The assertion taken out of mail.test.ts. Tarte Inbox moves last_processed_at, a to-do's only time, each time a thread is opened or labelled
// (tarte-inbox src/pipeline.ts, "persist the freshest historyId"), so a later time on a to-do is not a new booking.
test("a cancelled booking whose email is only opened afterwards: its to-do set menu stays off", () => {
  const todo = { ...rec, msg: "tasks", sentAt: "2026-12-29T02:05:00.000Z" }
  const { recs, unsure } = cancelThreads([todo], [{ thread: "t1", date: rec.date, at: "2026-12-29T02:00:00.000Z" }])
  assert.deepEqual([recs[0].cancelledAt, unsure.map((u) => u.on)], ["2026-12-29T02:00:00.000Z", [false]], "off, and said on the daily check")
  // Invoiced again after the cancel: on.
  assert.equal(cancelThreads([todo], [{ thread: "t1", date: rec.date, at: "2026-12-29T02:00:00.000Z", again: true }]).recs[0].cancelledAt, null)
})
