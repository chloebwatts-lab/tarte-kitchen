"use server"

import { db } from "@/lib/db"
import type { Venue } from "@/generated/prisma/client"
import {
  effectiveUnitPrice,
  metricConversionFactor,
  normaliseUnit,
} from "@/lib/invoices/units"

const STOP_WORDS = new Set([
  "the", "and", "of", "for", "with", "from", "a", "an",
  "kg", "gr", "ml", "ltr", "lt", "l", "g", "pcs", "pk", "ea", "each", "bag", "ctn", "case",
])

function tokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t))
}

function tokenOverlap(a: string[], b: string[]): number {
  const setB = new Set(b)
  let n = 0
  for (const t of a) if (setB.has(t)) n++
  return n
}

/**
 * Express the invoice line's price + quantity in the approved item's pack
 * basis. Same unit label (case-insensitive, synonym-aware) compares
 * directly; metric siblings (kg vs g, L vs ml) convert deterministically.
 * Anything else is NOT comparable, comparing a per-kg invoice line
 * against a per-carton form price fabricates overspend, so callers must
 * skip those lines entirely.
 */
function toApprovedBasis(
  invoiceUnit: string | null,
  approvedUnit: string | null,
  unitPrice: number,
  quantity: number
): { price: number; quantity: number } | null {
  if (normaliseUnit(invoiceUnit) === normaliseUnit(approvedUnit)) {
    return { price: unitPrice, quantity }
  }
  const factor = metricConversionFactor(invoiceUnit, approvedUnit ?? "")
  if (factor === null || factor <= 0) return null
  // Price scales by the factor; quantity scales inversely so that
  // price × quantity (the spend) is preserved.
  return { price: unitPrice * factor, quantity: quantity / factor }
}

export type SupplierVarianceRow = {
  invoiceId: string
  invoiceDate: string | null
  invoiceNumber: string | null
  supplierName: string
  venue: Venue | null
  description: string
  quantity: number
  unitPrice: number
  lineTotal: number
  /** Suggested correct supplier (other supplier has this item on their approved form cheaper). */
  correctSupplier: string | null
  correctPackPrice: number | null
  /** Approximate $ overspend vs the correct supplier's form price. */
  overspend: number | null
  /** Did the bought supplier have this item on their own form at all? */
  onOwnForm: boolean
}

export type SupplierVarianceSummary = {
  ranges: { since: string; until: string }
  rows: SupplierVarianceRow[]
  totalOverspend: number
  byVenue: { venue: Venue; overspend: number; rows: number }[]
  suppliersWithoutForms: string[]
  /** True iff any approved order-form items exist at all, drives the
   * "variance not yet active" empty state honestly, rather than inferring
   * it from how many suppliers happen to lack forms. */
  hasApprovedForms: boolean
}

/**
 * Walk recent invoice line items and flag purchases that shouldn't have
 * come from that supplier, or that came in above the approved form price.
 * Compares against ApprovedSupplierItem by fuzzy token overlap on name.
 */
export async function getSupplierVariance(params?: {
  weeks?: number
}): Promise<SupplierVarianceSummary> {
  const weeks = params?.weeks ?? 4
  const since = new Date()
  since.setUTCDate(since.getUTCDate() - 7 * weeks)

  const [invoices, approvedItems] = await Promise.all([
    db.invoice.findMany({
      where: {
        invoiceDate: { gte: since },
        supplierId: { not: null },
        status: { notIn: ["ERROR", "STATEMENT", "DUPLICATE", "ORDER_CONFIRMATION", "REJECTED"] },
      },
      include: {
        supplier: true,
        lineItems: true,
      },
    }),
    // Order-form prices only: an invoice-priced row is the invoice itself.
    db.approvedSupplierItem.findMany({ where: { active: true, priceSource: "FORM" }, include: { supplier: true } }),
  ])

  const approvedBySupplier = new Map<string, typeof approvedItems>()
  for (const a of approvedItems) {
    const list = approvedBySupplier.get(a.supplierId) ?? []
    list.push(a)
    approvedBySupplier.set(a.supplierId, list)
  }

  // Pre-tokenize approved items.
  const approvedTokens = new Map<string, string[]>()
  for (const a of approvedItems) approvedTokens.set(a.id, tokens(a.name))

  const rows: SupplierVarianceRow[] = []
  const suppliersSeen = new Set<string>()
  for (const inv of invoices) {
    if (!inv.supplierId || !inv.supplier) continue
    suppliersSeen.add(inv.supplier.name)

    const ownForm = approvedBySupplier.get(inv.supplierId) ?? []
    for (const li of inv.lineItems) {
      if (!li.description || !li.lineTotal) continue
      const descTokens = tokens(li.description)
      if (descTokens.length === 0) continue

      // Find best match on *own* supplier's form.
      let ownMatch: (typeof approvedItems)[number] | null = null
      let ownScore = 0
      for (const a of ownForm) {
        const score = tokenOverlap(descTokens, approvedTokens.get(a.id) ?? [])
        if (score > ownScore && score >= 2) {
          ownScore = score
          ownMatch = a
        }
      }

      // Find best match on OTHER suppliers' forms.
      let otherMatch: (typeof approvedItems)[number] | null = null
      let otherScore = 0
      for (const a of approvedItems) {
        if (a.supplierId === inv.supplierId) continue
        const score = tokenOverlap(descTokens, approvedTokens.get(a.id) ?? [])
        if (score > otherScore && score >= 2) {
          otherScore = score
          otherMatch = a
        }
      }

      const qty = Number(li.quantity ?? 0)
      const lineTotal = Number(li.lineTotal)
      // What was actually PAID per unit. Some suppliers (Jensens) print a
      // list unit price then discount per line, lineTotal ÷ qty is the
      // truth when it disagrees with unitPrice by more than 5%.
      const unitPrice =
        effectiveUnitPrice(
          li.unitPrice != null ? Number(li.unitPrice) : null,
          qty > 0 ? qty : null,
          lineTotal > 0 ? lineTotal : null
        ) ?? 0

      // Decide whether this is a variance.
      // Case 1: item is on the bought supplier's form → only flag if
      // invoice price > form price (price creep).
      // Case 2: item is NOT on bought supplier's form, but IS on another
      // supplier's form → flag as cross-supplier misorder.
      // Either way, only compare when the invoice line's unit is
      // comparable to the approved item's pack basis, otherwise skip.
      if (ownMatch) {
        const formPrice = Number(ownMatch.packPrice)
        const basis = toApprovedBasis(li.unit, ownMatch.unit, unitPrice, qty)
        if (basis && basis.price > formPrice * 1.02) {
          const over = basis.quantity * (basis.price - formPrice)
          rows.push({
            invoiceId: inv.id,
            invoiceDate: inv.invoiceDate ? inv.invoiceDate.toISOString().slice(0, 10) : null,
            invoiceNumber: inv.invoiceNumber,
            supplierName: inv.supplier.name,
            venue: inv.venue,
            description: li.description,
            quantity: qty,
            unitPrice,
            lineTotal,
            correctSupplier: inv.supplier.name,
            correctPackPrice: formPrice,
            overspend: Math.round(over * 100) / 100,
            onOwnForm: true,
          })
        }
      } else if (otherMatch) {
        const otherPrice = Number(otherMatch.packPrice)
        const basis = toApprovedBasis(li.unit, otherMatch.unit, unitPrice, qty)
        if (!basis) continue
        const over =
          basis.price > otherPrice
            ? basis.quantity * (basis.price - otherPrice)
            : null
        rows.push({
          invoiceId: inv.id,
          invoiceDate: inv.invoiceDate ? inv.invoiceDate.toISOString().slice(0, 10) : null,
          invoiceNumber: inv.invoiceNumber,
          supplierName: inv.supplier.name,
          venue: inv.venue,
          description: li.description,
          quantity: qty,
          unitPrice,
          lineTotal,
          correctSupplier: otherMatch.supplier.name,
          correctPackPrice: otherPrice,
          overspend: over === null ? null : Math.round(over * 100) / 100,
          onOwnForm: false,
        })
      }
    }
  }

  rows.sort((a, b) => (b.overspend ?? 0) - (a.overspend ?? 0))

  const byVenueMap = new Map<Venue, { overspend: number; rows: number }>()
  let totalOverspend = 0
  for (const r of rows) {
    if (!r.venue || r.overspend === null) continue
    totalOverspend += r.overspend
    const cur = byVenueMap.get(r.venue) ?? { overspend: 0, rows: 0 }
    cur.overspend += r.overspend
    cur.rows += 1
    byVenueMap.set(r.venue, cur)
  }

  const suppliersWithoutForms = Array.from(suppliersSeen)
    .filter((name) => {
      const sup = invoices.find((i) => i.supplier?.name === name)?.supplier
      return sup && !(approvedBySupplier.get(sup.id)?.length ?? 0)
    })
    .sort()

  return {
    ranges: {
      since: since.toISOString().slice(0, 10),
      until: new Date().toISOString().slice(0, 10),
    },
    rows,
    totalOverspend: Math.round(totalOverspend * 100) / 100,
    byVenue: Array.from(byVenueMap.entries()).map(([venue, v]) => ({
      venue,
      overspend: Math.round(v.overspend * 100) / 100,
      rows: v.rows,
    })),
    suppliersWithoutForms,
    hasApprovedForms: approvedItems.length > 0,
  }
}
