import { test } from "node:test"
import assert from "node:assert/strict"
import type { PastryLine } from "./shared"
import {
  cakeFlavour,
  cakeMessage,
  cakePrint,
  cakeSize,
  cardCakeMessages,
  cardPayment,
  dayOrders,
  liveCards,
  parsePrintRequest,
  paymentLabel,
  prepPrint,
  printDays,
  printHref,
} from "./print"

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

test("parsePrintRequest: cleans the query, falls back to today, both venues, the prep list", () => {
  assert.deepEqual(parsePrintRequest({}, TODAY), { kind: "prep", day: TODAY, venue: "Both", week: true })
  assert.deepEqual(parsePrintRequest({ kind: "slips", day: "2026-12-24", venue: "Currumbin" }, TODAY), {
    kind: "slips",
    day: "2026-12-24",
    venue: "Currumbin",
    week: true,
  })
  assert.deepEqual(parsePrintRequest({ kind: "cakes", range: "day", day: "2026-02-30", venue: "Mars" }, TODAY), {
    kind: "cakes",
    day: TODAY,
    venue: "Both",
    week: false,
  })
  assert.equal(parsePrintRequest({ kind: ["pickups", "prep"] }, TODAY).kind, "pickups")
  assert.equal(parsePrintRequest({ kind: "drop table" }, TODAY).kind, "prep")
})

test("printHref and printDays: the week is only for the cake list", () => {
  const cakes = parsePrintRequest({ kind: "cakes", day: "2026-12-20" }, TODAY)
  assert.equal(printHref(cakes), "/kitchen/pastry/orders/print?kind=cakes&day=2026-12-20&venue=Both&range=week")
  assert.deepEqual(printDays(cakes), { from: "2026-12-20", to: "2026-12-26" })
  assert.deepEqual(printDays({ ...cakes, week: false }), { from: "2026-12-20", to: "2026-12-20" })
  const prep = parsePrintRequest({ kind: "prep", day: "2026-12-20", venue: "Burleigh" }, TODAY)
  assert.equal(printHref(prep), "/kitchen/pastry/orders/print?kind=prep&day=2026-12-20&venue=Burleigh")
  assert.deepEqual(printDays(prep), { from: "2026-12-20", to: "2026-12-20" })
})

test("liveCards: cancelled, refunded, customer-cancelled and gift cards are left out; not collected stays", () => {
  const cards = liveCards([
    line({ id: "1001-1" }),
    line({ id: "1002-1", staffStatus: "cancelled" }),
    line({ id: "1003-1", staffStatus: "refunded" }),
    line({ id: "1004-1", status: "cancelled" }),
    line({ id: "1005-1", item: "Gift card $50" }),
    line({ id: "1006-1", staffStatus: "notcollected" }),
  ])
  assert.deepEqual(cards.map((c) => c.order).sort(), ["1001", "1006"])
})

test("dayOrders: one day, one venue, timed pickups first in time order", () => {
  const cards = liveCards([
    line({ id: "2001-1", time: "11:00", customer: "B" }),
    line({ id: "2002-1", time: "", customer: "A" }),
    line({ id: "2003-1", time: "08:00", customer: "C" }),
    line({ id: "2004-1", time: "07:00", venue: "Currumbin" }),
    line({ id: "2005-1", time: "06:00", date: "2026-12-05" }),
  ])
  assert.deepEqual(dayOrders(cards, TODAY, "Burleigh").map((c) => c.order), ["2003", "2001", "2002"])
  assert.deepEqual(dayOrders(cards, TODAY, "Both").map((c) => c.order), ["2004", "2003", "2001", "2002"])
  assert.deepEqual(dayOrders(cards, "2026-12-05", "Currumbin"), [])
})

test("prepPrint: totals per venue, biggest first, cancelled orders not counted", () => {
  const cards = liveCards([
    line({ id: "3001-1", item: "Almond croissant", qty: 4 }),
    line({ id: "3001-2", item: "Cherry pie", qty: 1 }),
    line({ id: "3002-1", item: "Cherry pie", qty: 2, time: "08:00" }),
    line({ id: "3003-1", item: "Almond croissant", qty: 50, staffStatus: "cancelled" }),
    line({ id: "3004-1", item: "Cruller", qty: 6, venue: "Currumbin" }),
  ])
  const p = prepPrint(cards, TODAY, "Both")
  assert.deepEqual(
    p.columns.map((c) => [c.venue, c.total, c.items.map((i) => `${i.qty} ${i.item}`)]),
    [
      ["Burleigh", 7, ["4 Almond croissant", "3 Cherry pie"]],
      ["Currumbin", 6, ["6 Cruller"]],
    ]
  )
  assert.deepEqual(p.orders.map((c) => c.order), ["3002", "3001", "3004"])
  assert.deepEqual(prepPrint(cards, TODAY, "Currumbin").columns.map((c) => c.venue), ["Currumbin"])
})

test("cakeSize and cakeFlavour read the item name", () => {
  assert.equal(cakeSize("Celebration cake 6in raspberries dulce de leche"), "6 inch")
  assert.equal(cakeFlavour("Celebration cake 6in raspberries dulce de leche"), "raspberries dulce de leche")
  assert.equal(cakeSize("Celebration cake 8 inch / Raspberries & Cream"), "8 inch")
  assert.equal(cakeFlavour("Celebration cake 8 inch / Raspberries & Cream"), "Raspberries & Cream")
  assert.equal(cakeSize('Celebration cake 10" naked'), "10 inch")
  assert.equal(cakeSize("Celebration cake 6 + 8 inch raspberries and cream"), "6+8 inch")
  assert.equal(cakeFlavour("Celebration cake 6 + 8 inch raspberries and cream"), "raspberries and cream")
  assert.equal(cakeSize("Celebration cake (size and flavour not chosen)"), "")
  assert.equal(cakeFlavour("Celebration cake (size and flavour not chosen)"), "(size and flavour not chosen)")
  assert.equal(cakeFlavour("Celebration cake"), "")
  // "in" inside a word is not a size.
  assert.equal(cakeSize("Celebration cake 2 tiers with ginger"), "")
})

test("cakeMessage: quoted words or the sentence after a colon, never a passing mention", () => {
  assert.equal(cakeMessage("Cake message: Happy 30th Sam. Nut free"), "Happy 30th Sam")
  assert.equal(cakeMessage("Message on cake 'Congrats Jo'"), "Congrats Jo")
  assert.equal(cakeMessage('Writing on the cake "Happy birthday Mum"'), "Happy birthday Mum")
  assert.equal(cakeMessage("Message: Welcome baby Lou"), "Welcome baby Lou")
  assert.equal(cakeMessage("She messaged us on Instagram about it"), "")
  assert.equal(cakeMessage("Bachelorette"), "")
  assert.equal(cakeMessage("Lunch 12 to 2pm, 6 guests"), "")
  assert.equal(cakeMessage(""), "")
})

test("cakePrint: the week's cakes by day and time, other days out, undated kept apart", () => {
  const cards = liveCards([
    line({ id: "4001-1", item: "Celebration cake 6in raspberries and cream", date: "2026-12-06", time: "10:00", notes: "Cake message: Happy 40th" }),
    line({ id: "4001-2", item: "Almond croissant", date: "2026-12-06", time: "10:00" }),
    line({ id: "4002-1", item: "Celebration cake 8in naked dulce de leche", date: "2026-12-05", time: "", venue: "Currumbin" }),
    line({ id: "4003-1", item: "Celebration cake 6in raspberries dulce de leche", date: "2026-12-11" }),
    line({ id: "4004-1", item: "Celebration cake (size and flavour not chosen)", date: "", flag: "No pickup date given" }),
    line({ id: "4005-1", item: "Celebration cake 6in naked", date: "2026-12-06", staffStatus: "refunded" }),
  ])
  const week = cakePrint(cards, parsePrintRequest({ kind: "cakes", day: TODAY }, TODAY))
  assert.deepEqual(week.rows.map((r) => r.order), ["4002", "4001"])
  const first = week.rows[1]
  assert.equal(first.size, "6 inch")
  assert.equal(first.flavour, "raspberries and cream")
  assert.equal(first.message, "Happy 40th")
  assert.deepEqual(week.undated.map((r) => [r.order, r.flag]), [["4004", "No pickup date given"]])
  const oneDay = cakePrint(cards, parsePrintRequest({ kind: "cakes", day: "2026-12-11", range: "day" }, TODAY))
  assert.deepEqual(oneDay.rows.map((r) => r.order), ["4003"])
  const burleigh = cakePrint(cards, parsePrintRequest({ kind: "cakes", day: TODAY, venue: "Burleigh" }, TODAY))
  assert.deepEqual(burleigh.rows.map((r) => r.order), ["4001"])
})

test("payment: website orders are paid online, others show what staff recorded or ask to check", () => {
  assert.equal(paymentLabel({ source: "Squarespace", payment: "" }), "Paid online")
  assert.equal(paymentLabel({ source: "Manual", payment: "Deposit paid" }), "Deposit paid")
  assert.equal(paymentLabel({ source: "Email or form", payment: "" }), "Check payment")
  assert.equal(paymentLabel({ source: "Now Book It", payment: "" }), "Check payment")
  const [card] = liveCards([
    line({ id: "M12ab34-1", source: "Manual", payment: "" }),
    line({ id: "M12ab34-2", source: "Manual", payment: "Pay on pickup" }),
  ])
  assert.equal(cardPayment(card), "Pay on pickup")
})

test("cardCakeMessages: one entry per message, only from cake lines", () => {
  const [card] = liveCards([
    line({ id: "5001-1", item: "Celebration cake 6in naked", notes: "Message: Happy 5th Max" }),
    line({ id: "5001-2", item: "Celebration cake 8in naked", notes: "Message: Happy 5th Max" }),
    line({ id: "5001-3", item: "Cruller", notes: "Message: not a cake" }),
  ])
  assert.deepEqual(cardCakeMessages(card), ["Happy 5th Max"])
})

test("cakeMessage: apostrophes inside a quoted message never cut it short", () => {
  assert.equal(cakeMessage('Message: "Happy Mother\'s Day"'), "Happy Mother's Day")
  assert.equal(cakeMessage("Message on cake “Mum’s 60th”"), "Mum’s 60th")
  assert.equal(cakeMessage("Message on cake 'Happy Mother's Day' please"), "Happy Mother's Day")
  assert.equal(cakeMessage("Writing on the cake 'Happy 21st Jack’s'"), "Happy 21st Jack’s")
})

test("cakeMessage: a bare 'message' counts only at the start of a sentence", () => {
  assert.equal(cakeMessage("Customer left a message: running late"), "")
  assert.equal(cakeMessage("Candles on the cake: yes please"), "")
  assert.equal(cakeMessage("Nut free. Message: Happy 5th Max"), "Happy 5th Max")
  assert.equal(cakeMessage("Message for the cake: Go Sharks"), "Go Sharks")
})

test("cakeFlavour and cakeSize: tidy on odd item names", () => {
  assert.equal(cakeFlavour("Celebration cake Raspberries / 6 Inch / Dulce De Leche"), "Raspberries, Dulce De Leche")
  assert.equal(cakeFlavour("Celebration cake - 6in - Vanilla"), "Vanilla")
  assert.equal(cakeSize("Celebration cake 6 & 8 inch vanilla"), "6+8 inch")
  assert.equal(cakeFlavour("Celebration cake 6 & 8 inch vanilla"), "vanilla")
  assert.equal(cakeSize("Celebration cake 6 and 8 inch"), "6+8 inch")
  assert.equal(cakeFlavour("Celebration cake 6in dulce-de-leche"), "dulce-de-leche")
})

test("dayOrders: an order with no venue shows for either venue, or not at all when asked", () => {
  const cards = liveCards([
    line({ id: "6001-1", venue: "Burleigh" }),
    line({ id: "6002-1", venue: "" }),
    line({ id: "6003-1", venue: "Currumbin" }),
  ])
  assert.deepEqual(dayOrders(cards, TODAY, "Burleigh").map((c) => c.order).sort(), ["6001", "6002"])
  assert.deepEqual(dayOrders(cards, TODAY, "Currumbin").map((c) => c.order).sort(), ["6002", "6003"])
  assert.deepEqual(dayOrders(cards, TODAY, "Burleigh", false).map((c) => c.order), ["6001"])
  assert.deepEqual(dayOrders(cards, TODAY, "Both").map((c) => c.order).sort(), ["6001", "6002", "6003"])
})

test("cake list: no-venue cakes show on either venue, tiers with their own units, messages in a second note", () => {
  assert.equal(cakeSize("Celebration cake 6in + 8in raspberries"), "6+8 inch")
  assert.equal(cakeSize("Celebration cake 6in/8in raspberries"), "6+8 inch")
  assert.equal(cakeFlavour("Celebration cake 6in/8in raspberries"), "raspberries")
  assert.equal(cakeSize("Celebration cake 6in naked"), "6 inch")
  const cards = liveCards([
    line({ id: "7001-1", item: "Celebration cake 6in naked", venue: "", notes: "Lunch at 12" }),
    line({ id: "7001-2", item: "Almond croissant", venue: "", notes: "Message: Happy 9th Kit" }),
  ])
  const burleigh = cakePrint(cards, parsePrintRequest({ kind: "cakes", day: TODAY, venue: "Burleigh" }, TODAY))
  assert.deepEqual(burleigh.rows.map((r) => [r.order, r.venue]), [["7001", ""]])
  assert.deepEqual(cardCakeMessages(cards[0]), [])
  // The cake line has notes of its own, so the croissant's message is not the cake's.
  assert.equal(burleigh.rows[0].message, "")
  const [card] = liveCards([
    line({ id: "7002-1", item: "Celebration cake 8in naked" }),
    line({ id: "7002-2", item: "Cruller", notes: "Lunch at 12" }),
    line({ id: "7002-3", item: "Cruller", notes: "Message: Happy 9th Kit" }),
  ])
  assert.deepEqual(cardCakeMessages(card), ["Happy 9th Kit"])
})
