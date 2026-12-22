/**
 * Suggest a change (Shawna, 9 Dec 2026): anyone signed in to Pastry Orders
 * can suggest a change to it from the menu. Owners and managers see every
 * suggestion, set its status and leave a reply; everyone else sees their
 * own suggestions and the reply. Nothing is ever deleted: Done and Not doing
 * stay in the list as history.
 *
 * Each new suggestion emails Shawna, with "Urgent" in the subject when it is
 * urgent. Chloe never gets one email per suggestion (her email diet, 12 Nov
 * 2026): the new ones are a count in the owner headlines feed and a badge on
 * the Staff tools tile.
 *
 * Pure module, no IO, tested in suggest.test.ts.
 */

export const URGENCIES = ["NICE", "SOON", "URGENT"] as const
export type Urgency = (typeof URGENCIES)[number]
export const URGENCY_LABEL: Record<Urgency, string> = { NICE: "Nice to have", SOON: "Soon", URGENT: "Urgent" }

export const SUGGESTION_STATUSES = ["NEW", "PLANNED", "DONE", "NOT_DOING"] as const
export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number]
export const SUGGESTION_STATUS_LABEL: Record<SuggestionStatus, string> = { NEW: "New", PLANNED: "Planned", DONE: "Done", NOT_DOING: "Not doing" }

export const WHAT_MAX = 1500
export const WHY_MAX = 1500
export const REPLY_MAX = 800
export const SCREEN_MAX = 160
/** A person may send this many in an hour; each one emails Shawna. */
export const PER_HOUR = 10

/** Who hears about each new one. Never Chloe (email diet). */
export const SUGGEST_TO = ["shawna@tarte.com.au"]

/** Where the list opens: Pastry Orders with the Change requests sheet up. */
export const SUGGESTIONS_HREF = "/kitchen/pastry/orders?panel=requests"

export const isUrgency = (v: unknown): v is Urgency => typeof v === "string" && (URGENCIES as readonly string[]).includes(v)
export const isSuggestionStatus = (v: unknown): v is SuggestionStatus => typeof v === "string" && (SUGGESTION_STATUSES as readonly string[]).includes(v)

/** New and Planned are open; Done and Not doing are closed (history). */
export const isOpenSuggestion = (s: string) => s === "NEW" || s === "PLANNED"

/**
 * Who has Suggest a change at all (Shawna, 11 Dec 2026: "it should only be
 * available for me sorry, no one else"): Shawna, and Chloe as the owner, each
 * on their own sign in. Exact OWNER role plus last name, the same two people
 * as Ask Claude + changes. Everyone else sees no menu item, no list and no
 * photos. Whoever has it sees the full list and sets status and reply.
 */
const SUGGEST_PEOPLE = new Set(["pate", "watts"])
export function mayUseSuggestions(p: { role?: string | null; last?: string | null } | null | undefined): boolean {
  return !!p && p.role === "OWNER" && SUGGEST_PEOPLE.has((p.last ?? "").trim().toLowerCase())
}

/** One suggestion (and its photo): whoever manages (Shawna, Chloe), or the person who sent it. */
export function maySeeSuggestion(viewer: { id: string; manage: boolean } | null | undefined, byId: string): boolean {
  return !!viewer && (viewer.manage || (!!viewer.id && viewer.id === byId))
}

/** Trim, keep the person's line breaks, no runs of blank lines. */
function tidy(v: unknown): string {
  return typeof v === "string"
    ? v
        .replace(/\r\n?/g, "\n")
        .replace(/[^\S\n]+/g, " ")
        .replace(/ *\n */g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim()
    : ""
}

export interface SuggestionInput {
  what: string
  why: string
  urgency: string
  screen: string
}

export interface CleanSuggestion {
  what: string
  why: string
  urgency: Urgency
  screen: string
}

/** Checks the form; returns the tidy values or the first problem in plain words. */
export function cleanSuggestion(input: Partial<SuggestionInput> | null | undefined): { ok: true; value: CleanSuggestion } | { ok: false; error: string } {
  const what = tidy(input?.what)
  const why = tidy(input?.why)
  if (!what) return { ok: false, error: "Say what you would like changed." }
  if (what.length > WHAT_MAX) return { ok: false, error: `Keep "what to change" under ${WHAT_MAX} characters.` }
  if (why.length > WHY_MAX) return { ok: false, error: `Keep "why" under ${WHY_MAX} characters.` }
  if (!isUrgency(input?.urgency)) return { ok: false, error: "Pick how urgent it is." }
  const screen = tidy(input?.screen).replace(/\n/g, " ").slice(0, SCREEN_MAX) || "Pastry Orders"
  return { ok: true, value: { what, why, urgency: input.urgency, screen } }
}

/** A reply note, tidied; null when it is too long. */
export function cleanReply(v: unknown): string | null {
  const t = tidy(v)
  return t.length > REPLY_MAX ? null : t
}

/**
 * "Pastry Orders: Today, both venues": where the person was when they opened
 * the form. A search says only "a search": the words are often a customer's
 * name, and this line goes into Shawna's email and the export for Claude.
 */
export function screenLabel(view: string, venue: string, search = ""): string {
  const where = venue === "Burleigh" || venue === "Currumbin" ? venue : venue === "All" ? "all venues, one total" : "both venues"
  return search.trim() ? `Pastry Orders: a search, ${where}` : `Pastry Orders: ${view || "Today"}, ${where}`
}

export interface SuggestionLike {
  id: string
  byName: string
  screen: string
  what: string
  why: string
  urgency: string
  status: string
  reply: string
  replyBy: string
  createdIso: string
  hasPhoto: boolean
}

const RANK: Record<string, number> = { URGENT: 0, SOON: 1, NICE: 2 }
const rank = (u: string) => RANK[u] ?? 3

/**
 * Open first: urgent before soon before nice to have, New before Planned,
 * then oldest first. Closed after, newest first.
 */
export function sortSuggestions<T extends Pick<SuggestionLike, "urgency" | "status" | "createdIso">>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    const ao = isOpenSuggestion(a.status), bo = isOpenSuggestion(b.status)
    if (ao !== bo) return ao ? -1 : 1
    if (!ao) return b.createdIso.localeCompare(a.createdIso)
    return rank(a.urgency) - rank(b.urgency) || (a.status === b.status ? 0 : a.status === "NEW" ? -1 : 1) || a.createdIso.localeCompare(b.createdIso)
  })
}

const first = (name: string) => name.trim().split(/\s+/)[0] || name.trim() || "Someone"
const short = (t: string, n: number) => {
  const one = t.replace(/\s+/g, " ").trim()
  return one.length > n ? `${one.slice(0, n - 3).trimEnd()}...` : one
}

const WHEN = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Australia/Brisbane" })
const DAY = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Brisbane" })

/** "Wed 10 Dec, 2:15 pm" in Brisbane time. */
export function whenLabel(iso: string): string {
  const t = Date.parse(iso)
  return Number.isFinite(t) ? WHEN.format(new Date(t)) : ""
}

/** The email subject. "Urgent: " leads when it is urgent. */
export function suggestionSubject(s: { urgency: string; byName: string; what: string }): string {
  return `${s.urgency === "URGENT" ? "Urgent: " : ""}Pastry Orders suggestion from ${first(s.byName)}: ${short(s.what, 60)}`
}

/** "2 new suggestions, 1 urgent" for the Staff tools tile, or "" when none are new. */
export function suggestionBadge(fresh: number, urgent: number): string {
  if (fresh <= 0) return ""
  const base = `${fresh} new suggestion${fresh === 1 ? "" : "s"}`
  return urgent > 0 ? `${base}, ${urgent} urgent` : base
}

/**
 * "Export open requests": every New and Planned one as one block of plain
 * text, ready to paste into Claude. Most urgent first.
 */
export function exportOpenText(list: SuggestionLike[], now: Date): string {
  const open = sortSuggestions(list.filter((s) => isOpenSuggestion(s.status)))
  const head = `Tarte Kitchen, Pastry Orders: open change requests from staff (${open.length}), copied ${DAY.format(now)}.`
  if (!open.length) return `${head}\nNothing open.`
  const counts = URGENCIES.slice()
    .reverse()
    .map((u) => [u, open.filter((s) => s.urgency === u).length] as const)
    .filter(([, n]) => n > 0)
    .map(([u, n]) => `${n} ${URGENCY_LABEL[u].toLowerCase()}`)
    .join(", ")
  const blocks = open.map((s, i) => {
    const lines = [
      `${i + 1}. ${URGENCY_LABEL[s.urgency as Urgency] ?? s.urgency}, ${SUGGESTION_STATUS_LABEL[s.status as SuggestionStatus] ?? s.status}`,
      `What to change: ${s.what}`,
    ]
    if (s.why) lines.push(`Why: ${s.why}`)
    lines.push(`From: ${s.byName}, ${whenLabel(s.createdIso)}${s.screen ? `, on ${s.screen}` : ""}`)
    if (s.hasPhoto) lines.push("Photo: yes, open it in Pastry Orders, Change requests")
    if (s.reply) lines.push(`Reply so far${s.replyBy ? ` (${s.replyBy})` : ""}: ${s.reply}`)
    return lines.join("\n")
  })
  return [head, `${counts}. New means nobody has looked at it yet; Planned means a manager said yes.`, "", blocks.join("\n\n")].join("\n")
}
