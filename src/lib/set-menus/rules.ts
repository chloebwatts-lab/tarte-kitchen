/**
 * Set lunches and set brunches from Now Book It (Shawna, 26 Dec 2026).
 *
 * Restaurant set menus are booked in Now Book It, not as functions, so they
 * were in neither Tarte Shifts' Functions and cakes nor Pastry Orders. Tarte
 * Inbox copies every Now Book It booking from the Daily Summary email into
 * inbox_nbi_bookings (this database); these rules pick out the set menus:
 *
 *  - a restaurant booking (never a high tea) whose booking notes, tags or
 *    service name say "set lunch" or "set brunch" ("Set Lunch" tag, "set
 *    brunch menu $49pp", "lunch set menu");
 *  - not when it says the opposite ("no set lunch", "not the set brunch"),
 *    and not when every mention is a question ("Do you have a set lunch?");
 *  - not cancelled and not a no show.
 * The Daily Summary has no upsell items, so a set menu chosen only as an
 * upsell, with nothing in the notes or tags, cannot be seen here.
 *
 * The team rarely writes it on the booking (28 Dec 2026: none of 163
 * bookings for the next two weeks did, and the 22 and 26 Dec set lunches
 * were entered with no note), because set menus are agreed by email on
 * hello@. So the hello@ replies that book one ("We'll get the four of you
 * booked in for 1pm on Boxing Day, Saturday 26 December, with the set
 * lunch") are read too (./mail.ts), and matched to their Now Book It
 * booking by the guest's email address or name on the day, which then
 * gives the time, guests and status.
 *
 * Each one goes two places, from the same rows:
 *  1. the upcoming events feed for Tarte Shifts, kind "set", status "lunch"
 *     or "brunch", or "lunch_pending" / "brunch_pending" while it is agreed by
 *     email but not in Now Book It (Shawna, 16 Dec 2026) (name, time, guests, venue, space, notes; never a phone
 *     number or an email);
 *  2. Pastry Orders: one normal size assorted pastry per guest, for the
 *     day and venue. The set lunch has "housemade pastry to finish" and the
 *     set brunch "housemade pastry" (Tarte Inbox's set menu answers, 4 Dec
 *     2026), so both get them.
 * Pure: the reads are in ./data.ts and the Pastry Orders writes in
 * src/lib/pastry-orders/set-menus-run.ts.
 */

import type { PastryLine } from "@/lib/pastry-orders/shared"

export type SetMenu = "lunch" | "brunch"
export type SetMenuVenue = "BEACH_HOUSE" | "TEA_GARDEN" | "BURLEIGH"

/** One inbox_nbi_bookings row as read here (no email, no phone). */
export interface NbiBookingIn {
  ref: string
  /** YYYY-MM-DD, Brisbane */
  date: string
  /** "13:00" or "13:00:00", Brisbane */
  time: string
  service: string
  pax: number
  firstName: string | null
  lastName: string | null
  notes: string | null
  tags: string | null
  status: string
  seat: string | null
}

const MENTION = /\bset[\s-]*(lunch|brunch)(?:es)?\b|\b(lunch|brunch)\s+set[\s-]*menus?\b/gi
const DENIED =
  /\b(?:no(?:\s+to)?|not(?:\s+(?:doing|having|getting|booking))?|without|instead\s+of|rather\s+than|cancel(?:l?ed|s)?|changed?\s+from|(?:do|does|did)\s*(?:n[o'\u2019]?t|not)\s+(?:want|need)|don[\u2019']?t\s+(?:want|need))\s+(?:the\s+|a\s+|any\s+|our\s+)?set[\s-]*(?:lunch|brunch)(?:es)?\b/gi
/** A question that is really an ask: "Can we please have the set lunch?" */
const ASKING = /^\s*(?:can|could|may)\s+(?:we|i)\s+(?:\w+\s+)?(?:have|get|book|do|pre-?order)\b/i

/** The text with "no set lunch" and the like taken out. */
function withoutDenials(text: string): string {
  return text.replace(DENIED, " ")
}

/** Each sentence of a note, with the mark it ends on. */
function sentences(text: string): string[] {
  return text.match(/[^.!?\n]+[.!?]*/g) ?? []
}

/** Set lunch or set brunch from one piece of text; a question alone does not count. */
function menuIn(text: string | null | undefined, allowQuestions: boolean): SetMenu | null {
  if (!text) return null
  for (const s of sentences(withoutDenials(text))) {
    if (!allowQuestions && /\?\s*$/.test(s) && !ASKING.test(s)) continue
    MENTION.lastIndex = 0
    const m = MENTION.exec(s)
    if (m) return (m[1] ?? m[2]).toLowerCase() === "brunch" ? "brunch" : "lunch"
  }
  return null
}

/** Cancelled and no shows are out. */
export function isLiveBooking(status: string | null | undefined): boolean {
  return !/cancel|no[\s-]*show/i.test(status ?? "")
}

/** Set lunch, set brunch, or null. Tags and the service name first (the team's own words), then the notes. */
export function setMenuOf(b: Pick<NbiBookingIn, "service" | "notes" | "tags">): SetMenu | null {
  if (/high\s*tea/i.test(b.service ?? "")) return null
  return menuIn(b.tags, true) ?? menuIn(b.service, true) ?? menuIn(b.notes, false)
}

/** Where it is: Tea Garden when Now Book It seats it there, Burleigh when the service says so, else Beach House. */
export function venueOf(b: Pick<NbiBookingIn, "service" | "seat">): SetMenuVenue {
  if (/burleigh/i.test(b.service ?? "")) return "BURLEIGH"
  if (/tea\s*garden/i.test(b.seat ?? "")) return "TEA_GARDEN"
  return "BEACH_HOUSE"
}

const DATE_RE = /\b\d{4}-\d{1,2}-\d{1,2}\b|\b\d{1,2}[/.]\d{1,2}[/.]\d{2,4}\b/g

/** No phone numbers or emails leave this database, even inside a note. Dates (2026-12-26, 26/12/2026) stay. */
export function scrubContact(text: string): string {
  const dates: string[] = []
  return text
    .replace(/(\d)\s*[\u2010-\u2015\u2212]\s*(?=\d)/g, "$1-")
    .replace(DATE_RE, (d) => `\u0000${dates.push(d) - 1}\u0000`)
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "(email taken out)")
    .replace(/\b0\d{3}\.\d{3}\.\d{3}\b/g, "(number taken out)")
    .replace(/\+?\d(?:[\s()-]*\d){7,}/g, "(number taken out)")
    .replace(/\u0000(\d+)\u0000/g, (_, i: string) => dates[Number(i)])
}

/** Display text without long dashes (house rule), one line. */
function plain(t: string, max: number): string {
  return t.replace(/\s*[\u2013\u2014]\s*/g, ", ").replace(/\s+/g, " ").trim().slice(0, max)
}

/** "Jo Bloggs", or a stand in when Now Book It has no name. */
export function bookingName(b: Pick<NbiBookingIn, "firstName" | "lastName">): string {
  return plain([b.firstName, b.lastName].map((x) => (x ?? "").trim()).filter(Boolean).join(" "), 120) || "Now Book It booking"
}

/** "13:00:00" to 780; null when it is not a time. */
export function minutesOf(time: string | null | undefined): number | null {
  const m = (time ?? "").match(/^(\d{1,2}):(\d{2})/)
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null
  return Number(m[1]) * 60 + Number(m[2])
}

/** 780 to "1:00pm" (the feed's own clock words). */
function clockText(min: number): string {
  const h = Math.floor(min / 60) % 24
  const m = min % 60
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")}${h >= 12 ? "pm" : "am"}`
}

/** "Set lunch" / "Set brunch". */
export const menuWord = (m: SetMenu): string => (m === "brunch" ? "Set brunch" : "Set lunch")

/** The booking's notes and tags for staff, contact details taken out. Null when there are none. */
export function staffNotes(b: Pick<NbiBookingIn, "notes" | "tags">): string | null {
  const parts = [b.notes?.trim() ? `Booking notes: ${b.notes.trim()}` : "", b.tags?.trim() ? `Tags: ${b.tags.trim()}` : ""].filter(Boolean)
  return parts.length ? plain(scrubContact(parts.join(". ")), 500) : null
}

/** One upcoming events feed item, the same shape as src/lib/upcoming/merge.ts FeedItem with kind "set". */
export interface SetMenuFeedItem {
  id: string
  kind: "set"
  venue: SetMenuVenue
  date: string
  time: string | null
  startMinutes: number | null
  title: string
  guests: number | null
  space: string | null
  status: SetMenu | `${SetMenu}_pending`
  notes: string | null
  source: "now_book_it" | "hello_email"
  onCalendar: null
}

/**
 * One set menu booking, whichever way it was found: from a Now Book It
 * booking's own notes, or from a hello@ reply that booked it (./mail.ts).
 */
export interface SetMenuBooking {
  /** Stable key: the Now Book It ref, or "M" + the hello@ thread id. */
  key: string
  /** Feed id: "nbi:<ref>" or "mail:<thread id>". */
  feedId: string
  /** The Now Book It booking it is, when known. */
  nbiRef: string | null
  /** Null: no longer a set menu. */
  menu: SetMenu | null
  /** False: cancelled or a no show (or another card stands for this booking). */
  live: boolean
  /** False: shown to check, no pastries yet (an Inbox to-do with no Now Book It booking behind it). */
  firm: boolean
  date: string
  startMinutes: number | null
  pax: number
  name: string
  venue: SetMenuVenue
  space: string | null
  /** For staff, contact details already taken out. */
  notes: string | null
  source: "now_book_it" | "hello_email"
}

/** Order numbers and line ids are one path segment: letters, digits, _ - . ~ : @ + only. */
export const safeRef = (ref: string): string => ref.replace(/[^A-Za-z0-9_\-.~:@+]/g, "").slice(0, 60)

/** A Now Book It booking as a set menu booking (menu null when its notes do not say so). */
export function fromNbi(b: NbiBookingIn): SetMenuBooking {
  const ref = safeRef(b.ref)
  return {
    key: ref,
    feedId: `nbi:${ref}`,
    nbiRef: b.ref,
    menu: setMenuOf(b),
    live: isLiveBooking(b.status),
    firm: true,
    date: b.date,
    startMinutes: minutesOf(b.time),
    pax: Math.max(0, Math.round(Number(b.pax) || 0)),
    name: bookingName(b),
    venue: venueOf(b),
    space: b.seat?.trim() ? plain(b.seat, 80) : null,
    notes: staffNotes(b),
    source: "now_book_it",
  }
}

const asBooking = (x: NbiBookingIn | SetMenuBooking): SetMenuBooking => ("key" in x ? x : fromNbi(x))

/**
 * Both kinds together, one live card per Now Book It booking:
 *  - two hello@ threads about the same booking: the later reply stands, the
 *    other is kept but not live (so a line it made is cancelled);
 *  - a booking whose own note says set lunch and that a reply stands for:
 *    the reply wins, the note's own booking is kept but not live.
 * `fromMail` comes with when each reply was sent.
 */
export function mergeSetMenus(fromNotes: readonly NbiBookingIn[], fromMail: readonly (SetMenuBooking & { sentAt?: string })[]): SetMenuBooking[] {
  const latest = new Map<string, SetMenuBooking & { sentAt?: string }>()
  for (const m of fromMail) {
    if (!m.nbiRef) continue
    const was = latest.get(m.nbiRef)
    if (!was || (m.sentAt ?? "") > (was.sentAt ?? "") || ((m.sentAt ?? "") === (was.sentAt ?? "") && m.key > was.key)) latest.set(m.nbiRef, m)
  }
  const mail = fromMail.map((m): SetMenuBooking => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { sentAt, ...b } = m
    return m.nbiRef && latest.get(m.nbiRef) !== m ? { ...b, live: false, notes: "Another hello@ email stands for this booking." } : b
  })
  const taken = new Set(latest.keys())
  return [...mail, ...fromNotes.map((b) => (taken.has(b.ref) ? { ...fromNbi(b), live: false, notes: "A hello@ email stands for this booking." } : fromNbi(b)))]
}

/** Not in Now Book It yet: only the hello@ emails say so. */
export const isPending = (b: Pick<SetMenuBooking, "nbiRef">): boolean => b.nbiRef === null

/** "SET BRUNCH", or "SET BRUNCH, PENDING" while it is not in Now Book It. From the feed's status. */
export function setMenuLabel(status: string): string {
  return `${/brunch/i.test(status) ? "SET BRUNCH" : "SET LUNCH"}${/pending/i.test(status) ? ", PENDING" : ""}`
}

/** The set menu bookings in a day range, as feed items for Tarte Shifts. */
export function setMenuFeedItems(rows: readonly (NbiBookingIn | SetMenuBooking)[], from: string, to: string): SetMenuFeedItem[] {
  const out: SetMenuFeedItem[] = []
  const seen = new Set<string>()
  for (const x of rows) {
    const b = asBooking(x)
    // Agreed by email but no booking behind it in Now Book It yet: said in the status, so every screen can show PENDING.
    if (!b.key || seen.has(b.key) || !b.date || b.date < from || b.date > to || !b.live || !b.menu) continue
    seen.add(b.key)
    out.push({
      id: b.feedId,
      kind: "set",
      venue: b.venue,
      date: b.date,
      time: b.startMinutes === null ? null : clockText(b.startMinutes),
      startMinutes: b.startMinutes,
      title: b.name,
      guests: b.pax > 0 ? b.pax : null,
      space: b.space,
      status: isPending(b) ? `${b.menu}_pending` : b.menu,
      notes: b.notes,
      source: b.source,
      onCalendar: null,
    })
  }
  return out
}

// ---------------------------------------------------------------------------
// Pastry Orders

/** Who the activity log says added it. */
export const SET_MENU_BY = "Now Book It"
/**
 * A line Shawna's inbox scan made for the same booking (NBI-<ref>) stops a
 * set menu line only when it is already the set menu pastries; a cake asked
 * for in the booking's notes is something else and both stay.
 */
export function scanLineIsSetMenuPastry(item: string): boolean {
  return /assort|pastr|set[\s-]*(?:lunch|brunch)|set\s*menu/i.test(item) && !/\bcake\b/i.test(item)
}

/** The order number prefix for these lines (Shawna's scan uses NBI-<ref> for its own). */
export const SET_MENU_ORDER_PREFIX = "NBISET-"
/** One line per booking. */
export const setMenuOrder = (ref: string): string => `${SET_MENU_ORDER_PREFIX}${ref}`
export const setMenuLineId = (ref: string): string => `${setMenuOrder(ref)}-1`
export const isSetMenuOrder = (order: string): boolean => order.startsWith(SET_MENU_ORDER_PREFIX)
/** What the pastry team makes: one per guest, all set menus on one line of the make list. */
export const SET_MENU_ITEM = "Assorted pastry, normal size (set menu dessert)"

/**
 * The Pastry Orders line a booking stands for, or null when it is not a set
 * menu. `active` false (cancelled, no show, or no longer a set menu) keeps
 * the line but as cancelled, so it drops out of every total.
 */
export function setMenuPastryLine(x: NbiBookingIn | SetMenuBooking, nowIso: string): PastryLine | null {
  const b = asBooking(x)
  const ref = safeRef(b.key)
  if (!ref || !b.date) return null
  const menu = b.menu
  const live = !!menu && b.live && b.firm && b.pax > 0
  const start = b.startMinutes
  const word = menuWord(menu ?? "lunch")
  const notes = [
    `${word} for ${b.pax} guest${b.pax === 1 ? "" : "s"}: 1 normal size assorted pastry each${menu === "brunch" ? "" : " for dessert"}.`,
    b.notes,
  ].filter(Boolean)
  return {
    id: setMenuLineId(ref),
    order: setMenuOrder(ref),
    customer: `${word}${isPending(b) ? ", PENDING" : ""}: ${b.name}`,
    venue: b.venue === "BURLEIGH" ? "Burleigh" : "Currumbin",
    date: b.date,
    time: start === null ? "" : `${String(Math.floor(start / 60)).padStart(2, "0")}:${String(start % 60).padStart(2, "0")}`,
    item: SET_MENU_ITEM,
    qty: Math.max(1, Math.round(b.pax)),
    price: 0,
    contact: "",
    notes: plain(notes.join(" "), 600),
    flag: "",
    flagKind: "",
    status: live ? "active" : "cancelled",
    source: "Now Book It",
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
    // A booking in Now Book It is a real booking: it counts without a manager's Confirm.
    confirmed: true,
    confirmedBy: "",
    confirmedAt: "",
    updatedAt: nowIso,
  }
}

/** The fields this sync owns on a line it made. Staff fields are never in here. */
export const SET_MENU_FIELDS = ["customer", "venue", "date", "time", "item", "qty", "notes", "status"] as const

export type SetMenuAction =
  | { kind: "add"; line: PastryLine; detail: string }
  | { kind: "update"; id: string; order: string; customer: string; patch: Partial<PastryLine>; detail: string; cancelled: boolean; restored: boolean }

const dayWords = (iso: string): string => {
  const d = new Date(`${iso}T00:00:00Z`)
  return `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()]} ${d.getUTCDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]}`
}

/**
 * What to do in Pastry Orders for these bookings (from today on), given the
 * set menu lines already there (`existing`) and the order numbers Shawna's
 * scan already holds as set menu pastries (`scanOrders`, NBI-<ref>, see
 * scanLineIsSetMenuPastry): those pastries are never added twice. A new set menu is
 * added; a change of day, time, guests or notes updates our own line; a
 * cancel marks it cancelled (never deleted); a line staff took out
 * themselves (cancelled, refunded, duplicate in Staff tools) is left alone.
 */
export function planSetMenuLines(rows: readonly (NbiBookingIn | SetMenuBooking)[], existing: readonly PastryLine[], scanOrders: ReadonlySet<string>, today: string, nowIso: string): SetMenuAction[] {
  const have = new Map(existing.map((l) => [l.id, l]))
  const out: SetMenuAction[] = []
  const done = new Set<string>()
  for (const x of rows) {
    const b = asBooking(x)
    const line = setMenuPastryLine(b, nowIso)
    if (!line || done.has(line.id)) continue
    done.add(line.id)
    const was = have.get(line.id)
    if (!was) {
      // Only live set menus from today on are added; the scan's own copy of the booking wins.
      if (line.status !== "active" || line.date < today || (b.nbiRef !== null && scanOrders.has(`NBI-${safeRef(b.nbiRef)}`))) continue
      out.push({ kind: "add", line, detail: `${line.customer.split(":")[0]} for ${line.qty} guest${line.qty === 1 ? "" : "s"}, ${dayWords(line.date)}: ${line.qty} assorted pastr${line.qty === 1 ? "y" : "ies"}` })
      continue
    }
    // Staff's say wins, and a day gone by is not rewritten (nor moved onto one).
    if (was.source === "Manual" || was.staffStatus || was.date < today || (line.date < today && line.status !== "cancelled")) continue
    // Not firm (an Inbox to-do that lost its Now Book It match for now): the line stays as it is.
    if (!b.firm && b.live) continue
    const patch: Partial<PastryLine> = {}
    // A cancel only cancels: the line keeps its own words (a set brunch stays a set brunch).
    const fields = line.status === "cancelled" ? (["status"] as const) : SET_MENU_FIELDS
    for (const k of fields) if (was[k] !== line[k]) (patch as Record<string, unknown>)[k] = line[k]
    if (!Object.keys(patch).length) continue
    patch.updatedAt = nowIso
    const cancelled = was.status !== "cancelled" && line.status === "cancelled"
    const restored = was.status === "cancelled" && line.status === "active"
    const what: string[] = []
    if (patch.date !== undefined) what.push(`moved to ${dayWords(line.date)}`)
    if (patch.qty !== undefined) what.push(`${line.qty} guests (was ${was.qty})`)
    if (patch.time !== undefined) what.push(`time ${line.time || "not set"}`)
    out.push({
      kind: "update",
      id: line.id,
      order: line.order,
      customer: patch.customer ?? was.customer,
      patch,
      cancelled,
      restored,
      detail: cancelled ? "Booking cancelled in Now Book It, or no longer a set menu" : restored ? "Set menu booking back in Now Book It" : what.join(", ") || "Booking details changed in Now Book It",
    })
  }
  return out
}
