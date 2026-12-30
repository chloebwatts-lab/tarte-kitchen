import { test } from "node:test"
import assert from "node:assert/strict"
import {
  applyReply,
  cancelThreads,
  dayIn,
  emptyStore,
  guestOf,
  guestsIn,
  matchNbi,
  nameInTask,
  readBookingTasks,
  withTaskSetMenus,
  ownText,
  parseStore,
  pruneStore,
  readSetMenuReply,
  resolveMailSetMenu,
  timeIn,
  type MailSetMenu,
} from "./mail"
import { mergeSetMenus, planSetMenuLines, setMenuFeedItems, setMenuLabel, setMenuPastryLine, type NbiBookingIn } from "./rules"
import { setMenusNotFunctions, type FeedItem } from "@/lib/upcoming/merge"

// Made-up guests only: this repo is public.
const SENT = "2026-12-22T06:19:00Z" // Tue 22 Dec, 4:19pm Brisbane

test("hello@ reply: Shawna's Boxing Day example books a set lunch for 4 at 1pm", () => {
  const body = [
    "Hi Jo,",
    "",
    "Yes, we got it, thanks so much for following up! We'll get the four of you booked in for 1pm on Boxing Day, Saturday 26 December, with the set lunch",
    "and bottomless mimosas. We'll also let the team know it's a family reunion.",
    "",
    "The bottomless mimosas run for 75 minutes.",
    "",
    "On Tue, 22 Dec 2026 at 7:21 am, Jo Bloggs <jo@example.com>",
    "wrote:",
    "> Can we go ahead with 1pm- 3pm on Boxing Day for all four of us, with the $65 set lunch?",
  ].join("\n")
  const r = readSetMenuReply(body, SENT)
  assert.equal(r?.kind, "booked")
  if (r?.kind !== "booked") return
  assert.deepEqual([r.menu, r.date, r.startMinutes, r.pax, r.venue, r.space], ["lunch", "2026-12-26", 780, 4, "BEACH_HOUSE", null])
  assert.match(r.sentence, /booked in for 1pm on Boxing Day/)
})

test("hello@ reply: the ways the team books a set menu", () => {
  const book = (s: string, sent = "2026-10-22T01:46:00Z") => readSetMenuReply(s, sent)
  const a = book("I am pleased to confirm you are all booked in for 13 people with the set lunch for Saturday the 24th of October at 12:00pm.")
  assert.deepEqual(a?.kind === "booked" && [a.menu, a.date, a.startMinutes, a.pax], ["lunch", "2026-10-24", 720, 13])
  const b = book("Hey Sam,\n\nPerfect \u2013 we'll lock in 1:30pm on Saturday 5th December for 18 guests on the Set Lunch at $65pp.", "2026-10-14T02:46:00Z")
  assert.deepEqual(b?.kind === "booked" && [b.date, b.startMinutes, b.pax], ["2026-12-05", 810, 18])
  assert.doesNotMatch(b?.kind === "booked" ? b.sentence : "", /[\u2013\u2014]/)
  const c = book("Thanks for confirming - 21 adults and 3 high chairs all noted for Saturday 10 October at 12pm on the $65pp set lunch.", "2026-10-06T00:17:00Z")
  assert.deepEqual(c?.kind === "booked" && [c.date, c.startMinutes, c.pax], ["2026-10-10", 720, 21])
  const d = book("Lovely, you're all booked in for the Set Brunch in the Tea Garden on Sunday 10 January at 9am for 16 guests.", "2026-12-09T05:11:00Z")
  assert.deepEqual(d?.kind === "booked" && [d.menu, d.date, d.startMinutes, d.pax, d.venue, d.space], ["brunch", "2027-01-10", 540, 16, "TEA_GARDEN", "Tea Garden"])
  // Day in one sentence, the set menu in the next.
  const e = book("We have you down for Friday 8 January at 11.30am for six people. We've booked you in on the set brunch too.", "2026-12-28T00:00:00Z")
  assert.deepEqual(e?.kind === "booked" && [e.menu, e.date, e.startMinutes, e.pax], ["brunch", "2027-01-08", 690, 6])
})

test("hello@ reply: offers, questions, quotes and denials book nothing", () => {
  const none = (s: string) => assert.equal(readSetMenuReply(s, SENT), null, s)
  none("Our private room, The Hideout, is already booked that day, but we would love to host you in the Tea Garden instead with one of these set options: - Set Brunch in the Tea Garden $50pp - Set Lunch in the Tea Garden $60pp.")
  none("Given the 8:30am start, the Set Brunch is likely the right fit - but let us know which suits and we'll get it all noted down.")
  none("Would you like us to book you in for the set lunch on Saturday 9 January?")
  none("We have availability for the set lunch on Saturday 9 January at 1pm, just reply with your numbers and we'll get you booked in.")
  none("Thanks so much!\n\nOn Mon, 21 Dec 2026 at 9:00 am, Sam Example <sam@example.com> wrote:\n> We're booked in for the set lunch on 26 December at 1pm for 4.")
  none("No worries, we've booked you in for Saturday 9 January at 1pm without the set lunch, ordering from the menu on the day.")
  none("You're booked in for the set lunch, see you soon.") // no day named anywhere
})

test("hello@ reply: a cancel", () => {
  assert.deepEqual(readSetMenuReply("No worries at all, I've cancelled your booking for Saturday. Hope to see you another time.", SENT), { kind: "cancelled" })
  assert.equal(readSetMenuReply("Bookings can be cancelled up to 24 hours before without a charge.", SENT), null)
})

test("days, times and guests", () => {
  assert.equal(dayIn("Saturday 9 January", "2026-12-20"), "2027-01-09", "next January")
  assert.equal(dayIn("Saturday 19 December", "2026-12-22"), "2026-12-19", "a late reply about the weekend just gone")
  assert.equal(dayIn("December 31st", "2026-12-01"), "2026-12-31")
  assert.equal(dayIn("on 9/1/2027", "2026-12-01"), "2027-01-09")
  assert.equal(dayIn("New Year's Day", "2026-12-20"), "2027-01-01")
  assert.equal(dayIn("31 February", "2026-12-20"), null)
  assert.equal(dayIn("next week", "2026-12-20"), null)
  assert.equal(timeIn("at 12pm"), 720)
  assert.equal(timeIn("at 12am"), 0)
  assert.equal(timeIn("from 9.30am"), 570)
  assert.equal(timeIn("at midday"), 720)
  assert.equal(timeIn("for 75 minutes"), null)
  assert.equal(guestsIn("the twelve of you"), 12)
  assert.equal(guestsIn("a table for 8"), 8)
  assert.equal(guestsIn("21 adults and 3 high chairs"), 21)
  assert.equal(guestsIn("the bottomless mimosas run for 75 minutes"), null)
})

test("own words only: quoted and forwarded text is cut off", () => {
  const t = ownText("Thanks!\n\n-----Original Message-----\nFrom: someone\n\nbooked in for the set lunch")
  assert.equal(t, "Thanks!")
  assert.equal(ownText("Line one\nwraps here.\n\n> quoted\nNext para."), "Line one wraps here.\nNext para.")
})

test("the guest is the first address that is not ours", () => {
  assert.deepEqual(guestOf('"Jo Bloggs" <Jo.Bloggs@Example.com>, hello@tarte.com.au'), { email: "jo.bloggs@example.com", name: "Jo Bloggs" })
  assert.deepEqual(guestOf("hello@tarte.com.au, sam@example.com"), { email: "sam@example.com", name: null })
  assert.equal(guestOf("Shawna <shawna@tarte.com.au>"), null)
  assert.equal(guestOf(""), null)
})

const rec: MailSetMenu = {
  thread: "18f0a1b2c3d4e5f6",
  msg: "18f0a1b2c3d4e5f7",
  sentAt: "2026-12-22T06:19:00.000Z",
  menu: "lunch",
  date: "2026-12-26",
  startMinutes: 780,
  pax: 4,
  name: "Jo Bloggs",
  venue: "BEACH_HOUSE",
  space: null,
  emailHash: "abc123",
  sentence: "We'll get the four of you booked in for 1pm on Boxing Day, Saturday 26 December, with the set lunch and bottomless mimosas.",
  cancelledAt: null,
}
const nbi = (over: Partial<NbiBookingIn & { emailHash: string | null }>): NbiBookingIn & { emailHash: string | null } => ({
  ref: "60000001",
  date: "2026-12-26",
  time: "13:30:00",
  service: "Restaurant - Currumbin",
  pax: 5,
  firstName: "Jo",
  lastName: "Bloggs",
  notes: null,
  tags: null,
  status: "Confirmed",
  seat: "Main Dining Room",
  emailHash: "abc123",
  ...over,
})

test("matching to Now Book It: the same address nearest the day, else the surname on the day; never a high tea", () => {
  assert.equal(matchNbi(rec, [nbi({ ref: "1", date: "2026-12-30" }), nbi({ ref: "2" })])?.ref, "2")
  assert.equal(matchNbi(rec, [nbi({ ref: "1", date: "2027-01-10" })]), null, "more than a week away")
  assert.equal(matchNbi(rec, [nbi({ ref: "3", emailHash: null })])?.ref, "3", "by surname on the day")
  assert.equal(matchNbi(rec, [nbi({ ref: "4", emailHash: null, lastName: "Example" })]), null)
  assert.equal(matchNbi(rec, [nbi({ ref: "5", service: "Tea Garden High Tea" })]), null)
  assert.equal(matchNbi(rec, [nbi({ ref: "6", emailHash: null, pax: 4 }), nbi({ ref: "7", emailHash: null, pax: 2 })])?.ref, "6", "two of the surname: the one with the guests")
  // No name to go on (a booking task): the one booking of that size at that time.
  const task = { ...rec, name: "hello@ booking", emailHash: null, pax: 16, startMinutes: 540, date: "2027-01-10" }
  const shape = (over: Partial<NbiBookingIn & { emailHash: string | null }>) => nbi({ emailHash: null, lastName: "Sample", date: "2027-01-10", time: "09:15:00", pax: 15, ...over })
  assert.equal(matchNbi(task, [shape({ ref: "8" }), shape({ ref: "9", pax: 4 })])?.ref, "8")
  assert.equal(matchNbi(task, [shape({ ref: "8" }), shape({ ref: "10", pax: 16 })]), null, "two that fit: neither")
  assert.equal(matchNbi(task, [shape({ ref: "8", time: "11:00:00" })]), null, "too far from 9am")
  assert.equal(matchNbi(task, [shape({ ref: "8", status: "Cancelled" })]), null)
  // A named guest of 12: the one table of 12 at that time even under another surname.
  assert.equal(matchNbi({ ...rec, pax: 12 }, [nbi({ ref: "11", emailHash: null, lastName: "Example", pax: 12 })])?.ref, "11")
})

test("booking tasks: a set menu noted on a booking counts, a cancel cancels, a reply wins", () => {
  const at = "2026-12-09T05:11:00.000Z"
  const r = readBookingTasks(["Make sure the Sunday 10 January 2027, 9am Tea Garden booking shows 16 guests on the Set Brunch.", "Note the baby shower on the booking."], at)
  assert.deepEqual(r?.kind === "booked" && [r.menu, r.date, r.startMinutes, r.pax, r.venue], ["brunch", "2027-01-10", 540, 16, "TEA_GARDEN"])
  const r2 = readBookingTasks(["Note Set Lunch $69pp for 12 guests on the Tue 22 Dec 1pm booking (Sam Example)."], "2026-12-21T23:36:00.000Z")
  assert.deepEqual(r2?.kind === "booked" && [r2.menu, r2.date, r2.startMinutes, r2.pax], ["lunch", "2026-12-22", 780, 12])
  assert.deepEqual(readBookingTasks(["Cancel the Saturday 9 January booking for Sam Example (set lunch)."], at), { kind: "cancelled" })
  assert.equal(readBookingTasks(["Cancel any booking or hold entered for Sam Example (about 25 guests, set brunch) on Thu 19/11 at 11am, if one was made."], at), null, "a maybe")
  assert.equal(readBookingTasks(["Ask whether they want the set lunch on Saturday 9 January."], at), null, "not about a booking")
  assert.equal(readBookingTasks(["Note on the Saturday 9 January booking: no set lunch, a la carte."], at), null)
  assert.equal(nameInTask("Note Set Lunch for 12 guests on the Tue 22 Dec 1pm booking (Sam Example), pending."), "Sam Example")
  assert.equal(nameInTask("Make sure the booking shows 16 guests"), null)

  const merged = withTaskSetMenus([rec], [
    { thread: "t-task", processedIso: at, tasks: ["Note Set Lunch $69pp for 12 guests on the Tue 22 Dec 1pm booking (Sam Example)."] },
    { thread: rec.thread, processedIso: "2026-12-25T00:00:00.000Z", tasks: ["Make sure the Saturday 2 January booking shows 6 guests on the Set Brunch."] },
  ])
  assert.deepEqual(merged.map((m) => [m.thread, m.menu, m.date, m.name]), [
    [rec.thread, "lunch", "2026-12-26", "Jo Bloggs"],
    ["t-task", "lunch", "2026-12-22", "Sam Example"],
  ])
  const cancelled = withTaskSetMenus([rec], [{ thread: rec.thread, processedIso: "2026-12-24T00:00:00.000Z", tasks: ["Cancel the Boxing Day booking for 4."] }])
  assert.equal(cancelled[0].cancelledAt, "2026-12-24T00:00:00.000Z")
  const before = withTaskSetMenus([rec], [{ thread: rec.thread, processedIso: "2026-12-20T00:00:00.000Z", tasks: ["Cancel the Boxing Day booking for 4."] }])
  assert.equal(before[0].cancelledAt, null, "a cancel before the reply that booked it")
})

test("resolved: Now Book It gives the time, guests and status; without it the email stands and says so", () => {
  const m = resolveMailSetMenu(rec, nbi({}))
  assert.deepEqual([m.feedId, m.nbiRef, m.date, m.startMinutes, m.pax, m.live, m.source, m.space], ["mail:18f0a1b2c3d4e5f6", "60000001", "2026-12-26", 810, 5, true, "hello_email", "Main Dining Room"])
  assert.match(m.notes ?? "", /^Set lunch agreed by email on hello@\./)
  assert.equal(resolveMailSetMenu(rec, nbi({ status: "Cancelled" })).live, false)
  assert.equal(resolveMailSetMenu({ ...rec, cancelledAt: "2026-12-24T00:00:00.000Z" }, nbi({})).live, false)
  const alone = resolveMailSetMenu(rec, null)
  assert.deepEqual([alone.nbiRef, alone.date, alone.startMinutes, alone.pax, alone.name, alone.live], [null, "2026-12-26", 780, 4, "Jo Bloggs", true])
  assert.match(alone.notes ?? "", /Not found in Now Book It yet/)

  const [item] = setMenuFeedItems([alone], "2026-12-26", "2026-12-26")
  assert.deepEqual([item.id, item.kind, item.status, item.time, item.guests, item.source], ["mail:18f0a1b2c3d4e5f6", "set", "lunch_pending", "1:00pm", 4, "hello_email"])
  const line = setMenuPastryLine(alone, "2026-12-22T17:00:00+10:00")!
  assert.deepEqual([line.id, line.qty, line.date, line.time, line.customer], ["NBISET-M18f0a1b2c3d4e5f6-1", 4, "2026-12-26", "13:00", "Set lunch, PENDING: Jo Bloggs"])

  // In Now Book It: no longer pending, on the feed or in Pastry Orders.
  const [inNbi] = setMenuFeedItems([m], "2026-12-26", "2026-12-26")
  assert.equal(inNbi.status, "lunch")
  assert.match(setMenuPastryLine(m, "2026-12-22T17:00:00+10:00")!.customer, /^Set lunch: /)
})

test("the label every screen shows: pending until it is in Now Book It", () => {
  assert.equal(setMenuLabel("brunch_pending"), "SET BRUNCH, PENDING")
  assert.equal(setMenuLabel("lunch_pending"), "SET LUNCH, PENDING")
  assert.equal(setMenuLabel("brunch"), "SET BRUNCH")
  assert.equal(setMenuLabel("lunch"), "SET LUNCH")
})

test("a cancelled booking takes its set menu with it; one booked again after the cancel stays", () => {
  const off = (r: typeof rec, at: string) => resolveMailSetMenu(cancelThreads([r], [{ thread: r.thread, date: r.date, at }]).recs[0], null)
  const after = new Date(Date.parse(rec.sentAt) + 3_600_000).toISOString()
  const before = new Date(Date.parse(rec.sentAt) - 3_600_000).toISOString()
  assert.equal(off(rec, after).live, false)
  assert.equal(off(rec, before).live, true)
  assert.equal(off({ ...rec, msg: "tasks" }, after).live, false)
  assert.equal(resolveMailSetMenu(cancelThreads([rec], [{ thread: "another-thread", date: rec.date, at: after }]).recs[0], null).live, true)
  assert.deepEqual(setMenuFeedItems([off(rec, after)], "2026-12-26", "2026-12-26"), [])
})

test("one booking, one card: the email wins over the same booking's own note, and a function the same day wins over both", () => {
  const noted = { ...nbi({}), notes: "set lunch x5" }
  const merged = mergeSetMenus([noted], [resolveMailSetMenu(rec, nbi({}))])
  assert.deepEqual(merged.map((b) => [b.feedId, b.live]), [["mail:18f0a1b2c3d4e5f6", true], ["nbi:60000001", false]])
  assert.equal(mergeSetMenus([noted], []).length, 1)

  const sets = setMenuFeedItems(merged, "2026-12-26", "2026-12-26") as FeedItem[]
  const fn = { ...sets[0], id: "fn:TARTE-0001", kind: "function", title: "Bloggs family lunch", source: "invoice", status: "deposit_paid" } as FeedItem
  assert.deepEqual(setMenusNotFunctions(sets, [fn]), [])
  assert.equal(setMenusNotFunctions(sets, [{ ...fn, title: "Example baby shower" }]).length, 1)
  assert.equal(setMenusNotFunctions(sets, [{ ...fn, venue: "BURLEIGH" }]).length, 1)
  assert.equal(setMenusNotFunctions([{ ...sets[0], title: "hello@ booking" }], [{ ...fn, title: "Booking for the hello team" }]).length, 1, "a stand in name names no one")
})

test("pastry plan: a set menu booked by email is added once, and a cancel by email cancels it", () => {
  const today = "2026-12-23"
  const nowIso = "2026-12-23T07:00:00+10:00"
  const alone = resolveMailSetMenu(rec, null)
  const [add] = planSetMenuLines([alone], [], new Set(), today, nowIso)
  assert.equal(add.kind, "add")
  const was = setMenuPastryLine(alone, nowIso)!
  assert.deepEqual(planSetMenuLines([alone], [was], new Set(), today, nowIso), [])
  const [gone] = planSetMenuLines([resolveMailSetMenu({ ...rec, cancelledAt: "2026-12-23T01:00:00.000Z" }, null)], [was], new Set(), today, nowIso)
  assert.equal(gone.kind === "update" && gone.cancelled, true)
  // Found in Now Book It later: the same line, now at Now Book It's time and guests.
  const [moved] = planSetMenuLines([resolveMailSetMenu(rec, nbi({}))], [was], new Set(), today, nowIso)
  assert.deepEqual(moved.kind === "update" && [moved.patch.qty, moved.patch.time], [5, "13:30"])
})

test("store: later replies win, a cancel only after its booking, a new booking lifts a cancel; old days let go", () => {
  const s = emptyStore()
  const guest = { name: "Jo Bloggs", emailHash: "abc123" }
  const booked = readSetMenuReply("We'll get the four of you booked in for 1pm on Saturday 26 December with the set lunch.", "2026-12-20T00:00:00Z")
  const moved = readSetMenuReply("All updated, you're booked in for 12pm on Sunday 27 December with the set lunch.", "2026-12-21T00:00:00Z")
  assert.equal(applyReply(s, { id: "m2", thread: "t1", sentIso: "2026-12-21T00:00:00.000Z", guest }, moved), "booked")
  assert.equal(applyReply(s, { id: "m1", thread: "t1", sentIso: "2026-12-20T00:00:00.000Z", guest }, booked), null, "an older reply does not undo the move")
  assert.deepEqual([s.threads.t1.date, s.threads.t1.startMinutes], ["2026-12-27", 720])
  assert.equal(applyReply(s, { id: "m0", thread: "t1", sentIso: "2026-12-19T00:00:00.000Z", guest }, { kind: "cancelled" }), null)
  assert.equal(applyReply(s, { id: "m3", thread: "t1", sentIso: "2026-12-22T00:00:00.000Z", guest }, { kind: "cancelled" }), "cancelled")
  assert.equal(s.threads.t1.cancelledAt, "2026-12-22T00:00:00.000Z")
  applyReply(s, { id: "m4", thread: "t1", sentIso: "2026-12-23T00:00:00.000Z", guest }, moved)
  assert.equal(s.threads.t1.cancelledAt, null)
  assert.equal(applyReply(s, { id: "m5", thread: "t2", sentIso: "2026-12-23T00:00:00.000Z", guest }, null), null)
  assert.deepEqual(Object.keys(s.seen).sort(), ["m0", "m1", "m2", "m3", "m4", "m5"])
  assert.equal(applyReply(s, { id: "m6", thread: "t9", sentIso: "2026-12-23T00:00:00.000Z", guest: { name: null, emailHash: null } }, moved), "booked")
  assert.equal(s.threads.t9.name, "hello@ booking")

  const kept = pruneStore(s, "2027-01-20", Date.parse("2027-01-20T00:00:00Z"), 120)
  assert.deepEqual(Object.keys(kept.threads), [])
  assert.equal(Object.keys(kept.seen).length, 7, "replies inside the window stay read")
  assert.deepEqual(parseStore(JSON.stringify(kept)), kept)
  assert.deepEqual(parseStore("not json"), emptyStore())
  assert.deepEqual(parseStore(null), emptyStore())
})

test("guard notes: a cancel read before its booking still cancels it", () => {
  const s = emptyStore()
  const guest = { name: "Jo Bloggs", emailHash: "abc123" }
  const booked = readSetMenuReply("We'll get the four of you booked in for 1pm on Saturday 9 January with the set lunch.", "2026-12-20T00:00:00Z")
  // Newest first: the cancel (21 Dec) is read before the booking (20 Dec).
  assert.equal(applyReply(s, { id: "c", thread: "t1", sentIso: "2026-12-21T00:00:00.000Z", guest }, { kind: "cancelled" }), null)
  assert.equal(applyReply(s, { id: "b", thread: "t1", sentIso: "2026-12-20T00:00:00.000Z", guest }, booked), "booked")
  assert.equal(s.threads.t1.cancelledAt, "2026-12-21T00:00:00.000Z")
  assert.equal(resolveMailSetMenu(s.threads.t1, null).live, false)
  // A booking reply after the cancel puts it back on.
  applyReply(s, { id: "b2", thread: "t1", sentIso: "2026-12-22T00:00:00.000Z", guest }, booked)
  assert.equal(s.threads.t1.cancelledAt, null)
  const kept = pruneStore(s, "2026-12-28", Date.parse("2026-12-28T00:00:00Z"), 120)
  assert.deepEqual(kept.cancels, { t1: "2026-12-21T00:00:00.000Z" })
  assert.deepEqual(parseStore(JSON.stringify({ v: 1, seen: {}, threads: {} })).cancels, {}, "a store from before cancels were kept")
})

test("guard notes: one booking, one pastry line, however many emails or notes", () => {
  const today = "2026-12-23"
  const nowIso = "2026-12-23T07:00:00+10:00"
  const t1 = { ...resolveMailSetMenu(rec, nbi({})), sentAt: "2026-12-20T00:00:00.000Z" }
  const t2 = { ...resolveMailSetMenu({ ...rec, thread: "18f0a1b2c3d4e5f9", pax: 6 }, nbi({ pax: 6 })), sentAt: "2026-12-22T00:00:00.000Z" }
  const both = mergeSetMenus([], [t1, t2])
  assert.deepEqual(both.map((b) => [b.feedId, b.live]), [["mail:18f0a1b2c3d4e5f6", false], ["mail:18f0a1b2c3d4e5f9", true]])
  assert.equal(setMenuFeedItems(both, "2026-12-26", "2026-12-26").length, 1)
  const oldLine = setMenuPastryLine(resolveMailSetMenu(rec, nbi({})), nowIso)!
  const plan = planSetMenuLines(both, [oldLine], new Set(), today, nowIso)
  assert.deepEqual(plan.map((a) => [a.kind, a.kind === "add" ? a.line.id : a.id, a.kind === "update" ? a.cancelled : null]), [
    ["update", "NBISET-M18f0a1b2c3d4e5f6-1", true],
    ["add", "NBISET-M18f0a1b2c3d4e5f9-1", null],
  ])

  // A booking whose own note made a line, then an email stands for it: the note's line goes, the email's comes.
  const noted = { ...nbi({}), notes: "set lunch x5" }
  const notesLine = setMenuPastryLine(noted, nowIso)!
  const merged = mergeSetMenus([noted], [t1])
  const plan2 = planSetMenuLines(merged, [notesLine], new Set(), today, nowIso)
  assert.deepEqual(plan2.map((a) => [a.kind, a.kind === "add" ? a.line.id : a.id]), [["add", "NBISET-M18f0a1b2c3d4e5f6-1"], ["update", "NBISET-60000001-1"]])
  assert.equal(plan2[1].kind === "update" && plan2[1].cancelled, true)
})

test("guard notes: Inbox to-dos that ask, check or wait count for nothing; an unmatched to-do is a card, not pastries", () => {
  const at = "2026-12-21T00:00:00.000Z"
  for (const t of [
    "Ask the guest if they would like the set lunch for their booking on Saturday 9 January.",
    "Check whether the Saturday 9 January booking should be on the set lunch or a la carte.",
    "If they confirm, update the Saturday 9 January booking to the set lunch.",
    "Note Set Lunch for 12 guests on the Tue 22 Dec 1pm booking, pending her confirmation.",
    "Once she replies, move the Saturday 9 January booking to the set brunch.",
  ])
    assert.equal(readBookingTasks([t], at), null, t)
  assert.equal(readBookingTasks(["Remove the duplicate booking for Saturday 9 January (set lunch)."], at), null)
  const task = withTaskSetMenus([], [{ thread: "t-task", processedIso: at, tasks: ["Make sure the Saturday 9 January 12pm booking shows 14 guests on the Set Lunch."] }])[0]
  const alone = resolveMailSetMenu(task, null)
  assert.equal(setMenuFeedItems([alone], "2027-01-09", "2027-01-09").length, 1, "shown to check")
  assert.deepEqual(planSetMenuLines([alone], [], new Set(), "2026-12-28", "2026-12-28T07:00:00+10:00"), [], "no pastries until Now Book It has it")
  const found = resolveMailSetMenu(task, nbi({ date: "2027-01-09", time: "12:00:00", pax: 14, emailHash: null }))
  assert.equal(planSetMenuLines([found], [], new Set(), "2026-12-28", "2026-12-28T07:00:00+10:00")[0]?.kind, "add")
})

test("guard notes: declines and looking back are not bookings; years stay near", () => {
  for (const t of [
    "Unfortunately we're fully booked in the restaurant on 26 December, so we can't do the set lunch that day.",
    "The set lunch isn't running on New Year's Day, but I've booked you in for 1pm from the a la carte menu.",
    "Sorry, the set lunch is only for groups of 10 or more, so I've booked you in for 2 on Saturday 9 January at 12pm.",
    "We can't offer the set lunch on 31 December but you're booked in for 12pm.",
    "We've moved your booking to Saturday 2 January; the set lunch is no longer running then.",
    "I can see you were booked in for the set lunch on Boxing Day, so sorry it wasn't up to scratch.",
  ])
    assert.equal(readSetMenuReply(t, "2026-12-22T00:00:00Z"), null, t)
  assert.equal(dayIn("Boxing Day", "2027-01-03"), "2026-12-26", "a week after is still the day gone by")
  assert.equal(dayIn("Saturday 7 November", "2026-12-28"), "2026-11-07")
  assert.equal(dayIn("Saturday 9 January", "2026-12-20"), "2027-01-09")
  assert.equal(dayIn("26 December 2027", "2027-01-03"), null, "more than 9 months ahead")
  assert.equal(dayIn("5 October", "2026-12-20"), null, "more than 60 days back reads as next year, which is too far ahead")
  assert.equal(dayIn("New Year's Day", "2026-12-20"), "2027-01-01")
})

test("guard notes: another of the guest's tables is not the set menu booking", () => {
  const jan = { ...rec, date: "2027-01-10", pax: 6 }
  assert.equal(matchNbi(jan, [nbi({ ref: "7jan", date: "2027-01-07", pax: 2 })]), null)
  assert.equal(matchNbi(jan, [nbi({ ref: "moved", date: "2027-01-11", pax: 6 })])?.ref, "moved", "the same table moved a day")
  assert.equal(matchNbi(jan, [nbi({ ref: "a", date: "2027-01-11", pax: 6 }), nbi({ ref: "b", date: "2027-01-12", pax: 6 })]), null)
  assert.equal(matchNbi(jan, [nbi({ ref: "same", date: "2027-01-10", pax: 2 }), nbi({ ref: "other", date: "2027-01-11", pax: 6 })])?.ref, "same")
})

test("guard notes, round 3: friendly words do not block a booking; a move is not a cancel; May is a month; a to-do line holds", () => {
  const sent = "2026-12-28T00:00:00Z"
  const a = readSetMenuReply("You're all booked in for the set lunch on Saturday 9 January at 12pm for 6 guests, we can't wait to see you!", sent)
  assert.deepEqual(a?.kind === "booked" && [a.date, a.pax], ["2027-01-09", 6])
  const b = readSetMenuReply("Sorry for the slow reply, you're all booked in for the set lunch on Saturday 9 January at 12pm.", sent)
  assert.equal(b?.kind, "booked")
  assert.equal(readSetMenuReply("Sorry, we're booked in the restaurant on Saturday 9 January so the set lunch can't go ahead.", sent), null)

  const at = "2026-12-28T00:00:00.000Z"
  assert.equal(readBookingTasks(["Cancel the 12pm booking on 9 January and rebook at 1pm on the set lunch for 6."], at), null, "a move: not a cancel")
  assert.equal(readBookingTasks(["Make sure the Sunday 9 May booking shows 12 guests on the set lunch."], at)?.kind, "booked")
  assert.equal(readBookingTasks(["They may want the set lunch on the Sunday 9 May booking."], at), null)

  const task = withTaskSetMenus([], [{ thread: "t-task", processedIso: at, tasks: ["Make sure the Saturday 9 January 12pm booking shows 14 guests on the Set Lunch."] }])[0]
  const matched = resolveMailSetMenu(task, nbi({ date: "2027-01-09", time: "12:00:00", pax: 14, emailHash: null }))
  const line = setMenuPastryLine(matched, "2026-12-28T07:00:00+10:00")!
  assert.deepEqual(planSetMenuLines([resolveMailSetMenu(task, null)], [line], new Set(), "2026-12-28", "2026-12-28T07:00:00+10:00"), [], "lost its match for now: the line holds")
})
