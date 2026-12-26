import { test, describe } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { FACT_CARDS, ITEMS, factKey } from "./data"
import { PASS_SCORE, QUIZ_LENGTH } from "./quiz"
import {
  GUIDE_KEYS, GUIDE_SINCE, cleanGuideKeys, dayTime, dueBeforeShift, guideViews, isBeachHouseFoh, isGuidePath, nameKey, readPercent,
  rosterWindow, trackerRows, usualVenues, type AttemptIn, type ReadIn, type RosterIn,
} from "./tracker"

// Made-up people only: this repo is public.
const at = (iso: string) => new Date(iso)
const attempt = (personId: string, personName: string, score: number, iso: string, missed: string[] = []): AttemptIn => ({
  personId, personName, score, total: QUIZ_LENGTH, missed, createdAt: at(iso),
})
const shift = (employeeId: string | null, employeeName: string, venue: RosterIn["venue"], area: string, startIso: string, hours = 6): RosterIn => ({
  employeeId, employeeName, venue, area, shiftStart: at(startIso), shiftEnd: new Date(at(startIso).getTime() + hours * 3_600_000),
})

describe("menu guide tracker: how far through the guide", () => {
  test("every Know these first card, the swaps box, every dish card and the Wine, Sides and Drinks tabs, each once", () => {
    assert.equal(new Set(GUIDE_KEYS).size, GUIDE_KEYS.length)
    for (const i of ITEMS) assert.ok(GUIDE_KEYS.includes(i.slug), i.slug)
    for (const c of FACT_CARDS) assert.ok(GUIDE_KEYS.includes(factKey(c.key)), c.key)
    for (const k of ["swaps", "wines", "sides", "drinks"]) assert.ok(GUIDE_KEYS.includes(k), k)
    assert.equal(GUIDE_KEYS.length, FACT_CARDS.length + ITEMS.length + 4)
  })

  test("the guide counts every part: on screen for the boxes, cards and tabs, on a tap for the flash cards", () => {
    const read = (f: string) => fs.readFileSync(path.join(process.cwd(), "src", "components", "kitchen", f), "utf8")
    const guide = read("MenuGuide.tsx")
    for (const k of ["swaps", "wines", "sides", "drinks"]) assert.ok(guide.includes(`data-guide="${k}"`), k)
    assert.ok(guide.includes("data-guide={item.slug}"))
    assert.ok(guide.includes("onSeen={(k) => note(factKey(k))}"))
    const deck = read("KnowFirst.tsx")
    // The two always-open cards count when on screen; the rest when tapped open.
    assert.ok(deck.includes("data-guide={factKey(c.key)}"))
    assert.ok(deck.includes("onSeen(card.key)"))
  })

  test("only real parts are kept, each once; junk from the browser is dropped", () => {
    assert.deepEqual(cleanGuideKeys(["fact:prawns", "fact:prawns", "avo-toast", "not-a-dish", "facts", 7, null, { x: 1 }]), ["fact:prawns", "avo-toast"])
    assert.deepEqual(cleanGuideKeys("fact:prawns"), [])
    assert.deepEqual(cleanGuideKeys(null), [])
    assert.deepEqual(cleanGuideKeys([]), [])
  })

  test("percent rounds down, so 100 only when every part is read", () => {
    assert.equal(readPercent([]), 0)
    assert.equal(readPercent([...GUIDE_KEYS]), 100)
    assert.ok(readPercent(GUIDE_KEYS.slice(1)) < 100)
    assert.equal(readPercent(["fact:prawns", "fact:prawns", "made-up"]), Math.floor((1 / GUIDE_KEYS.length) * 100))
  })
})

describe("menu guide tracker: page views", () => {
  test("the guide's own path, with or without a query, never the quiz or the print-out", () => {
    assert.equal(isGuidePath("/kitchen/menu"), true)
    assert.equal(isGuidePath("/kitchen/menu?tab=Drinks"), true)
    assert.equal(isGuidePath("/kitchen/menu/quiz"), false)
    assert.equal(isGuidePath("/kitchen/menu-guide/menu-guide.pdf"), false)
    assert.equal(isGuidePath(null), false)
    assert.equal(isGuidePath(""), false)
  })

  test("views roll up to first and last open per person, newest name wins, no-one views skipped", () => {
    const views = guideViews([
      { staffId: "p1", staffName: "Sam Example", path: "/kitchen/menu", at: at("2026-12-26T05:30:00Z") },
      { staffId: "p1", staffName: "Sammy Example", path: "/kitchen/menu?x=1", at: at("2026-12-26T07:00:00Z") },
      { staffId: "p1", staffName: "Sam Example", path: "/kitchen/menu/quiz", at: at("2026-12-26T08:00:00Z") },
      { staffId: "p1", staffName: "Sam Example", path: "/kitchen/menu", at: at("2026-12-20T01:00:00Z") },
      { staffId: null, staffName: null, path: "/kitchen/menu", at: at("2026-12-26T05:00:00Z") },
      { staffId: "p2", staffName: "", path: "/kitchen/menu", at: at("2026-12-26T06:00:00Z") },
    ])
    assert.equal(views.length, 2)
    const p1 = views.find((v) => v.personId === "p1")!
    assert.equal(p1.first.toISOString(), "2026-12-20T01:00:00.000Z")
    assert.equal(p1.last.toISOString(), "2026-12-26T07:00:00.000Z")
    assert.equal(p1.personName, "Sammy Example")
    assert.equal(views.find((v) => v.personId === "p2")!.personName, "Unknown")
  })

  test("the guide's launch day is 14 Dec 2026 in Brisbane", () => {
    assert.equal(GUIDE_SINCE.toISOString(), "2026-12-13T14:00:00.000Z")
  })
})

describe("menu guide tracker: one row per person", () => {
  const reads: ReadIn[] = [
    { personId: "p2", personName: "Alex Sample", seen: ["fact:prawns", "swaps"], firstAt: at("2026-12-26T06:00:00Z"), lastAt: at("2026-12-26T06:10:00Z") },
    { personId: "p3", personName: "Jo Tester", seen: [...GUIDE_KEYS], firstAt: at("2026-12-26T02:00:00Z"), lastAt: at("2026-12-26T02:40:00Z") },
  ]
  const attempts = [
    attempt("p1", "Sam Example", 7, "2026-12-26T05:45:00Z", ["What is the Sunday surcharge?", "Who roasts our coffee?"]),
    attempt("p1", "Sam Example", 9, "2026-12-26T05:43:00Z", ["What is the Sunday surcharge?"]),
    attempt("p2", "Alex Sample", 8, "2026-12-26T05:44:00Z", ["When does the bar open?"]),
    attempt("p2", "Alex Sample", PASS_SCORE, "2026-12-26T05:50:00Z", ["When does the bar open?", "What fish is in the Fish & Chips?"]),
  ]

  test("attempts, best, latest and passed, whatever order they arrive in", () => {
    const rows = trackerRows(attempts, reads, [], new Map([["p1", "BEACH_HOUSE"]]))
    const p1 = rows.find((r) => r.personId === "p1")!
    assert.equal(p1.attempts, 2)
    assert.equal(p1.best, 9)
    assert.equal(p1.latest, 7) // the 05:45 try is the later one
    assert.equal(p1.passed, false)
    assert.equal(p1.venue, "BEACH_HOUSE")
    assert.equal(p1.readPct, null)
    assert.equal(p1.opened, null)
    const p2 = rows.find((r) => r.personId === "p2")!
    assert.equal(p2.best, PASS_SCORE)
    assert.equal(p2.passed, true, "10 of 12 is a pass")
    assert.equal(p2.readPct, Math.floor((2 / GUIDE_KEYS.length) * 100))
    assert.equal(p2.venue, null)
  })

  test("questions missed most come first, with how many times", () => {
    const p1 = trackerRows(attempts, []).find((r) => r.personId === "p1")!
    assert.deepEqual(p1.missed, [
      { prompt: "What is the Sunday surcharge?", times: 2 },
      { prompt: "Who roasts our coffee?", times: 1 },
    ])
    const many = trackerRows([attempt("p9", "Lee Person", 6, "2026-12-26T01:00:00Z", ["a", "b", "c", "d", "e"])], [])[0]
    assert.equal(many.missed.length, 3)
  })

  test("a reader who never did the quiz has a row; one who did nothing has none; most recent first", () => {
    const rows = trackerRows(attempts, reads)
    assert.deepEqual(rows.map((r) => r.personId), ["p2", "p1", "p3"])
    const p3 = rows.find((r) => r.personId === "p3")!
    assert.equal(p3.readPct, 100)
    assert.equal(p3.attempts, 0)
    assert.equal(p3.best, null)
    assert.equal(p3.passed, false)
    assert.equal(p3.opened?.toISOString(), "2026-12-26T02:00:00.000Z")
    assert.deepEqual(trackerRows([], []), [])
  })

  test("opened before tracking: first and last open from the page views, no percent", () => {
    const rows = trackerRows([], [], [{ personId: "p5", personName: "Kim Example", first: at("2026-12-15T01:00:00Z"), last: at("2026-12-24T01:00:00Z") }])
    assert.equal(rows.length, 1)
    assert.equal(rows[0].opened?.toISOString(), "2026-12-15T01:00:00.000Z")
    assert.equal(rows[0].lastOpened?.toISOString(), "2026-12-24T01:00:00.000Z")
    assert.equal(rows[0].readPct, null)
  })

  test("a reading row widens the open dates if the page view was lost", () => {
    const rows = trackerRows([], [reads[0]], [{ personId: "p2", personName: "Alex Sample", first: at("2026-12-26T06:05:00Z"), last: at("2026-12-26T06:05:00Z") }])
    assert.equal(rows[0].opened?.toISOString(), "2026-12-26T06:00:00.000Z")
    assert.equal(rows[0].lastOpened?.toISOString(), "2026-12-26T06:10:00.000Z")
  })

  test("the newest name wins when Shifts renamed someone", () => {
    const rows = trackerRows([attempt("p1", "Sam Example", 5, "2026-12-20T01:00:00Z"), attempt("p1", "Samantha Example", 6, "2026-12-26T01:00:00Z")], [])
    assert.equal(rows[0].name, "Samantha Example")
  })

  test("usual venue is where they have most shifts; open shifts are ignored", () => {
    const v = usualVenues([
      { employeeId: "p1", venue: "BURLEIGH" },
      { employeeId: "p1", venue: "BEACH_HOUSE" },
      { employeeId: "p1", venue: "BEACH_HOUSE" },
      { employeeId: null, venue: "TEA_GARDEN" },
    ])
    assert.equal(v.get("p1"), "BEACH_HOUSE")
    assert.equal(v.size, 1)
  })
})

describe("menu guide tracker: rostered soon and not passed", () => {
  // Sat 26 Dec 2026, 7pm in Brisbane.
  const now = at("2026-12-26T09:00:00Z")
  const { to } = rosterWindow(now)

  test("the window runs to the end of the third Brisbane day after today", () => {
    assert.equal(to.toISOString(), "2026-12-29T14:00:00.000Z") // Wed 30 Dec 00:00 AEST
    // Half past midnight on Sunday in Brisbane is still Saturday in UTC.
    assert.equal(rosterWindow(at("2026-12-26T14:30:00Z")).to.toISOString(), "2026-12-30T14:00:00.000Z")
  })

  test("Beach House front of house first, everyone else second, passed people left off, earliest shift first", () => {
    const people = trackerRows(
      [attempt("pass", "Pat Passed", PASS_SCORE, "2026-12-26T05:00:00Z"), attempt("nine", "Nia Nine", 9, "2026-12-26T05:00:00Z")],
      [{ personId: "reader", personName: "Rae Reader", seen: ["fact:prawns"], firstAt: now, lastAt: now }]
    )
    const roster = [
      shift("pass", "Pat Passed", "BEACH_HOUSE", "Restaurant FOH", "2026-12-26T21:00:00Z"),
      shift("nine", "Nia Nine", "BEACH_HOUSE", "Cafe Coffee", "2026-12-27T22:00:00Z"),
      shift("reader", "Rae Reader", "BEACH_HOUSE", "Restaurant Bar", "2026-12-26T20:30:00Z"),
      shift("chef", "Cal Chef", "BEACH_HOUSE", "Restaurant Kitchen", "2026-12-26T19:00:00Z"),
      shift("bur", "Bo Burleigh", "BURLEIGH", "FOH", "2026-12-27T20:00:00Z"),
      // First shift at Burleigh, then a Beach House floor shift: still front of house.
      shift("both", "Ash Both", "BURLEIGH", "FOH", "2026-12-26T20:00:00Z"),
      shift("both", "Ash Both", "BEACH_HOUSE", "Restaurant FOH", "2026-12-28T20:00:00Z"),
    ]
    const due = dueBeforeShift(roster, people, now, to)
    assert.deepEqual(due.beachHouseFoh.map((r) => r.personId), ["both", "reader", "nine"])
    assert.deepEqual(due.others.map((r) => r.personId), ["chef", "bur"])
    const both = due.beachHouseFoh[0]
    assert.equal(both.firstShift.toISOString(), "2026-12-26T20:00:00.000Z")
    assert.equal(both.venue, "BURLEIGH")
    assert.equal(both.best, null)
    assert.equal(both.readPct, null)
    const nine = due.beachHouseFoh.find((r) => r.personId === "nine")!
    assert.equal(nine.best, 9)
    assert.equal(nine.attempts, 1)
    assert.equal(due.beachHouseFoh.find((r) => r.personId === "reader")!.readPct, readPercent(["fact:prawns"]))
    assert.deepEqual(due.unmatched, [])
  })

  test("a shift under way counts; one already over or past the window does not", () => {
    const roster = [
      shift("over", "Oli Over", "BEACH_HOUSE", "Cafe FOH", "2026-12-26T00:00:00Z", 6), // ended 4pm
      shift("on", "Ona Now", "BEACH_HOUSE", "Cafe FOH", "2026-12-26T06:00:00Z", 5), // on till 9pm
      shift("late", "Lu Later", "BEACH_HOUSE", "Cafe FOH", "2026-12-29T20:00:00Z"), // Wed 30 Dec 6am
    ]
    const due = dueBeforeShift(roster, [], now, to)
    assert.deepEqual(due.beachHouseFoh.map((r) => r.personId), ["on"])
  })

  test("someone rostered with no staff id goes on the unmatched list, once", () => {
    const due = dueBeforeShift(
      [shift(null, "Mystery Casual", "BEACH_HOUSE", "Cafe FOH", "2026-12-27T00:00:00Z"), shift(null, "Mystery  Casual", "BEACH_HOUSE", "Cafe FOH", "2026-12-28T00:00:00Z")],
      [],
      now,
      to
    )
    assert.equal(due.unmatched.length, 1)
    assert.equal(due.unmatched[0].name, "Mystery Casual")
    assert.equal(due.beachHouseFoh.length, 0)
  })

  test("by name only when the id has nothing, and only when the name is unique", () => {
    const people = trackerRows(
      [attempt("old-id", "Dee Double", PASS_SCORE, "2026-12-26T05:00:00Z"), attempt("x1", "Twin Name", 11, "2026-12-26T05:00:00Z"), attempt("x2", "Twin Name", 3, "2026-12-26T05:00:00Z")],
      []
    )
    const due = dueBeforeShift(
      [shift("new-id", "dee  double", "BEACH_HOUSE", "Cafe FOH", "2026-12-27T00:00:00Z"), shift("x3", "Twin Name", "BEACH_HOUSE", "Cafe FOH", "2026-12-27T01:00:00Z")],
      people,
      now,
      to
    )
    // Dee passed under an older id with the same name: off the list. Twin Name is two people: no guess.
    assert.deepEqual(due.beachHouseFoh.map((r) => r.personId), ["x3"])
    assert.equal(due.beachHouseFoh[0].best, null)
    assert.equal(due.beachHouseFoh[0].byName, false)
    const notPassed = dueBeforeShift([shift("new-id", "Dee Double", "BEACH_HOUSE", "Cafe FOH", "2026-12-27T00:00:00Z")], trackerRows([attempt("old-id", "Dee Double", 4, "2026-12-26T05:00:00Z")], []), now, to)
    assert.equal(notPassed.beachHouseFoh[0].byName, true)
    assert.equal(notPassed.beachHouseFoh[0].best, 4)
  })

  test("front of house at Beach House means the floor, bar, coffee and juice areas only", () => {
    for (const a of ["Restaurant FOH", "Restaurant Bar", "Restaurant Coffee", "Cafe FOH", "Cafe Coffee", "Cafe Juice Bar"]) assert.equal(isBeachHouseFoh("BEACH_HOUSE", a), true, a)
    for (const a of ["Restaurant Kitchen", "Cafe KP", "Pastry", "Food Prep", null]) assert.equal(isBeachHouseFoh("BEACH_HOUSE", a), false, String(a))
    assert.equal(isBeachHouseFoh("BURLEIGH", "FOH"), false)
    assert.equal(isBeachHouseFoh("TEA_GARDEN", "TG FOH"), false)
  })

  test("names match without case, accents or punctuation", () => {
    assert.equal(nameKey("  Zoë  O'Brien "), "zoe obrien")
    assert.equal(nameKey(""), "")
  })

  test("times read in Brisbane", () => {
    assert.equal(dayTime(at("2026-12-26T21:00:00Z")), "Sun 27 Dec, 7:00am")
    assert.equal(dayTime(at("2026-12-27T04:30:00Z")), "Sun 27 Dec, 2:30pm")
    assert.equal(dayTime(at("2026-12-26T14:00:00Z")), "Sun 27 Dec, 12:00am")
  })
})

describe("menu guide tracker: edges (test guard)", () => {
  test("the window turns over at Brisbane midnight, not UTC midnight", () => {
    // 11:59:59pm Sat 26 Dec in Brisbane: still Saturday, window ends Wed 30 Dec 00:00.
    assert.equal(rosterWindow(at("2026-12-26T13:59:59.999Z")).to.toISOString(), "2026-12-29T14:00:00.000Z")
    // Midnight Sun 27 Dec in Brisbane: a new day, window ends Thu 31 Dec 00:00.
    assert.equal(rosterWindow(at("2026-12-26T14:00:00Z")).to.toISOString(), "2026-12-30T14:00:00.000Z")
    // UTC midnight is 10am in Brisbane, nothing special.
    assert.equal(rosterWindow(at("2026-12-27T00:00:00Z")).to.toISOString(), "2026-12-30T14:00:00.000Z")
    assert.equal(rosterWindow(at("2026-12-26T09:00:00Z"), 0).to.toISOString(), "2026-12-26T14:00:00.000Z")
  })

  test("a shift ending right now, or starting right at the end of the window, is left off", () => {
    const now = at("2026-12-26T09:00:00Z")
    const { to } = rosterWindow(now)
    const due = dueBeforeShift(
      [
        { employeeId: "e1", employeeName: "Eve Ending", venue: "BURLEIGH", area: "FOH", shiftStart: at("2026-12-26T03:00:00Z"), shiftEnd: now },
        { employeeId: "e2", employeeName: "Sol Starting", venue: "BURLEIGH", area: "FOH", shiftStart: to, shiftEnd: new Date(to.getTime() + 6 * 3_600_000) },
        { employeeId: "e3", employeeName: "Ivy Inside", venue: "BURLEIGH", area: "FOH", shiftStart: new Date(to.getTime() - 60_000), shiftEnd: to },
      ],
      [],
      now,
      to
    )
    assert.deepEqual(due.others.map((r) => r.personId), ["e3"])
    assert.equal(due.others[0].attempts, 0)
    assert.equal(due.others[0].total, QUIZ_LENGTH)
  })

  test("a score of zero is a real best of 0, not 'not tried', and never a pass", () => {
    const [r] = trackerRows([attempt("z0", "Zed Zero", 0, "2026-12-26T01:00:00Z")], [])
    assert.equal(r.best, 0)
    assert.equal(r.latest, 0)
    assert.equal(r.attempts, 1)
    assert.equal(r.passed, false)
    const [nine] = trackerRows([1, 2, 3].map((n) => attempt("n9", "Nat Nine", PASS_SCORE - 1, `2026-12-2${n}T01:00:00Z`)), [])
    assert.equal(nine.passed, false, "9 of 12 three times is still not a pass")
  })

  test("a later page view with a blank name never wipes the name, whatever order they come in", () => {
    const [v] = guideViews([
      { staffId: "q1", staffName: "Quinn Newer", path: "/kitchen/menu", at: at("2026-12-26T05:00:00Z") },
      { staffId: "q1", staffName: "  ", path: "/kitchen/menu", at: at("2026-12-26T06:00:00Z") },
      { staffId: "q1", staffName: "Quinn Older", path: "/kitchen/menu", at: at("2026-12-20T06:00:00Z") },
    ])
    assert.equal(v.personName, "Quinn Newer")
    assert.equal(v.first.toISOString(), "2026-12-20T06:00:00.000Z")
    assert.equal(v.last.toISOString(), "2026-12-26T06:00:00.000Z")
  })

  test("usual venue ignores roll-up rows marked for both venues", () => {
    const v = usualVenues([
      { employeeId: "u1", venue: "BOTH" },
      { employeeId: "u2", venue: "BOTH" },
      { employeeId: "u2", venue: "TEA_GARDEN" },
    ])
    assert.equal(v.has("u1"), false)
    assert.equal(v.get("u2"), "TEA_GARDEN")
  })
})

describe("menu guide tracker: gates and migration (read from the source)", () => {
  const read = (...p: string[]) => fs.readFileSync(path.join(process.cwd(), ...p), "utf8")

  test("the tracker page keeps the Managers gate and reads the roster without open shifts or salary rows", () => {
    const page = read("src", "app", "kitchen", "managers", "menu-quiz", "page.tsx")
    assert.ok(page.split("\n").some((l) => l.trim() === 'await requireManager("/kitchen/managers/menu-quiz")'))
    assert.ok(page.indexOf("requireManager(") < page.indexOf("db."))
    assert.ok(page.includes('source: "ROSTER"'))
    assert.ok(page.includes("isOpen: false"))
    assert.ok(page.includes("SALARY_ID_PREFIX"))
    assert.ok(page.includes('kind: "VIEW"'))
  })

  test("the migration only adds the reading table", () => {
    const sql = read("prisma", "migrations", "20261226090000_menu_guide_reads", "migration.sql")
      .split("\n")
      .filter((l) => !l.trim().startsWith("--"))
      .join("\n")
    const statements = sql.split(";").map((s) => s.trim()).filter(Boolean)
    assert.equal(statements.length, 1)
    assert.match(statements[0], /^CREATE TABLE "menu_guide_reads"/)
    assert.equal(/\b(DROP|ALTER|DELETE|UPDATE|TRUNCATE)\b/i.test(sql), false)
  })
})

describe("menu guide tracker: name match and view order", () => {
  const now = at("2026-12-26T09:00:00Z")
  const { to } = rosterWindow(now)

  test("two rostered people with the same name are two people: a pass under one id never clears the other", () => {
    const people = trackerRows([attempt("a1", "Sam Same", PASS_SCORE, "2026-12-26T05:00:00Z")], [])
    const due = dueBeforeShift(
      [shift("a1", "Sam Same", "BEACH_HOUSE", "Cafe FOH", "2026-12-27T00:00:00Z"), shift("b1", "Sam Same", "BEACH_HOUSE", "Restaurant FOH", "2026-12-27T01:00:00Z")],
      people,
      now,
      to
    )
    assert.deepEqual(due.beachHouseFoh.map((r) => r.personId), ["b1"])
    assert.equal(due.beachHouseFoh[0].byName, false)
    assert.equal(due.beachHouseFoh[0].best, null)
  })

  test("views read newest first give the same first, last and name as oldest first", () => {
    const events = [
      { staffId: "p1", staffName: "Sam Example", path: "/kitchen/menu", at: at("2026-12-20T01:00:00Z") },
      { staffId: "p1", staffName: "", path: "/kitchen/menu", at: at("2026-12-26T07:00:00Z") },
      { staffId: "p1", staffName: "Sam Example", path: "/kitchen/menu", at: at("2026-12-24T01:00:00Z") },
    ]
    const oldestFirst = guideViews([...events].sort((a, b) => a.at.getTime() - b.at.getTime()))
    const newestFirst = guideViews([...events].sort((a, b) => b.at.getTime() - a.at.getTime()))
    for (const v of [oldestFirst[0], newestFirst[0]]) {
      assert.equal(v.first.toISOString(), "2026-12-20T01:00:00.000Z")
      assert.equal(v.last.toISOString(), "2026-12-26T07:00:00.000Z")
      assert.equal(v.personName, "Sam Example")
    }
  })
})

describe("menu guide tracker: guide keys kept light for the browser (test guard)", () => {
  const read = (...p: string[]) => fs.readFileSync(path.join(process.cwd(), ...p), "utf8")
  const imports = (src: string) => [...src.matchAll(/^import\s[^;]*?from\s+"([^"]+)"/gm)].map((m) => m[1])

  test("guide-keys.ts reads the menu data only, and the tracker hands on the very same keys", async () => {
    assert.deepEqual(imports(read("src", "lib", "menu-guide", "guide-keys.ts")), ["./data"])
    const keys = await import("./guide-keys")
    assert.equal(keys.GUIDE_KEYS, GUIDE_KEYS)
    assert.equal(keys.readPercent, readPercent)
    assert.equal(keys.cleanGuideKeys, cleanGuideKeys)
  })

  test("the reading hook in the browser takes the keys from guide-keys, never the roster code", () => {
    const hook = imports(read("src", "components", "kitchen", "useGuideReading.ts"))
    assert.ok(hook.includes("@/lib/menu-guide/guide-keys"))
    assert.equal(hook.some((m) => m.endsWith("/tracker") || m.endsWith("/quiz")), false)
    const guide = imports(read("src", "components", "kitchen", "MenuGuide.tsx"))
    assert.equal(guide.some((m) => m.endsWith("menu-guide/tracker") || m.endsWith("menu-guide/quiz")), false)
  })
})

describe("menu guide tracker: the Ask box counts as activity (26 Dec 2026)", () => {
  test("a question is kept as activity but never counts toward how far someone read", () => {
    assert.deepEqual(cleanGuideKeys(["ask", "avo-toast", "ask"]), ["ask", "avo-toast"])
    assert.equal(GUIDE_KEYS.includes("ask"), false)
    assert.equal(readPercent(["ask"]), 0)
    assert.equal(readPercent([...GUIDE_KEYS, "ask"]), 100)
  })

  test("the people table says who has asked a question", () => {
    const at = new Date("2026-12-26T01:00:00Z")
    const rows = trackerRows([], [
      { personId: "p1", personName: "Test One", seen: ["ask", "avo-toast"], firstAt: at, lastAt: at },
      { personId: "p2", personName: "Test Two", seen: ["avo-toast"], firstAt: at, lastAt: at },
    ])
    assert.equal(rows.find((r) => r.personId === "p1")!.asked, true)
    assert.equal(rows.find((r) => r.personId === "p2")!.asked, false)
  })

  test("each question is saved as it is asked, not only the first", () => {
    const guide = fs.readFileSync(path.join(process.cwd(), "src", "components", "kitchen", "MenuGuide.tsx"), "utf8")
    assert.ok(guide.includes(`markMenuRead(["ask"])`))
  })
})
