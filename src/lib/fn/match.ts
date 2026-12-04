/**
 * The Functions scan's brain (Shawna's Step 2), pure so it is unit tested.
 *
 * Sources, in her order: invoices sent from hello@ (tarte-inbox's
 * inbox_invoices: package, guests, totals, the booking reference), payments
 * (the inbox's deposit sweep reads the Xero bank feed into amount_paid; the
 * customer's own "I've paid" lands in inbox_payments as claimed), the
 * enquiry (inbox_bookings + its thread), and Now Book It groups of 10+.
 * The hello@ calendar is a cross-check only (calendar.ts, never written).
 *
 * Matching: the booking reference (TARTE-YYYY-NNNNN) first, then the
 * customer's email and the day, then a name word and the day. A link made
 * on the day and guests alone is flagged, never trusted quietly.
 */

import type { FlagDraft, FlagFix, FixField } from "./flags"
import { clock, dmy, firstWord, likelyPm, nameOverlap, nameWords, num, parseTimeLabel, plain, styleFromPackage, validDay, venueOf, type FnVenue } from "./shared"

export interface InboxInvoiceRow {
  id: number
  number: string
  kind: string
  threadId: string
  customerName: string | null
  customerEmail: string | null
  amount: number
  createdAt: string
  editable: Record<string, unknown> | null
  sentSeen: boolean
  cancelled: boolean
  bookingState: string | null
  guardState: string | null
}

export interface InboxPaymentRow {
  threadId: string
  invoiceNumber: string | null
  amount: number | null
  status: string
  claimedAt: string | null
  verifiedAt: string | null
}

/** One function as the inbox sees it: every invoice on one hello@ thread. */
export interface InboxBooking {
  threadId: string
  refs: string[]
  mainRef: string
  name: string
  email: string
  date: string
  start: string
  finish: string
  pax: number | null
  pkg: string
  style: string
  venue: FnVenue
  space: string
  eventType: string
  dietaries: string
  addOns: string
  confirmed: boolean
  cancelled: boolean
  /** Invoice emailed from hello@ (seen in Sent). */
  sent: boolean
  /** The inbox's calendar guard still holds it as an open TBC (hello@ wrote last, under 30 days). */
  guardLive: boolean
  total: number
  paid: number
  /** The deposit asked for: the flat amount, else the deposit % of the total, else the total. */
  deposit: number
  depositPct: number | null
  /** Only a save-the-date deposit was invoiced (no guests x price yet). */
  saveTheDate: boolean
  bookingState: string
  createdAt: string
  /** Highest invoice id on the thread, for "latest thread wins". */
  rank: number
  invoices: InboxInvoiceRow[]
  /** Customer says they paid and the inbox has not found it. */
  claimed: { amount: number | null; at: string }[]
  /** Payments the inbox matched to a bank line. */
  verified: { amount: number | null; at: string; ref: string }[]
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : "")

export function isTestThread(threadId: string, name: string | null | undefined): boolean {
  return threadId.startsWith("fn:claude-test") || /^test\b/i.test(name ?? "")
}

export function bookingsFromInbox(invoices: InboxInvoiceRow[], payments: InboxPaymentRow[] = []): InboxBooking[] {
  const threads = new Map<string, InboxInvoiceRow[]>()
  for (const r of invoices) {
    if (!r.threadId || !/^TARTE-\d{4}-\d{5}$/.test(r.number)) continue
    if (isTestThread(r.threadId, r.customerName)) continue
    threads.set(r.threadId, [...(threads.get(r.threadId) ?? []), r])
  }
  const out: InboxBooking[] = []
  for (const [threadId, list] of threads) {
    list.sort((a, b) => b.id - a.id)
    const main = list.find((r) => r.kind === "standard") ?? list[0]
    const ed = main.editable ?? {}
    const time = parseTimeLabel(ed.time_label)
    const space = str(ed.venue_space)
    const pkg = str(ed.package_name)
    const place = venueOf(space, pkg)
    const flat = num(ed.flat_deposit_amount) ?? 0
    const pp = num(ed.per_person_price) ?? 0
    const guests = num(ed.guests)
    const pays = payments.filter((p) => p.threadId === threadId)
    const total = Math.max(0, ...list.map((r) => r.amount))
    // tarte-inbox treats a missing deposit % as 50% (`deposit_pct ?? 50` in its sweep, PDF and emails);
    // a table booking has no deposit, it is paid up front.
    const pct = num(ed.deposit_pct) ?? (str(ed.booking_type) === "table_booking" ? null : 50)
    // The deposit comes from the first invoice's total, not a later balance invoice's.
    const base = main.amount > 0 ? main.amount : total
    const deposit = flat > 0 ? flat : pct && pct > 0 && pct < 100 ? Math.round(base * pct) / 100 : base
    const verifiedSum = pays.filter((p) => p.status === "verified").reduce((s, p) => s + (p.amount ?? 0), 0)
    out.push({
      threadId,
      refs: list.map((r) => r.number).sort(),
      mainRef: main.number,
      name: plain(str(ed.customer_name) || main.customerName || "", 200),
      email: (str(ed.customer_email) || main.customerEmail || "").toLowerCase(),
      date: validDay(ed.event_date),
      start: time.start,
      finish: time.finish,
      pax: guests != null && guests > 0 ? Math.round(guests) : null,
      pkg,
      style: styleFromPackage(pkg, space),
      venue: place.venue,
      space: place.space || space,
      eventType: str(ed.event_type),
      dietaries: plain(str(ed.dietaries), 500),
      addOns: Array.isArray(ed.add_ons) ? ed.add_ons.map((a) => (typeof a === "string" ? a : str((a as Record<string, unknown>)?.name) || str((a as Record<string, unknown>)?.description))).filter(Boolean).join(", ") : "",
      confirmed: list.some((r) => r.editable?.customer_confirmed === true),
      cancelled: list.some((r) => r.cancelled || r.bookingState === "cancelled"),
      sent: list.some((r) => r.sentSeen),
      guardLive: list.some((r) => r.guardState === "live"),
      total,
      // Money the inbox has seen: its bank feed amount, or the payments it verified, whichever is more (never both added).
      paid: Math.max(0, verifiedSum, ...list.map((r) => num(r.editable?.amount_paid) ?? 0)),
      deposit,
      depositPct: pct,
      saveTheDate: flat > 0 && !(pp > 0 && (guests ?? 0) > 0),
      bookingState: main.bookingState ?? "",
      createdAt: list.map((r) => r.createdAt).sort().pop() ?? "",
      rank: list[0].id,
      invoices: list,
      claimed: pays.filter((p) => p.status === "claimed").map((p) => ({ amount: p.amount, at: p.claimedAt ?? "" })),
      verified: pays.filter((p) => p.status === "verified").map((p) => ({ amount: p.amount, at: p.verifiedAt ?? p.claimedAt ?? "", ref: p.invoiceNumber ?? "" })),
    })
  }
  return out
}

/** Money the inbox has seen for a booking, in words, for flags and the Invoices page. */
export function paymentEvidence(b: InboxBooking): { amount: number; how: string; at: string } | null {
  const verified = b.verified.reduce((s, v) => s + (v.amount ?? 0), 0)
  const amount = Math.max(b.paid, verified)
  if (amount > 0) return { amount, how: `$${amount} seen in the Xero bank feed (inbox ${b.mainRef})`, at: b.verified.map((v) => v.at).sort().pop() ?? "" }
  if (["deposit_paid", "paid", "balance_invoiced"].includes(b.bookingState)) return { amount: 0, how: `the inbox marked ${b.mainRef} "${b.bookingState.replace("_", " ")}"`, at: "" }
  return null
}

export interface FnLite {
  id: string
  name: string
  customerName: string
  customerEmail: string
  date: string
  start: string
  finish: string
  pax: number | null
  style: string
  venue: string
  space: string
  status: string
  refs: string[]
  threads: string[]
  manual: string[]
}

export type MatchHow = "ref" | "thread" | "email" | "name" | "day_pax"

export interface Link {
  fnId: string
  threadId: string
  how: MatchHow
}

export interface WrongRef {
  fnId: string
  ref: string
  belongsTo: string
  date: string
}

/** Score how sure a booking is this function. 0 = not it. */
export function linkScore(f: FnLite, b: InboxBooking): { score: number; how: MatchHow | null } {
  if (f.threads.includes(b.threadId)) return { score: 100, how: "thread" }
  const sameDay = !!f.date && f.date === b.date
  const words = nameOverlap(`${f.name} ${f.customerName}`, b.name) > 0 || (!!firstWord(b.name) && nameWords(`${f.name} ${f.customerName}`).includes(firstWord(b.name)))
  if (f.refs.some((r) => b.refs.includes(r))) {
    // A reference only counts when the booking is plausibly this function: Georgia sometimes attached another customer's PDF.
    if (sameDay || words) return { score: 95, how: "ref" }
    return { score: 0, how: null }
  }
  if (f.customerEmail && b.email && f.customerEmail === b.email && (sameDay || !f.date || !b.date)) return { score: 80, how: "email" }
  if (sameDay && words) return { score: 70, how: "name" }
  if (sameDay && f.pax != null && f.pax === b.pax && (!f.venue || !b.venue || f.venue === b.venue)) return { score: 30, how: "day_pax" }
  return { score: 0, how: null }
}

/**
 * Link every booking to at most one function (a function may take several
 * threads: a save-the-date thread and the live one). Highest score first.
 * A day-and-guests link is only taken when it is the one candidate that day.
 */
export function linkBookings(fns: FnLite[], bookings: InboxBooking[]): { links: Link[]; wrongRefs: WrongRef[] } {
  const pairs: { f: FnLite; b: InboxBooking; score: number; how: MatchHow }[] = []
  const wrongRefs: WrongRef[] = []
  for (const f of fns) {
    if (f.status === "hidden") continue
    for (const b of bookings) {
      const { score, how } = linkScore(f, b)
      if (score > 0 && how) pairs.push({ f, b, score, how })
      else if (f.refs.some((r) => b.refs.includes(r))) {
        for (const r of f.refs.filter((x) => b.refs.includes(x))) wrongRefs.push({ fnId: f.id, ref: r, belongsTo: b.name, date: b.date })
      }
    }
  }
  pairs.sort((a, b) => b.score - a.score || b.b.rank - a.b.rank)
  const takenThread = new Set<string>()
  const links: Link[] = []
  for (const p of pairs) {
    if (takenThread.has(p.b.threadId)) continue
    if (p.how === "day_pax") {
      const rivals = pairs.filter((q) => q.b.threadId === p.b.threadId && q.how === "day_pax").length
      const others = pairs.filter((q) => q.f.id === p.f.id && q.score > 30).length
      if (rivals > 1 || others > 0) continue
    }
    takenThread.add(p.b.threadId)
    links.push({ fnId: p.f.id, threadId: p.b.threadId, how: p.how })
  }
  return { links, wrongRefs }
}

/** The booking whose details stand for the function: the latest thread with a real guest count. */
export function primaryBooking(list: InboxBooking[]): InboxBooking | null {
  if (!list.length) return null
  const live = list.filter((b) => !b.cancelled)
  const pool = live.length ? live : list
  return [...pool].sort((a, b) => Number(!!b.pax && !b.saveTheDate) - Number(!!a.pax && !a.saveTheDate) || b.rank - a.rank)[0]
}

export interface FieldChange {
  field: FixField | "dietText" | "extras" | "eventType"
  from: string | number | null
  to: string | number | null
}

const FIELD_WORDS: Record<string, string> = {
  date: "date",
  start: "start time",
  finish: "finish time",
  pax: "guests",
  style: "package",
  venue: "venue",
  customerEmail: "customer email",
  customerName: "customer name",
}

function show(field: string, v: string | number | null): string {
  if (v == null || v === "") return "nothing"
  if (field === "date") return dmy(String(v))
  if (field === "start" || field === "finish") return clock(String(v))
  return String(v)
}

/**
 * Compare a function with what its invoice says. Empty fields on the function
 * are filled; fields nobody set by hand follow the invoice; a field a person
 * set and the invoice now disagrees with is a flag with both values to pick.
 * `seen` is what the scan read last time, so an old disagreement a manager
 * already settled is not raised again for the same value.
 */
export function compareWithInvoice(
  f: FnLite,
  b: InboxBooking,
  seen: Record<string, unknown> | null
): { fill: FieldChange[]; flags: FlagDraft[]; seen: Record<string, unknown> } {
  const fill: FieldChange[] = []
  const flags: FlagDraft[] = []
  const next: Record<string, unknown> = {}
  const pairs: [FixField, string | number | null, string | number | null][] = [
    ["date", f.date, b.date],
    ["start", f.start, b.start],
    ["finish", f.finish, b.finish],
    ["pax", f.pax, b.saveTheDate ? null : b.pax],
    ["venue", f.venue, b.venue],
    ["customerEmail", f.customerEmail, b.email],
    ["customerName", f.customerName, b.name],
  ]
  for (const [field, have, said] of pairs) {
    if (said == null || said === "") continue
    next[field] = said
    if (have === said) continue
    // Georgia's 12 hour finish ("02:00" for 2pm) is raised once, by the row check, not again here.
    if (field === "finish" && typeof have === "string" && likelyPm(f.start, have) === said) continue
    const isManual = f.manual.includes(field) && have != null && have !== ""
    if (!isManual) {
      fill.push({ field, from: have, to: said })
      continue
    }
    // The customer's name and email differ for good reasons (a partner booked it): note, never flag.
    if (field === "customerName" || field === "customerEmail") continue
    // Georgia's style and the invoice's package wording rarely line up word for word: not a disagreement.
    if (field === "venue" && !have) continue
    const fixes: FlagFix[] = [
      { label: `Use ${show(field, said)}`, kind: "set", field, value: said },
      { label: `Keep ${show(field, have)}`, kind: "keep" },
    ]
    flags.push({
      key: `${f.id}:${field}:${said}`,
      functionId: f.id,
      kind: field === "pax" ? "pax" : field === "date" ? "date" : field === "venue" ? "venue" : "time",
      reason: `Sources disagree on the ${FIELD_WORDS[field] ?? field}: invoice ${b.mainRef} says ${show(field, said)}, the function says ${show(field, have)}.`,
      detail: seen && seen[field] !== undefined && seen[field] !== said ? `The invoice changed from ${show(field, seen[field] as string | number | null)}.` : "",
      fixes,
      source: "scan",
    })
  }
  if (b.dietaries) next.dietText = b.dietaries
  if (b.addOns) next.extras = b.addOns
  if (b.eventType) next.eventType = b.eventType
  return { fill, flags, seen: next }
}

/** A brand new function from an invoice the team never put in Georgia's app. */
export function functionFromBooking(b: InboxBooking): Omit<FnLite, "id"> & {
  customerName: string
  eventType: string
  dietText: string
  extras: string
  source: string
} {
  return {
    name: [b.name, b.eventType && !b.name.toLowerCase().includes(b.eventType.toLowerCase()) ? b.eventType : ""].filter(Boolean).join(" ") || b.mainRef,
    customerName: b.name,
    customerEmail: b.email,
    date: b.date,
    start: b.start,
    finish: b.finish,
    pax: b.saveTheDate ? null : b.pax,
    style: b.style,
    venue: b.venue,
    space: b.space,
    status: b.confirmed || b.paid > 0 ? "confirmed" : "tbc",
    refs: b.refs,
    threads: [b.threadId],
    manual: [],
    eventType: b.eventType,
    dietText: b.dietaries,
    extras: b.addOns,
    source: "scan",
  }
}

/** Should an unlinked booking become a function? Confirmed or money in, not cancelled, from `fromDay` on. */
export function isBooked(b: InboxBooking, fromDay: string): boolean {
  if (b.cancelled || !b.date || b.date < fromDay) return false
  return b.confirmed || b.paid > 0 || ["deposit_paid", "paid"].includes(b.bookingState)
}

/** An invoice sent but not confirmed, still open: a quote, shown as an enquiry. */
export function isOpenQuote(b: InboxBooking, fromDay: string): boolean {
  if (b.cancelled || (b.date && b.date < fromDay)) return false
  return !isBooked(b, fromDay) && b.sent && b.guardLive
}

export interface EnquiryRow {
  bookingId: number
  threadId: string
  state: string
  name: string
  email: string
  pax: number | null
  date: string
  venue: string
  createdAt: string
  threadState: string | null
  lastAction: string | null
  lastAt: string | null
  category: string | null
}

/** Shawna's enquiry statuses from the inbox's own record of the thread. */
export function enquiryStatus(e: EnquiryRow, hasQuote: boolean): "new" | "replied" | "quote_sent" | "deposit_paid" | "declined" | null {
  if (["dismissed_by_staff", "auto_archived", "noreply_skipped"].includes(e.threadState ?? "")) return "declined"
  if (e.threadState === "handled_manual" && e.lastAction === "draft_removed_by_staff") return null
  if (["deposit_paid", "paid"].includes(e.state)) return "deposit_paid"
  if (hasQuote) return "quote_sent"
  if (e.threadState === "sent_by_human" || e.lastAction === "followup_sent") return "replied"
  return "new"
}

export const ENQUIRY_STATUS_WORDS: Record<string, string> = {
  new: "New, no reply",
  replied: "Replied",
  package_sent: "Package sent",
  quote_sent: "Quote sent",
  deposit_paid: "Deposit paid",
  declined: "Declined",
  booked: "Booked",
}

/** A Xero "Payment has been made by <payer> for <us> for 1,530.00 AUD" notice in accounts@. */
export interface AccountsPayment {
  id: string
  at: string
  payer: string
  amount: number
  link: string
}

/** Payer and amount from a Xero payment notice subject, or null. "Fwd:" is fine. */
export function parseXeroPayment(subject: string): { payer: string; amount: number } | null {
  const m = subject.match(/payment has been made by (.+?) for .+ for ([\d,]+(?:\.\d{1,2})?)\s*AUD/i)
  if (!m) return null
  const amount = Number(m[2].replace(/,/g, ""))
  if (!Number.isFinite(amount) || amount <= 0) return null
  return { payer: m[1].trim(), amount }
}

const COMPANY = /\b(pty|ltd|limited|the|trust|atf|trading|as|co|inc|group)\b/gi

/**
 * Does a payer look like this function's customer? A name word in common
 * ("Kate Whitmore" / "K Whitmore"), or the payer's company squashed together
 * is the customer's email domain ("Everyday Massive Pty Ltd" / @everydaymassive.com).
 */
export function payerMatches(f: { name: string; customerName: string; customerEmail: string }, p: AccountsPayment): boolean {
  const payer = p.payer.replace(COMPANY, " ").replace(/\s+/g, " ").trim()
  if (!payer) return false
  if (nameOverlap(`${f.name} ${f.customerName}`, payer) > 0) return true
  const domain = (f.customerEmail.split("@")[1] ?? "").split(".")[0].toLowerCase()
  const squashed = payer.toLowerCase().replace(/[^a-z0-9]/g, "")
  if (domain && !/^(gmail|hotmail|outlook|icloud|yahoo|live|bigpond|me|mac|msn|aol|proton|protonmail|griffithuni|optusnet)$/.test(domain) && squashed.length >= 5 && (domain.includes(squashed) || squashed.includes(domain))) return true
  return false
}

export interface NbiRow {
  ref: string
  date: string
  time: string
  service: string
  pax: number
  name: string
  status: string
  seat: string
  notes: string
}

/** Now Book It groups of 10 or more, as their own type (Shawna: show, never merge into functions). */
export function nbiGroups(rows: NbiRow[], from: string, to: string): NbiRow[] {
  return rows
    .filter((r) => r.pax >= 10 && r.date >= from && r.date <= to && !/cancel|no.?show/i.test(r.status))
    .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))
}
