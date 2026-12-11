/**
 * Order items for suppliers with no order form, built from what we were
 * actually charged. Pure, no database (the nightly sync is
 * ./invoice-items-sync.ts).
 *
 * 4 Dec 2026: only 7 suppliers had an order form, about a third of
 * Currumbin's weekly spend, so the department order pages had no produce,
 * fish, meat, eggs, bread, coffee or milk. Each product invoiced at the
 * venue in the last 8 weeks becomes an order item at its LATEST price:
 *
 *  - The price is what we paid per billed unit (line total / quantity),
 *    so a standing discount (Jensens about 10% off the printed price) is
 *    in it. A line with no total falls back to the printed price.
 *  - Produce is priced weekly, so the price is the latest one and the
 *    order screen shows its date. These are invoice prices, not quotes.
 *  - One product = the supplier's product code, else the cleaned
 *    description. The name follows the latest description.
 *  - Kept when bought on 2+ days in the 8 weeks, or in the last 4 weeks.
 *    Delivery fees, fuel levies and the like are never order items.
 */
import { normaliseUnit, parsePackSize } from "@/lib/invoices/units"

export const INVOICE_ITEM_WINDOW_DAYS = 56
export const INVOICE_ITEM_RECENT_DAYS = 28

/**
 * Suppliers whose order items come from invoices, with the order-form
 * category that puts them on the right department page
 * (src/lib/departments.ts). Keyed by Invoice.supplierName.
 */
export const INVOICE_ITEM_SUPPLIERS: Record<string, string> = {
  Jensens: "Fruit & Veg",
  "Pacific Wholesale": "Fruit & Veg",
  "Coastal Fresh": "Fruit & Veg",
  "The Fish Factory": "Seafood",
  "Marrow Meats": "Meat",
  "Son Of A Bunn": "Meat",
  "Knotsbury Farm": "Eggs",
  // Still used now and then at Currumbin, and at Burleigh (Chloe, 4 Dec 2026)
  "Gold Coast Eggs": "Eggs",
  "Pixel Bread": "Bread",
  Breadtop: "Bread",
  Panya: "Bread",
  "Parallel Roasters": "Coffee",
  // Barista milk: Coffee & bar orders it ("2L CAPO" never says milk, so Dairy sent it to Kitchen)
  EasyVend: "Beverages",
  // Haloumi, burrata, mozzarella, prosciutto: emailed orders from 4 Dec 2026
  "Gold Coast Premium Foods": "Dairy",
}

export interface InvoiceItemLine {
  supplierId: string
  supplierName: string
  invoiceDate: Date
  createdAt: Date
  description: string
  productCode: string | null
  unit: string | null
  quantity: number | null
  unitPrice: number | null
  lineTotal: number | null
}

export interface InvoiceItemSpec {
  supplierId: string
  supplierName: string
  invoiceKey: string
  /** The supplier's product code when the invoice prints one. */
  supplierCode: string | null
  name: string
  /** What one "pack" on the order is: the billed unit ("kg", "each", "bunch"). */
  packSize: string
  packPrice: number
  /** Base unit for comparing suppliers and packs: "kg", "L", or the count unit. */
  unit: string
  /** Price per `unit`, null when the pack could not be read. */
  unitPrice: number | null
  priceDate: Date
  category: string
  /** Delivery days it was on in the window, for the keep rule and the record. */
  days: number
}

const CHARGE_RE = /\b(delivery|freight|fuel levy|levy|surcharge|card fee|merchant fee|rounding|deposit|minimum order|cartage|courier|postage|shipping)\b/i
const DAY = 86_400_000

export function isChargeLine(l: { description: string; productCode: string | null }): boolean {
  return CHARGE_RE.test(l.description) || /^charges?$/i.test(l.productCode?.trim() ?? "")
}

/**
 * A supplier's note typed into the description, not a product name: a
 * price, a question, talk of margin or profit. Never an order item name on
 * a staff page (4 Dec 2026: a Fish Factory line carried a note about the
 * price that "was supposed to yield good margin").
 */
export function isNoteLine(l: { description: string }): boolean {
  return /\$|\?|\bmargins?\b|\bprofits?\b|missed off|\binv-?\d|\btop ?up\b|\bno code\b|\bunloaded\b|\bcredit\b|\brefund\b|\breplacement\b/i.test(l.description)
}

/** One product per supplier: the product code, else the description without spacing or case noise. */
export function invoiceKeyFor(l: { description: string; productCode: string | null }): string {
  // "FFFGURNOFF NZ" and "FFFGURNOFFNZ" are one Fish Factory product
  const code = l.productCode?.trim().replace(/\s+/g, "")
  if (code) return `code:${code.toUpperCase()}`
  return `desc:${cleanDescription(l.description).toLowerCase()}`
}

/** Tidy an invoice description into an item name. */
export function cleanDescription(d: string): string {
  return d.replace(/\s+/g, " ").replace(/\s*-\s*-\s*/g, " - ").trim().slice(0, 120)
}

/** Price per billed unit as charged: line total over quantity, else the printed price. */
export function effectivePrice(l: { quantity: number | null; unitPrice: number | null; lineTotal: number | null }): number | null {
  const q = l.quantity ?? 0
  if (q > 0 && (l.lineTotal ?? 0) > 0) return (l.lineTotal as number) / q
  if ((l.unitPrice ?? 0) > 0) return l.unitPrice as number
  return null
}

const COUNT_LABEL: Record<string, string> = {
  ea: "each",
  bunch: "bunch",
  punnet: "punnet",
  tray: "tray",
  box: "box",
  carton: "carton",
  bag: "bag",
  case: "case",
  pack: "pack",
  bottle: "bottle",
  can: "tin",
  jar: "jar",
  drum: "drum",
}

/**
 * The billed unit as an order pack, and the price per kg / L when the
 * unit or the description says how much is in it.
 */
export function packAndUnitPrice(description: string, unit: string | null, price: number): {
  packSize: string
  unit: string
  unitPrice: number | null
} {
  const u = normaliseUnit(unit)
  if (u === "kg") return { packSize: "kg", unit: "kg", unitPrice: round4(price) }
  if (u === "g") return { packSize: "g", unit: "kg", unitPrice: round4(price * 1000) }
  if (u === "l") return { packSize: "L", unit: "L", unitPrice: round4(price) }
  if (u === "ml") return { packSize: "ml", unit: "L", unitPrice: round4(price * 1000) }
  const label = COUNT_LABEL[u] ?? (u || "each")
  // "Sunny Queen Free Range trays Large 50g 15 dozen": 50 g is the egg's
  // grade, not the tray's weight (it priced eggs at $1,500 a kg). A count in
  // dozens prices each one.
  const dozen = description.match(/(\d+(?:\.\d+)?)\s*doz(?:en)?\b/i)
  if (dozen && Number(dozen[1]) > 0) {
    return { packSize: label, unit: "each", unitPrice: round4(price / (Number(dozen[1]) * 12)) }
  }
  const pack = parsePackSize(description)
  if (pack && pack.qty > 0 && (pack.unit === "kg" || pack.unit === "l")) {
    return { packSize: label, unit: pack.unit === "kg" ? "kg" : "L", unitPrice: round4(price / pack.qty) }
  }
  return { packSize: label, unit: label, unitPrice: null }
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000
}

function dayKey(d: Date): string {
  return d.toISOString().slice(0, 10)
}

/** The order items for these invoice lines (already limited to one venue group and the window). */
export function buildInvoiceItems(lines: InvoiceItemLine[], now: Date, categories: Record<string, string> = INVOICE_ITEM_SUPPLIERS): InvoiceItemSpec[] {
  const from = now.getTime() - INVOICE_ITEM_WINDOW_DAYS * DAY
  const recent = now.getTime() - INVOICE_ITEM_RECENT_DAYS * DAY
  const groups = new Map<string, InvoiceItemLine[]>()
  for (const l of lines) {
    const category = categories[l.supplierName]
    if (!category) continue
    if (l.invoiceDate.getTime() < from || l.invoiceDate.getTime() > now.getTime() + DAY) continue
    if (!((l.quantity ?? 0) > 0)) continue
    if (isChargeLine(l) || isNoteLine(l)) continue
    if (effectivePrice(l) == null) continue
    const k = `${l.supplierId}|${invoiceKeyFor(l)}`
    const arr = groups.get(k) ?? []
    arr.push(l)
    groups.set(k, arr)
  }

  const out: InvoiceItemSpec[] = []
  for (const [k, ls] of groups) {
    ls.sort((a, b) => a.invoiceDate.getTime() - b.invoiceDate.getTime() || a.createdAt.getTime() - b.createdAt.getTime())
    const latest = ls[ls.length - 1]
    const days = new Set(ls.map((l) => dayKey(l.invoiceDate))).size
    if (days < 2 && latest.invoiceDate.getTime() < recent) continue
    const price = effectivePrice(latest) as number
    const pu = packAndUnitPrice(latest.description, latest.unit, price)
    // The name a product is usually invoiced under, not one odd line's.
    const counts = new Map<string, number>()
    for (const l of ls) counts.set(cleanDescription(l.description), (counts.get(cleanDescription(l.description)) ?? 0) + 1)
    const usualName = [...counts].sort((a, b) => b[1] - a[1] || (a[0] === cleanDescription(latest.description) ? -1 : 1))[0][0]
    out.push({
      supplierId: latest.supplierId,
      supplierName: latest.supplierName,
      invoiceKey: k.slice(k.indexOf("|") + 1),
      supplierCode: latest.productCode?.trim().replace(/\s+/g, "") || null,
      name: usualName,
      packSize: pu.packSize,
      packPrice: Math.round(price * 100) / 100,
      unit: pu.unit,
      unitPrice: pu.unitPrice,
      priceDate: latest.invoiceDate,
      category: categories[latest.supplierName],
      days,
    })
  }

  // Two codes printed with the same description: keep the names apart.
  const seen = new Map<string, number>()
  for (const s of out) {
    const n = `${s.supplierId}|${s.name.toLowerCase()}`
    seen.set(n, (seen.get(n) ?? 0) + 1)
  }
  for (const s of out) {
    if ((seen.get(`${s.supplierId}|${s.name.toLowerCase()}`) ?? 0) > 1 && s.invoiceKey.startsWith("code:")) {
      s.name = `${s.name} (${s.invoiceKey.slice(5)})`.slice(0, 140)
    }
  }
  return out.sort((a, b) => a.supplierName.localeCompare(b.supplierName) || a.name.localeCompare(b.name))
}
