import { test } from "node:test"
import assert from "node:assert/strict"
import {
  ADD_AFTER_HOURS,
  cakeReading,
  crossCheck,
  differences,
  itemFor,
  lineIdFor,
  linesFor,
  mismatchSentence,
  orderNoFor,
  timesClash,
  type CakeIn,
  type CheckAction,
} from "./cross-check"
import { cleanLine, groupCards, type PastryLine } from "./shared"

// Friday 4 Dec 2026, 2pm Brisbane.
const NOW = new Date("2026-12-04T04:00:00Z")
const LONG_AGO = "2026-11-10T01:00:00.000Z"

const cake = (o: Partial<CakeIn> = {}): CakeIn => ({
  id: "ck_aaaaaaaaaaaa",
  venue: "BURLEIGH",
  pickupDate: "2026-12-24",
  pickupTime: "09:00",
  customerName: "Test Customer",
  customerEmail: "test@example.com",
  customerPhone: null,
  product: "Cherry Pie",
  details: "BAKED",
  quantity: 1,
  message: null,
  dietary: null,
  notes: null,
  paid: true,
  source: "WEBSITE",
  orderRef: "03030",
  sourceRef: "03030-1",
  checkNote: null,
  status: "NEW",
  orderedAt: LONG_AGO,
  ...o,
})

const line = (o: Partial<PastryLine> = {}): PastryLine => {
  const l = cleanLine({ id: "03030-1", order: "03030", customer: "Test Customer", venue: "Burleigh", date: "2026-12-24", time: "09:00", item: "Cherry Pie Baked", source: "Squarespace", ...o })
  assert.ok(l)
  return l
}

/** Apply actions the way the runner does, so a second run can be checked. */
function apply(lines: PastryLine[], actions: CheckAction[]): PastryLine[] {
  const out = lines.map((l) => ({ ...l }))
  for (const a of actions) {
    if (a.kind === "add") out.push(a.line)
    else {
      const t = out.find((l) => l.id === a.id)
      if (t && !t.flagResolved) Object.assign(t, { flag: a.flag, flagKind: a.flagKind })
    }
  }
  return out
}

test("an upcoming cake missing from Pastry Orders is added, flagged, with the website order number", () => {
  const c = cake({
    id: "ck_missing0001",
    venue: "BEACH_HOUSE",
    pickupDate: "2027-10-03",
    pickupTime: "08:00",
    product: "Tarte Signature Celebration Cake",
    details: "Raspberries / 6 Inch / Raspberries & Cream",
    orderRef: "02964",
    sourceRef: "02964-1",
    message: "Happy birthday",
  })
  const acts = crossCheck([c], [], NOW)
  assert.equal(acts.length, 1)
  const a = acts[0]
  assert.equal(a.kind, "add")
  if (a.kind !== "add") return
  assert.equal(a.line.id, "02964-1")
  assert.equal(a.line.order, "02964")
  assert.equal(a.line.venue, "Currumbin")
  assert.equal(a.line.date, "2027-10-03")
  assert.equal(a.line.time, "08:00")
  assert.equal(a.line.item, "Celebration cake Raspberries 6 Inch Raspberries & Cream")
  assert.equal(a.line.source, "Squarespace")
  assert.equal(a.line.flagKind, "check")
  assert.match(a.line.flag, /old Cake orders list/)
  assert.match(a.line.notes, /^Message: "Happy birthday"/)
  assert.equal(a.line.flagResolved, false)
  // It shows as a cake that needs attention.
  const card = groupCards([a.line])[0]
  assert.equal(card.state, "attention")
  assert.equal(card.cake, true)
})

test("a fresh website order is left for the inbox scan for the first six hours", () => {
  const fresh = cake({ orderedAt: new Date(NOW.getTime() - (ADD_AFTER_HOURS * 3_600_000 - 60_000)).toISOString() })
  assert.deepEqual(crossCheck([fresh], [], NOW), [])
  const older = cake({ orderedAt: new Date(NOW.getTime() - ADD_AFTER_HOURS * 3_600_000).toISOString() })
  assert.equal(crossCheck([older], [], NOW).length, 1)
  // A bad timestamp never adds.
  assert.deepEqual(crossCheck([cake({ orderedAt: "not a date" })], [], NOW), [])
})

test("no date and the wrong venue in Pastry Orders: the Cake orders reading is added to the scan's own flag", () => {
  const c = cake({ venue: "BEACH_HOUSE", orderRef: "03027", sourceRef: "03027-1" })
  const scanFlag = "No pickup date given, and venue is unclear. Contact customer."
  const l = line({ id: "03027-1", order: "03027", date: "", venue: "Burleigh", flag: scanFlag, flagKind: "date" })
  const acts = crossCheck([c], [l], NOW)
  assert.equal(acts.length, 1)
  const a = acts[0]
  assert.equal(a.kind, "flag")
  if (a.kind !== "flag") return
  assert.equal(a.id, "03027-1")
  assert.ok(a.flag.startsWith(scanFlag))
  assert.ok(a.flag.endsWith("The old Cake orders list has Thu 24 Dec, 9am, Currumbin. Check which is right."))
  assert.equal(a.flagKind, "date")
  assert.match(a.detail, /day, venue/)
})

test("a pickup time two hours apart is flagged; half an hour or an hour apart is not", () => {
  const c = cake()
  const two = crossCheck([c], [line({ time: "07:00" })], NOW)
  assert.equal(two.length, 1)
  assert.equal(two[0].kind === "flag" && two[0].flagKind, "check")
  assert.deepEqual(crossCheck([c], [line({ time: "08:30" })], NOW), [])
  assert.deepEqual(crossCheck([c], [line({ time: "10:00" })], NOW), [])
  // No time in Pastry Orders is not a clash.
  assert.deepEqual(crossCheck([c], [line({ time: "" })], NOW), [])
  assert.equal(timesClash("09:00", "07:00"), true)
  assert.equal(timesClash("09:15", "09:00"), false)
  assert.equal(timesClash("12:00", "11:00"), false)
  assert.equal(timesClash("12:01", "11:00"), true)
  assert.equal(timesClash(null, "07:00"), false)
  assert.equal(timesClash("9am", "07:00"), false)
})

test("matching orders give nothing, and a second run after the first adds nothing more", () => {
  const cakes = [
    cake(),
    cake({ id: "ck_b", orderRef: "02964", sourceRef: "02964-1", venue: "BEACH_HOUSE" }),
    cake({ id: "ck_c", orderRef: "03031", sourceRef: "03031-1", pickupTime: "11:30" }),
  ]
  const lines = [line({ time: "07:00" }), line({ id: "03031-1", order: "03031", time: "11:00" })]
  const first = crossCheck(cakes, lines, NOW)
  assert.deepEqual(first.map((a) => a.kind).sort(), ["add", "flag"])
  const after = apply(lines, first)
  assert.deepEqual(crossCheck(cakes, after, NOW), [])
})

test("a flag the scan wipes is put back; one someone resolved is left alone", () => {
  const c = cake()
  const flagged = apply([line({ time: "07:00" })], crossCheck([c], [line({ time: "07:00" })], NOW))
  const wiped = flagged.map((l) => ({ ...l, flag: "", flagKind: "" }))
  assert.equal(crossCheck([c], wiped, NOW).length, 1)
  const resolved = flagged.map((l) => ({ ...l, flagResolved: true, resolvedBy: "Shawna" }))
  assert.deepEqual(crossCheck([c], resolved, NOW), [])
  const resolvedWiped = resolved.map((l) => ({ ...l, flag: "" }))
  assert.deepEqual(crossCheck([c], resolvedWiped, NOW), [])
})

test("an order with a past line and Christmas Eve lines checks against the same-day line", () => {
  const cakes = [2, 3, 4].map((n) => cake({ id: `ck_${n}`, orderRef: "03023", sourceRef: `03023-${n - 1}`, venue: "BEACH_HOUSE", pickupTime: "08:00" }))
  const lines = [
    line({ id: "03023-1", order: "03023", venue: "Currumbin", date: "2026-12-01", time: "", item: "Gingerbread House" }),
    line({ id: "03023-2", order: "03023", venue: "Currumbin", time: "08:00", item: "Almond Croissant" }),
    line({ id: "03023-3", order: "03023", venue: "Currumbin", time: "08:00" }),
    line({ id: "03023-4", order: "03023", venue: "Currumbin", time: "08:00", item: "Large Seasonal Berry Tarte" }),
  ]
  assert.deepEqual(crossCheck(cakes, lines, NOW), [])
})

test("cancelled, collected and past cakes are not checked; staff-cancelled lines are their call", () => {
  assert.deepEqual(crossCheck([cake({ status: "CANCELLED" })], [], NOW), [])
  assert.deepEqual(crossCheck([cake({ status: "COLLECTED" })], [], NOW), [])
  assert.deepEqual(crossCheck([cake({ pickupDate: "2026-12-03" })], [], NOW), [])
  assert.equal(crossCheck([cake({ pickupDate: "2026-12-04" })], [], NOW).length, 1)
  assert.deepEqual(crossCheck([cake()], [line({ time: "07:00", staffStatus: "cancelled" })], NOW), [])
  assert.deepEqual(crossCheck([cake()], [line({ time: "07:00", status: "cancelled" })], NOW), [])
})

test("a cake with no date yet is added with no date when missing, and never flagged for its day", () => {
  const c = cake({ pickupDate: null })
  const add = crossCheck([c], [], NOW)
  assert.equal(add.length, 1)
  assert.equal(add[0].kind === "add" && add[0].line.date, "")
  assert.deepEqual(crossCheck([c], [line({ date: "2026-12-24" })], NOW), [])
})

test("a hand-entered cake with no order number is matched on name and day, and added as a staff order", () => {
  const c = cake({ id: "ckstaff1234567", source: "STAFF", orderRef: null, sourceRef: null, customerName: "Counter  Person", paid: false })
  assert.equal(lineIdFor(c), "CO-ckstaff1234567")
  assert.equal(orderNoFor(c), "CO-234567")
  const acts = crossCheck([c], [], NOW)
  assert.equal(acts.length, 1)
  const a = acts[0]
  assert.equal(a.kind, "add")
  if (a.kind !== "add") return
  assert.equal(a.line.source, "Manual")
  assert.equal(a.line.channel, "In store")
  assert.equal(a.line.payment, "")
  assert.match(a.line.flag, /^Added by hand in the old Cake orders list/)
  // Next run it is found by its id even if staff move the day.
  const moved = { ...a.line, date: "2026-12-23" }
  assert.equal(linesFor(c, [moved]).length, 1)
  // And a hand line already in Pastry Orders under the same name and day counts.
  assert.equal(linesFor(c, [line({ id: "MABC123", order: "MABC123", customer: "counter person", source: "Manual" })]).length, 1)
})

test("two missing items of one order are two lines, and an odd venue is said in the flag", () => {
  const two = [
    cake({ id: "ck_1", orderRef: "03060", sourceRef: "03060-1", venue: "TEA_GARDEN" }),
    cake({ id: "ck_2", orderRef: "03060", sourceRef: "03060-2", product: "Almond Croissant", details: null, quantity: 6 }),
  ]
  const acts = crossCheck(two, [], NOW)
  // The next run finds both and adds nothing.
  assert.deepEqual(crossCheck(two, apply([], acts), NOW), [])
  assert.deepEqual(
    acts.map((a) => a.kind === "add" && a.line.id),
    ["03060-1", "03060-2"]
  )
  const [tea, croissant] = acts.map((a) => (a.kind === "add" ? a.line : null))
  assert.equal(tea?.venue, "")
  assert.match(tea?.flag ?? "", /Tea Garden/)
  assert.equal(croissant?.item, "Almond Croissant")
  assert.equal(croissant?.qty, 6)
})

test("wording: items, readings and no long dashes", () => {
  assert.equal(itemFor("Cherry Pie", "BAKED"), "Cherry Pie, BAKED")
  assert.equal(itemFor("Tarte Signature Celebration Cake", null), "Celebration cake")
  assert.equal(itemFor("Tart \u2014 lemon", "Large \u2013 12 inch"), "Tart, lemon, Large, 12 inch")
  assert.equal(cakeReading({ pickupDate: "2026-12-24", pickupTime: "13:30", venue: "BURLEIGH" }), "Thu 24 Dec, 1:30pm, Burleigh")
  assert.equal(cakeReading({ pickupDate: null, pickupTime: null, venue: "BOTH" }), "no date")
  assert.equal(mismatchSentence({ pickupDate: "2026-12-24", pickupTime: "09:00", venue: "BEACH_HOUSE" }), "The old Cake orders list has Thu 24 Dec, 9am, Currumbin. Check which is right.")
  const add = crossCheck([cake({ message: "Congrats \u2014 Sam", checkNote: "Short notice \u2014 check" })], [], NOW)[0]
  assert.ok(add.kind === "add")
  if (add.kind === "add") assert.doesNotMatch(`${add.line.flag} ${add.line.notes} ${add.detail}`, /[\u2013\u2014]/)
  assert.deepEqual(differences({ pickupDate: "2026-12-24", pickupTime: "09:00", venue: "BURLEIGH" }, { date: "2026-12-24", time: "09:00", venue: "" }), [])
})

test("Brisbane day edges: 00:30 Brisbane on 4 Dec counts 3 Dec as past and 4 Dec as today", () => {
  const justAfterMidnight = new Date("2026-12-03T14:30:00Z")
  assert.deepEqual(crossCheck([cake({ pickupDate: "2026-12-03" })], [], justAfterMidnight), [])
  assert.equal(crossCheck([cake({ pickupDate: "2026-12-04" })], [], justAfterMidnight).length, 1)
  // 23:30 Brisbane on 3 Dec is still 3 Dec, though UTC is 13:30 the same day.
  const lateNight = new Date("2026-12-03T13:30:00Z")
  assert.equal(crossCheck([cake({ pickupDate: "2026-12-03" })], [], lateNight).length, 1)
})

test("an added line is found again after staff move its day, so it is never added twice", () => {
  const c = cake({ id: "ck_twice0001", orderRef: null, sourceRef: null, customerName: "Sample Person" })
  const first = crossCheck([c], [], NOW)
  assert.equal(first.length, 1)
  const lines = apply([], first).map((l) => ({ ...l, date: "2026-12-23", customer: "Renamed Person" }))
  // Staff moving the day is a real difference to flag, but the order is never added again.
  assert.ok(crossCheck([c], lines, NOW).every((a) => a.kind === "flag"))
})

test("a long existing flag does not make the same mismatch repeat on every run", () => {
  const c = cake()
  const l = line({ time: "07:00", flag: "x".repeat(580), flagKind: "check" })
  const first = crossCheck([c], [l], NOW)
  const after = apply([l], first)
  assert.deepEqual(crossCheck([c], after, NOW), [])
})
