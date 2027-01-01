import { test } from "node:test"
import assert from "node:assert/strict"
import { computeUpsell, leaderboard, matchHours, matchNames, matchKey, perHourBoard, DEFAULT_GROUPS, isNotASide, ONLINE_ID, MIN_ORDERS_FOR_ATTACH } from "./upsell"
import type { SquareOrder, SquarePayment } from "@/lib/square/client"

const money = (d: number) => ({ amount: Math.round(d * 100), currency: "AUD" })
const CAT: Record<string, string> = { eggs: "Restaurant Food", fries: "Cafe Food", capp: "Cafe Coffee & Tea", crois: "Pastries", oj: "Restaurant Drinks", wine: "Restaurant Wine & Beer", side: "Restaurant Food" }
const cat = (id?: string) => (id ? CAT[id] : undefined)
const NAMES: Record<string, string> = { baily: "Baily Roberts", pauline: "Pauline Stefani" }
const who = (id?: string) => (id ? NAMES[id] : undefined)

function order(id: string, staff: string | null, lines: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}): SquareOrder {
  return { id, state: "COMPLETED", total_money: money(10), line_items: lines as never, ...(staff ? { created_by_team_member_id: staff } : {}), source: { name: "Point of Sale" }, ...extra } as never
}
const pay = (id: string, orderId: string, device: string, staff?: string): SquarePayment =>
  ({ id, status: "COMPLETED", order_id: orderId, source_type: "CARD", amount_money: money(10), device_details: { device_name: device }, team_member_id: staff } as never)

test("sides: modifiers on a dish and standalone items count, sauces and GF do not", () => {
  const orders = [
    order("o1", "pauline", [
      { name: "Eggs Your Way", quantity: "2", catalog_object_id: "eggs", total_money: money(60), modifiers: [
        { name: "Bacon", quantity: "1", base_price_money: money(6.5), total_price_money: money(13) },
        { name: "Gluten Free", quantity: "1", base_price_money: money(3.5), total_price_money: money(7) },
        { name: "Miso Hollandaise", base_price_money: money(4), total_price_money: money(8) },
      ] },
      { name: "Orange Juice.", quantity: "2", catalog_object_id: "oj", total_money: money(22) },
    ]),
    order("o2", "pauline", [{ name: "Eggs Your Way", quantity: "1", catalog_object_id: "eggs", total_money: money(24) }]),
    order("o3", "baily", [{ name: "Fries.", quantity: "1", catalog_object_id: "fries", total_money: money(10.65) }, { name: "Cappuccino.", quantity: "1", catalog_object_id: "capp", total_money: money(6.9), modifiers: [{ name: "Extra Shot", base_price_money: money(0.5), total_price_money: money(0.5) }, { name: "Oat Milk", base_price_money: money(1), total_price_money: money(1) }] }]),
    order("o4", "baily", [{ name: "Cappuccino.", quantity: "1", catalog_object_id: "capp", total_money: money(6.9) }, { name: "Croissant", quantity: "1", catalog_object_id: "crois", total_money: money(9.5) }]),
  ]
  const payments = [pay("p1", "o1", "HH 4 - RESTAURANT", "pauline"), pay("p2", "o2", "HH 4 - RESTAURANT", "pauline"), pay("p3", "o3", "Register 3 - Cafe", "baily"), pay("p4", "o4", "Register 3 - Cafe", "baily")]
  const { rows, unassigned } = computeUpsell(orders, payments, cat, who, DEFAULT_GROUPS)
  const get = (staff: string, g: string) => rows.find((r) => r.teamMemberId === staff && r.groupKey === g)

  // Pauline: 2 food orders, one with bacon x2 (line qty 2)
  assert.deepEqual({ ...get("pauline", "sides") }, { teamMemberId: "pauline", staffName: "Pauline Stefani", groupKey: "sides", eligibleOrders: 2, ordersWith: 1, units: 2, sales: 13, breakdown: { Bacon: 2 } })
  // Baily: fries is a standalone side on a food order
  assert.equal(get("baily", "sides")!.units, 1); assert.equal(get("baily", "sides")!.eligibleOrders, 1); assert.equal(get("baily", "sides")!.sales, 10.65)
  // Coffee extras: extra shot counts, oat milk does not; 2 coffee orders, 1 with
  assert.deepEqual([get("baily", "coffee_extras")!.eligibleOrders, get("baily", "coffee_extras")!.ordersWith, get("baily", "coffee_extras")!.units], [2, 1, 1])
  // Pastry with coffee (cafe only): 2 coffee orders, 1 with a pastry
  assert.deepEqual([get("baily", "pastry_with_coffee")!.eligibleOrders, get("baily", "pastry_with_coffee")!.ordersWith], [2, 1])
  assert.equal(get("pauline", "pastry_with_coffee"), undefined)
  // Drinks with food (restaurant only): 2 food orders, 2 juices on one
  assert.deepEqual([get("pauline", "drinks_with_food")!.eligibleOrders, get("pauline", "drinks_with_food")!.ordersWith, get("pauline", "drinks_with_food")!.units], [2, 1, 2])
  assert.equal(get("baily", "drinks_with_food"), undefined)
  // Paid food add-ons nobody counts yet are surfaced (GF + sauce), cheapest/zero ones are not
  assert.deepEqual(unassigned.map((u) => u.name).sort(), ["Gluten Free", "Miso Hollandaise"])
})

test("Bopple and staffless orders land on ONLINE and never on a person; open unpaid tables count as soon as the side is rung up", () => {
  const orders = [
    order("b1", null, [{ name: "Chicken Sandwich", quantity: "1", catalog_object_id: "fries", total_money: money(24), modifiers: [{ name: "Avo", base_price_money: money(6.5), total_price_money: money(6.5) }] }], { source: { name: "Bopple" }, state: "OPEN", tenders: [{ amount_money: money(10) }] }),
    order("t1", "pauline", [{ name: "Eggs Your Way", quantity: "1", catalog_object_id: "eggs", total_money: money(30), modifiers: [{ name: "Bacon", base_price_money: money(6.5), total_price_money: money(6.5) }] }], { state: "OPEN", tenders: [] }),
  ]
  const { rows } = computeUpsell(orders, [], cat, who, DEFAULT_GROUPS)
  assert.deepEqual(rows.map((r) => [r.teamMemberId, r.groupKey, r.units]).sort(), [[ONLINE_ID, "sides", 1], ["pauline", "sides", 1]])
  const cancelled = [order("x1", "pauline", [{ name: "Fries", quantity: "1", catalog_object_id: "fries", total_money: money(12) }], { state: "CANCELED", tenders: [] })]
  assert.deepEqual(computeUpsell(cancelled, [], cat, who, DEFAULT_GROUPS).rows, [])
})

test("who gets credit: the person who opened the order, else whoever took payment", () => {
  const li = [{ name: "Eggs Your Way", quantity: "1", catalog_object_id: "eggs", total_money: money(30), modifiers: [{ name: "Avo", base_price_money: money(6.5), total_price_money: money(6.5) }] }]
  const orders = [order("a", "pauline", li), order("b", null, li)]
  const payments = [pay("p1", "a", "Register 3 - Cafe", "baily"), pay("p2", "b", "Register 3 - Cafe", "baily")]
  const { rows } = computeUpsell(orders, payments, cat, who, DEFAULT_GROUPS.filter((g) => g.key === "sides"))
  assert.deepEqual(rows.map((r) => [r.staffName, r.units]).sort(), [["Baily Roberts", 1], ["Pauline Stefani", 1]])
})

test("open table with a partial tender counts once and stays with whoever opened it, not who took the deposit", () => {
  // $48.50 restaurant table, $20 put down by Baily at the register, Pauline opened it.
  const orders = [
    order("t2", "pauline", [
      { name: "Eggs Your Way", quantity: "1", catalog_object_id: "eggs", total_money: money(30), modifiers: [{ name: "Halloumi", base_price_money: money(6.5), total_price_money: money(6.5) }] },
      { name: "Fries", quantity: "1", catalog_object_id: "fries", total_money: money(12) },
    ], { state: "OPEN", total_money: money(48.5), net_amount_due_money: money(28.5), tenders: [{ amount_money: money(20) }] }),
  ]
  const payments = [pay("p9", "t2", "HH 4 - RESTAURANT", "baily")]
  const { rows } = computeUpsell(orders, payments, cat, who, DEFAULT_GROUPS.filter((g) => g.key === "sides"))
  assert.deepEqual(rows.map((r) => [r.teamMemberId, r.eligibleOrders, r.ordersWith, r.units, r.sales, r.breakdown]), [["pauline", 1, 1, 2, 18.5, { Halloumi: 1, Fries: 1 }]])
})

test("open order with no line items (table opened, nothing rung) adds nothing, not even an eligible order", () => {
  const orders = [
    order("t3", "pauline", [], { state: "OPEN", total_money: money(0), tenders: [] }),
    order("t3b", "pauline", [], { state: "OPEN", total_money: money(0), tenders: [], line_items: undefined }),
    order("t4", "pauline", [{ name: "Eggs Your Way", quantity: "1", catalog_object_id: "eggs", total_money: money(30) }], { state: "OPEN", tenders: [] }),
  ]
  const { rows, unassigned } = computeUpsell(orders, [], cat, who, DEFAULT_GROUPS.filter((g) => g.key === "sides"))
  assert.deepEqual(rows.map((r) => [r.teamMemberId, r.eligibleOrders, r.ordersWith, r.units]), [["pauline", 1, 0, 0]])
  assert.deepEqual(unassigned, [])
})

test("same table in both the open and paid feeds counts once; DRAFT orders never count", () => {
  const li = [{ name: "Eggs Your Way", quantity: "1", catalog_object_id: "eggs", total_money: money(30), modifiers: [{ name: "Mushrooms", base_price_money: money(6.5), total_price_money: money(6.5) }] }]
  const openCopy = order("t6", "pauline", li, { state: "OPEN", tenders: [] })
  const paidCopy = order("t6", "pauline", li, { state: "COMPLETED", total_money: money(36.5), tenders: [{ amount_money: money(36.5) }] })
  const draft = order("d1", "pauline", li, { state: "DRAFT", tenders: [] })
  const { rows } = computeUpsell([openCopy, paidCopy, draft], [], cat, who, DEFAULT_GROUPS.filter((g) => g.key === "sides"))
  assert.deepEqual(rows.map((r) => [r.teamMemberId, r.eligibleOrders, r.ordersWith, r.units, r.sales]), [["pauline", 1, 1, 1, 6.5]])
})

test("leaderboard: units ranks by volume, attach needs a minimum of eligible orders, team total includes Bopple", () => {
  const rows = [
    { teamMemberId: "a", staffName: "Ana", eligibleOrders: 100, ordersWith: 20, units: 25, sales: 160 },
    { teamMemberId: "b", staffName: "Baily", eligibleOrders: 40, ordersWith: 16, units: 18, sales: 120 },
    { teamMemberId: "c", staffName: "Casual", eligibleOrders: MIN_ORDERS_FOR_ATTACH - 1, ordersWith: 9, units: 9, sales: 60 },
    { teamMemberId: "d", staffName: "Dee", eligibleOrders: 30, ordersWith: 0, units: 0, sales: 0 },
    { teamMemberId: ONLINE_ID, staffName: "Bopple", eligibleOrders: 50, ordersWith: 5, units: 5, sales: 30 },
    { teamMemberId: "a", staffName: "Ana", eligibleOrders: 10, ordersWith: 2, units: 2, sales: 13 }, // second day
  ]
  const u = leaderboard(rows, "UNITS")
  assert.deepEqual(u.board.map((r) => [r.staffName, r.units, r.rank]), [["Ana", 27, 1], ["Baily", 18, 2], ["Casual", 9, 3], ["Dee", 0, null]])
  assert.equal(u.team.units, 59); assert.equal(u.team.eligibleOrders, 239)
  const a = leaderboard(rows, "ATTACH")
  assert.deepEqual(a.board.slice(0, 2).map((r) => [r.staffName, r.attachPct, r.rank]), [["Baily", 40, 1], ["Ana", 20, 2]])
  assert.equal(a.board.find((r) => r.staffName === "Casual")!.rank, null) // too few orders to rank on rate
  assert.equal(a.board.find((r) => r.staffName === "Ana")!.per100, 24.5)
  const s = leaderboard(rows, "SALES")
  assert.equal(s.board[0].staffName, "Ana"); assert.equal(s.board[0].sales, 173)
})

test("matchHours: exact, nickname with same surname, first-name-only when unambiguous", () => {
  const sheet = new Map<string, number>([
    ["Baily Roberts", 30.19], ["hannah susman", 15.46], ["Anastasia Iacovou", 17.37], ["Matthew", 27.05], ["Maz", 14.82],
    ["Georgie", 11.93], ["Georgia Rodney", 33.31], ["Georgia Madden", 19.11], ["Hannah", 5], ["Julian Mauricio", 41.39],
  ])
  const square = ["Baily Roberts", "Hannah Susman", "Ana Iacovou", "Matthew Scott", "Maz McKern", "Georgia Rodney", "Georgia Madden", "Hannah Summers", "Hannah Dell Vassiliou", "Tim Quintal"]
  const m = matchHours(square, sheet)
  assert.equal(m.get("Baily Roberts"), 30.19)
  assert.equal(m.get("Hannah Susman"), 15.46)
  assert.equal(m.get("Ana Iacovou"), 17.37)
  assert.equal(m.get("Matthew Scott"), 27.05)
  assert.equal(m.get("Maz McKern"), 14.82)
  assert.equal(m.get("Georgia Rodney"), 33.31)
  assert.equal(m.get("Georgia Madden"), 19.11)
  // "Hannah" alone could be either remaining Hannah: nobody gets those hours
  assert.equal(m.get("Hannah Summers"), undefined)
  assert.equal(m.get("Hannah Dell Vassiliou"), undefined)
  assert.equal(m.get("Tim Quintal"), undefined)
})

test("perHourBoard: ranks by sides per hour, needs minimum hours, missing hours stay unranked", () => {
  const { board } = leaderboard([
    { teamMemberId: "a", staffName: "Ana", eligibleOrders: 100, ordersWith: 20, units: 40, sales: 260 },
    { teamMemberId: "b", staffName: "Baily", eligibleOrders: 60, ordersWith: 20, units: 30, sales: 190 },
    { teamMemberId: "c", staffName: "Cameo", eligibleOrders: 12, ordersWith: 9, units: 10, sales: 60 },
    { teamMemberId: "d", staffName: "NoSheet", eligibleOrders: 30, ordersWith: 9, units: 12, sales: 70 },
  ], "PER_HOUR")
  const rows = perHourBoard(board, new Map([["Ana", 32], ["Baily", 15], ["Cameo", 3]]), 8)
  assert.deepEqual(rows.map((r) => [r.staffName, r.perHour, r.rank]), [["Baily", 2, 1], ["Ana", 1.25, 2], ["NoSheet", null, null], ["Cameo", 3.33, null]])
  assert.equal(rows[0].hours, 15)
})

test("Burleigh's till (11 Dec 2026): its own categories and add-on names still count; sauces, GF and staff meals do not", () => {
  const BCAT: Record<string, string> = { brekkie: "MAIN FOOD", hash: "SIDES ONLY", flat: "COFFEE & TEA", crois: "PASTRIES", staff: "Staff Meals", eggsR: "Restaurant Food" }
  const bcat = (id?: string) => (id ? BCAT[id] : undefined)
  const names = (id?: string) => (id ? ({ ayu: "Noa Tanaka", tara: "Bea Holt" } as Record<string, string>)[id] : undefined)
  const orders = [
    order("b1", "ayu", [
      { name: "Big Breakfast", quantity: "1", catalog_object_id: "brekkie", total_money: money(30), modifiers: [
        { name: "Add Bacon", base_price_money: money(6), total_price_money: money(6) },
        { name: "Add Avocado", base_price_money: money(5), total_price_money: money(5) },
        { name: "Hollandaise", base_price_money: money(2), total_price_money: money(2) },
        { name: "Gluten Free Bread", base_price_money: money(2), total_price_money: money(2) },
        { name: "No Onion", base_price_money: money(0), total_price_money: money(0) },
      ] },
      { name: "Hash Brown", quantity: "2", catalog_object_id: "hash", total_money: money(9) },
      { name: "Flat White", quantity: "1", catalog_object_id: "flat", total_money: money(5.5), modifiers: [{ name: "Extra Shot", base_price_money: money(0.6), total_price_money: money(0.6) }] },
    ]),
    order("b2", "tara", [{ name: "Flat White", quantity: "1", catalog_object_id: "flat", total_money: money(5) }, { name: "Croissant", quantity: "1", catalog_object_id: "crois", total_money: money(6) }]),
    order("b3", "tara", [{ name: "Staff Meal", quantity: "1", catalog_object_id: "staff", total_money: money(0), modifiers: [{ name: "Add Bacon", base_price_money: money(6), total_price_money: money(0) }] }]),
  ]
  const payments = [pay("p1", "b1", "Burleigh Register 1", "ayu"), pay("p2", "b2", "Burleigh Register 2", "tara"), pay("p3", "b3", "Burleigh Register 2", "tara")]
  const { rows, unassigned } = computeUpsell(orders, payments, bcat, names, DEFAULT_GROUPS)
  const get = (staff: string, g: string) => rows.find((r) => r.teamMemberId === staff && r.groupKey === g)
  assert.deepEqual(get("ayu", "sides")!.breakdown, { "Add Bacon": 1, "Add Avocado": 1, "Hash Brown": 2 })
  assert.deepEqual([get("ayu", "sides")!.eligibleOrders, get("ayu", "sides")!.units], [1, 4])
  // A staff meal is not a sale: not eligible, nothing counted
  assert.equal(get("tara", "sides"), undefined)
  // Coffee extras and pastry with coffee work on "COFFEE & TEA" too
  assert.deepEqual([get("ayu", "coffee_extras")!.eligibleOrders, get("ayu", "coffee_extras")!.units], [1, 1])
  assert.deepEqual([get("tara", "pastry_with_coffee")!.eligibleOrders, get("tara", "pastry_with_coffee")!.ordersWith], [1, 1])
  // Sauce and GF stay suggestions, never sides
  assert.deepEqual(unassigned.map((u) => u.name).sort(), ["Gluten Free Bread", "Hollandaise"])
})

test("a restaurant copy of a side (\"Bacon - R\") counts and shows as the same side", () => {
  const orders = [order("r1", "pauline", [{ name: "Eggs Your Way - R", quantity: "1", catalog_object_id: "eggs", total_money: money(30), modifiers: [{ name: "Bacon - R", base_price_money: money(0), total_price_money: money(0) }, { name: "Mushrooms.", base_price_money: money(0), total_price_money: money(0) }] }])]
  const { rows } = computeUpsell(orders, [pay("p1", "r1", "HH 4 - RESTAURANT", "pauline")], cat, who, DEFAULT_GROUPS)
  assert.deepEqual(rows.find((r) => r.groupKey === "sides")!.breakdown, { Bacon: 1, Mushrooms: 1 })
})

test("matchHours: same surname and a given name that starts the same way, only when one person fits", () => {
  const m = matchHours(["Kat Rowe", "Sam Smith", "Mia Lee", "Mika Lee"], new Map([["Anna Katerina Rowe", 6.5], ["Jane Smith", 7], ["Mila Rose Lee", 5]]))
  assert.equal(m.get("Kat Rowe"), 6.5)
  // Different given names: never someone else's hours
  assert.equal(m.get("Sam Smith"), undefined)
  // Two Lees could be Mila: nobody gets those hours
  assert.equal(m.get("Mia Lee"), undefined)
  assert.equal(m.get("Mika Lee"), undefined)
})

test("paid add-on edges: $0 never counts unless listed, a price only in the total counts, a credit does not, line quantity multiplies", () => {
  const BCAT: Record<string, string> = { brekkie: "MAIN FOOD" }
  const bcat = (id?: string) => (id ? BCAT[id] : undefined)
  const orders = [order("e1", "ayu", [{ name: "Big Breakfast", quantity: "2", catalog_object_id: "brekkie", total_money: money(53.8), modifiers: [
    { name: "Chorizo", base_price_money: money(0), total_price_money: money(0) },
    { name: "Add Halloumi", total_price_money: money(13) },
    { name: "Smaller Portion", base_price_money: money(-4), total_price_money: money(-8) },
    { name: "Add Bacon", base_price_money: money(6), total_price_money: money(12) },
  ] }])]
  const { rows } = computeUpsell(orders, [pay("p1", "e1", "Burleigh Register 1", "ayu")], bcat, who, DEFAULT_GROUPS)
  const s = rows.find((r) => r.groupKey === "sides")!
  assert.deepEqual([s.eligibleOrders, s.ordersWith, s.units, s.sales, s.breakdown], [1, 1, 4, 25, { "Add Halloumi": 2, "Add Bacon": 2 }])
})

test("isNotASide: real sides stay sides; sauces, spreads, dietary swaps, sizes and packaging do not", () => {
  for (const side of ["Hash Brown", "Smoked Salmon", "Mushrooms", "Chorizo", "Butternut", "Buttermilk Fried Chicken", "Bagel", "Pork Sausage", "Avocado", "Halloumi", "Poached Egg", "Sautéed Greens", "Extra Toast", "Feta",
    "Vegan Sausage", "Maple Glazed Bacon", "Hot Honey Halloumi", "Garlic Butter Prawns", "Pesto Chicken", "Jamón", "Half Avo", "Bacon - R",
    "1/2 Avocado Inside", "Extra piece of Toast", "Egg - Poached", "Onion Rings"])
    assert.equal(isNotASide(side), false, side)
  for (const not of ["Hollandaise", "Miso Hollandaise", "Aioli", "Tomato Sauce", "Chilli Oil", "Tomato Relish", "Peanut Butter", "Maple Syrup", "Gluten Free Bread", "GF", "G/F", "Dairy Free", "DF", "Oat Milk", "Lactose Free", "Takeaway Container", "Take Away", "No Onion", "Large", "Swap Toast for Croissant", "Sub GF", "Card Surcharge",
    "Kewpie", "Mustard", "Tahini", "Sour Cream", "Vegan", "Mushroom Sauce", "Bacon Jam", "Half Serve", "Hollandaise - R",
    "On Sourdough", "On Grain", "Second Plate (splitting meal)", "Share Plate"])
    assert.equal(isNotASide(not), true, not)
})

test("matchKey: a till's own spellings of an add-on meet the list, different add-ons stay apart", () => {
  const bacon = ["Bacon", "Bacon.", "Bacon - R", "Add Bacon", "+ Bacon", "Bacon Side", "add bacon - r"].map(matchKey)
  // "Extra" stays: a free "Toast" bread choice is not the list's "Extra Toast"
  assert.notEqual(matchKey("Toast"), matchKey("Extra Toast"))
  assert.deepEqual(new Set(bacon), new Set(["bacon"]))
  assert.equal(matchKey("Mushrooms"), matchKey("Mushroom Side"))
  assert.equal(matchKey("Fries - R"), matchKey("Fries"))
  for (const [a, b] of [["Smoked Salmon", "Salmon"], ["Side Fries", "Side Salad"], ["Poached Egg", "Fried egg"], ["Bacon", "Bacon Jam"], ["Potato Hash", "Hash Brown"], ["1/2 Scramble", "Full Scramble"], ["Cold Foam - Vanilla", "Vanilla"]])
    assert.notEqual(matchKey(a), matchKey(b), `${a} vs ${b}`)
  assert.equal(matchKey(undefined), "")
})

test("Beach House: coffee extras, pastry with coffee and drinks with food count as before on its own categories", () => {
  const BH: Record<string, string> = {
    cafeFood: "Cafe Food", restFood: "Restaurant Food", starter: "Restaurant Starters", capp: "Cafe Coffee & Tea", rcapp: "Restaurant Coffee & Tea", tgcapp: "COFFEE - TG",
    crois: "Pastries", tgscone: "PASTRIES - TG", oj: "Juice Bar", rdrink: "Restaurant Drinks", wine: "Restaurant Wine & Beer", beans: "Retail", sup: "SUP", staff: "Staff Meals", misc: "Uncategorised",
  }
  const bh = (id?: string) => (id ? BH[id] : undefined)
  const li = (name: string, id: string, mods: Array<Record<string, unknown>> = []) => ({ name, quantity: "1", catalog_object_id: id, total_money: money(10), modifiers: mods })
  const orders = [
    order("h1", "pauline", [li("Fries.", "cafeFood"), li("Orange Juice.", "rdrink")]), // cafe food on a handheld: still not a restaurant food order
    order("h2", "pauline", [li("Staff Meal", "staff"), li("Flat White - R", "rcapp")]), // staff meal: not food
    order("h3", "pauline", [li("Burrata - R", "starter"), li("Pinot Gris - R", "wine")]), // starters + wine: eligible, one drink
    order("h4", "pauline", [li("Eggs Your Way - R", "restFood"), li("Flat White - R", "rcapp", [{ name: "Vanilla - R", base_price_money: money(0.8), total_price_money: money(0.8) }])]),
    order("c1", "baily", [li("Coffee Beans 1kg", "beans")]), // retail beans: not a coffee order
    order("c2", "baily", [li("SUP Hire", "sup"), li("Croissant", "crois")]),
    order("c3", "baily", [li("Orange Juice.", "oj"), li("Croissant", "crois")]),
    order("c4", "baily", [li("Cappuccino.", "capp", [{ name: "Extra Shot", base_price_money: money(0.6), total_price_money: money(0.6) }, { name: "Oat Milk", base_price_money: money(0.8), total_price_money: money(0.8) }]), li("Croissant", "crois")]),
    order("c5", "baily", [li("Latte", "tgcapp"), li("Scone", "tgscone"), li("Gift card", "misc")]),
  ]
  const payments = [
    ...["h1", "h2", "h3", "h4"].map((o, i) => pay(`ph${i}`, o, "HH 4 - RESTAURANT", "pauline")),
    ...["c1", "c2", "c3", "c4", "c5"].map((o, i) => pay(`pc${i}`, o, "Register 3 - Cafe", "baily")),
  ]
  const { rows } = computeUpsell(orders, payments, bh, who, DEFAULT_GROUPS)
  const get = (staff: string, g: string) => { const r = rows.find((x) => x.teamMemberId === staff && x.groupKey === g); return r ? [r.eligibleOrders, r.ordersWith, r.units] : null }
  assert.deepEqual(get("pauline", "drinks_with_food"), [2, 2, 2])
  // The restaurant copy of a syrup now counts as a coffee extra (the only change for these lists)
  assert.deepEqual(get("pauline", "coffee_extras"), [2, 1, 1])
  assert.deepEqual(get("baily", "coffee_extras"), [2, 1, 1])
  assert.deepEqual(get("baily", "pastry_with_coffee"), [2, 2, 2])
  assert.equal(get("pauline", "pastry_with_coffee"), null)
  assert.equal(get("baily", "drinks_with_food"), null)
})

test("a paid topping on a standalone side is still one side; a free bread choice is not Extra Toast", () => {
  const C: Record<string, string> = { fries: "SIDES ONLY", eggs: "MAIN FOOD" }
  const orders = [order("s1", "baily", [
    { name: "Fries", quantity: "1", catalog_object_id: "fries", total_money: money(9), modifiers: [{ name: "Truffle Salt", base_price_money: money(1), total_price_money: money(1) }] },
    { name: "Eggs on Toast", quantity: "1", catalog_object_id: "eggs", total_money: money(18), modifiers: [{ name: "Toast", base_price_money: money(0), total_price_money: money(0) }] },
  ])]
  const { rows } = computeUpsell(orders, [pay("p1", "s1", "Register 1", "baily")], (id) => (id ? C[id] : undefined), who, DEFAULT_GROUPS)
  assert.deepEqual(rows.find((r) => r.groupKey === "sides")!.breakdown, { Fries: 1 })
})

test("matchHours: same first name and a surname typo matches; a different surname or two candidates does not", () => {
  const m = matchHours(["Lena Varkis", "Nora Madsen", "Ivy Lam", "Ivy Lamm"], new Map([["Lena Vakiris", 6], ["Nora Mason", 7], ["Ivy Lamb", 5]]))
  assert.equal(m.get("Lena Varkis"), 6)
  assert.equal(m.get("Nora Madsen"), undefined)
  // Two Ivys could be Ivy Lamb: nobody gets those hours
  assert.equal(m.get("Ivy Lam"), undefined)
  assert.equal(m.get("Ivy Lamm"), undefined)
})

test("matchNames: the Shifts name behind each Square name, none when unsure", () => {
  const m = matchNames(["Lou Hart", "Kat Rowe", "Hana Ito", "Hana Dell Ross"], ["Lou Hart", "Anna Katerina Rowe", "Hana", "Nora Madsen"])
  assert.deepEqual(m.get("Lou Hart"), ["Lou Hart"])
  assert.deepEqual(m.get("Kat Rowe"), ["Anna Katerina Rowe"])
  assert.equal(m.get("Hana Ito"), undefined)
  assert.equal(m.get("Hana Dell Ross"), undefined)
})

// ─── The order trace behind "See the orders" ────────────────────────────────

test("trace: asking for the order list never changes the count, and the list adds up to each row", () => {
  const TEAM: Record<string, string> = { sam: "Sam Example", kit: "Kit Sample" }
  const nameOf = (id?: string) => (id ? TEAM[id] : undefined)
  const orders = [
    // Sam: dish x2 with a listed add-on, a paid swap, a paid add-on not on the list, plus fries x3.
    order("a1", "sam", [
      { name: "Eggs Your Way", quantity: "2", catalog_object_id: "eggs", total_money: money(60), modifiers: [
        { name: "Avo", quantity: "1", base_price_money: money(6), total_price_money: money(12) },
        { name: "Gluten Free", quantity: "1", base_price_money: money(3.5), total_price_money: money(7) },
        { name: "Chorizo", quantity: "1", base_price_money: money(7), total_price_money: money(14) },
        { name: "No Onion", quantity: "1", base_price_money: money(0) },
      ] },
      { name: "Fries.", quantity: "3", catalog_object_id: "fries", total_money: money(31.95) },
    ], { ticket_name: "Table 7", created_at: "2027-01-01T00:05:00Z" }),
    // Sam again, paid on Kit's login: still Sam's.
    order("a2", "sam", [{ name: "Eggs Your Way", quantity: "1", catalog_object_id: "eggs", total_money: money(36), modifiers: [{ name: "Avo", quantity: "2", base_price_money: money(6), total_price_money: money(12) }] }]),
    // Sam's open table, nothing paid yet.
    order("a3", "sam", [{ name: "Fries.", quantity: "1", catalog_object_id: "fries", total_money: money(10.65) }], { state: "OPEN" }),
    // Coffee only: no food dish, so the paid add-on does not count.
    order("a4", "sam", [{ name: "Cappuccino.", quantity: "1", catalog_object_id: "capp", total_money: money(6.9), modifiers: [{ name: "Avo", quantity: "1", base_price_money: money(6), total_price_money: money(6) }] }]),
    // Kit: a dish with nothing on it, and a zero quantity line.
    order("b1", "kit", [{ name: "Eggs Your Way", quantity: "1", catalog_object_id: "eggs", total_money: money(24) }, { name: "Fries.", quantity: "0", catalog_object_id: "fries", total_money: money(0) }]),
    // Online order: counted for the team, not a person.
    order("c1", "kit", [{ name: "Eggs Your Way", quantity: "1", catalog_object_id: "eggs", total_money: money(30), modifiers: [{ name: "Bacon", quantity: "1", base_price_money: money(6.5), total_price_money: money(6.5) }] }], { source: { name: "Bopple" } }),
    // The same order sent twice by the till feed is counted once.
    order("a2", "sam", [{ name: "Eggs Your Way", quantity: "1", catalog_object_id: "eggs", total_money: money(36), modifiers: [{ name: "Avo", quantity: "2", base_price_money: money(6), total_price_money: money(12) }] }]),
    // Cancelled: not counted and not listed.
    order("d1", "sam", [{ name: "Fries.", quantity: "4", catalog_object_id: "fries", total_money: money(42.6) }], { state: "CANCELED" }),
  ]
  const payments = [pay("q1", "a1", "HH 4 - RESTAURANT", "sam"), pay("q2", "a2", "Register 3 - Cafe", "kit"), pay("q4", "a4", "Register 3 - Cafe", "sam"), pay("q5", "b1", "HH 4 - RESTAURANT", "kit")]

  const plain = computeUpsell(orders, payments, cat, nameOf, DEFAULT_GROUPS)
  const trace: import("./upsell").OrderTrace[] = []
  const traced = computeUpsell(orders, payments, cat, nameOf, DEFAULT_GROUPS, trace)
  assert.deepEqual(traced, plain)

  const sides = plain.rows.filter((r) => r.groupKey === "sides")
  assert.deepEqual(Object.fromEntries(sides.map((r) => [r.teamMemberId, r.units])), { sam: 10, kit: 0, [ONLINE_ID]: 1 })
  // One entry per live order, once each.
  assert.deepEqual(trace.map((t) => t.orderId), ["a1", "a2", "a3", "a4", "b1", "c1"])
  for (const r of sides) {
    const mine = trace.filter((t) => t.staffId === r.teamMemberId)
    assert.equal(mine.reduce((n, t) => n + t.units, 0), r.units, `orders add up for ${r.teamMemberId}`)
    assert.equal(mine.filter((t) => t.eligible).length, r.eligibleOrders)
  }
  // Inside each order the lines add up to the order.
  for (const t of trace) assert.equal(t.lines.reduce((n, l) => n + l.counted + l.addOns.reduce((m, a) => m + a.counted, 0), 0), t.units, t.orderId)

  const a1 = trace[0]
  assert.deepEqual([a1.ticket, a1.units, a1.payerId, a1.open], ["Table 7", 7, null, false])
  assert.deepEqual(a1.lines[0].addOns.map((a) => [a.name, a.qty, a.counted, a.why]), [
    ["Avo", 2, 2, undefined],
    ["Gluten Free", 2, 0, "a sauce, swap or size, not a side"],
    ["Chorizo", 2, 2, undefined],
  ])
  assert.deepEqual([trace[1].payerId, trace[1].payerName, trace[1].units], ["kit", "Kit Sample", 2])
  assert.deepEqual([trace[2].open, trace[2].device, trace[2].units], [true, null, 1])
  assert.deepEqual([trace[3].eligible, trace[3].units, trace[3].lines[0].addOns[0].why], [false, 0, "no food dish on this order"])
  assert.equal(trace[5].staffId, ONLINE_ID)
})

// ─── Split bills ────────────────────────────────────────────────────────────

test("a bill split evenly comes as part-quantity copies: its sides count once, not once per payer", () => {
  const half = (id: string) => order(id, "pauline", [
    { name: "Eggs Your Way", quantity: "0.5", catalog_object_id: "eggs", total_money: money(15), modifiers: [
      { name: "Bacon", quantity: "1", base_price_money: money(6.5), total_price_money: money(3.25) },
    ] },
    { name: "Fries.", quantity: "0.5", catalog_object_id: "fries", total_money: money(5) },
  ])
  const third = (id: string) => order(id, "baily", [
    { name: "Eggs Your Way", quantity: "0.333", catalog_object_id: "eggs", total_money: money(10), modifiers: [
      { name: "Avo", quantity: "1", base_price_money: money(6), total_price_money: money(2) },
      // Free and on the list: no money to read, so its own quantity times the line's.
      { name: "Potato Hash", quantity: "1", base_price_money: money(0) },
    ] },
  ])
  const orders = [half("h1"), half("h2"), third("t1"), third("t2"), third("t3")]
  const trace: import("./upsell").OrderTrace[] = []
  const { rows } = computeUpsell(orders, [], cat, who, DEFAULT_GROUPS, trace)
  const sides = (staff: string) => rows.find((r) => r.teamMemberId === staff && r.groupKey === "sides")!
  // Two payers: one bacon and one fries, not two of each.
  assert.equal(sides("pauline").units, 2)
  assert.deepEqual(sides("pauline").breakdown, { Bacon: 1, Fries: 1 })
  assert.equal(sides("pauline").sales, 16.5)
  // Three payers: the thirds used to round down to nothing.
  assert.equal(sides("baily").units, 2)
  assert.deepEqual(sides("baily").breakdown, { Avo: 1, "Potato Hash": 1 })
  // The order list shows each copy's share.
  assert.deepEqual(trace.filter((t) => t.staffId === "pauline").map((t) => t.units), [1, 1])
  assert.deepEqual(trace.find((t) => t.orderId === "h1")!.lines.map((l) => [l.name, l.part, l.counted, l.addOns.map((a) => a.counted)]), [
    ["Eggs Your Way", 0.5, 0, [0.5]],
    ["Fries", 0.5, 0.5, []],
  ])
})

test("whole bills count exactly as before: add-on quantity times the dish quantity", () => {
  const orders = [order("w1", "pauline", [
    { name: "Eggs Your Way", quantity: "2", catalog_object_id: "eggs", total_money: money(60), modifiers: [
      { name: "Bacon", quantity: "2", base_price_money: money(6.5), total_price_money: money(26) },
      { name: "Avo", quantity: "1", base_price_money: money(6) },
    ] },
    { name: "Fries.", quantity: "3", catalog_object_id: "fries", total_money: money(30) },
  ])]
  const { rows } = computeUpsell(orders, [], cat, who, DEFAULT_GROUPS)
  assert.deepEqual(rows.find((r) => r.groupKey === "sides")!.breakdown, { Bacon: 4, Avo: 2, Fries: 3 })
})
