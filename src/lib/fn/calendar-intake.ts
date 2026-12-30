/**
 * Functions from the team's hello@ calendar, and the daily check (Shawna,
 * 16 Dec 2026). Before this the scan read invoices only, so a save-the-date
 * the team typed on the calendar with no invoice never reached Functions
 * (Sun 31 Jan 2027). Pure: scan-plan.ts runs it, scan.ts reads and writes.
 *
 *  - An entry from today on that is a hold, a save-the-date or a booking, and
 *    names no function, makes one: TBC unless the title says money is in.
 *  - A function made that way follows its entry until an invoice turns up or
 *    a person changes the field.
 *  - An entry marked CANCELLED, or one that says deposit paid on a TBC
 *    function, raises a flag. Nothing is cancelled by itself.
 *  - Enquiries, options, filming and regular high teas never make a
 *    function: they are listed on the Functions page instead.
 *  - An entry has a name and a day, never an email address, so an entry only
 *    counts as a function already on when the name is plainly the same, one
 *    entry to one function (`covered`). Every other entry is made into a
 *    function or listed with the reason: none is passed over (30 Dec 2026).
 */

import type { RawCalendarEvent } from "@/lib/functions/calendar"
import { isTeamBooking, toFunctionEvent } from "@/lib/functions/calendar"
import { linkScore, matchCalendar, sameGuests, sameStart, spaceClash, type CalEntry, type DiffFunction, type DiffOther } from "./calendar-diff"
import type { FlagDraft } from "./flags"
import { calendarFnId, clock, hhmm, minutesOf, nameWords, parseTimeLabel, plain, shortDay, styleFromPackage } from "./shared"

export type EntryKind = "booking" | "enquiry" | "high_tea" | "other"

/** What a calendar title says it is. "booking" makes a function; the rest are only listed. */
export function classifyEntry(title: string): { kind: EntryKind; status: "confirmed" | "tbc" } {
  const t = title.replace(/\s+/g, " ").trim()
  const tbc = { kind: "other" as EntryKind, status: "tbc" as const }
  if (/\benquir(?:y|ies)\b/i.test(t) || /^(?:tbc\b[\s:.,-]*)?options?\b/i.test(t)) return { ...tbc, kind: "enquiry" }
  if (/\bregular\s+(?:high\s*tea|booking|seating|table)/i.test(t)) return { ...tbc, kind: "high_tea" }
  if (/\b(?:filming|film shoot|photo\s*shoot|staff meeting|team meeting|training|interview|maintenance|annual leave|closed)\b/i.test(t)) return tbc
  if (/\bdeposit\b(?:\s+invoice)?\s+(?:paid|rec\w*d)\b|\b(?:paid in full|fully paid|balance (?:paid|rec\w*d))\b|^\s*(?:booked|confirmed)\b/i.test(t)) return { kind: "booking", status: "confirmed" }
  const held = /\btbc\b|^\s*hold\b|\bon hold\b|\btentative\b|\bsave\s*(?:the\s*)?date\b|\bpencil/i.test(t)
  // The Hideout and a private or whole-venue Tea Garden are only ever booked as functions.
  const space = /\bhideout\b|\bwhole\s+venue\b|\bprivate\b|\bfunction\b|\bcheck bank\b|\bdeposit invoiced\b/i.test(t)
  return held || space ? { ...tbc, kind: "booking" } : tbc
}

const LEAD = /^\s*(?:tbc|hold(?:\s*\([^)]*\))?|tentative|save\s*(?:the\s*)?date|deposit\s+paid|paid in full|fully paid|check bank|booked|confirmed)\b\)?\s*[-:,\u2013\u2014]*\s*/i

/** "TBC Save the Date - Jo Sample Hideout High Tea 12:30pm" to "Jo Sample Hideout High Tea". */
export function entryName(title: string): string {
  let t = title
  for (let i = 0; i < 5 && LEAD.test(t); i++) t = t.replace(LEAD, "")
  t = t
    .replace(/\((?:deposit|invoice|tbc|hold|tentative)[^)]*\)/gi, " ")
    .replace(/[~]?\b\d+\s*(?:-\s*\d+\s*)?(?:pax|guests|people)\b/gi, " ")
    .replace(/\b\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?\s*(?:-|to)\s*\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)\b/gi, " ")
    .replace(/\b\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)\b/gi, " ")
    .replace(/\s*\btbc\s*$/i, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,:-]+|[\s,:-]+$/g, "")
  return plain(t, 200)
}

export interface CalendarFunction {
  id: string
  eventId: string
  title: string
  name: string
  date: string
  start: string
  finish: string
  pax: number | null
  venue: string
  space: string
  style: string
  status: "confirmed" | "tbc"
}

const VENUE_WORDS: Record<string, string> = { BEACH_HOUSE: "Beach House", TEA_GARDEN: "Tea Garden", BURLEIGH: "Burleigh" }

export function functionFromEntry(raw: RawCalendarEvent, c: CalEntry): CalendarFunction {
  const title = (raw.summary ?? "").replace(/\s+/g, " ").trim()
  const both = /hideout/i.test(title) && /\b(?:tea garden|tg)\b/i.test(title)
  const typed = parseTimeLabel(title)
  const at = c.item.startMinutes
  const end = raw.end?.dateTime ? new Date(Date.parse(raw.end.dateTime) + 10 * 3_600_000).toISOString().slice(11, 16) : ""
  const start = at != null ? hhmm(at) : typed.start
  const eventId = c.item.id.replace(/^cal:/, "")
  return {
    id: calendarFnId(eventId),
    eventId,
    title,
    name: entryName(title) || "Function",
    date: c.item.date,
    start,
    finish: at != null && end && (minutesOf(end) ?? 0) > at ? end : typed.finish,
    pax: c.item.guests,
    // Both spaces held: the Tea Garden is the one Now Book It has to be blocked for.
    venue: both ? "Tea Garden" : (VENUE_WORDS[c.item.venue] ?? "Beach House"),
    space: both ? "Tea Garden and The Hideout" : (c.space ?? ""),
    style: both || !c.space ? "" : styleFromPackage(title, c.space),
    status: classifyEntry(title).status,
  }
}

export interface MissingItem {
  /**
   * What the buttons remember: "cal:<event id>" or "inv:<TARTE number>", then
   * "|" and what was said about it (the reason, the function, the day, and
   * whether it was booked). Ticked off is ticked off for that only: when the
   * customer pays or the day moves it is listed again. See checkKey, checkSource.
   */
  key: string
  date: string
  text: string
  /** "check": a person has to say. "off": cancelled, turned down or hidden. "twice": a second entry for a function that is on. The last two are folded away, listed so nothing goes missing in silence. */
  kind: EntryKind | "invoice" | "check" | "off" | "twice"
  /** The function it might be. */
  fnId?: string
  /** Can be added from the list (it has a day). */
  canAdd: boolean
}

export function checkKey(source: string, said: { why: string; fnId?: string; date: string; booked?: boolean }): string {
  return `${source}|${[said.why, said.fnId, said.date, said.booked ? "booked" : ""].filter(Boolean).join(":")}`
}

/** The calendar entry or invoice a daily check key is about: "cal:abc|same:fn_1" to { cal: "abc" }. */
export function checkSource(key: string): { cal?: string; inv?: string } {
  const base = key.split("|")[0]
  return base.startsWith("cal:") ? { cal: base.slice(4) } : base.startsWith("inv:") ? { inv: base.slice(4) } : {}
}

export interface IntakeFn extends DiffFunction {
  source?: string
  finish?: string
  manual?: string[]
  /** A hello@ invoice is linked: the invoice decides the details, not the calendar. */
  hasInvoice?: boolean
  /** When a person cancelled it, null when not known. */
  cancelledAt?: string | null
}

export interface Intake {
  creates: CalendarFunction[]
  updates: { fnId: string; title: string; changes: { field: "date" | "start" | "finish" | "pax" | "venue" | "space"; from: string | number | null; to: string | number | null }[] }[]
  flags: FlagDraft[]
  missing: MissingItem[]
  /** Entries that are a function already on, one to one. */
  covered: { eventId: string; fnId: string }[]
}

const isLive = (f: DiffFunction) => f.status !== "cancelled" && f.status !== "hidden"

/** Words in names and titles that say what a booking is, not whose (on top of shared.ts' own list). */
const EVENT_WORDS = new Set(
  "bridal hens hen wedding sprinkle reveal gender anniversary farewell work team corporate event group booking option options whole venue deposit paid invoice invoiced date save hold tentative tbc beach house kids communion day days mother mothers father fathers valentine valentines melbourne cup gold coast australia christmas xmas easter nye eve end staff annual monthly section baptism christening graduation reunion drinks morning afternoon breakfast dinner guests pax people year years new confirmed booked check bank from indoor outside inside table tables filming enquiry enquiries regular seating".split(" ")
)
const SHORT_WORDS = new Set("am pm st nd rd th tg bh of in at on to by or is no la re vs an as up".split(" "))
/** The words that name a person: shared.ts' own list, plus short first names (Jo, Li), less what a booking is. */
function personWords(text: string): string[] {
  const short = text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => /^[a-z]{2}$/.test(w) && !SHORT_WORDS.has(w))
  return [...new Set([...nameWords(text), ...short])].filter((w) => !EVENT_WORDS.has(w))
}
/** The same word, give or take a plural or possessive ("Whitmores"). */
const sameWord = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 5 && (a.startsWith(b) || b.startsWith(a)) && Math.abs(a.length - b.length) <= 2)

/** Both say a number and it is not the same one. Said on one side only: nothing against it. */
const differs = (f: DiffFunction, c: CalEntry) =>
  (f.pax != null && c.item.guests != null && !sameGuests(f, c.item.guests)) || (!!f.start && c.item.startMinutes != null && !sameStart(f, c.item.startMinutes))

/**
 * How sure an entry is a function on its day. "sure": it quotes the invoice
 * number, or the names agree (two words the same, or one with the start or the
 * guests), with nothing against it: not another space, and not a further name on
 * both ("Acme Cup Day" is not "Zenith Cup Day", Kate Brown is not Kate Smith).
 * "other": one word in common and a different name on each. "maybe": anything
 * else that points to it.
 */
export function entryTie(f: DiffFunction, c: CalEntry): { tie: "sure" | "maybe" | "other" | "none"; rank: number } {
  if (f.date !== c.item.date) return { tie: "none", rank: 0 }
  if ((f.refs ?? []).some((r) => r && c.text.includes(r))) return { tie: "sure", rank: 100 }
  const theirs = personWords(c.item.title)
  const ours = personWords(`${f.name} ${f.customerName ?? ""}`)
  const shared = ours.filter((w) => theirs.some((t) => sameWord(t, w)))
  const details = Number(sameStart(f, c.item.startMinutes)) + Number(sameGuests(f, c.item.guests))
  const two = ours.length > shared.length && theirs.some((t) => !ours.some((w) => sameWord(t, w)))
  const rank = 10 * shared.length + details
  if (shared.length && !two && !spaceClash(f, c) && (shared.length >= 2 || details > 0)) return { tie: "sure", rank }
  if (shared.length) return { tie: two && shared.length === 1 ? "other" : "maybe", rank }
  return linkScore(c.item.title, ours) > 0 ? { tie: "maybe", rank: details } : { tie: "none", rank: 0 }
}

/** Cancelled before the time of a cancel was kept: nothing is taken off by it, a person says. */
export const NO_CANCEL_TIME = "cancelled in Functions, but not known when, so the venue still sees it. If it is off, open it, set it to TBC and cancel it again"

/** Has the entry been changed on the calendar since the function was cancelled here? Yes when it cannot be told. */
export function changedSinceCancel(updated: string | undefined, cancelledAt: string | null | undefined): boolean {
  const [u, c] = [Date.parse(updated ?? ""), Date.parse(cancelledAt ?? "")]
  return !(u <= c)
}

export function planCalendar(input: { from: string; to: string; functions: IntakeFn[]; events: RawCalendarEvent[]; others?: DiffOther[] }): Intake {
  const { from, to } = input
  const team = input.events.filter(isTeamBooking)
  const rawById = new Map(team.map((e) => [e.id ?? "", e]))
  const out: Intake = { creates: [], updates: [], flags: [], missing: [], covered: [] }

  // 1. A function the calendar made follows its entry, by the entry's own id
  // (so a hold moved to another day moves here too, not a second one).
  const known = new Map(input.functions.map((f) => [f.id, f]))
  const functions = input.functions.map((f) => ({ ...f }))
  const all = matchCalendar({ from, to, functions: [], events: team }).cal
  const entryOf = new Map(all.map((c) => [calendarFnId(c.item.id.replace(/^cal:/, "")), c]))
  for (const f of functions) {
    if (f.source !== "calendar" || !isLive(f)) continue
    const c = entryOf.get(f.id)
    if (!c) {
      if (f.date >= from && !f.hasInvoice) {
        out.flags.push({
          key: `${f.id}:calendar_gone:${f.date}`,
          functionId: f.id,
          kind: "calendar",
          reason: "This came from the hello@ calendar, and the entry is no longer there.",
          detail: "Taken off or marked cancelled on the calendar.",
          fixes: [{ label: "Cancel the function", kind: "set", field: "status", value: "cancelled" }, { label: "It is still on", kind: "keep" }],
          source: "scan",
        })
      }
      continue
    }
    if (f.hasInvoice) continue
    const want = functionFromEntry(rawById.get(c.item.id.replace(/^cal:/, "")) ?? {}, c)
    const changes: Intake["updates"][number]["changes"] = []
    for (const k of ["date", "start", "finish", "pax", "venue", "space"] as const) {
      const have = (f as unknown as Record<string, string | number | null | undefined>)[k] ?? (k === "pax" ? null : "")
      if (want[k] === "" || want[k] == null || want[k] === have || f.manual?.includes(k)) continue
      changes.push({ field: k, from: have, to: want[k] })
      ;(f as unknown as Record<string, unknown>)[k] = want[k]
    }
    if (changes.length) out.updates.push({ fnId: f.id, title: want.title, changes })
  }

  // 2. Which entry is which function, for certain, best first and one to one.
  const { cal, fnOf } = matchCalendar({ from, to, functions, events: team })
  const others = input.others ?? []
  const idOf = (c: CalEntry) => c.item.id.replace(/^cal:/, "")
  const entryFor = new Map<string, CalEntry>()
  const functionFor = new Map<CalEntry, IntakeFn>()
  const claim = (f: IntakeFn, c: CalEntry) => {
    entryFor.set(f.id, c)
    functionFor.set(c, f)
    out.covered.push({ eventId: idOf(c), fnId: f.id })
  }
  for (const f of functions) {
    const own = isLive(f) ? cal.find((c) => calendarFnId(idOf(c)) === f.id && c.item.date === f.date) : undefined
    if (own) claim(f, own)
  }
  const sure = functions
    .filter(isLive)
    .flatMap((f) => cal.map((c) => ({ f, c, ...entryTie(f, c) })))
    .filter((p) => p.tie === "sure")
    .sort((a, b) => b.rank - a.rank)
  for (const p of sure) if (!entryFor.has(p.f.id) && !functionFor.has(p.c)) claim(p.f, p.c)

  // The rest, each to one place: made into a function, or listed with the reason.
  for (const c of cal) {
    if (functionFor.has(c)) continue
    const id = idOf(c)
    const raw = rawById.get(id)
    const title = (raw?.summary ?? c.item.title).replace(/\s+/g, " ").trim()
    const what = classifyEntry(title)
    const list = (kind: MissingItem["kind"], why: string, words: string, canAdd: boolean, fnId?: string) =>
      out.missing.push({
        key: checkKey(`cal:${id}`, { why, fnId, date: c.item.date, booked: what.status === "confirmed" }),
        date: c.item.date,
        text: `${plain(title, 200)}${words ? ` (${words})` : ""}`,
        kind,
        canAdd,
        ...(kind === "check" && why === "same" && fnId ? { fnId } : {}),
      })
    const named = (f: { name: string }) => `"${plain(f.name, 80)}"`

    // The function this entry made.
    const made = known.get(calendarFnId(id))
    if (made && isLive(made)) {
      list("check", "day", `${named(made)} is on ${made.date ? shortDay(made.date) : "no day"} in Functions, the calendar says this day`, false, made.id)
      continue
    }
    if (made) {
      const word = made.status === "hidden" ? "hidden" : "cancelled"
      if (made.date !== c.item.date) list("check", "moved", `${word} in Functions${made.date ? ` on ${shortDay(made.date)}` : ""}, now on this day`, true, made.id)
      else if (word === "hidden") list(what.status === "confirmed" ? "check" : "off", "hidden", "hidden in Functions", true, made.id)
      else if (!made.cancelledAt) list("check", "notime", NO_CANCEL_TIME, true, made.id)
      else if (changedSinceCancel(raw?.updated, made.cancelledAt)) list("check", "changed", "cancelled in Functions, but the calendar was changed after that, so the venue still sees it. If it is off, mark it CANCELLED on the calendar", true, made.id)
      else list("off", "cancelled", "cancelled in Functions", true, made.id)
      continue
    }

    // The same booking on the calendar twice (all day and timed): one function is enough. Said by the
    // function, or by the entry that already is that function (the team types both the same way).
    const asFn = (x: CalEntry): DiffFunction | null => {
      const r = rawById.get(idOf(x))
      return r ? { ...functionFromEntry(r, x), refs: [] } : null
    }
    const twice = [...functions.filter(isLive), ...out.creates].find((f) => {
      if (f.date !== c.item.date) return false
      if (!differs(f, c) && entryTie(f, c).tie === "sure") return true
      const first = entryFor.get(f.id)
      const e = first ? asFn(first) : null
      return !!e && !spaceClash(f, c) && !differs(e, c) && entryTie(e, c).tie === "sure"
    })
    if (what.kind !== "booking") {
      const inNowBookIt = others.some((o) => o.date === c.item.date && (linkScore(c.item.title, nameWords(o.name)) > 0 || (o.pax != null && c.item.guests != null && o.pax === c.item.guests && (!o.start || c.item.startMinutes == null || minutesOf(o.start) === c.item.startMinutes))))
      list(what.kind, twice ? "twice" : "kind", twice ? `in Functions as ${named(twice)}` : inNowBookIt && what.kind !== "enquiry" ? "in Now Book It" : "", true, twice?.id)
      continue
    }
    if (twice) {
      const first = out.creates.find((x) => x.id === twice.id)
      if (first && raw) {
        // Made in this run from the other entry: what that one did not say comes from this one.
        const more = functionFromEntry(raw, c)
        if (!first.start) Object.assign(first, { start: more.start, finish: more.finish })
        first.pax ??= more.pax
        if (more.status === "confirmed") first.status = "confirmed"
      }
      list("twice", "twice", `second entry for ${named(twice)}`, true, twice.id)
      continue
    }
    // It might be one that is on. Not when that one has its own entry and these are two people, or
    // one person with two sittings (another time or number of guests): those are made.
    const pair = fnOf.get(c)
    const like = [...functions.filter(isLive), ...out.creates]
      .map((f) => ({ f, ...entryTie(f, c), taken: entryFor.has(f.id) || out.creates.some((x) => x.id === f.id) }))
      .filter((x) => x.tie === "maybe" || (x.tie === "other" && !x.taken) || (pair && isLive(pair) && pair.id === x.f.id && !x.taken))
      .sort((a, b) => b.rank - a.rank)[0]
    if (like) {
      list("check", "same", `might be the same booking as ${named(like.f)}`, true, like.f.id)
      continue
    }
    // Plainly one that was cancelled or hidden here on this day: said, not made again.
    const off = functions.find((f) => !isLive(f) && entryTie(f, c).tie === "sure")
    if (off) {
      const hid = off.status === "hidden"
      list(hid && what.status !== "confirmed" ? "off" : "check", hid ? "hidden" : "cancelled", `${named(off)} is ${hid ? "hidden" : "cancelled"} in Functions, but this is still on the calendar`, true, off.id)
      continue
    }
    if (raw) out.creates.push(functionFromEntry(raw, c))
    else list("check", "unread", "could not be read", false)
  }

  // 3. What the calendar says about functions that are on.
  const cancelled = input.events.filter((e) => e.status !== "cancelled" && /^\s*cancell?ed\b/i.test(e.summary ?? "") && isTeamBooking({ ...e, summary: (e.summary ?? "").replace(/^\s*cancell?ed\b[\s:-]*/i, "") }))
  for (const f of functions) {
    if (!isLive(f) || !f.date || f.date < from || f.date > to) continue
    const c = entryFor.get(f.id)
    if (c) {
      const raw = rawById.get(c.item.id.replace(/^cal:/, ""))
      const title = (raw?.summary ?? "").trim()
      if (f.status === "tbc" && classifyEntry(title).status === "confirmed") {
        out.flags.push({
          key: `${f.id}:calendar_paid:${c.item.id}`,
          functionId: f.id,
          kind: "calendar",
          reason: `Still TBC here, but the hello@ calendar says "${plain(title, 160)}".`,
          fixes: [{ label: "Mark confirmed", kind: "set", field: "status", value: "confirmed" }, { label: "Keep TBC", kind: "keep" }],
          source: "scan",
        })
      }
      continue
    }
    for (const e of cancelled) {
      const bare = (e.summary ?? "").replace(/^\s*cancell?ed\b[\s:-]*/i, "")
      const fe = toFunctionEvent({ ...e, summary: bare })
      if (!fe || fe.day !== f.date) continue
      const score = linkScore(bare, nameWords(`${f.name} ${f.customerName ?? ""}`))
      const space = /hideout/i.test(bare) ? "The Hideout" : /\b(?:tea garden|tg)\b/i.test(bare) ? "Tea Garden" : null
      if (score <= 0 || (score < 2 && spaceClash(f, { space }))) continue
      out.flags.push({
        key: `${f.id}:calendar_cancelled:${e.id ?? fe.day}`,
        functionId: f.id,
        kind: "calendar",
        reason: `The hello@ calendar says this is cancelled ("${plain(e.summary ?? "", 160)}"), but it is still on here.`,
        detail: "While it is on, Tarte Shifts shows it to the venue too.",
        fixes: [{ label: "Cancel the function", kind: "set", field: "status", value: "cancelled" }, { label: "It is still on", kind: "keep" }],
        source: "scan",
      })
      break
    }
  }
  return out
}

export function flagNewFromCalendar(c: CalendarFunction): FlagDraft {
  return {
    key: `${c.id}:new_from_calendar`,
    functionId: c.id,
    kind: "new",
    reason: `New from the hello@ calendar: "${plain(c.title, 200)}".`,
    detail: [c.status === "tbc" ? "Shown as TBC until it is confirmed" : "The calendar says it is booked", c.start ? clock(c.start) : "", c.pax ? `${c.pax} guests` : ""].filter(Boolean).join(", "),
    fixes: [{ label: "Looks right", kind: "keep" }, { label: "Not a function", kind: "hide" }],
    source: "scan",
  }
}
