/**
 * Pastry Orders item names (Shawna, 22 Dec 2026): the To make totals group
 * the same item together even when it is written differently. Pure rules
 * only, unit tested in item-names.test.ts. Only the totals use this: order
 * cards and stored rows keep the name as it came in.
 *
 * Two names are the same item when, after reading them the same way, they
 * hold the same words and the same bake state:
 *  - capitals, dashes, brackets, commas and extra spaces do not count, and
 *    neither does word order ("Croissant (baked)" = "Baked Croissant");
 *  - "choc" reads as "chocolate", "tart" as "tarte", plurals as singular,
 *    "&" and "and" drop out, and 8in, 8 inch and 8" are one size;
 *  - the bake state is Baked, Par-baked or Unbaked, and a name with no bake
 *    word is Baked ("Cherry Pie" = "Cherry Pie Baked"). Par-baked and
 *    unbaked are always written out, so they never join the Baked line;
 *  - every other word counts, so Mini stays apart from regular, and each
 *    celebration cake size and flavour is its own line (a cake's own word
 *    order counts, so swapped flavour parts stay apart). A word the rules
 *    do not know keeps a name apart: when in doubt, two lines, never one.
 * Owners can merge two names by hand on the Item names list (AppSetting
 * `pastryItemNames`, never this repo).
 */

export type BakeState = "baked" | "parbaked" | "unbaked"

export const BAKE_WORDS: Record<BakeState, string> = { baked: "Baked", parbaked: "Par-baked", unbaked: "Unbaked" }

/** One merge an owner made on the Item names list: `from` counts on `to`'s line. */
export interface ItemMerge {
  from: string
  to: string
  by: string
  at: string
}

/** The AppSetting that holds the owner's merges. */
export const ITEM_NAMES_SETTING = "pastryItemNames"

/** Most merges kept, and the longest name. */
export const MAX_MERGES = 300
const MAX_NAME = 200

/** Words that never tell two items apart. */
const FILLER = new Set(["and", "with", "the", "a", "an", "of"])
/** Spellings of one word. */
const SAME_WORD: Record<string, string> = { choc: "chocolate", chocolat: "chocolate", tart: "tarte" }

function singular(w: string): string {
  if (w.length <= 3 || !/[a-z]s$/.test(w) || /ss$/.test(w)) return w
  return w.slice(0, -1)
}

/** The words of a name (sorted) and its bake state. */
export function itemParts(name: string): { words: string[]; state: BakeState } {
  let s = ` ${String(name ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()} `
  s = s.replace(/&/g, " and ")
  // Sizes: 8in, 8 in, 8 inch, 8-inch, 8 inches, 8" all read 8in.
  s = s.replace(/(\d+(?:\.\d+)?)\s*-?\s*(?:inch(?:es)?\b|in\b|"|”|'')/g, " $1in ")
  // Bake states first, before dashes go: par-baked, part baked, parbaked; un-baked, not baked, no bake.
  s = s.replace(/\bpart?[\s\-_]*bak(?:ed|e)\b/g, " parbaked ")
  s = s.replace(/\b(?:un|not|no)[\s\-_]*bak(?:ed|e)\b/g, " unbaked ")
  s = s.replace(/[^a-z0-9]+/g, " ")
  let state: BakeState | null = null
  const words: string[] = []
  for (const raw of s.split(" ")) {
    if (!raw) continue
    if (raw === "unbaked") state = "unbaked"
    else if (raw === "parbaked") state = state === "unbaked" ? state : "parbaked"
    else if (raw === "baked") state = state ?? "baked"
    else if (!FILLER.has(raw)) words.push(SAME_WORD[raw] ?? singular(raw))
  }
  // A celebration cake keeps its word order and its repeats: "chocolate
  // sponge, vanilla cream" is not "vanilla sponge, chocolate cream", and a
  // tiered "8in + 8in" is not one 8in. Everything else is a bag of words.
  const cake = words[0] === "celebration" && words[1] === "cake"
  return { words: cake ? words : [...words].sort(), state: state ?? "baked" }
}

/** Same key = same item. "" for a name with no words at all. */
export function itemKey(name: string): string {
  const { words, state } = itemParts(name)
  return words.length ? `${words.join(" ")}|${state}` : ""
}

/**
 * The merge map, key to key. A merge whose two names already read the same,
 * or that would loop back on itself, is left out.
 */
export function mergeMap(merges: readonly ItemMerge[]): Map<string, string> {
  const map = new Map<string, string>()
  for (const m of merges) {
    const a = itemKey(m.from)
    const b = itemKey(m.to)
    if (!a || !b || a === b) continue
    if (resolveKey(b, map) === a) continue
    map.set(a, b)
  }
  return map
}

/** Follow the owner's merges to the line a key counts on. */
export function resolveKey(key: string, map: ReadonlyMap<string, string>): string {
  let k = key
  const seen = new Set<string>([k])
  for (let i = 0; i < 50; i++) {
    const next = map.get(k)
    if (!next || seen.has(next)) break
    seen.add(next)
    k = next
  }
  return k
}

/** A name with nothing but letters, digits and spaces reads cleanest. */
const isClean = (n: string) => /^[A-Za-z0-9 ]+$/.test(n)
/** Words that start with a capital, as the website writes its product names. */
const capitals = (n: string) => (n.match(/(?:^|\s)[A-Z]/g) ?? []).length

export interface NameSeen {
  name: string
  /** How many order lines used it. */
  lines: number
  /** How many of those came from the website (Squarespace product names). */
  online: number
  /** False for a name that is on this line only because an owner merged it. */
  native?: boolean
}

/**
 * The name a group shows: never one an owner merged in when the line has its
 * own, then the website's product name, then the cleanest spelling, then the
 * most used, then the shortest.
 */
export function bestName(seen: readonly NameSeen[]): string {
  const sorted = [...seen].sort(
    (a, b) =>
      Number(b.native !== false) - Number(a.native !== false) ||
      Number(b.online > 0) - Number(a.online > 0) ||
      Number(isClean(b.name)) - Number(isClean(a.name)) ||
      capitals(b.name) - capitals(a.name) ||
      b.lines - a.lines ||
      a.name.length - b.name.length ||
      a.name.localeCompare(b.name)
  )
  return sorted[0]?.name ?? ""
}

export interface NameLine {
  item: string
  qty: number
  source?: string
  venue?: string
}

/** One venue's share of a joined line ("Burleigh 51"). */
export interface VenueQty {
  venue: string
  qty: number
}

export interface ItemTotal {
  item: string
  qty: number
  /** With `splitBy`: each venue's share, in that order, venues with none left out. */
  split?: VenueQty[]
}

/**
 * Item totals with the same item on one line, biggest first. `clean` turns a
 * raw item into the name to show (the caller's own tidy-up).
 */
export function groupTotals(
  lines: readonly NameLine[],
  merges: readonly ItemMerge[] = [],
  clean: (s: string) => string = (s) => s.trim(),
  splitBy?: readonly string[]
): ItemTotal[] {
  const map = mergeMap(merges)
  const groups = new Map<string, { qty: number; names: Map<string, NameSeen>; venues: Map<string, number> }>()
  for (const l of lines) {
    const name = clean(l.item)
    if (!name) continue
    const own = itemKey(name) || `raw:${name}`
    const key = resolveKey(own, map)
    const g = groups.get(key) ?? { qty: 0, names: new Map<string, NameSeen>(), venues: new Map<string, number>() }
    g.qty += Number(l.qty) || 0
    g.venues.set(l.venue ?? "", (g.venues.get(l.venue ?? "") ?? 0) + (Number(l.qty) || 0))
    const seen = g.names.get(name) ?? { name, lines: 0, online: 0, native: own === key }
    seen.lines++
    if (l.source === "Squarespace") seen.online++
    g.names.set(name, seen)
    groups.set(key, g)
  }
  return [...groups.values()]
    .map((g) => ({
      item: bestName([...g.names.values()]),
      qty: g.qty,
      ...(splitBy ? { split: splitBy.map((venue) => ({ venue, qty: g.venues.get(venue) ?? 0 })).filter((v) => v.qty !== 0) } : {}),
    }))
    .sort((a, b) => b.qty - a.qty || a.item.localeCompare(b.item))
}

export interface NameGroup {
  key: string
  /** The name the totals show. */
  name: string
  /** Every spelling seen, the shown one first. */
  names: string[]
  /** Spellings that count here only because an owner merged them. */
  merged: string[]
}

/** The Item names list: every name seen, grouped the way the totals group them. */
export function nameGroups(seen: readonly NameSeen[], merges: readonly ItemMerge[] = []): NameGroup[] {
  const map = mergeMap(merges)
  const groups = new Map<string, Map<string, NameSeen>>()
  const auto = new Map<string, string>()
  for (const s of seen) {
    const name = s.name.trim()
    if (!name) continue
    const own = itemKey(name) || `raw:${name}`
    const key = resolveKey(own, map)
    auto.set(name, own)
    const g = groups.get(key) ?? new Map<string, NameSeen>()
    const was = g.get(name)
    g.set(name, { name, lines: (was?.lines ?? 0) + s.lines, online: (was?.online ?? 0) + s.online, native: own === key })
    groups.set(key, g)
  }
  return [...groups.entries()]
    .map(([key, g]) => {
      const all = [...g.values()]
      const name = bestName(all)
      return {
        key,
        name,
        names: [name, ...all.map((s) => s.name).filter((n) => n !== name).sort((a, b) => a.localeCompare(b))],
        merged: all.map((s) => s.name).filter((n) => auto.get(n) !== key),
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** The stored setting, cleaned. Anything odd reads as no merges. */
export function parseMerges(raw: string | null | undefined): ItemMerge[] {
  if (!raw) return []
  try {
    const v = JSON.parse(raw) as { merges?: unknown }
    const list = Array.isArray(v?.merges) ? v.merges : []
    const out: ItemMerge[] = []
    for (const m of list) {
      if (!m || typeof m !== "object") continue
      const r = m as Record<string, unknown>
      const from = typeof r.from === "string" ? r.from.trim().slice(0, MAX_NAME) : ""
      const to = typeof r.to === "string" ? r.to.trim().slice(0, MAX_NAME) : ""
      if (!from || !to) continue
      out.push({ from, to, by: typeof r.by === "string" ? r.by.slice(0, 80) : "", at: typeof r.at === "string" ? r.at.slice(0, 40) : "" })
    }
    return out.slice(0, MAX_MERGES)
  } catch {
    return []
  }
}

export type MergeCheck = { ok: true; merges: ItemMerge[] } | { ok: false; error: string }

/** Add "count `from` as `to`". Replaces an older merge of the same name. */
export function addMerge(merges: readonly ItemMerge[], from: string, to: string, by: string, at: string): MergeCheck {
  const a = String(from ?? "").trim().slice(0, MAX_NAME)
  const b = String(to ?? "").trim().slice(0, MAX_NAME)
  if (!a || !b) return { ok: false, error: "Pick both names." }
  const ka = itemKey(a)
  const kb = itemKey(b)
  if (!ka || !kb) return { ok: false, error: "Those names have no words to match." }
  if (ka === kb) return { ok: false, error: "Those two already count as one line." }
  const rest = merges.filter((m) => itemKey(m.from) !== ka)
  if (resolveKey(kb, mergeMap(rest)) === ka) return { ok: false, error: "That would merge a name into itself. Undo the other merge first." }
  if (rest.length >= MAX_MERGES) return { ok: false, error: "Too many merges. Undo some first." }
  return { ok: true, merges: [...rest, { from: a, to: b, by, at }] }
}

/** Undo the owner's merge of `from` (any spelling of it). */
export function removeMerge(merges: readonly ItemMerge[], from: string): ItemMerge[] {
  const k = itemKey(String(from ?? ""))
  return merges.filter((m) => m.from !== from && (!k || itemKey(m.from) !== k))
}
