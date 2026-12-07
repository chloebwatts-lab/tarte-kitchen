import { test, describe } from "node:test"
import assert from "node:assert/strict"
import type { MatchPerson } from "@/lib/access/match"
import { isBurleighSalesPerson } from "@/lib/sales/burleigh-sales-access"
import { isSummerCurrumbinPerson, mayOpenSummer, mayOpenSummerPage, mayOpenSummerVenue, parseSummerPlan, sectionsFor, summerTiles, SUMMER_PAGE_HREF, SUMMER_PLAN_HREF, type SummerAccess, type SummerPlan } from "./plan"

/**
 * Pre-push guard for the Summer plan (7 Dec 2026). Who sees which venue's
 * section, and that a broken AppSetting `summerPlan` shows nothing rather
 * than half a plan. Figures below are made up: the repo is public.
 */

const vinicius: MatchPerson = { id: "cmrlcnxw0000bq1s8pgc8n2ej", name: "Vinicius Sequeira" }
const jose: MatchPerson = { id: "stf_jose_x", name: "Jose Luis Rincon Aya" }
const georgia: MatchPerson = { id: "stf_georgia_x", name: "Georgia Rodney" }

/** summerAccess() for someone who is not an owner, from the same pure helpers summer-auth.ts calls. */
function staffAccess(person: MatchPerson | null, burleighSalesRaw: string | null = null): SummerAccess {
  return { owner: false, burleigh: isBurleighSalesPerson(burleighSalesRaw, person), currumbin: isSummerCurrumbinPerson(person) }
}
const OWNER: SummerAccess = { owner: true, burleigh: true, currumbin: true }

const twoVenues = JSON.stringify({
  madeOn: "7 Dec 2026",
  sections: [
    {
      venue: "BEACH_HOUSE",
      title: "Currumbin",
      sub: "Quantities only",
      blocks: [
        { kind: "tiles", tiles: [{ label: "Prawns, peak week", value: "18 kg" }, { label: "Bagels, peak day", value: "240" }] },
        { kind: "table", title: "Seafood a week", head: ["Week", "Prawns kg", "Crab kg"], rows: [{ cells: ["22 Dec", 18, 6], tone: "peak" }] },
      ],
    },
    {
      venue: "BURLEIGH",
      title: "Burleigh",
      blocks: [
        { kind: "table", title: "How busy", head: ["Day", "Covers", "Note"], rows: [{ cells: ["Fri 26 Dec", 410, "Boxing Day, public holiday"], tone: "holiday" }] },
        { kind: "notes", title: "Bulk prep", lines: ["Tue 23 Dec: double the brioche dough"] },
      ],
    },
  ],
})

const venuesFor = (p: SummerPlan, a: SummerAccess) => sectionsFor(p, a).map((s) => s.venue)

describe("Summer plan: who sees which section", () => {
  test("a Burleigh sales grantee who is not Jose never sees Currumbin", () => {
    const p = parseSummerPlan(twoVenues)
    assert.ok(p)
    const grantees: [string, SummerAccess][] = [
      ["Vinicius, granted in code", staffAccess(vinicius)],
      ["Georgia, granted on the AppSetting list", staffAccess(georgia, '["Georgia Rodney"]')],
      ["Vinicius with a broken list row", staffAccess(vinicius, "not json")],
    ]
    for (const [who, a] of grantees) {
      assert.equal(a.burleigh, true, who)
      assert.equal(a.currumbin, false, who)
      assert.equal(mayOpenSummer(a), true, who)
      assert.deepEqual(venuesFor(p, a), ["BURLEIGH"], who)
    }
    // Currumbin listed twice and first: still none of it reaches a Burleigh grantee.
    const doubled = parseSummerPlan(
      JSON.stringify({
        madeOn: "7 Dec 2026",
        sections: [
          { venue: "BEACH_HOUSE", title: "Currumbin seafood", blocks: [] },
          { venue: "BEACH_HOUSE", title: "Currumbin bagels", blocks: [] },
          { venue: "BURLEIGH", title: "Burleigh", blocks: [] },
        ],
      })
    )
    assert.ok(doubled)
    assert.deepEqual(venuesFor(doubled, staffAccess(vinicius)), ["BURLEIGH"])
  })

  test("a plan holding only Currumbin shows a Burleigh grantee nothing", () => {
    const p = parseSummerPlan(JSON.stringify({ madeOn: "7 Dec 2026", sections: [{ venue: "BEACH_HOUSE", title: "Currumbin", blocks: [] }] }))
    assert.ok(p)
    assert.deepEqual(sectionsFor(p, staffAccess(vinicius)), [])
  })

  test("Jose sees Currumbin only, unless he is also given Burleigh sales", () => {
    const p = parseSummerPlan(twoVenues)
    assert.ok(p)
    assert.deepEqual(venuesFor(p, staffAccess(jose)), ["BEACH_HOUSE"])
    for (const name of ["Jose Luis Rincon Aya", "jose luis rincon aya", " Jose  Luis Rincon Aya ", "Jose Rincon Aya"]) {
      assert.deepEqual(venuesFor(p, staffAccess({ ...jose, name })), ["BEACH_HOUSE"], name)
    }
    assert.deepEqual(venuesFor(p, staffAccess(jose, '["Jose Luis Rincon Aya"]')), ["BEACH_HOUSE", "BURLEIGH"])
  })

  test("near misses on Jose's name get no Currumbin section", () => {
    for (const name of ["Joseph Rincon", "Josefina Ruiz", "Jo Rincon", "Luis Rincon Aya", "Rincon Aya", "JoseLuis Rincon", "Jose-Maria Lopez", "", "   "]) {
      assert.equal(isSummerCurrumbinPerson({ id: "stf_x", name }), false, JSON.stringify(name))
    }
  })

  test("owners see every section in stored order, even with the other flags off", () => {
    const p = parseSummerPlan(twoVenues)
    assert.ok(p)
    assert.deepEqual(venuesFor(p, OWNER), ["BEACH_HOUSE", "BURLEIGH"])
    const ownerOnly: SummerAccess = { owner: true, burleigh: false, currumbin: false }
    assert.equal(mayOpenSummer(ownerOnly), true)
    assert.deepEqual(venuesFor(p, ownerOnly), ["BEACH_HOUSE", "BURLEIGH"])
    // The owner gets the blocks untouched, not a trimmed copy.
    assert.equal(sectionsFor(p, OWNER)[0].blocks.length, 2)
    assert.equal(sectionsFor(p, OWNER)[1].blocks.length, 2)
  })

  test("nobody signed in, or staff with no grant, may not open it and see nothing", () => {
    const p = parseSummerPlan(twoVenues)
    assert.ok(p)
    for (const a of [staffAccess(null), staffAccess({ id: "stf_x", name: "Lola Martin" }), staffAccess(null, '["Vinicius Sequeira"]')]) {
      assert.equal(mayOpenSummer(a), false)
      assert.deepEqual(sectionsFor(p, a), [])
    }
  })
})

describe("Summer plan: a broken or wrong-shaped setting shows nothing", () => {
  /** What the page renders: `plan ? sectionsFor(plan, access) : []`. */
  const pageSections = (raw: string | null | undefined, a: SummerAccess) => {
    const plan = parseSummerPlan(raw)
    return plan ? sectionsFor(plan, a) : []
  }

  test("unreadable or wrong-shaped JSON is no plan, even for an owner", () => {
    for (const raw of [
      undefined,
      null,
      "",
      "   ",
      "null",
      "true",
      "42",
      '"plan"',
      "[]",
      "{}",
      twoVenues.slice(0, -5),
      '{"madeOn":"7 Dec 2026"}',
      '{"sections":[]}',
      '{"madeOn":7,"sections":[]}',
      '{"madeOn":null,"sections":[{"venue":"BURLEIGH","title":"Burleigh","blocks":[]}]}',
      '{"madeOn":"7 Dec 2026","sections":{"venue":"BURLEIGH","title":"Burleigh","blocks":[]}}',
      '{"madeOn":"7 Dec 2026","sections":"BURLEIGH"}',
    ]) {
      assert.equal(parseSummerPlan(raw), null, String(raw))
      assert.deepEqual(pageSections(raw, OWNER), [], String(raw))
    }
  })

  test("sections of the wrong shape are dropped, the good one stays", () => {
    const raw = JSON.stringify({
      madeOn: "7 Dec 2026",
      sections: [
        null,
        "BURLEIGH",
        [],
        { venue: "burleigh", title: "lower case venue", blocks: [] },
        { venue: "CURRUMBIN", title: "unknown venue", blocks: [] },
        { venue: "TEA_GARDEN", title: "Tea Garden", blocks: [] },
        { venue: "BEACH_HOUSE", blocks: [] },
        { venue: "BEACH_HOUSE", title: 7, blocks: [] },
        { venue: "BEACH_HOUSE", title: "Currumbin", blocks: "none" },
        { venue: "BURLEIGH", title: "Burleigh", blocks: [] },
      ],
    })
    const p = parseSummerPlan(raw)
    assert.ok(p)
    assert.deepEqual(p.sections.map((s) => [s.venue, s.title]), [["BURLEIGH", "Burleigh"]])
    // Nothing at all survives: an owner sees an empty plan, not an error.
    assert.deepEqual(pageSections(JSON.stringify({ madeOn: "7 Dec 2026", sections: [null, { venue: "CURRUMBIN", title: "x", blocks: [] }] }), OWNER), [])
  })
})

describe("Summer plan: table rows", () => {
  const withTable = (table: unknown) =>
    JSON.stringify({ madeOn: "7 Dec 2026", sections: [{ venue: "BURLEIGH", title: "Burleigh", blocks: [table, { kind: "notes", title: "Keep", lines: ["still here"] }] }] })

  test("a row with the wrong number of cells, or a bad cell, is dropped; good rows keep their order", () => {
    const p = parseSummerPlan(
      withTable({
        kind: "table",
        title: "How busy",
        head: ["Day", "Covers", "Staff"],
        rows: [
          { cells: ["Wed 24 Dec", 380, 9], tone: "busy" },
          { cells: ["Thu 25 Dec", 0] },
          { cells: ["Thu 25 Dec", 0, 0, "extra"] },
          { cells: [] },
          { cells: "Fri 26 Dec, 410, 10" },
          {},
          null,
          "Sat 27 Dec",
          { cells: ["Sat 27 Dec", { covers: 400 }, 10] },
          { cells: ["Sat 27 Dec", true, 10] },
          { cells: ["Sat 27 Dec", [400], 10] },
          { cells: ["Thu 25 Dec", null, "Closed"], tone: "closed" },
          { cells: ["Wed 31 Dec", 395, 10], tone: "red" },
        ],
      })
    )
    assert.ok(p)
    const [table, notes] = p.sections[0].blocks
    assert.equal(table.kind, "table")
    if (table.kind !== "table") return
    assert.deepEqual(
      table.rows.map((r) => r.cells),
      [
        ["Wed 24 Dec", 380, 9],
        ["Thu 25 Dec", null, "Closed"],
        ["Wed 31 Dec", 395, 10],
      ]
    )
    assert.deepEqual(
      table.rows.map((r) => r.tone),
      ["busy", "closed", undefined]
    )
    for (const r of table.rows) assert.equal(r.cells.length, table.head.length)
    assert.deepEqual(notes, { kind: "notes", title: "Keep", lines: ["still here"] })
  })

  test("a table with a bad head or no title is dropped whole; the blocks beside it stay", () => {
    for (const table of [
      { kind: "table", title: "How busy", head: ["Day", 2, "Staff"], rows: [{ cells: ["Wed 24 Dec", 380, 9] }] },
      { kind: "table", title: "How busy", head: "Day, Covers", rows: [] },
      { kind: "table", head: ["Day"], rows: [{ cells: ["Wed 24 Dec"] }] },
      { kind: "table", title: "How busy", head: ["Day"], rows: "none" },
    ]) {
      const p = parseSummerPlan(withTable(table))
      assert.ok(p)
      assert.deepEqual(
        p.sections[0].blocks.map((b) => b.kind),
        ["notes"],
        JSON.stringify(table)
      )
    }
  })
})

describe("Summer plan: one page per venue, and the old address redirects safely", () => {
  const ALL: SummerAccess[] = []
  for (const owner of [false, true]) for (const burleigh of [false, true]) for (const currumbin of [false, true]) ALL.push({ owner, burleigh, currumbin })

  test("the old /kitchen/summer always has somewhere to go that will not bounce back", () => {
    for (const a of ALL) {
      const tiles = summerTiles(a)
      const who = JSON.stringify(a)
      // requireSummer lets them in exactly when there is a first tile to redirect to.
      assert.equal(tiles.length > 0, mayOpenSummer(a), who)
      for (const t of tiles) {
        // The page's own guard (requireSummerPage) lets them through, so no second redirect.
        assert.equal(mayOpenSummerPage(a, t.page), true, who)
        assert.equal(t.href, SUMMER_PAGE_HREF[t.page], who)
        // Never the old address itself, or the redirect would loop.
        assert.notEqual(t.href, SUMMER_PLAN_HREF, who)
        assert.ok(t.href.startsWith(`${SUMMER_PLAN_HREF}/`), who)
      }
    }
  })

  test("Vinicius on Currumbin, Jose on Burleigh, or a manager with no grant: no tile, no page, no section", () => {
    const p = parseSummerPlan(twoVenues)
    assert.ok(p)
    const vini = staffAccess(vinicius)
    const jo = staffAccess(jose)
    const manager = staffAccess(georgia, '["Vinicius Sequeira"]')
    assert.deepEqual(summerTiles(vini).map((t) => t.venue), ["BURLEIGH"])
    assert.equal(mayOpenSummerVenue(vini, "BEACH_HOUSE"), false)
    assert.deepEqual(sectionsFor(p, vini, "BEACH_HOUSE"), [])
    assert.deepEqual(summerTiles(jo).map((t) => t.venue), ["BEACH_HOUSE"])
    assert.equal(mayOpenSummerVenue(jo, "BURLEIGH"), false)
    assert.deepEqual(sectionsFor(p, jo, "BURLEIGH"), [])
    assert.deepEqual(summerTiles(manager), [])
    for (const v of ["BURLEIGH", "BEACH_HOUSE"] as const) {
      assert.equal(mayOpenSummerVenue(manager, v), false, v)
      assert.deepEqual(sectionsFor(p, manager, v), [], v)
    }
  })

  test("a venue page shows only its own venue, even for an owner, and keeps stored order", () => {
    const doubled = parseSummerPlan(
      JSON.stringify({
        madeOn: "7 Dec 2026",
        sections: [
          { venue: "BEACH_HOUSE", title: "Currumbin seafood", blocks: [] },
          { venue: "BURLEIGH", title: "Burleigh", blocks: [] },
          { venue: "BEACH_HOUSE", title: "Currumbin bagels", blocks: [] },
        ],
      })
    )
    assert.ok(doubled)
    assert.deepEqual(sectionsFor(doubled, OWNER, "BEACH_HOUSE").map((s) => s.title), ["Currumbin seafood", "Currumbin bagels"])
    assert.deepEqual(sectionsFor(doubled, OWNER, "BURLEIGH").map((s) => s.title), ["Burleigh"])
    // A grantee for both, not an owner, still gets only the page's venue.
    const both: SummerAccess = { owner: false, burleigh: true, currumbin: true }
    assert.deepEqual(sectionsFor(doubled, both, "BURLEIGH").map((s) => s.venue), ["BURLEIGH"])
  })
})
