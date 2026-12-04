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

export function linesByItem(items: ItemForLines[], lines: InvoiceItemLine[]): Map<string, QtyLine[]> {
  const out = new Map<string, QtyLine[]>()

  // The supplier's invoiced products, one group per product code / description.
  type Product = { supplierId: string; supplierName: string; key: string; descriptions: Set<string>; latest: InvoiceItemLine; lines: QtyLine[] }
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
    out.set(it.id, [...p.lines])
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
    const arr = out.get(m.quote.id) ?? []
    arr.push(...p.lines)
    out.set(m.quote.id, arr)
  }
  return out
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
