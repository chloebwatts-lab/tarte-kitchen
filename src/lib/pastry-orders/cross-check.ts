/**
 * Cake orders to Pastry Orders cross-check (Shawna, 4 Dec 2026).
 *
 * The two lists read the same Squarespace order emails on their own: Cake
 * orders through the app's import (src/lib/cakes/import.ts), Pastry Orders
 * through Shawna's inbox scan. Nothing compared them, so an order the scan
 * missed (02964) or read differently (03027 with no date, 03030 at 7am not
 * 9am) only showed up in one list. Her ask: "they should just be in there as
 * flagged orders to check anyway".
 *
 * Every upcoming Cake order is looked for in Pastry Orders:
 *  - not there at all six hours after it was ordered (the scan has had its
 *    turn): it is added as a flagged line to check;
 *  - there, but on a different day, at a different venue, or more than an
 *    hour apart (half-hour gaps between the two readers are common and not
 *    worth a flag): that line gets a flag saying what Cake orders read, so
 *    someone checks which is right.
 * A flag someone has already resolved is left alone, a line is never
 * deleted, and staff fields are never touched. Pure rules only; the database
 * side is cross-check-run.ts.
 */

import { brisbaneDay, brisbaneIso, niceTime, shortDay, type PastryLine } from "./shared"

/** Who the activity log says did it. */
export const CHECK_BY = "Cake orders check"

/** A missing order is added only once it is this old, so the inbox scan gets it first. */
export const ADD_AFTER_HOURS = 6

/** Pickup times this far apart or less are the same pickup (the two readers often differ by half an hour). */
export const TIME_SLACK_MIN = 60

export type CakeVenueCode = "BURLEIGH" | "BEACH_HOUSE" | "TEA_GARDEN" | "BOTH"

/** The CakeOrder fields the check reads (dates as "YYYY-MM-DD" Brisbane days). */
export interface CakeIn {
  id: string
  venue: CakeVenueCode
  pickupDate: string | null
  pickupTime: string | null
  customerName: string
  customerEmail: string | null
  customerPhone: string | null
  product: string
  details: string | null
  quantity: number
  message: string | null
  dietary: string | null
  notes: string | null
  paid: boolean
  source: "WEBSITE" | "STAFF"
  orderRef: string | null
  sourceRef: string | null
  checkNote: string | null
  status: "NEW" | "SEEN" | "READY" | "COLLECTED" | "CANCELLED"
  /** When the customer ordered (ISO). */
  orderedAt: string
}

export type CheckAction =
  | { kind: "add"; line: PastryLine; cakeId: string; detail: string }
  | { kind: "flag"; id: string; order: string; customer: string; flag: string; flagKind: string; cakeId: string; detail: string }

/** Pastry Orders venue words. Tea Garden and "both" have none there. */
export function pastryVenue(v: CakeVenueCode): string {
  return v === "BURLEIGH" ? "Burleigh" : v === "BEACH_HOUSE" ? "Currumbin" : ""
}

const VENUE_WORD: Record<CakeVenueCode, string> = {
  BURLEIGH: "Burleigh",
  BEACH_HOUSE: "Currumbin",
  TEA_GARDEN: "Tea Garden",
  BOTH: "",
}

const ID_RE = /^[A-Za-z0-9_\-.~:@+]{1,200}$/
const norm = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, " ")
const noDash = (s: string): string => s.replace(/\s*[\u2013\u2014]\s*/g, ", ")

/** The Pastry Orders id for a line added from a Cake order. */
export function lineIdFor(c: Pick<CakeIn, "id" | "sourceRef">): string {
  return c.sourceRef && ID_RE.test(c.sourceRef) ? c.sourceRef : `CO-${c.id}`
}

/** Order number on the card: the website order number, or one made from the Cake order id. */
export function orderNoFor(c: Pick<CakeIn, "id" | "orderRef">): string {
  const ref = (c.orderRef ?? "").trim()
  return ref && ID_RE.test(ref) ? ref : `CO-${c.id.slice(-6).toUpperCase()}`
}

/**
 * "Tarte Signature Celebration Cake" + "Raspberries / 6 Inch / Raspberries & Cream"
 * to "Celebration cake Raspberries 6 Inch Raspberries & Cream", so Pastry
 * Orders counts it as a cake and the cake list reads its size. Anything else
 * reads "Cherry Pie, Baked".
 */
export function itemFor(product: string, details: string | null): string {
  const d = noDash((details ?? "").replace(/\s*\/\s*/g, " ").replace(/\s+/g, " ").trim())
  if (/celebration cake/i.test(product)) return `Celebration cake ${d}`.trim()
  const p = noDash(product.trim())
  return d ? `${p}, ${d}` : p
}

/** "Thu 24 Dec, 9am, Currumbin" (whatever Cake orders has). */
export function cakeReading(c: Pick<CakeIn, "pickupDate" | "pickupTime" | "venue">): string {
  return [c.pickupDate ? shortDay(c.pickupDate) : "no date", c.pickupTime ? niceTime(c.pickupTime) : "", VENUE_WORD[c.venue]].filter(Boolean).join(", ")
}

/** Upcoming and still to make: not cancelled or collected, pickup today or later, or no date yet. */
export function isUpcoming(c: Pick<CakeIn, "status" | "pickupDate">, today: string): boolean {
  return c.status !== "CANCELLED" && c.status !== "COLLECTED" && (!c.pickupDate || c.pickupDate >= today)
}

/** The Pastry Orders lines that stand for this Cake order (empty = not there). */
export function linesFor(c: CakeIn, lines: readonly PastryLine[]): PastryLine[] {
  const ids = new Set([lineIdFor(c), `CO-${c.id}`])
  const ref = (c.orderRef ?? "").trim()
  return lines.filter(
    (l) =>
      ids.has(l.id) ||
      (ref ? l.order === ref : norm(l.customer) === norm(c.customerName) && l.date === (c.pickupDate ?? ""))
  )
}

function addedLine(c: CakeIn, nowIso: string): PastryLine {
  const website = c.source === "WEBSITE"
  const notes = [
    c.message ? `Message: "${noDash(c.message)}"` : "",
    c.dietary ? `Dietary: ${noDash(c.dietary)}` : "",
    c.notes ? noDash(c.notes) : "",
  ]
    .filter(Boolean)
    .join("\n")
  const flag = [
    website
      ? "Not in Pastry Orders from the inbox: added from the old Cake orders list. Check the website order before making it."
      : "Added by hand in the old Cake orders list and not in Pastry Orders: added from there. Check it before making it.",
    c.checkNote ? noDash(c.checkNote) : "",
    c.venue === "TEA_GARDEN" || c.venue === "BOTH" ? `Cake orders has the pickup place as ${VENUE_WORD[c.venue] || "both venues"}.` : "",
  ]
    .filter(Boolean)
    .join(" ")
  return {
    id: lineIdFor(c),
    order: orderNoFor(c),
    customer: c.customerName.trim().slice(0, 160),
    venue: pastryVenue(c.venue),
    date: c.pickupDate ?? "",
    time: c.pickupTime ?? "",
    item: itemFor(c.product, c.details).slice(0, 400),
    qty: c.quantity > 0 ? c.quantity : 1,
    price: 0,
    contact: [c.customerEmail, c.customerPhone].filter(Boolean).join(", ").slice(0, 300),
    notes: notes.slice(0, 2000),
    flag: flag.slice(0, 600),
    flagKind: "check",
    status: "active",
    // Website rows read as online orders; hand-entered ones as staff orders,
    // which the inbox scan never overwrites.
    source: website ? "Squarespace" : "Manual",
    channel: website ? "" : "In store",
    payment: website ? "" : c.paid ? "Paid" : "",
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
    updatedAt: nowIso,
  }
}

/** The sentence a mismatch flag carries, so the check can tell it already said it. */
export function mismatchSentence(c: Pick<CakeIn, "pickupDate" | "pickupTime" | "venue">): string {
  return `The old Cake orders list has ${cakeReading(c)}. Check which is right.`
}

const minutes = (t: string): number | null => {
  const m = t.match(/^(\d{1,2}):(\d{2})$/)
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

/** Two "HH:MM" pickup times more than TIME_SLACK_MIN apart. Unreadable or missing never counts. */
export function timesClash(a: string | null, b: string | null): boolean {
  const x = minutes(a ?? "")
  const y = minutes(b ?? "")
  return x !== null && y !== null && Math.abs(x - y) > TIME_SLACK_MIN
}

/** What differs between a Cake order and its Pastry Orders line, in words (empty = nothing). */
export function differences(c: Pick<CakeIn, "pickupDate" | "pickupTime" | "venue">, l: Pick<PastryLine, "date" | "time" | "venue">): string[] {
  const out: string[] = []
  if (c.pickupDate && l.date !== c.pickupDate) out.push("day")
  if (timesClash(c.pickupTime, l.time)) out.push("time")
  const v = pastryVenue(c.venue)
  if (v && l.venue && l.venue !== v) out.push("venue")
  return out
}

/**
 * What to do so every upcoming Cake order is in Pastry Orders, flagged when
 * it needs a look. Lines are worked on in order, so two Cake rows of one
 * order never flag the same line twice.
 */
export function crossCheck(cakes: readonly CakeIn[], lines: readonly PastryLine[], now: Date): CheckAction[] {
  const today = brisbaneDay(now)
  const nowIso = brisbaneIso(now)
  const work = lines.map((l) => ({ ...l }))
  const actions: CheckAction[] = []
  const upcoming = cakes
    .filter((c) => isUpcoming(c, today))
    .sort((a, b) => (a.sourceRef ?? a.id).localeCompare(b.sourceRef ?? b.id, "en", { numeric: true }))
  for (const c of upcoming) {
    // Missing is judged on what Pastry Orders held before this run, so every
    // item of a missing order comes across, not just the first.
    if (!linesFor(c, lines).length) {
      const age = now.getTime() - Date.parse(c.orderedAt)
      if (!(age >= ADD_AFTER_HOURS * 3_600_000)) continue
      const line = addedLine(c, nowIso)
      // Another Cake row of the same order may already have this id (two rows, one sourceRef).
      if (work.some((l) => l.id === line.id)) line.id = `CO-${c.id}`
      if (work.some((l) => l.id === line.id)) continue
      work.push(line)
      actions.push({ kind: "add", line, cakeId: c.id, detail: `Added from Cake orders: ${line.qty}x ${line.item}, ${cakeReading(c)}` })
      continue
    }
    // Staff cancelled or refunded it, or the customer cancelled: their call stands.
    const live = linesFor(c, work).filter((l) => !l.staffStatus && l.status !== "cancelled")
    if (!live.length) continue
    // The same-day line first: one website order can hold items for different
    // days, and the two readers do not always number the items alike.
    const sameDay = (l: PastryLine) => !!c.pickupDate && l.date === c.pickupDate
    const target =
      live.find((l) => l.id === lineIdFor(c) && sameDay(l)) ?? live.find(sameDay) ?? live.find((l) => l.id === lineIdFor(c)) ?? live[0]
    if (target.flagResolved) continue
    const diff = differences(c, target)
    if (!diff.length) continue
    const sentence = mismatchSentence(c)
    if (target.flag.includes(sentence)) continue
    // Trim the old text, not our sentence, so a long flag still ends with it and the next run sees it.
    const flag = [target.flag.slice(0, Math.max(0, 600 - sentence.length - 1)).trimEnd(), sentence].filter(Boolean).join(" ")
    const flagKind = target.flagKind || (diff.includes("day") ? "date" : diff.includes("venue") ? "venue" : "check")
    target.flag = flag
    target.flagKind = flagKind
    actions.push({
      kind: "flag",
      id: target.id,
      order: target.order,
      customer: target.customer,
      flag,
      flagKind,
      cakeId: c.id,
      detail: `Different ${diff.join(", ")} in the old Cake orders list: ${cakeReading(c)}`,
    })
  }
  return actions
}
