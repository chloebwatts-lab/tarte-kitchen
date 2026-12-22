import { test } from "node:test"
import assert from "node:assert/strict"
import { groupTotals, itemKey, mergeMap, resolveKey, type ItemMerge } from "./item-names"
import { PASTRY_VENUES, byVenue, everyVenue, groupCards, morningPush, openLines, splitWords, toMake, todayLine, type MakeColumn, type PastryLine } from "./shared"
import { dayOrders, liveCards, parsePrintRequest, prepPrint } from "./print"

/**
 * Pre-push guard tests for All venues (23 Dec 2026): the joined To make must
 * be the venue columns added up, item by item, and nothing else may change.
 * Made-up customers only: this repo is public.
 */

const TODAY = "2026-12-23"
const EVE = "2026-12-24"

function line(p: Partial<PastryLine> & { id: string }): PastryLine {
  return {
    order: p.id.replace(/-\d+$/, ""),
    customer: "Sample Buyer",
    venue: "Burleigh",
    date: EVE,
    time: "09:00",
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

const MERGES: ItemMerge[] = [
  // Currumbin writes it one way, Burleigh another; the owner merged them.
  { from: "Croissant au beurre", to: "Croissant Baked", by: "Test Owner", at: "2026-12-22T09:00:00+10:00" },
  { from: "Pie of the day (cherry)", to: "Cherry Pie Baked", by: "Test Owner", at: "2026-12-22T09:05:00+10:00" },
]

// Christmas Eve, both venues, with every way a line can drop out.
const ROWS: PastryLine[] = [
  line({ id: "7001-1", qty: 30, item: "Croissant Baked" }),
  line({ id: "7001-2", qty: 6, item: "Pain au Chocolat" }),
  line({ id: "7002-1", qty: 21, item: "Croissant (baked)" }),
  line({ id: "7003-1", qty: 12, item: "baked croissant", venue: "Currumbin" }),
  line({ id: "7004-1", qty: 3, item: "Croissant au beurre", venue: "Currumbin" }),
  line({ id: "7005-1", qty: "4" as unknown as number, item: "Cherry Pie Baked", venue: "Currumbin" }),
  line({ id: "7006-1", qty: 2, item: "Pie of the day (cherry)" }),
  line({ id: "7007-1", qty: 2, item: "Cherry Pie Par-baked" }),
  line({ id: "7008-1", qty: 1, item: "Celebration cake 8in vanilla", venue: "Currumbin" }),
  line({ id: "7009-1", qty: 0, item: "Pain au Chocolat", venue: "Currumbin" }),
  line({ id: "M7010-1", order: "M7010", qty: 8, item: "Baked Croissant", source: "Manual", channel: "In store", payment: "Paid", venue: "Currumbin" }),
  // Out of every total.
  line({ id: "Ask-1", order: "Ask", qty: 40, item: "Croissant Baked", source: "Email or form" }),
  line({ id: "7011-1", qty: 9, item: "Croissant Baked", staffStatus: "cancelled" }),
  line({ id: "7012-1", qty: 9, item: "Croissant Baked", venue: "Currumbin", staffStatus: "refunded" }),
  line({ id: "7003-2", qty: 12, item: "baked croissant", venue: "Currumbin", staffStatus: "duplicate" }),
  line({ id: "7013-1", qty: 5, item: "Croissant Baked", status: "cancelled" }),
  line({ id: "7014-1", qty: 1, item: "Gift card $50" }),
  // No venue the scan could read: out of every To make column, so out of the joined one too.
  line({ id: "7015-1", qty: 7, item: "Croissant Baked", venue: "" }),
]

const keyOf = (name: string, merges: readonly ItemMerge[]) => resolveKey(itemKey(name) || `raw:${name}`, mergeMap(merges))

function byKey(col: MakeColumn, merges: readonly ItemMerge[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const i of col.items) m.set(keyOf(i.item, merges), (m.get(keyOf(i.item, merges)) ?? 0) + i.qty)
  return m
}

for (const [label, merges] of [["with the owner's merges", MERGES], ["with no merges", []]] as const) {
  test(`All venues ${label}: every joined line is the venue columns' same item added up, and each share is that venue's own line`, () => {
    for (const cards of [groupCards(openLines(ROWS, TODAY)), liveCards(ROWS)]) {
      const cols = toMake(cards, "Both", merges)
      const [all] = toMake(cards, "All", merges)
      assert.equal(all.total, cols.reduce((s, c) => s + c.total, 0))
      const per = new Map(cols.map((c) => [c.venue, byKey(c, merges)]))
      const joinedKeys = new Set<string>()
      for (const i of all.items) {
        const k = keyOf(i.item, merges)
        assert.equal(joinedKeys.has(k), false, `${i.item} is on one joined line only`)
        joinedKeys.add(k)
        const split = i.split ?? []
        assert.equal(split.reduce((s, v) => s + v.qty, 0), i.qty, `${i.item}: the shares add up to the line`)
        for (const v of PASTRY_VENUES) {
          const share = split.find((s) => s.venue === v)?.qty ?? 0
          assert.equal(share, per.get(v)!.get(k) ?? 0, `${i.item} at ${v}`)
        }
        // Shares are in venue order and never name a venue with none.
        assert.deepEqual(split.map((s) => s.venue), PASTRY_VENUES.filter((v) => split.some((s) => s.venue === v)))
        assert.ok(split.every((s) => s.qty !== 0 && s.venue !== ""))
      }
      // Every item on a venue column is on the joined list.
      for (const c of cols) for (const k of byKey(c, merges).keys()) assert.ok(joinedKeys.has(k), `${c.venue} ${k}`)
    }
  })
}

test("All venues: the croissant line joins three spellings and a merge; the numbers are the real Christmas Eve split", () => {
  const [all] = toMake(groupCards(openLines(ROWS, TODAY)), "All", MERGES)
  const croissant = all.items.find((i) => keyOf(i.item, MERGES) === keyOf("Croissant Baked", MERGES))!
  assert.equal(croissant.qty, 74)
  assert.equal(splitWords(croissant.split), "Burleigh 51 · Currumbin 23")
  const pie = all.items.find((i) => keyOf(i.item, MERGES) === keyOf("Cherry Pie Baked", MERGES))!
  assert.equal(splitWords(pie.split), "Burleigh 2 · Currumbin 4")
  // Par-baked stays its own line, one venue.
  assert.equal(splitWords(all.items.find((i) => /par-baked/i.test(i.item))!.split), "Burleigh 2")
  // A zero-quantity line never shows as a share.
  assert.equal(splitWords(all.items.find((i) => /pain au chocolat/i.test(i.item))!.split), "Burleigh 6")
})

test("Both and one venue are unchanged: no split, no joined flag, the same shape as before", () => {
  const cards = groupCards(openLines(ROWS, TODAY))
  for (const v of ["Both", "Burleigh", "Currumbin"] as const) {
    for (const col of toMake(cards, v, MERGES)) {
      assert.deepEqual(Object.keys(col).sort(), ["items", "total", "venue"], v)
      for (const i of col.items) assert.deepEqual(Object.keys(i).sort(), ["item", "qty"], `${v} ${i.item}`)
    }
  }
  assert.deepEqual(
    toMake(cards, "Both", MERGES).map((c) => [c.venue, c.total]),
    [
      ["Burleigh", 61],
      ["Currumbin", 28],
    ]
  )
  // groupTotals without splitBy is unchanged too.
  assert.deepEqual(groupTotals([{ item: "Croissant Baked", qty: 2, venue: "Burleigh" }]), [{ item: "Croissant Baked", qty: 2 }])
  // The headline and the morning push still count venue by venue.
  const day = groupCards(openLines(ROWS.map((l) => ({ ...l, date: TODAY })), TODAY))
  assert.equal(todayLine(day, TODAY), "Today, Wednesday 23 December: 89 items to make, 11 pickups, 1 cake")
  assert.equal(morningPush(day, TODAY)!.body, "Burleigh: 61 items. Currumbin: 28 items. 1 cake.")
})

test("All venues lists the same orders as Both, venue-unset ones included, on screen and on every printout", () => {
  const cards = groupCards(openLines(ROWS, TODAY))
  assert.deepEqual(byVenue(cards, "All"), byVenue(cards, "Both"))
  assert.equal(everyVenue("All"), true)
  assert.equal(everyVenue("Both"), true)
  assert.equal(everyVenue("Burleigh"), false)
  const live = liveCards(ROWS)
  assert.deepEqual(dayOrders(live, EVE, "All"), dayOrders(live, EVE, "Both"))
  assert.ok(dayOrders(live, EVE, "All").some((c) => c.venue === ""))
  const p = prepPrint(live, EVE, "All", MERGES)
  assert.deepEqual(p.orders, prepPrint(live, EVE, "Both", MERGES).orders)
  assert.equal(p.columns[0].total, 89)
  // The link round trip, and odd venues still fall back to Both.
  for (const kind of ["prep", "cakes", "slips", "pickups"]) assert.equal(parsePrintRequest({ kind, day: EVE, venue: "All" }, TODAY).venue, "All")
  for (const odd of ["all", "ALL", "All venues", ["All", "Burleigh"]]) {
    const v = parsePrintRequest({ kind: "prep", venue: odd }, TODAY).venue
    assert.equal(v, Array.isArray(odd) ? "All" : "Both", String(odd))
  }
})

test("splitWords: nothing to say is an empty string", () => {
  assert.equal(splitWords([]), "")
  assert.equal(splitWords(), "")
  assert.equal(splitWords([{ venue: "Currumbin", qty: 1 }]), "Currumbin 1")
  assert.equal(splitWords([{ venue: "Burleigh", qty: 51 }, { venue: "Currumbin", qty: 12 }]), "Burleigh 51 · Currumbin 12")
})
