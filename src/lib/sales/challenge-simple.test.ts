import { test, describe } from "node:test"
import assert from "node:assert/strict"
import { buildSimpleBoard, weekMinHours, type DayRow } from "./challenge-simple"

const row = (date: string, id: string, staffName: string, units: number, breakdown: Record<string, number> | null = null): DayRow => ({ date, teamMemberId: id, staffName, units, eligibleOrders: 10, breakdown })

describe("simple challenge board", () => {
  test("a day ranks on sides sold; ties share a place; online is team only", () => {
    const b = buildSimpleBoard(
      [row("2026-10-05", "a", "Pauline Stefani", 12), row("2026-10-05", "b", "Baily Roberts", 12), row("2026-10-05", "c", "Carmen Taylor", 5), row("2026-10-05", "ONLINE", "Bopple / no staff member", 7)],
      new Map(), [], "UNITS"
    )
    assert.deepEqual(b.rows.map((r) => [r.name, r.rank]), [["Baily Roberts", 1], ["Pauline Stefani", 1], ["Carmen Taylor", 3]])
    assert.equal(b.onlineUnits, 7)
    assert.equal(b.teamUnits, 36)
  })

  test("managers count nine hours for every day they sold on, whatever the timesheet says", () => {
    const b = buildSimpleBoard(
      [row("2026-10-05", "m", "Matthew Scott", 27), row("2026-10-06", "m", "Matthew Scott", 18), row("2026-10-05", "p", "Pauline Stefani", 20)],
      new Map([["Matthew", 3.5], ["Pauline Stefani", 8]]), ["matthew scott"], "PER_HOUR"
    )
    const m = b.rows.find((r) => r.id === "m")!
    assert.equal(m.manager, true)
    assert.equal(m.hours, 18)
    assert.equal(m.perHour, 2.5)
    assert.deepEqual(b.rows.map((r) => r.id), ["m", "p"]) // 2.5 an hour each, the tie breaks on sides sold
    assert.equal(b.rows.find((r) => r.id === "p")!.perHour, 2.5)
  })

  test("the week ranks on sides per hour and needs 8 hours; no hours means no rank", () => {
    const b = buildSimpleBoard(
      [row("2026-10-05", "a", "Ava Brown", 13), row("2026-10-05", "g", "Georgia Madden", 26), row("2026-10-05", "x", "New Starter", 9)],
      new Map([["Ava brown", 4], ["Georgia Madden", 19.1]]), [], "PER_HOUR"
    )
    assert.deepEqual(b.rows.map((r) => [r.name, r.rank, r.perHour]), [["Georgia Madden", 1, 1.36], ["Ava Brown", null, 3.25], ["New Starter", null, null]])
  })

  test("the breakdown adds up across days, biggest first", () => {
    const b = buildSimpleBoard(
      [row("2026-10-05", "a", "Carmen Taylor", 5, { Bacon: 3, "Potato Hash": 2 }), row("2026-10-06", "a", "Carmen Taylor", 4, { "Potato Hash": 3, Avo: 1 })],
      new Map(), [], "UNITS"
    )
    assert.deepEqual(b.rows[0].items, [{ name: "Potato Hash", units: 5 }, { name: "Bacon", units: 3 }, { name: "Avo", units: 1 }])
  })

  test("day one of the week needs 4 hours to rank, 8 from day two", () => {
    assert.equal(weekMinHours(1), 4)
    assert.equal(weekMinHours(2), 8)
    assert.equal(weekMinHours(7), 8)
    const rows = [row("2026-10-05", "a", "Maz McKern", 18), row("2026-10-05", "b", "Chloe Johns", 9)]
    const hours = new Map([["Maz McKern", 4.5], ["Chloe Johns", 9.4]])
    assert.equal(buildSimpleBoard(rows, hours, [], "PER_HOUR", weekMinHours(1)).rows[0].name, "Maz McKern")
    assert.equal(buildSimpleBoard(rows, hours, [], "PER_HOUR", weekMinHours(2)).rows[0].name, "Chloe Johns")
  })
})

describe("rostered hours", () => {
  test("someone who sold but never clocked in counts their rostered hours, marked as rostered", () => {
    const b = buildSimpleBoard(
      [row("2026-12-11", "c", "Lou Hart", 7), row("2026-12-11", "p", "Ivo Brand", 7)],
      new Map([["Ivo Brand", 3.5]]), [], "UNITS", 8,
      new Map([["Lou Hart", 4], ["Ivo Brand", 6]])
    )
    const c = b.rows.find((r) => r.id === "c")!, p = b.rows.find((r) => r.id === "p")!
    assert.deepEqual([c.hours, c.rostered, c.perHour], [4, true, 1.75])
    // A clocked-in timesheet always wins over the roster
    assert.deepEqual([p.hours, p.rostered], [3.5, false])
  })
})

describe("rostered hours: never someone else's", () => {
  test("a seller who neither clocked in nor was rostered does not take a clocked teammate's roster line", () => {
    // Mia clocked in and was rostered; Mika covered an unrostered shift and never clocked in.
    const b = buildSimpleBoard(
      [row("2026-12-11", "mia", "Mia Lee", 6), row("2026-12-11", "mika", "Mika Lee", 4)],
      new Map([["Mia Lee", 7.5]]), [], "UNITS", 8,
      new Map([["Mia Lee", 8]])
    )
    const mia = b.rows.find((r) => r.id === "mia")!, mika = b.rows.find((r) => r.id === "mika")!
    assert.deepEqual([mia.hours, mia.rostered], [7.5, false])
    assert.deepEqual([mika.hours, mika.rostered, mika.perHour], [null, false, null])
  })

  test("a clocked teammate's own roster line does not crowd out the right one", () => {
    // Kat is "Anna Katerina Rowe" in Shifts and did not clock in; Kane Rowe did.
    const b = buildSimpleBoard(
      [row("2026-12-11", "maz", "Kat Rowe", 5), row("2026-12-11", "mark", "Kane Rowe", 3)],
      new Map([["Kane Rowe", 6]]), [], "UNITS", 8,
      new Map([["Kane Rowe", 6], ["Anna Katerina Rowe", 5]])
    )
    const maz = b.rows.find((r) => r.id === "maz")!
    assert.deepEqual([maz.hours, maz.rostered], [5, true])
  })

  test("a manager stays on nine-hour days even when rostered; a zero-hour roster line is no hours", () => {
    const b = buildSimpleBoard(
      [row("2026-12-10", "m", "Matthew Scott", 9), row("2026-12-11", "m", "Matthew Scott", 9), row("2026-12-11", "z", "Bea Holt", 2)],
      new Map(), ["Matthew Scott"], "PER_HOUR", 8,
      new Map([["Matthew Scott", 5], ["Bea Holt", 0]])
    )
    const m = b.rows.find((r) => r.id === "m")!, z = b.rows.find((r) => r.id === "z")!
    assert.deepEqual([m.hours, m.manager, m.rostered], [18, true, false])
    assert.deepEqual([z.hours, z.rostered, z.rank], [null, false, null])
  })
})

describe("someone else on a login", () => {
  const work = {
    known: ["Lou Hart", "Rosa Quinn", "Anna Katerina Rowe", "Nora Madsen"],
    days: new Map([["Lou Hart", new Set(["2026-12-09"])], ["Rosa Quinn", new Set(["2026-12-11"])], ["Anna Katerina Rowe", new Set(["2026-12-11"])]]),
  }
  test("a login selling while its owner is off is shown but not ranked; the owner's own days are fine", () => {
    const b = buildSimpleBoard(
      [row("2026-12-11", "c", "Lou Hart", 9), row("2026-12-11", "m", "Rosa Quinn", 1), row("2026-12-11", "z", "Kat Rowe", 13), row("2026-12-11", "s", "Dita Varga", 2)],
      new Map(), [], "UNITS", 8, new Map(), work
    )
    const by = (id: string) => b.rows.find((r) => r.id === id)!
    assert.deepEqual(by("c").offDays, ["2026-12-11"])
    assert.equal(by("c").rank, null)
    // Kat is Anna Katerina Rowe in Shifts and was rostered: ranked first
    assert.deepEqual([by("z").offDays, by("z").rank], [[], 1])
    // A name Shifts does not know is never accused
    assert.deepEqual(by("s").offDays, [])
    assert.equal(by("m").rank, 3)
    // The team still counts every side
    assert.equal(b.teamUnits, 25)
  })
  test("the week lists the days someone else was on the login; managers are never flagged", () => {
    const b = buildSimpleBoard(
      [row("2026-12-09", "c", "Lou Hart", 6), row("2026-12-10", "c", "Lou Hart", 4), row("2026-12-11", "c", "Lou Hart", 9), row("2026-12-10", "g", "Nora Madsen", 16)],
      new Map([["Lou Hart", 9]]), ["nora madsen"], "PER_HOUR", 8, new Map(), work
    )
    assert.deepEqual(b.rows.find((r) => r.id === "c")!.offDays, ["2026-12-10", "2026-12-11"])
    assert.equal(b.rows.find((r) => r.id === "c")!.rank, null)
    assert.deepEqual(b.rows.find((r) => r.id === "g")!.offDays, [])
  })
  test("without work days nothing is flagged (old callers)", () => {
    const b = buildSimpleBoard([row("2026-12-11", "c", "Lou Hart", 9)], new Map(), [], "UNITS")
    assert.deepEqual([b.rows[0].offDays, b.rows[0].rank], [[], 1])
  })
})
