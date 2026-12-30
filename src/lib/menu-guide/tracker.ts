/**
 * Menu guide tracker (Chloe, 26 Dec 2026): who has read the menu guide, how
 * far they got, who has taken the quiz and how they went, for Chloe and
 * Shawna on /kitchen/managers/menu-quiz. Also who is rostered in the next
 * few days and has not passed yet, Beach House front of house first, so
 * they can be asked to do it before their shift.
 *
 * Who opened the guide and when comes from the page views Kitchen already
 * keeps (AccessEvent VIEW on /kitchen/menu, since 20 Sep 2026), so people
 * who read it before the tracker shipped show too. How far they got comes
 * from MenuGuideRead, from 26 Dec 2026 on.
 *
 * People are matched by the Tarte Shifts staff id: the quiz, the page
 * views, the reading row and the roster (Kitchen's LabourShift copy of the
 * Shifts labour feed) all carry it. A name is used only when the id finds nothing and exactly
 * one person on the tracker has that name, and that person is not on the
 * roster under their own id.
 *
 * This file is the pure part so it can be unit tested; the page does the
 * database reads.
 */

import { factKey } from "./data"
import { GUIDE_KEYS, cleanGuideKeys, readPercent } from "./guide-keys"
import { LEVELS, QUIZ_LENGTH, levelReached } from "./quiz"
import { bucketFor } from "@/lib/labour/buckets"
import type { Venue } from "@/generated/prisma/client"

export { GUIDE_KEYS, cleanGuideKeys, factKey, readPercent }

// ---------------------------------------------------------------------
// One row per person
// ---------------------------------------------------------------------

export interface AttemptIn {
  personId: string
  personName: string
  score: number
  total: number
  /** Quiz level, 1 to 4. Attempts kept before levels have none and are level 1. */
  level?: number | null
  missed: string[]
  createdAt: Date
}

export interface ReadIn {
  personId: string
  personName: string
  seen: string[]
  firstAt: Date
  lastAt: Date
}

/** One person's page views of the guide, rolled up. */
export interface ViewsIn {
  personId: string
  personName: string
  first: Date
  last: Date
}

export const GUIDE_PATH = "/kitchen/menu"

/** The guide itself, with or without a query string; not the quiz, not the print-out. */
export function isGuidePath(path: string | null | undefined): boolean {
  return path === GUIDE_PATH || (!!path && path.startsWith(`${GUIDE_PATH}?`))
}

/** The guide went live on 14 Dec 2026; no view of it can be older. */
export const GUIDE_SINCE = new Date("2026-12-14T00:00:00+10:00")

/** Page views (AccessEvent VIEW rows) rolled up to one entry per person who opened the guide. */
export function guideViews(events: { staffId: string | null; staffName: string | null; path: string | null; at: Date }[]): ViewsIn[] {
  const out = new Map<string, ViewsIn>()
  for (const e of events) {
    if (!e.staffId || !isGuidePath(e.path)) continue
    const cur = out.get(e.staffId)
    if (!cur) {
      out.set(e.staffId, { personId: e.staffId, personName: (e.staffName ?? "").trim() || "Unknown", first: e.at, last: e.at })
      continue
    }
    if (e.at < cur.first) cur.first = e.at
    if (e.at >= cur.last) {
      cur.last = e.at
      if (e.staffName?.trim()) cur.personName = e.staffName.trim()
    } else if (cur.personName === "Unknown" && e.staffName?.trim()) {
      // Read newest first: an older view still fills in a missing name.
      cur.personName = e.staffName.trim()
    }
  }
  return [...out.values()]
}

export interface PersonRow {
  personId: string
  name: string
  venue: Venue | null
  /** First and last time they opened the guide (page views). */
  opened: Date | null
  lastOpened: Date | null
  /** How far they got, once the tracker was there. Null = no reading kept. */
  readPct: number | null
  lastRead: Date | null
  /** Has asked a question in the guide's Ask box. */
  asked: boolean
  attempts: number
  /**
   * Best and latest score on the level they are working on (`onLevel`: the
   * highest level they have tried), out of `total`.
   */
  best: number | null
  latest: number | null
  total: number
  onLevel: number
  /** The highest level passed, 0 for none (quiz.ts LEVELS). */
  level: number
  /** Has passed level 1, Beginner. */
  passed: boolean
  /** The questions they got wrong most, most often first, at most three. */
  missed: { prompt: string; times: number }[]
  lastActive: Date
}

export const MISSED_SHOWN = 3

/**
 * Everyone who has opened the guide or taken the quiz, most recently
 * active first. `venueById` is where each person usually works, if known.
 */
export function trackerRows(
  attempts: AttemptIn[],
  reads: ReadIn[],
  views: ViewsIn[] = [],
  venueById: ReadonlyMap<string, Venue> = new Map()
): PersonRow[] {
  const byId = new Map<string, PersonRow>()
  const nameAt = new Map<string, number>()
  const misses = new Map<string, Map<string, { times: number; last: number }>>()
  const byLevel = new Map<string, { level: number; score: number }[]>()
  const row = (personId: string, name: string, at: Date) => {
    let r = byId.get(personId)
    if (!r) {
      r = {
        personId, name, venue: venueById.get(personId) ?? null, opened: null, lastOpened: null, readPct: null, lastRead: null, asked: false,
        attempts: 0, best: null, latest: null,
        total: QUIZ_LENGTH, onLevel: 1, level: 0, passed: false, missed: [], lastActive: at,
      }
      byId.set(personId, r)
    }
    // The newest name wins, in case Shifts changed it.
    if (at.getTime() >= (nameAt.get(personId) ?? 0)) {
      r.name = name
      nameAt.set(personId, at.getTime())
    }
    if (at > r.lastActive) r.lastActive = at
    return r
  }

  const inOrder = [...attempts].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
  for (const a of inOrder) {
    const r = row(a.personId, a.personName, a.createdAt)
    r.attempts += 1
    const lvl = a.level ?? 1
    // The scores shown are for the highest level tried: a new level starts them again.
    if (lvl > r.onLevel) {
      r.onLevel = lvl
      r.best = null
    }
    if (lvl === r.onLevel) {
      r.best = r.best === null ? a.score : Math.max(r.best, a.score)
      r.latest = a.score
      r.total = a.total
    }
    const mine0 = byLevel.get(a.personId) ?? []
    mine0.push({ level: lvl, score: a.score })
    byLevel.set(a.personId, mine0)
    const mine = misses.get(a.personId) ?? new Map<string, { times: number; last: number }>()
    for (const m of a.missed) {
      const cur = mine.get(m) ?? { times: 0, last: 0 }
      cur.times += 1
      cur.last = a.createdAt.getTime()
      mine.set(m, cur)
    }
    misses.set(a.personId, mine)
  }
  for (const v of views) {
    const r = row(v.personId, v.personName, v.last)
    if (!r.opened || v.first < r.opened) r.opened = v.first
    if (!r.lastOpened || v.last > r.lastOpened) r.lastOpened = v.last
  }
  for (const rd of reads) {
    const r = row(rd.personId, rd.personName, rd.lastAt)
    r.readPct = readPercent(rd.seen)
    r.lastRead = rd.lastAt
    r.asked = rd.seen.includes("ask")
    // Reading means it was open, even if the page view was lost.
    if (!r.opened || rd.firstAt < r.opened) r.opened = rd.firstAt
    if (!r.lastOpened || rd.lastAt > r.lastOpened) r.lastOpened = rd.lastAt
  }

  return [...byId.values()]
    .map((r) => ({ ...r, level: levelReached(byLevel.get(r.personId) ?? []) }))
    .map((r) => ({
      ...r,
      passed: r.level >= 1,
      missed: [...(misses.get(r.personId) ?? new Map<string, { times: number; last: number }>()).entries()]
        .sort((a, b) => b[1].times - a[1].times || b[1].last - a[1].last)
        .slice(0, MISSED_SHOWN)
        .map(([prompt, m]) => ({ prompt, times: m.times })),
    }))
    .sort((a, b) => b.lastActive.getTime() - a.lastActive.getTime())
}

/** Where each person works most, from their roster and timesheet rows. */
export function usualVenues(shifts: { employeeId: string | null; venue: Venue }[]): Map<string, Venue> {
  const counts = new Map<string, Map<Venue, number>>()
  for (const s of shifts) {
    if (!s.employeeId || s.venue === "BOTH") continue
    const c = counts.get(s.employeeId) ?? new Map<Venue, number>()
    c.set(s.venue, (c.get(s.venue) ?? 0) + 1)
    counts.set(s.employeeId, c)
  }
  const out = new Map<string, Venue>()
  for (const [id, c] of counts) out.set(id, [...c.entries()].sort((a, b) => b[1] - a[1])[0][0])
  return out
}

// ---------------------------------------------------------------------
// Rostered soon, not passed yet
// ---------------------------------------------------------------------

const DAY_MS = 86_400_000
const AEST_MS = 10 * 3_600_000

/** Shifts from now to the end of the AEST day `days` after today. */
export function rosterWindow(now: Date, days = 3): { from: Date; to: Date } {
  const todayStart = Math.floor((now.getTime() + AEST_MS) / DAY_MS) * DAY_MS - AEST_MS
  return { from: now, to: new Date(todayStart + (days + 1) * DAY_MS) }
}

export interface RosterIn {
  employeeId: string | null
  employeeName: string
  venue: Venue
  area: string | null
  shiftStart: Date
  shiftEnd: Date
}

export interface DueRow {
  personId: string | null
  name: string
  /** Their first shift still to come (or under way) in the window. */
  firstShift: Date
  venue: Venue
  area: string | null
  readPct: number | null
  /** Last time they opened the guide, if ever. */
  lastOpened: Date | null
  attempts: number
  best: number | null
  total: number
  /** Found by name because the id had nothing. */
  byName: boolean
}

export interface DueLists {
  /** On the Beach House front of house roster in the window. */
  beachHouseFoh: DueRow[]
  /** Everyone else rostered in the window. */
  others: DueRow[]
  /** Rostered without a staff id, so nothing can be matched to them. */
  unmatched: { name: string; firstShift: Date; venue: Venue; area: string | null }[]
}

/** True for a Beach House shift in a front of house area (floor, bar, coffee, juice). */
export function isBeachHouseFoh(venue: Venue, area: string | null): boolean {
  return venue === "BEACH_HOUSE" && bucketFor(venue, area) === "fohBarista"
}

/** Lower case letters only, single spaced: "  Sam  O'Brien" and "sam obrien" match. */
export function nameKey(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

/**
 * Everyone with a shift ending after `now` and starting before `to` who has
 * not passed the quiz, earliest shift first. Beach House front of house is
 * its own group. Pass the roster without open shifts or salary roll-ups.
 */
export function dueBeforeShift(roster: RosterIn[], people: PersonRow[], now: Date, to: Date): DueLists {
  const byId = new Map(people.map((p) => [p.personId, p]))
  const nameCount = new Map<string, number>()
  for (const p of people) nameCount.set(nameKey(p.name), (nameCount.get(nameKey(p.name)) ?? 0) + 1)
  const byName = new Map(people.filter((p) => nameCount.get(nameKey(p.name)) === 1).map((p) => [nameKey(p.name), p]))

  const shifts = roster
    .filter((s) => s.shiftEnd > now && s.shiftStart < to)
    .sort((a, b) => a.shiftStart.getTime() - b.shiftStart.getTime())

  const firsts = new Map<string, { shift: RosterIn; foh: boolean }>()
  const unmatched = new Map<string, DueLists["unmatched"][number]>()
  for (const s of shifts) {
    if (!s.employeeId) {
      const k = nameKey(s.employeeName)
      if (k && !unmatched.has(k)) unmatched.set(k, { name: s.employeeName.trim(), firstShift: s.shiftStart, venue: s.venue, area: s.area })
      continue
    }
    const cur = firsts.get(s.employeeId)
    if (!cur) firsts.set(s.employeeId, { shift: s, foh: isBeachHouseFoh(s.venue, s.area) })
    else if (isBeachHouseFoh(s.venue, s.area)) cur.foh = true
  }

  const out: DueLists = { beachHouseFoh: [], others: [], unmatched: [...unmatched.values()] }
  for (const [id, { shift, foh }] of firsts) {
    const direct = byId.get(id)
    // A name stands in only for someone not on this roster under their own
    // id: two rostered people who share a name are two people.
    const candidate = direct ? undefined : byName.get(nameKey(shift.employeeName))
    const named = candidate && !firsts.has(candidate.personId) ? candidate : undefined
    const p = direct ?? named
    if (p?.passed) continue
    const row: DueRow = {
      personId: id,
      name: shift.employeeName.trim() || p?.name || "Unknown",
      firstShift: shift.shiftStart,
      venue: shift.venue,
      area: shift.area,
      readPct: p?.readPct ?? null,
      lastOpened: p?.lastOpened ?? null,
      attempts: p?.attempts ?? 0,
      best: p?.best ?? null,
      total: p?.total ?? QUIZ_LENGTH,
      byName: !!named,
    }
    ;(foh ? out.beachHouseFoh : out.others).push(row)
  }
  return out
}

// ---------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------

/** "Beginner", "Allergy Pro" and so on for the highest level passed; "" for none. */
export const levelName = (level: number): string => LEVELS.find((l) => l.n === level)?.name ?? ""

/** The score that passes a level. */
export const passFor = (level: number): number => (LEVELS.find((l) => l.n === level) ?? LEVELS[0]).pass

export const VENUE_WORD: Record<Venue, string> = {
  BURLEIGH: "Burleigh",
  BEACH_HOUSE: "Beach House",
  TEA_GARDEN: "Tea Garden",
  BOTH: "",
}

/** "Sun 27 Dec, 7:00am" in Brisbane time. */
export function dayTime(d: Date): string {
  const day = d.toLocaleDateString("en-AU", { timeZone: "Australia/Brisbane", weekday: "short", day: "numeric", month: "short" })
  const time = d
    .toLocaleTimeString("en-AU", { timeZone: "Australia/Brisbane", hour: "numeric", minute: "2-digit", hour12: true })
    .replace(/\s/g, "")
    .toLowerCase()
  return `${day.replace(",", "")}, ${time}`
}
