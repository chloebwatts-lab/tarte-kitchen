import { test } from "node:test"
import assert from "node:assert/strict"
import { orderBudget } from "./budget"

// Thursday. Live spend says $500 left after the usual deliveries still to come.
const stillToCome = [
  { supplier: "Jensens", byDay: [0, 0, 520, 610, 480, 0, 300] },
  { supplier: "Parallel Roasters", byDay: [0, 0, 0, 0, 0, 0, 0] },
]

test("ordering exactly the usual leaves Live spend's figure where it is", () => {
  const b = orderBudget({ leftToSpend: 500, stillToCome, parts: [{ supplier: "Jensens", amount: 520, deliveryIdx: 2, nextWeek: false }] })
  assert.equal(b.leftAfter, 500)
  assert.equal(b.usualReplaced, 520)
  assert.equal(b.over, false)
})

test("more than usual takes it down; less never puts room back (it may be one section of the order)", () => {
  assert.equal(orderBudget({ leftToSpend: 500, stillToCome, parts: [{ supplier: "Jensens", amount: 600, deliveryIdx: 2, nextWeek: false }] }).leftAfter, 420)
  assert.equal(orderBudget({ leftToSpend: 500, stillToCome, parts: [{ supplier: "Jensens", amount: 300, deliveryIdx: 2, nextWeek: false }] }).leftAfter, 500)
  // prod, 4 Dec 2026: one $11 Bidfood line must not read as the $1,200 delivery saved
  const bid = [{ supplier: "Bidfood", byDay: [0, 0, 0, 0, 1228, 0, 0] }]
  assert.equal(orderBudget({ leftToSpend: -4128, stillToCome: bid, parts: [{ supplier: "Bidfood", amount: 11.15, deliveryIdx: 4, nextWeek: false }] }).leftAfter, -4128)
})

test("an order with no usual delivery left this week comes straight off", () => {
  const b = orderBudget({ leftToSpend: 500, stillToCome, parts: [{ supplier: "Parallel Roasters", amount: 624, deliveryIdx: 3, nextWeek: false }] })
  assert.equal(b.leftAfter, -124)
  assert.equal(b.over, true)
})

test("next week's deliveries never touch this week", () => {
  const b = orderBudget({ leftToSpend: 500, stillToCome, parts: [{ supplier: "Parallel Roasters", amount: 1400, deliveryIdx: 0, nextWeek: true }] })
  assert.equal(b.leftAfter, 500)
  assert.equal(b.nextWeek, 1400)
  assert.equal(b.thisWeek, 0)
})

test("two sections ordering from one supplier for one day replace one usual delivery", () => {
  const b = orderBudget({
    leftToSpend: 500,
    stillToCome,
    parts: [
      { supplier: "Jensens", amount: 400, deliveryIdx: 2, nextWeek: false },
      { supplier: "Jensens", amount: 200, deliveryIdx: 2, nextWeek: false },
    ],
  })
  assert.equal(b.usualReplaced, 520)
  assert.equal(b.leftAfter, 420)
})

test("no budget (no forecast) gives no figure, and nothing is red", () => {
  const b = orderBudget({ leftToSpend: null, stillToCome, parts: [{ supplier: "Jensens", amount: 9000, deliveryIdx: 2, nextWeek: false }] })
  assert.equal(b.leftAfter, null)
  assert.equal(b.over, false)
})

test("a supplier with no regular day stands in for its next usual delivery still to come", () => {
  // Thursday (1). Jensens' next usual is Friday $520; the order replaces it.
  const b = orderBudget({ leftToSpend: 500, stillToCome, todayIdx: 1, parts: [{ supplier: "Jensens", amount: 520, deliveryIdx: null, nextWeek: false }] })
  assert.equal(b.usualReplaced, 520)
  assert.equal(b.leftAfter, 500)
  // without today it cannot tell, and the order comes off in full (the old, cautious way)
  assert.equal(orderBudget({ leftToSpend: 500, stillToCome, parts: [{ supplier: "Jensens", amount: 520, deliveryIdx: null, nextWeek: false }] }).leftAfter, -20)
  // nothing still to come for that supplier: it comes off in full
  assert.equal(orderBudget({ leftToSpend: 500, stillToCome, todayIdx: 1, parts: [{ supplier: "Parallel Roasters", amount: 100, deliveryIdx: null, nextWeek: false }] }).leftAfter, 400)
})

test("zero and negative lines are ignored", () => {
  const b = orderBudget({ leftToSpend: 500, stillToCome, parts: [{ supplier: "Jensens", amount: 0, deliveryIdx: 2, nextWeek: false }] })
  assert.equal(b.leftAfter, 500)
  assert.equal(b.usualReplaced, 0)
})

test("a placed order and a new order on different days each stand in for their own day", () => {
  // Jensens: Friday's order already placed ($500), Sunday's being built ($480)
  const b = orderBudget({
    leftToSpend: 500,
    stillToCome,
    parts: [
      { supplier: "Jensens", amount: 500, deliveryIdx: 2, nextWeek: false },
      { supplier: "Jensens", amount: 480, deliveryIdx: 4, nextWeek: false },
    ],
  })
  assert.equal(b.usualReplaced, 1000)
  assert.equal(b.thisWeek, 980)
  // both at or under their day's usual: nothing comes off
  assert.equal(b.leftAfter, 500)
  assert.equal(b.overUsual, 0)
})

test("a supplier Live spend has no usual for, or a short byDay, comes straight off and never gives NaN", () => {
  const b = orderBudget({
    leftToSpend: 500,
    stillToCome: [{ supplier: "Knotsbury Farm", byDay: [] }],
    parts: [
      { supplier: "Knotsbury Farm", amount: 120, deliveryIdx: 3, nextWeek: false },
      { supplier: "Breadtop", amount: 80, deliveryIdx: 1, nextWeek: false },
    ],
  })
  assert.equal(b.usualReplaced, 0)
  assert.equal(b.leftAfter, 300)
  assert.equal(b.over, false)
})

test("this week and next week split cleanly and add back to the whole order", () => {
  const b = orderBudget({
    leftToSpend: -40,
    stillToCome,
    parts: [
      { supplier: "Jensens", amount: 610.55, deliveryIdx: 3, nextWeek: false },
      { supplier: "Jensens", amount: 199.45, deliveryIdx: 0, nextWeek: true },
    ],
  })
  assert.equal(b.thisWeek + b.nextWeek, 810)
  assert.equal(b.usualReplaced, 610)
  assert.equal(b.leftAfter, -40.55)
  assert.equal(b.over, true)
})
