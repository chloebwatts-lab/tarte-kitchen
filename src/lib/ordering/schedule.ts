/**
 * When an emailed supplier order goes, and which delivery it lands on.
 * Pure, no database. All times are Brisbane (AEST, UTC+10, no daylight
 * saving).
 *
 * Each email supplier has a cut-off ("HH:MM", the day before delivery, or
 * the same day for Gold Coast Premium Foods' 9am) and ISO delivery days per
 * venue. An order made now lands on the first delivery day whose cut-off
 * has not passed.
 *
 *  - ON_APPROVE suppliers are emailed as soon as a section approves.
 *  - BATCH suppliers (Bidfood) are emailed once, at orderBatchAt, for the
 *    next delivery: Bidfood keys emailed orders until 4pm, so the app sends
 *    at 3:30pm whatever is approved. Lines approved after that batch wait
 *    for the next one; the chef can add them on Bidfood's website (open to
 *    8pm) and tap Placed.
 */

export type SendMode = "ON_APPROVE" | "BATCH"

export interface SupplierSchedule {
  /** "HH:MM" or null when we do not know it. */
  cutoff: string | null
  cutoffSameDay: boolean
  sendMode: SendMode
  /** "HH:MM", BATCH only. */
  batchAt: string | null
  /** ISO weekdays it delivers to this venue (1 = Mon). Empty = unknown, any day. */
  deliveryDays: number[]
  /**
   * ISO weekdays the supplier's order desk reads email. Empty = every day.
   * An order for Monday from a desk that shuts for the weekend has to be in
   * by Friday's cut-off, so the cut-off moves back to the last desk day.
   */
  deskDays?: number[]
  /** yyyy-mm-dd dates with no delivery and nobody on the desk: closures and public holidays. */
  closedDates?: string[]
}

/**
 * Queensland public holidays (Gold Coast). No supplier is assumed to deliver
 * or read its order email on one: the app picks the next open day and the
 * order sheet says why. A supplier that does deliver on one is listed as
 * "+yyyy-mm-dd" in its closed dates (dispatch-rules.ts). Add each new year.
 */
export const QLD_PUBLIC_HOLIDAYS: readonly string[] = [
  "2026-12-25",
  "2026-12-26",
  "2026-12-28",
  "2027-01-01",
  "2027-01-26",
  "2027-03-26",
  "2027-03-27",
  "2027-03-28",
  "2027-03-29",
  "2027-04-26",
  "2027-05-03",
  "2027-10-04",
  // Christmas 2027 falls on a weekend: Sat 25 and Sun 26 Dec plus the
  // added Mon 27 and Tue 28 (qld.gov.au, Holidays Act 1983)
  "2027-12-25",
  "2027-12-26",
  "2027-12-27",
  "2027-12-28",
]

const OFFSET_MS = 10 * 3_600_000
const DAY_MS = 86_400_000

export function parseHm(s: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((s ?? "").trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  return h * 60 + min
}

/** Brisbane calendar date (yyyy-mm-dd) and minutes past midnight of an instant. */
export function aestParts(now: Date): { date: string; minutes: number } {
  const t = new Date(now.getTime() + OFFSET_MS)
  return { date: t.toISOString().slice(0, 10), minutes: t.getUTCHours() * 60 + t.getUTCMinutes() }
}

export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10)
}

/** ISO weekday of a yyyy-mm-dd date, 1 = Mon ... 7 = Sun. */
export function isoWeekday(date: string): number {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay()
  return d === 0 ? 7 : d
}

/** The instant of a Brisbane wall-clock time. */
export function aestInstant(date: string, minutes: number): Date {
  return new Date(Date.parse(`${date}T00:00:00Z`) + minutes * 60_000 - OFFSET_MS)
}

export interface Delivery {
  /** yyyy-mm-dd, Brisbane. */
  date: string
  /** The Brisbane day the order has to be in by. */
  cutoffDay: string
  /** When the supplier stops taking email orders for it; null = not known. */
  cutoffAt: Date | null
  /** BATCH: when the app emails it. Null for ON_APPROVE. */
  sendAt: Date | null
}

/** The day an order for `date` has to be in: the day before (or the day itself), moved back to the last day somebody is on the supplier's order desk. */
function cutoffDayFor(s: SupplierSchedule, date: string): string {
  const closed = new Set(s.closedDates ?? [])
  const desk = s.deskDays ?? []
  let day = s.cutoffSameDay ? date : addDays(date, -1)
  for (let i = 0; i < 14 && ((desk.length > 0 && !desk.includes(isoWeekday(day))) || closed.has(day)); i++) day = addDays(day, -1)
  return day
}

/** The cut-off and batch time for one delivery date, whether or not they have passed. */
export function deliveryOn(s: SupplierSchedule, date: string): Delivery {
  const cutoffMin = parseHm(s.cutoff)
  const batchMin = s.sendMode === "BATCH" ? parseHm(s.batchAt) : null
  const cutoffDay = cutoffDayFor(s, date)
  return {
    date,
    cutoffDay,
    cutoffAt: cutoffMin == null ? null : aestInstant(cutoffDay, cutoffMin),
    sendAt: batchMin == null ? null : aestInstant(cutoffDay, batchMin),
  }
}

/** When an emailed order for this delivery stops being any use: the cut-off, or the end of its cut-off day when no time is on file. */
export function closesAt(d: Delivery): Date {
  return d.cutoffAt ?? aestInstant(addDays(d.cutoffDay, 1), 0)
}

/** The first delivery whose cut-off is still ahead of `now`, searching from `from` (Brisbane date). */
export function deliveryFrom(s: SupplierSchedule, now: Date, from: string): Delivery {
  const closed = new Set(s.closedDates ?? [])
  const { date: today } = aestParts(now)
  for (let k = 0; k < 35; k++) {
    const date = addDays(from, k)
    if (s.deliveryDays.length > 0 && !s.deliveryDays.includes(isoWeekday(date))) continue
    if (closed.has(date)) continue
    const d = deliveryOn(s, date)
    if (d.cutoffAt && now.getTime() >= d.cutoffAt.getTime()) continue
    // No cut-off time on file: the desk day itself must not be behind us.
    if (!d.cutoffAt && d.cutoffDay < today) continue
    return d
  }
  return deliveryOn(s, addDays(from, 1))
}

/**
 * The delivery a chef ordering now is counting on: the first day the
 * supplier delivers from tomorrow, whether or not an email can still make
 * it. When this is earlier than nextDelivery(), the email cut-off for it has
 * passed and the chef has to get that order in another way.
 *
 * A same-day supplier (order by 9am for today) counts today only while
 * today's own cut-off is still ahead. Once it has gone nobody ordering that
 * evening expects it today, so the day to hold them to is the next one.
 */
export function soonestDelivery(s: SupplierSchedule, now: Date): string {
  const { date: today } = aestParts(now)
  const closed = new Set(s.closedDates ?? [])
  const delivers = (date: string) => (s.deliveryDays.length === 0 || s.deliveryDays.includes(isoWeekday(date))) && !closed.has(date)
  if (s.cutoffSameDay && delivers(today)) {
    const d = deliveryOn(s, today)
    if (d.cutoffDay === today && (!d.cutoffAt || now.getTime() < d.cutoffAt.getTime())) return today
  }
  const from = addDays(today, 1)
  for (let k = 0; k < 35; k++) {
    const date = addDays(from, k)
    if (delivers(date)) return date
  }
  return from
}

/** The delivery an order made now goes on: today at the earliest for a same-day cut-off, else tomorrow. */
export function nextDelivery(s: SupplierSchedule, now: Date): Delivery {
  const { date: today } = aestParts(now)
  return deliveryFrom(s, now, s.cutoffSameDay ? today : addDays(today, 1))
}

export type BatchState =
  /** Before the batch time: it goes at sendAt. */
  | { state: "waiting"; delivery: Delivery }
  /** In the window: send now. `extra` = an order has already gone for this delivery and this adds to it. */
  | { state: "send"; delivery: Delivery; extra: boolean }

/**
 * Where a BATCH supplier stands now. `sentFor` = the delivery dates already
 * emailed for this venue. Before the batch time lines wait for it; from then
 * until the supplier's cut-off anything approved goes straight away (as an
 * extra order once the batch has gone). At the cut-off the next delivery
 * takes over, and its batch waits for its own time.
 */
export function batchState(s: SupplierSchedule, now: Date, sentFor: ReadonlySet<string>): BatchState {
  const d = nextDelivery(s, now)
  if (d.sendAt && now.getTime() < d.sendAt.getTime()) return { state: "waiting", delivery: d }
  return { state: "send", delivery: d, extra: sentFor.has(d.date) }
}

/** "4pm", "11:30am", "9am". */
export function fmtTime(hm: string | null | undefined): string {
  const m = parseHm(hm)
  if (m == null) return ""
  const h = Math.floor(m / 60)
  const min = m % 60
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}${min ? `:${String(min).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`
}

const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
const DOW_LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const MON_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

/** "Sat 5 Dec". */
export function fmtDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number)
  void y
  return `${DOW[isoWeekday(date) - 1]} ${d} ${MON[m - 1]}`
}

/** "Saturday 5 December 2026". */
export function fmtDayLong(date: string): string {
  const [y, m, d] = date.split("-").map(Number)
  return `${DOW_LONG[isoWeekday(date) - 1]} ${d} ${MON_LONG[m - 1]} ${y}`
}

/** One line for the order sheet about a supplier's cut-off. */
export function cutoffText(s: SupplierSchedule): string {
  const t = fmtTime(s.cutoff)
  if (!t) return ""
  return s.cutoffSameDay ? `Cut-off ${t} on the day` : `Cut-off ${t} the day before`
}

/** "3:42pm" Brisbane time of an instant. */
export function fmtClock(at: Date): string {
  const { minutes } = aestParts(at)
  return fmtTime(`${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`)
}

/** "today", "tomorrow" or "Thu 11 Dec", from Brisbane's today. */
export function fmtDayRel(date: string, now: Date): string {
  const { date: today } = aestParts(now)
  if (date === today) return "today"
  if (date === addDays(today, 1)) return "tomorrow"
  return fmtDay(date)
}

/** "by 4pm today", "by 4pm Fri 11 Dec": when an email order has to be in. */
export function fmtDeadline(at: Date, now: Date): string {
  const { date } = aestParts(at)
  return `${fmtClock(at)} ${fmtDayRel(date, now)}`
}
