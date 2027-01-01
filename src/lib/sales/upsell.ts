/**
 * Upsell tracking: which orders carried a side / coffee extra / pastry with
 * coffee / drink with food, and who rang them. Pure; fed by the same Square
 * orders + payments as the day breakdown.
 *
 * Groups match on item and modifier NAMES exactly as Square sends them
 * (case-insensitive, trailing full stop ignored), so nothing needs changing
 * in Square. Sides at Tarte are mostly modifiers on a dish ("Bacon" on Eggs
 * Your Way), with a few standalone items (Fries).
 *
 * Open tables count as soon as the side is rung up, not when the bill is
 * settled: restaurant tables sit unpaid for an hour or more, and on 9 Oct
 * 2026 Pauline's halloumi, mushrooms and fries were "missing" from the day
 * board only because her tables had not paid yet. Every recount rebuilds the
 * day from scratch, so a side removed before payment drops out again.
 *
 * Burleigh (Square from 22 Oct 2026) has its own reporting categories
 * ("MAIN FOOD", "KIDS MEAL", "SIDES ONLY", "COFFEE & TEA") and its own
 * add-on names, so until 11 Dec 2026 not one Burleigh order was eligible
 * and its board sat on zero. Categories now match by meaning as well as by
 * name, and a side is also any paid add-on on a dish (sauces and dietary
 * swaps aside) or anything in a sides category, so a till with different
 * names still counts without anyone typing a list.
 */
import { cents, cleanItemName, mergeItemName, isPaidOrder, lineQuantity, modifierUnits, wholeUnits, type SquareOrder, type SquarePayment } from "@/lib/square/client"
import { channelForDevice, type Channel } from "@/lib/square/breakdown"

export interface GroupDef {
  key: string
  label: string
  blurb?: string | null
  itemNames: string[]
  itemCategories: string[]
  modifierNames: string[]
  /** Orders are eligible (the attach denominator) when they hold an item in one of these reporting categories. Empty = every order. */
  baseCategories: string[]
  channel?: string | null
  sortOrder?: number
}

const FOOD = ["Cafe Food", "Restaurant Food", "Restaurant Starters"]
const COFFEE = ["Cafe Coffee & Tea", "Restaurant Coffee & Tea", "COFFEE - TG"]
const FOOD_SET = new Set(FOOD.map((c) => c.toLowerCase()))
const COFFEE_SET = new Set(COFFEE.map((c) => c.toLowerCase()))

/** A food category on any till: Currumbin's names, or another till's by meaning ("MAIN FOOD", "KIDS MEAL", "SIDES ONLY"). Staff meals are not sales. */
export function isFoodCategory(category: string | undefined): boolean {
  const c = (category ?? "").trim().toLowerCase()
  if (!c || /\bstaff\b/.test(c)) return false
  return FOOD_SET.has(c) || /\bfood\b|\bstarters?\b|\bkids? meals?\b|\bsides?\b|\bbrunch\b|\bbreakfast\b|\blunch\b/.test(c)
}
/** A coffee category on any till: Currumbin's names, or another till's ("COFFEE & TEA"). */
export function isCoffeeCategory(category: string | undefined): boolean {
  const c = (category ?? "").trim().toLowerCase()
  return !!c && (COFFEE_SET.has(c) || /\bcoffee\b/.test(c))
}
/** Standalone sides rung up as their own item ("SIDES ONLY" at Burleigh). */
export function isSidesCategory(category: string | undefined): boolean {
  return /\bsides?\b/.test((category ?? "").toLowerCase())
}

export const SIDES_KEY = "sides"
/**
 * Paid add-ons on a dish that are not sides: sauces, spreads, dietary swaps,
 * sizes and packaging. Everything else paid for on top of a dish is a side.
 */
const NEVER_A_SIDE = /^on\b|\bplates?\b|\bsplit|\bsharing\b|gluten|\bg\/?f\b|dairy|\bd\/?f\b|lactose|\bmilk\b|decaf|take ?away|\bno\b|\bswap|\bsub\b|substitut|instead|\bsize\b|\blarge\b|\bregular\b|\bsmall\b|half serve|\bketo\b|surcharge|container|packag|\bbags?\b/i
const SAUCE_WORD = /^(sauces?|hollandaise|aioli|mayo|mayonnaise|kewpie|mustard|dressing|gravy|syrup|jams?|relish|chutney|ketchup|sriracha|pesto|salsa|dips?|drizzle|honey|butter|oil|tahini|tzatziki|bearnaise|béarnaise|chimichurri|harissa|vegemite|nutella|cream|maple|vegan|vegetarian|glaze|jus|spread)$/i
/**
 * True for a paid add-on that is not a side. Dietary swaps, sizes, "no",
 * packaging, a bread choice ("On Sourdough", "On Grain") and a split-plate
 * charge ("Second Plate (splitting meal)") never are. A sauce or spread is judged by its last word, so
 * "Tomato Sauce" and "Peanut Butter" are not sides but "Pesto Chicken",
 * "Garlic Butter Prawns" and "Vegan Sausage" are.
 */
export function isNotASide(name: string | undefined): boolean {
  const n = mergeItemName(name).toLowerCase()
  if (!n || NEVER_A_SIDE.test(n)) return true
  const words = n.replace(/[^a-zÀ-ɏ\s]/g, " ").split(/\s+/).filter(Boolean)
  return SAUCE_WORD.test(words[words.length - 1] ?? "")
}

export const DEFAULT_GROUPS: GroupDef[] = [
  {
    key: "sides",
    label: "Sides",
    blurb: "Add-ons on a dish and standalone sides. Eligible orders are those with a food item.",
    itemNames: [
      "Fries", "Side Fries", "Toast - 2 Slices", "Sourdough Starter",
      "Avocado Side", "Bacon Side", "Brisket Side", "Broccolini Side", "Halloumi Side", "Mushroom Side", "Poached Chicken Side", "Salmon Side",
    ],
    itemCategories: [],
    modifierNames: [
      "Bacon", "Potato Hash", "Avo", "Poached Egg", "Fried egg", "Mushrooms", "Halloumi", "Smoked Salmon", "Poached Chicken",
      "1/2 Scramble", "Full Scramble", "Side Fries", "Sautéed Greens", "Roti", "Side Salad", "Burrata", "Prosciutto",
      "Tomato - Sliced", "Extra Toast", "Sourdough Starter", "Ice Cream", "Brisket", "Broccolini", "Salmon", "Wagyu",
    ],
    baseCategories: FOOD,
    sortOrder: 1,
  },
  {
    key: "coffee_extras",
    label: "Coffee extras",
    blurb: "Extra shots, syrups and cold foam. Alt milks and decaf are not counted (a need, not an upsell).",
    itemNames: [],
    itemCategories: [],
    modifierNames: ["Extra Shot", "Caramel", "Vanilla", "Hazelnut", "Honey", "Maple", "Cold Foam - Creme Brulee", "Cold Foam - Vanilla", "Cold Foam - Dulce de Leche"],
    baseCategories: COFFEE,
    sortOrder: 2,
  },
  {
    key: "pastry_with_coffee",
    label: "Pastry with coffee",
    blurb: "Coffee orders that also took a pastry.",
    itemNames: [],
    itemCategories: ["Pastries", "PASTRIES - TG"],
    modifierNames: [],
    baseCategories: COFFEE,
    channel: "CAFE",
    sortOrder: 3,
  },
  {
    key: "drinks_with_food",
    label: "Drinks with food",
    blurb: "Restaurant food orders: drinks sold per order (coffee, juice, soft, wine, beer, cocktails).",
    itemNames: [],
    itemCategories: ["Restaurant Drinks", "Restaurant Wine & Beer", "Restaurant Cocktails", "Restaurant Coffee & Tea", "Juice Bar", "Cafe Alcohol", "Cafe Coffee & Tea"],
    modifierNames: [],
    baseCategories: ["Restaurant Food", "Restaurant Starters"],
    channel: "RESTAURANT",
    sortOrder: 4,
  },
]

export const ONLINE_ID = "ONLINE"

export interface UpsellRow {
  teamMemberId: string
  staffName: string
  groupKey: string
  eligibleOrders: number
  ordersWith: number
  units: number
  sales: number
  /** What made up `units`: item or add-on name -> how many. */
  breakdown?: Record<string, number>
}
export interface UnassignedModifier { name: string; units: number; sales: number }

/**
 * One order as the sides count saw it, so a manager can hold a bill against
 * the board (1 Jan 2027: a seller's bills showed sides her row did not).
 * `why` is set on anything that looks like a side but was not counted.
 */
export interface TraceLine { name: string; qty: number; counted: number; why?: string; /** The quantity as the till sent it, when it is not a whole number. */ part?: number }
export interface OrderTrace {
  orderId: string
  ticket: string | null
  createdAt: string | null
  closedAt: string | null
  open: boolean
  channel: Channel
  /** Who the sides on this order are counted for. */
  staffId: string
  staffName: string
  /** Who took the payment, when that is someone else. */
  payerId: string | null
  payerName: string | null
  device: string | null
  /** False when nothing on the order is in a food category: none of it counts. */
  eligible: boolean
  units: number
  /** The bill total inc GST, to match a printed bill. */
  total: number
  /** Dishes with their paid add-ons indented under them, in till order. */
  lines: Array<TraceLine & { addOns: TraceLine[] }>
}

export const normName = (s: string | undefined | null) => cleanItemName(s ?? undefined).toLowerCase()
/**
 * How a list name and a till name are compared: the restaurant copy
 * ("Bacon - R"), a trailing full stop, "Add", "+", "Side of", a trailing
 * "Side" and a plural all fall away, the same on both sides. "Extra" stays:
 * a free "Toast" bread choice is not the list's "Extra Toast".
 */
export const matchKey = (s: string | undefined | null) =>
  mergeItemName(s ?? undefined).toLowerCase()
    .replace(/^(\+\s*|add\s+|side of\s+)/, "")
    .replace(/\s+side$/, "")
    .replace(/s$/, "")
    .trim()

const r2 = (n: number) => Math.round(n * 100) / 100

interface ModifierLike { name?: string; quantity?: string; base_price_money?: { amount?: number }; total_price_money?: { amount?: number } }
interface LineLike { name?: string; quantity?: string; catalog_object_id?: string; item_type?: string; total_money?: { amount?: number }; modifiers?: ModifierLike[] }
interface OrderLike extends SquareOrder { source?: { name?: string }; created_by_team_member_id?: string }

export function computeUpsell(
  orders: SquareOrder[],
  payments: SquarePayment[],
  categoryOf: (variationId: string | undefined) => string | undefined,
  nameOf: (teamMemberId: string | undefined) => string | undefined,
  groups: GroupDef[],
  /** Filled with one entry per order for the sides list when given. */
  trace?: OrderTrace[]
): { rows: UpsellRow[]; unassigned: UnassignedModifier[] } {
  const payByOrder = new Map<string, { device?: string; teamMemberId?: string }>()
  for (const p of payments as Array<SquarePayment & { order_id?: string; device_details?: { device_name?: string }; team_member_id?: string }>) {
    if (p.status && p.status !== "COMPLETED") continue
    if (p.order_id && !payByOrder.has(p.order_id)) payByOrder.set(p.order_id, { device: p.device_details?.device_name, teamMemberId: p.team_member_id })
  }
  const sets = groups.map((g) => ({
    g,
    items: new Set(g.itemNames.map(matchKey)),
    cats: new Set(g.itemCategories.map((c) => c.toLowerCase())),
    mods: new Set(g.modifierNames.map(matchKey)),
    base: new Set(g.baseCategories.map((c) => c.toLowerCase())),
    // A base written in Currumbin's names also takes another till's food / coffee categories.
    // Only a base of all Currumbin food (or coffee): drinks with food stays restaurant food only.
    foodBase: FOOD.every((f) => g.baseCategories.some((c) => c.toLowerCase() === f.toLowerCase())),
    coffeeBase: COFFEE.every((f) => g.baseCategories.some((c) => c.toLowerCase() === f.toLowerCase())),
    sides: g.key === SIDES_KEY,
  }))
  const allMods = new Set(sets.flatMap((s) => [...s.mods]))
  const sidesOn = sets.some((s) => s.sides)
  const priceOf = (m: ModifierLike) => cents(m.base_price_money ?? m.total_price_money).toNumber()
  const paidSide = (m: ModifierLike) => priceOf(m) > 0 && !isNotASide(m.name)
  const inBase = (s: (typeof sets)[number], c: string) =>
    s.base.has(c) || (s.foodBase && !FOOD_SET.has(c) && isFoodCategory(c)) || (s.coffeeBase && !COFFEE_SET.has(c) && isCoffeeCategory(c))

  const acc = new Map<string, UpsellRow>()
  const unassigned = new Map<string, UnassignedModifier>()
  const seen = new Set<string>()

  for (const raw of orders) {
    if (seen.has(raw.id)) continue
    seen.add(raw.id)
    const o = raw as OrderLike
    if (!(o.state === "COMPLETED" || o.state === "OPEN" || isPaidOrder(o))) continue
    const lines = (o.line_items ?? []) as LineLike[]
    if (!lines.length) continue
    const pay = payByOrder.get(o.id)
    const channel: Channel = channelForDevice(pay?.device, o.source?.name)
    const staffId = channel === "ONLINE" ? ONLINE_ID : (o.created_by_team_member_id ?? pay?.teamMemberId ?? ONLINE_ID)
    const staffName = staffId === ONLINE_ID ? "Bopple / no staff member" : (nameOf(staffId) ?? "Team member")
    const lineCats = lines.map((l) => (categoryOf(l.catalog_object_id) ?? "").toLowerCase())

    for (const s of sets) {
      if (s.g.channel && s.g.channel !== channel && staffId !== ONLINE_ID) continue
      if (s.g.channel && staffId === ONLINE_ID) continue
      const eligible = s.base.size === 0 || lineCats.some((c) => inBase(s, c))
      const tr: OrderTrace | null = trace && s.sides ? {
        orderId: o.id, ticket: o.ticket_name ?? null, createdAt: o.created_at ?? null, closedAt: o.closed_at ?? null, open: o.state === "OPEN",
        channel, staffId, staffName,
        payerId: pay?.teamMemberId && pay.teamMemberId !== staffId ? pay.teamMemberId : null,
        payerName: pay?.teamMemberId && pay.teamMemberId !== staffId ? (nameOf(pay.teamMemberId) ?? "Team member") : null,
        device: pay?.device ?? null, eligible, units: 0, total: cents(o.total_money).toNumber(), lines: [],
      } : null
      if (tr) {
        trace!.push(tr)
        // Not eligible: still list what was rung, so the reason can be read off the bill.
        if (!eligible) {
          lines.forEach((li) => {
            if (li.item_type && li.item_type !== "ITEM") return
            const qty = lineQuantity(li.quantity)
            tr.lines.push({
              name: mergeItemName(li.name) || "Item", qty: r2(qty), counted: 0, why: s.items.has(matchKey(li.name)) ? "no food dish on this order" : undefined,
              addOns: (li.modifiers ?? []).filter((m) => priceOf(m) > 0 || s.mods.has(matchKey(m.name))).map((m) => ({ name: mergeItemName(m.name) || "Add-on", qty: r2(modifierUnits(m, qty)), counted: 0, why: "no food dish on this order" })),
            })
          })
        }
      }
      if (!eligible) continue
      let units = 0, sales = 0
      const sold = new Map<string, number>()
      const note = (name: string | undefined, n: number) => { const k = mergeItemName(name) || "Other"; sold.set(k, (sold.get(k) ?? 0) + n) }
      lines.forEach((li, i) => {
        if (li.item_type && li.item_type !== "ITEM") return
        const qty = lineQuantity(li.quantity)
        const isItem = s.items.has(matchKey(li.name)) || (lineCats[i] && s.cats.has(lineCats[i])) || (s.sides && isSidesCategory(lineCats[i]))
        if (isItem) {
          units += qty
          sales += cents(li.total_money).toNumber()
          if (qty > 0) note(li.name, qty)
        }
        const tl = tr ? { name: mergeItemName(li.name) || "Item", qty: r2(qty), counted: isItem ? r2(qty) : 0, addOns: [] as TraceLine[], ...(Number.isInteger(qty) ? {} : { part: qty }) } : null
        if (tr && tl) tr.lines.push(tl)
        // A paid topping on a side ("Fries" + truffle salt) is still one side.
        const onDish = s.sides && isFoodCategory(lineCats[i]) && !isSidesCategory(lineCats[i])
        for (const m of li.modifiers ?? []) {
          if (!s.mods.has(matchKey(m.name)) && !(onDish && paidSide(m))) {
            // A paid add-on that did not count: say why (free choices are not listed).
            if (tl && priceOf(m) > 0) tl.addOns.push({
              name: mergeItemName(m.name) || "Add-on", qty: r2(modifierUnits(m, qty)), counted: 0,
              why: isNotASide(m.name) ? "a sauce, swap or size, not a side" : "on an item that is not a food dish",
            })
            continue
          }
          const mq = modifierUnits(m, qty)
          if (tl) tl.addOns.push({ name: mergeItemName(m.name) || "Add-on", qty: r2(mq), counted: r2(mq) })
          units += mq
          note(m.name, mq)
          sales += m.total_price_money ? cents(m.total_price_money).toNumber() : cents(m.base_price_money).toNumber() * mq
        }
      })
      if (tr) tr.units = r2(units)
      const k = `${staffId}|${s.g.key}`
      const row = acc.get(k) ?? { teamMemberId: staffId, staffName, groupKey: s.g.key, eligibleOrders: 0, ordersWith: 0, units: 0, sales: 0, breakdown: {} }
      row.eligibleOrders++
      if (units > 0) row.ordersWith++
      row.units += units
      row.sales += sales
      const bd = (row.breakdown ??= {})
      for (const [name, n] of sold) bd[name] = (bd[name] ?? 0) + n
      acc.set(k, row)
    }

    // Paid add-ons on food that no group counts: suggestions for the Sides list.
    lines.forEach((li, i) => {
      if (!isFoodCategory(lineCats[i])) return
      const qty = lineQuantity(li.quantity)
      for (const m of li.modifiers ?? []) {
        const price = m.total_price_money ? cents(m.total_price_money).toNumber() : cents(m.base_price_money).toNumber()
        if (price < 2 || allMods.has(matchKey(m.name)) || (sidesOn && paidSide(m))) continue
        const name = cleanItemName(m.name)
        const u = unassigned.get(name) ?? { name, units: 0, sales: 0 }
        u.units += modifierUnits(m, qty)
        u.sales += price
        unassigned.set(name, u)
      }
    })
  }

  // Part quantities (split bills) are added up first and only then made whole.
  const whole = (r: UpsellRow): UpsellRow => {
    const breakdown = Object.fromEntries(Object.entries(r.breakdown ?? {}).map(([k, v]) => [k, wholeUnits(v)] as const).filter(([, v]) => v > 0))
    return { ...r, units: wholeUnits(r.units), sales: r2(r.sales), breakdown }
  }
  return {
    rows: [...acc.values()].map(whole),
    unassigned: [...unassigned.values()].map((u) => ({ ...u, units: wholeUnits(u.units), sales: r2(u.sales) })).filter((u) => u.units > 0).sort((a, b) => b.units - a.units),
  }
}

// ─── Leaderboards ───────────────────────────────────────────────────────────

export type Metric = "UNITS" | "ATTACH" | "SALES" | "PER_HOUR"

export interface BoardRow {
  teamMemberId: string
  staffName: string
  eligibleOrders: number
  ordersWith: number
  units: number
  sales: number
  attachPct: number | null
  per100: number | null
  rank: number | null
  /** Hours worked in the period (timesheets), when the board is scored per hour. */
  hours?: number | null
  perHour?: number | null
}

/** Attach-rate rankings ignore anyone with fewer eligible orders than this. */
export const MIN_ORDERS_FOR_ATTACH = 10

export function sumRows(rows: Array<Omit<UpsellRow, "groupKey">>): Map<string, Omit<UpsellRow, "groupKey">> {
  const by = new Map<string, Omit<UpsellRow, "groupKey">>()
  for (const r of rows) {
    const a = by.get(r.teamMemberId) ?? { teamMemberId: r.teamMemberId, staffName: r.staffName, eligibleOrders: 0, ordersWith: 0, units: 0, sales: 0 }
    a.eligibleOrders += r.eligibleOrders; a.ordersWith += r.ordersWith; a.units += r.units; a.sales += r.sales
    a.staffName = r.staffName || a.staffName
    by.set(r.teamMemberId, a)
  }
  return by
}

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null)

export function leaderboard(rows: Array<Omit<UpsellRow, "groupKey">>, metric: Metric): { board: BoardRow[]; team: BoardRow } {
  const by = sumRows(rows)
  const all = [...by.values()]
  const mk = (r: Omit<UpsellRow, "groupKey">): BoardRow => ({
    ...r, sales: Math.round(r.sales * 100) / 100,
    attachPct: pct(r.ordersWith, r.eligibleOrders),
    per100: r.eligibleOrders > 0 ? Math.round((r.units / r.eligibleOrders) * 1000) / 10 : null,
    rank: null,
  })
  const people = all.filter((r) => r.teamMemberId !== ONLINE_ID).map(mk)
  const score = (r: BoardRow) => (metric === "UNITS" || metric === "PER_HOUR" ? r.units : metric === "SALES" ? r.sales : r.eligibleOrders >= MIN_ORDERS_FOR_ATTACH ? (r.attachPct ?? -1) : -1)
  people.sort((a, b) => score(b) - score(a) || b.units - a.units || a.staffName.localeCompare(b.staffName))
  let rank = 0
  for (const p of people) { if (score(p) > 0 || (metric !== "ATTACH" && score(p) === 0 && p.units > 0)) { rank++; p.rank = rank } }
  const t = all.reduce((s, r) => ({ ...s, eligibleOrders: s.eligibleOrders + r.eligibleOrders, ordersWith: s.ordersWith + r.ordersWith, units: s.units + r.units, sales: s.sales + r.sales }),
    { teamMemberId: "TEAM", staffName: "Whole team", eligibleOrders: 0, ordersWith: 0, units: 0, sales: 0 })
  return { board: people, team: mk(t) }
}

// ─── Per hour worked ────────────────────────────────────────────────────────

/** Weekly per-hour rankings ignore anyone under this many hours in the period. */
export const MIN_HOURS_FOR_PER_HOUR = 8

const tokens = (name: string) => name.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean)

/**
 * Match Square team-member names to timesheet names. Timesheets are looser
 * ("Matthew", "Anastasia Iacovou", "hannah susman") than Square ("Matthew
 * Scott", "Ana Iacovou"). Order: exact, same surname + first names that share
 * a 3-letter start, then a first-name-only timesheet name when exactly one
 * unmatched Square person has that first name. Ambiguity gives no match
 * rather than someone else's hours.
 */
export function matchHours(squareNames: string[], hoursByTimesheetName: Map<string, number>): Map<string, number> {
  const out = new Map<string, number>()
  for (const [name, sheetNames] of matchNames(squareNames, [...hoursByTimesheetName.keys()]))
    out.set(name, sheetNames.reduce((t, n) => t + (hoursByTimesheetName.get(n) ?? 0), 0))
  return out
}

/** Which Shifts name(s) each Square name is, by the rules above; no entry when unsure. */
export function matchNames(squareNames: string[], sheetNames: string[]): Map<string, string[]> {
  const out = new Map<string, string[]>()
  const sheet = sheetNames.map((name) => ({ name, t: tokens(name), used: false }))
  const people = squareNames.map((name) => ({ name, t: tokens(name) }))
  const take = (p: { name: string }, s: { name: string; used: boolean }) => { out.set(p.name, [...(out.get(p.name) ?? []), s.name]); s.used = true }

  for (const p of people) for (const s of sheet) if (!s.used && s.t.join(" ") === p.t.join(" ")) take(p, s)
  for (const p of people) {
    if (out.has(p.name) || p.t.length < 2) continue
    const hits = sheet.filter((s) => !s.used && s.t.length >= 2 && s.t[s.t.length - 1] === p.t[p.t.length - 1] && (s.t[0].startsWith(p.t[0].slice(0, 3)) || p.t[0].startsWith(s.t[0].slice(0, 3))))
    if (hits.length === 1) take(p, hits[0])
  }
  // Same surname and a given name that starts the same way, anywhere in the
  // name ("Kat Rowe" on Square is "Anna Katerina Rowe" in Shifts), when
  // only one person on each side fits.
  const surname = (t: string[]) => t[t.length - 1]
  const given = (t: string[]) => t.slice(0, -1)
  const near = (a: string[], b: string[]) => given(a).some((x) => given(b).some((y) => x.slice(0, 2) === y.slice(0, 2)))
  for (const p of people) {
    if (out.has(p.name) || p.t.length < 2) continue
    const hits = sheet.filter((s) => !s.used && s.t.length >= 2 && surname(s.t) === surname(p.t) && near(p.t, s.t))
    const rivals = people.filter((q) => !out.has(q.name) && q.t.length >= 2 && surname(q.t) === surname(p.t) && hits.some((s) => near(q.t, s.t)))
    if (hits.length === 1 && rivals.length === 1) take(p, hits[0])
  }
  // Same first name and a surname one or two letters off: a typo on one
  // side ("Lena Varkis" on Square, "Lena Vakiris" in Shifts).
  const typo = (a: string, b: string) => a[0] === b[0] && letterDiff(a, b) <= 2
  for (const p of people) {
    if (out.has(p.name) || p.t.length < 2) continue
    const hits = sheet.filter((s) => !s.used && s.t.length >= 2 && s.t[0] === p.t[0] && typo(surname(s.t), surname(p.t)))
    const rivals = people.filter((q) => !out.has(q.name) && q.t.length >= 2 && q.t[0] === p.t[0] && hits.some((s) => typo(surname(s.t), surname(q.t))))
    if (hits.length === 1 && rivals.length === 1) take(p, hits[0])
  }
  for (const s of sheet) {
    if (s.used || s.t.length !== 1) continue
    const hits = people.filter((p) => !out.has(p.name) && p.t[0] === s.t[0])
    if (hits.length === 1) take(hits[0], s)
  }
  return out
}

/** Letters in one word and not the other, counting repeats: "berkis" and "bekiris" differ by one, "madden" and "mason" by five. */
function letterDiff(a: string, b: string): number {
  const n = new Map<string, number>()
  for (const c of a) n.set(c, (n.get(c) ?? 0) + 1)
  for (const c of b) n.set(c, (n.get(c) ?? 0) - 1)
  return [...n.values()].reduce((t, v) => t + Math.abs(v), 0)
}

/** Attach hours to a board and re-rank it by units per hour worked. */
export function perHourBoard(board: BoardRow[], hoursByStaffName: Map<string, number>, minHours = MIN_HOURS_FOR_PER_HOUR): BoardRow[] {
  const rows = board.map((r) => {
    const hours = hoursByStaffName.get(r.staffName) ?? null
    const perHour = hours && hours > 0 ? Math.round((r.units / hours) * 100) / 100 : null
    return { ...r, hours: hours === null ? null : Math.round(hours * 10) / 10, perHour, rank: null as number | null }
  })
  const score = (r: BoardRow) => (r.perHour !== null && r.perHour !== undefined && (r.hours ?? 0) >= minHours ? r.perHour : -1)
  rows.sort((a, b) => score(b) - score(a) || b.units - a.units || a.staffName.localeCompare(b.staffName))
  let rank = 0
  for (const r of rows) if (score(r) > 0) r.rank = ++rank
  return rows
}
