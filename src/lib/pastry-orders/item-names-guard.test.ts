import { test } from "node:test"
import assert from "node:assert/strict"
import { groupTotals, itemKey, itemParts, mergeMap, resolveKey, addMerge, type ItemMerge } from "./item-names"
import { groupCards, morningPush, plain, todayLine, toMake, type PastryLine } from "./shared"

/**
 * Pre-push guard tests for the To make grouping (22 Dec 2026). Made-up
 * customers only: this repo is public.
 */

const DAY = "2026-12-24"

function line(p: Partial<PastryLine> & { id: string }): PastryLine {
  return {
    order: p.id.replace(/-\d+$/, ""),
    customer: "Sample Buyer",
    venue: "Burleigh",
    date: DAY,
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

/** The key the totals use, after the same tidy-up toMake does. */
const key = (n: string) => itemKey(plain(n, 200))

const UNBAKED = ["Unbaked {}", "{} unbaked", "{} (unbaked)", "{} un-baked", "{} un baked", "Un baked {}", "{} UN_BAKED", "{} not baked", "Not-baked {}", "No bake {}", "{}, unbake", "{} - unbaked", "{} / unbaked"]
const PARBAKED = ["Par-baked {}", "{} par-baked", "{} (par baked)", "Parbaked {}", "{} part-baked", "Part baked {}", "{} par bake", "{} PAR-BAKED", "{} - par-baked", "{}, partbaked"]
const BASES = ["Croissant", "Croissants", "Cherry Pie", "Cherry Pies", "Mini Cherry Pie 5 Pack", "Mini croissant", "Pain au chocolat", "Celebration cake 8in raspberries and cream"]

test("guard: every unbaked and par-baked spelling, in any position, stays off the Baked line and apart from each other", () => {
  for (const base of BASES) {
    const baked = [base, `${base} baked`, `Baked ${base}`, `${base} (baked)`].map(key)
    assert.equal(new Set(baked).size, 1, `${base}: baked spellings should be one line`)
    for (const t of UNBAKED) {
      const n = t.replace("{}", base)
      assert.equal(itemParts(plain(n, 200)).state, "unbaked", n)
      assert.notEqual(key(n), baked[0], `${n} joined the Baked line`)
      for (const p of PARBAKED) assert.notEqual(key(n), key(p.replace("{}", base)), `${n} joined par-baked`)
    }
    for (const t of PARBAKED) {
      const n = t.replace("{}", base)
      assert.equal(itemParts(plain(n, 200)).state, "parbaked", n)
      assert.notEqual(key(n), baked[0], `${n} joined the Baked line`)
    }
  }
})

test("guard: bake words the rules do not read never land on the Baked line", () => {
  const baked = key("Croissant (baked)")
  for (const n of [
    "Half-baked croissant",
    "Pre-baked croissant",
    "Semi baked croissant",
    "Frozen croissant",
    "Raw croissant",
    "Croissant to bake at home",
    "Take and bake croissant",
    "Par\u2013baked croissant",
    "Un\u2014baked croissant",
    "Croissant (un)baked",
    "Croissant (par) baked",
    "Croissant un.baked",
    "Croissant un\u200bbaked",
    "Croissant baked? no",
    "Croissant unbakd",
    "Croissant (GF)",
    "Gluten free croissant",
    "Vegan croissant",
  ]) {
    assert.notEqual(key(n), baked, `${n} joined Croissant (baked)`)
  }
})

test("guard: Mini never joins regular, in any word order or bake state", () => {
  for (const [a, b] of [
    ["Mini croissant", "Croissant"],
    ["Croissant (mini)", "Croissant baked"],
    ["Mini par-baked croissant", "Par-baked croissant"],
    ["Croissant unbaked mini", "Unbaked croissant"],
    ["Mini Cherry Pie 5 Pack", "Cherry Pie 5 Pack"],
    ["Mini Cherry Pie 5 Pack Unbaked", "Mini Cherry Pie 5 Pack"],
    ["Par-baked Mini Cherry Pie 5 Pack", "Unbaked Mini Cherry Pie 5 Pack"],
    ["Minicroissant", "Croissant"],
  ]) {
    assert.notEqual(key(a), key(b), `"${a}" and "${b}" must stay apart`)
  }
  assert.equal(key("Par-baked mini croissant"), key("Mini croissant (par baked)"))
  assert.equal(key("Mini croissants"), key("Croissant mini"))
})

test("guard: cake sizes 8in, 8 inch, 8-inch, 8inches and 8\" are one; every other size stays apart", () => {
  const eight = key("Celebration cake 8in vanilla")
  for (const n of ['Celebration cake 8" vanilla', "Celebration cake 8 inch vanilla", "Celebration cake 8-inch vanilla", "Celebration cake 8 inches vanilla", "Celebration cake 8inch vanilla", "Celebration cake 8 in vanilla", "CELEBRATION CAKE 8IN VANILLA"]) {
    assert.equal(key(n), eight, n)
  }
  for (const n of [
    "Celebration cake 6in vanilla",
    "Celebration cake 10in vanilla",
    "Celebration cake 8 vanilla",
    "Celebration cake 20cm vanilla",
    "Celebration cake 6 + 8 inch vanilla",
    "Celebration cake 6in/8in vanilla",
    "Celebration cake 8in chocolate",
    "Celebration cake 8in",
    "Celebration cake 8in naked vanilla",
  ]) {
    assert.notEqual(key(n), eight, n)
  }
  assert.notEqual(key("Celebration cake 6in"), key("Celebration cake 8in"))
  assert.notEqual(key("Celebration cake 8 + 6 inch raspberries"), key("Celebration cake 8in raspberries"))
})

test("guard: empty and punctuation-only names never crash, never join a real item, and no qty is lost", () => {
  const lines = [
    { item: "", qty: 2 },
    { item: "   ", qty: 1 },
    { item: "-", qty: 1 },
    { item: "()", qty: 1 },
    { item: "Baked", qty: 3 },
    { item: "unbaked", qty: 4 },
    { item: "Par-baked", qty: 5 },
    { item: "\u{1F370}", qty: 1 },
    { item: "Croissant", qty: 6 },
  ]
  const totals = groupTotals(lines, [], (s) => plain(s, 200))
  // Blank names are skipped, as before; every named line keeps its qty.
  assert.equal(totals.reduce((s, t) => s + t.qty, 0), 3 + 4 + 5 + 1 + 1 + 1 + 6)
  assert.deepEqual(totals.find((t) => t.item === "Croissant"), { item: "Croissant", qty: 6 })
  // No-word names keep their own exact line: "Baked", "unbaked" and "Par-baked" never mix.
  assert.equal(totals.find((t) => t.item === "Baked")!.qty, 3)
  assert.equal(totals.find((t) => t.item === "unbaked")!.qty, 4)
  assert.equal(totals.find((t) => t.item === "Par-baked")!.qty, 5)
  // A merge cannot be made on a name with no words.
  assert.equal(addMerge([], "()", "Croissant", "Owner", "t").ok, false)
  assert.equal(addMerge([], "Croissant", "Baked", "Owner", "t").ok, false)
  // Odd qty reads as zero, never NaN.
  assert.deepEqual(groupTotals([{ item: "Croissant", qty: Number.NaN }, { item: "croissant", qty: 2 }]), [{ item: "Croissant", qty: 2 }])
})

test("guard: grouping never changes the day's item count in the headline or the morning push", () => {
  const cards = groupCards([
    line({ id: "7001-1", item: "Croissant (baked)", qty: 12 }),
    line({ id: "7002-1", item: "Baked Croissant", qty: 3, source: "Manual", payment: "Paid" }),
    line({ id: "7003-1", item: "Croissant unbaked", qty: 6 }),
    line({ id: "7004-1", item: "Cherry pie", qty: 2, venue: "Currumbin" }),
    line({ id: "7005-1", item: "Cherry Pie Baked", qty: 1, venue: "Currumbin" }),
  ])
  const cols = toMake(cards)
  assert.equal(cols[0].total, 21)
  assert.equal(cols[1].total, 3)
  assert.equal(cols[0].items.length, 2)
  assert.equal(cols[1].items.length, 1)
  assert.match(todayLine(cards, DAY), /24 items to make, 5 pickups/)
  assert.equal(morningPush(cards, DAY)!.body, "Burleigh: 21 items. Currumbin: 3 items.")
  // A merge moves qty between lines, never adds or drops any.
  const merges: ItemMerge[] = [{ from: "Croissant unbaked", to: "Croissant Baked", by: "Owner", at: "" }]
  assert.equal(toMake(cards, "Burleigh", merges)[0].total, 21)
  assert.deepEqual(toMake(cards, "Burleigh", merges)[0].items, [{ item: "Croissant (baked)", qty: 21 }])
})

test("guard: a flagged or unpicked duplicate line cannot hold up or flag the real order", () => {
  const rows = [
    line({ id: "7101-1", item: "Cherry Pie Baked", qty: 2, pickedUp: true }),
    line({ id: "7101-2", item: "Cherry Pie Baked", qty: 2, staffStatus: "duplicate", flag: "Same item twice", pickedUp: false }),
  ]
  const [card] = groupCards(rows)
  assert.equal(card.state, "pickedup")
  assert.deepEqual(card.flags, [])
  assert.equal(card.lines.length, 1)
  // Case matters: only the exact staff status "duplicate" drops a line.
  assert.equal(groupCards([line({ id: "7201-1", staffStatus: "Duplicate" })]).length, 1)
})

test("guard: merges keep bake state, and a stored loop never hangs", () => {
  const m = addMerge([], "Plain croissant", "Croissant", "Owner", "t")
  assert.ok(m.ok)
  if (!m.ok) return
  const map = mergeMap(m.merges)
  // The merge is for the baked plain croissant only; unbaked plain stays on its own line.
  assert.equal(resolveKey(key("Plain croissant (baked)"), map), key("Croissant"))
  assert.equal(resolveKey(key("Plain croissant unbaked"), map), key("Plain croissant unbaked"))
  const loop: ItemMerge[] = [
    { from: "A pie", to: "B pie", by: "", at: "" },
    { from: "B pie", to: "C pie", by: "", at: "" },
    { from: "C pie", to: "A pie", by: "", at: "" },
    { from: "A pie", to: "D pie", by: "", at: "" },
  ]
  const totals = groupTotals(["A pie", "B pie", "C pie", "D pie"].map((item) => ({ item, qty: 1 })), loop)
  assert.equal(totals.reduce((s, t) => s + t.qty, 0), 4)
})

// A celebration cake keeps its own word order and repeats (22 Dec 2026):
// two flavour parts swapped, or the same tier size written twice, stay apart.
test("guard: swapped flavour parts and a repeated tier size stay apart", () => {
  assert.notEqual(key("Celebration cake 8in chocolate sponge, vanilla cream"), key("Celebration cake 8in vanilla sponge, chocolate cream"))
  assert.notEqual(key("Celebration cake 8in + 8in vanilla"), key("Celebration cake 8in vanilla"))
})
