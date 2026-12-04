import { test } from "node:test"
import assert from "node:assert/strict"
import {
  allergyAllocations,
  allergyMenu,
  blockedTags,
  clashes,
  diffPlan,
  freeList,
  planOrder,
  qtyOf,
  roundUp,
  type GuestDiet,
  type OrderLine,
  type PlannedItem,
  type Ratio,
} from "./plan"

// Made-up items and guests only: this repo is public.

function ratio(p: Partial<Ratio> & { item: string }): Ratio {
  return {
    id: `r_${p.item}`,
    style: "Test High Tea",
    category: "Sweet",
    ratio: 1,
    role: "pastry",
    allergens: [],
    allergensConfirmed: true,
    optional: false,
    sort: 0,
    ...p,
  }
}

function diet(p: Partial<GuestDiet> & { id: string }): GuestDiet {
  return { count: 1, guest: "", requirement: "", allergens: [], note: "", ...p }
}

function line(p: Partial<OrderLine> & { item: string }): OrderLine {
  return {
    id: `l_${p.item}`,
    category: "Sweet",
    ratio: 1,
    computed: 0,
    override: null,
    role: "pastry",
    done: false,
    doneBy: "",
    doneAt: "",
    due: "",
    included: true,
    allergens: [],
    allergensConfirmed: true,
    allergyPlate: false,
    allergyNote: "",
    sort: 0,
    ...p,
  }
}

const byName = (plan: PlannedItem[], name: string) => {
  const p = plan.find((x) => x.item === name)
  assert.ok(p, `missing ${name}`)
  return p
}

test("planOrder rounds up after a floating point clean: 30 x 0.6666 is 20", () => {
  assert.equal(roundUp(30 * 0.6666), 20)
  const plan = planOrder(30, [ratio({ item: "Lemon tart", ratio: 0.6666 })], [])
  assert.equal(byName(plan, "Lemon tart").computed, 20)
})

test("planOrder rounds a real fraction up, never down", () => {
  const plan = planOrder(42, [ratio({ item: "Cucumber bagel", ratio: 0.42, category: "Savoury" })], [])
  // 42 x 0.42 = 17.64
  assert.equal(byName(plan, "Cucumber bagel").computed, 18)
})

test("planOrder with no allergy guests: one line per menu item, optional items left out", () => {
  const plan = planOrder(10, [ratio({ item: "Scone" }), ratio({ item: "GF brownie", optional: true })], [])
  assert.deepEqual(
    plan.map((p) => p.item),
    ["Scone"],
  )
  assert.equal(plan[0].allergyPlate, false)
  assert.equal(plan[0].included, true)
})

test("allergy guests shrink only the items they cannot eat", () => {
  const ratios = [ratio({ item: "Croissant", allergens: ["gluten", "dairy"] }), ratio({ item: "Fruit cup", allergens: [] })]
  const dietary = [diet({ id: "d1", count: 2, allergens: ["gluten"] }), diet({ id: "d2", count: 3, requirement: "Loves cake", allergens: [] })]
  const plan = planOrder(30, ratios, dietary)
  assert.equal(byName(plan, "Croissant").computed, 28)
  assert.equal(byName(plan, "Fruit cup").computed, 30)
})

test("a vegetarian blocks meat and fish tagged items", () => {
  assert.deepEqual(blockedTags(["vegetarian"]).sort(), ["fish", "meat", "shellfish"])
  const ratios = [ratio({ item: "Ham roll", category: "Savoury", allergens: ["meat", "gluten"] }), ratio({ item: "Egg roll", category: "Savoury", allergens: ["egg"] })]
  const plan = planOrder(20, ratios, [diet({ id: "v", count: 4, allergens: ["vegetarian"] })])
  assert.equal(byName(plan, "Ham roll").computed, 16)
  assert.equal(byName(plan, "Egg roll").computed, 20)
})

test("lost pieces are made up with safe alternatives, split evenly", () => {
  const ratios = [
    ratio({ item: "Cookie", allergens: ["gluten"], sort: 1 }),
    ratio({ item: "Tart", allergens: ["gluten"], sort: 2 }),
    ratio({ item: "GF brownie", optional: true, sort: 3 }),
    ratio({ item: "GF meringue", optional: true, sort: 4 }),
  ]
  // 3 guests lose 2 pieces each: 6 pieces, 3 and 3.
  const even = planOrder(20, ratios, [diet({ id: "g", guest: "Seat 4", count: 3, allergens: ["gluten"] })])
  assert.equal(byName(even, "GF brownie").computed, 3)
  assert.equal(byName(even, "GF meringue").computed, 3)
  assert.equal(byName(even, "GF brownie").allergyPlate, true)
  assert.match(byName(even, "GF brownie").allergyNote, /^Allergy guests only\. Seat 4: 3/)
  assert.equal(byName(even, "Cookie").computed, 17)

  // 5 pieces over 2 alternatives: the first gets the odd one.
  const odd = allergyAllocations(
    [ratio({ item: "Cookie", allergens: ["gluten"], ratio: 2.5 }), ratio({ item: "GF brownie", optional: true }), ratio({ item: "GF meringue", optional: true })],
    [diet({ id: "g", count: 2, allergens: ["gluten"] })],
  )
  assert.equal(odd.length, 1)
  assert.deepEqual(
    odd[0].makes.map((m) => [m.item.item, m.qty]),
    [
      ["GF brownie", 3],
      ["GF meringue", 2],
    ],
  )
  assert.deepEqual(odd[0].replaces, ["Cookie"])
})

test("two allergy guests needing the same alternative share one line", () => {
  const ratios = [ratio({ item: "Cookie", allergens: ["gluten"] }), ratio({ item: "GF brownie", optional: true })]
  const plan = planOrder(10, ratios, [diet({ id: "a", guest: "Alex", allergens: ["gluten"] }), diet({ id: "b", guest: "Bo", allergens: ["gluten"] })])
  const alt = plan.filter((p) => p.item === "GF brownie")
  assert.equal(alt.length, 1)
  assert.equal(alt[0].computed, 2)
  assert.equal(alt[0].allergyNote, "Allergy guests only. Alex: 1; Bo: 1")
})

test("an alternative the guest also cannot eat is not offered", () => {
  const ratios = [ratio({ item: "Cookie", allergens: ["gluten", "nuts"] }), ratio({ item: "Almond slice", optional: true, allergens: ["nuts"] }), ratio({ item: "Fruit jelly", optional: true })]
  const [a] = allergyAllocations(ratios, [diet({ id: "n", allergens: ["nuts"] })])
  assert.deepEqual(
    a.makes.map((m) => m.item.item),
    ["Fruit jelly"],
  )
})

test("no safe alternative gives a clear no safe option line", () => {
  const ratios = [ratio({ item: "Cookie", allergens: ["egg"], category: "Sweet", role: "pastry" }), ratio({ item: "Egg custard", optional: true, allergens: ["egg"] })]
  const plan = planOrder(12, ratios, [diet({ id: "e", guest: "Jo", allergens: ["egg", "dairy"] })])
  const ns = plan.find((p) => p.item.startsWith("No safe option"))
  assert.ok(ns)
  assert.equal(ns.item, "No safe option (egg & dairy free), Sweet")
  assert.equal(ns.allergyPlate, true)
  assert.equal(ns.computed, 0)
  assert.equal(ns.ratio, null)
  assert.equal(ns.role, "pastry")
  assert.match(ns.allergyNote, /^NO SAFE OPTION for Jo \(egg & dairy free\)\. Replaces: Cookie\./)
  assert.equal(byName(plan, "Cookie").computed, 11)
})

test("freeList reads naturally", () => {
  assert.equal(freeList(["gluten"]), "gluten free")
  assert.equal(freeList(["gluten", "dairy"]), "gluten & dairy free")
  assert.equal(freeList(["vegetarian", "nuts", "sesame", "egg"]), "vegetarian, nut, sesame & egg free")
})

test("diffPlan adds missing items and updates numbers, never touching overrides", () => {
  const plan = planOrder(20, [ratio({ item: "Scone" }), ratio({ item: "Tart", ratio: 0.5 })], [])
  const existing = [line({ id: "s", item: "scone", computed: 18, override: 25 })]
  const ch = diffPlan(plan, existing)
  assert.deepEqual(
    ch.inserts.map((p) => p.item),
    ["Tart"],
  )
  assert.deepEqual(ch.updates, [{ id: "s", patch: { computed: 20 } }])
  assert.deepEqual(ch.deletes, [])
})

test("diffPlan never deletes or re-ticks a menu item, but removes stale allergy lines", () => {
  const plan = planOrder(10, [ratio({ item: "Scone" })], [])
  const existing = [
    line({ id: "s", item: "Scone", computed: 10, included: false }),
    line({ id: "old", item: "Old menu item", computed: 5 }),
    line({ id: "x", item: "Birthday cake", ratio: null, computed: 1 }),
    line({ id: "alt", item: "GF brownie", ratio: null, computed: 2, allergyPlate: true, allergyNote: "Allergy guests only. Sam: 2" }),
    line({ id: "ns", item: "No safe option (egg free), Sweet", ratio: null, allergyPlate: true, allergyNote: "NO SAFE OPTION for Sam" }),
  ]
  const ch = diffPlan(plan, existing)
  assert.deepEqual(ch.deletes.sort(), ["alt", "ns"])
  assert.deepEqual(ch.inserts, [])
  assert.deepEqual(ch.updates, [])
})

test("diffPlan with insertMissing off still adds allergy lines", () => {
  const ratios = [ratio({ item: "Cookie", allergens: ["gluten"] }), ratio({ item: "GF brownie", optional: true })]
  const plan = planOrder(10, ratios, [diet({ id: "g", allergens: ["gluten"] })])
  const ch = diffPlan(plan, [], false)
  assert.deepEqual(
    ch.inserts.map((p) => p.item),
    ["GF brownie"],
  )
})

test("diffPlan refreshes guessed allergen tags but keeps confirmed ones", () => {
  const plan = planOrder(10, [ratio({ item: "Cookie", allergens: ["gluten", "egg"] }), ratio({ item: "Tart", allergens: ["dairy"] })], [])
  const existing = [
    line({ id: "c", item: "Cookie", computed: 10, allergens: ["gluten"], allergensConfirmed: false }),
    line({ id: "t", item: "Tart", computed: 10, allergens: ["nuts"], allergensConfirmed: true }),
  ]
  const ch = diffPlan(plan, existing)
  assert.deepEqual(ch.updates, [{ id: "c", patch: { allergens: ["gluten", "egg"] } }])
})

test("clashes list included regular items an allergy guest cannot have", () => {
  const items = [
    line({ item: "Financier", allergens: ["nuts", "egg"] }),
    line({ item: "Almond tart", allergens: ["nuts"], included: false }),
    line({ item: "Nut free plate", allergens: ["nuts"], allergyPlate: true, ratio: null }),
    line({ item: "Ham roll", allergens: ["meat"] }),
    line({ item: "Fruit cup" }),
  ]
  const dietary = [diet({ id: "n", guest: "Seat 4", allergens: ["nuts"] }), diet({ id: "v", requirement: "Vegetarian", allergens: ["vegetarian"] }), diet({ id: "x", requirement: "Hates coriander" })]
  assert.deepEqual(clashes(items, dietary), [
    { guest: "Seat 4", item: "Financier", because: ["nuts"] },
    { guest: "Vegetarian", item: "Ham roll", because: ["meat"] },
  ])
  assert.deepEqual(clashes(items, []), [])
})

test("allergyMenu splits a guest's courses into safe and blocked, skipping unticked items", () => {
  const items = [
    line({ item: "Scone", category: "Sweet", allergens: ["gluten"] }),
    line({ item: "Fruit cup", category: "Sweet" }),
    line({ item: "Off menu", category: "Sweet", included: false }),
    line({ item: "Cucumber bagel", category: "Savoury", allergens: ["gluten", "sesame"] }),
  ]
  const menu = allergyMenu(items, ["gluten"])
  assert.deepEqual(
    menu.map((c) => [c.category, c.safe.map((i) => i.item), c.blocked.map((b) => [b.item.item, b.because])]),
    [
      ["Sweet", ["Fruit cup"], [["Scone", ["gluten"]]]],
      ["Savoury", [], [["Cucumber bagel", ["gluten"]]]],
    ],
  )
})

test("qtyOf prefers the override, including zero", () => {
  assert.equal(qtyOf({ override: null, computed: 12 }), 12)
  assert.equal(qtyOf({ override: 15, computed: 12 }), 15)
  assert.equal(qtyOf({ override: 0, computed: 12 }), 0)
})
