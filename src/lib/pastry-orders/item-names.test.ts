import { test } from "node:test"
import assert from "node:assert/strict"
import { addMerge, bestName, groupTotals, itemKey, itemParts, mergeMap, nameGroups, parseMerges, removeMerge, resolveKey, type ItemMerge } from "./item-names"
import { groupCards, openLines, pastryFeedRows, toMake, type PastryLine } from "./shared"
import { cakePrint, liveCards, parsePrintRequest, prepPrint } from "./print"

const TODAY = "2026-12-24"

function line(p: Partial<PastryLine> & { id: string }): PastryLine {
  return {
    order: p.id.replace(/-\d+$/, ""),
    customer: "Test Customer",
    venue: "Burleigh",
    date: TODAY,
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
    updatedAt: "",
    ...p,
  }
}

const same = (a: string, b: string) => assert.equal(itemKey(a), itemKey(b), `"${a}" and "${b}" should be one line`)
const apart = (a: string, b: string) => assert.notEqual(itemKey(a), itemKey(b), `"${a}" and "${b}" must stay apart`)

test("Shawna's examples: capitals, dashes, brackets, spaces and word order do not count", () => {
  same("Croissant (baked)", "Baked Croissant")
  same("Croissant (baked)", "Croissant Baked")
  same("Croissant Baked", "croissant   baked")
  same("Mini Cherry Pie 5 pack", "Mini Cherry Pie 5 Pack")
  same("Mini Cherry Pie 5-Pack", "Mini cherry pie, 5 pack")
  same("Cherry Pie - baked", "Cherry Pie Baked")
  same("Cherry Pie, Baked", "Baked cherry pie")
})

test("Cherry Pie is Cherry Pie Baked; Choc Chip Cookie is Chocolate chip cookie", () => {
  same("Cherry Pie", "Cherry Pie Baked")
  same("Cherry pie", "CHERRY PIE (BAKED)")
  same("Choc Chip Cookie", "Chocolate chip cookie")
  same("Choc-chip cookies", "Chocolate Chip Cookie")
})

test("baked, par-baked and unbaked never join, whatever the word order or spelling", () => {
  const baked = itemKey("Croissant (baked)")
  for (const n of ["Croissant unbaked", "Unbaked croissant", "Croissant (unbaked)", "Croissant un-baked", "Croissants, unbaked", "Croissant not baked"]) {
    assert.equal(itemParts(n).state, "unbaked", n)
    assert.notEqual(itemKey(n), baked, n)
  }
  for (const n of ["Par-baked croissant", "Croissant par baked", "Parbaked Croissant", "Croissant (part-baked)", "Croissant Par-bake"]) {
    assert.equal(itemParts(n).state, "parbaked", n)
    assert.notEqual(itemKey(n), baked, n)
  }
  same("Par-baked croissant", "Croissant (par baked)")
  same("Unbaked croissant", "Croissant un-baked")
  apart("Par-baked croissant", "Unbaked croissant")
  apart("Cherry Pie Par-baked", "Cherry Pie Baked")
  apart("Cherry Pie Par-baked", "Cherry Pie")
  apart("Par-baked Cherry Pie", "Baked Cherry Pie")
  // The "baked" inside par-baked is not a second bake word.
  assert.deepEqual(itemParts("Cherry Pie Par-baked").words, ["cherry", "pie"])
  // Both written: the less-baked word wins, so it never lands on the Baked line.
  assert.equal(itemParts("Croissant baked / unbaked").state, "unbaked")
  assert.equal(itemParts("Baked or par-baked cherry pie").state, "parbaked")
})

test("Mini stays apart from regular, in any word order", () => {
  apart("Mini Cherry Pie 5 Pack", "Cherry Pie Baked")
  apart("Mini Cherry Pie", "Cherry Pie")
  same("Mini Cherry Pie", "Cherry Pie Mini")
  apart("Mini croissant", "Croissant")
  apart("Mini Cherry Pie 5 Pack", "Mini Cherry Pie 5 Pack Par-baked")
  apart("Large Seasonal Berry Tarte", "Seasonal Berry Tarte")
  same("Lemon meringue tart, large", "Large Lemon Meringue Tarte")
})

test("each celebration cake size and flavour is its own line; 8in, 8 inch and 8\" are one size", () => {
  apart("Celebration cake 6in raspberries and cream", "Celebration cake 8in raspberries and cream")
  apart("Celebration cake 8in raspberries and cream", "Celebration cake 8in chocolate")
  apart("Celebration cake 8in raspberries and cream", "Celebration cake 8in raspberries dulce de leche")
  same("Celebration cake 8in raspberries and cream", "Celebration Cake 8 inch Raspberries & Cream")
  same("Celebration cake 8in raspberries and cream", 'celebration cake 8" raspberries and cream')
  same("Celebration cake 8in raspberries and cream", "Celebration cake 8-inch raspberries and cream")
  apart("Celebration cake 10in vanilla", "Celebration cake 6in vanilla")
})

test("different items stay apart: a word the rules do not know keeps two lines", () => {
  apart("Almond Croissant", "Croissant Baked")
  apart("Chocolate Croissant", "Croissant Baked")
  apart("Plain Croissant Baked", "Croissant Baked")
  apart("Strawberry Muffin Top", "Strawberry Muffin Top Pie")
  apart("Croissants, unbaked (6, for baking at home)", "Croissant Baked")
  apart("Pistachio Cookie", "Choc Chip Cookie")
  apart("Raspberry Tarte", "Strawberry Tarte")
  apart("Pecan Pie", "Cherry Pie")
  assert.equal(itemKey(""), "")
  assert.equal(itemKey(" - () "), "")
})

test("the shown name is the website's product name, then the cleanest, then the most used", () => {
  assert.equal(
    bestName([
      { name: "Baked Croissant", lines: 5, online: 0 },
      { name: "Croissant (baked)", lines: 2, online: 2 },
      { name: "Croissant Baked", lines: 4, online: 4 },
    ]),
    "Croissant Baked"
  )
  assert.equal(bestName([{ name: "Cherry pie", lines: 3, online: 0 }, { name: "Cherry Pie Baked", lines: 1, online: 1 }]), "Cherry Pie Baked")
  assert.equal(bestName([{ name: "Mini Cherry Pie 5 pack", lines: 3, online: 3 }, { name: "Mini Cherry Pie 5 Pack", lines: 5, online: 5 }]), "Mini Cherry Pie 5 Pack")
  assert.equal(bestName([]), "")
})

test("Christmas Eve at Burleigh: one baked croissant line, unbaked apart, cherry pies together, par-baked apart", () => {
  const cards = groupCards([
    line({ id: "9001-1", item: "Croissant (baked)", qty: 20 }),
    line({ id: "9002-1", item: "Croissant (baked)", qty: 1 }),
    line({ id: "9003-1", item: "Croissant Baked", qty: 3 }),
    line({ id: "M1-1", item: "Baked Croissant", qty: 8, source: "Manual" }),
    line({ id: "E1-1", item: "Croissants, unbaked (6, for baking at home)", qty: 6, source: "Email or form", confirmed: true }),
    line({ id: "E2-1", item: "Par-baked croissant", qty: 4, source: "Email or form", confirmed: true }),
    line({ id: "9004-1", item: "Cherry Pie Baked", qty: 2 }),
    line({ id: "M2-1", item: "Cherry pie", qty: 20, source: "Manual" }),
    line({ id: "M3-1", item: "Cherry Pie - baked", qty: 1, source: "Manual" }),
    line({ id: "9005-1", item: "Cherry Pie Par-baked", qty: 1 }),
    line({ id: "9006-1", item: "Mini Cherry Pie 5 pack", qty: 1 }),
    line({ id: "9007-1", item: "Mini Cherry Pie 5 Pack", qty: 2 }),
    line({ id: "9008-1", item: "Choc Chip Cookie", qty: 2 }),
    line({ id: "M4-1", item: "Chocolate chip cookie", qty: 3, source: "Manual" }),
    line({ id: "9009-1", item: "Croissant Baked", qty: 5, venue: "Currumbin" }),
  ])
  const [burleigh, currumbin] = toMake(cards)
  assert.deepEqual(burleigh.items, [
    { item: "Croissant Baked", qty: 32 },
    { item: "Cherry Pie Baked", qty: 23 },
    { item: "Croissants, unbaked (6, for baking at home)", qty: 6 },
    { item: "Choc Chip Cookie", qty: 5 },
    { item: "Par-baked croissant", qty: 4 },
    { item: "Mini Cherry Pie 5 Pack", qty: 3 },
    { item: "Cherry Pie Par-baked", qty: 1 },
  ])
  assert.equal(burleigh.total, 74)
  // Venues never mix.
  assert.deepEqual(currumbin.items, [{ item: "Croissant Baked", qty: 5 }])
  // Order cards keep the name as it came in.
  assert.equal(cards.find((c) => c.order === "M1")!.lines[0].item, "Baked Croissant")
})

test("the prep list printout groups the same way, and takes the owner's merges", () => {
  const cards = liveCards([
    line({ id: "9101-1", item: "Croissant (baked)", qty: 20 }),
    line({ id: "9102-1", item: "Baked Croissant", qty: 8, source: "Manual" }),
    line({ id: "9103-1", item: "Plain Croissant Baked", qty: 2 }),
    line({ id: "9104-1", item: "Unbaked croissant", qty: 6 }),
  ])
  assert.deepEqual(
    prepPrint(cards, TODAY, "Burleigh").columns[0].items.map((i) => `${i.qty} ${i.item}`),
    ["28 Croissant (baked)", "6 Unbaked croissant", "2 Plain Croissant Baked"]
  )
  const merges: ItemMerge[] = [{ from: "Plain Croissant Baked", to: "Croissant Baked", by: "Owner", at: "" }]
  assert.deepEqual(
    prepPrint(cards, TODAY, "Burleigh", merges).columns[0].items.map((i) => `${i.qty} ${i.item}`),
    ["30 Croissant (baked)", "6 Unbaked croissant"]
  )
  // The screen's To make and the printout agree.
  assert.deepEqual(toMake(cards, "Burleigh", merges), prepPrint(cards, TODAY, "Burleigh", merges).columns)
})

test("merges: any spelling of either name, chains follow, loops and no-op merges are refused", () => {
  const m1 = addMerge([], "Plain Croissant Baked", "Croissant Baked", "Owner", "t")
  assert.ok(m1.ok)
  if (!m1.ok) return
  const map = mergeMap(m1.merges)
  assert.equal(resolveKey(itemKey("plain croissant (baked)"), map), itemKey("Baked Croissant"))
  // Merging two names that already match is refused.
  assert.deepEqual(addMerge(m1.merges, "Croissant (baked)", "Baked Croissant", "Owner", "t"), { ok: false, error: "Those two already count as one line." })
  // A merge back the other way would loop.
  const back = addMerge(m1.merges, "Croissant Baked", "Plain Croissant Baked", "Owner", "t")
  assert.equal(back.ok, false)
  // Chains: A to B, B to C puts A on C.
  const m2 = addMerge(m1.merges, "Croissant Baked", "Butter croissant", "Owner", "t")
  assert.ok(m2.ok)
  if (!m2.ok) return
  assert.equal(resolveKey(itemKey("Plain Croissant Baked"), mergeMap(m2.merges)), itemKey("Butter croissant"))
  // Re-merging a name replaces its old merge.
  const m3 = addMerge(m2.merges, "plain croissant baked", "Pain au chocolat", "Owner", "t")
  assert.ok(m3.ok)
  if (!m3.ok) return
  assert.equal(m3.merges.filter((m) => itemKey(m.from) === itemKey("Plain Croissant Baked")).length, 1)
  // Undo by any spelling.
  assert.equal(removeMerge(m3.merges, "Plain croissant (baked)").length, m3.merges.length - 1)
  assert.equal(addMerge([], "", "Croissant", "Owner", "t").ok, false)
})

test("merges stored badly read as none, never a crash", () => {
  assert.deepEqual(parseMerges(null), [])
  assert.deepEqual(parseMerges("not json"), [])
  assert.deepEqual(parseMerges(JSON.stringify({ merges: [{ from: "A" }, 3, null, { from: " Cherry pie ", to: "Cherry Pie Baked", by: "Owner" }] })), [
    { from: "Cherry pie", to: "Cherry Pie Baked", by: "Owner", at: "" },
  ])
  // A stored loop does not hang the totals.
  const loop: ItemMerge[] = [
    { from: "Apple pie", to: "Pear pie", by: "", at: "" },
    { from: "Pear pie", to: "Apple pie", by: "", at: "" },
  ]
  const totals = groupTotals([{ item: "Apple pie", qty: 1 }, { item: "Pear pie", qty: 2 }], loop)
  assert.equal(totals.reduce((s, t) => s + t.qty, 0), 3)
})

test("Item names list: groups as the totals do and says which names an owner merged", () => {
  const groups = nameGroups(
    [
      { name: "Croissant (baked)", lines: 2, online: 2 },
      { name: "Croissant Baked", lines: 4, online: 4 },
      { name: "Baked Croissant", lines: 1, online: 0 },
      { name: "Plain Croissant Baked", lines: 1, online: 1 },
      { name: "Unbaked croissant", lines: 1, online: 0 },
    ],
    [{ from: "Plain Croissant Baked", to: "Croissant Baked", by: "Owner", at: "" }]
  )
  const baked = groups.find((g) => g.name === "Croissant Baked")!
  assert.deepEqual(baked.names, ["Croissant Baked", "Baked Croissant", "Croissant (baked)", "Plain Croissant Baked"])
  assert.deepEqual(baked.merged, ["Plain Croissant Baked"])
  assert.deepEqual(groups.find((g) => g.name === "Unbaked croissant")!.names, ["Unbaked croissant"])
})

test("a line marked duplicate drops out of cards, totals, printouts, the cake list and the feed; the order stays", () => {
  const rows = [
    line({ id: "8801-1", item: "Celebration cake 8in raspberries and cream", venue: "Currumbin", date: "2026-12-26", time: "14:00" }),
    line({ id: "Dup-1", order: "8801", item: "Celebration cake 8in raspberries and cream", venue: "Currumbin", date: "2026-12-26", time: "14:00", staffStatus: "duplicate" }),
  ]
  const cards = groupCards(rows)
  assert.equal(cards.length, 1)
  assert.equal(cards[0].lines.length, 1)
  assert.equal(cards[0].dead, false)
  assert.equal(cards[0].state, "confirmed")
  assert.equal(toMake(cards, "Currumbin")[0].total, 1)
  assert.equal(openLines(rows, TODAY).length, 1)
  const print = liveCards(rows)
  assert.equal(prepPrint(print, "2026-12-26", "Currumbin").columns[0].total, 1)
  assert.equal(cakePrint(print, parsePrintRequest({ kind: "cakes", day: "2026-12-26", range: "day" }, TODAY)).rows.length, 1)
  assert.equal(pastryFeedRows(rows, "2026-12-26", "2026-12-26").length, 1)
  // An order whose only line is a duplicate is gone altogether.
  assert.deepEqual(groupCards([rows[1]]), [])
})
