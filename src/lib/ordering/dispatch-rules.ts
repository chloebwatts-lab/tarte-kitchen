/**
 * The pure half of one-stop ordering (dispatch.ts): the delivery sites, the
 * sending switch's stored value, email-supplier settings, which account a
 * section's lines go on, and merging section lines into one order. No
 * database, so it is tested.
 */
import type { OrderDept, Prisma, Venue } from "@/generated/prisma/client"
import { emailOrderTarget } from "./channels"
import { nextDelivery, parseHm, QLD_PUBLIC_HOLIDAYS, soonestDelivery, type Delivery, type SendMode, type SupplierSchedule } from "./schedule"

/** Where each venue takes deliveries. A venue missing here is never auto-sent. */
export const ORDER_SITES: Partial<Record<Venue, { name: string; address: string }>> = {
  BEACH_HOUSE: { name: "Tarte Beach House", address: "2-4 Thrower Drive, Currumbin QLD 4223" },
  BURLEIGH: { name: "Tarte Bakery", address: "2 West Street, Burleigh Heads QLD 4220" },
}

/**
 * The supplier email switch (AppSetting supplierOrderSending):
 *  - off:   nothing is raised or sent; every run is a dry run.
 *  - trial: everything runs for real (orders raised, lines claimed, retries,
 *           alerts) but every email goes to our own mailbox, never to a
 *           supplier. The chef still places each order the usual way.
 *  - live:  suppliers are emailed.
 * `live` is true only for live; `active` for trial and live.
 */
export type SendingMode = "off" | "trial" | "live"

export function parseSending(value: string | null | undefined): { mode: SendingMode; live: boolean; active: boolean; since: Date | null } {
  const off = { mode: "off" as const, live: false, active: false, since: null }
  // Only the exact value the switch writes counts: anything hand-typed or cut short is off.
  const m = /^(live|trial):(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z)$/.exec(value ?? "")
  if (!m) return off
  const since = new Date(m[2])
  if (Number.isNaN(since.getTime())) return off
  const mode = m[1] as "live" | "trial"
  return { mode, live: mode === "live", active: true, since }
}

/** The account and name a section's lines go to the supplier under. */
export interface Outlet {
  account: string | null
  /** What the supplier calls it: "Tarte Bakery - Currumbin". */
  name: string
}

export interface EmailSupplierVenue {
  account: string | null
  /** The supplier's name for this venue's main account; our own venue name when not set. */
  name: string
  schedule: SupplierSchedule
  /** Departments that order on their own account (Jensens: Pastry is the bakery account). */
  depts: Partial<Record<OrderDept, Outlet>>
}

export interface EmailSupplier {
  id: string
  name: string
  to: string
  cc: string | null
  orderNote: string | null
  sendMode: SendMode
  /**
   * Cut-off and delivery days confirmed with the supplier. The app never
   * emails an unconfirmed supplier on its own: a wrong guess at a cut-off is
   * an order that looks sent and does not arrive.
   */
  confirmed: boolean
  /** Only sections approved after this are emailed. */
  confirmedAt: Date | null
  venues: Partial<Record<Venue, EmailSupplierVenue>>
}

type DeptCfg = { account?: string | null; name?: string | null }
type VenueCfg = { account?: string | null; name?: string | null; deliveryDays?: number[]; depts?: Record<string, DeptCfg> }

const DEPTS: readonly OrderDept[] = ["KITCHEN", "PASTRY", "COFFEE_BAR", "FRONT_OF_HOUSE"]
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * Days nobody delivers or reads the order email: Queensland public holidays
 * plus the supplier's own closures. "+yyyy-mm-dd" in the supplier's list
 * means it DOES deliver on that public holiday.
 */
export function closedDatesFor(own: readonly string[] | null | undefined, holidays: readonly string[] = QLD_PUBLIC_HOLIDAYS): string[] {
  const list = (own ?? []).map((d) => d.trim()).filter(Boolean)
  const open = new Set(list.filter((d) => d.startsWith("+")).map((d) => d.slice(1)))
  const closed = new Set<string>(holidays.filter((d) => !open.has(d)))
  for (const d of list) if (DATE_RE.test(d)) closed.add(d)
  return [...closed].sort()
}

const isWeekday = (d: unknown): d is number => Number.isInteger(d) && (d as number) >= 1 && (d as number) <= 7
const weekdays = (v: unknown): number[] => (Array.isArray(v) ? v.filter(isWeekday) : [])

/**
 * Why the app must not email this supplier by itself, or null when its
 * settings can be relied on. A supplier is only "confirmed" with a cut-off
 * the app can read, a batch time that falls before it, and delivery days it
 * understands: a mistyped setting keeps it "place it yourself", it never
 * turns into "delivers any day, no cut-off".
 */
export function scheduleProblem(row: { orderCutoff: string | null; orderSendMode: string | null; orderBatchAt: string | null; orderVenues: unknown }): string | null {
  const cutoff = parseHm(row.orderCutoff)
  if (cutoff == null) return "It has no email cut-off time"
  // A send mode nobody can read (a typo, the wrong case) must not quietly become "email on approval".
  if (row.orderSendMode != null && row.orderSendMode !== "BATCH" && row.orderSendMode !== "ON_APPROVE") return "Its send mode is not one the app knows"
  if (row.orderSendMode === "BATCH") {
    const batch = parseHm(row.orderBatchAt)
    if (batch == null) return "Its once-a-day send has no time"
    if (batch >= cutoff) return "Its send time is not before its cut-off"
  }
  const cfg = row.orderVenues
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return "It has no venue set up"
  const sites = Object.entries(cfg as Record<string, unknown>).filter(([v]) => ORDER_SITES[v as Venue])
  if (sites.length === 0) return "It has no venue set up"
  for (const [, c] of sites) {
    if (!c || typeof c !== "object" || Array.isArray(c)) return "A venue's settings cannot be read"
    const days = (c as VenueCfg).deliveryDays as unknown
    if (days !== undefined && days !== null && (!Array.isArray(days) || !days.every(isWeekday))) return "A venue's delivery days cannot be read"
  }
  return null
}
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null)

export function emailSupplierFrom(row: {
  id: string
  name: string
  orderChannel: string | null
  orderEmail: string | null
  orderCc: string | null
  orderNote: string | null
  orderCutoff: string | null
  cutoffSameDay: boolean
  orderSendMode: string | null
  orderBatchAt: string | null
  orderVenues: Prisma.JsonValue | null
  orderConfirmedAt?: Date | null
  orderDeskDays?: number[] | null
  orderClosedDates?: string[] | null
}): EmailSupplier | null {
  const to = emailOrderTarget(row)
  if (!to) return null
  const sendMode: SendMode = row.orderSendMode === "BATCH" ? "BATCH" : "ON_APPROVE"
  const closedDates = closedDatesFor(row.orderClosedDates)
  const deskDays = weekdays(row.orderDeskDays)
  const venues: EmailSupplier["venues"] = {}
  const cfg = (row.orderVenues && typeof row.orderVenues === "object" && !Array.isArray(row.orderVenues) ? row.orderVenues : {}) as Record<string, VenueCfg>
  for (const [v, c] of Object.entries(cfg)) {
    const site = ORDER_SITES[v as Venue]
    if (!site) continue
    const depts: EmailSupplierVenue["depts"] = {}
    for (const d of DEPTS) {
      const dc = c?.depts?.[d]
      if (!dc || typeof dc !== "object") continue
      depts[d] = { account: text(dc.account), name: text(dc.name) ?? site.name }
    }
    venues[v as Venue] = {
      account: text(c?.account),
      name: text(c?.name) ?? site.name,
      schedule: { cutoff: row.orderCutoff, cutoffSameDay: row.cutoffSameDay, sendMode, batchAt: row.orderBatchAt, deliveryDays: weekdays(c?.deliveryDays), deskDays, closedDates },
      depts,
    }
  }
  return { id: row.id, name: row.name, to, cc: text(row.orderCc), orderNote: row.orderNote, sendMode, confirmed: row.orderConfirmedAt != null && scheduleProblem(row) == null, confirmedAt: row.orderConfirmedAt ?? null, venues }
}

/** The account a department's lines go on at this venue. */
export function outletFor(cfg: EmailSupplierVenue, dept: OrderDept): Outlet {
  return cfg.depts[dept] ?? { account: cfg.account, name: cfg.name }
}

export const outletKey = (o: Outlet): string => `${o.account ?? ""}|${o.name}`

export interface PendingLine {
  id: string
  dept: OrderDept
  quantity: number
  note: string | null
  approvedItemId: string
  /** When a person approved the section this line is on. */
  approvedAt: Date | null
  /** The delivery date a person accepted after being told the email cut-off had passed. */
  lateOkFor: string | null
  item: { name: string; packSize: string | null; packPrice: number; supplierCode: string | null; ingredientId: string | null }
}

/** One group of lines per supplier account: Jensens' bakery and cafe each get their own order. */
export function groupByOutlet(cfg: EmailSupplierVenue, lines: PendingLine[]): Array<{ outlet: Outlet; lines: PendingLine[] }> {
  const by = new Map<string, { outlet: Outlet; lines: PendingLine[] }>()
  for (const l of lines) {
    const outlet = outletFor(cfg, l.dept)
    const key = outletKey(outlet)
    const g = by.get(key) ?? { outlet, lines: [] }
    g.lines.push(l)
    by.set(key, g)
  }
  return [...by.values()]
}

/** One order line per item, quantities from every section added up. */
export function mergeLines(lines: PendingLine[]): Array<PendingLine["item"] & { approvedItemId: string; quantity: number; note: string | null }> {
  const by = new Map<string, PendingLine["item"] & { approvedItemId: string; quantity: number; notes: string[] }>()
  for (const l of lines) {
    const cur = by.get(l.approvedItemId) ?? { ...l.item, approvedItemId: l.approvedItemId, quantity: 0, notes: [] }
    cur.quantity += l.quantity
    if (l.note?.trim()) cur.notes.push(l.note.trim())
    by.set(l.approvedItemId, cur)
  }
  return [...by.values()]
    .map(({ notes, ...rest }) => ({ ...rest, quantity: Math.round(rest.quantity * 100) / 100, note: notes.length ? notes.join("; ") : null }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** A line the app must not send without a person deciding: the day it was wanted cannot be reached by email. */
export interface HeldLine<T> {
  line: T
  /**
   * late: approved after the email cut-off for the delivery it was wanted on.
   * missed: approved in time, but nothing went before the cut-off (the run
   * was down, or the email failed until it was too late).
   */
  why: "late" | "missed"
  /** The delivery it was wanted for. */
  wanted: string
}

export interface PendingSort<T> {
  /** The delivery an email can still reach. */
  delivery: Delivery
  /** Good to go for `delivery`. */
  ready: T[]
  /** BATCH, before its time: `ready` waits for delivery.sendAt. */
  waiting: boolean
  /** An order has already been emailed for `delivery`: this one adds to it. */
  extra: boolean
  held: Array<HeldLine<T>>
}

/**
 * Sort a supplier's approved, unsent lines at a venue into what goes now,
 * what waits for the batch, and what a person has to decide.
 *
 * The rule that keeps stock coming: the app never quietly moves a line to a
 * later delivery. A line approved after the cut-off for the next delivery,
 * or one that should have gone and did not, is HELD and shown in red until
 * someone picks "email it for <the later day>" (lateOkFor) or places it
 * another way.
 */
export function sortPending<T extends { approvedAt: Date | null; lateOkFor: string | null }>(
  s: SupplierSchedule,
  lines: T[],
  now: Date,
  sentFor: ReadonlySet<string>
): PendingSort<T> {
  const delivery = nextDelivery(s, now)
  const ready: T[] = []
  const held: Array<HeldLine<T>> = []
  for (const line of lines) {
    if (line.lateOkFor) {
      if (line.lateOkFor >= delivery.date) ready.push(line)
      else held.push({ line, why: "missed", wanted: line.lateOkFor })
      continue
    }
    const at = line.approvedAt ?? now
    const promised = nextDelivery(s, at).date
    const soonest = soonestDelivery(s, at)
    if (promised > soonest) held.push({ line, why: "late", wanted: soonest })
    else if (promised < delivery.date) held.push({ line, why: "missed", wanted: promised })
    else ready.push(line)
  }
  const waiting = s.sendMode === "BATCH" && delivery.sendAt != null && now.getTime() < delivery.sendAt.getTime()
  return { delivery, ready, waiting, extra: sentFor.has(delivery.date), held }
}

/** Where a trial run's emails go instead of the supplier: our own mailbox. */
export function trialRecipient(env: Record<string, string | undefined> = process.env): string {
  return env.SUPPLIER_ORDER_TRIAL_TO?.trim() || "accounts@tarte.com.au"
}

/** A short reference printed on the order email: "TK-7F3K9Q". Lets a retry find the email in Sent, and a supplier quote it. */
export function orderRef(orderId: string): string {
  return `TK-${orderId.replace(/[^a-zA-Z0-9]/g, "").slice(-6).toUpperCase()}`
}

/** Our own Message-ID for an order's email, so a retry can check Gmail's Sent before sending again. */
export function orderMessageId(orderId: string, attempt: number): string {
  return `<order-${orderId.replace(/[^a-zA-Z0-9]/g, "")}-${attempt}@kitchen.tarte.com.au>`
}

/**
 * After a failed try: could Gmail have taken the email anyway? Only a plain
 * refusal (a 4xx answer, no mailbox connected, our own checks) is a clean
 * no. A timeout, a dropped line or a server error is in doubt, and nobody
 * sends again until Sent has had time to show it.
 */
export function sendInDoubt(error: string | null | undefined): boolean {
  const e = (error ?? "").trim()
  if (!e) return false
  // A later, plain failure on an order whose earlier try may have gone: the doubt stands until Sent has been read.
  if (e.includes(DOUBT_MARK)) return true
  if (/^Gmail send failed \(4\d\d\)/.test(e)) return false
  if (/^(No Gmail connection|Could not check Sent|The order has no email on it|Supplier emails (are|were) switched off)/.test(e)) return false
  if (/bench stand-in/.test(e)) return false
  return true
}

/** Added to a later failure's text when an earlier try may have gone, so the doubt is not lost. */
export const DOUBT_MARK = "an earlier try may have gone"

/**
 * Could the supplier already have this order's email even though it is not
 * marked as gone? True when a try was made and the last word on it is not
 * a plain refusal (a timeout, a dropped line, or no word at all). Sent is
 * read before such an order is handed back or ordered another way.
 */
export function mayHaveGone(o: { emailAttempts: number; emailError: string | null }): boolean {
  if (o.emailAttempts <= 0) return false
  return !(o.emailError ?? "").trim() || sendInDoubt(o.emailError)
}

/**
 * How long one try can be in the air. The Gmail send gives up at 45 seconds
 * and each look in Sent at 15, so four minutes is well past the slowest
 * try: until then nothing else may send, cancel or hand back the order.
 */
export const IN_FLIGHT_MS = 4 * 60_000
/** After a try that may have gone (a timeout, a dropped line), wait this long for it to show in Sent before anyone acts on the order. */
export const IN_DOUBT_MS = 2 * 60_000

/**
 * Could a try at this order's email still be landing? True while a try is
 * claimed and has neither gone nor failed, and for a short while after one
 * that may have gone anyway. While it is true nothing may send the order
 * again, hand it back to the sheet, or mark it ordered another way: every
 * path asks this one question, so they cannot disagree.
 */
export function tryInAir(o: { emailTriedAt: Date | null; emailError: string | null }, now: Date): boolean {
  if (!o.emailTriedAt) return false
  const since = now.getTime() - o.emailTriedAt.getTime()
  if (!(o.emailError ?? "").trim()) return since < IN_FLIGHT_MS
  return sendInDoubt(o.emailError) && since < IN_DOUBT_MS
}

/** A bounce or an auto-reply that is not a person answering the order. */
export function classifyReply(from: string, subject: string): "bounce" | "auto" | "reply" {
  const f = from.toLowerCase()
  const s = subject.toLowerCase()
  if (/mailer-daemon|postmaster|mail delivery subsystem/.test(f)) return "bounce"
  // By subject alone only when it is not a person replying: "Re: ... delivery failed to arrive" is a reply to read.
  if (!/^\s*(re|fw|fwd)\s*:/.test(s) && /undeliver|delivery status notification|delivery (has )?failed|returned mail|address not found|message not delivered|message blocked/.test(s)) return "bounce"
  if (/^(auto(matic)?[ -]?reply|out of (the )?office|autoreply)/.test(s)) return "auto"
  return "reply"
}
