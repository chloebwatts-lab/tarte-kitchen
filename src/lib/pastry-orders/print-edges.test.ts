import { test } from "node:test"
import assert from "node:assert/strict"
import { brisbaneDay, type PastryLine } from "./shared"
import {
  PRINT_KINDS,
  cakeFlavour,
  cakeMessage,
  cakePrint,
  cakeSize,
  dayOrders,
  liveCards,
  parsePrintRequest,
  prepPrint,
  printDays,
  printHref,
  type PrintRequest,
} from "./print"

/** Edges of the Pastry Orders printouts (pre-push guard, 4 Dec 2026). */

const TODAY = "2026-12-04"

function line(over: Partial<PastryLine> & { id: string }): PastryLine {
  return {
    order: over.id.split("-")[0],
    customer: "Sam Test",
    venue: "Burleigh",
    date: TODAY,
    time: "09:00",
    item: "Almond croissant",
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
    ...over,
  }
}

test("liveCards: a line the customer cancelled drops out, the rest of the order stays and still counts", () => {
  const cards = liveCards([
    line({ id: "6001-1", item: "Almond croissant", qty: 12 }),
    line({ id: "6001-2", item: "Cherry pie", qty: 2, status: "cancelled" }),
    line({ id: "6001-3", item: "Cruller", qty: 6 }),
  ])
  assert.equal(cards.length, 1)
  assert.deepEqual(
    cards[0].lines.map((l) => l.id),
    ["6001-1", "6001-3"]
  )
  const p = prepPrint(cards, TODAY, "Burleigh")
  assert.deepEqual(
    p.columns[0].items.map((i) => `${i.qty} ${i.item}`),
    ["12 Almond croissant", "6 Cruller"]
  )
  assert.equal(p.columns[0].total, 18)
})

test("liveCards: staff cancel or refund on any line of the order takes the whole order off every printout", () => {
  const cards = liveCards([
    line({ id: "6101-1", item: "Almond croissant", qty: 60 }),
    line({ id: "6101-2", item: "Celebration cake 8in naked", staffStatus: "refunded" }),
    line({ id: "6102-1", item: "Cruller", qty: 6 }),
    line({ id: "6102-2", item: "Cherry pie", staffStatus: "cancelled" }),
  ])
  assert.deepEqual(cards, [])
  assert.equal(prepPrint(cards, TODAY, "Both").columns.reduce((s, c) => s + c.total, 0), 0)
  const req = parsePrintRequest({ kind: "cakes", day: TODAY }, TODAY)
  assert.deepEqual(cakePrint(cards, req), { rows: [], undated: [] })
})

test("liveCards: a picked up order stays on the pickup sheet (ticked), and gift cards inside an order drop out", () => {
  const cards = liveCards([
    line({ id: "6201-1", item: "Almond croissant", qty: 2, pickedUp: true, time: "08:00" }),
    line({ id: "6202-1", item: "Cruller", qty: 3, time: "10:00" }),
    line({ id: "6202-2", item: "Gift card $50", qty: 1 }),
  ])
  const day = dayOrders(cards, TODAY, "Burleigh")
  assert.deepEqual(
    day.map((c) => [c.order, c.state]),
    [
      ["6201", "pickedup"],
      ["6202", "confirmed"],
    ]
  )
  assert.deepEqual(
    day[1].lines.map((l) => l.item),
    ["Cruller"]
  )
})

test("Brisbane days: after 2pm UTC the default printout is already tomorrow's", () => {
  // 00:30 on Saturday 5 Dec in Brisbane is still Friday 4 Dec in UTC.
  const today = brisbaneDay(new Date("2026-12-04T14:30:00Z"))
  assert.equal(parsePrintRequest({}, today).day, "2026-12-05")
  assert.equal(parsePrintRequest({}, brisbaneDay(new Date("2026-12-04T13:59:59Z"))).day, "2026-12-04")
})

test("cake list week: crosses the year end and a leap day, the eighth day is out", () => {
  const cards = liveCards([
    line({ id: "7001-1", item: "Celebration cake 6in naked", date: "2026-12-28" }),
    line({ id: "7002-1", item: "Celebration cake 8in raspberries", date: "2027-01-03", time: "" }),
    line({ id: "7003-1", item: "Celebration cake 10in naked", date: "2027-01-04" }),
    line({ id: "7004-1", item: "Celebration cake 6in naked", date: "2026-12-27" }),
  ])
  const req = parsePrintRequest({ kind: "cakes", day: "2026-12-28" }, TODAY)
  assert.deepEqual(printDays(req), { from: "2026-12-28", to: "2027-01-03" })
  assert.deepEqual(
    cakePrint(cards, req).rows.map((r) => r.order),
    ["7001", "7002"]
  )
  assert.deepEqual(printDays(parsePrintRequest({ kind: "cakes", day: "2028-02-25" }, TODAY)), { from: "2028-02-25", to: "2028-03-02" })
})

test("a past day still prints (a reprint of yesterday's sheet), unlike the open board", () => {
  const cards = liveCards([line({ id: "7101-1", date: "2026-12-03", time: "07:30" })])
  assert.deepEqual(
    dayOrders(cards, "2026-12-03", "Both").map((c) => c.order),
    ["7101"]
  )
})

test("parsePrintRequest: half-typed days and odd venues fall back safely", () => {
  assert.equal(parsePrintRequest({ day: "2026-12-4" }, TODAY).day, TODAY)
  assert.equal(parsePrintRequest({ day: "2026-13-01" }, TODAY).day, TODAY)
  assert.equal(parsePrintRequest({ day: ["2026-12-24", "2026-12-25"] }, TODAY).day, "2026-12-24")
  assert.equal(parsePrintRequest({ day: "" }, TODAY).day, TODAY)
  assert.equal(parsePrintRequest({ venue: "burleigh" }, TODAY).venue, "Both")
  assert.equal(parsePrintRequest({ venue: ["Currumbin"] }, TODAY).venue, "Currumbin")
})

test("printHref round trips through parsePrintRequest for every printout", () => {
  for (const k of PRINT_KINDS) {
    for (const venue of ["Both", "Burleigh", "Currumbin"] as const) {
      for (const week of k.key === "cakes" ? [true, false] : [true]) {
        const req: PrintRequest = { kind: k.key, day: "2026-12-24", venue, week }
        const href = printHref(req)
        assert.ok(href.startsWith("/kitchen/pastry/orders/print?"))
        const sp = Object.fromEntries(new URLSearchParams(href.split("?")[1]))
        assert.deepEqual(parsePrintRequest(sp, TODAY), req)
      }
    }
  }
})

test("printout names and blurbs have no long dashes (house rule)", () => {
  for (const k of PRINT_KINDS) assert.equal(/[–—]/.test(`${k.title}${k.sub}`), false)
})

test("cakeSize and cakeFlavour on odd item names: case, spelling, long dashes", () => {
  assert.equal(cakeSize("  celebration CAKE 8IN Naked"), "8 inch")
  assert.equal(cakeFlavour("  celebration CAKE 8IN Naked"), "Naked")
  assert.equal(cakeSize("Celebration cake 6inch raspberries"), "6 inch")
  assert.equal(cakeSize("Celebration cake 6 inches raspberries"), "6 inch")
  assert.equal(cakeSize("Celebration cake 6-inch raspberries"), "6 inch")
  assert.equal(cakeSize("Celebration cake 6.5in naked"), "6.5 inch")
  assert.equal(cakeSize("Celebration cake: 6in"), "6 inch")
  assert.equal(cakeFlavour("Celebration cake: 6in"), "")
  assert.equal(cakeFlavour("Celebration cake — 8in — raspberries"), "raspberries")
  assert.equal(cakeSize(""), "")
  assert.equal(cakeFlavour(""), "")
  // "in" and "inch" inside other words are never a size.
  assert.equal(cakeSize("Celebration cake 3 tiers, pink icing"), "")
  assert.equal(cakeSize("Celebration cake 12 pinch of salt"), "")
})

test("cake size is never silently lost: what the size reader skips stays in the flavour", () => {
  for (const item of ["Celebration cake 15cm naked", "Celebration cake 10” naked", "Celebration cake six inch naked"]) {
    const size = cakeSize(item)
    const flavour = cakeFlavour(item)
    assert.ok(size !== "" || /15cm|10”|six inch/.test(flavour), `${item}: size "${size}", flavour "${flavour}"`)
  }
})

test("cakeMessage on odd notes: case, apostrophes without quotes, new lines, other kinds of message", () => {
  assert.equal(cakeMessage("MESSAGE: HAPPY 30TH"), "HAPPY 30TH")
  assert.equal(cakeMessage("Cake message: Happy Mother's Day. Nut free"), "Happy Mother's Day")
  assert.equal(cakeMessage("Cake message = Happy 30th"), "Happy 30th")
  assert.equal(cakeMessage("Message to say \"Happy 30th Sam\""), "Happy 30th Sam")
  assert.equal(cakeMessage("Writing: Happy birthday\nCandles: 3"), "Happy birthday")
  assert.equal(cakeMessage("Message on cake: \"Happy 30th\" and two candles"), "Happy 30th")
  assert.equal(cakeMessage("Text message sent to customer: pickup confirmed"), "")
})
