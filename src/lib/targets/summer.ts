/**
 * Summer targets (Chloe, 7 Dec 2026). From Sat 26 Dec 2026 to Mon 25 Jan
 * 2027 (school goes back on the 27th) the venues run to tighter numbers:
 *
 *   Burleigh:  wages 35% all in, COGS 25%
 *   Currumbin: wages 36% all in, COGS 26% (Tea Garden with it)
 *
 * "All in" is every wage, admin and super included, over takings ex GST.
 * The department bands every page grades against leave admin and paid
 * leave out, so their summer tops add up to a little under the ceiling
 * (Burleigh 33.5, Currumbin 35) to leave room for admin.
 *
 * Weeks are Wednesday to Tuesday. A week is a summer week when its
 * Saturday falls inside the window, so the week of Wed 23 Dec and the
 * week of Wed 20 Jan are both summer weeks, and the week of Wed 27 Jan is
 * back on the usual targets. Tarte Shifts uses the same rule
 * (src/lib/over-band.ts there), so the roster and Kitchen agree.
 */
import type { Venue } from "@/generated/prisma/client"

export const SUMMER_FROM = "2026-12-26"
export const SUMMER_TO = "2027-01-25"

export type SummerBandKey = "chefsKp" | "fohBarista" | "pastry"

export const SUMMER_BANDS: Partial<Record<Venue, Record<SummerBandKey, { min: number; max: number }>>> = {
  BURLEIGH: { chefsKp: { min: 10, max: 10.5 }, fohBarista: { min: 18, max: 18.5 }, pastry: { min: 4, max: 4.5 } },
  BEACH_HOUSE: { chefsKp: { min: 11.5, max: 12 }, fohBarista: { min: 20, max: 20.5 }, pastry: { min: 2.25, max: 2.5 } },
}

export const SUMMER_COGS: Partial<Record<Venue, number>> = { BURLEIGH: 25, BEACH_HOUSE: 26, TEA_GARDEN: 26 }

/** The AEST calendar key of a week start: "YYYY-MM-DD" as given, or a Date's UTC date (how @db.Date and the week helpers store an AEST day). */
function weekKey(week: string | Date | null | undefined): string | null {
  if (week == null) return null
  if (typeof week === "string") return /^\d{4}-\d{2}-\d{2}/.test(week) ? week.slice(0, 10) : null
  return Number.isFinite(week.getTime()) ? week.toISOString().slice(0, 10) : null
}

/** True when this Wednesday-to-Tuesday week's Saturday is inside 26 Dec to 25 Jan. */
export function isSummerWeek(weekStartWed: string | Date | null | undefined): boolean {
  const k = weekKey(weekStartWed)
  if (!k) return false
  const sat = new Date(`${k}T00:00:00Z`)
  sat.setUTCDate(sat.getUTCDate() + 3)
  const s = sat.toISOString().slice(0, 10)
  return s >= SUMMER_FROM && s <= SUMMER_TO
}

/** The summer band for a department, or null outside summer or with no summer band. */
export function summerBand(venue: Venue, key: string, weekStartWed: string | Date | null | undefined): { min: number; max: number } | null {
  if (!isSummerWeek(weekStartWed)) return null
  const v = SUMMER_BANDS[venue]
  return v && (key === "chefsKp" || key === "fohBarista" || key === "pastry") ? v[key] : null
}

/** The COGS % target for a venue's week: the summer one inside the window, otherwise the stored one. */
export function cogsTargetFor(venue: Venue, weekStartWed: string | Date | null | undefined, stored: number | null): number | null {
  if (isSummerWeek(weekStartWed)) return SUMMER_COGS[venue] ?? stored
  return stored
}
