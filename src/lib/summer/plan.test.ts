import { test } from "node:test"
import assert from "node:assert/strict"
import { isSummerCurrumbinPerson, mayOpenSummer, parseSummerPlan, sectionsFor } from "./plan"

const plan = JSON.stringify({
  madeOn: "7 Dec 2026",
  sections: [
    {
      venue: "BEACH_HOUSE",
      title: "Currumbin",
      blocks: [
        { kind: "tiles", tiles: [{ label: "Prawns a week", value: "12 kg" }, { label: 3 }] },
        { kind: "table", title: "Seafood", head: ["Item", "Now"], rows: [{ cells: ["Prawns", 12] }, { cells: ["bad row"] }, { cells: ["Crab", null], tone: "peak" }] },
        { kind: "notes", title: "Notes", lines: ["one", 2] },
        { kind: "chart" },
      ],
    },
    { venue: "BURLEIGH", title: "Burleigh", blocks: [] },
    { venue: "TEA_GARDEN", title: "Tea Garden", blocks: [] },
  ],
})

test("parseSummerPlan keeps good blocks and rows, drops bad ones", () => {
  const p = parseSummerPlan(plan)
  assert.ok(p)
  assert.equal(p.madeOn, "7 Dec 2026")
  assert.deepEqual(p.sections.map((s) => s.venue), ["BEACH_HOUSE", "BURLEIGH"])
  const blocks = p.sections[0].blocks
  assert.equal(blocks.length, 3)
  assert.equal(blocks[0].kind === "tiles" && blocks[0].tiles.length, 1)
  assert.ok(blocks[1].kind === "table")
  if (blocks[1].kind === "table") {
    assert.equal(blocks[1].rows.length, 2)
    assert.equal(blocks[1].rows[1].tone, "peak")
  }
  assert.deepEqual(blocks[2].kind === "notes" && blocks[2].lines, ["one"])
})

test("parseSummerPlan fails closed on missing or broken settings", () => {
  assert.equal(parseSummerPlan(null), null)
  assert.equal(parseSummerPlan("not json"), null)
  assert.equal(parseSummerPlan(JSON.stringify({ sections: [] })), null)
  assert.equal(parseSummerPlan(JSON.stringify([1, 2])), null)
})

test("sections: owners see all, Vini only Burleigh, Jose only Currumbin, others nothing", () => {
  const p = parseSummerPlan(plan)!
  const venues = (a: { owner: boolean; burleigh: boolean; currumbin: boolean }) => sectionsFor(p, a).map((s) => s.venue)
  assert.deepEqual(venues({ owner: true, burleigh: false, currumbin: false }), ["BEACH_HOUSE", "BURLEIGH"])
  assert.deepEqual(venues({ owner: false, burleigh: true, currumbin: false }), ["BURLEIGH"])
  assert.deepEqual(venues({ owner: false, burleigh: false, currumbin: true }), ["BEACH_HOUSE"])
  assert.deepEqual(venues({ owner: false, burleigh: false, currumbin: false }), [])
  assert.equal(mayOpenSummer({ owner: false, burleigh: false, currumbin: false }), false)
  assert.equal(mayOpenSummer({ owner: false, burleigh: false, currumbin: true }), true)
})

test("Currumbin list matches Jose by full name or first name, nobody else", () => {
  assert.equal(isSummerCurrumbinPerson({ id: "x1", name: "Jose Luis Rincon Aya" }), true)
  assert.equal(isSummerCurrumbinPerson({ id: "x2", name: "Jose Rincon" }), true)
  assert.equal(isSummerCurrumbinPerson({ id: "x3", name: "Vinicius Sequeira" }), false)
  assert.equal(isSummerCurrumbinPerson(null), false)
})
