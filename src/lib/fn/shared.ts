/**
 * Functions (Shawna, 2 Dec 2026): the small pure helpers every Functions
 * screen, the import and the scan share. No database here.
 */

export const FN_PATH = "/kitchen/fn"

/** The venue colours from Shawna's mockups. */
export const VENUE_COLOURS: Record<string, string> = {
  "Tea Garden": "#6F7F52",
  "Beach House": "#2E5C6E",
  Burleigh: "#7A5C3E",
  nbi: "#C9962E",
}

export type FnVenue = "Tea Garden" | "Beach House" | "Burleigh" | ""

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

export function validDay(v: unknown): string {
  return typeof v === "string" && DAY_RE.test(v.slice(0, 10)) ? v.slice(0, 10) : ""
}

/** Brisbane day (no daylight saving), offset in days. */
export function brisbaneDay(now: Date = new Date(), offset = 0): string {
  return new Date(now.getTime() + 10 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10)
}

/** Brisbane "YYYY-MM-DDTHH:MM:SS+10:00" for logs. */
export function brisbaneIso(now: Date = new Date()): string {
  return new Date(now.getTime() + 10 * 3_600_000).toISOString().slice(0, 19) + "+10:00"
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
}

/** "Sat 5 Dec" */
export function shortDay(day: string): string {
  if (!validDay(day)) return "Date TBC"
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
}

/** "Saturday 5 December" (plus the year when it is not this year). */
export function longDay(day: string, today?: string): string {
  if (!validDay(day)) return "Date TBC"
  const d = new Date(`${day}T12:00:00Z`)
  const sameYear = !today || today.slice(0, 4) === day.slice(0, 4)
  return d.toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" })
}

/** "05/12/2026" */
export function dmy(day: string): string {
  return validDay(day) ? `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}` : ""
}

/** "09:45:00" | "9:45" | "945" -> "09:45"; anything else "". */
export function cleanTime(v: unknown): string {
  if (typeof v !== "string") return ""
  const m = v.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/)
  if (!m) return ""
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return ""
  return `${String(h).padStart(2, "0")}:${m[2]}`
}

export function minutesOf(t: string): number | null {
  const c = cleanTime(t)
  if (!c) return null
  return Number(c.slice(0, 2)) * 60 + Number(c.slice(3, 5))
}

export function hhmm(min: number): string {
  const m = ((min % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`
}

/** "09:45" -> "9:45am", "13:00" -> "1pm", "" -> "". */
export function clock(t: string): string {
  const min = minutesOf(t)
  if (min == null) return ""
  const h = Math.floor(min / 60)
  const m = min % 60
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`
}

/**
 * "11:00am", "1:00pm - 4:00pm", "10:00am-1:00pm", "3:00pm onwards", "12pm":
 * start and finish as "HH:MM", "" when not there.
 */
export function parseTimeLabel(label: unknown): { start: string; finish: string } {
  if (typeof label !== "string") return { start: "", finish: "" }
  const text = label.toLowerCase()
  const found = [...text.matchAll(/(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)/g)]
  const one = (h0: string | undefined, m0: string | undefined, ap: string | undefined) => {
    if (!h0 || !ap) return ""
    let h = Number(h0)
    const min = Number(m0 ?? "0")
    if (h < 1 || h > 12 || min > 59) return ""
    if (ap === "pm" && h !== 12) h += 12
    if (ap === "am" && h === 12) h = 0
    return hhmm(h * 60 + min)
  }
  // A finish only from a plain range ("11:00am - 2:00pm", "10am to 1pm"): "12pm (arrival from 11:30am)"
  // and "11:30am or 12:00pm (TBC)" carry a second time that is not the finish.
  const range = text.match(/(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\s*(?:-|–|to|until|till)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)/)
  if (/\bor\b|\btbc\b|\btba\b/.test(text) && !range) return { start: "", finish: "" }
  // "10 - 1pm": the only am/pm time is the finish; the start has no am or pm, so neither is trusted.
  if (!range && /\b\d{1,2}(?:[:.]\d{2})?\s*(?:-|–|to|until|till)\s*\d{1,2}(?:[:.]\d{2})?\s*(am|pm)/.test(text)) return { start: "", finish: "" }
  const first = found[0]
  return { start: first ? one(first[1], first[2], first[3]) : "", finish: range ? one(range[4], range[5], range[6]) : "" }
}

/**
 * Georgia's finish times were typed on a 12 hour clock ("02:00" for 2pm). When
 * the finish is before the start and adding 12 hours puts it after, that is
 * the likely meaning: offered as a one-tap fix, never applied silently.
 */
export function likelyPm(start: string, finish: string): string {
  const s = minutesOf(start)
  const f = minutesOf(finish)
  if (s == null || f == null || f >= s || f >= 720) return ""
  return f + 720 > s ? hhmm(f + 720) : ""
}

export function plain(v: unknown, max = 500): string {
  if (typeof v !== "string") return ""
  // House rule: no em or en dashes anywhere (Georgia's data had them: "Cake — Signature").
  return v
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/\s+[—–]\s+/g, ", ")
    .replace(/[—–]/g, "-")
    .trim()
    .slice(0, max)
}

export function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v)
  return null
}

export function money(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return ""
  return `$${n.toLocaleString("en-AU", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`
}

/** TARTE-YYYY-NNNNN anywhere in a string (file names, subjects, references). */
export const REF_RE = /TARTE-(\d{4})-(\d{5})/g

export function refsIn(text: string | null | undefined): string[] {
  if (!text) return []
  return [...new Set([...text.matchAll(REF_RE)].map((m) => `TARTE-${m[1]}-${m[2]}`))]
}

/**
 * An invoice number as people type it, as "TARTE-2026-00955": the whole thing in
 * any case, with spaces or no dashes ("tarte 2026 00955", "Tarte 202600955"), or
 * just the end of it ("955", "00955") when hello@ has sent that one. "" for
 * blank, null when it cannot be one.
 */
export function invoiceNumber(typed: string, known: readonly string[] = []): string | null {
  const t = typed.trim().toUpperCase()
  if (!t) return ""
  const full = t.match(/^#?\s*(?:TARTE)?[\s-]*(20\d{2})[\s-]*(\d{5})$/)
  if (full) return `TARTE-${full[1]}-${full[2]}`
  const short = t.match(/^#?\s*(?:TARTE[\s-]*)?(\d{1,5})$/)
  return short ? (known.filter((n) => n.endsWith(`-${short[1].padStart(5, "0")}`)).sort().pop() ?? null) : null
}

/** Which of the bookable spaces a text names, "" when none. */
export function spaceKey(text: string | null | undefined): string {
  const t = (text ?? "").toLowerCase()
  if (/hideout/.test(t)) return "The Hideout"
  if (/\btea garden\b/.test(t)) return "Tea Garden"
  if (/restaurant/.test(t)) return "The Restaurant"
  return ""
}

/**
 * The invoices of one hello@ thread that still count. Cancelling in hello@ marks
 * every invoice on the thread, so a deposit invoice newer than all the marked
 * ones was made after it: booked again, and only the invoices since then stand.
 */
export function standingInvoices<T extends { id: number; kind: string; cancelled?: boolean }>(all: readonly T[]): { list: T[]; again: boolean } {
  const off = all.filter((r) => r.cancelled)
  const again = off.length > 0 && all.some((r) => !r.cancelled && r.kind === "standard" && off.every((o) => o.id < r.id))
  return { list: again ? all.filter((r) => !r.cancelled) : [...all], again }
}

/** The inbox's own words for "the deposit is in". */
export const PAID_STATES = ["deposit_paid", "paid", "balance_invoiced"]

/** `fn_scan` row with the invoice numbers the scan found in hello@'s Sent mail (see unsentDrafts). */
export const SENT_ROW = "sent-seen"

/**
 * Newer deposit invoices on a thread that take nothing over from the booking
 * already on it, because nobody can say they were sent (30 Dec 2026: one of
 * these could take a paid booking off the venue list, or move it to its own day).
 *
 * What the inbox knows is thin: "sent" is only noted when its calendar guard had
 * to look, an invoice typed on the form always says the customer said yes, and
 * the money already in is copied onto every invoice of the thread. So, oldest
 * first, each one is held against what stands before it, never against another
 * draft. It takes over when it was seen sent, when a payment names it, when
 * nothing before it had a yes or money (there is no booking to protect), when it
 * gives the day the booking did not have, or when it says yes for the same day.
 * The rest wait until the scan finds them in Sent mail, and are on the daily check.
 */
export function unsentDrafts<T extends { id: number; kind: string; sentSeen?: boolean; paidHere?: boolean; bookingState?: string | null; editable: Record<string, unknown> | null }>(list: readonly T[]): T[] {
  const std = list.filter((r) => r.kind === "standard").sort((a, b) => a.id - b.id)
  // The one the money is for: named by the payment, else the oldest that has it, else (marked paid, no figure) the first with a yes, or the first.
  const yes = (r: T) => r.editable?.customer_confirmed === true
  const money = std.find((r) => r.paidHere) ?? std.find((r) => (num(r.editable?.amount_paid) ?? 0) > 0) ?? (std.some((r) => PAID_STATES.includes(r.bookingState ?? "")) ? (std.find(yes) ?? std[0]) : undefined)
  const out: T[] = []
  let day = ""
  let booked = false
  for (const r of std) {
    const its = validDay(r.editable?.event_date)
    if (booked && !r.sentSeen && !r.paidHere && r !== money && !(its && !day) && !(yes(r) && its === day)) {
      out.push(r)
      continue
    }
    day = its || day
    booked ||= yes(r) || r === money
  }
  return out
}

/** The function id a hello@ calendar entry always gets, so it is only ever made once. */
export function calendarFnId(eventId: string): string {
  return `fn_cal_${eventId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80)}`
}

/** Venue and space from a package, style or space text. */
export function venueOf(...texts: (string | null | undefined)[]): { venue: FnVenue; space: string } {
  const t = texts.filter(Boolean).join(" ").toLowerCase()
  if (!t) return { venue: "", space: "" }
  if (/hideout/.test(t)) return { venue: "Beach House", space: "The Hideout" }
  if (/\btea garden\b|\btg\b/.test(t)) return { venue: "Tea Garden", space: "Tea Garden" }
  if (/burleigh/.test(t)) return { venue: "Burleigh", space: "" }
  if (/restaurant|beach house|set lunch|set brunch|set menu/.test(t)) return { venue: "Beach House", space: "The Restaurant" }
  return { venue: "", space: "" }
}

/**
 * Georgia's package styles (her FUNCTION_STYLES): style_label must match the
 * ratios and the dietary guide exactly.
 */
export const FUNCTION_STYLES: { style: string; eventType: string; space: string; guide: string }[] = [
  { style: "Standard High Tea", eventType: "High Tea", space: "Tea Garden", guide: "High Tea" },
  { style: "Private Tea Garden High Tea", eventType: "High Tea", space: "Tea Garden", guide: "High Tea" },
  { style: "Whole Venue High Tea + Drinks", eventType: "High Tea", space: "Tea Garden", guide: "High Tea" },
  { style: "Whole Venue High Tea + Canapés", eventType: "Canapé + High Tea", space: "Tea Garden", guide: "High Tea" },
  { style: "Hideout High Tea", eventType: "High Tea", space: "The Hideout", guide: "High Tea" },
  { style: "Family Style Lunch", eventType: "Family Style Lunch", space: "The Hideout", guide: "Family Lunch" },
  { style: "Set Brunch", eventType: "Brunch", space: "The Restaurant", guide: "" },
  { style: "Set Lunch", eventType: "Lunch", space: "The Restaurant", guide: "" },
]

/** The style a package name on an invoice most likely is, or "" (never forced). */
export function styleFromPackage(pkg: string | null | undefined, space?: string | null): string {
  const t = `${pkg ?? ""} ${space ?? ""}`.toLowerCase()
  if (!t.trim()) return ""
  if (/whole venue|full tea garden venue/.test(t)) return /canap/.test(t) ? "Whole Venue High Tea + Canapés" : "Whole Venue High Tea + Drinks"
  if (/high tea/.test(t) && /hideout/.test(t)) return "Hideout High Tea"
  if (/private outdoor|private tea garden/.test(t)) return "Private Tea Garden High Tea"
  if (/high tea/.test(t) && /tea garden/.test(t)) return "Standard High Tea"
  if (/family|hideout.*lunch|lunch.*hideout/.test(t)) return "Family Style Lunch"
  if (/brunch/.test(t)) return "Set Brunch"
  if (/set lunch|set menu lunch|lunch menu/.test(t)) return "Set Lunch"
  if (/high tea/.test(t)) return "Hideout High Tea"
  return ""
}

export function guideStyleOf(style: string): string {
  return FUNCTION_STYLES.find((s) => s.style === style)?.guide ?? (/high tea/i.test(style) ? "High Tea" : /lunch/i.test(style) ? "Family Lunch" : "")
}

/** Name words for loose matching ("Jasmine Green Baby Shower" -> jasmine, green). */
const STOP = new Set([
  "the", "and", "for", "with", "baby", "shower", "birthday", "bday", "hideout", "high", "tea", "lunch", "set", "family", "style",
  "restaurant", "private", "function", "party", "garden", "section", "outdoor", "hire", "brunch", "engagement", "christmas",
  "a", "la", "carte", "th", "st", "nd", "rd", "tg", "learning", "leaves", "green", "menu", "celebration",
])
export function nameWords(name: string | null | undefined): string[] {
  return [...new Set((name ?? "").toLowerCase().replace(/[^a-z\s'-]/g, " ").split(/[\s'-]+/).filter((w) => w.length >= 3 && !STOP.has(w)))]
}

/** First word of a person's name, for "Gemma" vs "Emily Mills" style checks. */
export function firstWord(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0]?.toLowerCase() ?? ""
}

export function nameOverlap(a: string | null | undefined, b: string | null | undefined): number {
  const wa = nameWords(a)
  const wb = new Set(nameWords(b))
  let n = 0
  for (const w of wa) if (wb.has(w)) n++
  // "Green" is a stop word for venue names ("Green Leaves") but a real surname too.
  if (/\bgreen\b/i.test(a ?? "") && /\bgreen\b/i.test(b ?? "")) n++
  return n
}

export type StatusTag = "Paid" | "Deposit paid" | "Check" | "No invoice" | "Enquiry" | "TBC" | "Cancelled" | "Booked"

export interface TagInput {
  status: string
  date: string
  start: string
  pax: number | null
  openFlags: number
  invoices: { kind: string; status: string; amount: number }[]
}

/** The one status tag on a Coming up row (Shawna's list). */
export function statusTag(f: TagInput): StatusTag {
  if (f.status === "cancelled") return "Cancelled"
  if (f.status === "tbc") return "TBC"
  if (f.openFlags > 0) return "Check"
  if (!f.invoices.length) return "No invoice"
  if (!f.date || !f.start || !f.pax) return "TBC"
  const real = f.invoices.filter((i) => i.amount > 0 || i.status === "paid")
  if (real.length && real.every((i) => i.status === "paid") && real.some((i) => i.kind === "balance" || i.kind === "other")) return "Paid"
  if (real.some((i) => i.kind === "deposit" && i.status === "paid") || real.some((i) => i.status === "paid")) return "Deposit paid"
  return "Booked"
}

/** Stable, readable id for rows the scan or staff create. */
export function newId(prefix: string): string {
  const r = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return `${prefix}_${r}`
}

/** Gmail link to a hello@ thread (opens in the hello@ mailbox when signed in). */
export function helloThreadLink(threadId: string): string {
  return threadId && !threadId.startsWith("fn:") ? `https://mail.google.com/mail/u/?authuser=hello@tarte.com.au#all/${threadId}` : ""
}
