/**
 * Summer plan (/kitchen/summer). Chloe, 7 Dec 2026: Jose (Currumbin kitchen)
 * wants seafood and bagel numbers to order on over Christmas, and Vini
 * (Burleigh kitchen) wants how busy each day will be, staff per shift, the
 * public holidays and which days to bulk prep.
 *
 * The figures are worked out by hand from last summer's Lightspeed sales,
 * this year's Square sales and the supplier invoices, and stored in
 * AppSetting `summerPlan` as JSON. They are never written into this repo
 * (it is public). The page only lays out what the setting holds: sections
 * of tiles, tables and notes, one section per venue.
 *
 * Who sees which section:
 *   - owners (office login, owner's phone, Chloe and Shawna on their own
 *     sign in) see every section;
 *   - BURLEIGH: whoever may open Burleigh sales (Vinicius by grant);
 *   - BEACH_HOUSE: SUMMER_CURRUMBIN_STAFF below (Jose). Quantities only,
 *     never sales dollars, the same rule as the order pages.
 *
 * This file is the pure part so it can be unit tested; cookie and database
 * reads are in summer-auth.ts.
 */

import { personMatches, type MatchPerson } from "@/lib/access/match"

export const SUMMER_PLAN_SETTING_KEY = "summerPlan"
export const SUMMER_PLAN_HREF = "/kitchen/summer"

/** Granted in code: Jose Luis Rincon Aya, Currumbin head chef (Chloe, 7 Dec 2026). */
export const SUMMER_CURRUMBIN_STAFF = ["Jose Luis Rincon Aya", "Jose"]

export type SummerVenue = "BURLEIGH" | "BEACH_HOUSE"
export type RowTone = "peak" | "busy" | "holiday" | "closed" | "quiet"
export type Cell = string | number | null

export interface TileBlock {
  kind: "tiles"
  title?: string
  tiles: { label: string; value: string; sub?: string }[]
}
export interface TableBlock {
  kind: "table"
  title: string
  sub?: string
  head: string[]
  rows: { cells: Cell[]; tone?: RowTone }[]
  foot?: string
}
export interface NotesBlock {
  kind: "notes"
  title: string
  lines: string[]
}
export type Block = TileBlock | TableBlock | NotesBlock

export interface SummerSection {
  venue: SummerVenue
  title: string
  sub?: string
  blocks: Block[]
}

export interface SummerPlan {
  madeOn: string
  sections: SummerSection[]
}

export interface SummerAccess {
  owner: boolean
  burleigh: boolean
  currumbin: boolean
}

const TONES: RowTone[] = ["peak", "busy", "holiday", "closed", "quiet"]
const isStr = (v: unknown): v is string => typeof v === "string"
const isCell = (v: unknown): v is Cell => v === null || typeof v === "string" || (typeof v === "number" && Number.isFinite(v))

function parseBlock(b: unknown): Block | null {
  if (!b || typeof b !== "object") return null
  const o = b as Record<string, unknown>
  if (o.kind === "tiles") {
    if (!Array.isArray(o.tiles)) return null
    const tiles = o.tiles.filter(
      (t): t is { label: string; value: string; sub?: string } =>
        !!t && typeof t === "object" && isStr((t as { label?: unknown }).label) && isStr((t as { value?: unknown }).value)
    )
    return { kind: "tiles", title: isStr(o.title) ? o.title : undefined, tiles }
  }
  if (o.kind === "table") {
    if (!isStr(o.title) || !Array.isArray(o.head) || !o.head.every(isStr) || !Array.isArray(o.rows)) return null
    const width = o.head.length
    const rows: TableBlock["rows"] = []
    for (const r of o.rows) {
      if (!r || typeof r !== "object") continue
      const cells = (r as { cells?: unknown }).cells
      if (!Array.isArray(cells) || cells.length !== width || !cells.every(isCell)) continue
      const tone = (r as { tone?: unknown }).tone
      rows.push({ cells, tone: TONES.includes(tone as RowTone) ? (tone as RowTone) : undefined })
    }
    return { kind: "table", title: o.title, sub: isStr(o.sub) ? o.sub : undefined, head: o.head, rows, foot: isStr(o.foot) ? o.foot : undefined }
  }
  if (o.kind === "notes") {
    if (!isStr(o.title) || !Array.isArray(o.lines)) return null
    return { kind: "notes", title: o.title, lines: o.lines.filter(isStr) }
  }
  return null
}

/** The stored plan. Missing, unreadable or the wrong shape is null: the page then says there is no plan yet. */
export function parseSummerPlan(raw: string | null | undefined): SummerPlan | null {
  if (raw == null) return null
  let v: unknown
  try {
    v = JSON.parse(raw)
  } catch {
    return null
  }
  if (!v || typeof v !== "object") return null
  const o = v as Record<string, unknown>
  if (!isStr(o.madeOn) || !Array.isArray(o.sections)) return null
  const sections: SummerSection[] = []
  for (const s of o.sections) {
    if (!s || typeof s !== "object") continue
    const so = s as Record<string, unknown>
    if ((so.venue !== "BURLEIGH" && so.venue !== "BEACH_HOUSE") || !isStr(so.title) || !Array.isArray(so.blocks)) continue
    const blocks = so.blocks.map(parseBlock).filter((b): b is Block => b !== null)
    sections.push({ venue: so.venue, title: so.title, sub: isStr(so.sub) ? so.sub : undefined, blocks })
  }
  return { madeOn: o.madeOn, sections }
}

/** True when the signed-in person is on the Currumbin list. */
export function isSummerCurrumbinPerson(person: MatchPerson | null): boolean {
  if (!person) return false
  return SUMMER_CURRUMBIN_STAFF.some((entry) => personMatches(entry, person))
}

export function mayOpenSummer(a: SummerAccess): boolean {
  return a.owner || a.burleigh || a.currumbin
}

/** One venue's plan: owners, or that venue's own grant. Nothing else opens it. */
export function mayOpenSummerVenue(a: SummerAccess, venue: SummerVenue): boolean {
  if (a.owner) return true
  if (venue === "BURLEIGH") return a.burleigh
  if (venue === "BEACH_HOUSE") return a.currumbin
  return false
}

/** Each venue has its own page and its own Staff tools tile (Chloe, 7 Dec 2026). */
export const SUMMER_VENUE_HREF: Record<SummerVenue, string> = {
  BURLEIGH: "/kitchen/summer/burleigh",
  BEACH_HOUSE: "/kitchen/summer/currumbin",
}
export const SUMMER_VENUE_NAME: Record<SummerVenue, string> = { BURLEIGH: "Burleigh", BEACH_HOUSE: "Currumbin" }

const TILE_SUB: Record<SummerVenue, string> = {
  BURLEIGH: "Christmas to mid January: how busy, cooks, prep days, what to order",
  BEACH_HOUSE: "Christmas to mid January: seafood and bagels to order",
}

/** The Staff tools tiles this person gets, Burleigh first. */
export function summerTiles(a: SummerAccess): { venue: SummerVenue; title: string; sub: string; href: string }[] {
  return (["BURLEIGH", "BEACH_HOUSE"] as SummerVenue[])
    .filter((v) => mayOpenSummerVenue(a, v))
    .map((v) => ({ venue: v, title: `${SUMMER_VENUE_NAME[v]} summer plan`, sub: TILE_SUB[v], href: SUMMER_VENUE_HREF[v] }))
}

/** The sections this person may see, in stored order; only `venue`'s when given. */
export function sectionsFor(plan: SummerPlan, a: SummerAccess, venue?: SummerVenue): SummerSection[] {
  return plan.sections.filter((s) => (venue === undefined || s.venue === venue) && mayOpenSummerVenue(a, s.venue))
}
