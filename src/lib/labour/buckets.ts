/**
 * Maps Deputy operational-unit ("area") names to Tarte's department-wage
 * buckets per venue. The buckets line up with the targets in
 * `src/lib/weekly-digest/aggregator.ts` so the live tracker and the
 * Friday digest grade themselves against the same numbers.
 *
 * Areas not listed here fall through to "other", usually the salary
 * placeholders themselves (kept in their bucket explicitly) or admin
 * roles that aren't part of dept-bucket targets.
 */

import type { Venue } from "@/generated/prisma/client"
import { summerBand } from "@/lib/targets/summer"

export type Bucket = "chefsKp" | "fohBarista" | "pastry" | "other"

export interface BucketTarget {
  key: Bucket
  label: string
  min: number
  max: number
}

/**
 * Beach House (Currumbin) pastry also bakes for Tea Garden, whose revenue
 * sits in its own LabourWeekActual row. We credit this share of TG's ex-GST
 * revenue into the Beach House pastry denominator so Pastry % reflects the
 * revenue that team's output actually drives, instead of looking chronically
 * over target. Only applied to the Beach House Pastry bucket, all other
 * buckets and venues use their own venue revenue. Source: Chris, 2026-06-06.
 */
export const TG_PASTRY_REVENUE_SHARE = 0.5

const BURLEIGH_AREAS: Record<string, Bucket> = {
  Kitchen: "chefsKp",
  KP: "chefsKp",
  PREP: "chefsKp",
  "Salary BOH BURLEIGH": "chefsKp",
  FOH: "fohBarista",
  Barista: "fohBarista",
  "Juice Bar": "fohBarista",
  "Takeaway Area": "fohBarista",
  "Salary FOH BURLEIGH": "fohBarista",
  Pastry: "pastry",
  "Salary PASTRY BURLEIGH": "pastry",
}

const BEACH_HOUSE_AREAS: Record<string, Bucket> = {
  "Restaurant Kitchen": "chefsKp",
  "Restaurant KP": "chefsKp",
  "Cafe Kitchen": "chefsKp",
  "Cafe KP": "chefsKp",
  "Food Prep": "chefsKp",
  "Salary Chef Currumbin": "chefsKp",
  "Restaurant FOH": "fohBarista",
  "Restaurant Bar": "fohBarista",
  "Restaurant Coffee": "fohBarista",
  "Cafe FOH": "fohBarista",
  "Cafe Coffee": "fohBarista",
  "Cafe Juice Bar": "fohBarista",
  Function: "fohBarista",
  "Salary Currumbin FOH": "fohBarista",
  Pastry: "pastry",
  "Salary Pastry Currumbin": "pastry",
}

const TEA_GARDEN_AREAS: Record<string, Bucket> = {
  "TG FOH": "fohBarista",
  // Tarte Shifts salary roll-ups (src/lib/shifts/labour.ts); Deputy never
  // had Tea Garden cards.
  "Salary TG FOH": "fohBarista",
  "Salary TG Kitchen": "chefsKp",
  "Salary TG Pastry": "pastry",
}

export function bucketFor(venue: Venue, area: string | null): Bucket {
  if (!area) return "other"
  const map =
    venue === "BURLEIGH"
      ? BURLEIGH_AREAS
      : venue === "BEACH_HOUSE"
        ? BEACH_HOUSE_AREAS
        : venue === "TEA_GARDEN"
          ? TEA_GARDEN_AREAS
          : null
  if (!map) return "other"
  const direct = map[area]
  if (direct) return direct
  // "Salary <area>" written for a salary roll-up against a real area name
  // (e.g. "Salary Kitchen") inherits that area's bucket. The Deputy-era
  // card names above are matched directly first, so nothing moves for them.
  const stripped = area.replace(/^salary\s+/i, "")
  if (stripped !== area && map[stripped]) return map[stripped]
  return "other"
}

/**
 * The bands a week is graded on. Pass the week's Wednesday: summer weeks
 * (26 Dec to 25 Jan, src/lib/targets/summer.ts) get the summer bands.
 */
export function bucketTargets(venue: Venue, weekStartWed?: string | Date | null): BucketTarget[] {
  return usualBucketTargets(venue).map((t) => {
    const s = summerBand(venue, t.key, weekStartWed)
    return s ? { ...t, min: s.min, max: s.max } : t
  })
}

function usualBucketTargets(venue: Venue): BucketTarget[] {
  // Mirrors WAGE_TARGETS in src/lib/weekly-digest/aggregator.ts. Kept
  // duplicated rather than imported to avoid the digest module pulling
  // in the labour-live module's prisma imports at build time.
  if (venue === "BURLEIGH") {
    return [
      { key: "chefsKp", label: "Chefs + KP", min: 11.5, max: 12.0 },
      { key: "fohBarista", label: "FOH + Barista", min: 20.5, max: 21.0 },
      { key: "pastry", label: "Pastry", min: 4.75, max: 5.25 },
    ]
  }
  if (venue === "BEACH_HOUSE") {
    return [
      { key: "chefsKp", label: "Chefs + KP", min: 12.5, max: 13.5 },
      { key: "fohBarista", label: "FOH (incl. Barista)", min: 21.5, max: 22.5 },
      { key: "pastry", label: "Pastry", min: 2.5, max: 3.0 },
    ]
  }
  // Tea Garden, no targets configured yet (only FOH mapped, kitchen
  // shared with Beach House). Returning an empty list hides the cards
  // until the venue has its own banding.
  return []
}

/**
 * Live wage-bucket status:
 *   - "ok" when projected % is at or under the band max
 *   - "amber" when within 0.5pp of the max
 *   - "red" beyond +0.5pp
 *   - "no-target" when no band is configured (e.g. Tea Garden)
 * One-sided like the digest, under-band is a win, not a flag.
 */
export function bucketStatus(
  pct: number | null,
  target: BucketTarget | null
): "ok" | "amber" | "red" | "no-target" {
  if (pct == null || target == null) return "no-target"
  if (pct <= target.max) return "ok"
  if (pct <= target.max + 0.5) return "amber"
  return "red"
}
