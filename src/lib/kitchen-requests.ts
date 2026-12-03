/**
 * Changes to Tarte Kitchen, asked for in plain words (Shawna, 3 Dec 2026:
 * "a question box for myself in Tarte kitchen tools and a little bit of
 * leniency to make changes for myself"). Copied from Tarte Shifts' Improve
 * Shifts (src/lib/change-requests.ts there).
 *
 * Chloe or Shawna types the change on /kitchen/managers/improve. Claude's
 * run every 15 minutes (the scheduled task tarte-kitchen-improve-requests
 * on Chloe's Mac) builds most of what is asked and HOLDS only what could
 * hurt payroll, profit or create a legal problem (Chloe, 18 Nov 2026):
 * pay, who sees pay or wage and COGS figures, anything that costs money,
 * touches Xero or changes ordering and supplier spend rules, records Tarte
 * must keep, contracts, awards, handbook or legal text, and loosening any
 * access gate. Only Chloe says yes or no to a held one.
 *
 * Status flow:
 *   ASKED -> DONE                      (plain change, built and live)
 *   ASKED -> HELD -> APPROVED -> DONE  (Chloe's call, she said yes)
 *   ASKED | HELD -> DECLINED           (she said no)
 *   ASKED | HELD | APPROVED -> WITHDRAWN (the asker took it back)
 * Claude never approves or declines; nobody marks their own done.
 */

export type KitchenRequestStatus = "ASKED" | "HELD" | "APPROVED" | "DECLINED" | "DONE" | "WITHDRAWN"

export const IMPROVE_HREF = "/kitchen/managers/improve"

/** Parts of the app, in the words on the Staff tools and Managers tiles. */
export const SCREENS = [
  "Checklists and logs",
  "Stock and ordering",
  "Pastry",
  "Cake orders",
  "Broken or spotted",
  "Managers area",
  "Wages + COGS",
  "Oliver's GM desk",
  "Functions",
  "Office side (recipes, costings, invoices)",
  "Emails and alerts",
  "Something else",
] as const

export const OPEN_STATUSES: KitchenRequestStatus[] = ["ASKED", "HELD", "APPROVED"]
export const CLOSED_STATUSES: KitchenRequestStatus[] = ["DONE", "DECLINED", "WITHDRAWN"]

export const TEXT_MIN = 8
export const TEXT_MAX = 2000
export const NOTE_MAX = 600

// ----------------------------------------------------------------------
// Who
// ----------------------------------------------------------------------

/** The bits of a signed-in person these rules look at (person-auth PersonSession). */
export interface ImprovePerson {
  role: string
  last?: string
}

const lastIs = (p: ImprovePerson | null | undefined, last: string) => !!p && p.role === "OWNER" && (p.last ?? "").trim().toLowerCase() === last

/** Chloe herself: the only one who says yes or no to a held change. */
export function isChloe(p: ImprovePerson | null | undefined): boolean {
  return lastIs(p, "watts")
}

/**
 * Who may open the page, ask Claude and ask for changes: Chloe and Shawna on
 * their own sign in, the same two people person-auth mayTrustDevice lets keep
 * a phone signed in. Nobody else, whatever their role or tier.
 */
export function mayUseImprove(p: ImprovePerson | null | undefined): boolean {
  return lastIs(p, "watts") || lastIs(p, "pate")
}

// ----------------------------------------------------------------------
// Attachments
// ----------------------------------------------------------------------

/** Screenshots or a PDF on a request: up to 4, 5 MB each after the browser shrinks photos. */
export const MAX_FILES_PER_REQUEST = 4
export const MAX_FILE_BYTES = 5 * 1024 * 1024
const FILE_DATA_URL_RE = /^data:(image\/jpeg|image\/png|image\/webp|application\/pdf);base64,([A-Za-z0-9+/=]*)$/

/** Checks an attachment; returns its type and size, or the reason it can't be kept. */
export function checkRequestFile(dataUrl: string): { ok: true; mimeType: string; bytes: number } | { ok: false; error: string } {
  const m = FILE_DATA_URL_RE.exec(dataUrl)
  if (!m) return { ok: false, error: "Screenshots (PNG, JPG) or a PDF only" }
  const b64 = m[2]
  const bytes = Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0)
  if (bytes === 0) return { ok: false, error: "That file is empty" }
  if (bytes > MAX_FILE_BYTES) return { ok: false, error: "That file is over 5 MB. Crop the screenshot or save a smaller PDF" }
  if (m[1] === "application/pdf" && !b64.startsWith("JVBER")) return { ok: false, error: "That doesn't look like a PDF" }
  return { ok: true, mimeType: m[1], bytes }
}

/** "Screenshot 1.jpg": a safe, short file name for the download. */
export function requestFileName(name: string, mimeType: string, index: number): string {
  const ext = mimeType === "application/pdf" ? "pdf" : mimeType === "image/jpeg" ? "jpg" : mimeType.split("/")[1]
  const base = name.replace(/\.[A-Za-z0-9]+$/, "").replace(/[^\w .,()&-]+/g, "").replace(/\s+/g, " ").trim().slice(0, 60)
  return `${base || `Screenshot ${index + 1}`}.${ext}`
}

// ----------------------------------------------------------------------
// Moves
// ----------------------------------------------------------------------

export interface KitchenRequestLike {
  id: string
  requestedById: string
  requestedByName: string
  status: KitchenRequestStatus
  claudeNote: string | null
  decidedByName: string | null
  decisionNote: string | null
}

const first = (name: string) => name.trim().split(/\s+/)[0] || name

/** Moves Claude's run may make. A note on ASKED is a question back. */
export function claudeMayMove(from: KitchenRequestStatus, to: KitchenRequestStatus): boolean {
  if (to === "DONE") return from === "ASKED" || from === "APPROVED"
  if (to === "HELD") return from === "ASKED" || from === "HELD"
  if (to === "ASKED") return from === "ASKED"
  return false
}

/** Only Chloe says yes or no, while it is open and not yet approved. */
export function canDecide(r: KitchenRequestLike, viewerIsChloe: boolean): boolean {
  return viewerIsChloe && (r.status === "ASKED" || r.status === "HELD")
}

/** Only the asker takes one back, while it is still open. */
export function canWithdraw(r: KitchenRequestLike, viewerId: string): boolean {
  return r.requestedById === viewerId && OPEN_STATUSES.includes(r.status)
}

/** The asker can add to it until Claude has built it or it was approved as written. */
export function canAddNote(r: KitchenRequestLike, viewerId: string): boolean {
  return r.requestedById === viewerId && (r.status === "ASKED" || r.status === "HELD")
}

/** A built change can be replied to: the reply goes in as a new request that quotes the old one. */
export function canFollowUp(r: KitchenRequestLike): boolean {
  return r.status === "DONE"
}

/** Longest stretch of the earlier ask quoted in a follow-up. */
export const FOLLOW_UP_QUOTE_MAX = 300

/** "Follow-up to Fri 31 Oct: "old ask" Claude said: ...\n\nthe reply", so Claude sees what came before. */
export function followUpText(prev: { text: string; claudeNote: string | null }, reply: string, dateLabel: string): string {
  const old = prev.text.trim().replace(/\s+/g, " ")
  const quoted = old.length > FOLLOW_UP_QUOTE_MAX ? `${old.slice(0, FOLLOW_UP_QUOTE_MAX).trimEnd()}...` : old
  const said = prev.claudeNote?.trim() ? ` Claude said: ${prev.claudeNote.trim()}` : ""
  return `Follow-up to ${dateLabel}: "${quoted}"${said}\n\n${reply.trim()}`
}

/** "text\n\nAdded Tue 4 Nov: more words" so Claude sees the whole ask in one place. */
export function appendNote(text: string, note: string, dateLabel: string): string {
  return `${text.trimEnd()}\n\nAdded ${dateLabel}: ${note.trim()}`
}

/** The one line under a request that says where it is. */
export function statusLine(r: KitchenRequestLike, viewerIsChloe: boolean): string {
  const who = r.decidedByName ? first(r.decidedByName) : "Chloe"
  const quote = r.decisionNote ? ` "${r.decisionNote}"` : ""
  switch (r.status) {
    case "ASKED":
      return r.claudeNote ? `Claude asked: ${r.claudeNote}` : "Waiting for Claude. It checks every 15 minutes, 7am to 7pm."
    case "HELD":
      return viewerIsChloe ? `Needs your yes or no. ${r.claudeNote ?? ""}`.trim() : `Waiting for Chloe's yes or no. ${r.claudeNote ?? ""}`.trim()
    case "APPROVED":
      return `Approved by ${who}.${quote} Building on the next run.`
    case "DONE":
      return r.claudeNote ? `Live. ${r.claudeNote}` : "Live."
    case "DECLINED":
      return `Not going ahead, ${who}.${quote}`.trim()
    case "WITHDRAWN":
      return `Withdrawn by ${first(r.requestedByName)}.`
  }
}

/** "2 need your yes or no" on the Managers tile, or "" when nothing waits on her. */
export function heldBadge(held: number): string {
  if (held <= 0) return ""
  return `${held} need${held === 1 ? "s" : ""} your yes or no`
}

/** The builder run's bearer check, in constant time. No secret set means nobody gets in. */
export function bearerMatches(header: string | null | undefined, secret: string | null | undefined): boolean {
  if (!secret || !header) return false
  const want = `Bearer ${secret}`
  if (header.length !== want.length) return false
  let diff = 0
  for (let i = 0; i < want.length; i++) diff |= header.charCodeAt(i) ^ want.charCodeAt(i)
  return diff === 0
}

/** The PATCH body from the builder run, cleaned: what to move to and the note, or why not. */
export function checkClaudeUpdate(
  row: { status: KitchenRequestStatus; claudeNote: string | null },
  body: { status?: unknown; claudeNote?: unknown },
): { ok: true; to: KitchenRequestStatus; note: string | null } | { ok: false; status: number; error: string } {
  const all: KitchenRequestStatus[] = ["ASKED", "HELD", "APPROVED", "DECLINED", "DONE", "WITHDRAWN"]
  const to = (body.status ?? row.status) as KitchenRequestStatus
  if (!all.includes(to)) return { ok: false, status: 400, error: `status must be one of ${all.join(", ")}` }
  if (!claudeMayMove(row.status, to)) return { ok: false, status: 409, error: `Claude may not move ${row.status} to ${to}` }
  const note = body.claudeNote === undefined ? row.claudeNote : typeof body.claudeNote === "string" ? body.claudeNote.trim().slice(0, NOTE_MAX) || null : null
  if (to === "HELD" && !note) return { ok: false, status: 400, error: "Say why it is held (claudeNote)" }
  if (/[—–]/.test(note ?? "")) return { ok: false, status: 400, error: "No em dashes or en dashes" }
  return { ok: true, to, note }
}
