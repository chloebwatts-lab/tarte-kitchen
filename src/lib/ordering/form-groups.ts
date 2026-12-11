/**
 * How a section's order form lays its items out so a chef can find one
 * fast: by supplier (how the order goes out), then by kind (Dairy,
 * Cleaning), then A to Z. A section can hold 300 items from 17 suppliers,
 * so the form opens one supplier at a time and a search cuts across them
 * all. Pure, no IO, so it is unit tested.
 */

export type FormRowLike = {
  approvedItemId: string
  supplierId: string
  supplierName: string
  name: string
  category: string | null
  quantity: number | null
}

export type FormGroup<R> = {
  supplierId: string
  supplierName: string
  /** Every item this section orders from the supplier, whatever is being shown. */
  total: number
  /** Its lines with a quantity on them. */
  onOrder: R[]
  /** What to list under it now, by kind. */
  sections: Array<{ category: string; rows: R[] }>
  /** How many rows `sections` holds. */
  shown: number
}

/** Items with no kind set sit under this heading, last. */
export const NO_CATEGORY = "Other"

/** A form this small is shown fully open: there is nothing to hunt for. */
export const OPEN_ALL_UP_TO = 20

const byText = (a: string, b: string) => a.localeCompare(b, "en-AU", { sensitivity: "base", numeric: true })

/** The words typed into the search, lower case. Every one has to match. */
export function searchTokens(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean)
}

/** A row matches when every word is in its name, its supplier or its kind: "bidfood butter" finds Bidfood's butter. */
export function matchesSearch(row: Pick<FormRowLike, "name" | "supplierName" | "category">, tokens: string[]): boolean {
  if (tokens.length === 0) return true
  const hay = `${row.name} ${row.supplierName} ${row.category ?? ""}`.toLowerCase()
  return tokens.every((t) => hay.includes(t))
}

/**
 * The form's supplier groups, A to Z. With a search or "on my order" on,
 * only the matching rows are listed and a supplier with none is left out;
 * `total` and `onOrder` always describe the whole supplier.
 */
export function groupForForm<R extends FormRowLike>(rows: R[], opts: { query: string; onlyAdded: boolean }): FormGroup<R>[] {
  const tokens = searchTokens(opts.query)
  const filtering = tokens.length > 0 || opts.onlyAdded
  const bySupplier = new Map<string, R[]>()
  for (const r of rows) {
    const list = bySupplier.get(r.supplierId)
    if (list) list.push(r)
    else bySupplier.set(r.supplierId, [r])
  }
  const groups: FormGroup<R>[] = []
  for (const [supplierId, all] of bySupplier) {
    const list = all.filter((r) => (!opts.onlyAdded || (r.quantity ?? 0) > 0) && matchesSearch(r, tokens))
    if (filtering && list.length === 0) continue
    const byKind = new Map<string, R[]>()
    for (const r of list) {
      const kind = r.category?.trim() || NO_CATEGORY
      const rowsOfKind = byKind.get(kind)
      if (rowsOfKind) rowsOfKind.push(r)
      else byKind.set(kind, [r])
    }
    const sections = [...byKind.entries()]
      .sort((a, b) => (a[0] === NO_CATEGORY ? 1 : b[0] === NO_CATEGORY ? -1 : byText(a[0], b[0])))
      .map(([category, rowsOfKind]) => ({ category, rows: [...rowsOfKind].sort((a, b) => byText(a.name, b.name)) }))
    groups.push({
      supplierId,
      supplierName: all[0].supplierName,
      total: all.length,
      onOrder: all.filter((r) => (r.quantity ?? 0) > 0),
      sections,
      shown: list.length,
    })
  }
  return groups.sort((a, b) => byText(a.supplierName, b.supplierName))
}

/** Which suppliers start open: all of them on a short form, none on a long one. */
export function startOpen(rows: FormRowLike[]): string[] {
  const ids = [...new Set(rows.map((r) => r.supplierId))]
  return ids.length <= 1 || rows.length <= OPEN_ALL_UP_TO ? ids : []
}
