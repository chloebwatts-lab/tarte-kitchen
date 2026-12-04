/**
 * Ask me anything (Georgia, Nov 2026): the staff search page in the Managers
 * area. This is the pure part: reading an uploaded `data.js`, checking its
 * shape, and screening it against the page's rule.
 *
 * The answers are never in the repo (it is public) and never under public/.
 * They live in one database row per upload (AskKb) and reach the browser only
 * through the gated page.
 *
 * The rule (Georgia's): no passwords, PINs, alarm or safe codes, bank
 * details, pay rates, tax file numbers, home addresses, personal phone
 * numbers or customer details. A machine can only catch the obvious shapes
 * of those, so the screen below is a backstop to reading the spreadsheet,
 * not a replacement for it.
 */

export interface AskItem {
  id: string
  src: string
  cat: string
  venue: string
  q: string
  kw: string
  a: string
  who: string
  st: string
  rev: string
  open?: string
  /** Who tapped Mark confirmed in the app. Not in Georgia's file. */
  by?: string
  /** Staff may see it on /kitchen/ask. Not in Georgia's file. */
  staff?: boolean
}

export interface AskContact {
  role: string
  name: string
  reach: string
  when: string
}

export interface AskKbData {
  built: string
  items: AskItem[]
  contacts: AskContact[]
  people: Record<string, string>
}

export interface LeftOut {
  /** Answer id, or "Who to ask: <role>" for a contact. */
  where: string
  why: string
}

export type ParseResult =
  | { ok: true; data: AskKbData; leftOut: LeftOut[] }
  | { ok: false; error: string }

const MAX_BYTES = 5 * 1024 * 1024
const MAX_ITEMS = 5000
export const STATUS_LIST = ["Verified", "Draft", "Needs owner check"] as const
export type AskStatus = (typeof STATUS_LIST)[number]
const STATUSES = new Set<string>(STATUS_LIST)

function str(v: unknown, max = 6000): string | null {
  if (v === undefined || v === null) return ""
  if (typeof v !== "string") return null
  return v.length > max ? null : v
}

/**
 * The file is `window.TARTE_KB = {...};` written by build.py with json.dump,
 * so the object is strict JSON. It is parsed as JSON and never run as code.
 * A bare JSON object is accepted too.
 */
export function extractJson(text: string): string | null {
  const t = text.replace(/^﻿/, "").trim()
  const m = t.match(/^(?:window\.)?TARTE_KB\s*=\s*/)
  const body = (m ? t.slice(m[0].length) : t).trim().replace(/;\s*$/, "").trim()
  if (!body.startsWith("{") || !body.endsWith("}")) return null
  return body
}

// --- the screen ----------------------------------------------------------

const SCREENS: { why: string; re: RegExp }[] = [
  // 04xx xxx xxx, +61 4xx xxx xxx: a personal mobile.
  { why: "looks like a mobile phone number", re: /(?<!\d)(?:\(?\+?61\)?[\s.-]?4|04)(?:[\s.-]?\d){8}(?!\d)/ },
  // A secret word followed closely by a value: "PIN is 4821", "alarm code: 1234#", "password = hunter2".
  {
    why: "looks like a password, PIN or code",
    re: /\b(?:pass\s?word|pass\s?code|pin|alarm code|safe code|safe combination|lock\s?box code|door code|combination)\b(?:\s+(?:for|to|on)\s+[a-z ]{1,24}?)?\s*(?:is|are|=|:)\s*["']?[A-Za-z0-9#*!@$%^&-]{3,}/i,
  },
  { why: "looks like a password, PIN or code", re: /\b(?:pin|pass\s?code|code|combination|lock\s?box|alarm)\b[^.;]{0,20}?(?<![\d$.])\b\d{4,8}#?(?![\d/%])/i },
  // BSB 123-456, account number 12345678.
  { why: "looks like bank details", re: /\bbsb\b[^.;]{0,12}\d{3}[\s-]?\d{3}/i },
  { why: "looks like bank details", re: /\b(?:acc(?:oun)?t)\s*(?:no\.?|number|num|#)\s*[:=]?\s*\d(?:[\s-]?\d){5,9}\b/i },
  // TFN 123 456 789.
  { why: "looks like a tax file number", re: /\b(?:tfn|tax file (?:no\.?|number))\b[^.;]{0,12}\d{3}[\s-]?\d{3}[\s-]?\d{2,3}/i },
  // "is paid $32.18 an hour", "pay rate of $28", "on $75,000 salary".
  {
    why: "looks like a pay rate",
    re: /\b(?:paid|earns?|pay rate|hourly rate|base rate|wage|salary)\b[^.;]{0,25}\$\s?\d[\d,]*(?:\.\d+)?(?:\s*(?:\/|per|an|a|p)\s*(?:h(?:ou)?r|week|year|annum))?/i,
  },
]

/** Why this text breaks the rule, or null. Exported for the tests. */
export function screenText(text: string): string | null {
  for (const s of SCREENS) if (s.re.test(text)) return s.why
  return null
}

/** Why this answer breaks the rule, or null. Every field is read, keywords too. */
export function screenItem(it: Pick<AskItem, "q" | "a" | "open" | "who" | "kw">): string | null {
  // Keywords are what people type ("alarm code", "forgot pin"), not answers,
  // but a value hidden there would still be searchable, so they are read too.
  return screenText([it.q, it.a, it.open ?? "", it.who, it.kw].join(" \n "))
}

function screenContact(c: AskContact): string | null {
  return screenText([c.role, c.name, c.reach, c.when].join(" \n "))
}

// --- parse and check -----------------------------------------------------

export function parseAskKb(text: string): ParseResult {
  if (typeof text !== "string" || !text.trim()) return { ok: false, error: "That file is empty." }
  if (text.length > MAX_BYTES) return { ok: false, error: "That file is too big to be data.js." }
  const json = extractJson(text)
  if (!json) return { ok: false, error: "That doesn't look like data.js. It should start with window.TARTE_KB = {" }
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    return { ok: false, error: "data.js could not be read. Run build.py again and upload the new file." }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "data.js is not in the expected shape." }
  const o = raw as Record<string, unknown>
  if (!Array.isArray(o.items) || !Array.isArray(o.contacts) || !o.people || typeof o.people !== "object" || Array.isArray(o.people)) {
    return { ok: false, error: "data.js is missing items, contacts or people." }
  }
  if (o.items.length === 0) return { ok: false, error: "data.js has no answers in it." }
  if (o.items.length > MAX_ITEMS) return { ok: false, error: "data.js has too many answers to be right." }
  const built = str(o.built, 40)
  if (built === null) return { ok: false, error: "data.js has a bad built date." }

  const leftOut: LeftOut[] = []
  const items: AskItem[] = []
  const seen = new Set<string>()
  for (let i = 0; i < o.items.length; i++) {
    const r = o.items[i] as Record<string, unknown> | null
    if (!r || typeof r !== "object") return { ok: false, error: `Answer ${i + 1} is not in the expected shape.` }
    const f = {
      id: str(r.id, 20), src: str(r.src, 40), cat: str(r.cat, 120), venue: str(r.venue, 40), q: str(r.q, 600),
      kw: str(r.kw, 2000), a: str(r.a), who: str(r.who, 120), st: str(r.st, 40), rev: str(r.rev, 40), open: str(r.open, 2000),
    }
    for (const [k, v] of Object.entries(f)) {
      if (v === null) return { ok: false, error: `Answer ${f.id || i + 1}: "${k}" is not text, or is far too long.` }
    }
    const id = f.id as string
    if (!/^[A-Za-z0-9_-]{1,20}$/.test(id)) return { ok: false, error: `Answer ${i + 1} has a missing or odd id.` }
    if (!f.q || !f.a) return { ok: false, error: `Answer ${id} has no question or no answer.` }
    if (seen.has(id)) return { ok: false, error: `Answer id ${id} is in the file twice.` }
    seen.add(id)
    const item: AskItem = {
      id, src: f.src as string, cat: (f.cat as string) || "General", venue: (f.venue as string) || "Both",
      q: f.q as string, kw: f.kw as string, a: f.a as string, who: f.who as string,
      // An unknown status is shown as not yet confirmed, never as confirmed.
      st: STATUSES.has(f.st as string) ? (f.st as string) : "Draft",
      rev: f.rev as string,
    }
    if (f.open) item.open = f.open as string
    const why = screenItem(item)
    if (why) leftOut.push({ where: id, why })
    else items.push(item)
  }

  const contacts: AskContact[] = []
  for (let i = 0; i < o.contacts.length; i++) {
    const r = o.contacts[i] as Record<string, unknown> | null
    if (!r || typeof r !== "object") return { ok: false, error: `Contact ${i + 1} is not in the expected shape.` }
    const c = { role: str(r.role, 200), name: str(r.name, 400), reach: str(r.reach, 400), when: str(r.when, 1000) }
    if (c.role === null || c.name === null || c.reach === null || c.when === null || !c.role) {
      return { ok: false, error: `Contact ${i + 1} is not in the expected shape.` }
    }
    const contact = c as AskContact
    const why = screenContact(contact)
    if (why) leftOut.push({ where: `Who to ask: ${contact.role}`, why })
    else contacts.push(contact)
  }

  const people: Record<string, string> = {}
  for (const [k, v] of Object.entries(o.people as Record<string, unknown>)) {
    if (typeof v !== "string" || k.length > 120 || v.length > 200) return { ok: false, error: "The people list in data.js is not in the expected shape." }
    if (screenText(v)) leftOut.push({ where: `People: ${k}`, why: screenText(v) as string })
    else people[k] = v
  }

  if (items.length === 0) return { ok: false, error: "Every answer in that file broke the rule, so nothing was loaded." }
  return { ok: true, data: { built: built as string, items, contacts, people }, leftOut }
}

export function statusCounts(items: AskItem[]): { verified: number; draft: number; hold: number } {
  let verified = 0, draft = 0, hold = 0
  for (const it of items) {
    if (it.st === "Verified") verified++
    else if (it.st === "Needs owner check") hold++
    else draft++
  }
  return { verified, draft, hold }
}

// --- in-app editing (4 Dec 2026) -----------------------------------------

/** The venue values in Georgia's file. "Both" on a Manager answer = both venues. */
export const ANSWER_VENUES = ["Both", "Burleigh", "Beach House", "Tea Garden", "The Hideout", "Restaurant", "Functions"] as const

/** What an owner can change on one answer. */
export interface AnswerInput {
  q: string
  a: string
  kw: string
  who: string
  st: string
  venue: string
  cat: string
  open: string
  /** Staff may see it too (still never while waiting on an owner or with an open note). */
  staff: boolean
}

type TextKey = Exclude<keyof AnswerInput, "staff">

export type CheckAnswer = { ok: true; value: AnswerInput } | { ok: false; error: string }

const LIMITS: Record<TextKey, number> = { q: 600, a: 6000, kw: 2000, who: 120, st: 40, venue: 40, cat: 120, open: 2000 }
const LABELS: Record<TextKey, string> = {
  q: "The question", a: "The answer", kw: "Search words", who: "Who to ask", st: "Status", venue: "Venue", cat: "Topic", open: "The open note",
}

/**
 * Checks one answer before it is saved: shape, lengths, and the same screen
 * an upload gets (passwords, PINs, codes, bank details, tax file numbers,
 * pay rates, mobiles). Anything that fails is not saved at all.
 */
export function checkAnswerInput(raw: unknown): CheckAnswer {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "Nothing to save." }
  const o = raw as Record<string, unknown>
  // Managers only unless it says otherwise, in so many words.
  const v = { staff: o.staff === true } as AnswerInput
  for (const k of Object.keys(LIMITS) as TextKey[]) {
    const x = o[k] ?? ""
    if (typeof x !== "string") return { ok: false, error: `${LABELS[k]} is not text.` }
    const t = x.replace(/\r\n?/g, "\n").trim()
    if (t.length > LIMITS[k]) return { ok: false, error: `${LABELS[k]} is too long (${t.length} characters, the most is ${LIMITS[k]}).` }
    v[k] = t
  }
  if (!v.q) return { ok: false, error: "Type the question." }
  if (!v.a) return { ok: false, error: "Type the answer." }
  if (!v.who) return { ok: false, error: "Say who to ask." }
  if (!STATUSES.has(v.st)) return { ok: false, error: "Pick a status." }
  if (!(ANSWER_VENUES as readonly string[]).includes(v.venue)) return { ok: false, error: "Pick a venue." }
  v.cat = v.cat || "General"
  const why = screenItem(v)
  if (why) {
    return {
      ok: false,
      error: `Not saved: something in it ${why}. Passwords, PINs, codes, bank details, tax file numbers, pay rates and mobile numbers are never kept here.`,
    }
  }
  return { ok: true, value: v }
}

/** The next free id with this prefix: M240 in use gives M241. Three digits at least. */
export function nextAnswerId(ids: Iterable<string>, prefix = "M"): string {
  let max = 0
  const re = new RegExp(`^${prefix}(\\d+)$`)
  for (const id of ids) {
    const m = re.exec(id)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `${prefix}${String(max + 1).padStart(3, "0")}`
}

/** dd/mm/yyyy in Brisbane, the same shape as Georgia's checked dates. */
export function revDate(d: Date): string {
  return new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Brisbane", day: "2-digit", month: "2-digit", year: "numeric" }).format(d)
}

/**
 * Checked date and confirmed-by after a save. Saving as Verified means the
 * person saving vouches for the text as it now reads, so it is stamped with
 * them and today. Any other status clears the name and keeps the old date.
 */
export function stampFor(st: string, prev: { rev: string } | null, by: string, now: Date): { rev: string; confirmedBy: string } {
  if (st === "Verified") return { rev: revDate(now), confirmedBy: by }
  return { rev: prev?.rev ?? "", confirmedBy: "" }
}

export interface AnswerRow {
  id: string; src: string; cat: string; venue: string; q: string; kw: string; a: string; who: string; st: string; rev: string; open: string; confirmedBy: string
  staff?: boolean
}

/** A stored answer row as the page and data.js shape it. */
export function rowToItem(r: AnswerRow): AskItem {
  const it: AskItem = { id: r.id, src: r.src, cat: r.cat, venue: r.venue, q: r.q, kw: r.kw, a: r.a, who: r.who, st: r.st, rev: r.rev, staff: r.staff === true }
  if (r.open) it.open = r.open
  if (r.confirmedBy) it.by = r.confirmedBy
  return it
}

/** Same answers, same order, same text. Key order does not matter (jsonb sorts keys). */
export function sameItems(a: AskItem[], b: AskItem[]): boolean {
  const flat = (xs: AskItem[]) =>
    JSON.stringify(xs.map((x) => [x.id, x.src, x.cat, x.venue, x.q, x.kw, x.a, x.who, x.st, x.rev, x.open ?? "", x.by ?? "", x.staff === true]))
  return flat(a) === flat(b)
}

/**
 * The staff flag an answer gets when a whole set replaces the live one. A
 * data.js from build.py carries none, so an answer already here keeps its
 * own and a new id starts managers only. A copy saved by the app carries
 * its own and wins.
 */
export function staffFlagFor(it: Pick<AskItem, "id" | "staff">, before: ReadonlyMap<string, boolean>): boolean {
  if (typeof it.staff === "boolean") return it.staff
  return before.get(it.id) === true
}

export type CheckFilter = AskStatus | "Not confirmed" | "Hidden"

/** The owners' To check list, in file order: one status, every one not yet confirmed, or the ones staff cannot see. */
export function toCheck(items: AskItem[], st: CheckFilter): AskItem[] {
  if (st === "Hidden") return items.filter((it) => it.staff !== true)
  return items.filter((it) => (st === "Not confirmed" ? it.st !== "Verified" : it.st === st))
}

// --- the all-staff page (Chloe, 4 Dec 2026) ------------------------------

/**
 * May this answer be shown to everyone signed in to Staff tools? Only when
 * an owner has let staff see it, it is not waiting on an owner, and it has
 * no open note (those often name the clash or the person). Anything else,
 * including a missing flag, stays managers only.
 */
export function staffVisible(it: Pick<AskItem, "staff" | "st" | "open">): boolean {
  return it.staff === true && it.st !== "Needs owner check" && !(it.open ?? "").trim()
}

/**
 * What the staff page is sent: only answers staff may see, with nothing
 * owner-only on them (no open note, no staff flag, no name of who confirmed
 * it, so the card says "Confirmed by management"), no Who to ask list, and
 * only the names behind the "who" lines those answers use.
 */
export function staffKb(items: AskItem[], people: Record<string, string>, built: string): AskKbData {
  const shown: AskItem[] = []
  for (const it of items) {
    if (!staffVisible(it)) continue
    shown.push({ id: it.id, src: it.src, cat: it.cat, venue: it.venue, q: it.q, kw: it.kw, a: it.a, who: it.who, st: it.st, rev: it.rev })
  }
  const used = new Set(shown.map((it) => it.who))
  const names: Record<string, string> = {}
  for (const [k, v] of Object.entries(people)) if (used.has(k)) names[k] = v
  return { built, items: shown, contacts: [], people: names }
}
