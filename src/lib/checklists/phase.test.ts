import { test } from "node:test"
import assert from "node:assert/strict"
import { aestHour, dueStatus, groupByPhase, hourLabel } from "./phase"

test("hourLabel reads like a clock on the wall", () => {
  assert.equal(hourLabel(9), "9am")
  assert.equal(hourLabel(12), "12pm")
  assert.equal(hourLabel(15), "3pm")
  assert.equal(hourLabel(0), "12am")
  assert.equal(hourLabel(23), "11pm")
})

test("aestHour is Brisbane time, across the UTC midnight", () => {
  // 23:30 UTC on the 23rd is 9:30am on the 24th in Brisbane.
  assert.equal(aestHour(new Date("2026-12-23T23:30:00Z")), 9)
  // 14:05 UTC is 12:05am the next day.
  assert.equal(aestHour(new Date("2026-12-24T14:05:00Z")), 0)
})

test("a daily list is due by its hour, then due since it", () => {
  const t = { cadence: "DAILY", dueByHour: 9, complete: false }
  assert.deepEqual(dueStatus(t, 7), { late: false, label: "Due by 9am" })
  // Same rule as the overdue alert: late from the due hour itself.
  assert.deepEqual(dueStatus(t, 9), { late: true, label: "Due since 9am" })
  assert.deepEqual(dueStatus(t, 14), { late: true, label: "Due since 9am" })
})

test("nothing is said when there is nothing to chase", () => {
  assert.equal(dueStatus({ cadence: "DAILY", dueByHour: 9, complete: true }, 14), null)
  assert.equal(dueStatus({ cadence: "DAILY", dueByHour: null, complete: false }, 14), null)
  assert.equal(dueStatus({ cadence: "DAILY", dueByHour: undefined, complete: false }, 14), null)
  // Weekly and monthly lists stay open all cycle.
  assert.equal(dueStatus({ cadence: "WEEKLY", dueByHour: 9, complete: false }, 14), null)
})

test("a midnight due hour is late all day, not never", () => {
  assert.deepEqual(dueStatus({ cadence: "DAILY", dueByHour: 0, complete: false }, 0), {
    late: true,
    label: "Due since 12am",
  })
})

test("lists group Opening, Mid, Closing, Any time, empty phases dropped", () => {
  const lists = [
    { name: "Close down", shift: "CLOSE" },
    { name: "Fridge temps", shift: "ANY" },
    { name: "Open bar", shift: "OPEN" },
    { name: "Open floor", shift: "OPEN" },
  ]
  const groups = groupByPhase(lists)
  assert.deepEqual(
    groups.map((g) => [g.label, g.lists.map((l) => l.name)]),
    [
      ["Opening", ["Open bar", "Open floor"]],
      ["Closing", ["Close down"]],
      ["Any time", ["Fridge temps"]],
    ]
  )
})

test("an unknown shift is never lost, it lands in Any time", () => {
  const groups = groupByPhase([{ name: "Odd", shift: "NIGHT" }])
  assert.equal(groups.length, 1)
  assert.equal(groups[0].label, "Any time")
  assert.equal(groups[0].lists.length, 1)
  assert.deepEqual(groupByPhase([]), [])
})
