import { test } from "node:test"
import assert from "node:assert/strict"
import {
  backfillConfirmed,
  cakeStrips,
  cakesTomorrowPush,
  cleanLine,
  countCards,
  groupCards,
  isConfirmedLine,
  morningPush,
  pastryFeedRows,
  scanCancels,
  scanPatch,
  showCards,
  toMake,
  todayLine,
  type PastryLine,
} from "./shared"
import { cakePrint, liveCards, parsePrintRequest, prepPrint } from "./print"

// Made-up customers only: this repo is public.
const TODAY = "2026-12-23"
const EVE = "2026-12-24"

function line(p: Partial<PastryLine> & { id: string }): PastryLine {
  return {
    order: p.id.replace(/-\d+$/, ""),
    customer: "Test Customer",
    venue: "Burleigh",
    date: EVE,
    time: "12:00",
    item: "Croissant Baked",
    qty: 1,
    price: 0,
    contact: "",
    notes: "",
    flag: "",
    flagKind: "",
    status: "active",
    source: "Squarespace",
    channel: "",
    payment: "",
    takenBy: "",
    staffStatus: "",
    staffStatusBy: "",
    staffStatusAt: "",
    staffStatusNote: "",
    changeNote: "",
    pickedUp: false,
    pickedUpBy: "",
    pickedUpAt: "",
    flagResolved: false,
    resolvedBy: "",
    resolvedAt: "",
    resolvedNote: "",
    confirmed: null,
    confirmedBy: "",
    confirmedAt: "",
    updatedAt: "",
    ...p,
  }
}

test("confirmed: the scan's say wins; when it does not say, Squarespace and Manual are confirmed, the rest pending", () => {
  assert.equal(isConfirmedLine({ source: "Squarespace", confirmed: null }), true)
  assert.equal(isConfirmedLine({ source: "Manual" }), true)
  assert.equal(isConfirmedLine({ source: "Email or form", confirmed: null }), false)
  assert.equal(isConfirmedLine({ source: "Now Book It" }), false)
  assert.equal(isConfirmedLine({ source: "" }), false)
  assert.equal(isConfirmedLine({ source: "Email or form", confirmed: true }), true)
  assert.equal(isConfirmedLine({ source: "Squarespace", confirmed: false }), false)
  assert.equal(isConfirmedLine({ source: "Manual", confirmed: false }), false)
})

// Christmas Eve at Burleigh: two website orders and a manual one, plus an
// emailed request for unbaked croissants nobody has confirmed.
const WEB = line({ id: "9201-1", item: "Croissant (baked)", qty: 20 })
const SHOP = line({ id: "MAAAAAA-1", item: "Baked Croissant", qty: 8, source: "Manual", channel: "In store", payment: "Paid" })
const ASK = line({ id: "Ask-1", order: "Ask", customer: "Pending Person", item: "Croissants, unbaked (6, for baking at home)", qty: 6, source: "Email or form", flag: "Manager to confirm.", flagKind: "check" })
const CAKE_ASK = line({ id: "Cake-1", order: "Cake", customer: "Cake Asker", item: "Celebration cake 8in vanilla", source: "Email or form" })
const ROWS = [WEB, SHOP, ASK, CAKE_ASK]

test("a pending order is out of To make, every count, the cake strips, the headline and the pushes", () => {
  const cards = groupCards(ROWS)
  const ask = cards.find((c) => c.order === "Ask")!
  assert.equal(ask.pending, true)
  assert.equal(ask.dead, false)
  assert.equal(cards.find((c) => c.order === "9201")!.pending, false)
  assert.equal(cards.find((c) => c.order === "MAAAAAA")!.pending, false)

  const burleigh = toMake(cards, "Burleigh")[0]
  assert.deepEqual(burleigh.items, [{ item: "Croissant (baked)", qty: 28 }])
  assert.equal(burleigh.total, 28)

  const n = countCards(cards, TODAY)
  assert.equal(n.tomorrow, 2)
  assert.equal(n.all, 2)
  assert.equal(n.cakes, 0)
  assert.equal(n.attention, 0)
  assert.equal(n.pending, 2)
  assert.deepEqual(n.days, [{ day: EVE, count: 2 }])

  assert.deepEqual(cakeStrips(cards, TODAY), [])
  assert.equal(cakesTomorrowPush(cards, TODAY), null)
  const eve = groupCards(ROWS)
  assert.equal(todayLine(eve, EVE), "Today, Thursday 24 December: 28 items to make, 2 pickups, 0 cakes")
  assert.equal(morningPush(eve, EVE)!.title, "Pastry orders today: 2 pickups")
  assert.equal(morningPush(eve, EVE)!.body, "Burleigh: 28 items.")
})

test("the Pending view lists only pending orders; the other views leave them out", () => {
  const cards = groupCards(ROWS)
  assert.deepEqual(showCards(cards, "pending", TODAY).map((c) => c.order).sort(), ["Ask", "Cake"])
  for (const show of ["tomorrow", "next7", "cakes", "attention", "all", `day:${EVE}`] as const) {
    assert.equal(showCards(cards, show, TODAY).some((c) => c.pending), false, show)
  }
  // A pending order a manager cancelled is not "pending" any more.
  const gone = groupCards([{ ...ASK, staffStatus: "cancelled" }])
  assert.equal(countCards(gone, TODAY).pending, 0)
  assert.deepEqual(showCards(gone, "pending", TODAY), [])
})

test("every printout and the Shifts feed leave pending orders out", () => {
  const cards = liveCards(ROWS)
  assert.deepEqual(cards.map((c) => c.order).sort(), ["9201", "MAAAAAA"])
  assert.equal(prepPrint(cards, EVE, "Burleigh").columns[0].total, 28)
  assert.deepEqual(cakePrint(cards, parsePrintRequest({ kind: "cakes", day: EVE, range: "day" }, TODAY)), { rows: [], undated: [] })
  const paid = ROWS.map((l) => ({ ...l, payment: "Paid" }))
  assert.deepEqual(pastryFeedRows(paid, EVE, EVE).map((r) => r.id).sort(), ["pastry:9201:2026-12-24", "pastry:MAAAAAA:2026-12-24"])
})

test("confirmed by a manager, or by the scan, it counts again", () => {
  const byStaff = groupCards([WEB, { ...ASK, confirmed: true, confirmedBy: "Test Manager", confirmedAt: "2026-12-23T09:00:00+10:00" }])
  assert.equal(byStaff.find((c) => c.order === "Ask")!.pending, false)
  assert.deepEqual(byStaff.find((c) => c.order === "Ask")!.confirmedBy, { by: "Test Manager", at: "2026-12-23T09:00:00+10:00" })
  assert.deepEqual(toMake(byStaff, "Burleigh")[0].items.map((i) => `${i.qty} ${i.item}`), ["20 Croissant (baked)", "6 Croissants, unbaked (6, for baking at home)"])
  const byScan = groupCards([{ ...ASK, confirmed: true }])
  assert.equal(byScan[0].pending, false)
  assert.equal(byScan[0].confirmedBy, null)
  // A website order the scan says is not confirmed waits too.
  assert.equal(groupCards([{ ...WEB, confirmed: false }])[0].pending, true)
})

test("an order with any confirmed line counts whole (the stock matters most)", () => {
  const mixed = groupCards([line({ id: "Mix-1", order: "Mix", source: "Email or form", confirmed: true }), line({ id: "Mix-2", order: "Mix", source: "Email or form", item: "Cherry Pie Baked" })])
  assert.equal(mixed[0].pending, false)
  assert.equal(toMake(mixed, "Burleigh")[0].total, 2)
})

test("scan intake reads confirmed as true, false or not said; who confirmed is never taken from a post", () => {
  assert.equal(cleanLine({ id: "a-1", confirmed: true })!.confirmed, true)
  assert.equal(cleanLine({ id: "a-1", confirmed: "true" })!.confirmed, true)
  assert.equal(cleanLine({ id: "a-1", confirmed: false })!.confirmed, false)
  assert.equal(cleanLine({ id: "a-1", confirmed: "false" })!.confirmed, false)
  assert.equal(cleanLine({ id: "a-1", confirmed: "yes" })!.confirmed, null)
  assert.equal(cleanLine({ id: "a-1" })!.confirmed, null)
  const r = cleanLine({ id: "a-1", confirmed: true, confirmedBy: "Someone", confirmedAt: "2026-12-01T00:00:00+10:00" })!
  assert.equal(r.confirmedBy, "")
  assert.equal(r.confirmedAt, "")
})

test("the hourly scan never overwrites a confirm done in Staff tools", () => {
  const confirmedHere = { ...ASK, confirmed: true, confirmedBy: "Test Manager", confirmedAt: "2026-12-23T09:00:00+10:00" }
  // The scan still says false: nothing changes.
  assert.equal(scanPatch(confirmedHere, { ...ASK, confirmed: false }), null)
  // Other scan fields still update, but never confirmed or who confirmed.
  const p = scanPatch(confirmedHere, { ...ASK, confirmed: false, time: "12:30", updatedAt: "2026-12-23T10:13:00+10:00" })!
  assert.equal(p.time, "12:30")
  assert.equal("confirmed" in p, false)
  assert.equal("confirmedBy" in p, false)
  assert.equal("confirmedAt" in p, false)
})

test("before a staff confirm the scan's say goes in; a post that does not say leaves it alone", () => {
  assert.deepEqual(scanPatch(ASK, { ...ASK, confirmed: true, updatedAt: "u" }), { confirmed: true, updatedAt: "u" })
  const scanSaidYes = { ...ASK, confirmed: true }
  assert.deepEqual(scanPatch(scanSaidYes, { ...ASK, confirmed: false, updatedAt: "u" }), { confirmed: false, updatedAt: "u" })
  assert.equal(scanPatch(scanSaidYes, { ...ASK, confirmed: null }), null)
  // After Undo confirm (who and when cleared) the scan has its say again.
  const undone = { ...ASK, confirmed: null, confirmedBy: "", confirmedAt: "" }
  assert.deepEqual(scanPatch(undone, { ...ASK, confirmed: false, updatedAt: "u" }), { confirmed: false, updatedAt: "u" })
  // Manual rows are never touched by the scan at all.
  assert.equal(scanPatch(SHOP, { ...SHOP, confirmed: false }), null)
})

const NOW = "2026-12-23T09:30:00+10:00"
const CANCEL = { staffStatus: "cancelled", staffStatusBy: "Tracker Person", staffStatusAt: "2026-12-22T16:41:00+10:00", staffStatusNote: "Replaced by another order." }

test("tracker cancels: a whole order cancelled in the tracker is marked cancelled here, never deleted", () => {
  const here = [line({ id: "7001-1", date: "2026-12-25" }), line({ id: "7001-2", date: "2026-12-25", item: "Cherry Pie Baked" })]
  const sent = here.map((l) => ({ ...l, ...CANCEL }))
  assert.deepEqual(scanCancels(here, sent, NOW), [
    { id: "7001-1", ...CANCEL },
    { id: "7001-2", ...CANCEL },
  ])
  // Refunds too, and a cancel with no who or when still lands.
  const refund = scanCancels([here[0]], [{ ...here[0], staffStatus: "refunded", staffStatusBy: "", staffStatusAt: "" }], NOW)
  assert.deepEqual(refund, [{ id: "7001-1", staffStatus: "refunded", staffStatusBy: "Tracker", staffStatusAt: NOW, staffStatusNote: "" }])
  // After the patch the order is out of every total.
  const cards = groupCards(here.map((l) => ({ ...l, ...CANCEL })))
  assert.equal(cards[0].dead, true)
  assert.equal(toMake(cards, "Burleigh")[0].total, 0)
})

test("tracker cancels: a line-only cancel never greys the whole order here", () => {
  const cake = [line({ id: "7101-1", order: "7101", item: "Celebration cake 8in vanilla" }), line({ id: "Dup-1", order: "7101", item: "Celebration cake 8in vanilla" })]
  const sent = [cake[0], { ...cake[1], ...CANCEL }]
  assert.deepEqual(scanCancels(cake, sent, NOW), [])
})

test("tracker cancels: never over a status staff set here, never on Manual rows, never after staff put it back", () => {
  const dup = line({ id: "7201-1", staffStatus: "duplicate" })
  assert.deepEqual(scanCancels([dup], [{ ...dup, ...CANCEL }], NOW), [])
  const shop = line({ id: "MBBBBBB-1", source: "Manual" })
  assert.deepEqual(scanCancels([shop], [{ ...shop, ...CANCEL }], NOW), [])
  // Staff tapped Undo after the tracker's cancel (the restore time is kept): no re-cancel.
  const restored = line({ id: "7301-1", staffStatusAt: "2026-12-22T17:00:00+10:00" })
  assert.deepEqual(scanCancels([restored], [{ ...restored, ...CANCEL }], NOW), [])
  // A newer cancel in the tracker after that restore does land.
  const newer = { ...CANCEL, staffStatusAt: "2026-12-22T18:00:00+10:00" }
  assert.equal(scanCancels([restored], [{ ...restored, ...newer }], NOW).length, 1)
  // A row not here yet is not patched (the create takes the tracker's status).
  assert.deepEqual(scanCancels([], [{ ...line({ id: "7401-1" }), ...CANCEL }], NOW), [])
  // Not cancelled in the tracker: nothing.
  assert.deepEqual(scanCancels([line({ id: "7501-1" })], [line({ id: "7501-1" })], NOW), [])
})

test("backfill: logged Confirmed and paid website orders are confirmed; nothing else is", () => {
  const rows = [
    { id: "Ask-1", order: "Ask", source: "Email or form", payment: "", updatedAt: "2026-12-11T11:13:13+10:00", confirmedAt: "" },
    { id: "Web-1", order: "09142", source: "Email or form", payment: "", updatedAt: "2026-12-22T17:23:00+10:00", confirmedAt: "" },
    { id: "Enq-1", order: "Enq", source: "Email or form", payment: "", updatedAt: "2026-12-22T17:14:00+10:00", confirmedAt: "" },
    { id: "9301-1", order: "9301", source: "Squarespace", payment: "", updatedAt: "2026-12-10T18:13:08+10:00", confirmedAt: "" },
    { id: "9302-1", order: "9302", source: "Squarespace", payment: "Paid", updatedAt: "", confirmedAt: "" },
    { id: "9303-1", order: "9303", source: "Squarespace", payment: "Deposit paid", updatedAt: "x", confirmedAt: "" },
    { id: "MCCCCCC-1", order: "MCCCCCC", source: "Manual", payment: "Pay on pickup", updatedAt: "x", confirmedAt: "" },
    { id: "NBI-1", order: "NBI", source: "Now Book It", payment: "", updatedAt: "x", confirmedAt: "" },
  ]
  const log = [
    { order: "Ask", action: "Added", at: "2026-12-02T14:13:23+10:00" },
    { order: "Ask", action: "Confirmed", at: "2026-12-22T16:41:00+10:00" },
    { order: "09142", action: "Confirmed", at: "2026-12-22T10:13:00+10:00" },
    { order: "Enq", action: "Changed", at: "2026-12-22T17:14:00+10:00" },
    { order: "9301", action: "Added", at: "2026-12-10T16:12:57+10:00" },
  ]
  const b = backfillConfirmed(rows, log, NOW)
  assert.deepEqual([...b.entries()].sort(), [
    ["9301-1", "2026-12-10T16:12:57+10:00"],
    ["9302-1", NOW],
    ["Ask-1", "2026-12-22T16:41:00+10:00"],
    ["Web-1", "2026-12-22T10:13:00+10:00"],
  ])
  // After the backfill only the enquiry and the booking wait; the scan can no longer unset the others.
  const after = rows.map((r) => ({ ...line({ id: r.id, order: r.order, source: r.source, payment: r.payment }), ...(b.has(r.id) ? { confirmed: true, confirmedBy: "backfill", confirmedAt: b.get(r.id) } : {}) }))
  assert.deepEqual(groupCards(after).filter((c) => c.pending).map((c) => c.order).sort(), ["Enq", "NBI"])
  const asked = after.find((r) => r.id === "Ask-1")!
  assert.equal(scanPatch(asked, { ...asked, confirmed: false, confirmedBy: "", confirmedAt: "" }), null)
})
