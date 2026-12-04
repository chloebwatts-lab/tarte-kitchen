/**
 * Order numbers for a function, ported unchanged from Georgia Rodney's app
 * (src/lib/orderPlan.ts, src/constants/allergens.ts, src/lib/allergyMenu.ts):
 *
 *  - every regular item = guests who can eat it x amount per guest, rounded up;
 *  - an allergy guest's lost pieces in a course are made up with the safe
 *    "optional" alternatives (vegan brownie, avocado bagel...), split evenly,
 *    or a clear "NO SAFE OPTION, ask the chef" line when there is none;
 *  - menu items are never deleted from a function, only unticked; allergy
 *    lines come and go with the allergy guests.
 * Pure: no database, so it is unit tested.
 */

export const ALLERGENS = [
  { key: "dairy", label: "Dairy", free: "Dairy free" },
  { key: "egg", label: "Egg", free: "Egg free" },
  { key: "soy", label: "Soy", free: "Soy free" },
  { key: "gluten", label: "Gluten", free: "Gluten free" },
  { key: "nuts", label: "Tree nuts", free: "Nut free" },
  { key: "peanuts", label: "Peanuts", free: "Peanut free" },
  { key: "sesame", label: "Sesame", free: "Sesame free" },
  { key: "fish", label: "Fish", free: "Fish free" },
  { key: "shellfish", label: "Shellfish", free: "Shellfish free" },
  { key: "lupin", label: "Lupin", free: "Lupin free" },
  { key: "sulphites", label: "Sulphites", free: "Sulphite free" },
  // Not a true allergen: an item tag meaning "contains meat or poultry", used to keep vegetarians off those items.
  { key: "meat", label: "Meat", free: "Meat free" },
] as const

/** A diet blocks every item carrying one of its tags. */
export const DIETS = [{ key: "vegetarian", label: "Vegetarian", free: "Vegetarian", blocks: ["meat", "fish", "shellfish"] }] as const

/** Guest-side options for the dietary form: allergens (not the item-only "meat" tag) plus diets. */
export const GUEST_OPTIONS: { key: string; free: string }[] = [...ALLERGENS.filter((a) => a.key !== "meat"), ...DIETS]

export function isDiet(key: string): boolean {
  return DIETS.some((d) => d.key === key)
}

/** The item tags a guest's ticked options rule out. */
export function blockedTags(guestKeys: string[]): string[] {
  return guestKeys.flatMap((k) => [...(DIETS.find((d) => d.key === k)?.blocks ?? [k])])
}

export function allergenLabel(key: string): string {
  return ALLERGENS.find((a) => a.key === key)?.label ?? DIETS.find((d) => d.key === key)?.label ?? key
}

export function freeLabel(key: string): string {
  return ALLERGENS.find((a) => a.key === key)?.free ?? DIETS.find((d) => d.key === key)?.free ?? `${key} free`
}

export type PrepRole = "pastry" | "kitchen" | "foh" | "admin"

export interface Ratio {
  id: string
  style: string
  category: string
  item: string
  ratio: number
  role: string
  allergens: string[]
  allergensConfirmed: boolean
  optional: boolean
  sort: number
}

export interface GuestDiet {
  id: string
  count: number
  guest: string
  requirement: string
  allergens: string[]
  note: string
}

export interface OrderLine {
  id: string
  category: string
  item: string
  ratio: number | null
  computed: number
  override: number | null
  role: string
  done: boolean
  doneBy: string
  doneAt: string
  due: string
  included: boolean
  allergens: string[]
  allergensConfirmed: boolean
  allergyPlate: boolean
  allergyNote: string
  sort: number
}

export interface PlannedItem {
  item: string
  category: string
  ratio: number | null
  computed: number
  role: string
  sort: number
  allergens: string[]
  allergensConfirmed: boolean
  allergyPlate: boolean
  allergyNote: string
  included: boolean
}

export interface AllergyAllocation {
  guest: GuestDiet
  who: string
  category: string
  role: string
  replaces: string[]
  makes: { item: Ratio; qty: number }[]
  noSafeOption: boolean
}

function joinList(parts: string[]): string {
  return parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} & ${parts[parts.length - 1]}`
}

/** "gluten, dairy free", "vegetarian, nut free". */
export function freeList(allergens: string[]): string {
  const diets = allergens.filter(isDiet).map((a) => freeLabel(a).toLowerCase())
  const rest = allergens.filter((a) => !isDiet(a))
  const restPart = rest.length ? joinList(rest.map((a) => freeLabel(a).replace(/ free$/, "").toLowerCase())) + " free" : ""
  return [...diets, restPart].filter(Boolean).join(", ")
}

const blocksGuest = (item: { allergens: string[] }, guest: GuestDiet) => item.allergens.some((a) => blockedTags(guest.allergens).includes(a))

/**
 * For each allergy guest and course: the pieces they can't have are replaced
 * by the safe optional alternatives, split evenly so they end up with as much
 * as everyone else. No safe alternative = a clear "no safe option" flag.
 */
export function allergyAllocations(ratios: Ratio[], dietary: GuestDiet[]): AllergyAllocation[] {
  const guests = dietary.filter((d) => d.allergens.length > 0)
  const categories = [...new Set(ratios.map((r) => r.category))]
  const result: AllergyAllocation[] = []
  for (const guest of guests) {
    const who = guest.guest.trim() || "Allergy guest"
    for (const category of categories) {
      const inCategory = ratios.filter((r) => r.category === category)
      const cantHave = inCategory.filter((r) => !r.optional && blocksGuest(r, guest))
      const piecesLost = cantHave.reduce((sum, r) => sum + Number(r.ratio), 0)
      if (cantHave.length === 0 || piecesLost <= 0) continue
      const alternatives = inCategory.filter((r) => r.optional && !blocksGuest(r, guest))
      const total = Math.ceil(piecesLost * guest.count)
      const makes = alternatives
        .map((item, i) => ({ item, qty: Math.floor(total / alternatives.length) + (i < total % alternatives.length ? 1 : 0) }))
        .filter((m) => m.qty > 0)
      result.push({
        guest,
        who,
        category,
        role: (makes[0]?.item ?? cantHave[0]).role,
        replaces: cantHave.map((r) => r.item),
        makes,
        noSafeOption: makes.length === 0,
      })
    }
  }
  return result
}

/** Floating point safe "rounded up": 30 x 0.6666 is 19.998, which is 20. */
export function roundUp(n: number): number {
  return Math.ceil(Math.round(n * 1000) / 1000)
}

/**
 * Regular items sized for everyone who can eat them; alternatives and "no
 * safe option" lines show as allergy lines alongside.
 */
export function planOrder(pax: number, ratios: Ratio[], dietary: GuestDiet[]): PlannedItem[] {
  const guests = dietary.filter((d) => d.allergens.length > 0)
  const planned: PlannedItem[] = []
  for (const r of ratios.filter((x) => !x.optional)) {
    const blocked = guests.reduce((n, g) => (blocksGuest(r, g) ? n + g.count : n), 0)
    planned.push({
      item: r.item,
      category: r.category,
      ratio: Number(r.ratio),
      included: true,
      computed: roundUp(Math.max(0, pax - blocked) * Number(r.ratio)),
      role: r.role,
      sort: r.sort,
      allergens: r.allergens,
      allergensConfirmed: r.allergensConfirmed,
      allergyPlate: false,
      allergyNote: "",
    })
  }
  const alternatives = new Map<string, PlannedItem>()
  allergyAllocations(ratios, dietary).forEach((a, i) => {
    if (a.noSafeOption) {
      planned.push({
        item: `No safe option (${freeList(a.guest.allergens)}), ${a.category}`,
        category: a.category,
        ratio: null,
        computed: 0,
        role: a.role,
        sort: 2000 + i,
        allergens: [],
        allergensConfirmed: true,
        allergyPlate: true,
        included: true,
        allergyNote: `NO SAFE OPTION for ${a.who} (${freeList(a.guest.allergens)}). Replaces: ${a.replaces.join(", ")}. Ask the chef what can be made.`,
      })
      return
    }
    for (const { item, qty } of a.makes) {
      const existing = alternatives.get(item.item)
      const line = `${a.who}: ${qty}`
      if (existing) {
        existing.computed += qty
        existing.allergyNote = `${existing.allergyNote}; ${line}`
      } else {
        alternatives.set(item.item, {
          item: item.item,
          category: item.category,
          ratio: null,
          computed: qty,
          role: item.role,
          sort: 1000 + item.sort,
          allergens: item.allergens,
          allergensConfirmed: item.allergensConfirmed,
          allergyPlate: true,
          included: true,
          allergyNote: `Allergy guests only. ${line}`,
        })
      }
    }
  })
  planned.push(...alternatives.values())
  return planned
}

export interface PlanChanges {
  inserts: PlannedItem[]
  updates: { id: string; patch: Partial<OrderLine> }[]
  deletes: string[]
}

/**
 * What to change on a function's saved lines to match the plan (Georgia's
 * diffPlan). Matched by item name, case-insensitively. Missing menu items are
 * added; nothing a person unticked comes back ticked; only allergy lines the
 * plan no longer has are removed. Overrides are never touched.
 */
export function diffPlan(plan: PlannedItem[], existing: OrderLine[], insertMissing = true): PlanChanges {
  const byName = new Map(existing.map((row) => [row.item.toLowerCase(), row]))
  const changes: PlanChanges = { inserts: [], updates: [], deletes: [] }
  for (const p of plan) {
    const row = byName.get(p.item.toLowerCase())
    if (!row) {
      if (insertMissing || p.allergyPlate) changes.inserts.push(p)
      continue
    }
    const patch: Partial<OrderLine> = {}
    if (row.computed !== p.computed) patch.computed = p.computed
    if (p.allergyPlate && row.allergyNote !== p.allergyNote) patch.allergyNote = p.allergyNote
    if (!row.allergensConfirmed && row.allergens.join() !== p.allergens.join()) patch.allergens = p.allergens
    if (Object.keys(patch).length) changes.updates.push({ id: row.id, patch })
  }
  const planNames = new Set(plan.map((p) => p.item.toLowerCase()))
  for (const row of existing) {
    if (row.allergyPlate && !planNames.has(row.item.toLowerCase())) changes.deletes.push(row.id)
  }
  return changes
}

export interface AllergyCategory {
  category: string
  safe: OrderLine[]
  blocked: { item: OrderLine; because: string[] }[]
}

/** What one allergy guest can have from the normal batch, by course. */
export function allergyMenu(items: OrderLine[], guestAllergens: string[]): AllergyCategory[] {
  const byCategory = new Map<string, AllergyCategory>()
  for (const item of items) {
    if (!item.included) continue
    const entry = byCategory.get(item.category) ?? { category: item.category, safe: [], blocked: [] }
    const because = item.allergens.filter((a) => blockedTags(guestAllergens).includes(a))
    if (because.length === 0) entry.safe.push(item)
    else entry.blocked.push({ item, because })
    byCategory.set(item.category, entry)
  }
  return [...byCategory.values()]
}

/** The number to make: the override when someone typed one, else the worked out number. */
export function qtyOf(line: Pick<OrderLine, "override" | "computed">): number {
  return line.override ?? line.computed
}

/**
 * Items on a function that clash with a guest's allergies and are not covered
 * by an allergy line: the warning Shawna asked for on Order numbers.
 */
export function clashes(items: OrderLine[], dietary: GuestDiet[]): { guest: string; item: string; because: string[] }[] {
  const out: { guest: string; item: string; because: string[] }[] = []
  for (const g of dietary.filter((d) => d.allergens.length)) {
    const blocked = blockedTags(g.allergens)
    for (const it of items) {
      if (!it.included || it.allergyPlate) continue
      const because = it.allergens.filter((a) => blocked.includes(a))
      if (because.length) out.push({ guest: g.guest.trim() || g.requirement || "Allergy guest", item: it.item, because })
    }
  }
  return out
}
