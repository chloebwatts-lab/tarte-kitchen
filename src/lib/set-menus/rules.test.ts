import { test } from "node:test"
import assert from "node:assert/strict"
import {
  SET_MENU_ITEM,
  bookingName,
  isLiveBooking,
  isSetMenuOrder,
  minutesOf,
  planSetMenuLines,
  scanLineIsSetMenuPastry,
  scrubContact,
  setMenuFeedItems,
  setMenuOf,
  setMenuPastryLine,
  staffNotes,
  venueOf,
  type NbiBookingIn,
} from "./rules"
import { pastryFeedRows } from "@/lib/pastry-orders/shared"
import { buildFeed, type FeedItem } from "@/lib/upcoming/merge"

// Made-up guests only: this repo is public.
const lunch: NbiBookingIn = {
  ref: "50000001",
  date: "2026-12-26",
  time: "13:00:00",
  service: "Restaurant - Currumbin",
  pax: 4,
  firstName: "Jo",
  lastName: "Bloggs",
  notes: "$65 set lunch + bottomless mimosas please",
  tags: null,
  status: "Confirmed",
  seat: "Main Dining Room",
}
const brunch: NbiBookingIn = { ...lunch, ref: "50000002", date: "2026-12-27", time: "09:30:00", pax: 12, firstName: "Sam", lastName: "Example", notes: null, tags: "Birthday, Set Brunch", seat: null }
const NOW_ISO = "2026-12-26T07:00:00+10:00"

test("set menu: said in the tags, the service or the notes, lunch or brunch", () => {
  assert.equal(setMenuOf(lunch), "lunch")
  assert.equal(setMenuOf(brunch), "brunch")
  assert.equal(setMenuOf({ service: "Restaurant - Currumbin", notes: "Booked the set brunch menu $49pp with the events team", tags: null }), "brunch")
  assert.equal(setMenuOf({ service: "Restaurant - Currumbin", notes: "Group of 14, lunch set menu", tags: null }), "lunch")
  assert.equal(setMenuOf({ service: "Set Lunch - Currumbin", notes: null, tags: null }), "lunch")
  assert.equal(setMenuOf({ service: "Restaurant - Currumbin", notes: null, tags: "Set-Lunch" }), "lunch")
  assert.equal(setMenuOf({ service: "Restaurant - Currumbin", notes: "SETLUNCH x4", tags: null }), "lunch")
})

test("set menu: not a high tea, not a denial, not only a question, not other words", () => {
  assert.equal(setMenuOf({ service: "Tea Garden High Tea", notes: "set lunch", tags: "Set Lunch" }), null)
  assert.equal(setMenuOf({ service: "Restaurant - Currumbin", notes: "No set lunch please, ordering off the menu", tags: null }), null)
  assert.equal(setMenuOf({ service: "Restaurant - Currumbin", notes: "We don't want the set brunch", tags: null }), null)
  assert.equal(setMenuOf({ service: "Restaurant - Currumbin", notes: "Do you have a set lunch?", tags: null }), null)
  assert.equal(setMenuOf({ service: "Restaurant - Currumbin", notes: "Is there a set lunch? We will have the set lunch either way.", tags: null }), "lunch")
  assert.equal(setMenuOf({ service: "Restaurant - Currumbin", notes: "Bottomless brunch please x", tags: null }), null)
  assert.equal(setMenuOf({ service: "Restaurant - Currumbin", notes: "Can you please send set menu options.", tags: null }), null)
  assert.equal(setMenuOf({ service: "Restaurant - Currumbin", notes: "Sunset lunch by the water", tags: null }), null)
  assert.equal(setMenuOf({ service: "Restaurant - Currumbin", notes: null, tags: null }), null)
  assert.equal(setMenuOf({ service: "", notes: "", tags: "" }), null)
})

test("bookings: live or not, venue, name and time", () => {
  for (const s of ["Confirmed", "Unconfirmed", "Seated", "Partially Seated", "Finished"]) assert.equal(isLiveBooking(s), true, s)
  for (const s of ["Cancelled", "No Show", "no-show"]) assert.equal(isLiveBooking(s), false, s)
  assert.equal(venueOf({ service: "Restaurant - Currumbin", seat: "Main Dining Room" }), "BEACH_HOUSE")
  assert.equal(venueOf({ service: "Restaurant - Currumbin", seat: "Tea Garden (next door)" }), "TEA_GARDEN")
  assert.equal(venueOf({ service: "Restaurant - Burleigh", seat: null }), "BURLEIGH")
  assert.equal(bookingName({ firstName: " Jo ", lastName: null }), "Jo")
  assert.equal(bookingName({ firstName: null, lastName: "" }), "Now Book It booking")
  assert.equal(minutesOf("13:00:00"), 780)
  assert.equal(minutesOf("09:30"), 570)
  assert.equal(minutesOf("00:00"), 0)
  assert.equal(minutesOf("25:00"), null)
  assert.equal(minutesOf(""), null)
})

test("no phone number or email ever leaves in a note", () => {
  assert.equal(scrubContact("Call me on 0412 345 678 or jo.bloggs@example.com"), "Call me on (number taken out) or (email taken out)")
  assert.equal(scrubContact("Mobile +61 412-345-678"), "Mobile (number taken out)")
  assert.equal(scrubContact("4 guests at 12:30, $65pp, 26/12/2026"), "4 guests at 12:30, $65pp, 26/12/2026")
  assert.equal(staffNotes({ notes: "Ring 0400000000 if late", tags: "Birthday" }), "Booking notes: Ring (number taken out) if late. Tags: Birthday")
  assert.equal(staffNotes({ notes: "  ", tags: null }), null)
  assert.doesNotMatch(staffNotes({ notes: "Lunch \u2014 by the water", tags: null }) ?? "", /[\u2013\u2014]/)
})

test("feed: one set item per live set menu booking in range, the way Shifts reads it", () => {
  const items = setMenuFeedItems(
    [
      lunch,
      { ...lunch }, // the same booking twice
      brunch,
      { ...lunch, ref: "50000003", status: "Cancelled" },
      { ...lunch, ref: "50000004", date: "2027-02-01" }, // out of range
      { ...lunch, ref: "50000005", notes: "window seat please" }, // not a set menu
      { ...lunch, ref: "50000006", pax: 0, time: "", notes: "set lunch, call 0412 345 678", firstName: null, lastName: null, seat: "Tea Garden (next door)" },
    ],
    "2026-12-26",
    "2027-01-09"
  )
  assert.deepEqual(items.map((i) => i.id), ["nbi:50000001", "nbi:50000002", "nbi:50000006"])
  assert.deepEqual(items[0], {
    id: "nbi:50000001",
    kind: "set",
    venue: "BEACH_HOUSE",
    date: "2026-12-26",
    time: "1:00pm",
    startMinutes: 780,
    title: "Jo Bloggs",
    guests: 4,
    space: "Main Dining Room",
    status: "lunch",
    notes: "Booking notes: $65 set lunch + bottomless mimosas please",
    source: "now_book_it",
    onCalendar: null,
  })
  assert.equal(items[1].status, "brunch")
  assert.equal(items[1].time, "9:30am")
  assert.equal(items[1].notes, "Tags: Birthday, Set Brunch")
  assert.deepEqual([items[2].title, items[2].guests, items[2].time, items[2].startMinutes, items[2].venue], ["Now Book It booking", null, null, null, "TEA_GARDEN"])
  assert.doesNotMatch(JSON.stringify(items), /0412|@/)
})

test("feed: set menus sit with the functions and cakes, functions first at the same time", () => {
  const range = { from: "2026-12-26", to: "2027-01-09" }
  const sets = setMenuFeedItems([lunch], range.from, range.to) as FeedItem[]
  const items = buildFeed({
    range,
    invoices: [],
    calendar: [{ id: "c1", summary: "Hideout lunch 12 pax", start: { dateTime: "2026-12-26T13:00:00+10:00" }, end: { dateTime: "2026-12-26T15:00:00+10:00" } }],
    cakes: [],
    pastry: [{ id: "pastry:03100:2026-12-26", venue: "BEACH_HOUSE", date: "2026-12-26", time: "13:00", title: "Alex Sample, 1x Celebration cake", notes: null, flagged: false }],
    setMenus: sets,
  })
  assert.deepEqual(items.map((i) => i.kind), ["function", "set", "cake"])
})

test("pastry: one assorted pastry per guest, on the booking's day and venue, counted without a Confirm", () => {
  const l = setMenuPastryLine(lunch, NOW_ISO)!
  assert.equal(l.id, "NBISET-50000001-1")
  assert.equal(l.order, "NBISET-50000001")
  assert.equal(isSetMenuOrder(l.order), true)
  assert.equal(isSetMenuOrder("NBI-50000001"), false)
  assert.deepEqual([l.customer, l.venue, l.date, l.time, l.item, l.qty, l.price], ["Set lunch: Jo Bloggs", "Currumbin", "2026-12-26", "13:00", SET_MENU_ITEM, 4, 0])
  assert.deepEqual([l.source, l.confirmed, l.payment, l.status, l.contact], ["Now Book It", true, "", "active", ""])
  assert.match(l.notes, /^Set lunch for 4 guests: 1 normal size assorted pastry each for dessert\. Booking notes:/)
  const b = setMenuPastryLine(brunch, NOW_ISO)!
  assert.deepEqual([b.customer, b.qty], ["Set brunch: Sam Example", 12])
  assert.match(b.notes, /^Set brunch for 12 guests: 1 normal size assorted pastry each\./)
  assert.equal(setMenuPastryLine({ ...lunch, status: "Cancelled" }, NOW_ISO)!.status, "cancelled")
  assert.equal(setMenuPastryLine({ ...lunch, notes: "no set lunch" }, NOW_ISO)!.status, "cancelled")
  assert.equal(setMenuPastryLine({ ...lunch, ref: "" }, NOW_ISO), null)
  assert.equal(setMenuPastryLine({ ...lunch, ref: "50 000/01" }, NOW_ISO)!.id, "NBISET-5000001-1")
})

test("pastry: a set menu line never reaches Tarte Shifts as a cake pickup, even marked paid", () => {
  const l = { ...setMenuPastryLine(lunch, NOW_ISO)!, payment: "Paid" }
  const cake = { ...l, id: "03100-1", order: "03100", customer: "Alex Sample", item: "Celebration cake 6in", source: "Squarespace", payment: "" }
  assert.deepEqual(pastryFeedRows([l, cake], "2026-12-26", "2026-12-27").map((r) => r.id), ["pastry:03100:2026-12-26"])
})

test("pastry plan: adds new set menus from today on, once, and never over the scan's own copy", () => {
  const today = "2026-12-26"
  const plan = planSetMenuLines([lunch, { ...lunch }, brunch, { ...lunch, ref: "50000007", date: "2026-12-25" }, { ...lunch, ref: "50000008", status: "No Show" }, { ...lunch, ref: "50000009" }], [], new Set(["NBI-50000009"]), today, NOW_ISO)
  assert.deepEqual(plan.map((a) => [a.kind, a.kind === "add" ? a.line.id : a.id]), [["add", "NBISET-50000001-1"], ["add", "NBISET-50000002-1"]])
  assert.equal(plan[0].kind === "add" && plan[0].detail, "Set lunch for 4 guests, Sat 26 Dec: 4 assorted pastries")
  assert.deepEqual(planSetMenuLines([lunch], [setMenuPastryLine(lunch, NOW_ISO)!], new Set(), today, NOW_ISO), [], "nothing changed: nothing to do")
})

test("pastry plan: changes and cancels follow the booking; staff's own say and past days are left alone", () => {
  const today = "2026-12-26"
  const was = setMenuPastryLine(lunch, "2026-12-20T09:00:00+10:00")!
  const [more] = planSetMenuLines([{ ...lunch, pax: 6 }], [was], new Set(), today, NOW_ISO)
  assert.equal(more.kind, "update")
  if (more.kind !== "update") return
  assert.equal(more.patch.qty, 6)
  assert.equal(more.patch.updatedAt, NOW_ISO)
  assert.equal(more.cancelled, false)
  assert.match(more.detail, /6 guests \(was 4\)/)
  assert.equal(Object.keys(more.patch).some((k) => ["staffStatus", "pickedUp", "payment", "confirmedBy"].includes(k)), false)

  const [gone] = planSetMenuLines([{ ...lunch, status: "Cancelled" }], [was], new Set(), today, NOW_ISO)
  assert.equal(gone.kind === "update" && gone.cancelled, true)
  assert.equal(gone.kind === "update" && gone.patch.status, "cancelled")

  const [back] = planSetMenuLines([lunch], [{ ...was, status: "cancelled" }], new Set(), today, NOW_ISO)
  assert.equal(back.kind === "update" && back.restored, true)

  const [moved] = planSetMenuLines([{ ...lunch, date: "2026-12-28" }], [was], new Set(), today, NOW_ISO)
  assert.equal(moved.kind === "update" && moved.patch.date, "2026-12-28")
  assert.match(moved.kind === "update" ? moved.detail : "", /moved to Mon 28 Dec/)

  assert.deepEqual(planSetMenuLines([{ ...lunch, pax: 6 }], [{ ...was, staffStatus: "duplicate" }], new Set(), today, NOW_ISO), [])
  assert.deepEqual(planSetMenuLines([{ ...lunch, pax: 6 }], [{ ...was, staffStatus: "cancelled" }], new Set(), today, NOW_ISO), [])
  assert.deepEqual(planSetMenuLines([{ ...lunch, pax: 6 }], [{ ...was, source: "Manual" }], new Set(), today, NOW_ISO), [])
  assert.deepEqual(planSetMenuLines([{ ...lunch, pax: 6 }], [was], new Set(), "2026-12-27", NOW_ISO), [], "a day gone by is not rewritten")
})

test("set menu: iPhone apostrophes, changed or cancelled set menus, and polite asks", () => {
  const n = (notes: string) => setMenuOf({ service: "Restaurant - Currumbin", notes, tags: null })
  assert.equal(n("We don\u2019t want the set brunch"), null)
  assert.equal(n("We are not doing the set lunch, a la carte instead"), null)
  assert.equal(n("Cancelled set lunch, ordering off the menu"), null)
  assert.equal(n("Changed from set lunch to a la carte"), null)
  assert.equal(n("No to the set lunch thanks"), null)
  assert.equal(n("Can we please have the set lunch?"), "lunch")
  assert.equal(n("Could we book the set brunch for everyone?"), "brunch")
  assert.equal(n("Is the set lunch available on Sundays?"), null)
  assert.equal(n("Could you please send the set lunch menu?"), null)
  assert.equal(n("Do you have a set lunch, please?"), null)
})

test("contact scrub: dots, eight digit numbers and long dashes go; dates and times stay", () => {
  assert.equal(scrubContact("Mob 0412.345.678"), "Mob (number taken out)")
  assert.equal(scrubContact("Home 5555 1234"), "Home (number taken out)")
  assert.equal(scrubContact("Call 0412\u2013345\u2013678"), "Call (number taken out)")
  assert.equal(scrubContact("Arriving 2026-12-26 13:00 for 4"), "Arriving 2026-12-26 13:00 for 4")
  assert.equal(scrubContact("Booked 26.12.2026, 12 people"), "Booked 26.12.2026, 12 people")
  assert.equal(scrubContact("Arriving 10.30 - 12.30"), "Arriving 10.30 - 12.30")
  assert.equal(scrubContact("Table 12.30\u201314.30, $1250.00 - 12 pax"), "Table 12.30-14.30, $1250.00 - 12 pax")
  assert.equal(staffNotes({ notes: "Lunch \u2014 by the water", tags: null }), "Booking notes: Lunch, by the water")
})

test("pastry plan: a cancel keeps the line's own words; a booking moved onto a day gone by is left", () => {
  const today = "2026-12-26"
  const was = setMenuPastryLine(brunch, "2026-12-20T09:00:00+10:00")!
  const [gone] = planSetMenuLines([{ ...brunch, tags: "Birthday" }], [was], new Set(), today, NOW_ISO)
  assert.equal(gone.kind, "update")
  if (gone.kind !== "update") return
  assert.deepEqual(Object.keys(gone.patch).sort(), ["status", "updatedAt"])
  assert.equal(gone.customer, "Set brunch: Sam Example")
  assert.deepEqual(planSetMenuLines([{ ...brunch, date: "2026-12-24" }], [was], new Set(), today, NOW_ISO), [])
  const [movedAndGone] = planSetMenuLines([{ ...brunch, date: "2026-12-24", status: "Cancelled" }], [was], new Set(), today, NOW_ISO)
  assert.equal(movedAndGone.kind === "update" && movedAndGone.patch.status, "cancelled")
  assert.equal(movedAndGone.kind === "update" && movedAndGone.patch.date, undefined)
})

test("pastry plan: only the scan's own set menu pastries stop a line, never its cake requests", () => {
  assert.equal(scanLineIsSetMenuPastry("Assorted Tarte pastries (one each for 12 guests)"), true)
  assert.equal(scanLineIsSetMenuPastry("Set lunch dessert pastries x4"), true)
  assert.equal(scanLineIsSetMenuPastry("Celebration cake request (chocolate, not confirmed)"), false)
  assert.equal(scanLineIsSetMenuPastry("Pastry order (cake to be confirmed)"), false)
})
