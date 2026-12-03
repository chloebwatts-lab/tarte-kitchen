/**
 * "Ask Claude" in the Managers area (Shawna, 3 Dec 2026, copied from Tarte
 * Shifts' Improve Shifts): rules with no database or network, so they are
 * tested on their own.
 *
 * Chloe or Shawna asks how Tarte Kitchen works or why something looks the
 * way it does. Claude answers live from the app's own code (search_code,
 * read_file, list_files over the deployed source) and one read-only SQL
 * look at the data at a time (query_database). When the answer is that the
 * app needs changing, Claude drafts the change and she sends it with one
 * tap; it becomes an ordinary change request for the 15-minute builder.
 * Claude here changes nothing: no data, no code, no Xero.
 */

export const ASK_MODEL = "claude-opus-5-5"

export const QUESTION_MIN = 3
export const QUESTION_MAX = 2000
/// Screenshots on one question. The browser shrinks each to a 1600px JPEG.
export const MAX_IMAGES = 2
export const MAX_IMAGE_BYTES = 2_000_000
/// A conversation keeps going until it is this long, then a fresh one starts.
export const MAX_TURNS_PER_THREAD = 12
export const MAX_THREAD_BYTES = 2_500_000
/// Runaway guard, per person per Brisbane day.
export const DAILY_QUESTION_CAP = 60
/// Tool rounds before Claude is told to answer with what it has.
export const MAX_TOOL_ROUNDS = 14

const BRISBANE = "Australia/Brisbane"
const STAMP = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: BRISBANE })
const DAY_KEY = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: BRISBANE })

/** "2026-12-03", the Brisbane day, for the daily cap. */
export const brisbaneDay = (d: Date) => DAY_KEY.format(d)

/// Every question Claude sees starts with this line, so a stored
/// conversation can tell an owner's question from a tool result.
const ASKED_RE = /^\[(.+?) asked on (.+?), Brisbane time\]\n\n/

/** The question as Claude sees it: who asked and when, then their words. */
export function questionText(askedByName: string, at: Date, question: string): string {
  const when = STAMP.format(at).replace(/^(\w{3}),/, "$1").replace(/\s?(am|pm)$/i, (m) => m.trim().toLowerCase())
  return `[${askedByName} asked on ${when}, Brisbane time]\n\n${question.trim()}`
}

/** Her own words back out of a stored question, or null when the text is not a question. */
export function questionFrom(text: string): string | null {
  const m = ASKED_RE.exec(text)
  return m ? text.slice(m[0].length) : null
}

/** "Why does the prep list show 3 trays of..." for the list of past questions. */
export function threadTitle(question: string): string {
  const one = question.trim().replace(/\s+/g, " ")
  return one.length > 90 ? `${one.slice(0, 87).trimEnd()}...` : one
}

/** Plain checks on what the browser sent. Returns the cleaned question or the reason in plain words. */
export function checkQuestion(input: unknown): { ok: true; question: string } | { ok: false; error: string } {
  const q = typeof input === "string" ? input.trim() : ""
  if (q.length < QUESTION_MIN) return { ok: false, error: "Type the question first" }
  if (q.length > QUESTION_MAX) return { ok: false, error: `Keep it under ${QUESTION_MAX} characters, or ask it in two parts` }
  return { ok: true, question: q }
}

const IMAGE_RE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/

/** A screenshot on a question: its type and base64, or why it can't be used. */
export function checkImage(dataUrl: unknown): { ok: true; mediaType: "image/jpeg" | "image/png" | "image/webp"; data: string } | { ok: false; error: string } {
  const m = typeof dataUrl === "string" ? IMAGE_RE.exec(dataUrl) : null
  if (!m) return { ok: false, error: "Screenshots (PNG or JPG) only on a question" }
  if (m[2].length > (MAX_IMAGE_BYTES * 4) / 3) return { ok: false, error: "That screenshot is too big. Crop it and try again" }
  return { ok: true, mediaType: m[1] as "image/jpeg" | "image/png" | "image/webp", data: m[2] }
}

/** Whether a conversation can take another question, or why a new one has to start. */
export function canContinue(turns: number, bytes: number): { ok: true } | { ok: false; error: string } {
  if (turns >= MAX_TURNS_PER_THREAD || bytes >= MAX_THREAD_BYTES) return { ok: false, error: "This conversation is full. Tap New question to start a fresh one" }
  return { ok: true }
}

// ----------------------------------------------------------------------
// Status lines while Claude works
// ----------------------------------------------------------------------

/// Parts of the app, by the folder or file a path sits in, in the owners' words.
const AREAS: [RegExp, string][] = [
  [/claude-ask|improve|change-request/i, "Ask Claude"],
  [/checklist|cooling|inspection|haccp/i, "checklists and logs"],
  [/wastage|\/log\b/i, "the wastage log"],
  [/restock|prep|stock|par-?level|dept-par/i, "prep and stock"],
  [/order|supplier|where-to-order|preferred/i, "ordering and suppliers"],
  [/invoice|price|xero/i, "invoices and prices"],
  [/pastry|cake|high-tea/i, "pastry and cakes"],
  [/labour|wage|numbers|spend|cogs/i, "wages and COGS"],
  [/sales|square|lightspeed|uber/i, "sales"],
  [/gm\/|gm-|\/gm\b/i, "Oliver's GM desk"],
  [/review|gbp|seo/i, "reviews"],
  [/digest|email|mail|cron|push|alert/i, "emails and alerts"],
  [/dish|recipe|ingredient|menu|portion|serves|allergen/i, "recipes and costings"],
  [/maintenance|fix|printer|services/i, "maintenance"],
  [/commitment|meeting|agenda|lineup|board|jobs|accountability/i, "the managers' boards"],
  [/auth|login|access|confidential|deed|quiet|tier/i, "logins and access"],
  [/schema\.prisma/i, "how the data is stored"],
  [/CHANGELOG/i, "the list of recent changes"],
  [/docs\/|AGENTS/i, "the app's notes"],
]

export function areaOf(path: string): string {
  for (const [re, words] of AREAS) if (re.test(path)) return words
  return "the app"
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 3).trimEnd()}...` : s)

/** The one line shown while a tool runs: "Reading how prep and stock works". */
export function toolStatus(name: string, input: unknown): string {
  const i = (input && typeof input === "object" ? input : {}) as Record<string, unknown>
  const str = (k: string) => (typeof i[k] === "string" ? (i[k] as string) : "")
  switch (name) {
    case "search_code":
      return str("pattern") ? `Searching the app for "${clip(str("pattern"), 40)}"` : "Searching the app"
    case "read_file":
      return `Reading how ${areaOf(str("path"))} works`
    case "list_files":
      return "Looking through the app"
    case "query_database":
      return "Checking the live data"
    case "draft_change_request":
      return "Writing up the change"
    default:
      return "Working on it"
  }
}

// ----------------------------------------------------------------------
// Reading a stored conversation back out
// ----------------------------------------------------------------------

/** A change Claude drafted for her to send. */
export interface AskDraft {
  screen: string | null
  text: string
}

/** One question and its answer, as the page shows it. */
export interface AskTurn {
  question: string
  images: number
  answer: string
  draft: AskDraft | null
}

type Block = { type?: string; text?: unknown; name?: unknown; input?: unknown }
type Msg = { role?: string; content?: unknown }

const blocks = (m: Msg): Block[] => (Array.isArray(m.content) ? (m.content as Block[]) : typeof m.content === "string" ? [{ type: "text", text: m.content }] : [])

/** The draft in a draft_change_request call, cleaned up, or null. */
export function draftFrom(input: unknown, screens: readonly string[]): AskDraft | null {
  const i = (input && typeof input === "object" ? input : {}) as Record<string, unknown>
  const text = typeof i.text === "string" ? i.text.trim() : ""
  if (text.length < 8) return null
  const screen = typeof i.screen === "string" && screens.includes(i.screen) ? i.screen : null
  return { screen, text: text.slice(0, QUESTION_MAX) }
}

/**
 * Questions and answers out of the stored Claude conversation. A turn's
 * answer is the text of the assistant messages after its question (the last
 * one is the real answer; earlier ones are notes made between tool calls).
 */
export function turnsFrom(messages: unknown, screens: readonly string[]): AskTurn[] {
  if (!Array.isArray(messages)) return []
  const turns: AskTurn[] = []
  for (const m of messages as Msg[]) {
    if (m.role === "user") {
      const bs = blocks(m)
      const first = bs.find((b) => b.type === "text" && typeof b.text === "string")
      const q = first ? questionFrom(first.text as string) : null
      if (q !== null) turns.push({ question: q, images: bs.filter((b) => b.type === "image").length, answer: "", draft: null })
      continue
    }
    const t = turns[turns.length - 1]
    if (!t || m.role !== "assistant") continue
    const text = blocks(m).filter((b) => b.type === "text" && typeof b.text === "string").map((b) => (b.text as string).trim()).filter(Boolean).join("\n\n")
    if (text) t.answer = text
    for (const b of blocks(m)) if (b.type === "tool_use" && b.name === "draft_change_request") t.draft = draftFrom(b.input, screens) ?? t.draft
  }
  return turns
}

/** The conversation in plain words for the builder run: who asked what, what Claude said. */
export function transcriptFor(turns: AskTurn[], askedByName: string): string {
  const first = askedByName.split(" ")[0]
  return turns
    .map((t) => `${first}: ${t.question}${t.images ? ` (${t.images} screenshot${t.images > 1 ? "s" : ""})` : ""}\nClaude: ${t.answer || "(no answer)"}`)
    .join("\n\n")
}
