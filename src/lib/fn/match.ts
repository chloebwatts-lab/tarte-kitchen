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
 * Matching (30 Dec 2026): a booking is written to a function only when it is
 * certain, the same hello@ thread or the same email address on the same day. A
 * name, a guest count or an invoice number is only a maybe: it goes on the
 * daily check for a person, and nothing is written.
 */

import type { FlagDraft, FlagFix, FixField } from "./flags"
import { PAID_STATES, clock, dmy, firstWord, likelyPm, minutesOf, nameOverlap, nameWords, num, parseTimeLabel, plain, spaceKey, standingInvoices, styleFromPackage, unsentDrafts, validDay, venueOf, type FnVenue } from "./shared"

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
  /** A verified payment names this invoice (bookingsFromInbox fills it in). */
  paidHere?: boolean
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
  /** The customer said no in the thread (the calendar guard's record). */
  declined: boolean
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
  /** Deposit invoices a later one on the same thread replaced (the team sent it again with new numbers). */
  superseded: string[]
  /** Newer deposit invoices nobody can say were sent (unsentDrafts): only in `refs` and on the daily check, they change nothing. */
  drafts: { number: string; date: string }[]
  /** Customer says they paid and the inbox has not found it. */
  claimed: { amount: number | null; at: string }[]
  /** Payments the inbox matched to a bank line. */
  verified: { amount: number | null; at: string; ref: string }[]
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : "")

export function isTestThread(threadId: string, name: string | null | undefined): boolean {
  return threadId.startsWith("fn:claude-test") || /^test\b/i.test(name ?? "")
}

/**
 * What one invoice asks for as its deposit: the flat amount, else the deposit %
 * of its own total, else the whole of it. tarte-inbox treats a missing deposit %
 * as 50% (`deposit_pct ?? 50` in its sweep, PDF and emails); a table booking has
 * no deposit, it is paid up front.
 */
export function depositAsk(r: Pick<InboxInvoiceRow, "amount" | "editable">, base = r.amount): { amount: number; pct: number | null; flat: boolean; saveTheDate: boolean } {
  const ed = r.editable ?? {}
  const flat = num(ed.flat_deposit_amount) ?? 0
  const pct = num(ed.deposit_pct) ?? (str(ed.booking_type) === "table_booking" ? null : 50)
  const saveTheDate = flat > 0 && !((num(ed.per_person_price) ?? 0) > 0 && (num(ed.guests) ?? 0) > 0)
  return { amount: flat > 0 ? flat : pct && pct > 0 && pct < 100 ? Math.round(base * pct) / 100 : base, pct, flat: flat > 0, saveTheDate }
}

/**
 * Deposit invoices that a later one on the same thread replaced: both ask for a
 * deposit on the same day's event. A save-the-date is never replaced (its $500
 * and the 50% that follows are two payments), nor is one whose own money came in.
 */
function replacedDeposits(list: InboxInvoiceRow[], pays: InboxPaymentRow[]): string[] {
  const std = list.filter((r) => r.kind === "standard" && !depositAsk(r).saveTheDate).sort((a, b) => b.id - a.id)
  const stands = std[0]
  if (!stands) return []
  const money = (n: string) => pays.filter((p) => p.status === "verified" && p.invoiceNumber === n).map((p) => p.amount ?? 0)
  const kept = money(stands.number)
  return std
    .slice(1)
    .filter((r) => validDay(r.editable?.event_date) === validDay(stands.editable?.event_date))
    // Paid on its own, with nothing in on the later one: it stands.
    .filter((r) => (num(r.editable?.amount_paid) ?? 0) <= 0 || (num(stands.editable?.amount_paid) ?? 0) > 0)
    // The same bank line recorded against both numbers is one payment, not two.
    .filter((r) => money(r.number).every((a) => kept.includes(a)))
    .map((r) => r.number)
}

export function bookingsFromInbox(invoices: InboxInvoiceRow[], payments: InboxPaymentRow[] = []): InboxBooking[] {
  const threads = new Map<string, InboxInvoiceRow[]>()
  for (const r of invoices) {
    if (!r.threadId || !/^TARTE-\d{4}-\d{5}$/.test(r.number)) continue
    if (isTestThread(r.threadId, r.customerName)) continue
    threads.set(r.threadId, [...(threads.get(r.threadId) ?? []), r])
  }
  const out: InboxBooking[] = []
  for (const [threadId, rows] of threads) {
    const paidFor = new Set(payments.filter((p) => p.threadId === threadId && p.status === "verified" && (p.amount ?? 0) > 0).map((p) => p.invoiceNumber))
    const all = rows.map((r) => ({ ...r, paidHere: paidFor.has(r.number) })).sort((a, b) => b.id - a.id)
    // Booked again after a cancel: only the invoices since then count, and the money on them.
    const { list: stand, again } = standingInvoices(all)
    const drafts = unsentDrafts(stand)
    const list = stand.filter((r) => !drafts.includes(r))
    const main = list.find((r) => r.kind === "standard") ?? list[0]
    const ed = main.editable ?? {}
    const time = parseTimeLabel(ed.time_label)
    const space = str(ed.venue_space)
    const pkg = str(ed.package_name)
    const place = venueOf(space, pkg)
    const guests = num(ed.guests)
    const allPays = payments.filter((p) => p.threadId === threadId && !(again && all.some((r) => r.cancelled && r.number === p.invoiceNumber)))
    const superseded = replacedDeposits(list, allPays)
    // A payment recorded against a replaced invoice is the same money as on the one that stands.
    const pays = allPays.filter((p) => !(p.status === "verified" && p.invoiceNumber && superseded.includes(p.invoiceNumber)))
    const total = Math.max(0, ...list.filter((r) => !superseded.includes(r.number)).map((r) => r.amount))
    // The deposit comes from the first invoice's total, not a later balance invoice's.
    const ask = depositAsk(main, main.amount > 0 ? main.amount : total)
    const verifiedSum = pays.filter((p) => p.status === "verified").reduce((s, p) => s + (p.amount ?? 0), 0)
    out.push({
      threadId,
      refs: all.map((r) => r.number).sort(),
      mainRef: main.number,
      name: plain(str(ed.customer_name) || main.customerName || "", 200),
      email: (str(ed.customer_email) || main.customerEmail || "").toLowerCase(),
      // The newest invoice left the day out: the booking keeps the day it had.
      date: validDay(ed.event_date) || list.map((r) => validDay(r.editable?.event_date)).find(Boolean) || "",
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
      cancelled: !again && list.some((r) => r.cancelled || r.bookingState === "cancelled"),
      sent: list.some((r) => r.sentSeen),
      guardLive: list.some((r) => r.guardState === "live"),
      declined: list.some((r) => r.guardState === "declined"),
      total,
      // Money the inbox has seen: its bank feed amount, or the payments it verified, whichever is more (never both added).
      paid: Math.max(0, verifiedSum, ...list.map((r) => num(r.editable?.amount_paid) ?? 0)),
      deposit: ask.amount,
      depositPct: ask.pct,
      saveTheDate: ask.saveTheDate,
      bookingState: again && main.bookingState === "cancelled" ? "" : (main.bookingState ?? ""),
      createdAt: list.map((r) => r.createdAt).sort().pop() ?? "",
      rank: list[0].id,
      invoices: list,
      superseded,
      drafts: drafts.map((r) => ({ number: r.number, date: validDay(r.editable?.event_date) })),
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

export type MatchHow = "thread" | "email"

export interface Link {
  fnId: string
  threadId: string
  how: MatchHow
}

/** A booking that looks like a function but is not certain: written nowhere, listed on the daily check for a person. */
export interface MaybeSame {
  fnId: string
  name: string
  threadId: string
  why: string
}

export interface WrongRef {
  fnId: string
  ref: string
  belongsTo: string
  date: string
}

const isOn = (f: Pick<FnLite, "status">) => f.status !== "cancelled" && f.status !== "hidden"
const named = (f: FnLite) => `${f.name} ${f.customerName}`

/**
 * hello@ has a deposit invoice on this thread that the cancelled function never
 * had: booked again after it was cancelled. (The scan keeps `refs` up to date
 * while a function is on, and stops when it is cancelled.) `deposits` are the
 * thread's deposit invoices only: the inbox makes balance invoices by itself, so
 * a new one of those is not a new booking.
 */
export function bookedAgain(f: Pick<FnLite, "refs">, deposits: readonly string[]): boolean {
  return deposits.some((r) => !f.refs.includes(r))
}

/**
 * The same person and day, but plainly not the same event: another space, or
 * more than an hour and a half apart (a planner with two events on one day).
 */
function apart(f: Pick<FnLite, "space" | "venue" | "start">, b: Pick<InboxBooking, "space" | "venue" | "start">): boolean {
  const [s, t] = [spaceKey(f.space || f.venue), spaceKey(b.space || b.venue)]
  if (s && t && s !== t) return true
  const [x, y] = [minutesOf(f.start), minutesOf(b.start)]
  return x != null && y != null && Math.abs(x - y) > 90
}

export function depositNumbers(b: Pick<InboxBooking, "invoices">): string[] {
  return b.invoices.filter((i) => i.kind === "standard").map((i) => i.number)
}

/**
 * The function a booking certainly is, or null. Only a certain match may write
 * to a function (30 Dec 2026, after looser ones moved one customer's money onto
 * another's): the same hello@ thread, or the same email address on the same
 * day. A cancelled function is only ever its own thread on its own day, and not
 * once hello@ has booked it again. Anything else is maybeSame, below.
 */
export function certainMatch(fns: readonly FnLite[], b: InboxBooking): { f: FnLite; how: MatchHow } | null {
  const holders = fns.filter((f) => f.status !== "hidden" && f.threads.includes(b.threadId))
  const on = holders.filter(isOn)
  const that = on.filter((f) => !!f.date && f.date === b.date)
  if (that.length) return { f: [...that].sort((x, y) => Number(y.refs.includes(b.mainRef)) - Number(x.refs.includes(b.mainRef)) || x.id.localeCompare(y.id))[0], how: "thread" }
  const off = holders.find((f) => f.status === "cancelled" && !!f.date && f.date === b.date && !bookedAgain(f, depositNumbers(b)))
  if (off) {
    // One still on that was given this very invoice ("Same booking" on the daily check) is it all the same.
    const told = on.filter((f) => f.refs.includes(b.mainRef))
    return told.length === 1 ? { f: told[0], how: "thread" } : on.length ? null : { f: off, how: "thread" }
  }
  if (on.length) return on.length === 1 ? { f: on[0], how: "thread" } : null
  if (!b.email || !b.date) return null
  const same = fns.filter((f) => isOn(f) && f.date === b.date && f.customerEmail.trim().toLowerCase() === b.email && !apart(f, b))
  return same.length === 1 ? { f: same[0], how: "email" } : null
}

/**
 * The function a booking might be, with the reason in words, or null when
 * nothing points to one. Only functions still on: a new booking is never held
 * back because it looks like a cancelled one.
 */
export function maybeSame(fns: readonly FnLite[], b: InboxBooking): Omit<MaybeSame, "threadId"> | null {
  let best: { score: number; f: FnLite; why: string } | null = null
  for (const f of fns) {
    if (!isOn(f)) continue
    const sameDay = !!f.date && f.date === b.date
    const mail = f.customerEmail.trim().toLowerCase()
    // The whole name on it counts as two words, however short ("Jo Sample").
    const whole = /\S\s+\S/.test(b.name) && named(f).toLowerCase().includes(b.name.trim().toLowerCase())
    const shared = Math.max(nameOverlap(named(f), b.name), whole ? 2 : 0)
    const first = !!firstWord(b.name) && nameWords(named(f)).includes(firstWord(b.name))
    // It has its own email thread and the addresses differ: a first name in common is two people.
    const other = f.threads.length > 0 && !!mail && !!b.email && mail !== b.email && shared < 2
    const say = (score: number, why: string) => {
      if (!best || score > best.score) best = { score, f, why }
    }
    if (f.threads.includes(b.threadId)) say(6, "same email thread")
    else if (f.refs.some((r) => b.refs.includes(r)) && (sameDay || shared > 0 || first)) say(5, "its invoice number is on that one")
    else if (mail && mail === b.email && (sameDay || !f.date || !b.date)) say(4, !sameDay ? "same email, but one has no day" : apart(f, b) ? "same email and day, but another space or time" : "same email and day")
    else if (sameDay && (shared > 0 || first) && !other) say(3, shared > 1 ? "same name and day" : "a name in common, same day")
    else if (sameDay && f.pax != null && f.pax === b.pax && (!f.venue || !b.venue || f.venue === b.venue) && !f.threads.length) say(2, "same day and guest count")
  }
  const hit = best as { score: number; f: FnLite; why: string } | null
  return hit ? { fnId: hit.f.id, name: hit.f.name || "a function", why: hit.why } : null
}

/**
 * Every booking against every function: the certain links, the ones that only
 * might be, and invoice numbers sitting on someone else's function (Georgia
 * sometimes attached another customer's PDF).
 */
export function linkBookings(fns: readonly FnLite[], bookings: readonly InboxBooking[]): { links: Link[]; maybes: MaybeSame[]; wrongRefs: WrongRef[] } {
  const links: Link[] = []
  const maybes: MaybeSame[] = []
  const wrongRefs: WrongRef[] = []
  // Its own thread says another day now: the booking moved. The same address on
  // the old day is then no longer certainly this one (it is asked about, or its own).
  const movedAway = (f: FnLite) => {
    const own = bookings.filter((x) => !x.cancelled && !!x.date && f.threads.includes(x.threadId))
    // Not one that is another function's day (two days booked on the same emails).
    const away = own.filter((x) => x.date !== f.date && !fns.some((g) => g.id !== f.id && isOn(g) && g.date === x.date && g.threads.includes(x.threadId)))
    return away.length > 0 && !own.some((x) => x.date === f.date)
  }
  for (const b of bookings) {
    const found = certainMatch(fns, b)
    const sure = found && found.how === "email" && movedAway(found.f) ? null : found
    if (sure) links.push({ fnId: sure.f.id, threadId: b.threadId, how: sure.how })
    else {
      const m = maybeSame(fns, b)
      if (m) maybes.push({ ...m, threadId: b.threadId })
    }
    for (const f of fns) {
      if (!isOn(f) || f.id === sure?.f.id || f.threads.includes(b.threadId) || (!!f.date && f.date === b.date)) continue
      if (nameOverlap(named(f), b.name) > 0 || (!!firstWord(b.name) && nameWords(named(f)).includes(firstWord(b.name)))) continue
      for (const r of f.refs.filter((x) => b.refs.includes(x))) wrongRefs.push({ fnId: f.id, ref: r, belongsTo: b.name, date: b.date })
    }
  }
  return { links, maybes, wrongRefs }
}

/** A yes or money is in for it, wherever that was marked. */
const hasYes = (b: InboxBooking) => b.confirmed || b.paid > 0 || PAID_STATES.includes(b.bookingState)

/**
 * The booking whose details stand for the function: the latest thread with a
 * real guest count. A quote the customer turned down, or one never sent, says
 * nothing about the booking beside it. When they are for different days, one
 * with a yes or money in decides, not a newer quote nobody has answered.
 */
export function primaryBooking(list: InboxBooking[]): InboxBooking | null {
  if (!list.length) return null
  const live = list.filter((b) => !b.cancelled)
  const real = live.filter((b) => hasYes(b) || (!b.declined && (b.sent || b.guardLive)))
  const all = real.length ? real : live.length ? live : list
  const sure = new Set(all.map((b) => b.date).filter(Boolean)).size > 1 ? all.filter(hasYes) : []
  const pool = sure.length ? sure : all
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
    ["space", f.space, b.space],
    ["style", f.style, b.style],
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
    // A person's space and package stand too: the invoice words them its own way.
    if (field === "customerName" || field === "customerEmail" || field === "space" || field === "style") continue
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
    status: b.confirmed || b.paid > 0 || PAID_STATES.includes(b.bookingState) ? "confirmed" : "tbc",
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
  return hasYes(b)
}

/**
 * Does this invoice belong in Functions? Every invoice sent from hello@ with an
 * event date still to come (Shawna, 16 Dec 2026): booked ones as confirmed, a
 * save-the-date or quote nobody has answered yet as TBC. Before that only booked
 * ones made a function, so an unpaid save-the-date never showed. Not one the
 * customer turned down, and not a draft nobody has sent.
 */
export function isFunctionInvoice(b: InboxBooking, fromDay: string): boolean {
  if (isBooked(b, fromDay)) return true
  if (b.cancelled || b.declined || !b.date || b.date < fromDay) return false
  return b.sent || b.guardLive
}

/** An invoice sent with no event date on it: nothing to put on a day, so it stays an enquiry. */
export function isOpenQuote(b: InboxBooking): boolean {
  return !b.cancelled && !b.declined && !b.date && !b.confirmed && b.paid <= 0 && (b.sent || b.guardLive)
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
