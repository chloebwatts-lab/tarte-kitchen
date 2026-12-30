/**
 * The Functions scan, the database side (Shawna's Step 2). Reads tarte-inbox's
 * tables (inbox_invoices, inbox_payments, inbox_bookings, inbox_threads) in
 * the same database, never writes them, so the "Tarte Events Accounting"
 * emails and Xero drafts carry on exactly as before. Writes only the fn_*
 * tables. Hourly 6am to 8pm Gold Coast time (/api/cron/functions-scan).
 * Since 30 Dec 2026 it also reads hello@'s own calendar (read only): holds and
 * bookings on it make functions, and whatever is on the calendar or invoiced
 * but not in Functions is kept as the daily check (FnScan row "missing").
 *
 * Rules: never delete; a field a person set is never overwritten (a flag
 * instead); every change is logged with the invoice it came from.
 */

import { db } from "@/lib/db"
import { Prisma } from "@/generated/prisma/client"
import { getTeamCalendarRaw } from "@/lib/functions/calendar"
import { checkKey, type MissingItem } from "./calendar-intake"
import { readSetMenuDoubts } from "@/lib/set-menus/data"
import type { FlagDraft } from "./flags"
import { bookingsFromInbox, nbiGroups, parseXeroPayment, type AccountsPayment, type EnquiryRow, type InboxInvoiceRow, type InboxPaymentRow, type NbiRow } from "./match"
import { CALENDAR_AHEAD_DAYS, draftsToCheck, planScan, type PlanEnquiry, type PlanFn, type PlanInvoice, type ScanPlan } from "./scan-plan"
import { SENT_ROW, addDays, brisbaneDay, brisbaneIso, helloThreadLink, newId } from "./shared"

/** Flags the scan closes by itself once what it said is no longer true. */
const AUTO_CLOSE = new Set(["tbc", "overdue", "payment", "no_invoice", "says_paid", "time", "pax", "date", "venue", "calendar"])

/** FnScan rows: the last run, the daily check's list, and what a manager said is not a function. */
export const MISSING_ROW = "missing"
export const DISMISSED_ROW = "missing-dismissed"

export interface MissingState {
  items: MissingItem[]
  /** False when the calendar could not be read on the last run: the list is the one before it. */
  calendarOk: boolean
}

interface InvoiceSql {
  id: bigint | number
  invoice_number: string
  kind: string
  thread_id: string | null
  customer_name: string | null
  customer_email: string | null
  amount: string | number
  created_at: Date | string
  editable: Record<string, unknown> | null
  sent_seen_at: Date | string | null
  cancelled_at: Date | string | null
  booking_state: string | null
  guard_state: string | null
}

const iso = (d: Date | string | null | undefined) => (d == null ? "" : d instanceof Date ? d.toISOString() : String(d))

async function tableMissing<T>(p: Promise<T>, empty: T): Promise<T> {
  try {
    return await p
  } catch (e) {
    if (/does not exist|inbox_/i.test(String(e))) return empty
    throw e
  }
}

export async function readInbox(): Promise<{ invoices: InboxInvoiceRow[]; payments: InboxPaymentRow[]; enquiries: EnquiryRow[] }> {
  const [inv, pay, enq] = await Promise.all([
    tableMissing(
      db.$queryRaw<InvoiceSql[]>(Prisma.sql`
        SELECT i.id, i.invoice_number, i.kind, i.thread_id, i.customer_name, i.customer_email, i.amount, i.created_at,
               i.editable, i.sent_seen_at, i.cancelled_at,
               (SELECT g.state FROM inbox_calendar_guard g WHERE g.thread_id = i.thread_id) AS guard_state,
               (SELECT b.state FROM inbox_bookings b WHERE b.thread_id = i.thread_id ORDER BY b.id DESC LIMIT 1) AS booking_state
          FROM inbox_invoices i
         WHERE i.invoice_number LIKE 'TARTE-%'
           AND i.thread_id IS NOT NULL AND i.thread_id <> ''
           AND (i.thread_id NOT LIKE 'fn:%' OR i.drafted_at IS NOT NULL)`),
      [] as InvoiceSql[]
    ),
    tableMissing(
      db.$queryRaw<{ thread_id: string; invoice_number: string | null; amount: string | null; status: string; claimed_at: Date | null; verified_at: Date | null }[]>(Prisma.sql`
        SELECT thread_id, invoice_number, amount, status, claimed_at, verified_at FROM inbox_payments`),
      []
    ),
    tableMissing(
      db.$queryRaw<{ id: bigint; thread_id: string; state: string; venue: string; customer_name: string | null; customer_email: string | null; pax: number | null; event_date: Date | string | null; created_at: Date; t_state: string | null; last_action: string | null; last_at: Date | null; category: string | null }[]>(Prisma.sql`
        SELECT b.id, b.thread_id, b.state, b.venue, b.customer_name, b.customer_email, b.pax, b.event_date, b.created_at,
               t.state AS t_state, t.last_action, t.last_processed_at AS last_at, t.category
          FROM inbox_bookings b LEFT JOIN inbox_threads t ON t.thread_id = b.thread_id
         WHERE b.created_at > now() - interval '60 days'`),
      []
    ),
  ])
  return {
    invoices: inv.map((i) => ({
      id: Number(i.id),
      number: i.invoice_number,
      kind: i.kind,
      threadId: i.thread_id ?? "",
      customerName: i.customer_name,
      customerEmail: i.customer_email,
      amount: Number(i.amount) || 0,
      createdAt: iso(i.created_at),
      editable: i.editable,
      sentSeen: i.sent_seen_at != null,
      cancelled: i.cancelled_at != null,
      bookingState: i.booking_state,
      guardState: i.guard_state,
    })),
    payments: pay.map((p) => ({ threadId: p.thread_id, invoiceNumber: p.invoice_number, amount: p.amount == null ? null : Number(p.amount), status: p.status, claimedAt: iso(p.claimed_at), verifiedAt: iso(p.verified_at) })),
    enquiries: enq.map((e) => ({
      bookingId: Number(e.id),
      threadId: e.thread_id,
      state: e.state,
      name: e.customer_name ?? "",
      email: (e.customer_email ?? "").toLowerCase(),
      pax: e.pax,
      date: e.event_date ? iso(e.event_date).slice(0, 10) : "",
      venue: e.venue,
      createdAt: iso(e.created_at),
      threadState: e.t_state,
      lastAction: e.last_action,
      lastAt: iso(e.last_at),
      category: e.category,
    })),
  }
}

/**
 * Xero "Payment has been made by ..." notices in accounts@ (Shawna's source 2:
 * these set paid status). Subject only: payer and amount. Best effort: no
 * mailbox, no payments, never an error for the scan.
 */
export async function readAccountsPayments(days = 150): Promise<AccountsPayment[]> {
  try {
    const { refreshGmailAccessToken } = await import("@/lib/gmail/token")
    const { searchMessages } = await import("@/lib/gmail/client")
    const token = await refreshGmailAccessToken()
    const ids = await searchMessages(token, `subject:"Payment has been made by" newer_than:${days}d`, 300)
    const out: AccountsPayment[] = []
    for (const m of ids) {
      const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=metadata&metadataHeaders=Subject`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) })
      if (!r.ok) continue
      const j = (await r.json()) as { internalDate?: string; payload?: { headers?: { name: string; value: string }[] } }
      const subject = j.payload?.headers?.find((h) => h.name.toLowerCase() === "subject")?.value ?? ""
      const p = parseXeroPayment(subject)
      if (!p) continue
      out.push({ id: m.id, at: new Date(Number(j.internalDate ?? 0)).toISOString(), payer: p.payer, amount: p.amount, link: `https://mail.google.com/mail/u/?authuser=accounts@tarte.com.au#all/${m.threadId}` })
    }
    return out
  } catch (e) {
    console.error("[fn-scan] accounts@ payments", e instanceof Error ? e.message : e)
    return []
  }
}

interface GmailPart {
  filename?: string
  parts?: GmailPart[]
}

const partNames = (p: GmailPart | undefined): string[] => (p ? [p.filename ?? "", ...(p.parts ?? []).flatMap(partNames)] : []).filter(Boolean)

/**
 * Was this invoice emailed? The inbox only notes it for bookings its calendar
 * guard had to add, so an invoice whose entry the team typed first was never
 * marked sent and stayed out of Functions. Asks hello@'s Sent mail for the PDF's
 * name, only for invoices that would otherwise be left out. Best effort.
 */
export async function findSent(numbers: string[]): Promise<Set<string>> {
  const out = new Set<string>()
  if (!numbers.length) return out
  try {
    const { getHelloAccessToken } = await import("@/lib/gmail/hello-token")
    const token = await getHelloAccessToken("fn-scan")
    if (!token) return out
    const get = async <T,>(path: string): Promise<T | null> => {
      const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) })
      return r.ok ? ((await r.json()) as T) : null
    }
    for (const n of numbers.slice(0, 40)) {
      const found = await get<{ messages?: { id: string }[] }>(`messages?maxResults=3&q=${encodeURIComponent(`in:sent filename:${n}`)}`)
      for (const m of found?.messages ?? []) {
        const full = await get<{ labelIds?: string[]; payload?: GmailPart }>(`messages/${m.id}?format=full`)
        if (full?.labelIds?.includes("SENT") && partNames(full.payload).some((f) => f.toUpperCase().includes(n))) {
          out.add(n)
          break
        }
      }
    }
  } catch (e) {
    console.error("[fn-scan] sent check", e instanceof Error ? e.message : e)
  }
  return out
}

/** Invoices with a day still to come that no function holds and nobody has confirmed: worth asking Sent mail about. */
export function unsentToCheck(inbox: { invoices: InboxInvoiceRow[]; payments: InboxPaymentRow[] }, functions: Pick<PlanFn, "refs" | "threads">[], today: string): string[] {
  const threads = new Set(functions.flatMap((f) => f.threads))
  const refs = new Set(functions.flatMap((f) => f.refs))
  return bookingsFromInbox(inbox.invoices, inbox.payments)
    .filter((b) => !b.sent && !b.guardLive && !b.confirmed && !b.cancelled && !b.declined && b.paid <= 0 && (!b.date || b.date >= today) && !threads.has(b.threadId) && !b.refs.some((r) => refs.has(r)))
    .flatMap((b) => b.refs)
}

/** Now Book It groups from today on, so the daily check can say a regular high tea is already there. */
async function readGroups(from: string, to: string): Promise<{ date: string; name: string; pax: number; start: string }[]> {
  const rows = await tableMissing(
    db.$queryRaw<{ booking_ref: string; booking_date: Date; booking_time: string; pax: number; first_name: string | null; last_name: string | null; status: string }[]>(Prisma.sql`
      SELECT booking_ref, booking_date, booking_time::text AS booking_time, pax, first_name, last_name, status
        FROM inbox_nbi_bookings WHERE pax >= 10 AND booking_date BETWEEN ${from}::date AND ${to}::date`),
    []
  )
  const list: NbiRow[] = rows.map((r) => ({ ref: r.booking_ref, date: iso(r.booking_date).slice(0, 10), time: String(r.booking_time).slice(0, 5), service: "", pax: r.pax, name: [r.first_name, r.last_name].filter(Boolean).join(" "), status: r.status, seat: "", notes: "" }))
  return nbiGroups(list, from, to).map((g) => ({ date: g.date, name: g.name, pax: g.pax, start: g.time }))
}

/** Invoices the scan has found in Sent mail that the inbox never noted as sent. */
export async function readSentNumbers(): Promise<string[]> {
  const row = await db.fnScan.findUnique({ where: { id: SENT_ROW } })
  return (row?.stats as { numbers?: string[] } | null)?.numbers ?? []
}

export async function readDismissed(): Promise<Record<string, { by: string; at: string }>> {
  const row = await db.fnScan.findUnique({ where: { id: DISMISSED_ROW } })
  return ((row?.stats as { keys?: Record<string, { by: string; at: string }> } | null)?.keys ?? {}) as Record<string, { by: string; at: string }>
}

export async function readState(): Promise<{ functions: PlanFn[]; invoices: PlanInvoice[]; enquiries: PlanEnquiry[] }> {
  const [fns, invs, enqs] = await Promise.all([db.fnFunction.findMany(), db.fnInvoice.findMany(), db.fnEnquiry.findMany()])
  return {
    functions: fns.map((f) => ({
      id: f.id,
      name: f.name,
      customerName: f.customerName,
      customerEmail: f.customerEmail,
      date: f.date,
      arrive: f.arrive,
      start: f.start,
      finish: f.finish,
      pax: f.pax,
      style: f.style,
      venue: f.venue,
      space: f.space,
      status: f.status,
      refs: f.refs,
      threads: f.threads,
      manual: f.manual,
      oldStatus: f.oldStatus,
      scanSeen: (f.scanSeen as Record<string, unknown> | null) ?? null,
      dietText: f.dietText,
      extras: f.extras,
      eventType: f.eventType,
      source: f.source,
      cancelledAt: f.cancelledAt,
    })),
    invoices: invs.map((i) => ({ id: i.id, functionId: i.functionId, kind: i.kind, number: i.number, amount: i.amount, paidAmount: i.paidAmount, due: i.due, status: i.status, file: i.file, source: i.source, label: i.label, manual: i.manual })),
    enquiries: enqs.map((e) => ({ id: e.id, threadId: e.threadId, status: e.status, manual: e.manual, functionId: e.functionId })),
  }
}

export interface ScanResult {
  ok: true
  dry: boolean
  at: string
  stats: Record<string, number>
  flagsNew: number
  flagsClosed: number
  changes: number
  plan?: ScanPlan
}

/** Insert flags whose key is new. A flag a person resolved is never raised again for the same thing. */
export async function addFlags(flags: FlagDraft[], idFor: (tempId: string) => string = (x) => x): Promise<number> {
  if (!flags.length) return 0
  const have = new Set((await db.fnFlag.findMany({ where: { key: { in: flags.map((f) => f.key) } }, select: { key: true } })).map((f) => f.key))
  let n = 0
  for (const f of flags) {
    if (have.has(f.key)) continue
    have.add(f.key)
    await db.fnFlag.create({
      data: {
        id: newId("flag"),
        key: f.key.startsWith("new:") ? f.key.replace(/^new:[^:]+/, idFor(f.functionId)) : f.key,
        functionId: idFor(f.functionId),
        enquiryId: f.enquiryId ?? "",
        kind: f.kind,
        reason: f.reason,
        detail: f.detail ?? "",
        fixes: (f.fixes ?? []) as unknown as Prisma.InputJsonValue,
        source: f.source,
      },
    })
    n++
  }
  return n
}

/** Gmail metadata for a hello@ thread: one line per email for the timeline. Best effort. */
async function threadEmails(token: string, threadId: string): Promise<{ id: string; at: string; from: string; subject: string; snippet: string }[]> {
  const url = `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) })
  if (!r.ok) return []
  const j = (await r.json()) as { messages?: { id: string; internalDate?: string; snippet?: string; payload?: { headers?: { name: string; value: string }[] } }[] }
  return (j.messages ?? []).map((m) => {
    const h = (n: string) => m.payload?.headers?.find((x) => x.name.toLowerCase() === n)?.value ?? ""
    return { id: m.id, at: new Date(Number(m.internalDate ?? 0)).toISOString(), from: h("from"), subject: h("subject"), snippet: (m.snippet ?? "").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&") }
  })
}

/**
 * Refresh the email timeline for functions with hello@ threads. Only threads
 * whose newest email is not in the timeline yet are read. Never throws.
 */
export async function refreshTimelines(limit = 60): Promise<number> {
  try {
    const { getHelloAccessToken } = await import("@/lib/gmail/hello-token")
    const token = await getHelloAccessToken("fn-scan")
    if (!token) return 0
    const fns = await db.fnFunction.findMany({ where: { NOT: { threads: { isEmpty: true } }, status: { not: "hidden" } }, select: { id: true, threads: true, date: true } })
    const today = brisbaneDay()
    const wanted = fns.filter((f) => !f.date || f.date >= today).flatMap((f) => f.threads.filter((t) => !t.startsWith("fn:")).map((t) => ({ fnId: f.id, threadId: t })))
    let added = 0
    for (const w of wanted.slice(0, limit)) {
      const mails = await threadEmails(token, w.threadId).catch(() => [])
      for (const m of mails) {
        const id = `${w.fnId}:${m.id}`
        const exists = await db.fnEmail.findUnique({ where: { id }, select: { id: true } })
        if (exists) continue
        const fromHello = /tarte\.com\.au/i.test(m.from)
        await db.fnEmail.create({
          data: {
            id,
            functionId: w.fnId,
            at: m.at,
            kind: fromHello ? "sent" : "reply",
            summary: `${fromHello ? "hello@" : m.from.replace(/<.*>/, "").trim() || "Customer"}: ${m.snippet}`.slice(0, 400),
            link: helloThreadLink(w.threadId),
            threadId: w.threadId,
          },
        })
        added++
      }
    }
    return added
  } catch (e) {
    console.error("[fn-scan] timeline", e instanceof Error ? e.message : e)
    return 0
  }
}

const SCAN_FIELDS = new Set(["date", "arrive", "start", "finish", "pax", "name", "style", "space", "venue", "customerName", "customerEmail", "status", "dietText", "extras", "eventType"])

export async function runScan(opts: { dry?: boolean; now?: Date; timelines?: boolean } = {}): Promise<ScanResult> {
  const now = opts.now ?? new Date()
  const today = brisbaneDay(now)
  const at = brisbaneIso(now)
  const [state, inbox, accounts] = await Promise.all([readState(), readInbox(), readAccountsPayments()])
  // Before Georgia's data is in, every inbox booking would look new and be added twice later.
  if (!state.functions.some((f) => f.source === "georgia")) {
    return { ok: true, dry: !!opts.dry, at, stats: { waitingForImport: 1 }, flagsNew: 0, flagsClosed: 0, changes: 0 }
  }
  const known = await readSentNumbers()
  for (const i of inbox.invoices) if (known.includes(i.number)) i.sentSeen = true
  const drafts = draftsToCheck(inbox, today)
  const sent = await findSent([...new Set([...drafts, ...unsentToCheck(inbox, state.functions, today)])])
  for (const i of inbox.invoices) if (sent.has(i.number)) i.sentSeen = true
  // Only the ones that were waiting on it are kept, for the venue list (upcoming/load.ts), which does not read the mailbox.
  const nowSent = drafts.filter((n) => sent.has(n))
  if (nowSent.length && !opts.dry) {
    const stats = { numbers: [...new Set([...known, ...nowSent])] }
    await db.fnScan.upsert({ where: { id: SENT_ROW }, create: { id: SENT_ROW, stats }, update: { stats } })
  }
  const to = addDays(today, CALENDAR_AHEAD_DAYS)
  const [calendar, groups, dismissed, menus] = await Promise.all([getTeamCalendarRaw(today, to).catch(() => null), readGroups(today, to).catch(() => []), readDismissed(), readSetMenuDoubts(today).catch(() => [])])
  const doubts = menus.map((d) => ({ key: checkKey(`set:${d.thread}`, { why: d.on ? "on" : "off", date: d.date }), date: d.date, text: `Set ${d.menu}: ${d.name} (${d.on ? "still on" : "off"}: ${d.why})`, kind: d.on ? ("check" as const) : ("off" as const), canAdd: false }))
  const plan = planScan({ today, ...state, inbox, accounts, calendar, groups, doubts, dismissed: Object.keys(dismissed) })
  if (opts.dry) return { ok: true, dry: true, at, stats: plan.stats, flagsNew: plan.flags.length, flagsClosed: 0, changes: plan.updates.reduce((s, u) => s + u.changes.length, 0), plan }

  let changes = 0
  // Updates to functions the inbox knows.
  for (const u of plan.updates) {
    const data: Record<string, unknown> = { scanSeen: u.seen as Prisma.InputJsonValue }
    const f = state.functions.find((x) => x.id === u.fnId)!
    if (u.refs.join() !== f.refs.join()) data.refs = u.refs
    if (u.threads.join() !== f.threads.join()) data.threads = u.threads
    for (const c of u.changes) if (SCAN_FIELDS.has(c.field)) data[c.field] = c.to
    const real = u.changes.filter((c) => SCAN_FIELDS.has(c.field))
    if (real.length || data.refs || data.threads) data.updatedAt = at
    if (real.length) data.updatedBy = "Inbox scan"
    await db.fnFunction.update({ where: { id: u.fnId }, data })
    for (const c of real) {
      await db.fnLog.create({ data: { functionId: u.fnId, at, action: "Filled from invoice", detail: `${c.field}: ${c.from ?? ""} -> ${c.to ?? ""} (${u.mainRef})`, by: "Inbox scan", source: "scan", link: helloThreadLink(u.threads[0] ?? "") } })
      changes++
    }
  }
  // New functions from invoices the team never put in Georgia's app.
  const ids = new Map<string, string>()
  for (const c of plan.creates) {
    const id = newId("fn")
    ids.set(c.tempId, id)
    await db.fnFunction.create({
      data: {
        id,
        name: c.fn.name,
        customerName: c.fn.customerName,
        customerEmail: c.fn.customerEmail,
        eventType: c.fn.eventType,
        style: c.fn.style,
        venue: c.fn.venue,
        space: c.fn.space,
        date: c.fn.date,
        start: c.fn.start,
        finish: c.fn.finish,
        pax: c.fn.pax,
        status: c.fn.status,
        dietText: c.fn.dietText,
        extras: c.fn.extras,
        refs: c.fn.refs,
        threads: c.fn.threads,
        source: "scan",
        updatedAt: at,
        updatedBy: "Inbox scan",
      },
    })
    await db.fnLog.create({ data: { functionId: id, at, action: "Created from invoice", detail: `${c.booking.mainRef}: ${c.fn.name}`, by: "Inbox scan", source: "scan", link: helloThreadLink(c.booking.threadId) } })
    changes++
  }
  const idFor = (x: string) => ids.get(x) ?? x
  for (const n of plan.newInvoices) {
    const functionId = idFor(n.functionId)
    if (functionId.startsWith("new:")) continue
    await db.fnInvoice.create({
      data: { id: newId("inv"), functionId, kind: n.kind, label: n.label, number: n.number, amount: n.amount, paidAmount: n.paidAmount, status: n.status, paidHow: n.paidHow, paidAt: n.status === "paid" ? at : "", source: "scan", updatedAt: at, updatedBy: "Inbox scan" },
    })
    await db.fnLog.create({ data: { functionId, at, action: "Invoice linked", detail: `${n.number} ${n.kind}, ${n.status}`, by: "Inbox scan", source: "scan" } })
    changes++
  }
  // Holds and bookings the team typed on the hello@ calendar.
  for (const c of plan.calendarCreates) {
    // The id comes from the calendar entry, so two runs at once can only make it once.
    const made = await db.fnFunction
      .create({ data: { id: c.id, name: c.name, date: c.date, start: c.start, finish: c.finish, pax: c.pax, venue: c.venue, space: c.space, style: c.style, status: c.status, source: "calendar", updatedAt: at, updatedBy: "Calendar scan" } })
      .then(() => true, () => false)
    if (!made) continue
    await db.fnLog.create({ data: { functionId: c.id, at, action: "Created from calendar", detail: c.title.slice(0, 500), by: "Calendar scan", source: "scan" } })
    changes++
  }
  for (const u of plan.calendarUpdates) {
    await db.fnFunction.update({ where: { id: u.fnId }, data: { ...Object.fromEntries(u.changes.map((c) => [c.field, c.to])), updatedAt: at, updatedBy: "Calendar scan" } })
    await db.fnLog.create({ data: { functionId: u.fnId, at, action: "Filled from calendar", detail: u.changes.map((c) => `${c.field}: ${c.from ?? ""} -> ${c.to ?? ""}`).join("; "), by: "Calendar scan", source: "scan" } })
    changes++
  }
  // A deposit invoice sent again with new numbers: the old line comes off the function (kept, on no function).
  for (const r of plan.replacedInvoices) {
    await db.fnInvoice.update({ where: { id: r.id }, data: { functionId: "", label: `Replaced by ${r.by}`, updatedAt: at, updatedBy: "Inbox scan" } })
    await db.fnLog.create({ data: { functionId: r.functionId, at, action: "Invoice taken off", detail: `${r.number}, replaced by ${r.by}`, by: "Inbox scan", source: "scan" } })
    changes++
  }
  for (const p of plan.invoicePatches) {
    const row = state.invoices.find((i) => i.id === p.id)
    await db.fnInvoice.update({ where: { id: p.id }, data: { ...p.patch, ...(p.patch.status ? { paidAt: p.patch.status === "paid" ? at : "" } : {}), updatedAt: at, updatedBy: "Inbox scan" } })
    if (row) await db.fnLog.create({ data: { functionId: row.functionId, at, action: "Invoice updated", detail: Object.entries(p.patch).map(([k, v]) => `${k}: ${v}`).join(", "), by: "Inbox scan", source: "scan" } })
    changes++
  }
  // Enquiries.
  for (const e of plan.enquiries) {
    if (e.existingId) {
      const ex = state.enquiries.find((q) => q.id === e.existingId)
      if (ex && !ex.manual.includes("status") && ex.status !== e.status && ex.status !== "booked") {
        await db.fnEnquiry.update({ where: { id: e.existingId }, data: { status: e.status, lastAt: e.lastAt, updatedAt: at, updatedBy: "Inbox scan" } })
        await db.fnLog.create({ data: { enquiryId: e.existingId, at, action: "Enquiry status", detail: `${ex.status} -> ${e.status}`, by: "Inbox scan", source: "scan", link: helloThreadLink(e.threadId) } })
      }
      continue
    }
    const id = newId("enq")
    await db.fnEnquiry.create({ data: { id, name: e.name, email: e.email, pax: e.pax, date: e.date, space: e.space, status: e.status, threadId: e.threadId, source: "scan", receivedAt: e.receivedAt, lastAt: e.lastAt, notes: e.ref ? `Quote ${e.ref} sent` : "", updatedAt: at, updatedBy: "Inbox scan" } })
    changes++
  }
  // An enquiry whose thread is now a function is booked.
  const fnThreads = new Map<string, string>()
  for (const f of await db.fnFunction.findMany({ select: { id: true, threads: true } })) for (const t of f.threads) fnThreads.set(t, f.id)
  for (const e of await db.fnEnquiry.findMany({ where: { status: { notIn: ["booked", "declined"] }, threadId: { not: "" } } })) {
    const fid = fnThreads.get(e.threadId)
    if (fid) await db.fnEnquiry.update({ where: { id: e.id }, data: { status: "booked", functionId: fid, updatedAt: at, updatedBy: "Inbox scan" } })
  }

  // Xero payment notices on the function's email timeline.
  for (const l of plan.paymentLinks) {
    const id = `${idFor(l.fnId)}:acc:${l.payment.id}`
    if (await db.fnEmail.findUnique({ where: { id }, select: { id: true } })) continue
    await db.fnEmail.create({ data: { id, functionId: idFor(l.fnId), at: l.payment.at, kind: "payment", summary: `Xero payment notice in accounts@: $${l.payment.amount} from ${l.payment.payer}`, link: l.payment.link } })
  }

  const flagsNew = await addFlags(plan.flags, idFor)
  // Close the scan's own flags that no longer hold (a time was filled, money turned up).
  const keys = new Set(plan.flags.map((f) => (f.key.startsWith("new:") ? f.key.replace(/^new:[^:]+/, idFor(f.functionId)) : f.key)))
  const open = await db.fnFlag.findMany({ where: { status: "open", source: { in: ["scan", "import"] } } })
  let flagsClosed = 0
  for (const f of open) {
    if (keys.has(f.key) || !AUTO_CLOSE.has(f.kind)) continue
    // No calendar this run: nothing is known about what it says.
    if (f.kind === "calendar" && !calendar) continue
    await db.fnFlag.update({ where: { id: f.id }, data: { status: "resolved", resolvedBy: "Inbox scan", resolvedAt: at, resolvedNote: "No longer the case on the latest scan." } })
    flagsClosed++
  }
  // Flags on hidden or cancelled functions are not anyone's job.
  const gone = (await db.fnFunction.findMany({ where: { status: { in: ["hidden", "cancelled"] } }, select: { id: true } })).map((f) => f.id)
  if (gone.length) {
    const r = await db.fnFlag.updateMany({ where: { status: "open", functionId: { in: gone }, kind: { not: "status" } }, data: { status: "resolved", resolvedBy: "Inbox scan", resolvedAt: at, resolvedNote: "Function hidden or cancelled." } })
    flagsClosed += r.count
  }
  if (opts.timelines !== false) await refreshTimelines()

  const label = `${new Date(now.getTime() + 10 * 3_600_000).toISOString().slice(0, 16).replace("T", " ")}`
  const stats = { ...plan.stats, changes, flagsNew, flagsClosed }
  await db.fnScan.upsert({ where: { id: "latest" }, create: { id: "latest", label, stats }, update: { label, stats } })
  // The daily check. With no calendar this run, the last full list stays up and says so.
  const was = calendar ? null : ((await db.fnScan.findUnique({ where: { id: MISSING_ROW } }))?.stats as unknown as MissingState | null)
  // A function made in this very scan has its real id now, so what the list says about it can be ticked off.
  const items = plan.missing.map((i) => {
    const temp = i.key.match(/new:[^:|]+/)?.[0]
    return temp ? { ...i, key: i.key.replace(temp, idFor(temp)), ...(i.fnId ? { fnId: idFor(i.fnId) } : {}) } : i
  })
  const missing = { items: calendar ? items : [...(was?.items ?? []).filter((i) => i.key.startsWith("cal:") && i.date >= today), ...items], calendarOk: !!calendar } as unknown as Prisma.InputJsonValue
  await db.fnScan.upsert({ where: { id: MISSING_ROW }, create: { id: MISSING_ROW, label, stats: missing }, update: { label, stats: missing } })
  return { ok: true, dry: false, at, stats, flagsNew, flagsClosed, changes }
}
