/**
 * Reads hello@'s sent replies for set lunch and set brunch bookings
 * (./mail.ts) and keeps what they booked in AppSetting "setMenuMail", for
 * the events feed and Pastry Orders to read. Run on the Cake orders cron
 * (every 10 minutes) before the Pastry Orders sync. Each reply is fetched
 * once; at most RUN_BUDGET a run so hello@'s Gmail quota, shared with Tarte
 * Inbox, is never strained. Read only on Gmail. Keeps no email address,
 * only a hash of the guest's to find their Now Book It booking.
 */

import { createHash } from "node:crypto"
import { db } from "@/lib/db"
import { getHelloAccessToken } from "@/lib/gmail/hello-token"
import { extractPlainTextBody, getHeader, getMessage, searchMessages } from "@/lib/gmail/client"
import { brisbaneDay } from "@/lib/pastry-orders/shared"
import { applyReply, guestOf, parseStore, pruneStore, readSetMenuReply, type MailStore } from "./mail"

export const MAIL_STORE_KEY = "setMenuMail"
/** How far back replies are read (a set menu is often booked weeks ahead). */
export const MAIL_DAYS = 120
const RUN_BUDGET = 40

const BOOKING_QUERY = `in:sent newer_than:${MAIL_DAYS}d ("set lunch" OR "set brunch" OR "lunch set menu" OR "brunch set menu") -subject:(digest OR "hello@ actions" OR "Tarte Inbox" OR "Tarte Shifts")`
const CANCEL_QUERY = `in:sent newer_than:${MAIL_DAYS}d (cancelled OR canceled) -subject:(digest OR "hello@ actions" OR "Tarte Inbox" OR "Tarte Shifts")`

export const hashEmail = (email: string): string => createHash("sha256").update(email.trim().toLowerCase()).digest("hex")

export async function readMailStore(): Promise<MailStore> {
  const row = await db.appSetting.findUnique({ where: { key: MAIL_STORE_KEY } }).catch(() => null)
  return parseStore(row?.value)
}

export interface MailScanReport {
  ok: boolean
  reason?: string
  found: number
  fetched: number
  booked: number
  cancelled: number
  held: number
}

export async function scanSetMenuMail(opts: { dryRun?: boolean; now?: Date } = {}): Promise<MailScanReport> {
  const now = opts.now ?? new Date()
  const report: MailScanReport = { ok: true, found: 0, fetched: 0, booked: 0, cancelled: 0, held: 0 }
  const token = await getHelloAccessToken("set-menus")
  if (!token) return { ...report, ok: false, reason: "No hello@ token this run" }

  const store = await readMailStore()
  let budget = RUN_BUDGET
  const take = async (id: string, thread: string) => {
    budget--
    const msg = await getMessage(token, id)
    report.fetched++
    const sentIso = new Date(Number(msg.internalDate)).toISOString()
    // Our own replies only (Sent), to a guest (never only to ourselves).
    const guest = msg.labelIds?.includes("SENT") ? guestOf(getHeader(msg, "To") ?? "") : null
    const read = guest ? readSetMenuReply(extractPlainTextBody(msg), sentIso) : null
    return applyReply(store, { id, thread, sentIso, guest: { name: guest?.name ?? null, emailHash: guest ? hashEmail(guest.email) : null } }, read)
  }

  const booking = await searchMessages(token, BOOKING_QUERY, 500)
  report.found = booking.length
  // Newest first (Gmail's order), so the bookings coming up are read on the first run; the later reply in a thread wins by its sent time.
  for (const m of booking.filter((x) => !(x.id in store.seen))) {
    if (budget <= 0) break
    const r = await take(m.id, m.threadId).catch(() => null)
    if (r === "booked") report.booked++
  }
  const threads = new Set(Object.keys(store.threads))
  if (threads.size && budget > 0) {
    const cancels = (await searchMessages(token, CANCEL_QUERY, 200)).filter((x) => threads.has(x.threadId) && !(x.id in store.seen))
    for (const m of cancels) {
      if (budget <= 0) break
      const r = await take(m.id, m.threadId).catch(() => null)
      if (r === "cancelled") report.cancelled++
    }
  }
  const kept = pruneStore(store, brisbaneDay(now), now.getTime(), MAIL_DAYS)
  report.held = Object.keys(kept.threads).length
  if (!opts.dryRun) {
    const value = JSON.stringify(kept)
    await db.appSetting.upsert({ where: { key: MAIL_STORE_KEY }, create: { key: MAIL_STORE_KEY, value }, update: { value } })
  }
  return report
}
