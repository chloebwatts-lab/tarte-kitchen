/**
 * Upcoming events feed for Tarte Shifts (GET /api/internal/upcoming-events):
 * functions and cake pickups so venue managers cannot miss one.
 *
 * Pure: the route reads the rows (src/lib/upcoming/load.ts) and this file
 * turns them into one sorted list. Unit tested in merge.test.ts against the
 * real hello@ calendar and invoices of 28 Nov 2026.
 *
 * Functions come from two places:
 *  - tarte-inbox's function invoices (inbox_invoices), one per email thread;
 *  - the team's hand-written entries on hello@'s own calendar.
 * A calendar entry on the invoice's day that names the customer (first or
 * last name, 3+ letters, whole word; best match first) is the same function:
 * the invoice item stays and says onCalendar true. If a day has exactly one
 * unmatched invoice and one unclaimed calendar entry, they are the same too
 * when something ties them ("EMMA EVOKE FUNCTION" is Gemma's invoice: EMMA
 * is inside Gemma) and nothing is against it (TBC hold, other space, other
 * numbers). Otherwise both stay: shown twice beats hidden.
 * Everything else on the calendar comes through as its own item.
 *
 * Set lunches and set brunches booked in Now Book It (Shawna, 26 Dec 2026)
 * come in as kind "set", status "lunch" or "brunch" (src/lib/set-menus), or
 * "lunch_pending" / "brunch_pending" when hello@ agreed one that is not in Now
 * Book It yet. Anything whose status starts with "brunch" is a brunch.
 */

import { isTeamBooking, toFunctionEvent, type RawCalendarEvent } from "@/lib/functions/calendar"
import type { PastryFeedRow } from "@/lib/pastry-orders/shared"
import { PAID_STATES, calendarFnId, shortDay, standingInvoices, unsentDrafts } from "@/lib/fn/shared"

export type FeedVenue = "BEACH_HOUSE" | "TEA_GARDEN" | "BURLEIGH"
export type FeedStatus = "booked" | "deposit_paid" | "paid" | "tbc" | "new" | "seen" | "ready" | "lunch" | "brunch" | "lunch_pending" | "brunch_pending"

export interface FeedItem {
  /** "fn:<TARTE invoice number>" | "cal:<google event id>" | "cake:<CakeOrder.id>" | "pastry:<order number>:<day>" | "nbi:<booking ref>" | "mail:<hello@ thread id>" */
  id: string
  /** "set": a set lunch or brunch, status "lunch" or "brunch", with "_pending" while it is not in Now Book It yet. */
  kind: "function" | "cake" | "set"
  venue: FeedVenue
  /** Brisbane day, YYYY-MM-DD */
  date: string
  /** Display text: "12:00pm - 2:00pm", "1:30pm" */
  time: string | null
  /** Minutes after midnight Brisbane, when known. */
  startMinutes: number | null
  title: string
  guests: number | null
  space: string | null
  status: FeedStatus
  notes: string | null
  source: "invoice" | "calendar" | "cake_order" | "pastry_order" | "now_book_it" | "hello_email"
  /** Invoice functions: was a matching hello@ calendar entry found. Calendar items true, cakes null. */
  onCalendar: boolean | null
  /** Invoice functions only: the invoice amount ex GST (invoice total / 1.1, catering is taxable), so Tarte Shifts can
   *  count booked functions in its roster sales forecast (Shawna, 3 Dec 2026). Left off when there is no real figure:
   *  a save-the-date invoice (the amount is only the deposit), calendar entries, cakes and pastry orders. */
  amountExGst?: number
}

/** One inbox_invoices row as the route reads it. */
export interface InvoiceRowIn {
  id: number
  invoiceNumber: string
  kind: string
  threadId: string
  customerName: string | null
  amount: number
  editable: Record<string, unknown> | null
  /** Latest inbox_bookings.state for the thread ("cancelled" when the cancel label was applied). */
  bookingState: string | null
  /** inbox_invoices.sent_seen_at is set: tarte-inbox saw this invoice emailed from hello@ (Sent). */
  sentSeen?: boolean
  /** A verified payment in inbox_payments names this invoice. */
  paidHere?: boolean
  /** inbox_calendar_guard.state for the thread: "live" while tarte-inbox's calendar guard holds it as an open TBC (or booked) entry; "declined" / "dropped" once it left the tier. */
  guardState?: string | null
  /** inbox_invoices.cancelled_at is set. */
  cancelled?: boolean
}

export interface CakeRowIn {
  id: string
  /** Squarespace order number, when it came from the website. */
  orderRef?: string | null
  venue: string
  /** YYYY-MM-DD */
  pickupDate: string | null
  /** "13:00" */
  pickupTime: string | null
  customerName: string
  product: string
  quantity: number
  details: string | null
  message: string | null
  dietary: string | null
  status: string
}

export interface FeedRange {
  from: string
  to: string
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

export function inRange(day: string | null | undefined, r: FeedRange): day is string {
  return !!day && DAY_RE.test(day) && day >= r.from && day <= r.to
}

/** Brisbane day (no daylight saving), offset in days. */
export function brisbaneToday(now = new Date(), offset = 0): string {
  return new Date(now.getTime() + 10 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10)
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
}

export function daySpan(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

/** A real calendar day, or null. */
export function validDay(v: string | null | undefined): string | null {
  if (!v || !DAY_RE.test(v)) return null
  const d = new Date(`${v}T00:00:00Z`)
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? null : v
}

/** 720 to "12:00pm", 810 to "1:30pm". */
export function clockText(min: number): string {
  const h = Math.floor(min / 60) % 24
  const m = min % 60
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")}${h >= 12 ? "pm" : "am"}`
}

/** First time in a label: "12:00pm - 2:00pm" 720, "11:30am" 690, "3pm onwards" 900, "13:00" 780. */
export function startMinutesOf(label: string | null | undefined): number | null {
  if (!label) return null
  const ap = label.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/i)
  // "11-2pm", "2 to 5pm": the first hour has no am/pm of its own.
  const range = label.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(?:-|to|\u2013)\s*(\d{1,2})(?:[:.]\d{2})?\s*(am|pm)\b/i)
  if (range && ap && (range.index ?? 0) <= (ap.index ?? 0)) {
    let h = Number(range[1])
    const m = range[2] ? Number(range[2]) : 0
    const end = Number(range[3])
    if (h < 1 || h > 12 || m > 59) return null
    const endPm = range[4].toLowerCase() === "pm"
    // Same half of the day as the end unless that would put the start after it ("11-2pm" is 11am).
    const pm = endPm && h !== 12 && end !== 12 && h <= end
    if (pm) h += 12
    else if (h === 12 && !endPm) h = 0
    return h * 60 + m
  }
  if (ap) {
    let h = Number(ap[1])
    const m = ap[2] ? Number(ap[2]) : 0
    if (h < 1 || h > 12 || m > 59) return null
    if (ap[3].toLowerCase() === "pm" && h < 12) h += 12
    if (ap[3].toLowerCase() === "am" && h === 12) h = 0
    return h * 60 + m
  }
  const h24 = label.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/)
  return h24 ? Number(h24[1]) * 60 + Number(h24[2]) : null
}

/** Minutes after midnight Brisbane for an ISO date-time. */
function brisbaneMinutes(iso: string): number | null {
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return null
  return Math.floor(((t / 60_000 + 600) % 1440 + 1440) % 1440)
}

/** "The Hideout" / "Tea Garden" from free text, or null. */
export function spaceOf(text: string | null | undefined): string | null {
  if (!text) return null
  if (/hideout/i.test(text)) return "The Hideout"
  if (/\b(tea garden|tg)\b/i.test(text)) return "Tea Garden"
  return null
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null)
/** Display text without long dashes (house rule): an en or em dash between words reads as a comma. */
const plain = (t: string): string => t.replace(/\s*[\u2013\u2014]\s*/g, ", ").replace(/\s+/g, " ").trim()
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}

/** Name words worth matching on a calendar title: 3+ letters. */
export function nameWords(name: string | null | undefined): string[] {
  return [...new Set((name ?? "").toLowerCase().split(/[^a-zÀ-ɏ]+/).filter((w) => w.length >= 3))]
}

function titleWords(title: string): string[] {
  return title.toLowerCase().split(/[^a-z\u00c0-\u024f]+/).filter(Boolean)
}

/**
 * How strongly a calendar title names the customer: each name word found as
 * a whole word scores 1, the last name a little more (the team often writes
 * "Nadeen hideout lunch", sometimes only a surname). 0 is no match.
 */
export function nameScore(title: string, words: string[]): number {
  const t = new Set(titleWords(title))
  return words.reduce((n, w, i) => n + (t.has(w) ? (i === words.length - 1 && words.length > 1 ? 1.5 : 1) : 0), 0)
}

/**
 * A loose link for the one-each-side pairing: a title word of 4+ letters
 * inside a name word or the other way round ("EMMA" in "Gemma").
 */
export function looseNameLink(title: string, words: string[]): boolean {
  const t = titleWords(title).filter((w) => w.length >= 4)
  return words.some((n) => n.length >= 4 && t.some((w) => n.includes(w) || w.includes(n)))
}

const RANK: Record<"tbc" | "booked" | "deposit_paid" | "paid", number> = { tbc: -1, booked: 0, deposit_paid: 1, paid: 2 }

interface InvoiceFn {
  item: FeedItem
  words: string[]
  /** Every invoice number on the thread (an entry quoting one is certainly this function). */
  numbers: string[]
  space: string | null
  /** Standard invoice id, for "latest thread wins" between duplicates. */
  rank: number
  /** Its hello@ thread with that thread's deposit invoice numbers, and the older threads merged into it (same customer, same day). */
  threads: { id: string; numbers: string[] }[]
  /** From an invoice nobody can say was sent (unsentDrafts): shown beside the booking, never instead of one. */
  maybe?: boolean
}

/** A function a person cancelled in Functions (/kitchen/fn). */
export interface OffFunction {
  id: string
  date: string
  threads: string[]
  /** The invoices it had when it was cancelled. */
  refs: string[]
  /** When a person cancelled it, null when not known. */
  cancelledAt?: string | null
}

/**
 * Bookings cancelled in Functions come off the feed (a customer who cancels by
 * email leaves the invoice standing, and the venue was still told it was on).
 * One only hidden ("Not a function") stays: a paid table still needs the venue
 * to know. Only the same hello@ thread on the same day, for every thread the
 * booking has, and only while hello@ has not invoiced it again: when in doubt it
 * stays on (a missing booking costs more than one too many, 30 Dec 2026). Runs
 * after the calendar is matched, so the booking's own calendar entry goes with
 * it. A function made from a calendar entry has no thread: its own entry comes
 * off, on that day, until someone changes that entry after the cancel (it may
 * say deposit paid now). `entryChanged` is when each entry was last changed.
 * A function with no cancel time (cancelled before it was kept) takes nothing off.
 */
export function dropOffFunctions(items: FeedItem[], invoices: InvoiceFn[], off: OffFunction[], liveThreads: ReadonlySet<string>, entryChanged: ReadonlyMap<string, string | undefined> = new Map()): FeedItem[] {
  if (!off.length) return items
  const cancelled = (f: InvoiceFn, t: InvoiceFn["threads"][number]) =>
    !liveThreads.has(t.id) && off.some((o) => !!o.cancelledAt && !!o.date && o.date === f.item.date && o.threads.includes(t.id) && t.numbers.every((n) => o.refs.includes(n)))
  const gone = new Set(invoices.filter((f) => f.threads.every((t) => cancelled(f, t))).map((f) => f.item))
  const goneEntry = (i: FeedItem) => i.id.startsWith("cal:") && off.some((o) => o.id === calendarFnId(i.id.slice(4)) && o.date === i.date && Date.parse(entryChanged.get(i.id.slice(4)) ?? "") <= Date.parse(o.cancelledAt ?? ""))
  return items.filter((i) => !gone.has(i) && !goneEntry(i))
}

/** Only a save-the-date deposit was invoiced: no guests x price on it yet. */
function isSaveTheDate(r: InvoiceRowIn): boolean {
  const ed = r.editable ?? {}
  return (num(ed.flat_deposit_amount) ?? 0) > 0 && !((num(ed.per_person_price) ?? 0) > 0 && (num(ed.guests) ?? 0) > 0)
}

/** One feed function from the invoice that stands for it. `worth`: what the function comes to, 0 when that is not known. */
function invoiceFn(main: InvoiceRowIn, list: InvoiceRowIn[], date: string, status: FeedStatus, worth: number): InvoiceFn {
  const ed = main.editable ?? {}
  const name = str(ed.customer_name) ?? str(main.customerName) ?? "Function"
  const space = str(ed.venue_space)
  const pkg = str(ed.package_name) ?? str(ed.event_type) ?? "Function"
  const what = space && !pkg.toLowerCase().includes(space.toLowerCase().replace(/^the\s+/, "")) ? `${pkg} in ${space}` : pkg
  const timeLabel = str(ed.time_label)
  const diet = str(ed.dietaries)
  const standard = list.filter((r) => r.kind === "standard")
  return {
    item: {
      id: `fn:${main.invoiceNumber}`,
      kind: "function",
      venue: /tea garden/i.test(space ?? "") ? "TEA_GARDEN" : "BEACH_HOUSE",
      date,
      time: timeLabel,
      startMinutes: startMinutesOf(timeLabel),
      title: plain(`${name}, ${what}`),
      guests: num(ed.guests),
      space,
      status,
      notes: diet ? `Dietaries: ${diet}` : null,
      source: "invoice",
      onCalendar: false,
      // A save-the-date invoice is only the deposit, not what the function is worth.
      ...(worth > 0 ? { amountExGst: Math.round((worth / 1.1) * 100) / 100 } : {}),
    },
    words: nameWords(name),
    numbers: list.map((r) => r.invoiceNumber),
    space: spaceOf(space),
    rank: standard[0]?.id ?? main.id,
    threads: [{ id: main.threadId, numbers: standard.map((r) => r.invoiceNumber) }],
  }
}

/**
 * One function per email thread: the standard invoice (latest one if the
 * thread has several), or the latest row when there is no standard. Confirmed
 * bookings, plus (28 Nov 2026, Chloe: "show them as tbc") quotes whose invoice
 * was emailed from hello@ but the customer has not said yes yet, as status
 * "tbc". An unsent, unconfirmed invoice is left out. Never a cancelled one. amount_paid is often missing
 * when the deposit went straight into Xero, so nothing is ever "unpaid":
 * booked is the neutral word.
 *
 * A yes or money anywhere on the thread keeps it on (30 Dec 2026), and a newer
 * invoice nobody can say was sent takes nothing over from it (unsentDrafts). One
 * that says yes for another day shows as well, as "tbc": the booking may have
 * moved there, and shown twice beats hidden.
 */
export function functionsFromInvoices(rows: InvoiceRowIn[], range: FeedRange): InvoiceFn[] {
  const threads = new Map<string, InvoiceRowIn[]>()
  for (const r of rows) {
    if (!r.threadId || r.invoiceNumber === "PENDING") continue
    threads.set(r.threadId, [...(threads.get(r.threadId) ?? []), r])
  }
  const out: InvoiceFn[] = []
  for (const all of threads.values()) {
    all.sort((a, b) => b.id - a.id)
    const { list: stand, again } = standingInvoices(all)
    const drafts = unsentDrafts(stand)
    const list = stand.filter((r) => !drafts.includes(r))
    const main = list.find((r) => r.kind === "standard") ?? list[0]
    const confirmed = main.editable?.customer_confirmed === true
    const paid = Math.max(0, ...list.map((r) => num(r.editable?.amount_paid) ?? 0))
    // Invoiced again after a cancel: the money on the new one may only be copied from the old one, so it counts once that invoice is known to be sent or paid.
    const moneyIn = (paid > 0 || stand.some((r) => PAID_STATES.includes(r.bookingState ?? ""))) && (!again || list.some((r) => r.sentSeen || r.paidHere))
    const on = moneyIn || list.some((r) => r.editable?.customer_confirmed === true)
    // Invoice emailed (seen in hello@ Sent) but no yes yet: a TBC hold.
    // And the calendar guard must still hold it as open (hello@ wrote last, invoice under 30 days old, no decline in the thread): a declined or aged-out quote is never shown.
    if (!on && !(list.some((r) => r.sentSeen === true) && list.some((r) => r.guardState === "live"))) continue
    if (!again && list.some((r) => r.bookingState === "cancelled")) continue
    const dayOf = (r: InvoiceRowIn) => validDay(str(r.editable?.event_date))
    // The newest invoice left the day out: the booking keeps the day it had.
    const date = dayOf(main) ?? list.map(dayOf).find(Boolean) ?? null
    if (inRange(date, range)) {
      const amount = Math.max(main.amount, ...list.map((r) => r.amount))
      const saveTheDate = isSaveTheDate(main)
      let status: "tbc" | "booked" | "deposit_paid" | "paid" = paid > 0 && paid >= amount - 0.005 ? "paid" : paid > 0 ? "deposit_paid" : "booked"
      // A save-the-date invoice paid in full is still only the deposit.
      if (status === "paid" && saveTheDate) status = "deposit_paid"
      // The booking says a deposit landed even when amount_paid was never typed.
      if (status === "booked" && PAID_STATES.includes(main.bookingState ?? "")) status = "deposit_paid"
      // Not confirmed and no money in: TBC. (Money in means they said yes in practice.)
      if (!confirmed && status === "booked") status = "tbc"
      const f = invoiceFn(main, list, date, status, saveTheDate ? 0 : amount)
      f.numbers.push(...drafts.map((r) => r.invoiceNumber))
      out.push(f)
    }
    // Maybe moved there: no figure on it, so the booking is not counted twice in the forecast.
    for (const r of on ? drafts : []) {
      const day = dayOf(r)
      if (r.editable?.customer_confirmed !== true || day === date || !inRange(day, range)) continue
      const f: InvoiceFn = { ...invoiceFn(r, [r], day, "tbc", 0), rank: 0, maybe: true }
      f.item.notes = [`Not certain: this booking also has ${main.invoiceNumber}${date ? ` for ${shortDay(date)}` : ""}. Check which day is on.`, f.item.notes].filter(Boolean).join(" ")
      out.push(f)
    }
  }
  // The same customer on the same day across two threads (a save-the-date
  // thread and the live one): one function, the latest thread's details.
  // Two that are both booked, in two spaces or hours apart, are two functions.
  const keyOf = (f: InvoiceFn) => `${f.item.date}|${f.item.title.split(",")[0].toLowerCase().trim()}`
  const sure = (f: InvoiceFn) => f.item.status !== "tbc" || !!f.maybe
  const two = (a: InvoiceFn, b: InvoiceFn) =>
    sure(a) && sure(b) &&
    ((!!a.space && !!b.space && a.space !== b.space) || (a.item.startMinutes != null && b.item.startMinutes != null && Math.abs(a.item.startMinutes - b.item.startMinutes) > 90))
  const one: InvoiceFn[] = []
  for (const f of out.sort((a, b) => b.rank - a.rank)) {
    const kept = one.find((x) => keyOf(x) === keyOf(f) && !two(x, f))
    if (!kept) one.push(f)
    else {
      kept.threads.push(...f.threads)
      if ((RANK[f.item.status as keyof typeof RANK] ?? 0) > (RANK[kept.item.status as keyof typeof RANK] ?? 0)) kept.item.status = f.item.status
      // The latest thread is a save-the-date with no figure: keep the older thread's amount.
      if (kept.item.amountExGst == null && f.item.amountExGst != null) kept.item.amountExGst = f.item.amountExGst
    }
  }
  return one
}

interface CalEntry {
  item: FeedItem
  title: string
  /** Title and description, for invoice numbers the inbox's calendar guard writes in. */
  text: string
  tbc: boolean
  space: string | null
}

/** The team's calendar entries in range, as feed items (TBC holds marked). */
export function calendarEntries(events: RawCalendarEvent[], range: FeedRange): CalEntry[] {
  const out: CalEntry[] = []
  for (const e of events) {
    if (!isTeamBooking(e)) continue
    const fe = toFunctionEvent(e)
    if (!fe || !inRange(fe.day, range)) continue
    const raw = `${e.summary ?? ""}`
    const desc = (e.description ?? "").replace(/\s+/g, " ").trim()
    const both = `${raw} ${desc}`
    const tbc = fe.tbc || /\bsave\s*(?:the\s*)?date\b/i.test(raw)
    const start = e.start?.dateTime ? brisbaneMinutes(e.start.dateTime) : null
    const end = e.end?.dateTime ? brisbaneMinutes(e.end.dateTime) : null
    const space = spaceOf(raw)
    let status: FeedStatus = "booked"
    if (tbc) status = "tbc"
    else if (/\b(?:paid in full|fully paid|balance (?:paid|rec\w*d))\b/i.test(both)) status = "paid"
    else if (/\bdeposit\b(?:\s+invoice)?\s+(?:paid|rec\w*d)\b/i.test(both)) status = "deposit_paid"
    out.push({
      item: {
        id: `cal:${e.id ?? `${fe.day}:${raw.trim()}`}`,
        kind: "function",
        venue: space === "Tea Garden" ? "TEA_GARDEN" : /burleigh/i.test(raw) ? "BURLEIGH" : "BEACH_HOUSE",
        date: fe.day,
        time: start === null ? null : end !== null && end > start ? `${clockText(start)} - ${clockText(end)}` : clockText(start),
        startMinutes: start,
        title: plain(fe.title),
        guests: fe.pax,
        space,
        status,
        notes: desc && !/g\.co\/calendar/i.test(desc) ? desc.slice(0, 300) : null,
        source: "calendar",
        onCalendar: true,
      },
      title: fe.title,
      text: both,
      tbc,
      space,
    })
  }
  return out
}

/** Invoices first, each claims the calendar entry that names its customer; the rest of the calendar stays. */
export function mergeFunctions(invoices: InvoiceFn[], calendar: CalEntry[], calendarOk = true): FeedItem[] {
  const claimed = new Set<CalEntry>()
  const matched = new Set<InvoiceFn>()
  const claim = (f: InvoiceFn, c: CalEntry) => {
    claimed.add(c)
    matched.add(f)
    f.item.onCalendar = true
    // The calendar often has the time or numbers the invoice lacks.
    if (f.item.startMinutes === null && c.item.startMinutes !== null) {
      f.item.time = c.item.time
      f.item.startMinutes = c.item.startMinutes
    }
    if (f.item.guests === null && c.item.guests !== null) f.item.guests = c.item.guests
  }

  const sorted = [...invoices].sort((a, b) => a.item.date.localeCompare(b.item.date) || (a.item.startMinutes ?? -1) - (b.item.startMinutes ?? -1))
  // Best name matches first, so "Emma Jones" takes "Emma Jones TG" and leaves "Emma W" alone.
  const pairs: { f: InvoiceFn; c: CalEntry; score: number }[] = []
  for (const f of sorted) {
    for (const c of calendar) {
      if (c.item.date !== f.item.date) continue
      const quoted = f.numbers.some((n) => c.text.includes(n))
      const score = (quoted ? 10 : 0) + nameScore(c.title, f.words)
      if (score <= 0) continue
      // One name word alone ("Emma") is not enough against a different space or head count.
      if (!quoted && score < 2) {
        if (f.space && c.space && f.space !== c.space) continue
        if (f.item.guests !== null && c.item.guests !== null && f.item.guests !== c.item.guests) continue
      }
      pairs.push({ f, c, score })
    }
  }
  pairs.sort((a, b) => b.score - a.score)
  for (const { f, c } of pairs) if (!matched.has(f) && !claimed.has(c)) claim(f, c)

  // One left on each side on a day: the same function written differently,
  // but only with something tying them together (a name inside a name, the
  // same numbers or the same start) and nothing against it. Otherwise both
  // stay: a function shown twice is better than one hidden.
  for (const day of new Set(sorted.map((f) => f.item.date))) {
    const fs = sorted.filter((f) => f.item.date === day && !matched.has(f))
    const cs = calendar.filter((c) => c.item.date === day && !claimed.has(c))
    if (fs.length !== 1 || cs.length !== 1) continue
    const [f, c] = [fs[0], cs[0]]
    if (c.tbc) continue
    if (f.space && c.space && f.space !== c.space) continue
    const sameGuests = f.item.guests !== null && c.item.guests !== null && f.item.guests === c.item.guests
    const sameStart = f.item.startMinutes !== null && c.item.startMinutes !== null && f.item.startMinutes === c.item.startMinutes
    if (!looseNameLink(c.title, f.words) && !sameGuests && !sameStart) continue
    if (f.item.guests !== null && c.item.guests !== null && !sameGuests) continue
    claim(f, c)
  }

  const items = invoices.map((f) => {
    if (!calendarOk) f.item.onCalendar = null
    return f.item
  })
  for (const c of calendar) if (!claimed.has(c)) items.push(c.item)
  return items
}

const CAKE_STATUS: Record<string, FeedStatus | undefined> = { NEW: "new", SEEN: "seen", READY: "ready" }

/** Cake pickups in range that are still to happen (not collected, not cancelled). */
export function cakeItems(rows: CakeRowIn[], range: FeedRange): FeedItem[] {
  const out: FeedItem[] = []
  for (const c of rows) {
    const status = CAKE_STATUS[c.status]
    if (!status || !inRange(c.pickupDate, range)) continue
    const start = startMinutesOf(c.pickupTime)
    // BOTH never comes from the cake page; read it as Burleigh, the same as the page does.
    const venue: FeedVenue = c.venue === "BEACH_HOUSE" || c.venue === "TEA_GARDEN" ? c.venue : "BURLEIGH"
    const notes = [
      c.details,
      c.message ? `On the cake: "${c.message}"` : null,
      c.dietary ? `Dietary: ${c.dietary}` : null,
    ].filter(Boolean)
    out.push({
      id: `cake:${c.id}`,
      kind: "cake",
      venue,
      date: c.pickupDate,
      time: start === null ? null : clockText(start),
      startMinutes: start,
      title: plain(`Cake pickup: ${c.customerName}, ${Math.max(1, c.quantity)}x ${c.product}`),
      guests: null,
      space: null,
      status,
      notes: notes.length ? notes.join(". ") : null,
      source: "cake_order",
      onCalendar: null,
    })
  }
  return out
}

/**
 * Pastry Orders (Shawna's tracker, rebuilt 28 Nov 2026) as feed items. Kind
 * stays "cake" so Tarte Shifts shows them to pastry with no change there.
 */
export function pastryItems(rows: PastryFeedRow[]): FeedItem[] {
  return rows.map((r) => {
    const start = startMinutesOf(r.time)
    return {
      id: r.id,
      kind: "cake" as const,
      venue: r.venue,
      date: r.date,
      time: start === null ? null : clockText(start),
      startMinutes: start,
      title: plain(`Cake pickup: ${r.title}`),
      guests: null,
      space: null,
      status: r.flagged ? ("new" as const) : ("seen" as const),
      notes: r.notes,
      source: "pastry_order" as const,
      onCalendar: null,
    }
  })
}

/**
 * One list, not two: a website cake order that Pastry Orders also holds
 * (same Squarespace order number) is left out of the cake rows, and the
 * Pastry Orders item carries it.
 */
export function cakesNotInPastry(cakes: CakeRowIn[], pastryOrderNumbers: Iterable<string>): CakeRowIn[] {
  const held = new Set(pastryOrderNumbers)
  return cakes.filter((c) => !c.orderRef || !held.has(c.orderRef))
}

const KIND_ORDER: Record<FeedItem["kind"], number> = { function: 0, set: 1, cake: 2 }

/** Day, then time (no time first, like an all-day entry), functions, then set menus, then cakes. */
export function sortFeed(items: FeedItem[]): FeedItem[] {
  return [...items].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.startMinutes ?? -1) - (b.startMinutes ?? -1) ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      a.title.localeCompare(b.title) ||
      a.id.localeCompare(b.id)
  )
}

export function buildFeed(input: {
  range: FeedRange
  invoices: InvoiceRowIn[]
  calendar: RawCalendarEvent[] | null
  cakes: CakeRowIn[]
  /** Pastry Orders rows in range, and every order number Pastry Orders holds. */
  pastry?: PastryFeedRow[]
  pastryOrderNumbers?: Iterable<string>
  /** Set lunches and brunches from Now Book It, already in range (src/lib/set-menus/rules.ts). */
  setMenus?: FeedItem[]
  /** Functions cancelled by a person, and the hello@ threads of the ones still on. */
  off?: OffFunction[]
  liveThreads?: ReadonlySet<string>
}): FeedItem[] {
  const invoiced = functionsFromInvoices(input.invoices, input.range)
  const fns = dropOffFunctions(
    mergeFunctions(invoiced, calendarEntries(input.calendar ?? [], input.range), input.calendar !== null),
    invoiced,
    input.off ?? [],
    input.liveThreads ?? new Set(),
    new Map((input.calendar ?? []).map((e) => [e.id ?? "", e.updated]))
  )
  const cakes = cakesNotInPastry(input.cakes, input.pastryOrderNumbers ?? [])
  return sortFeed([...fns, ...cakeItems(cakes, input.range), ...pastryItems(input.pastry ?? []), ...setMenusNotFunctions(input.setMenus ?? [], fns)])
}

/**
 * A group set menu booked as a function (invoice or calendar) already shows
 * as that function: the set menu card is left out when a function the same
 * day at Currumbin names the same guest.
 */
export function setMenusNotFunctions(sets: FeedItem[], fns: FeedItem[]): FeedItem[] {
  const site = (v: FeedVenue) => (v === "BURLEIGH" ? "B" : "C")
  // A stand in name ("hello@ booking") names no one.
  const named = (t: string) => !/^(?:hello@ booking|now book it booking)$/i.test(t.trim())
  return sets.filter((s) => !(named(s.title) && fns.some((f) => f.kind === "function" && f.date === s.date && site(f.venue) === site(s.venue) && looseNameLink(f.title, titleWords(s.title)))))
}
