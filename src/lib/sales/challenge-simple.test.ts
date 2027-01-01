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

// ─── See the orders ─────────────────────────────────────────────────────────

test("sellerOrders: a person's orders read like the bill, with what counted and what did not", async () => {
  const { computeUpsell, DEFAULT_GROUPS } = await import("./upsell")
  const { sellerOrders } = await import("./challenge-simple")
  const money = (d: number) => ({ amount: Math.round(d * 100), currency: "AUD" })
  const CAT: Record<string, string> = { eggs: "Restaurant Food", fries: "Restaurant Food", capp: "Restaurant Coffee & Tea", special: "Specials" }
  const NAMES: Record<string, string> = { sam: "Sam Example", kit: "Kit Sample" }
  const orders = [
    // Sam's table, paid at the counter by Kit: still Sam's.
    { id: "t1", state: "COMPLETED", created_at: "2027-01-01T00:05:00Z", ticket_name: "Table 12", created_by_team_member_id: "sam", source: { name: "Point of Sale" }, total_money: money(60), line_items: [
      { name: "Eggs Your Way", quantity: "1", catalog_object_id: "eggs", total_money: money(30), modifiers: [
        { name: "Avo", quantity: "1", base_price_money: money(6), total_price_money: money(6) },
        { name: "Gluten Free", quantity: "1", base_price_money: money(3), total_price_money: money(3) },
        { name: "No Onion", quantity: "1", base_price_money: money(0) },
      ] },
      { name: "Fries.", quantity: "2", catalog_object_id: "fries", total_money: money(20) },
    ] },
    // Kit opened this one; Sam only took the payment.
    { id: "t2", state: "COMPLETED", created_at: "2027-01-01T00:30:00Z", ticket_name: "Table 4", created_by_team_member_id: "kit", source: { name: "Point of Sale" }, total_money: money(36), line_items: [
      { name: "Eggs Your Way", quantity: "1", catalog_object_id: "eggs", total_money: money(36), modifiers: [{ name: "Bacon", quantity: "1", base_price_money: money(6), total_price_money: money(6) }] },
    ] },
    // Sam's open table with only coffee and a dish in a category that is not food: nothing counts.
    { id: "t3", state: "OPEN", created_at: "2027-01-01T01:00:00Z", created_by_team_member_id: "sam", source: { name: "Point of Sale" }, total_money: money(40), line_items: [
      { name: "Cappuccino", quantity: "1", catalog_object_id: "capp", total_money: money(6) },
      { name: "Fish of the Day", quantity: "1", catalog_object_id: "special", total_money: money(34), modifiers: [{ name: "Avo", quantity: "1", base_price_money: money(6), total_price_money: money(6) }] },
    ] },
  ]
  const payments = [
    { id: "p1", status: "COMPLETED", order_id: "t1", amount_money: money(60), device_details: { device_name: "Register 2 - Cafe" }, team_member_id: "kit" },
    { id: "p2", status: "COMPLETED", order_id: "t2", amount_money: money(36), device_details: { device_name: "HH 4 - RESTAURANT" }, team_member_id: "sam" },
  ]
  const trace: import("./upsell").OrderTrace[] = []
  const { rows } = computeUpsell(orders as never, payments as never, (id) => (id ? CAT[id] : undefined), (id) => (id ? NAMES[id] : undefined), DEFAULT_GROUPS, trace)
  const sam = sellerOrders(trace, "sam")
  assert.deepEqual(sam.map((o) => [o.id, o.label, o.units, o.countedFor, o.open]), [
    ["t1", "Table 12", 3, null, false],
    ["t2", "Table 4", 0, "Kit Sample", false],
    ["t3", "Order", 0, null, true],
  ])
  // The list adds up to the board's own number for Sam.
  assert.equal(sam.reduce((n, o) => n + o.units, 0), rows.find((r) => r.teamMemberId === "sam" && r.groupKey === "sides")!.units)
  // The bill, line by line: the free "No Onion" is left off, the swap says why.
  assert.deepEqual(sam[0].lines.map((l) => [l.name, l.qty, l.counted, l.why, l.addOn]), [
    ["Eggs Your Way", 1, 0, null, false],
    ["Avo", 1, 1, null, true],
    ["Gluten Free", 1, 0, "a sauce, swap or size, not a side", true],
    ["Fries", 2, 2, null, false],
  ])
  assert.equal(sam[2].note, "No food dish on this order, so nothing on it counts")
  assert.deepEqual(sam[2].lines.filter((l) => l.addOn).map((l) => [l.name, l.counted, l.why]), [["Avo", 0, "no food dish on this order"]])
  assert.equal(sam[0].time, "10:05 am")
  // Nobody's id: nothing.
  assert.deepEqual(sellerOrders(trace, "nobody"), [])
  // The bill total passes through, and whole quantities carry no part.
  assert.deepEqual(sam.map((o) => o.total), [60, 36, 40])
  assert.ok(sam.every((o) => o.lines.every((l) => l.part === null)))
})

test("sellerOrders: a split dish shows the part the till sent, and the count does not move", async () => {
  const { computeUpsell, DEFAULT_GROUPS } = await import("./upsell")
  const { sellerOrders } = await import("./challenge-simple")
  const money = (d: number) => ({ amount: Math.round(d * 100), currency: "AUD" })
  const CAT: Record<string, string> = { eggs: "Restaurant Food", fries: "Restaurant Food" }
  const orders = [
    // A table split two ways: half a dish and half its add-on on this bill, plus a line with no quantity.
    { id: "s1", state: "COMPLETED", created_at: "2027-01-01T00:05:00Z", ticket_name: "Table 7", created_by_team_member_id: "sam", source: { name: "Point of Sale" }, total_money: money(26.45), line_items: [
      { name: "Eggs Your Way", quantity: "0.5", catalog_object_id: "eggs", total_money: money(16.45), modifiers: [{ name: "Avo", quantity: "1", base_price_money: money(6), total_price_money: money(3) }] },
      { name: "Fries.", quantity: "2", catalog_object_id: "fries", total_money: money(20) },
      { name: "Fries.", catalog_object_id: "fries", total_money: money(10) },
    ] },
  ]
  const run = (trace?: import("./upsell").OrderTrace[]) =>
    computeUpsell(orders as never, [] as never, (id) => (id ? CAT[id] : undefined), () => "Sam Example", DEFAULT_GROUPS, trace)
  const trace: import("./upsell").OrderTrace[] = []
  assert.deepEqual(run(trace), run())
  assert.equal(trace[0].total, 26.45)
  assert.deepEqual(trace[0].lines.map((l) => ["part" in l, l.part]), [[true, 0.5], [false, undefined], [false, undefined]])
  const [bill] = sellerOrders(trace, "sam")
  assert.equal(bill.total, 26.45)
  assert.deepEqual(bill.lines.map((l) => [l.name, l.part, l.addOn]), [
    ["Eggs Your Way", 0.5, false],
    ["Avo", null, true],
    ["Fries", null, false],
    ["Fries", null, false],
  ])
  assert.equal(bill.lines.reduce((n, l) => n + l.counted, 0), bill.units)
})
