import { test } from "node:test"
import assert from "node:assert/strict"
import { isSummerCurrumbinPerson, isSummerFohBurleighPerson, isSummerFohCurrumbinPerson, isSummerPastryPerson, mayOpenSummer, mayOpenSummerPage, mayOpenSummerVenue, parseSummerPlan, sectionsFor, summerTiles, SUMMER_PAGE_HREF, SUMMER_PAGES, SUMMER_VENUE_HREF } from "./plan"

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

test("each venue has its own tile and page: Vini gets Burleigh, Jose gets Currumbin, owners both", () => {
  const owner = { owner: true, burleigh: false, currumbin: false }
  const vini = { owner: false, burleigh: true, currumbin: false }
  const jose = { owner: false, burleigh: false, currumbin: true }
  const nobody = { owner: false, burleigh: false, currumbin: false }
  assert.deepEqual(summerTiles(owner).map((t) => t.href).slice(0, 2), [SUMMER_VENUE_HREF.BURLEIGH, SUMMER_VENUE_HREF.BEACH_HOUSE])
  assert.deepEqual(summerTiles(vini).map((t) => t.title), ["Burleigh summer plan"])
  assert.deepEqual(summerTiles(jose).map((t) => t.title), ["Currumbin summer plan"])
  assert.deepEqual(summerTiles(nobody), [])
  assert.equal(mayOpenSummerVenue(vini, "BEACH_HOUSE"), false)
  assert.equal(mayOpenSummerVenue(jose, "BURLEIGH"), false)
  assert.equal(mayOpenSummerVenue(owner, "BURLEIGH"), true)
})

test("a venue page shows only that venue, and never one the person may not open", () => {
  const p = parseSummerPlan(plan)!
  const owner = { owner: true, burleigh: false, currumbin: false }
  const jose = { owner: false, burleigh: false, currumbin: true }
  assert.deepEqual(sectionsFor(p, owner, "BURLEIGH").map((s) => s.venue), ["BURLEIGH"])
  assert.deepEqual(sectionsFor(p, owner, "BEACH_HOUSE").map((s) => s.venue), ["BEACH_HOUSE"])
  assert.deepEqual(sectionsFor(p, jose, "BURLEIGH"), [])
  assert.deepEqual(sectionsFor(p, jose, "BEACH_HOUSE").map((s) => s.venue), ["BEACH_HOUSE"])
})

test("department pages: Jess gets pastry, each venue's front of house leads get theirs, owners get all five", () => {
  const jess = { id: "x", name: "Jessica Passos Le Rose" }
  assert.equal(isSummerPastryPerson(jess), true)
  assert.equal(isSummerPastryPerson({ id: "x", name: "Jess Passos Le Rose" }), true)
  assert.equal(isSummerPastryPerson({ id: "y", name: "Jessica Smith" }), false)
  assert.equal(isSummerPastryPerson({ id: "y", name: "Jess" }), false)
  assert.equal(isSummerFohBurleighPerson({ id: "z", name: "Georgia Farquhar" }), true)
  assert.equal(isSummerFohBurleighPerson({ id: "z", name: "Georgia Rodney" }), false)
  assert.equal(isSummerFohCurrumbinPerson({ id: "z", name: "Georgia Rodney" }), true)
  assert.equal(isSummerFohCurrumbinPerson({ id: "z", name: "Georgia Farquhar" }), false)
  assert.equal(isSummerFohBurleighPerson({ id: "o", name: "Oliver Warren" }) && isSummerFohCurrumbinPerson({ id: "o", name: "Oliver Warren" }), true)
  const owner = { owner: true, burleigh: true, currumbin: true, pastry: true, fohBurleigh: true, fohCurrumbin: true }
  assert.deepEqual(summerTiles(owner).map((t) => t.href), SUMMER_PAGES.map((p) => SUMMER_PAGE_HREF[p]))
  const pastryOnly = { owner: false, burleigh: false, currumbin: false, pastry: true }
  assert.deepEqual(summerTiles(pastryOnly).map((t) => t.page), ["PASTRY"])
  assert.equal(mayOpenSummer(pastryOnly), true)
  for (const p of ["BURLEIGH", "BEACH_HOUSE", "FOH_BURLEIGH", "FOH_CURRUMBIN"] as const) assert.equal(mayOpenSummerPage(pastryOnly, p), false, p)
  // Vini's and Jose's grants never open a department page.
  for (const a of [{ owner: false, burleigh: true, currumbin: false }, { owner: false, burleigh: false, currumbin: true }])
    for (const p of ["PASTRY", "FOH_BURLEIGH", "FOH_CURRUMBIN"] as const) assert.equal(mayOpenSummerPage(a, p), false, p)
})

test("sections land on their own page: a pastry section never shows on the venue page, and an unknown page is dropped", () => {
  const p = parseSummerPlan(
    JSON.stringify({
      madeOn: "7 Dec 2026",
      sections: [
        { venue: "BURLEIGH", title: "Burleigh kitchen", blocks: [] },
        { venue: "BURLEIGH", page: "PASTRY", title: "Burleigh pastry", blocks: [] },
        { venue: "BEACH_HOUSE", page: "PASTRY", title: "Currumbin pastry", blocks: [] },
        { venue: "BEACH_HOUSE", page: "FOH_CURRUMBIN", title: "Currumbin floor", blocks: [] },
        { venue: "BURLEIGH", page: "NOPE", title: "Bad", blocks: [] },
      ],
    })
  )!
  assert.equal(p.sections.length, 4)
  const owner = { owner: true, burleigh: false, currumbin: false }
  assert.deepEqual(sectionsFor(p, owner, "BURLEIGH").map((s) => s.title), ["Burleigh kitchen"])
  assert.deepEqual(sectionsFor(p, owner, "PASTRY").map((s) => s.title), ["Burleigh pastry", "Currumbin pastry"])
  const vini = { owner: false, burleigh: true, currumbin: false }
  assert.deepEqual(sectionsFor(p, vini).map((s) => s.title), ["Burleigh kitchen"])
  const jess = { owner: false, burleigh: false, currumbin: false, pastry: true }
  assert.deepEqual(sectionsFor(p, jess).map((s) => s.title), ["Burleigh pastry", "Currumbin pastry"])
  assert.deepEqual(sectionsFor(p, jess, "FOH_CURRUMBIN"), [])
})
