/**
 * Which invoice lines are which order item, so each item has an 8-week
 * usual. Pure, no database.
 *
 *  - Invoice-priced items (./invoice-items.ts) carry their invoiceKey: the
 *    same supplier's lines with that key.
 *  - Order-form items have no product code. Each invoiced product of the
 *    same supplier is read against the form rows with the cost cards'
 *    quote matcher (price-alerts/card-sync.ts matchQuote: every word of the
 *    form name in the invoice descriptions, the same variant words, and a
 *    price within 1.5x, so a 3 kg bag never counts as the 13.6 kg one).
 *    A form row nothing matches has no usual, and gets no suggestion.
 */
import { matchQuote, type QuoteRow } from "@/lib/price-alerts/card-sync"
import { effectivePrice, invoiceKeyFor, isChargeLine, type InvoiceItemLine } from "./invoice-items"

export interface ItemForLines {
  id: string
  supplierId: string
  supplierName: string
  name: string
  packPrice: number
  unit: string | null
  unitPrice: number | null
  priceSource: string
  invoiceKey: string | null
}

export interface QtyLine {
  date: Date
  qty: number
}

type Product = { supplierId: string; supplierName: string; key: string; descriptions: Set<string>; latest: InvoiceItemLine; lines: QtyLine[] }

/**
 * Each item's invoiced products, with the price basis for an order-form
 * match: `ratio` is the latest billed price over the quoted price it was
 * matched on (pack or per kg / L), null for an invoice-priced item (its
 * product is the item itself).
 */
function matchProducts(items: ItemForLines[], lines: InvoiceItemLine[]): Map<string, Array<{ p: Product; ratio: number | null }>> {
  const out = new Map<string, Array<{ p: Product; ratio: number | null }>>()
  const add = (id: string, m: { p: Product; ratio: number | null }) => {
    const arr = out.get(id)
    if (arr) arr.push(m)
    else out.set(id, [m])
  }

  // The supplier's invoiced products, one group per product code / description.
  const products = new Map<string, Product>()
  for (const l of lines) {
    if (!((l.quantity ?? 0) > 0) || isChargeLine(l)) continue
    const key = invoiceKeyFor(l)
    const k = `${l.supplierId}|${key}`
    const p = products.get(k) ?? { supplierId: l.supplierId, supplierName: l.supplierName, key, descriptions: new Set<string>(), latest: l, lines: [] }
    p.descriptions.add(l.description)
    p.lines.push({ date: l.invoiceDate, qty: l.quantity as number })
    if (l.invoiceDate.getTime() >= p.latest.invoiceDate.getTime()) p.latest = l
    products.set(k, p)
  }

  const claimed = new Set<string>()
  for (const it of items) {
    if (it.priceSource !== "INVOICE" || !it.invoiceKey) continue
    const p = products.get(`${it.supplierId}|${it.invoiceKey}`)
    if (!p) continue
    add(it.id, { p, ratio: null })
    claimed.add(`${it.supplierId}|${it.invoiceKey}`)
  }

  const formBySupplier = new Map<string, QuoteRow[]>()
  for (const it of items) {
    if (it.priceSource === "INVOICE") continue
    const arr = formBySupplier.get(it.supplierId) ?? []
    arr.push({ id: it.id, supplierName: it.supplierName, name: it.name, packPrice: it.packPrice, unit: it.unit, unitPrice: it.unitPrice })
    formBySupplier.set(it.supplierId, arr)
  }
  for (const [k, p] of products) {
    if (claimed.has(k)) continue
    const quotes = formBySupplier.get(p.supplierId)
    if (!quotes?.length) continue
    const price = effectivePrice(p.latest)
    if (price == null) continue
    const m = matchQuote({ supplierName: quotes[0].supplierName, description: [...p.descriptions], billedUnit: p.latest.unit, billedPrice: price }, quotes)
    if (!m) continue
    add(m.quote.id, { p, ratio: m.ratio })
  }
  return out
}

export function linesByItem(items: ItemForLines[], lines: InvoiceItemLine[]): Map<string, QtyLine[]> {
  const out = new Map<string, QtyLine[]>()
  for (const [id, ms] of matchProducts(items, lines)) out.set(id, ms.flatMap((m) => m.p.lines))
  return out
}

/** What an item was last charged, from its invoices. */
export interface ChargedPrice {
  /** Price of one order pack as charged (line total over quantity). */
  pack: number
  /** The same per kg / L / count unit of the item, when the item has one. */
  unit: number | null
  /** Invoice date of that line. */
  date: Date
}

/**
 * Each item's latest charged price, matched the same way as its usual
 * (linesByItem). An order-form item's price is read on the basis its
 * invoice was matched on, so a cheese billed per kg comes back as a pack
 * price and a per kg price that both line up with the quote.
 */
export function chargedPriceByItem(items: ItemForLines[], lines: InvoiceItemLine[]): Map<string, ChargedPrice> {
  const byId = new Map(items.map((it) => [it.id, it]))
  const out = new Map<string, ChargedPrice>()
  for (const [id, ms] of matchProducts(items, lines)) {
    const it = byId.get(id)
    if (!it) continue
    const latest = ms.reduce((a, b) => (b.p.latest.invoiceDate.getTime() > a.p.latest.invoiceDate.getTime() ? b : a))
    const billed = effectivePrice(latest.p.latest)
    if (billed == null || !(billed > 0)) continue
    let pack: number
    let unit: number | null
    if (latest.ratio == null) {
      // An invoice-priced item: its pack is the billed unit.
      pack = billed
      unit = it.unitPrice != null && it.packPrice > 0 ? (billed * it.unitPrice) / it.packPrice : null
    } else {
      pack = it.packPrice * latest.ratio
      unit = it.unitPrice != null ? it.unitPrice * latest.ratio : null
    }
    out.set(id, { pack: round2(pack), unit: unit == null ? null : Math.round(unit * 10000) / 10000, date: latest.p.latest.invoiceDate })
  }
  return out
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

/**
 * Order-form rows' supplier product codes, from the supplier's own invoice
 * lines (the same quote matcher as linesByItem). Only products whose
 * invoices print a code; the most-bought product wins when two match.
 */
export function formItemCodes(items: ItemForLines[], lines: InvoiceItemLine[]): Map<string, string> {
  const byProduct = new Map<string, { supplierId: string; descriptions: Set<string>; latest: InvoiceItemLine; code: string; qty: number }>()
  for (const l of lines) {
    const code = l.productCode?.trim()
    if (!code || !((l.quantity ?? 0) > 0) || isChargeLine(l)) continue
    const k = `${l.supplierId}|${code.toUpperCase()}`
    const p = byProduct.get(k) ?? { supplierId: l.supplierId, descriptions: new Set<string>(), latest: l, code, qty: 0 }
    p.descriptions.add(l.description)
    p.qty += l.quantity as number
    if (l.invoiceDate.getTime() >= p.latest.invoiceDate.getTime()) p.latest = l
    byProduct.set(k, p)
  }
  const quotesBySupplier = new Map<string, QuoteRow[]>()
  for (const it of items) {
    if (it.priceSource === "INVOICE") continue
    const arr = quotesBySupplier.get(it.supplierId) ?? []
    arr.push({ id: it.id, supplierName: it.supplierName, name: it.name, packPrice: it.packPrice, unit: it.unit, unitPrice: it.unitPrice })
    quotesBySupplier.set(it.supplierId, arr)
  }
  const best = new Map<string, { code: string; qty: number }>()
  for (const p of byProduct.values()) {
    const quotes = quotesBySupplier.get(p.supplierId)
    if (!quotes?.length) continue
    const price = effectivePrice(p.latest)
    if (price == null) continue
    const m = matchQuote({ supplierName: quotes[0].supplierName, description: [...p.descriptions], billedUnit: p.latest.unit, billedPrice: price }, quotes)
    if (!m) continue
    const cur = best.get(m.quote.id)
    if (!cur || p.qty > cur.qty) best.set(m.quote.id, { code: p.code, qty: p.qty })
  }
  return new Map([...best].map(([id, v]) => [id, v.code]))
}
