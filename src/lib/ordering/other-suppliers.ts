/**
 * Chloe, 12 Dec 2026, on the chef order form: show what we are really being
 * charged, with the quote in brackets, "also show the live price of the other
 * suppliers in red or green based on who is more or less".
 *
 * For one order line: the same product at other suppliers (chosen or not),
 * each at its latest invoice price when we have one, else its quote, compared
 * per kg / L / count unit with this line's own price. Prices as charged, no
 * rebate taken off, so the colour always agrees with the numbers on screen.
 * Pure, no database.
 *
 * "The same product" is the cheaper-supplier flag's test (flags.ts): plainly
 * the same name, the same variant words (salted is not unsalted), the same
 * unit, and for a count unit the same printed size. Products whose invoices
 * never share a word (Gold Coast Eggs' "15 dozen" trays and Knotsbury Farm's
 * "XL CATERING") are tied together in SAME_PRODUCT below.
 */
import { sameProductScore } from "@/lib/preferred-supplier"
import { VARIANT_WORDS } from "@/lib/price-alerts/card-sync"
import { SAME_PRODUCT_MIN } from "./flags"

export interface PriceItem {
  id: string
  supplierId: string
  supplier: string
  name: string
  packSize: string | null
  /** Pack price on the item: the quote for an order-form row, the latest invoice for an invoice-priced one. */
  packPrice: number
  unit: string | null
  unitPrice: number | null
  priceSource: string
  active: boolean
}

export interface Charged {
  pack: number
  unit: number | null
  date: Date
}

export interface OtherPrice {
  supplier: string
  name: string
  /** The price compared, per `per`. */
  price: number
  /** "a kg", "a litre", "each", "a box" ... */
  per: string
  /** From an invoice (true) or the supplier's quote (false). */
  invoiced: boolean
  /** Their price against ours, in percent: negative = cheaper than ours. Null when the two cannot be compared (no colour). */
  pct: number | null
}

/** Within this, two prices are the same: no colour. */
export const SAME_PRICE_PCT = 0.5

/** At most this many other suppliers on a line, cheapest first. */
export const MAX_OTHERS = 3

/**
 * Products that are the same thing under names that never match. `count`
 * is how many are in one pack when the supplier's invoice says so; two
 * members compare (and get a colour) only when both counts are known.
 */
export const SAME_PRODUCT: Array<{ product: string; per: string; members: Array<{ supplier: string; name: RegExp; count: number | null }> }> = [
  {
    product: "eggs",
    per: "an egg",
    members: [
      // "Sunny Queen Free Range trays Large 50g 15 dozen"
      { supplier: "Gold Coast Eggs", name: /15\s*doz/i, count: 180 },
      // "XL CATERING": the invoice does not say how many eggs are in the box.
      { supplier: "Knotsbury Farm", name: /\bcatering\b/i, count: null },
    ],
  },
]

function words(s: string): Set<string> {
  return new Set(s.toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter(Boolean))
}

function sameVariants(a: string, b: string): boolean {
  const wa = words(a)
  const wb = words(b)
  for (const v of VARIANT_WORDS) if (wa.has(v) !== wb.has(v)) return false
  return true
}

/** Sizes printed in a name ("120L", "500 ml", "3kg"), normalised. */
function measures(name: string): string {
  const out: string[] = []
  for (const m of name.toLowerCase().matchAll(/(\d+(?:\.\d+)?)\s*(kg|g|gm|gr|ml|l|lt|ltr|cm|mm|oz)\b/g)) out.push(`${Number(m[1])}${m[2]}`)
  return out.sort().join(",")
}

function baseUnit(u: string | null): string {
  const k = (u ?? "").trim().toLowerCase()
  if (k === "l" || k === "lt" || k === "litre") return "l"
  if (k === "ea" || k === "each") return "each"
  if (k === "bun" || k === "bunch") return "bunch"
  if (k === "pun" || k === "punnet") return "punnet"
  return k
}

function perWords(unit: string): string {
  if (unit === "kg") return "a kg"
  if (unit === "l") return "a litre"
  if (unit === "each") return "each"
  return unit ? `a ${unit}` : "a pack"
}

function groupOf(it: Pick<PriceItem, "supplier" | "name">) {
  for (const g of SAME_PRODUCT) {
    const m = g.members.find((x) => x.supplier === it.supplier && x.name.test(it.name))
    if (m) return { g, m }
  }
  return null
}

const pctOf = (theirs: number, ours: number) => Math.round(((theirs - ours) / ours) * 1000) / 10

/**
 * The other suppliers for `row`. `charged` holds the latest invoice price of
 * any item that has one (ours included).
 */
export function otherSuppliers(row: PriceItem, candidates: PriceItem[], charged: Map<string, Charged>): OtherPrice[] {
  const mineCharged = charged.get(row.id)
  const out: OtherPrice[] = []
  const seen = new Set<string>()

  const group = groupOf(row)
  if (group) {
    const ourPack = mineCharged?.pack ?? row.packPrice
    for (const c of candidates) {
      if (c.id === row.id || c.supplierId === row.supplierId) continue
      const cg = groupOf(c)
      if (!cg || cg.g !== group.g) continue
      const ch = charged.get(c.id)
      const theirPack = ch?.pack ?? c.packPrice
      if (!(theirPack > 0)) continue
      const counts = group.m.count && cg.m.count ? { ours: group.m.count, theirs: cg.m.count } : null
      const key = `${c.supplierId}|${c.name.toLowerCase()}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push(
        counts
          ? { supplier: c.supplier, name: c.name, price: round(theirPack / counts.theirs, 4), per: group.g.per, invoiced: !!ch, pct: pctOf(theirPack / counts.theirs, ourPack / counts.ours) }
          : { supplier: c.supplier, name: c.name, price: round(theirPack, 2), per: c.packSize ? `a ${c.packSize.toLowerCase() === "each" ? "box" : c.packSize}` : "a pack", invoiced: !!ch, pct: null },
      )
    }
    return finish(out)
  }

  const unit = baseUnit(row.unit)
  const ourUnit = mineCharged?.unit ?? row.unitPrice
  if (!unit || ourUnit == null || !(ourUnit > 0)) return []
  const metric = unit === "kg" || unit === "l"
  for (const c of candidates) {
    if (c.id === row.id || c.supplierId === row.supplierId) continue
    if (baseUnit(c.unit) !== unit) continue
    if (sameProductScore(row.name, c.name) < (metric ? SAME_PRODUCT_MIN : 0.8)) continue
    if (!metric && measures(row.name) !== measures(c.name)) continue
    if (!sameVariants(row.name, c.name)) continue
    const ch = charged.get(c.id)
    const theirUnit = ch?.unit ?? c.unitPrice
    if (theirUnit == null || !(theirUnit > 0)) continue
    // One line per supplier product: the invoice-priced and order-form copies of one product are one supplier.
    const key = `${c.supplierId}|${c.name.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ supplier: c.supplier, name: c.name, price: round(theirUnit, 2), per: perWords(unit), invoiced: !!ch, pct: pctOf(theirUnit, ourUnit) })
  }
  return finish(out)
}

/** Cheapest first, one line per supplier (its cheapest product), at most MAX_OTHERS. */
function finish(list: OtherPrice[]): OtherPrice[] {
  const bySupplier = new Map<string, OtherPrice>()
  for (const o of list) {
    const cur = bySupplier.get(o.supplier)
    if (!cur || o.price < cur.price) bySupplier.set(o.supplier, o)
  }
  return [...bySupplier.values()]
    .sort((a, b) => (a.pct ?? 0) - (b.pct ?? 0) || a.price - b.price || a.supplier.localeCompare(b.supplier))
    .slice(0, MAX_OTHERS)
}

/** Green, red or plain for a price against ours. */
export function tone(o: Pick<OtherPrice, "pct">): "cheaper" | "dearer" | "same" | "unknown" {
  if (o.pct == null) return "unknown"
  if (o.pct <= -SAME_PRICE_PCT) return "cheaper"
  if (o.pct >= SAME_PRICE_PCT) return "dearer"
  return "same"
}

function round(n: number, dp: number): number {
  const f = 10 ** dp
  return Math.round(n * f) / f
}
