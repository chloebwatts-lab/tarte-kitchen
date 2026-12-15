import { normaliseName, personMatches, type MatchPerson } from "@/lib/access/match"
import { meetsTier, type Tier } from "@/lib/access/tiers"

/**
 * Par levels on a department order form (Jess, 14 Oct 2026: "I need to be
 * able to edit this number, but ideally only me"). The department head set
 * on /order-departments is the one who may edit them; the office login and
 * the owner's phone always can. Where no head is named yet, a Manager can,
 * so the column is never stuck read-only.
 */

/**
 * Does the signed-in person hold the name on the department? The owner name
 * is typed by hand ("Jess", "Jess Passos"), the person's name comes from
 * Shifts ("Jessica Passos Le Rose"), so beyond the exact and first-name
 * rules in access/match.ts, each word of the owner name may be the start of
 * a word in the person's name, when it is at least three letters long.
 */
export function isDeptOwner(ownerName: string | null | undefined, person: MatchPerson | null): boolean {
  if (!ownerName || !person) return false
  if (personMatches(ownerName, person)) return true
  const ownerWords = normaliseName(ownerName).split(" ").filter(Boolean)
  const nameWords = normaliseName(person.name).split(" ").filter(Boolean)
  if (ownerWords.length === 0 || nameWords.length === 0) return false
  return ownerWords.every((w) => nameWords.some((n) => (w.length >= 3 ? n.startsWith(w) : n === w)))
}

export function mayEditPar(args: { ownerName: string | null | undefined; person: MatchPerson | null; tier: Tier | null }): boolean {
  if (meetsTier(args.tier, "OWNER")) return true
  if (args.ownerName) return isDeptOwner(args.ownerName, args.person)
  return meetsTier(args.tier, "MANAGER")
}

/**
 * Currumbin keeps one set of pars. The Beach House and the Tea Garden share
 * the kitchen and its deliveries, and every Currumbin par was set under the
 * Beach House (Jess, Oct 2026). Opened under the Tea Garden (15 Dec 2026:
 * "par level disappeared" on Jess's iPad), the form reads and saves the Beach
 * House pars instead of a blank set of its own.
 */
export function parVenue<V extends "BURLEIGH" | "BEACH_HOUSE" | "TEA_GARDEN" | "BOTH">(venue: V): V | "BEACH_HOUSE" {
  return venue === "TEA_GARDEN" ? "BEACH_HOUSE" : venue
}

/** Nobody holds a hundred thousand packs of anything; above this is a typo. */
export const MAX_PAR = 99_999

/**
 * A par typed on the form: packs, never negative, two decimals. Null clears
 * it. Rubbish ("abc", "-2") also clears rather than saving something odd.
 */
export function parsePar(raw: string | number | null | undefined): number | null {
  if (raw == null) return null
  const n = typeof raw === "number" ? raw : Number(String(raw).trim())
  if (!Number.isFinite(n)) return null
  const rounded = Math.round(n * 100) / 100
  if (rounded <= 0 || rounded > MAX_PAR) return null
  return rounded
}
