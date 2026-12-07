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

/**
 * Department pages (Chloe, 7 Dec 2026: "do the same for Jess for pastry at
 * both venues and FOH at both venues"). Full names only, as Shifts holds
 * them: Jess runs pastry; each venue's front of house page goes to the
 * salaried front of house leads there, and Oliver as GM sees both.
 */
export const SUMMER_PASTRY_STAFF = ["Jessica Passos Le Rose", "Jess Passos Le Rose"]
export const SUMMER_FOH_BURLEIGH_STAFF = ["Georgia Farquhar", "Oliver Warren"]
export const SUMMER_FOH_CURRUMBIN_STAFF = ["Georgia Rodney", "Baily Roberts", "Oliver Warren"]

export type SummerVenue = "BURLEIGH" | "BEACH_HOUSE"
/** A page of the plan: the two venue kitchen pages keep their venue as the key. */
export type SummerPage = "BURLEIGH" | "BEACH_HOUSE" | "PASTRY" | "FOH_BURLEIGH" | "FOH_CURRUMBIN"
export const SUMMER_PAGES: SummerPage[] = ["BURLEIGH", "BEACH_HOUSE", "PASTRY", "FOH_BURLEIGH", "FOH_CURRUMBIN"]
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
  /** The page it sits on; missing means its venue's kitchen page. */
  page?: SummerPage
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
  pastry?: boolean
  fohBurleigh?: boolean
  fohCurrumbin?: boolean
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
    const page = SUMMER_PAGES.includes(so.page as SummerPage) ? (so.page as SummerPage) : undefined
    if (so.page !== undefined && !page) continue
    sections.push({ venue: so.venue, page, title: so.title, sub: isStr(so.sub) ? so.sub : undefined, blocks })
  }
  return { madeOn: o.madeOn, sections }
}

const onList = (list: string[], person: MatchPerson | null): boolean => !!person && list.some((entry) => personMatches(entry, person))

/** True when the signed-in person is on the Currumbin list. */
export function isSummerCurrumbinPerson(person: MatchPerson | null): boolean {
  return onList(SUMMER_CURRUMBIN_STAFF, person)
}
export const isSummerPastryPerson = (person: MatchPerson | null): boolean => onList(SUMMER_PASTRY_STAFF, person)
export const isSummerFohBurleighPerson = (person: MatchPerson | null): boolean => onList(SUMMER_FOH_BURLEIGH_STAFF, person)
export const isSummerFohCurrumbinPerson = (person: MatchPerson | null): boolean => onList(SUMMER_FOH_CURRUMBIN_STAFF, person)

/** The page a section sits on. */
export const pageOf = (s: SummerSection): SummerPage => s.page ?? s.venue

/** One page: owners, or that page's own grant. Nothing else opens it. */
export function mayOpenSummerPage(a: SummerAccess, page: SummerPage): boolean {
  if (a.owner) return true
  if (page === "BURLEIGH") return a.burleigh
  if (page === "BEACH_HOUSE") return a.currumbin
  if (page === "PASTRY") return a.pastry === true
  if (page === "FOH_BURLEIGH") return a.fohBurleigh === true
  if (page === "FOH_CURRUMBIN") return a.fohCurrumbin === true
  return false
}

export function mayOpenSummer(a: SummerAccess): boolean {
  return SUMMER_PAGES.some((p) => mayOpenSummerPage(a, p))
}

/** One venue's kitchen page: owners, or that venue's own grant. */
export function mayOpenSummerVenue(a: SummerAccess, venue: SummerVenue): boolean {
  return mayOpenSummerPage(a, venue)
}

/** Each page has its own address and its own Staff tools tile (Chloe, 7 Dec 2026). */
export const SUMMER_PAGE_HREF: Record<SummerPage, string> = {
  BURLEIGH: "/kitchen/summer/burleigh",
  BEACH_HOUSE: "/kitchen/summer/currumbin",
  PASTRY: "/kitchen/summer/pastry",
  FOH_BURLEIGH: "/kitchen/summer/foh-burleigh",
  FOH_CURRUMBIN: "/kitchen/summer/foh-currumbin",
}
export const SUMMER_VENUE_HREF: Record<SummerVenue, string> = { BURLEIGH: SUMMER_PAGE_HREF.BURLEIGH, BEACH_HOUSE: SUMMER_PAGE_HREF.BEACH_HOUSE }
export const SUMMER_VENUE_NAME: Record<SummerVenue, string> = { BURLEIGH: "Burleigh", BEACH_HOUSE: "Currumbin" }
export const SUMMER_PAGE_TITLE: Record<SummerPage, string> = {
  BURLEIGH: "Burleigh summer plan",
  BEACH_HOUSE: "Currumbin summer plan",
  PASTRY: "Pastry summer plan",
  FOH_BURLEIGH: "Burleigh front of house summer plan",
  FOH_CURRUMBIN: "Currumbin front of house summer plan",
}

const TILE_SUB: Record<SummerPage, string> = {
  BURLEIGH: "Christmas to mid January: how busy, cooks, prep days, what to order",
  BEACH_HOUSE: "Christmas to mid January: seafood and bagels to order",
  PASTRY: "Christmas to mid January: pastry team, what to bake, what to order",
  FOH_BURLEIGH: "Christmas to mid January: floor staff and what to order",
  FOH_CURRUMBIN: "Christmas to mid January: floor staff and what to order",
}

/** The Staff tools tiles this person gets, in page order. */
export function summerTiles(a: SummerAccess): { page: SummerPage; venue?: SummerVenue; title: string; sub: string; href: string }[] {
  return SUMMER_PAGES.filter((p) => mayOpenSummerPage(a, p)).map((p) => ({
    page: p,
    venue: p === "BURLEIGH" || p === "BEACH_HOUSE" ? p : undefined,
    title: SUMMER_PAGE_TITLE[p],
    sub: TILE_SUB[p],
    href: SUMMER_PAGE_HREF[p],
  }))
}

/** The sections this person may see, in stored order; only that page's when given. */
export function sectionsFor(plan: SummerPlan, a: SummerAccess, page?: SummerPage): SummerSection[] {
  return plan.sections.filter((s) => (page === undefined || pageOf(s) === page) && mayOpenSummerPage(a, pageOf(s)))
}
