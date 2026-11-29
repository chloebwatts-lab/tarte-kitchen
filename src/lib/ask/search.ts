/**
 * Ask me anything: the search itself, ported line for line from Georgia's
 * page so the same question gives the same best answer. Pure, no DOM.
 */

import type { AskItem, AskKbData } from "@/lib/ask/kb"

const STOP = new Set(
  "a an and are as at be been but by can could did do does doing for from get got had has have how i if in into is it its just me my of on or our out so than that the their them then there these they this to too us was we were what when where which who why will with would you your yours im ive dont cant whats hi hey please thanks thank also any some much many need want know like about there here one something anything thing things random stuff ok okay wants wanted asking ask asked wondering wonder tell let love loved keen possible just able".split(" ")
)

const SYN: Record<string, string> = {
  gf: "gluten", coeliac: "gluten", celiac: "gluten", glutenfree: "gluten",
  allergic: "allergy", allergen: "allergy", allergies: "allergy", anaphylaxis: "allergy", epipen: "allergy", intolerance: "allergy", intolerant: "allergy",
  nut: "nut", nuts: "nut", peanut: "nut", peanuts: "nut",
  dairy: "dairy", lactose: "dairy", vegan: "vegan", vegetarian: "vegetarian", veggie: "vegetarian",
  price: "price", prices: "price", cost: "price", costs: "price", much: "price", pricing: "price", charge: "price", fee: "price", fees: "price", pp: "price", dollars: "price",
  dog: "dog", dogs: "dog", puppy: "dog", pup: "dog", pet: "dog", pets: "dog",
  kid: "kid", kids: "kid", child: "kid", children: "kid", baby: "kid", toddler: "kid", bub: "kid",
  booking: "book", bookings: "book", book: "book", booked: "book", reservation: "book", reserve: "book", reservations: "book", table: "book",
  voucher: "voucher", vouchers: "voucher", giftcard: "voucher", gift: "voucher",
  sick: "sick", ill: "sick", unwell: "sick", gastro: "sick", vomiting: "sick",
  pay: "pay", paid: "pay", wage: "pay", wages: "pay", payslip: "pay", payroll: "pay", payday: "payday",
  roster: "roster", rosters: "roster", rostered: "roster", shift: "shift", shifts: "shift",
  hours: "hours", open: "hours", opening: "hours", close: "hours", closing: "hours", closed: "hours",
  byo: "byo", wine: "alcohol", alcohol: "alcohol", drinks: "alcohol", booze: "alcohol", champagne: "alcohol", bar: "alcohol",
  cake: "cake", cakes: "cake", cakeage: "cake", birthday: "birthday", bday: "birthday",
  deposit: "deposit", deposits: "deposit", refund: "refund", refunds: "refund", cancel: "cancel", cancellation: "cancel", cancelled: "cancel",
  wedding: "wedding", weddings: "wedding", reception: "wedding", receptions: "wedding", elopement: "wedding", night: "night", nights: "night", evening: "night", evenings: "night", dinner: "night", function: "function", functions: "function", event: "function", events: "function", party: "function", celebration: "function", engagement: "function", shower: "function", hens: "function",
  hideout: "hideout", upstairs: "hideout", teagarden: "teagarden",
  broken: "broken", fix: "broken", repair: "broken", leak: "broken", faulty: "broken",
  park: "park", parking: "park", car: "park",
  wheelchair: "wheelchair", accessible: "wheelchair", pram: "pram", prams: "pram", stroller: "pram",
  surcharge: "surcharge", holiday: "holiday", christmas: "holiday", xmas: "holiday",
  complaint: "complaint", complain: "complaint", complaining: "complaint", unhappy: "complaint", angry: "complaint", review: "review", reviews: "review",
  key: "key", keys: "key", lockbox: "key", alarm: "alarm", cctv: "cctv", camera: "cctv",
  uber: "uber", ubereats: "uber", bopple: "bopple", square: "square", till: "square", eftpos: "square", terminal: "square",
  paddle: "sup", sup: "sup", kayak: "sup", paddleboard: "sup",
  invoice: "invoice", invoices: "invoice", supplier: "supplier", suppliers: "supplier",
  uniform: "uniform", apron: "uniform", aprons: "uniform", break: "break", breaks: "break", lunch: "lunch",
  tea: "tea", hightea: "hightea", minimum: "minimum", min: "minimum", guests: "guests", people: "guests", pax: "guests", capacity: "guests", fit: "guests", hold: "guests",
}

export function norm(s: string | undefined | null): string {
  return (s || "")
    .toLowerCase()
    .replace(/pay\s*day/g, "payday")
    .replace(/high\s*tea/g, "hightea")
    .replace(/tea\s*garden/g, "teagarden")
    .replace(/gift\s*cards?/g, "giftcard")
    .replace(/gluten[\s-]*free/g, "glutenfree")
    .replace(/uber\s*eats/g, "ubereats")
    .replace(/paddle\s*boards?/g, "paddleboard")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9$%@.\s]/g, " ")
}

export function stem(w: string): string {
  if (Object.hasOwn(SYN, w)) return SYN[w]
  if (w.length > 5 && w.endsWith("ing")) w = w.slice(0, -3)
  else if (w.length > 4 && w.endsWith("ed")) w = w.slice(0, -2)
  else if (w.length > 4 && w.endsWith("es")) w = w.slice(0, -2)
  else if (w.length > 3 && w.endsWith("s")) w = w.slice(0, -1)
  return Object.hasOwn(SYN, w) ? SYN[w] : w
}

export function toks(s: string | undefined | null): string[] {
  return norm(s)
    .split(/\s+/)
    .map((w) => w.replace(/^[.@]+|[.@]+$/g, ""))
    .filter((w) => w && !STOP.has(w) && w.length > 1)
    .map(stem)
}

const FIELDS: [keyof Pick<AskItem, "q" | "kw" | "cat" | "a">, number][] = [["q", 3], ["kw", 2.5], ["cat", 1.5], ["a", 1]]

export const VENUES = ["All", "Beach House", "Tea Garden", "The Hideout", "Burleigh"] as const
export type VenueFilter = (typeof VENUES)[number]

export function venueOk(it: AskItem, venue: VenueFilter): boolean {
  if (venue === "All") return true
  const v = it.venue
  if (v === venue) return true
  if (venue === "Burleigh") return v === "Both" && it.src === "Manager"
  // Beach House family: Beach House, Tea Garden, Hideout, Restaurant, Functions
  if (v === "Burleigh") return false
  if (v === "Both" || v === "Functions") return true
  if (venue === "Beach House") return ["Restaurant", "Beach House"].includes(v)
  return false
}

interface Scored {
  item: AskItem
  score: number
  cover: number
  qhit: boolean
}

export interface AskIndex {
  kb: AskKbData
  byId: Map<string, AskItem>
  score(it: AskItem, qt: string[]): Scored
}

export function buildIndex(kb: AskKbData): AskIndex {
  const byId = new Map<string, AskItem>()
  const sets = new Map<string, Record<string, Set<string>>>()
  const df = new Map<string, number>()
  for (const it of kb.items) {
    byId.set(it.id, it)
    const t: Record<string, Set<string>> = {}
    const seen = new Set<string>()
    for (const [f] of FIELDS) {
      t[f] = new Set(toks(it[f]))
      t[f].forEach((x) => seen.add(x))
    }
    sets.set(it.id, t)
    seen.forEach((x) => df.set(x, (df.get(x) || 0) + 1))
  }
  const n = kb.items.length
  const idf = (t: string) => Math.log(1 + n / ((df.get(t) || 0) + 1))

  function score(it: AskItem, qt: string[]): Scored {
    const tset = sets.get(it.id)!
    let s = 0, hits = 0, qhit = false
    for (const t of qt) {
      let best = 0
      for (const [f, w] of FIELDS) {
        const set = tset[f]
        if (set.has(t)) best = Math.max(best, w)
        else if (t.length >= 5) {
          for (const x of set) {
            if (x.length >= 5 && (x.startsWith(t) || t.startsWith(x))) { best = Math.max(best, w * 0.6); break }
          }
        }
      }
      if (best) { hits++; s += best * idf(t); if (best >= 1.5) qhit = true }
    }
    if (!qt.length) return { item: it, score: 0, cover: 0, qhit: false }
    const cover = hits / qt.length
    return { item: it, score: s * (0.4 + cover), cover, qhit }
  }

  return { kb, byId, score }
}

export type AskResult =
  | { kind: "empty" }
  | { kind: "answer"; best: AskItem; related: AskItem[]; terms: string[] }
  | { kind: "none"; who: string; maybe: AskItem[]; terms: string[] }

export function ask(index: AskIndex, raw: string, venue: VenueFilter): AskResult {
  const qt = [...new Set(toks(raw))]
  if (!qt.length) return { kind: "empty" }
  const scored = index.kb.items
    .filter((it) => venueOk(it, venue))
    .map((it) => index.score(it, qt))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
  const top = scored[0]
  const topScore = top ? top.score : 0
  const strong = !!top && topScore >= 3.2 && top.qhit && top.cover >= (qt.length >= 6 ? 0.34 : 0.5)
  if (!strong) {
    // Most common "who" among the loosely related answers.
    const counts = new Map<string, number>()
    for (const x of scored.slice(0, 8)) counts.set(x.item.who, (counts.get(x.item.who) || 0) + 1)
    const who = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "Operations manager"
    return { kind: "none", who, maybe: scored.slice(0, 6).map((x) => x.item), terms: qt }
  }
  const related = scored.slice(1).filter((x) => x.score >= Math.max(2, topScore * 0.35)).slice(0, 6).map((x) => x.item)
  return { kind: "answer", best: top.item, related, terms: qt }
}

const ALLERGY = /\b(allerg\w*|anaphyla\w*|epi\s?pen|coeliac|celiac|gluten|nut|nuts|peanuts?|dairy|lactose|egg|eggs|sesame|shellfish|soy|intoleran\w*|msg)\b/i
const SECRET = /\b(password|passwords|passcode|pin|pins|alarm code|safe code|lock ?box code|code for|bank details|bsb)\b/i

export const ALLERGY_REMINDER =
  "never tell a customer a dish is safe. Check the allergen matrix, then ask the chef on duty before you take the order. If you're unsure, get the manager on duty."
export const SECRET_REMINDER = "are never kept here. Ask the manager on duty, and never send them by text or group chat."

export function reminders(raw: string): { allergy: boolean; secret: boolean } {
  return { allergy: ALLERGY.test(raw), secret: SECRET.test(raw) }
}
