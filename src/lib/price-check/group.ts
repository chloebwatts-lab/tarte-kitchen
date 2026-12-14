/**
 * Price check's search and grouping, pure so it is tested.
 *
 * Chloe, 12 Dec 2026: Price check "isn't showing all items, like paper cups
 * and eggs (we now have two suppliers)". It only read invoice lines linked to
 * a recipe ingredient, so packaging, cleaning and anything never costed into
 * a dish (Knotsbury Farm's "XL CATERING" eggs, the paper cups) never showed,
 * and "paper cups" had to appear word for word. Now:
 *
 *  - every invoice line counts; a line linked to an ingredient groups under
 *    it, any other line groups by its supplier's product (code, else the
 *    description);
 *  - every word typed must appear in the ingredient, the description or the
 *    supplier, plural or not ("paper cups" finds "CUPS PAPER 8OZ");
 *  - a supplier that only sells one kind of thing is found by that kind:
 *    "eggs" finds Knotsbury Farm, whose invoices never say egg.
 *  - the price is what we paid (line total over quantity), so a standing
 *    discount is in it; delivery fees and levies never show.
 */
import { cleanDescription, effectivePrice, invoiceKeyFor, INVOICE_ITEM_SUPPLIERS, isChargeLine } from "@/lib/ordering/invoice-items"

export type PriceVenue = "BURLEIGH" | "BEACH_HOUSE" | "TEA_GARDEN"

export interface PriceLine {
  ingredientId: string | null
  ingredientName: string | null
  venue: PriceVenue
  supplierId: string | null
  supplier: string | null
  description: string
  productCode: string | null
  unit: string | null
  unitPrice: number | null
  quantity: number | null
  lineTotal: number | null
  invoiceDate: Date
}

export type VenuePriceRow = {
  venue: PriceVenue
  supplier: string | null
  unitPrice: number
  unit: string | null
  lastSeen: string // ISO date
  lastDescription: string // exact line as it read on the invoice
}

export type ItemPrices = {
  /** Stable key: the ingredient, else the supplier's product. */
  id: string
  name: string
  rows: VenuePriceRow[]
  /** True when two rows' latest like-for-like price differs. */
  varies: boolean
  cheapest: VenuePriceRow | null
  dearest: VenuePriceRow | null
}

/** Plural or not: "cups" also finds "cup", "eggs" also "egg". */
export function searchWords(query: string): string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/[^a-z0-9&'.-]/g, ""))
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
}

/**
 * Words the supplier may write for the same thing. Invoices and forms say
 * "IQF" (or "FRZ") where a person types "frozen" (Shawna, 13 Dec 2026:
 * frozen strawberries and blueberries did not show).
 */
const SAME_WORDS: string[][] = [["frozen", "iqf", "frz"]]

/**
 * Every way a search word may be written on an invoice or a form, any one
 * of which counts. "strawberries" (searched as "strawberrie") also finds
 * "Strawberry IQF 1kg", and "strawberry" also finds "STRAWBERRIES IQF".
 */
export function wordForms(w: string): string[] {
  const out = new Set([w])
  if (w.length > 4 && w.endsWith("ie")) out.add(`${w.slice(0, -2)}y`)
  if (w.length > 4 && /[^aeiou]y$/.test(w)) out.add(`${w.slice(0, -1)}ie`)
  for (const group of SAME_WORDS) if (group.includes(w)) for (const g of group) out.add(g)
  return [...out]
}

/** Every search word is in the text, in one of its forms. `text` must be lower case. */
export function hasEveryWord(text: string, words: string[]): boolean {
  return words.length > 0 && words.every((w) => wordForms(w).some((f) => text.includes(f)))
}

/**
 * Suppliers that only sell one kind of thing, found by that kind's name
 * ("eggs" -> the egg farms). Kinds of more than one word ("Fruit & Veg")
 * are left out: "fruit" would list every line the grocer sends.
 */
export function suppliersForKind(query: string, kinds: Record<string, string> = INVOICE_ITEM_SUPPLIERS): string[] {
  const words = searchWords(query)
  if (words.length !== 1) return []
  const w = words[0]
  return Object.entries(kinds)
    .filter(([, kind]) => {
      const k = kind.toLowerCase()
      if (/\s/.test(k)) return false
      const singular = k.endsWith("s") && !k.endsWith("ss") ? k.slice(0, -1) : k
      return w === k || w === singular
    })
    .map(([name]) => name)
}

/** Every word in the ingredient, the description or the supplier, or the supplier is one found by kind. */
export function lineMatches(l: Pick<PriceLine, "ingredientName" | "description" | "supplier">, words: string[], kindSuppliers: string[]): boolean {
  if (words.length === 0) return false
  if (l.supplier && kindSuppliers.includes(l.supplier)) return true
  const hay = `${l.ingredientName ?? ""} ${l.description} ${l.supplier ?? ""}`.toLowerCase()
  return hasEveryWord(hay, words)
}

const VENUE_ORDER: Record<PriceVenue, number> = { BURLEIGH: 0, BEACH_HOUSE: 1, TEA_GARDEN: 2 }

/** The latest price per item, venue and supplier, best matches first. */
export function groupPrices(lines: PriceLine[], query: string, limit = 40, kindSuppliers: string[] = suppliersForKind(query)): ItemPrices[] {
  const items = new Map<string, { id: string; name: string; latestAt: number; byRow: Map<string, { row: VenuePriceRow; at: number }> }>()
  for (const l of lines) {
    if (isChargeLine(l)) continue
    const price = effectivePrice(l)
    if (price == null || !(price > 0)) continue
    const id = l.ingredientId ?? `p:${l.supplierId ?? l.supplier ?? "?"}|${invoiceKeyFor(l)}`
    const at = l.invoiceDate.getTime()
    let item = items.get(id)
    if (!item) {
      item = { id, name: l.ingredientName ?? cleanDescription(l.description), latestAt: at, byRow: new Map() }
      items.set(id, item)
    }
    // A product's name follows its latest description.
    if (!l.ingredientName && at >= item.latestAt) item.name = cleanDescription(l.description)
    item.latestAt = Math.max(item.latestAt, at)
    const rk = `${l.venue}|${l.supplier ?? ""}`
    const cur = item.byRow.get(rk)
    if (!cur || at > cur.at) {
      item.byRow.set(rk, {
        at,
        row: {
          venue: l.venue,
          supplier: l.supplier,
          unitPrice: Math.round(price * 10000) / 10000,
          unit: l.unit,
          lastSeen: l.invoiceDate.toISOString(),
          lastDescription: l.description,
        },
      })
    }
  }

  const out: Array<ItemPrices & { latestAt: number }> = []
  for (const it of items.values()) {
    const rows = [...it.byRow.values()].map((r) => r.row).sort((a, b) => a.unitPrice - b.unitPrice || VENUE_ORDER[a.venue] - VENUE_ORDER[b.venue])
    // "Varies" only when the same unit is being compared, so a per kg line is never set against a per tray one.
    const byUnit = new Map<string, number[]>()
    for (const r of rows) {
      const k = (r.unit ?? "").toLowerCase()
      byUnit.set(k, [...(byUnit.get(k) ?? []), r.unitPrice])
    }
    const varies = [...byUnit.values()].some((p) => Math.max(...p) - Math.min(...p) > 0.01)
    out.push({ id: it.id, name: it.name, rows, varies, cheapest: rows[0] ?? null, dearest: rows[rows.length - 1] ?? null, latestAt: it.latestAt })
  }

  // Best first: the suppliers of that kind ("eggs": the egg farms, not
  // eggplant), then a name that leads with the word ("CUPS PAPER 8OZ" before
  // "TRAY CARRY 2-4 CUP PAPER"), then any name with every word, then the
  // most recently bought.
  const words = searchWords(query)
  const isWord = (token: string, w: string) => token === w || token === `${w}s` || token === `${w}es`
  const rank = (it: ItemPrices) => {
    if (kindSuppliers.length > 0 && it.rows.some((r) => r.supplier && kindSuppliers.includes(r.supplier))) return 0
    const tokens = it.name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
    if (words.length === 0 || !words.every((w) => wordForms(w).some((f) => tokens.some((t) => t.startsWith(f))))) return 3
    return words.some((w) => wordForms(w).some((f) => isWord(tokens[0] ?? "", f) || (f.endsWith("ie") && tokens[0] === `${f}s`))) ? 1 : 2
  }
  out.sort((a, b) => rank(a) - rank(b) || b.latestAt - a.latestAt || b.rows.length - a.rows.length)
  return out.slice(0, limit).map(({ latestAt: _latestAt, ...rest }) => rest)
}
