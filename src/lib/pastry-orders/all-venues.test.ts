import { test } from "node:test"
import assert from "node:assert/strict"
import { byVenue, groupCards, splitWords, toMake, type PastryLine } from "./shared"
import { parsePrintRequest, prepPrint, printHref, venueWords } from "./print"
import { screenLabel } from "./suggest"
import type { ItemMerge } from "./item-names"

// All venues (23 Dec 2026): one joined To make, the same item across every
// venue on one line, each venue's share under it. Made-up customers only.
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

const EVE_LINES: PastryLine[] = [
  line({ id: "5001-1", qty: 30, item: "Croissant Baked" }),
  line({ id: "5002-1", qty: 21, item: "Croissant (baked)" }),
  line({ id: "5003-1", qty: 12, item: "baked croissant", venue: "Currumbin" }),
  line({ id: "5004-1", qty: 2, item: "Cherry Pie Par-baked" }),
  line({ id: "5005-1", qty: 5, item: "Cherry Pie Baked", venue: "Currumbin" }),
  line({ id: "5006-1", qty: 3, item: "Cherry Pie", venue: "Burleigh" }),
  line({ id: "5007-1", qty: 1, item: "Celebration Cake 8in Vanilla", venue: "Currumbin" }),
  // Out of every total: pending (an enquiry), cancelled, a duplicate, a customer-cancelled line.
  line({ id: "Ask-1", order: "Ask", qty: 10, item: "Croissant Baked", source: "Email or form" }),
  line({ id: "5008-1", qty: 6, item: "Croissant Baked", staffStatus: "cancelled" }),
  line({ id: "Dup-1", order: "5003", qty: 12, item: "baked croissant", venue: "Currumbin", staffStatus: "duplicate" }),
  line({ id: "5009-1", qty: 4, item: "Croissant Baked", venue: "Currumbin", status: "cancelled" }),
  // An email order confirmed in Staff tools counts.
  line({ id: "Yes-1", order: "Yes", qty: 8, item: "Croissant Baked", venue: "Currumbin", source: "Email or form", confirmed: true, confirmedBy: "Test Manager", confirmedAt: "2026-12-22T10:00:00+10:00" }),
]

test("All venues: the same item joins across venues on one line, with the venue split", () => {
  const cards = groupCards(EVE_LINES.filter((l) => l.status !== "cancelled"))
  const [all] = toMake(cards, "All")
  assert.equal(all.joined, true)
  assert.equal(all.venue, "All venues")
  const croissant = all.items.find((i) => /croissant/i.test(i.item))!
  assert.equal(croissant.qty, 71)
  assert.deepEqual(croissant.split, [
    { venue: "Burleigh", qty: 51 },
    { venue: "Currumbin", qty: 20 },
  ])
  assert.equal(splitWords(croissant.split), "Burleigh 51 · Currumbin 20")
  // Baked and Par-baked stay apart; a cake keeps its own line, one venue only.
  const pies = all.items.filter((i) => /cherry pie/i.test(i.item))
  assert.deepEqual(pies.map((i) => [i.qty, splitWords(i.split)]).sort(), [
    [2, "Burleigh 2"],
    [8, "Burleigh 3 · Currumbin 5"],
  ])
  assert.equal(all.items.find((i) => /celebration/i.test(i.item))!.qty, 1)
})

test("All venues: every joined line equals the venue columns added up, and so does the total", () => {
  const cards = groupCards(EVE_LINES.filter((l) => l.status !== "cancelled"))
  const cols = toMake(cards, "Both")
  const [all] = toMake(cards, "All")
  assert.equal(all.total, cols.reduce((s, c) => s + c.total, 0))
  for (const i of all.items) for (const s of i.split!) {
    const col = cols.find((c) => c.venue === s.venue)!
    assert.ok(col.items.some((x) => x.qty === s.qty), `${s.venue} ${s.qty} for ${i.item} is on that venue's own list`)
  }
  // The venue's own views are unchanged: no split, not joined.
  assert.equal(cols.length, 2)
  assert.ok(cols.every((c) => !c.joined && c.items.every((i) => i.split === undefined)))
  assert.deepEqual(toMake(cards, "Burleigh").map((c) => c.venue), ["Burleigh"])
})

test("All venues: owner merges apply, and an order with no venue set stays out like the venue columns", () => {
  const merges: ItemMerge[] = [{ from: "Croissant au beurre", to: "Croissant Baked", by: "Test Owner", at: "2026-12-22T09:00:00+10:00" }]
  const cards = groupCards([
    line({ id: "6001-1", qty: 4, item: "Croissant Baked" }),
    line({ id: "6002-1", qty: 3, item: "Croissant au beurre", venue: "Currumbin" }),
    line({ id: "6003-1", qty: 9, item: "Croissant Baked", venue: "" }),
  ])
  const [all] = toMake(cards, "All", merges)
  assert.deepEqual(all.items, [{ item: "Croissant Baked", qty: 7, split: [{ venue: "Burleigh", qty: 4 }, { venue: "Currumbin", qty: 3 }] }])
  // Without the merge they stay two lines.
  assert.equal(toMake(cards, "All")[0].items.length, 2)
  // Nothing at all: an empty joined column, total 0.
  assert.deepEqual(toMake([], "All"), [{ venue: "All venues", total: 0, items: [], joined: true }])
})

test("All venues: lists every venue's orders, and the printout takes it from the link", () => {
  const cards = groupCards(EVE_LINES.filter((l) => l.status !== "cancelled"))
  assert.equal(byVenue(cards, "All").length, cards.length)
  const req = parsePrintRequest({ kind: "prep", day: EVE, venue: "All" }, "2026-12-23")
  assert.equal(req.venue, "All")
  assert.equal(parsePrintRequest(Object.fromEntries(new URLSearchParams(printHref(req).split("?")[1])), "2026-12-23").venue, "All")
  const p = prepPrint(cards, EVE, "All")
  assert.equal(p.columns.length, 1)
  assert.equal(p.columns[0].joined, true)
  assert.ok(p.orders.some((c) => c.venue === "Burleigh") && p.orders.some((c) => c.venue === "Currumbin"))
  assert.equal(venueWords("All"), "All venues, one total")
  assert.equal(venueWords("Both"), "Burleigh and Currumbin")
  assert.equal(screenLabel("Today", "All"), "Pastry Orders: Today, all venues, one total")
  // Anything odd in the link still falls back to both venues.
  assert.equal(parsePrintRequest({ venue: "all" }, "2026-12-23").venue, "Both")
})
