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
}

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
  /** When the supplier stops taking email orders for it; null = not known. */
  cutoffAt: Date | null
  /** BATCH: when the app emails it. Null for ON_APPROVE. */
  sendAt: Date | null
}

/** The first delivery whose cut-off is still ahead of `now`, searching from `from` (Brisbane date). */
export function deliveryFrom(s: SupplierSchedule, now: Date, from: string): Delivery {
  const cutoffMin = parseHm(s.cutoff)
  const batchMin = s.sendMode === "BATCH" ? parseHm(s.batchAt) : null
  for (let k = 0; k < 21; k++) {
    const date = addDays(from, k)
    if (s.deliveryDays.length > 0 && !s.deliveryDays.includes(isoWeekday(date))) continue
    const cutoffDay = s.cutoffSameDay ? date : addDays(date, -1)
    const cutoffAt = cutoffMin == null ? null : aestInstant(cutoffDay, cutoffMin)
    if (cutoffAt && now.getTime() >= cutoffAt.getTime()) continue
    const sendAt = batchMin == null ? null : aestInstant(cutoffDay, batchMin)
    return { date, cutoffAt, sendAt }
  }
  const date = addDays(from, 1)
  return { date, cutoffAt: null, sendAt: null }
}

/** The delivery an order made now goes on: today at the earliest for a same-day cut-off, else tomorrow. */
export function nextDelivery(s: SupplierSchedule, now: Date): Delivery {
  const { date: today } = aestParts(now)
  return deliveryFrom(s, now, s.cutoffSameDay ? today : addDays(today, 1))
}

export type BatchState =
  /** Before the batch time: it goes at sendAt. */
  | { state: "waiting"; delivery: Delivery }
  /** In the window and not sent yet: send now. */
  | { state: "send"; delivery: Delivery }
  /** This delivery's batch has gone (or its cut-off passed): later lines go on `next`. */
  | { state: "gone"; delivery: Delivery; next: Delivery }

/**
 * Where a BATCH supplier stands now. `sentFor` = the delivery dates whose
 * batch has already been emailed for this venue.
 */
export function batchState(s: SupplierSchedule, now: Date, sentFor: ReadonlySet<string>): BatchState {
  const d = nextDelivery(s, now)
  const following = () => deliveryFrom(s, now, addDays(d.date, 1))
  if (sentFor.has(d.date)) return { state: "gone", delivery: d, next: following() }
  if (d.sendAt && now.getTime() < d.sendAt.getTime()) return { state: "waiting", delivery: d }
  return { state: "send", delivery: d }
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
