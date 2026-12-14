"use server"

import { assertFullManager } from "@/lib/manager-auth"
import { assertPage } from "@/lib/tier-auth"
import { db } from "@/lib/db"
import { rankRows, type FormRow, type RankedRow } from "@/lib/preferred-supplier"
import { searchWords, wordForms } from "@/lib/price-check/group"

/**
 * Managers' "Where to order it" lookup. Searches every approved supplier
 * form at once (active and retired rows alike) so a product the kitchen
 * keeps ordering from the wrong place shows up next to the place it should
 * come from. Ranking lives in src/lib/preferred-supplier.ts.
 *
 * 12 Dec 2026 (Chloe: eggs did not show): the suppliers with no order form
 * (eggs, produce, meat, bread) are here too, at their latest invoice price,
 * and a word can be in the name, the kind or the supplier ("eggs" finds
 * Knotsbury Farm's "XL CATERING"), plural or not ("paper cups").
 */
export async function searchPreferred(query: string): Promise<RankedRow[]> {
  await assertFullManager()
  await assertPage("/kitchen/managers/preferred")
  const words = searchWords(query).slice(0, 6)
  if (words.length === 0 || words.join("").length < 2) return []

  const rows = await db.approvedSupplierItem.findMany({
    // Order-form rows only: active there means "we chose this supplier".
    // The invoice-priced department-ordering rows are what we bought, not a choice.
    // Every order-form row (chosen or not), and the invoice-priced items we still buy.
    where: {
      OR: [{ priceSource: "FORM" }, { priceSource: "INVOICE", active: true }],
      // Each word in any of its forms: "strawberries" finds "Strawberry IQF", "frozen" finds "IQF".
      AND: words.map((w) => ({
        OR: wordForms(w).flatMap((f) => [
          { name: { contains: f, mode: "insensitive" as const } },
          { category: { contains: f, mode: "insensitive" as const } },
          { supplier: { name: { contains: f, mode: "insensitive" as const } } },
        ]),
      })),
    },
    include: { supplier: { select: { name: true } } },
    orderBy: [{ active: "desc" }, { name: "asc" }],
    take: 60,
  })

  const form: FormRow[] = rows.map((r) => ({
    id: r.id,
    supplier: r.supplier.name,
    name: r.name,
    packSize: r.packSize,
    packPrice: Number(r.packPrice),
    unitPrice: r.unitPrice == null ? null : Number(r.unitPrice),
    unit: r.unit,
    category: r.category,
    notes: r.notes,
    active: r.active,
    priceSource: r.priceSource === "INVOICE" ? ("INVOICE" as const) : ("FORM" as const),
    priceDate: r.priceDate ? r.priceDate.toISOString().slice(0, 10) : null,
  }))
  // Within "order" and "avoid": the kind first ("eggs": the egg suppliers'
  // items, not eggplant), then a name that leads with the word.
  const isWord = (token: string, w: string) => token === w || token === `${w}s` || token === `${w}es`
  const lead = (r: RankedRow) => {
    const cat = (r.category ?? "").toLowerCase()
    if (words.length === 1 && isWord(cat, words[0])) return 0
    const first = r.name.toLowerCase().split(/[^a-z0-9]+/).find(Boolean) ?? ""
    return words.some((w) => isWord(first, w)) ? 1 : 2
  }
  return rankRows(form).sort((a, b) => (a.role !== b.role ? (a.role === "order" ? -1 : 1) : lead(a) - lead(b)))
}
