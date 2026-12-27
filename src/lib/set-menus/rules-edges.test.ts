import { test } from "node:test"
import assert from "node:assert/strict"
import { SET_MENU_FIELDS, planSetMenuLines, scrubContact, setMenuFeedItems, setMenuOf, setMenuPastryLine, staffNotes, type NbiBookingIn } from "./rules"
import { sortFeed, type FeedItem } from "@/lib/upcoming/merge"

// Made-up guests only: this repo is public. Phone numbers are from the ACMA fictitious ranges.
const R = "Restaurant Menu"
const base: NbiBookingIn = {
  ref: "70000001",
  date: "2027-01-02",
  time: "12:00:00",
  service: R,
  pax: 6,
  firstName: "Pat",
  lastName: "Sample",
  notes: null,
  tags: "Set Brunch",
  status: "Confirmed",
  seat: "Main Dining Room",
}
const TODAY = "2026-12-28"
const NOW = "2026-12-28T10:00:00+10:00"
const WAS = setMenuPastryLine(base, "2026-12-20T09:00:00+10:00")!

test("set menu edges: the ways guests and the team write it", () => {
  const cases: [string, "lunch" | "brunch"][] = [
    ["SET BRUNCH x 8", "brunch"],
    ["set lunches for the table", "lunch"],
    ["Lunch set menus for 20", "lunch"],
    ["$65.00 set lunch, 2 high chairs", "lunch"],
    ["Birthday! Set lunch for Nan", "lunch"],
    ["Not the set lunch, the set brunch please", "brunch"],
    ["No set lunch, set brunch instead", "brunch"],
    ["No, set lunch for 4", "lunch"],
  ]
  for (const [notes, want] of cases) assert.equal(setMenuOf({ service: R, notes, tags: null }), want, notes)
  // Tags and the service are the team's own words: a question mark there still counts.
  assert.equal(setMenuOf({ service: R, notes: null, tags: "Set lunch?" }), "lunch")
  // A high tea is never a set menu, whatever the tags say.
  assert.equal(setMenuOf({ service: "Tea Garden High Tea", notes: null, tags: "Set Lunch" }), null)
})

test("set menu edges: denials, look-alike words and a question alone are not set menus", () => {
  for (const notes of [
    "Instead of the set lunch we will order a la carte",
    "rather than a set brunch, just coffee",
    "Without the set lunch please",
    "We don't need set lunch",
    "We do not want the set brunch",
    "Doesn't want a set lunch",
    "Sunset lunch by the water",
    "Bottomless brunch, 10 guests",
    "Brunch set for 10am",
    "Lunch set up in the garden",
    "Reset lunch to 1pm",
    "Is the set lunch available on Sundays?",
  ])
    assert.equal(setMenuOf({ service: R, notes, tags: null }), null, notes)
})

test("feed edges: high teas and no shows out, both ends of the day range in, Burleigh by its service", () => {
  const items = setMenuFeedItems(
    [
      base,
      { ...base, ref: "70000002", service: "Tea Garden High Tea" },
      { ...base, ref: "70000003", status: "No Show" },
      { ...base, ref: "70000004", date: "2027-01-05" }, // last day: in
      { ...base, ref: "70000005", date: "2027-01-06" }, // day after: out
      { ...base, ref: "70000006", date: "2027-01-01" }, // day before: out
      { ...base, ref: "70000007", service: "Restaurant - Burleigh" },
      { ...base, ref: "" }, // no reference: out
    ],
    "2027-01-02",
    "2027-01-05"
  )
  assert.deepEqual(
    items.map((i) => [i.id, i.venue, i.status]),
    [
      ["nbi:70000001", "BEACH_HOUSE", "brunch"],
      ["nbi:70000004", "BEACH_HOUSE", "brunch"],
      ["nbi:70000007", "BURLEIGH", "brunch"],
    ]
  )
  assert.equal(items[0].time, "12:00pm")
})

test("contact edges: several numbers, numbers and emails in tags, never in the feed or the Pastry Orders note", () => {
  assert.equal(scrubContact("M: 0491 570 006 / 0491 570 156"), "M: (number taken out) / (number taken out)")
  assert.equal(scrubContact("+61 (0)7 5550 1234"), "(number taken out)")
  const b = { ...base, notes: "Ring pat.sample@example.com or 0491-570-006 if running late", tags: "Set Brunch, alt 0491 570 156" }
  assert.doesNotMatch(staffNotes(b)!, /@|0491|570/)
  const line = setMenuPastryLine(b, NOW)!
  assert.doesNotMatch(line.notes, /@|0491/)
  assert.equal(line.contact, "")
  assert.doesNotMatch(JSON.stringify(setMenuFeedItems([b], "2027-01-02", "2027-01-02")), /@|0491/)
})

test("plan edges: today counts, no guests or no set menu adds nothing, the scan's copy only blocks an add", () => {
  assert.deepEqual(
    planSetMenuLines([{ ...base, date: TODAY }], [], new Set(), TODAY, NOW).map((a) => a.kind),
    ["add"]
  )
  assert.deepEqual(planSetMenuLines([{ ...base, pax: 0 }], [], new Set(), TODAY, NOW), [])
  assert.deepEqual(planSetMenuLines([{ ...base, tags: "VIP" }], [], new Set(), TODAY, NOW), [])
  assert.deepEqual(planSetMenuLines([{ ...base, status: "Cancelled" }], [], new Set(), TODAY, NOW), [])
  // Our own line is already there: a cake request line from the scan on the same booking does not freeze it.
  assert.deepEqual(
    planSetMenuLines([{ ...base, pax: 8 }], [WAS], new Set(["NBI-70000001"]), TODAY, NOW).map((a) => a.kind),
    ["update"]
  )
})

test("plan edges: a booking that drops the set menu cancels its line; time, guests and notes follow; staff fields never move", () => {
  const [gone] = planSetMenuLines([{ ...base, tags: "VIP" }], [WAS], new Set(), TODAY, NOW)
  assert.equal(gone.kind === "update" && gone.cancelled, true)
  assert.equal(gone.kind === "update" && gone.patch.status, "cancelled")

  const [changed] = planSetMenuLines([{ ...base, time: "12:30:00", pax: 9, notes: "Two vegan", seat: "Tea Garden (next door)" }], [WAS], new Set(), TODAY, NOW)
  assert.equal(changed.kind, "update")
  if (changed.kind !== "update") return
  assert.equal(changed.detail, "9 guests (was 6), time 12:30")
  assert.deepEqual([changed.patch.qty, changed.patch.time, changed.patch.venue], [9, "12:30", undefined], "Tea Garden is still Currumbin")
  assert.match(changed.patch.notes ?? "", /Two vegan/)
  const allowed = new Set<string>([...SET_MENU_FIELDS, "updatedAt"])
  assert.deepEqual(Object.keys(changed.patch).filter((k) => !allowed.has(k)), [])
  assert.deepEqual([changed.cancelled, changed.restored], [false, false])

  // Not collected is staff's say too.
  assert.deepEqual(planSetMenuLines([{ ...base, pax: 9 }], [{ ...WAS, staffStatus: "notcollected" }], new Set(), TODAY, NOW), [])
})

test("feed sort: a set menu with no time leads its day; at one time functions, then set menus, then cakes", () => {
  const mk = (id: string, kind: FeedItem["kind"], startMinutes: number | null, date = "2027-01-02"): FeedItem => ({
    id,
    kind,
    venue: "BEACH_HOUSE",
    date,
    time: null,
    startMinutes,
    title: "Pat Sample",
    guests: null,
    space: null,
    status: kind === "set" ? "lunch" : kind === "cake" ? "ready" : "booked",
    notes: null,
    source: kind === "set" ? "now_book_it" : kind === "cake" ? "pastry_order" : "invoice",
    onCalendar: null,
  })
  const sorted = sortFeed([mk("c", "cake", 780), mk("f", "function", 780), mk("s", "set", 780), mk("s0", "set", null), mk("f2", "function", 720, "2027-01-03")])
  assert.deepEqual(
    sorted.map((i) => i.id),
    ["s0", "f", "s", "c", "f2"]
  )
})
