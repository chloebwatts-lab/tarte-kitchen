/**
 * Set lunches and set brunches booked by email on hello@ (28 Dec 2026).
 *
 * Set menus are agreed in hello@ replies and the table is then entered in
 * Now Book It, usually without a note, so the booking itself rarely says
 * "set lunch". The reply that books it does:
 *   "We'll get the four of you booked in for 1pm on Boxing Day, Saturday 26
 *    December, with the set lunch and bottomless mimosas."
 *   "Perfect, we'll lock in 1:30pm on Saturday 5th December for 18 guests on
 *    the Set Lunch at $65pp."
 * These rules read one sent reply (our own words only, never the quoted
 * customer text) and say whether it books a set menu, for which day, time
 * and guests, or cancels a booking. An offer ("these options: Set Brunch
 * $49pp ... let us know which suits") is not a booking.
 *
 * The result is matched to its Now Book It booking (resolveMailSetMenu): the
 * guest's email address (only its hash is kept) or their name on the day.
 * A match gives the time, guests and status (cancelled there is cancelled
 * here); with no match the email's own day, time and guests stand, and the
 * note says it is not in Now Book It yet. Pure; the Gmail side is
 * ./mail-run.ts.
 */

import { bookingName, isLiveBooking, menuWord, minutesOf, safeRef, scrubContact, staffNotes, venueOf, type NbiBookingIn, type SetMenu, type SetMenuBooking, type SetMenuVenue } from "./rules"

/** One hello@ reply that booked a set menu, as kept between runs (no email address, only its hash). */
export interface MailSetMenu {
  thread: string
  msg: string
  /** ISO time the reply was sent */
  sentAt: string
  menu: SetMenu
  /** YYYY-MM-DD */
  date: string
  startMinutes: number | null
  pax: number | null
  /** The guest's name from the To line, or a stand in. */
  name: string
  venue: SetMenuVenue
  space: string | null
  /** sha256 hex of the guest's address, lower case, to find the Now Book It booking. */
  emailHash: string | null
  /** The sentence that booked it (contact details taken out). */
  sentence: string
  /** ISO time a later reply in the thread cancelled it. */
  cancelledAt: string | null
}

export type MailRead =
  | { kind: "booked"; menu: SetMenu; date: string; startMinutes: number | null; pax: number | null; venue: SetMenuVenue; space: string | null; sentence: string }
  | { kind: "cancelled" }
  | null

// ---------------------------------------------------------------------------
// Our own words

/** The reply's own text: quoted history, ">" lines and forwarded parts cut off; wrapped lines joined. */
export function ownText(body: string): string {
  let t = body.replace(/\r/g, "")
  const cuts = [
    /\n[^\n]{0,4}On [^\n]{0,200}(?:\n[^\n]{0,120})?wrote:/i,
    /\n-{2,}\s*Original Message/i,
    /\n_{8,}/,
    /\nFrom: [^\n]+\n(?:Sent|Date): /i,
    /\n-{2,}\s*Forwarded message/i,
  ]
  for (const re of cuts) {
    const m = re.exec(t)
    if (m) t = t.slice(0, m.index)
  }
  return t
    .split(/\n\s*\n/)
    .map((p) =>
      p
        .split("\n")
        .filter((l) => !/^\s*>/.test(l))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim()
    )
    .filter(Boolean)
    .join("\n")
}

/** Sentences, split on . ! ? followed by a space (so 12.30pm stays whole) and on paragraph breaks. */
export function sentencesOf(text: string): string[] {
  return text
    .split("\n")
    .flatMap((p) => p.split(/(?<=[.!?])\s+/))
    .map((s) => s.trim())
    .filter(Boolean)
}

// ---------------------------------------------------------------------------
// Booking, not offering

const MENTION = /\bset[\s-]*(lunch|brunch)(?:es)?\b|\b(lunch|brunch)\s+set[\s-]*menus?\b/i
const DENIED = /\b(?:no(?:\s+to)?|not(?:\s+(?:doing|having|getting|booking))?|without|instead\s+of|rather\s+than|cancel(?:l?ed|s)?|changed?\s+from)\s+(?:the\s+|a\s+|any\s+|your\s+)?set[\s-]*(?:lunch|brunch)/i
const BOOKED =
  /\b(?:booked\s+in|(?:book|booked)\s+(?:you|them|your\s+\w+)\s+in|(?:you(?:'|\u2019)?re|you\s+are|they(?:'|\u2019)?re)\s+(?:all\s+)?(?:booked|confirmed|locked\s+in)|(?:have|got)\s+(?:you|your\s+(?:booking|group|table|party))\s+(?:down|booked|confirmed|in)|lock(?:ed)?\s+(?:you\s+|it\s+|that\s+)?in|pencil(?:led)?\s+(?:you\s+)?in|(?:all\s+)?noted\s+for|(?:booking|reservation|table)\s+(?:is|has\s+been)\s+(?:now\s+)?(?:confirmed|made|entered|updated|changed|moved)|(?:i|we)(?:\s+have|'ve|\u2019ve)\s+(?:now\s+)?(?:booked|confirmed|updated|moved|changed)\s+(?:you|your|the|it))\b/i
/** An offer or a question, not a booking. */
const OFFERING = /\?|\b(?:let\s+(?:us|me)\s+know|just\s+reply|reply\s+with|once\s+you|if\s+you(?:'d|\u2019d|\s+would)?\s+(?:like|prefer)|would\s+you\s+like|which\s+(?:option|one|suits)|happy\s+to\s+(?:check|hold|look)|options?\s*:|we\s+can\s+(?:offer|do)|available|availability|could\s+(?:do|offer)|if\s+that\s+suits)\b/i

/** A sentence that says no to the set menu, or looks back: "fully booked", "isn't running", "only for groups of 10", "you were booked in". */
const DECLINED =
  /\b(?:can(?:'|\u2019)?t(?!\s+wait)|cannot(?!\s+wait)|can\s+not(?!\s+wait)|unable|(?:isn|aren|wasn)(?:'|\u2019)?t\s+running|not\s+running|no\s+longer|only\s+(?:for|available|runs?|on)|fully\s+booked|booked\s+out|unfortunately|sorry(?!\s+(?:for|about)\s+(?:the|my|our)\s+(?:slow|late|delayed)?\s*(?:reply|response|delay|wait))|not\s+available|unavailable|were\s+booked|was\s+booked|had\s+booked)\b/i

const CANCELLED =
  /\b(?:(?:i|we)(?:\s+have|'ve|\u2019ve)\s+(?:now\s+)?cancel(?:l)?ed|cancel(?:l)?ed\s+(?:your|the|this)\s+(?:booking|reservation|table)|(?:booking|reservation|table)\s+(?:is|has\s+been|was)\s+(?:now\s+)?cancel(?:l)?ed)\b/i

// ---------------------------------------------------------------------------
// Day, time, guests

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
const DAY_FIRST = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\b(?:,?\\s+(20\\d{2}))?`, "i")
const MONTH_FIRST = new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(20\\d{2}))?`, "i")
const NUMERIC = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?\b/
const NAMED_DAYS: [RegExp, number, number][] = [
  [/\bboxing\s+day\b/i, 12, 26],
  [/\bchristmas\s+eve\b/i, 12, 24],
  [/\bchristmas\s+day\b/i, 12, 25],
  [/\bnew\s+year(?:'|\u2019)?s\s+eve\b/i, 12, 31],
  [/\bnew\s+year(?:'|\u2019)?s\s+day\b/i, 1, 1],
  [/\baustralia\s+day\b/i, 1, 26],
]

const iso = (y: number, m: number, d: number): string | null => {
  const t = new Date(Date.UTC(y, m - 1, d))
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null
}

/**
 * The day a sentence names. Without a year: the first one no more than 60
 * days before the reply (Boxing Day in a 3 January reply is the one just
 * gone). Nothing more than 9 months after the reply counts.
 */
export function dayIn(text: string, sentDay: string): string | null {
  let m: number | null = null
  let d: number | null = null
  let y: number | null = null
  const a = DAY_FIRST.exec(text)
  const b = MONTH_FIRST.exec(text)
  const n = NUMERIC.exec(text)
  if (a) [d, m, y] = [Number(a[1]), MONTHS[a[2].slice(0, 3).toLowerCase()], a[3] ? Number(a[3]) : null]
  else if (b) [m, d, y] = [MONTHS[b[1].slice(0, 3).toLowerCase()], Number(b[2]), b[3] ? Number(b[3]) : null]
  else if (n) [d, m, y] = [Number(n[1]), Number(n[2]), n[3] ? Number(n[3].length === 2 ? `20${n[3]}` : n[3]) : null]
  else {
    const named = NAMED_DAYS.find(([re]) => re.test(text))
    if (named) [m, d] = [named[1], named[2]]
  }
  if (!m || !d) return null
  const ceiling = new Date(Date.parse(`${sentDay}T00:00:00Z`) + 270 * 86_400_000).toISOString().slice(0, 10)
  const within = (day: string | null) => (day && day <= ceiling ? day : null)
  if (y) return within(iso(y, m, d))
  // The first of last year's, this year's and next year's that is no more than 60 days before the reply.
  const sentYear = Number(sentDay.slice(0, 4))
  const floor = new Date(Date.parse(`${sentDay}T00:00:00Z`) - 60 * 86_400_000).toISOString().slice(0, 10)
  const day = [sentYear - 1, sentYear, sentYear + 1].map((yy) => iso(yy, m as number, d as number)).find((c) => c !== null && c >= floor) ?? null
  return within(day)
}

/** The first clock time in a sentence ("1pm", "12:30pm", "9.30am", "midday"), as minutes. */
export function timeIn(text: string): number | null {
  const m = /\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/i.exec(text)
  if (m) {
    let h = Number(m[1])
    const min = Number(m[2] ?? 0)
    if (h < 1 || h > 12 || min > 59) return null
    if (/pm/i.test(m[3]) && h < 12) h += 12
    if (/am/i.test(m[3]) && h === 12) h = 0
    return h * 60 + min
  }
  return /\b(?:midday|noon)\b/i.test(text) ? 12 * 60 : null
}

const WORD_NUMBERS: Record<string, number> = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14,
  fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40,
}
const NUM = `(\\d{1,3}|${Object.keys(WORD_NUMBERS).join("|")})`
const GUESTS = [
  new RegExp(`\\b${NUM}\\s+(?:adults|guests|people|persons|pax|ppl)\\b`, "i"),
  new RegExp(`\\b(?:the|all)\\s+${NUM}\\s+of\\s+you\\b`, "i"),
  new RegExp(`\\b${NUM}\\s+of\\s+you\\b`, "i"),
  new RegExp(`\\b(?:table|party|group|booking)\\s+(?:of|for)\\s+${NUM}\\b`, "i"),
]

/** How many guests a sentence names (adults when it splits adults from children). */
export function guestsIn(text: string): number | null {
  for (const re of GUESTS) {
    const m = re.exec(text)
    if (!m) continue
    const v = /^\d+$/.test(m[1]) ? Number(m[1]) : WORD_NUMBERS[m[1].toLowerCase()]
    if (v > 0 && v <= 300) return v
  }
  return null
}

/** Where a sentence puts it. */
function placeIn(text: string): { venue: SetMenuVenue; space: string | null } {
  if (/\bburleigh\b/i.test(text)) return { venue: "BURLEIGH", space: null }
  if (/\btea\s+garden\b/i.test(text)) return { venue: "TEA_GARDEN", space: "Tea Garden" }
  if (/\bhideout\b/i.test(text)) return { venue: "BEACH_HOUSE", space: "The Hideout" }
  return { venue: "BEACH_HOUSE", space: null }
}

/**
 * What one of our sent replies says: it books a set menu (with the day it
 * names; time and guests when it names them), it cancels a booking, or
 * neither. The day, time and guests are looked for in the booking sentence
 * first, then in the sentence before and after it.
 */
export function readSetMenuReply(body: string, sentIso: string): MailRead {
  const sents = sentencesOf(ownText(body))
  const sentDay = new Date(Date.parse(sentIso) + 10 * 3_600_000).toISOString().slice(0, 10)
  for (let i = 0; i < sents.length; i++) {
    const s = sents[i]
    const mention = MENTION.exec(s)
    if (!mention || DENIED.test(s) || DECLINED.test(s) || !BOOKED.test(s) || OFFERING.test(s)) continue
    const near = [s, sents[i - 1] ?? "", sents[i + 1] ?? ""]
    const date = near.map((t) => dayIn(t, sentDay)).find(Boolean) ?? null
    if (!date) continue
    const menu: SetMenu = (mention[1] ?? mention[2]).toLowerCase() === "brunch" ? "brunch" : "lunch"
    const startMinutes = near.map(timeIn).find((t) => t !== null) ?? null
    const pax = near.map(guestsIn).find((g) => g !== null) ?? null
    return { kind: "booked", menu, date, startMinutes, pax, ...placeIn(near.join(" ")), sentence: scrubContact(s).replace(/\s*[\u2013\u2014]\s*/g, ", ").slice(0, 300) }
  }
  return sents.some((s) => CANCELLED.test(s)) ? { kind: "cancelled" } : null
}

// ---------------------------------------------------------------------------
// Tarte Inbox's booking tasks

/**
 * Tarte Inbox writes a to-do list for each hello@ booking thread
 * (inbox_threads.meta.bookingTasks), for instance "Make sure the Sunday 10
 * January 2027, 9am Tea Garden booking shows 16 guests on the Set Brunch".
 * When the guest names the set menu and our reply only says "all noted",
 * this is where it shows. Tasks are written from the draft reply, so only a
 * settled one counts: no asks, checks, ifs or pending items. A task that
 * cancels a booking ("Cancel the Boxing Day booking") is a cancel, but not
 * one that removes a duplicate or a maybe.
 */
export function readBookingTasks(tasks: readonly string[], processedIso: string): MailRead {
  const day = new Date(Date.parse(processedIso) + 10 * 3_600_000).toISOString().slice(0, 10)
  let cancelled = false
  for (const raw of tasks) {
    const t = String(raw ?? "").replace(/\s+/g, " ").trim()
    if (!t) continue
    const mention = MENTION.exec(t)
    if (/^(?:cancel|remove|delete)\b/i.test(t)) {
      if ((mention || /\bbooking\b/i.test(t)) && !/\b(?:duplicate|double|extra|second|hold\s+only|if\s+one\s+was|re-?book\w*|move\w*|chang\w*|instead|swap\w*|replac\w*)\b/i.test(t)) cancelled = true
      continue
    }
    if (!mention || DENIED.test(t) || DECLINED.test(t) || TASK_UNSURE.test(t) || !/\bbooking\b/i.test(t)) continue
    const date = dayIn(t, day)
    if (!date) continue
    const menu: SetMenu = (mention[1] ?? mention[2]).toLowerCase() === "brunch" ? "brunch" : "lunch"
    return { kind: "booked", menu, date, startMinutes: timeIn(t), pax: guestsIn(t), ...placeIn(t), sentence: scrubContact(t).replace(/\s*[\u2013\u2014]\s*/g, ", ").slice(0, 300) }
  }
  return cancelled ? { kind: "cancelled" } : null
}

/** A to-do that is not settled yet: asks, checks, ifs, pending, offers. */
const TASK_UNSURE = /\?|\b(?:ask|asks|check|confirm|confirms|confirming|confirmation|whether|if|pending|once|offer|suggest|enquir\w*|unless|might|maybe)\b|\bmay\b(?!\s+\d)(?<!\d(?:st|nd|rd|th)?\s+may)/i

/** "(Jo Bloggs)" or "for Jo Bloggs" in a task. */
export function nameInTask(task: string): string | null {
  const m = /\(([A-Z][a-z'\u2019-]+(?:\s+[A-Z][a-z'\u2019-]+)+)\)/.exec(task) ?? /\bfor\s+([A-Z][a-z'\u2019-]+\s+[A-Z][a-z'\u2019-]+)\b/.exec(task)
  return m ? m[1] : null
}

/**
 * Booking tasks as kept set menus, one per thread, for the threads no hello@
 * reply already covers (a reply is what we said; the task is second hand).
 * A cancel task after a reply's booking cancels it.
 */
export function withTaskSetMenus(mail: readonly MailSetMenu[], tasks: readonly { thread: string; processedIso: string; tasks: string[] }[]): MailSetMenu[] {
  const out = new Map(mail.map((m) => [m.thread, { ...m }]))
  for (const t of tasks) {
    const read = readBookingTasks(t.tasks, t.processedIso)
    if (!read) continue
    const was = out.get(t.thread)
    if (read.kind === "cancelled") {
      if (was && !was.cancelledAt && Date.parse(was.sentAt) < Date.parse(t.processedIso)) out.set(t.thread, { ...was, cancelledAt: t.processedIso })
      continue
    }
    if (was) continue
    const named = t.tasks.map((x) => nameInTask(String(x))).find(Boolean)
    out.set(t.thread, {
      thread: t.thread,
      msg: "tasks",
      sentAt: t.processedIso,
      menu: read.menu,
      date: read.date,
      startMinutes: read.startMinutes,
      pax: read.pax,
      name: named ?? "hello@ booking",
      venue: read.venue,
      space: read.space,
      emailHash: null,
      sentence: read.sentence,
      cancelledAt: null,
    })
  }
  return [...out.values()]
}

/** A hello@ booking that is off: its thread, its day ("" when not known) and when it was cancelled ("" when not known). */
export interface CancelledBooking {
  thread: string
  date: string
  at: string
  /** hello@ has a deposit invoice made after the cancel: booked again. */
  again?: boolean
}

/**
 * Set menus on a thread whose booking for that day was cancelled after hello@
 * booked it are off. Only the same thread and the same day: a guest who swaps a
 * high tea for a set lunch is still coming to the lunch. When the cancel has no
 * day or no time, or hello@ booked it again after it, the set menu stays on and
 * comes back in `unsure` for the daily check (30 Dec 2026).
 *
 * A record read from a to-do (msg "tasks") has no time of its own: Tarte Inbox
 * moves the thread's time whenever it is opened or labelled, so a later one is
 * not a new booking. It is off, and in `unsure` with `on: false` so that is said.
 */
export function cancelThreads(recs: readonly MailSetMenu[], cancelled: readonly CancelledBooking[]): { recs: MailSetMenu[]; unsure: { rec: MailSetMenu; why: string; on: boolean }[] } {
  const unsure: { rec: MailSetMenu; why: string; on: boolean }[] = []
  const out = recs.map((r) => {
    if (r.cancelledAt) return r
    const on = cancelled.filter((x) => x.thread === r.thread && (!x.date || x.date === r.date))
    const dated = on.filter((x) => !!x.date && !!x.at && !x.again)
    const off = dated.find((x) => Date.parse(r.sentAt) <= Date.parse(x.at)) ?? (r.msg === "tasks" ? dated[0] : undefined)
    if (off) {
      if (Date.parse(r.sentAt) > Date.parse(off.at)) unsure.push({ rec: r, on: false, why: "the booking was cancelled, hello@ still has a to-do for it" })
      return { ...r, cancelledAt: off.at }
    }
    if (on.length) unsure.push({ rec: r, on: true, why: on.some((x) => x.again || (!!x.date && !!x.at)) ? "cancelled, then booked again in hello@" : "a booking on the same email thread was cancelled, and it does not say which day" })
    return r
  })
  return { recs: out, unsure }
}

// ---------------------------------------------------------------------------
// Matching to Now Book It

/** "Jo Bloggs <jo@example.com>, hello@tarte.com.au" to the guest's address and name (never a tarte.com.au one). */
export function guestOf(toHeader: string): { email: string; name: string | null } | null {
  for (const part of toHeader.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)) {
    const m = part.match(/^\s*(?:"?([^"<]*?)"?\s*)?<([^>]+)>\s*$/) ?? part.match(/^\s*()([^\s<>]+@[^\s<>]+)\s*$/)
    if (!m) continue
    const email = m[2].trim().toLowerCase()
    if (!email.includes("@") || /@tarte\.com\.au$/.test(email)) continue
    const name = (m[1] ?? "").replace(/\s+/g, " ").trim()
    return { email, name: name && !name.includes("@") ? name : null }
  }
  return null
}

const words = (s: string): string[] => s.toLowerCase().split(/[^a-z\u00c0-\u024f]+/).filter((w) => w.length >= 3)

/**
 * The Now Book It booking a hello@ reply booked: the same address on the
 * day the email names (or, moved, the one live booking of the same size
 * for that address within a week; another of their tables is not it), else
 * on that day
 * a booking whose surname is in the guest's name, else (no name to go on,
 * or a group of 8 or more) on that day the one booking within 45 minutes
 * and 2 guests of what the email says. High teas never match.
 */
export function matchNbi(rec: MailSetMenu, rows: readonly (NbiBookingIn & { emailHash?: string | null })[]): NbiBookingIn | null {
  const restaurant = rows.filter((r) => !/high\s*tea/i.test(r.service ?? ""))
  const gap = (d: string) => Math.abs(Date.parse(`${d}T00:00:00Z`) - Date.parse(`${rec.date}T00:00:00Z`)) / 86_400_000
  const byMail = rec.emailHash ? restaurant.filter((r) => r.emailHash === rec.emailHash && gap(r.date) <= 7) : []
  const sameDay = byMail.filter((r) => r.date === rec.date)
  if (sameDay.length) return [...sameDay].sort((a, b) => Number(isLiveBooking(b.status)) - Number(isLiveBooking(a.status)))[0]
  // Moved to another day: only the one booking of the same size (a guest's other table is not it).
  if (rec.pax !== null) {
    const moved = byMail.filter((r) => r.pax === rec.pax && isLiveBooking(r.status))
    if (moved.length === 1) return moved[0]
  }
  if (byMail.length) return null
  const guest = rec.name === "hello@ booking" ? [] : words(rec.name)
  const byName = guest.length ? restaurant.filter((r) => r.date === rec.date && words(r.lastName ?? "").some((w) => guest.includes(w))) : []
  if (byName.length === 1) return byName[0]
  if (byName.length > 1 && rec.pax) {
    const same = byName.filter((r) => r.pax === rec.pax)
    if (same.length === 1) return same[0]
  }
  // By shape only when the email gives no name to go on, or for a group big enough to stand out.
  if (byName.length || rec.pax === null || rec.startMinutes === null || (guest.length && rec.pax < 8)) return null
  const start = rec.startMinutes
  const byShape = restaurant.filter((r) => {
    const t = minutesOf(r.time)
    return r.date === rec.date && isLiveBooking(r.status) && t !== null && Math.abs(t - start) <= 45 && Math.abs(r.pax - (rec.pax ?? 0)) <= 2
  })
  return byShape.length === 1 ? byShape[0] : null
}

/** A hello@ set menu as a set menu booking: Now Book It's time, guests and status when it is there. */
export function resolveMailSetMenu(rec: MailSetMenu, nbi: NbiBookingIn | null): SetMenuBooking {
  const key = `M${safeRef(rec.thread)}`
  const agreed = `${menuWord(rec.menu)} agreed by email on hello@.`
  if (nbi) {
    const seat = nbi.seat?.trim() ? nbi.seat.trim() : null
    return {
      key,
      feedId: `mail:${safeRef(rec.thread)}`,
      nbiRef: nbi.ref,
      menu: rec.menu,
      live: isLiveBooking(nbi.status) && !rec.cancelledAt,
      firm: true,
      date: nbi.date,
      startMinutes: minutesOf(nbi.time) ?? rec.startMinutes,
      pax: nbi.pax > 0 ? nbi.pax : (rec.pax ?? 0),
      name: bookingName(nbi),
      venue: seat ? venueOf(nbi) : rec.venue === "BURLEIGH" || /burleigh/i.test(nbi.service) ? venueOf(nbi) : rec.venue,
      space: seat ?? rec.space,
      notes: [agreed, staffNotes(nbi)].filter(Boolean).join(" "),
      source: "hello_email",
    }
  }
  return {
    key,
    feedId: `mail:${safeRef(rec.thread)}`,
    nbiRef: null,
    menu: rec.menu,
    live: !rec.cancelledAt,
    // A booking task with no Now Book It booking behind it: a card to check, no pastries yet.
    firm: rec.msg !== "tasks",
    date: rec.date,
    startMinutes: rec.startMinutes,
    pax: rec.pax ?? 0,
    name: rec.name,
    venue: rec.venue,
    space: rec.space,
    notes: rec.msg === "tasks" ? `${agreed} Not found in Now Book It yet, check the booking. Inbox note: "${rec.sentence}"` : `${agreed} Not found in Now Book It yet, check the booking. Our reply: "${rec.sentence}"`,
    source: "hello_email",
  }
}

// ---------------------------------------------------------------------------
// What is kept between runs (AppSetting "setMenuMail")

export interface MailStore {
  v: 1
  /** Gmail message id to when it was sent (ms): read once, never again. */
  seen: Record<string, number>
  /** The latest set menu booking each hello@ thread holds. */
  threads: Record<string, MailSetMenu>
  /** The latest cancel each thread has had, kept even before its booking is read (replies are read newest first). */
  cancels: Record<string, string>
}

export const emptyStore = (): MailStore => ({ v: 1, seen: {}, threads: {}, cancels: {} })

export function parseStore(raw: string | null | undefined): MailStore {
  try {
    const j = JSON.parse(raw ?? "") as Partial<MailStore>
    if (j && j.v === 1 && j.seen && typeof j.seen === "object" && j.threads && typeof j.threads === "object")
      return { v: 1, seen: { ...j.seen }, threads: { ...j.threads }, cancels: j.cancels && typeof j.cancels === "object" ? { ...j.cancels } : {} }
  } catch {
    // fall through
  }
  return emptyStore()
}

/**
 * One read reply into the store. A booking replaces the thread's booking
 * only when it is the later reply (a change of day or time); a cancel counts
 * only when it came after the booking it cancels.
 */
export function applyReply(
  store: MailStore,
  msg: { id: string; thread: string; sentIso: string; guest: { name: string | null; emailHash: string | null } },
  read: MailRead
): "booked" | "cancelled" | null {
  const sentMs = Date.parse(msg.sentIso)
  store.seen[msg.id] = sentMs
  if (!read) return null
  const was = store.threads[msg.thread]
  if (read.kind === "cancelled") {
    // Kept for the thread whatever was read before it, so an older booking reply read later still sees it.
    const last = store.cancels[msg.thread]
    if (!last || Date.parse(last) < sentMs) store.cancels[msg.thread] = msg.sentIso
    if (!was || Date.parse(was.sentAt) > sentMs) return null
    store.threads[msg.thread] = { ...was, cancelledAt: was.cancelledAt && Date.parse(was.cancelledAt) > sentMs ? was.cancelledAt : msg.sentIso }
    return "cancelled"
  }
  if (was && Date.parse(was.sentAt) > sentMs) return null
  const cancel = store.cancels[msg.thread]
  store.threads[msg.thread] = {
    thread: msg.thread,
    msg: msg.id,
    sentAt: msg.sentIso,
    menu: read.menu,
    date: read.date,
    startMinutes: read.startMinutes,
    pax: read.pax,
    name: (msg.guest.name ?? "").trim().slice(0, 80) || "hello@ booking",
    venue: read.venue,
    space: read.space,
    emailHash: msg.guest.emailHash,
    sentence: read.sentence,
    // Cancelled only by a cancel after this reply; a later booking reply means it is on again.
    cancelledAt: cancel && Date.parse(cancel) > sentMs ? cancel : null,
  }
  return "booked"
}

/** Days gone by two weeks and replies older than the search window are let go. */
export function pruneStore(store: MailStore, today: string, nowMs: number, keepDays: number): MailStore {
  const floor = new Date(Date.parse(`${today}T00:00:00Z`) - 14 * 86_400_000).toISOString().slice(0, 10)
  const threads = Object.fromEntries(Object.entries(store.threads).filter(([, r]) => r.date >= floor))
  const oldest = nowMs - (keepDays + 10) * 86_400_000
  const seen = Object.fromEntries(Object.entries(store.seen).filter(([, ms]) => ms >= oldest))
  const cancels = Object.fromEntries(Object.entries(store.cancels).filter(([, at]) => Date.parse(at) >= oldest))
  return { v: 1, seen, threads, cancels }
}
