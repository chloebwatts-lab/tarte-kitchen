/**
 * Functions against the team's hello@ Google Calendar (Shawna's Calendar
 * screen, "Google Calendar differences"). Pure and read only: the calendar is
 * a cross-check, never a source. Emails and invoices win, so nothing here
 * changes a function; it only lists what does not line up, in plain words.
 *
 * Matching is the loose matching the upcoming events feed already uses
 * (src/lib/upcoming/merge.ts): same Brisbane day, and the calendar title names
 * the function (a name word as a whole word, at the start of a title word, or
 * a 4+ letter word inside another), best match first, one to one. A booking
 * reference quoted on the calendar entry is a certain match. When a day is
 * left with one function and one calendar entry, they are the same when the
 * start time or the guest numbers tie them and nothing is against it.
 */

import type { RawCalendarEvent } from "@/lib/functions/calendar"
import { calendarEntries, looseNameLink, nameScore } from "@/lib/upcoming/merge"
import { clock, hhmm, minutesOf, nameWords, shortDay, spaceKey, validDay } from "./shared"

export interface DiffFunction {
  id: string
  name: string
  date: string
  start: string
  pax: number | null
  venue: string
  status: string
  arrive?: string
  kidsPax?: number
  space?: string
  refs?: string[]
  /** The function may be called something else ("Baby Shower"): the customer's name ties it to its entry too. */
  customerName?: string
}

/** Things that are not functions but may be on the calendar (Now Book It groups, dated enquiries). */
export interface DiffOther {
  date: string
  name: string
  pax: number | null
  start?: string
}

export type CalendarDiffKind = "calendar_only" | "functions_only" | "pax" | "time" | "cancelled"

export interface CalendarDiff {
  kind: CalendarDiffKind
  date: string
  text: string
  /** "" when the difference is a calendar entry with no function. */
  functionId: string
  /** Google event id, "" when the function is not on the calendar. */
  calendarId: string
}

export type CalEntry = ReturnType<typeof calendarEntries>[number]

const KIND_ORDER: Record<CalendarDiffKind, number> = { cancelled: 0, pax: 1, time: 2, functions_only: 3, calendar_only: 4 }

function titleWords(title: string): string[] {
  return title.toLowerCase().split(/[^a-zÀ-ɏ]+/).filter(Boolean)
}

/** A name word at the start of a title word ("Whitmore" in "Whitmores"). */
export function wordStartLink(title: string, words: string[]): boolean {
  const t = titleWords(title)
  return words.some((w) => w.length >= 3 && t.some((x) => x.startsWith(w)))
}

/** How strongly a calendar title names something: 0 is no link. */
export function linkScore(title: string, words: string[]): number {
  const whole = nameScore(title, words)
  if (whole > 0) return whole
  if (wordStartLink(title, words)) return 1
  if (looseNameLink(title, words)) return 0.5
  return 0
}

export function spaceClash(f: DiffFunction, c: Pick<CalEntry, "space">): boolean {
  const a = spaceKey(f.space || f.venue)
  const b = spaceKey(c.space)
  return !!a && !!b && a !== b
}

export function sameGuests(f: DiffFunction, guests: number | null): boolean {
  if (f.pax == null || guests == null) return false
  return guests === f.pax || (!!f.kidsPax && guests === f.pax + f.kidsPax)
}

export function sameStart(f: DiffFunction, startMinutes: number | null): boolean {
  if (startMinutes == null) return false
  return minutesOf(f.start) === startMinutes || (!!f.arrive && minutesOf(f.arrive) === startMinutes)
}

const isLive = (f: DiffFunction) => f.status !== "cancelled" && f.status !== "hidden"

/** Which calendar entry is which function, best match first, one to one. */
export function matchCalendar<F extends DiffFunction>(input: { from: string; to: string; functions: F[]; events: RawCalendarEvent[] }): { fns: F[]; cal: CalEntry[]; fnOf: Map<CalEntry, F>; calOf: Map<F, CalEntry> } {
  const { from, to } = input
  const fns = input.functions.filter((f) => f.status !== "hidden" && validDay(f.date) && f.date >= from && f.date <= to)
  const cal = calendarEntries(input.events, { from, to })

  const fnOf = new Map<CalEntry, F>()
  const calOf = new Map<F, CalEntry>()
  const claim = (f: F, c: CalEntry) => {
    fnOf.set(c, f)
    calOf.set(f, c)
  }

  // Best name matches first, one to one.
  const pairs: { f: F; c: CalEntry; score: number }[] = []
  for (const f of fns) {
    const words = nameWords(`${f.name} ${f.customerName ?? ""}`)
    for (const c of cal) {
      if (c.item.date !== f.date) continue
      const quoted = (f.refs ?? []).some((r) => r && c.text.includes(r))
      const named = linkScore(c.item.title, words)
      if (!quoted && named <= 0) continue
      // One weak name word is not enough against a different space.
      if (!quoted && named < 2 && spaceClash(f, c)) continue
      pairs.push({ f, c, score: (quoted ? 10 : 0) + named + (isLive(f) ? 0.01 : 0) })
    }
  }
  pairs.sort((a, b) => b.score - a.score)
  for (const { f, c } of pairs) if (!calOf.has(f) && !fnOf.has(c)) claim(f, c)

  // One left on each side of a day: the same booking written differently,
  // when the start or the numbers tie them and nothing is against it.
  for (const day of new Set(fns.map((f) => f.date))) {
    const fs = fns.filter((f) => f.date === day && isLive(f) && !calOf.has(f))
    const cs = cal.filter((c) => c.item.date === day && !fnOf.has(c))
    if (fs.length !== 1 || cs.length !== 1) continue
    const [f, c] = [fs[0], cs[0]]
    if (c.tbc && f.status !== "tbc") continue
    if (spaceClash(f, c)) continue
    const start = sameStart(f, c.item.startMinutes)
    const guests = sameGuests(f, c.item.guests)
    const differentGuests = f.pax != null && c.item.guests != null && !guests
    if (!(start || guests || looseNameLink(c.item.title, nameWords(`${f.name} ${f.customerName ?? ""}`)))) continue
    if (differentGuests && !start) continue
    claim(f, c)
  }
  return { fns, cal, fnOf, calOf }
}

/**
 * The differences between the functions and the calendar for days from..to
 * (inclusive, Brisbane). `events` is what getTeamCalendarEvents returned.
 */
export function calendarDiff(input: { from: string; to: string; functions: DiffFunction[]; events: RawCalendarEvent[]; others?: DiffOther[] }): CalendarDiff[] {
  const { fns, cal, fnOf, calOf } = matchCalendar(input)

  const out: CalendarDiff[] = []
  const say = (kind: CalendarDiffKind, date: string, text: string, f?: DiffFunction, c?: CalEntry) =>
    out.push({ kind, date, text: `${shortDay(date)}: ${text}`, functionId: f?.id ?? "", calendarId: c ? c.item.id.replace(/^cal:/, "") : "" })

  for (const f of fns) {
    const c = calOf.get(f)
    const name = f.name.trim() || "A function"
    if (!isLive(f)) {
      if (c) say("cancelled", f.date, `${name} is cancelled in Functions but still on the calendar.`, f, c)
      continue
    }
    if (!c) {
      say("functions_only", f.date, `${name} is in Functions but not on the calendar.`, f)
      continue
    }
    const guests = c.item.guests
    if (guests != null && !sameGuests(f, guests)) {
      say(
        "pax",
        f.date,
        f.pax == null ? `${name}, Functions has no guest number, the calendar says ${guests}.` : `${name}, calendar says ${guests} guests, Functions says ${f.pax}.`,
        f,
        c
      )
    }
    const at = c.item.startMinutes
    if (at != null && !sameStart(f, at)) {
      const calTime = clock(hhmm(at))
      say(
        "time",
        f.date,
        minutesOf(f.start) == null
          ? `${name}, Functions has no start time, the calendar says ${calTime}.`
          : `${name}, calendar has a different time: ${calTime} on the calendar, ${clock(f.start)} in Functions.`,
        f,
        c
      )
    }
  }

  const others = input.others ?? []
  for (const c of cal) {
    if (fnOf.has(c)) continue
    // A Now Book It group or an enquiry the team put on the calendar: known, not a difference.
    const known = others.some(
      (o) =>
        o.date === c.item.date &&
        (linkScore(c.item.title, nameWords(o.name)) > 0 ||
          (o.pax != null && c.item.guests != null && o.pax === c.item.guests) ||
          (!!o.start && c.item.startMinutes != null && minutesOf(o.start) === c.item.startMinutes))
    )
    if (known) continue
    const title = c.item.title.trim() || "An entry"
    say("calendar_only", c.item.date, `"${title}"${c.tbc ? " (held, TBC)" : ""} is on the calendar but not in Functions.`, undefined, c)
  }

  return out.sort((a, b) => a.date.localeCompare(b.date) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.text.localeCompare(b.text))
}
