import { test } from "node:test"
import assert from "node:assert/strict"
import {
  cakeStrips,
  cakesTomorrowPush,
  cleanLine,
  countCards,
  groupCards,
  isConfirmedLine,
  morningPush,
  pastryFeedRows,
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
