/**
 * Spend caps on the Currumbin summer pages (Chloe, 21 Dec 2026: "put it in
 * the kitchen app for jose and jess and keep a live tracker section next to
 * their target"). After four weeks of Currumbin COGS over target, each
 * section gets the most it may order in each of the three big weeks, and the
 * page shows what has been invoiced so far next to it.
 *
 * The caps live only in AppSetting `summerSpendCaps` (JSON), never in this
 * repo, which is public. Supplier dollars only: no sales, no percentages.
 *
 * Who counts where is by supplier, because an invoice does not say which
 * section ordered it: the pastry suppliers named in the setting are pastry,
 * the suppliers it leaves out (coffee, milk, packaging, liquor) are nobody's,
 * and every other Currumbin invoice is the kitchen's.
 *
 * Pure module so it can be unit tested; the database read is in
 * src/app/kitchen/summer/SpendCapPanel.tsx.
 */

export const SPEND_CAPS_SETTING_KEY = "summerSpendCaps"

export type CapSection = "KITCHEN" | "PASTRY"

/**
 * Their own Staff tools tile (Chloe, 21 Dec 2026: "maybe create them a COGS
 * tile"): one tap to the caps and the live count, without the summer plan
 * around them.
 */
export const COGS_TILE_HREF = "/kitchen/summer/cogs"
export const COGS_TILE_TITLE = "Currumbin COGS"
export const COGS_TILE_SUB = "What we can spend each week, spent so far and what is left"

/** Which sections this person sees on the COGS page: owners both, Jose the kitchen, Jess pastry. Nobody else any. */
export function capSectionsFor(a: { owner: boolean; currumbin: boolean; pastry?: boolean }): CapSection[] {
  if (a.owner) return ["KITCHEN", "PASTRY"]
  const out: CapSection[] = []
  if (a.currumbin) out.push("KITCHEN")
  if (a.pastry === true) out.push("PASTRY")
  return out
}

export interface CapWeek {
  /** The Wednesday the week starts, yyyy-mm-dd. */
  weekStartWed: string
  label: string
  caps: Partial<Record<CapSection, number>>
}

export interface SpendCaps {
  weeks: CapWeek[]
  /** Lower-case pieces of supplier names that are pastry's. */
  pastrySuppliers: string[]
  /** Lower-case pieces of supplier names no section answers for. */
  leftOut: string[]
  /** Short rules shown under the numbers, per section. */
  rules: Partial<Record<CapSection, string[]>>
}

const ISO = /^\d{4}-\d\d-\d\d$/
const isStr = (v: unknown): v is string => typeof v === "string"
const lowerList = (v: unknown): string[] => (Array.isArray(v) ? v.filter(isStr).map((s) => s.trim().toLowerCase()).filter(Boolean) : [])
const cap = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined)

/** The stored caps. Missing, unreadable or the wrong shape is null: the page then shows nothing. */
export function parseSpendCaps(raw: string | null | undefined): SpendCaps | null {
  if (raw == null) return null
  let v: unknown
  try {
    v = JSON.parse(raw)
  } catch {
    return null
  }
  if (!v || typeof v !== "object") return null
  const o = v as Record<string, unknown>
  if (!Array.isArray(o.weeks)) return null
  const weeks: CapWeek[] = []
  for (const w of o.weeks) {
    if (!w || typeof w !== "object") continue
    const wo = w as Record<string, unknown>
    if (!isStr(wo.weekStartWed) || !ISO.test(wo.weekStartWed) || !isStr(wo.label)) continue
    // A week that does not start on a Wednesday would count the wrong days.
    if (new Date(`${wo.weekStartWed}T00:00:00Z`).getUTCDay() !== 3) continue
    const c = (wo.caps && typeof wo.caps === "object" ? wo.caps : {}) as Record<string, unknown>
    const caps: CapWeek["caps"] = {}
    const k = cap(c.KITCHEN)
    const p = cap(c.PASTRY)
    if (k !== undefined) caps.KITCHEN = k
    if (p !== undefined) caps.PASTRY = p
    weeks.push({ weekStartWed: wo.weekStartWed, label: wo.label, caps })
  }
  if (weeks.length === 0) return null
  weeks.sort((a, b) => a.weekStartWed.localeCompare(b.weekStartWed))
  const r = (o.rules && typeof o.rules === "object" ? o.rules : {}) as Record<string, unknown>
  return {
    weeks,
    pastrySuppliers: lowerList(o.pastrySuppliers),
    leftOut: lowerList(o.leftOut),
    rules: {
      KITCHEN: Array.isArray(r.KITCHEN) ? r.KITCHEN.filter(isStr) : [],
      PASTRY: Array.isArray(r.PASTRY) ? r.PASTRY.filter(isStr) : [],
    },
  }
}

/** Which section an invoice from this supplier counts against; null when it counts against nobody. */
export function sectionOfSupplier(caps: Pick<SpendCaps, "pastrySuppliers" | "leftOut">, supplierName: string | null | undefined): CapSection | null {
  const s = (supplierName ?? "").trim().toLowerCase()
  if (!s) return null
  if (caps.leftOut.some((x) => s.includes(x))) return null
  if (caps.pastrySuppliers.some((x) => s.includes(x))) return "PASTRY"
  return "KITCHEN"
}

const addDays = (iso: string, n: number): string => {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Today's date in Queensland (UTC+10, no daylight saving). */
export function todayAest(now: Date): string {
  return new Date(now.getTime() + 10 * 3600 * 1000).toISOString().slice(0, 10)
}

export interface CapInvoice {
  supplierName: string | null
  /** yyyy-mm-dd */
  invoiceDate: string
  /** Ex GST, already cut to Currumbin's share when the invoice is shared. Credits are negative. */
  exGst: number
}

export type CapWeekState = "coming" | "now" | "done"

export interface CapRow {
  weekStartWed: string
  weekEndTue: string
  label: string
  state: CapWeekState
  cap: number
  spent: number
  /** cap minus spent; negative when over. */
  left: number
  over: boolean
  /** 0 to 1, how much of the bar is filled. */
  fill: number
}

/** One row per week that has a cap for this section, oldest first. */
export function capRows(caps: SpendCaps, section: CapSection, invoices: CapInvoice[], today: string): CapRow[] {
  const rows: CapRow[] = []
  for (const w of caps.weeks) {
    const c = w.caps[section]
    if (c === undefined) continue
    const end = addDays(w.weekStartWed, 6)
    let spent = 0
    for (const inv of invoices) {
      if (inv.invoiceDate < w.weekStartWed || inv.invoiceDate > end) continue
      if (sectionOfSupplier(caps, inv.supplierName) !== section) continue
      spent += inv.exGst
    }
    spent = Math.round(spent)
    const state: CapWeekState = today < w.weekStartWed ? "coming" : today > end ? "done" : "now"
    rows.push({
      weekStartWed: w.weekStartWed,
      weekEndTue: end,
      label: w.label,
      state,
      cap: c,
      spent,
      left: c - spent,
      over: spent > c,
      fill: Math.max(0, Math.min(1, spent / c)),
    })
  }
  return rows
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
/** "Wed 23 to Tue 29 Dec", or "Wed 30 Dec to Tue 5 Jan" across a month end. */
export function weekSpan(weekStartWed: string): string {
  const s = new Date(`${weekStartWed}T00:00:00Z`)
  const e = new Date(`${addDays(weekStartWed, 6)}T00:00:00Z`)
  const sm = MONTHS[s.getUTCMonth()]
  const em = MONTHS[e.getUTCMonth()]
  return sm === em ? `Wed ${s.getUTCDate()} to Tue ${e.getUTCDate()} ${em}` : `Wed ${s.getUTCDate()} ${sm} to Tue ${e.getUTCDate()} ${em}`
}

export const dollars = (n: number): string => `$${Math.abs(Math.round(n)).toLocaleString("en-AU")}`
