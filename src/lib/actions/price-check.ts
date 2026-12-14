"use server"

import { assertFullManager } from "@/lib/manager-auth"
import { assertPage } from "@/lib/tier-auth"
import { db } from "@/lib/db"
import { groupPrices, lineMatches, searchWords, suppliersForKind, wordForms, type ItemPrices, type PriceLine, type PriceVenue } from "@/lib/price-check/group"

/**
 * Price check for the staff area. Answers "what do we pay for X, and is it
 * different across the venues?" straight off the invoices we've already
 * ingested. One row per item + venue + supplier, showing the most recent
 * price we were actually charged and when.
 *
 * Every invoice line counts, linked to a recipe ingredient or not (12 Dec
 * 2026: paper cups and eggs never showed). The search and grouping are in
 * src/lib/price-check/group.ts.
 *
 * Prices here are supplier buy prices, which Chloe is fine having on the
 * open staff tier (2026-09-18). No sell prices, margins or totals.
 */

/** The page's result type: one item and its latest price per venue and supplier. */
export type IngredientPrices = ItemPrices

type Raw = {
  ingredientId: string | null
  ingredientName: string | null
  venue: PriceVenue
  supplierId: string | null
  supplier: string | null
  description: string
  productCode: string | null
  unit: string | null
  unitPrice: string | null
  quantity: string | null
  lineTotal: string | null
  invoiceDate: Date
}

const BAD_STATUS = ["ERROR", "STATEMENT", "DUPLICATE", "ORDER_CONFIRMATION", "REJECTED"]

export async function searchPrices(query: string): Promise<IngredientPrices[]> {
  await assertFullManager()
  await assertPage("/kitchen/prices")
  const q = query.trim()
  if (q.length < 2) return []
  const words = searchWords(q).slice(0, 6)
  if (words.length === 0) return []
  const kindSuppliers = suppliersForKind(q)

  // Every word somewhere in the ingredient, the description or the supplier,
  // in any of its forms ("frozen" or "IQF"); or a supplier found by its kind
  // ("eggs"). Params: $1 bad statuses, $2 kind suppliers, $3.. one array of
  // forms per word.
  const hay = `(coalesce(ing.name, '') || ' ' || li.description || ' ' || coalesce(s.name, inv."supplierName", ''))`
  const wordSql = words.map((_, i) => `${hay} ILIKE ANY($${i + 3}::text[])`).join(" AND ")
  const rows = await db.$queryRawUnsafe<Raw[]>(
    `
    SELECT
      li."ingredientId"                       AS "ingredientId",
      ing.name                                AS "ingredientName",
      inv.venue                               AS venue,
      inv."supplierId"                        AS "supplierId",
      coalesce(s.name, inv."supplierName")    AS supplier,
      li.description                          AS description,
      li."productCode"                        AS "productCode",
      li.unit                                 AS unit,
      li."unitPrice"                          AS "unitPrice",
      li.quantity                             AS quantity,
      li."lineTotal"                          AS "lineTotal",
      inv."invoiceDate"                       AS "invoiceDate"
    FROM "InvoiceLineItem" li
    JOIN "Invoice" inv ON inv.id = li."invoiceId"
    LEFT JOIN "Ingredient" ing ON ing.id = li."ingredientId"
    LEFT JOIN "Supplier" s ON s.id = inv."supplierId"
    WHERE inv.venue IN ('BURLEIGH','BEACH_HOUSE','TEA_GARDEN')
      AND inv."invoiceDate" IS NOT NULL
      AND inv.status::text <> ALL($1::text[])
      AND (li."unitPrice" > 0 OR li."lineTotal" > 0)
      AND ((${wordSql}) OR coalesce(s.name, inv."supplierName") = ANY($2::text[]))
    ORDER BY inv."invoiceDate" DESC
    LIMIT 4000
    `,
    BAD_STATUS,
    kindSuppliers,
    ...words.map((w) => wordForms(w).map((f) => `%${f}%`))
  )

  const lines: PriceLine[] = rows
    .map((r) => ({
      ingredientId: r.ingredientId,
      ingredientName: r.ingredientName,
      venue: r.venue,
      supplierId: r.supplierId,
      supplier: r.supplier,
      description: r.description,
      productCode: r.productCode,
      unit: r.unit,
      unitPrice: r.unitPrice == null ? null : Number(r.unitPrice),
      quantity: r.quantity == null ? null : Number(r.quantity),
      lineTotal: r.lineTotal == null ? null : Number(r.lineTotal),
      invoiceDate: new Date(r.invoiceDate),
    }))
    .filter((l) => lineMatches(l, words, kindSuppliers))
  return groupPrices(lines, q, 40, kindSuppliers)
}
