/**
 * Pastry Orders printouts (Shawna, 2 Dec 2026): four clean A4 pages staff
 * pick from the Print menu. Pure rules only, unit tested in print.test.ts;
 * the page is src/app/kitchen/pastry/orders/print/page.tsx.
 *
 * Every printout leaves out cancelled and refunded orders (staff marked),
 * pending orders nobody has confirmed, and lines the customer cancelled by
 * email. Not collected stays in: it was
 * still made.
 */

import {
  PASTRY_VENUES,
  addDays,
  cakeLabel,
  counted,
  groupCards,
  isCake,
  isHiddenItem,
  plain,
  toMake,
  validDay,
  type MakeColumn,
  type PastryCard,
  type PastryLine,
  everyVenue,
  type VenueFilter,
} from "./shared"
import type { ItemMerge } from "./item-names"

export const PRINT_KINDS = [
  { key: "prep", title: "Daily prep list", sub: "Item totals per venue for the day, biggest first, then the orders by pickup time." },
  { key: "cakes", title: "Cake list", sub: "Celebration cakes for the next 7 days, or one day: size, flavour, message, pickup." },
  { key: "slips", title: "Order slips", sub: "One slip per order to cut out and tape to the box. Several to a page." },
  { key: "pickups", title: "Pickup sheet", sub: "The day's pickups in time order, with a tick box and initials for FOH." },
] as const

export type PrintKind = (typeof PRINT_KINDS)[number]["key"]

export interface PrintRequest {
  kind: PrintKind
  /** First day, yyyy-mm-dd (Brisbane). */
  day: string
  venue: VenueFilter
  /** Cake list only: the 7 days from `day`, not just `day`. */
  week: boolean
}

export function isPrintKind(v: unknown): v is PrintKind {
  return PRINT_KINDS.some((k) => k.key === v)
}

const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? "") : (v ?? ""))

/** The page's query string, cleaned. Anything odd falls back to today, both venues, the prep list. */
export function parsePrintRequest(sp: Record<string, string | string[] | undefined>, today: string): PrintRequest {
  const kind = one(sp.kind)
  const venue = one(sp.venue)
  return {
    kind: isPrintKind(kind) ? kind : "prep",
    day: validDay(one(sp.day)) || today,
    venue: venue === "Burleigh" || venue === "Currumbin" || venue === "All" ? venue : "Both",
    week: one(sp.range) !== "day",
  }
}

/** The link the Print menu opens. */
export function printHref(req: PrintRequest): string {
  const q = new URLSearchParams({ kind: req.kind, day: req.day, venue: req.venue })
  if (req.kind === "cakes") q.set("range", req.week ? "week" : "day")
  return `/kitchen/pastry/orders/print?${q.toString()}`
}

/** The days a printout reads: one, or seven for the cake list's week. */
export function printDays(req: PrintRequest): { from: string; to: string } {
  return { from: req.day, to: req.kind === "cakes" && req.week ? addDays(req.day, 6) : req.day }
}

/** Live order cards only: no cancelled, refunded or pending (not confirmed) orders, no customer-cancelled lines, no gift cards. */
export function liveCards(lines: PastryLine[]): PastryCard[] {
  return groupCards(lines.filter((l) => l.status !== "cancelled" && !isHiddenItem(l.item))).filter(counted)
}

const venueOk = (c: PastryCard, venue: VenueFilter) => everyVenue(venue) || c.venue === venue

/** An order whose pickup place the scan could not read. It shows on every venue's printout so nobody misses it. */
export const isVenueUnset = (c: PastryCard) => !PASTRY_VENUES.includes(c.venue as (typeof PASTRY_VENUES)[number])

/**
 * One day's orders for the venue(s), in pickup time order (no time last, so
 * timed pickups lead). Orders with no venue are included for either venue
 * unless `unset` is false.
 */
export function dayOrders(cards: PastryCard[], day: string, venue: VenueFilter, unset = true): PastryCard[] {
  return cards
    .filter((c) => c.date === day && (venueOk(c, venue) || (unset && isVenueUnset(c))))
    .sort(
      (a, b) =>
        Number(!a.time) - Number(!b.time) ||
        a.time.localeCompare(b.time) ||
        a.customer.localeCompare(b.customer) ||
        a.order.localeCompare(b.order)
    )
}

export interface PrepPrint {
  columns: MakeColumn[]
  orders: PastryCard[]
}

export function prepPrint(cards: PastryCard[], day: string, venue: VenueFilter, merges: readonly ItemMerge[] = []): PrepPrint {
  const orders = dayOrders(cards, day, venue)
  return { columns: toMake(orders, venue, merges), orders }
}

/** A size in a cake item: "6in", "8 inch", 10", tiered "6+8 inch", "6 & 8 inch", "6 and 8 inch". */
const SIZE_RE = /(\d+(?:\.\d+)?(?:\s*(?:\+|&|and)\s*\d+(?:\.\d+)?)?)\s*(?:-?\s*inch(?:es)?\b|in\b|")/i

/**
 * "6in", "8 inch", 10" to "6 inch"; tiered sizes read "6+8 inch", whether
 * written "6+8 inch", "6 & 8 inch" or "6in/8in". Empty when the item names no size.
 */
export function cakeSize(item: string): string {
  const sizes = [...item.matchAll(new RegExp(SIZE_RE.source, "gi"))].map((m) => m[1].replace(/\s*(?:\+|&|and)\s*/i, "+").replace(/\s+/g, ""))
  return sizes.length ? `${[...new Set(sizes)].join("+")} inch` : ""
}

/** What is left of a cake item once "Celebration cake" and the size are gone: the flavour. */
export function cakeFlavour(item: string): string {
  const rest = cakeLabel(plain(item, 200))
    .replace(new RegExp(SIZE_RE.source, "gi"), " ")
    .replace(/\s*\/\s*/g, ", ")
    .replace(/\s+/g, " ")
    .replace(/(?:\s*,\s*)+,/g, ",")
    .replace(/^[\s,:;-]+|[\s,:;-]+$/g, "")
    .replace(/\s+-\s+/g, ", ")
  return rest === "Celebration cake" ? "" : rest
}

/**
 * Words that mean "this is what goes on the cake". A bare "message" or
 * "writing" counts only at the start of the notes or of a sentence, so
 * "Customer left a message: running late" is not a cake message.
 */
const MESSAGE_WORDS =
  /(?:\b(?:cake message|message (?:on|for) (?:the )?cake|writing (?:on|for) (?:the )?cake)\b|(?:^|[.;!?\n]\s*)(?:message|writing)\b)/.source
/**
 * The words in quotes after the keyword. Double or curly double quotes hold
 * anything; single quotes end only at a quote that is not inside a word, so
 * "Mother's" or "Jack's" never cuts it short.
 */
const MESSAGE_QUOTED = new RegExp(
  MESSAGE_WORDS + /\s*(?:to say|reads|says|of)?\s*[:=,]?\s*(?:["“]([^"”\n]+)["”]|['‘](.+?)['’](?!\w))/.source,
  "i"
)
/** Or the rest of the sentence after a colon ("Cake message: Happy 30th Sam."). */
const MESSAGE_COLON = new RegExp(MESSAGE_WORDS + /\s*[:=]\s*([^.;\n]+)/.source, "i")

/**
 * The writing on the cake, when the notes say it: "Cake message: Happy 30th
 * Sam", "Message on cake 'Congrats'", "Writing: ...". Empty when none, so
 * "she messaged us" never reads as a message.
 */
export function cakeMessage(notes: string): string {
  const q = notes.match(MESSAGE_QUOTED)
  if (q) return (q[1] ?? q[2]).trim()
  const c = notes.match(MESSAGE_COLON)
  return c ? c[1].trim() : ""
}

/** A card's notes as one text, each its own sentence, so "Message:" in the second note still reads. */
const joinNotes = (notes: string[]) => notes.map((n) => n.replace(/[.\s]+$/, "")).join(". ")

export interface CakeRow {
  key: string
  /** yyyy-mm-dd, or "" when the order has no pickup day yet. */
  day: string
  time: string
  customer: string
  order: string
  venue: string
  qty: number
  size: string
  flavour: string
  message: string
  notes: string
  flag: string
}

/**
 * Celebration cakes in the days asked for, one row per cake line, by day then
 * time. Cakes with no pickup day yet are listed apart (`undated`) so nobody
 * forgets them.
 */
export function cakePrint(cards: PastryCard[], req: PrintRequest): { rows: CakeRow[]; undated: CakeRow[] } {
  const { from, to } = printDays(req)
  const rows: CakeRow[] = []
  const undated: CakeRow[] = []
  for (const c of cards) {
    if (!c.cake || !(venueOk(c, req.venue) || isVenueUnset(c))) continue
    const inRange = !!c.date && c.date >= from && c.date <= to
    if (!inRange && c.date) continue
    const notes = joinNotes(c.notes)
    for (const l of c.lines) {
      if (!isCake(l.item)) continue
      const row: CakeRow = {
        key: l.id,
        day: c.date,
        time: l.time || c.time,
        customer: c.customer,
        order: c.order,
        venue: c.venue,
        qty: Number(l.qty) || 1,
        size: cakeSize(l.item),
        flavour: cakeFlavour(l.item),
        message: cakeMessage(plain(l.notes) || notes),
        notes: plain(l.notes) || notes,
        flag: c.flags.join(" "),
      }
      ;(inRange ? rows : undated).push(row)
    }
  }
  const order = (a: CakeRow, b: CakeRow) =>
    a.day.localeCompare(b.day) || Number(!a.time) - Number(!b.time) || a.time.localeCompare(b.time) || a.customer.localeCompare(b.customer)
  return { rows: rows.sort(order), undated: undated.sort(order) }
}

/**
 * How the order was paid, for the pickup sheet. Website orders are paid at
 * checkout; anything else shows what staff recorded, or asks the counter to
 * check.
 */
export function paymentLabel(l: Pick<PastryLine, "source" | "payment">): string {
  if (l.payment) return l.payment
  if (l.source === "Squarespace") return "Paid online"
  return "Check payment"
}

/** The whole card's payment: the first line that says something, else the first line's default. */
export function cardPayment(c: PastryCard): string {
  const said = c.lines.find((l) => l.payment)
  return paymentLabel(said ?? c.lines[0])
}

/** Every cake message on the card, for its slip. */
export function cardCakeMessages(c: PastryCard): string[] {
  return [...new Set(c.lines.filter((l) => isCake(l.item)).map((l) => cakeMessage(plain(l.notes) || joinNotes(c.notes))).filter(Boolean))]
}

/** "Burleigh and Currumbin", "All venues, one total" or the one venue. */
export function venueWords(venue: VenueFilter): string {
  return venue === "All" ? "All venues, one total" : venue === "Both" ? PASTRY_VENUES.join(" and ") : venue
}
