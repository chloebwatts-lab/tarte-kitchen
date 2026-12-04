/**
 * Flags on an order line: where-to-order sheet says another supplier, a
 * cheaper supplier on our books has the same product, or a dearer pack of
 * it from the same supplier. Pure, no database.
 *
 *  - Sheet: the "Where to order it" sheet (src/lib/where-to-order/sheet.ts)
 *    is the house call, chef and quality notes included. When it names
 *    another supplier for this item, that is said first.
 *  - Cheaper supplier: another active order item that is plainly the same
 *    product (preferred-supplier.ts sameProductScore, plus the same
 *    variant words: diced is not whole, lactose free is not full cream),
 *    priced per kg / L / same count unit, net of Bidfood's rebate, at least
 *    CHEAPER_PCT cheaper. House choices (KNOWN_CHOICES, a form note that
 *    says chef, house, only, backup or trial) are never second-guessed.
 *  - Dearer pack: the same supplier's other pack of the same product
 *    (10 L olive oil when the 4 L tins are cheaper a litre).
 */
import { netPrice, rebateFor, sameProductScore, productTokens } from "@/lib/preferred-supplier"
import { VARIANT_WORDS } from "@/lib/price-alerts/card-sync"
import { KNOWN_CHOICES } from "@/lib/price-alerts/dearer-supplier"
import { ruleFor } from "@/lib/where-to-order/sheet"
import { verdict } from "@/lib/where-to-order/audit"

export const CHEAPER_PCT = 5
export const SAME_PRODUCT_MIN = 0.5

export interface FlagItem {
  id: string
  supplier: string
  name: string
  packSize: string | null
  /** Base unit of unitPrice: "kg", "L", or a count unit ("each", "bunch"). */
  unit: string | null
  /** Price per `unit`, gross (before any rebate). */
  unitPrice: number | null
  notes: string | null
}

export type OrderFlag =
  | { kind: "sheet"; orderFrom: string; item: string; say: string | null }
  | { kind: "cheaper"; supplier: string; name: string; pct: number; per: string }
  | { kind: "pack"; name: string; packSize: string | null; pct: number; per: string }

const HOUSE_NOTE = /\b(chef|chefs'?|house|only|backup|back-up|trial|quality)\b/i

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
  for (const m of name.toLowerCase().matchAll(/(\d+(?:\.\d+)?)\s*(kg|g|gm|gr|ml|l|lt|ltr|cm|mm)\b/g)) out.push(`${Number(m[1])}${m[2]}`)
  return out.sort().join(",")
}

function isKnownChoice(name: string): boolean {
  const mine = productTokens(name)
  for (const k of KNOWN_CHOICES) {
    const t = productTokens(k)
    if (t.size > 0 && [...t].every((w) => mine.has(w))) return true
  }
  return false
}

function baseUnit(u: string | null): string {
  const k = (u ?? "").trim().toLowerCase()
  if (k === "l" || k === "lt" || k === "litre") return "l"
  if (k === "ea" || k === "each") return "each"
  if (k === "bun" || k === "bunch") return "bunch"
  if (k === "pun" || k === "punnet") return "punnet"
  return k
}

export function perLabel(unit: string | null): string {
  const u = baseUnit(unit)
  if (u === "kg") return "a kg"
  if (u === "l") return "a litre"
  return u ? `a ${u}` : "a pack"
}

/** The flags for one order item against every active item at the venue. */
export function orderFlags(row: FlagItem, candidates: FlagItem[]): OrderFlag[] {
  const out: OrderFlag[] = []

  const rule = ruleFor(row.name)
  if (rule) {
    const v = verdict(rule, row.supplier, row.name)
    if (v.kind === "off") out.push({ kind: "sheet", orderFrom: rule.orderFrom, item: rule.item, say: v.say })
  }

  if (row.unitPrice == null || !(row.unitPrice > 0) || isKnownChoice(row.name)) return out
  const house = HOUSE_NOTE.test(row.notes ?? "")
  const unit = baseUnit(row.unit)
  if (!unit) return out
  const mine = netPrice(row.unitPrice, rebateFor(row.supplier))

  let cheaper: { c: FlagItem; net: number } | null = null
  let pack: { c: FlagItem; net: number } | null = null
  for (const c of candidates) {
    if (c.id === row.id || c.unitPrice == null || !(c.unitPrice > 0)) continue
    if (baseUnit(c.unit) !== unit) continue
    // A count unit (bunch, each, bag) compares only when it is plainly the
    // same item of the same size: 120 L bin bags are not 73 L ones.
    const metric = unit === "kg" || unit === "l"
    if (sameProductScore(row.name, c.name) < (metric ? SAME_PRODUCT_MIN : 0.8)) continue
    if (!metric && measures(row.name) !== measures(c.name)) continue
    if (!sameVariants(row.name, c.name)) continue
    const net = netPrice(c.unitPrice, rebateFor(c.supplier))
    if (!(net <= mine * (1 - CHEAPER_PCT / 100))) continue
    if (c.supplier === row.supplier) {
      if ((c.packSize ?? "") === (row.packSize ?? "")) continue
      if (!pack || net < pack.net) pack = { c, net }
    } else if (!house && !(rule && out.length > 0)) {
      if (!cheaper || net < cheaper.net) cheaper = { c, net }
    }
  }
  const pct = (net: number) => Math.round((1 - net / mine) * 100)
  if (cheaper) out.push({ kind: "cheaper", supplier: cheaper.c.supplier, name: cheaper.c.name, pct: pct(cheaper.net), per: perLabel(row.unit) })
  if (pack) out.push({ kind: "pack", name: pack.c.name, packSize: pack.c.packSize, pct: pct(pack.net), per: perLabel(row.unit) })
  return out
}

/** One plain line per flag, for the order page. Percentages and supplier names only. */
export function flagText(f: OrderFlag): string {
  switch (f.kind) {
    case "sheet":
      return f.say ? `Where to order it: ${f.item}, ${f.say}` : `Where to order it says ${f.orderFrom} for this`
    case "cheaper":
      return `${f.supplier} has it ${f.pct}% cheaper ${f.per}`
    case "pack":
      return `The ${f.packSize ? `${f.packSize} ` : ""}pack is ${f.pct}% cheaper ${f.per}`
  }
}
