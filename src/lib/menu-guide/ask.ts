import type { AskItem, AskKbData } from "@/lib/ask/kb"
import { ask, buildIndex, reminders, type AskIndex } from "@/lib/ask/search"
import {
  ALLERGEN_LABEL, CAN_WORD, DIET_KEYS, DIET_NAME, DRINKS, FACT_CARDS, SIDES, SWAP_RULES, WINES, allergenTags, fromText, greatWith, itemsFor, upsellFor,
  winePrice, wineByName, type MenuItem, type MenuKey,
} from "./data"

/**
 * Ask a question at the bottom of the menu guide (Chloe, 26 Dec 2026, after
 * Ask me anything). Two sources, the guide first: every dish,
 * wine, side, drink, swap rule and house fact, then the staff-safe answers
 * from Ask me anything that front of house gets asked at the Beach House.
 * Both go through Ask me anything's own search (src/lib/ask/search.ts).
 * The Ask me anything answers are never copied here: the page reads them
 * from the database when it opens, the same as /kitchen/ask.
 */

const doc = (id: string, cat: string, q: string, kw: string, a: string): AskItem => ({
  id, src: "Menu guide", cat, venue: "Beach House", q, kw, a, who: "", st: "Verified", rev: "",
})

function dishAnswer(i: MenuItem): string {
  const tags = allergenTags(i.contains)
  const u = upsellFor(i, null)
  const w = wineByName(i.drink.wine)
  // What guests ask most first: what it is, the allergens, the four diets.
  return [
    `${i.price}. ${i.say}`,
    // The same as the card's chips: what it contains, then what comes with a choice.
    `Allergy: ${[...tags, ...(i.optional ?? []).map((o) => `${ALLERGEN_LABEL[o.allergen]} ${o.when}`)].join(", ") || "none on the recipe card"}.${i.where ? ` ${i.where}` : ""}`,
    ...DIET_KEYS.map((k) => `${DIET_NAME[k]}: ${CAN_WORD[i.can[k].is]}.${i.can[k].how ? ` ${i.can[k].how}` : ""}`),
    ...(i.know ?? []),
    i.swap ? `Can swap: ${i.swap}` : "",
    i.noSwap ? `Can't: ${i.noSwap}` : "",
    u ? `Add: ${u.name} ${u.price}.` : "",
    `Drink: ${[w ? `${w.name} (${w.taste})` : "", i.drink.bar ?? "", i.drink.soft].filter(Boolean).join(", ")}.`,
    `Sell: ${i.sell}`,
    fromText(i),
  ].filter(Boolean).join("\n")
}

/** The guide as Ask me anything answers, for one menu. */
export function menuAskItems(menu: MenuKey): AskItem[] {
  const items = itemsFor(menu)
  const out: AskItem[] = []
  for (const i of items) {
    // The dish's own words only: add-ons and swaps name other foods (the
    // Charcuterie offers burrata), so they stay in the answer, not the keywords.
    const kw = [i.say, ...(i.know ?? []), fromText(i)].join(" ")
    out.push(doc(`dish:${i.slug}`, "Dish", i.name, kw, dishAnswer(i)))
  }
  const wines = menu === "cafe" ? WINES.filter((w) => w.cafe) : WINES
  for (const w of wines) {
    const great = greatWith(w, items)
    out.push(doc(`wine:${w.name}`, "Wine", `${w.name} wine`, `${w.group} ${w.grape} ${w.region} ${w.taste} ${w.square}`,
      `${w.name}. ${w.group}, ${w.grape}, ${w.region}. Tastes of ${w.taste}. ${winePrice(w)}.${great.length ? ` Great with ${great.join(", ")}.` : ""}`))
  }
  for (const d of DRINKS) out.push(doc(`drink:${d.name}`, "Drink", d.name, d.kind, `${d.name}. ${d.line}`))
  for (const s of SIDES) {
    const tags = allergenTags(s.contains)
    out.push(doc(`side:${s.name}`, "Side", `${s.name} side`, s.vegan ? "vegan" : "", `${s.name}, ${s.price}.${s.vegan ? " Vegan." : ""} Allergy: ${tags.length ? tags.join(", ") : "none listed"}.`))
  }
  SWAP_RULES.forEach((r, n) => out.push(doc(`swap:${n}`, "Swap", r, "swap change instead", r)))
  for (const c of FACT_CARDS) out.push(doc(`fact:${c.key}`, "Know these first", c.front, c.back, `${c.front}: ${c.back}`))
  return out
}

/**
 * Which Ask me anything answers belong in the menu guide box: what guests
 * ask front of house at the Beach House (food, drinks, diets, bookings,
 * paying, the space). Staff-only answers already, from the staff loader.
 */
export const MENU_KB_CATS: readonly string[] = [
  "Allergens & dietary", "Dietary", "Bookings & walk-ins", "Hours & customer basics", "Surcharges", "Liquor licence & RSA",
  "Dogs, accessibility & parking", "Restaurant", "Spaces & pricing", "Pastry & cakes", "Gift vouchers", "Payments", "Policies",
  "Paddle board & kayak hire", "FOH service standards", "Square POS, refunds, voids & cash", "Customer complaints & reviews", "Lost property",
]
const MENU_KB_VENUES: readonly string[] = ["Beach House", "Both", "Restaurant"]

export function menuKbItems(kb: AskKbData | null): AskItem[] {
  if (!kb) return []
  return kb.items.filter((it) => MENU_KB_CATS.includes(it.cat) && MENU_KB_VENUES.includes(it.venue))
}

export interface MenuAnswer {
  /** The question is about an allergy or gluten: always show the steps. */
  allergy: boolean
  menu: AskItem[]
  more: AskItem[]
  /** Nothing strong anywhere. */
  none: boolean
}

const indexOf = (items: AskItem[]): AskIndex => buildIndex({ built: "", items, contacts: [], people: {} })

export function menuIndexes(menu: MenuKey, kb: AskItem[]): { menu: AskIndex; kb: AskIndex } {
  return { menu: indexOf(menuAskItems(menu)), kb: indexOf(Array.isArray(kb) ? kb : []) }
}

/** Menu answers first, then the Ask me anything ones. */
export function askMenu(idx: { menu: AskIndex; kb: AskIndex }, q: string): MenuAnswer | null {
  if (!q.trim()) return null
  const allergy = reminders(q).allergy
  const m = ask(idx.menu, q, "All")
  const k = ask(idx.kb, q, "All")
  if (m.kind === "empty" && k.kind === "empty") return allergy ? { allergy, menu: [], more: [], none: false } : null
  const menu = m.kind === "answer" ? [m.best, ...m.related].slice(0, 3) : []
  const more = k.kind === "answer" ? [k.best, ...k.related].slice(0, 2) : []
  if (menu.length || more.length) return { allergy, menu, more, none: false }
  // Nothing strong: the closest few from each.
  const near = m.kind === "none" ? m.maybe.slice(0, 2) : []
  const nearKb = k.kind === "none" ? k.maybe.slice(0, 1) : []
  return { allergy, menu: near, more: nearKb, none: true }
}
