/**
 * One-stop ordering (Chloe, 4 Dec 2026: "when they click submit it will
 * auto send to relevant supplier for the relevant products"): the chef
 * approves a section's order once, and each supplier that takes email gets
 * its own order, with no second tap.
 *
 * Made safe to rely on (Chloe, 10 Dec 2026: "I don't want them using it, it
 * failing and then us not getting our stock"). The rules:
 *
 *  - Only lines a person approved are ever sent, and only lines approved
 *    after sending was switched on.
 *  - Only a supplier whose cut-off and delivery days are CONFIRMED is ever
 *    emailed by the app. Everyone else stays on the order sheet for the
 *    chef to place, as before.
 *  - An order is "sent" only once Gmail has taken the email. Until then it
 *    is shown as not sent, retried every run (after checking Sent, so it
 *    never goes twice), and the kitchen is told.
 *  - The app never quietly moves a line to a later delivery. Approved after
 *    the cut-off, or should have gone and did not: the line is HELD, shown
 *    in red and pushed to the kitchen until a person picks "email it for
 *    the later day" or places it another way (dispatch-rules sortPending).
 *  - An order that still has not gone when its cut-off passes is cancelled
 *    and its lines handed back as held, so a person decides.
 *  - A batch supplier (Bidfood) goes once at its time; anything approved
 *    between then and the cut-off goes straight away as an extra order.
 *  - Bounces and supplier replies on the order's thread come back onto the
 *    order sheet.
 *  - The switch (AppSetting supplierOrderSending): off = every run is a dry
 *    run; trial = everything runs for real but every email goes to our own
 *    mailbox, never to a supplier; live = suppliers are emailed.
 *
 * Claude never places an order: this sends only what a person approved,
 * and only once Chloe has said go.
 */
import Decimal from "decimal.js"
import webpush from "web-push"
import type { OrderDept, Venue } from "@/generated/prisma/client"
import { db } from "@/lib/db"
import { sendEmail } from "@/lib/gmail/send"
import { findSentByMessageId, threadMessages } from "@/lib/gmail/order-mail"
import { searchMessages } from "@/lib/gmail/client"
import { getValidGmailAccessToken } from "@/lib/gmail/token"
import { pushPublicKey, sendGmPush } from "@/lib/gm/push"
import { DEPT_LABEL } from "@/lib/departments"
import { supplierOrderDryRunForced } from "./channels"
import {
  classifyReply,
  DOUBT_MARK,
  emailSupplierFrom,
  groupByOutlet,
  IN_DOUBT_MS,
  IN_FLIGHT_MS,
  mayHaveGone,
  mergeLines,
  ORDER_SITES,
  orderMessageId,
  orderRef,
  parseSending,
  sortPending,
  trialRecipient,
  tryInAir,
  type EmailSupplier,
  type EmailSupplierVenue,
  type Outlet,
  type PendingLine,
  type SendingMode,
} from "./dispatch-rules"
import { addDays, aestParts, closesAt, deliveryOn, fmtDay, fmtDeadline, fmtTime, nextDelivery, type Delivery } from "./schedule"
import { supplierOrderEmail } from "./supplier-email"

export { ORDER_SITES, parseSending, emailSupplierFrom, mergeLines }
export type { EmailSupplier, PendingLine }

export const SENDING_KEY = "supplierOrderSending"
/** When the 15-minute run last finished. The order pages warn when it goes quiet. */
export const HEARTBEAT_KEY = "supplierOrderCronAt"
/** The run is every 15 minutes: two missed runs and the pages say so. */
export const HEARTBEAT_STALE_MS = 35 * 60_000
/** Our books name the platform; the email greets the business. */
const GREETING: Record<string, string> = { EasyVend: "Independent Dairy Co" }
/** Approved lines stay in play this long: a held line is chased for three days, then it is history. */
export const LOOKBACK_DAYS = 3
/** A try that started less than this ago may still be in flight: leave it. */
const RETRY_AFTER_MS = 3 * 60_000
export { IN_DOUBT_MS, IN_FLIGHT_MS }
/** A held line gets its push once the approver has had this long to decide on screen. */
const HELD_ALERT_AFTER_MS = 5 * 60_000
/** Nudge a section that has lines but has not approved when a deadline is this close. */
const NUDGE_WINDOW_MS = 60 * 60_000
/** 6pm Brisbane: anything entered and still not approved. */
const SWEEP_FROM_MIN = 18 * 60
const SWEEP_TO_MIN = 18 * 60 + 15

// ─── The switch ─────────────────────────────────────────────────────────────

export interface SendingState {
  mode: SendingMode
  /** Suppliers are emailed. */
  live: boolean
  /** Trial or live: orders are raised and emails go (to us, in a trial). */
  active: boolean
  since: Date | null
  /** Forced off by SUPPLIER_ORDER_DRY_RUN on the server. */
  forcedOff: boolean
}

export async function getSendingState(): Promise<SendingState> {
  const row = await db.appSetting.findUnique({ where: { key: SENDING_KEY } })
  const forcedOff = supplierOrderDryRunForced()
  const p = parseSending(row?.value)
  if (forcedOff) return { mode: "off", live: false, active: false, since: p.since, forcedOff }
  return { ...p, forcedOff }
}

export async function setSendingState(mode: SendingMode, now = new Date()): Promise<void> {
  // Saving the same mode again keeps its start time: moving it would quietly
  // turn everything approved earlier today into "place it yourself".
  const current = parseSending((await db.appSetting.findUnique({ where: { key: SENDING_KEY } }))?.value)
  if (mode !== "off" && current.mode === mode && current.since) return
  const value = mode === "off" ? "test" : `${mode}:${now.toISOString()}`
  await db.appSetting.upsert({ where: { key: SENDING_KEY }, create: { key: SENDING_KEY, value }, update: { value } })
}

export async function cronHeartbeat(): Promise<Date | null> {
  const row = await db.appSetting.findUnique({ where: { key: HEARTBEAT_KEY } })
  const at = row?.value ? new Date(row.value) : null
  return at && !Number.isNaN(at.getTime()) ? at : null
}

// ─── Email suppliers ────────────────────────────────────────────────────────

export async function loadEmailSuppliers(): Promise<EmailSupplier[]> {
  const rows = await db.supplier.findMany({
    where: { orderChannel: "EMAIL" },
    select: {
      id: true,
      name: true,
      orderChannel: true,
      orderEmail: true,
      orderCc: true,
      orderNote: true,
      orderCutoff: true,
      cutoffSameDay: true,
      orderSendMode: true,
      orderBatchAt: true,
      orderVenues: true,
      orderConfirmedAt: true,
      orderDeskDays: true,
      orderClosedDates: true,
    },
  })
  return rows.map(emailSupplierFrom).filter((s): s is EmailSupplier => s != null)
}

// ─── Lines waiting to go ────────────────────────────────────────────────────

function todayDate(now: Date): Date {
  return new Date(`${aestParts(now).date}T00:00:00Z`)
}

export function lookbackDate(now: Date): Date {
  return new Date(todayDate(now).getTime() - LOOKBACK_DAYS * 86_400_000)
}

/**
 * Which approved, unordered lines are still in play: from a request of the
 * last few days, or touched in that time. A line handed back when its email
 * missed the cut-off, or one a chef said to email for a later day, counts
 * from then, however old its request is, so it can never drop out of sight
 * the moment it comes back.
 */
export function inPlay(now: Date) {
  return { OR: [{ request: { requestDate: { gte: lookbackDate(now) } } }, { updatedAt: { gte: new Date(now.getTime() - LOOKBACK_DAYS * 86_400_000) } }] }
}

/**
 * Approved, unsent lines for a supplier at a venue from the last few days.
 * `approvedSince`: only sections approved after sending was switched on (a
 * line approved before that was placed by hand, the old way).
 */
export async function pendingLines(p: { venue: Venue; supplierId: string; now: Date; approvedSince: Date | null }): Promise<PendingLine[]> {
  const rows = await db.deptOrderLine.findMany({
    where: {
      orderedAt: null,
      item: { supplierId: p.supplierId },
      request: {
        venue: p.venue,
        status: "APPROVED",
        ...(p.approvedSince ? { approvedAt: { gte: p.approvedSince } } : {}),
      },
      ...inPlay(p.now),
    },
    include: {
      request: { select: { dept: true, approvedAt: true } },
      item: { select: { name: true, packSize: true, packPrice: true, supplierCode: true, ingredientId: true } },
    },
    orderBy: { createdAt: "asc" },
  })
  return rows.map((r) => ({
    id: r.id,
    dept: r.request.dept,
    quantity: Number(r.quantity),
    note: r.note,
    approvedItemId: r.approvedItemId,
    approvedAt: r.request.approvedAt,
    lateOkFor: r.lateOkFor,
    item: {
      name: r.item.name,
      packSize: r.item.packSize,
      packPrice: Number(r.item.packPrice),
      supplierCode: r.item.supplierCode,
      ingredientId: r.item.ingredientId,
    },
  }))
}

/** Only sections approved after BOTH the switch went on and the supplier was confirmed are emailed. */
export function approvedSince(since: Date | null, s: { confirmedAt: Date | null }): Date | null {
  if (since && s.confirmedAt) return since.getTime() > s.confirmedAt.getTime() ? since : s.confirmedAt
  return since ?? s.confirmedAt
}

/**
 * Delivery dates that already have an order raised for one supplier account
 * at a venue, whether its email has gone or is still being tried (a second
 * order for the same day has to say it is an extra, or the supplier reads
 * two identical orders as one). Not one that bounced. A trial's orders
 * count only inside the trial.
 */
export async function sentDeliveries(p: { venue: Venue; supplierId: string; account: string | null; trial: boolean; now: Date }): Promise<Set<string>> {
  const rows = await db.purchaseOrder.findMany({
    where: {
      venue: p.venue,
      supplierId: p.supplierId,
      placedVia: "EMAIL",
      status: "SUBMITTED",
      trial: p.trial,
      emailBouncedAt: null,
      expectedDate: { gte: todayDate(p.now) },
    },
    select: { expectedDate: true, account: true },
  })
  return new Set(rows.filter((r) => (r.account ?? null) === (p.account ?? null)).flatMap((r) => (r.expectedDate ? [r.expectedDate.toISOString().slice(0, 10)] : [])))
}

// ─── Raise and send one supplier's order ────────────────────────────────────

export interface DispatchResult {
  supplier: string
  supplierId: string
  venue: Venue
  /** The supplier account and outlet name the order is on. */
  account: string | null
  outlet: string
  to: string
  cc: string | null
  deliveryDate: string
  subject: string
  body: string
  lines: number
  missingCodes: number
  extra: boolean
  /** The email went to our own mailbox, not the supplier. */
  trial: boolean
  /** sent = Gmail took it; dry = would have sent; failed = order raised, email did not go (it is retried); sending = another run is sending it this second; skipped = nothing left to claim. */
  outcome: "sent" | "dry" | "failed" | "sending" | "skipped"
  orderId?: string
  sample?: boolean
  error?: string
}

type RunMode = "live" | "trial" | "dry"

function buildEmail(p: { s: EmailSupplier; venue: Venue; outlet: Outlet; delivery: Delivery; merged: ReturnType<typeof mergeLines>; extra: boolean; trial: boolean; ref?: string | null }) {
  const site = ORDER_SITES[p.venue]!
  return supplierOrderEmail({
    supplierName: p.s.name,
    greeting: GREETING[p.s.name] ?? null,
    venueName: p.outlet.name,
    address: site.address,
    account: p.outlet.account,
    deliveryDate: p.delivery.date,
    lines: p.merged.map((m) => ({ code: m.supplierCode, name: m.name, packSize: m.packSize, quantity: m.quantity, note: m.note })),
    extra: p.extra,
    trialFor: p.trial ? p.s.to : null,
    orderRef: p.ref ?? null,
  })
}

export async function raiseAndSend(p: {
  supplier: EmailSupplier
  venue: Venue
  outlet: Outlet
  lines: PendingLine[]
  delivery: Delivery
  extra: boolean
  by: string
  mode: RunMode
  now: Date
  sample?: boolean
}): Promise<DispatchResult> {
  const { supplier: s, venue, delivery, outlet } = p
  const trial = p.mode === "trial"
  const to = trial ? trialRecipient() : s.to
  const cc = trial ? null : s.cc
  const merged = mergeLines(p.lines)
  const preview = buildEmail({ s, venue, outlet, delivery, merged, extra: p.extra, trial })
  const base = {
    supplier: s.name,
    supplierId: s.id,
    venue,
    account: outlet.account,
    outlet: outlet.name,
    to,
    cc,
    deliveryDate: delivery.date,
    subject: preview.subject,
    body: preview.body,
    lines: merged.length,
    missingCodes: merged.filter((m) => !m.supplierCode?.trim()).length,
    extra: p.extra,
    trial,
    sample: p.sample,
  }
  if (p.mode === "dry" || p.sample) return { ...base, outcome: "dry" }

  // One transaction: a fresh SUBMITTED order (never an admin draft someone
  // may be editing), the lines claimed onto it, its email snapshot. If any
  // of it fails, none of it happened and the lines stay on the sheet.
  const ids = p.lines.map((l) => l.id)
  const raised = await db.$transaction(async (tx) => {
    const order = await tx.purchaseOrder.create({
      data: { supplierId: s.id, venue, status: "DRAFT", orderDate: todayDate(p.now), subtotal: new Decimal(0), expectedDate: new Date(`${delivery.date}T00:00:00Z`) },
      select: { id: true },
    })
    // Claim: a line another run (or a Placed tap) already took is left out.
    // And only a line whose section is still approved: one reopened a moment ago waits for its next approval.
    await tx.deptOrderLine.updateMany({ where: { id: { in: ids }, orderedAt: null, request: { status: "APPROVED" } }, data: { purchaseOrderId: order.id, orderedAt: p.now } })
    const claimed = new Set((await tx.deptOrderLine.findMany({ where: { purchaseOrderId: order.id }, select: { id: true } })).map((c) => c.id))
    const mine = p.lines.filter((l) => claimed.has(l.id))
    if (mine.length === 0) {
      // Nothing left: undo the empty order inside the same transaction.
      await tx.purchaseOrder.delete({ where: { id: order.id } })
      return null
    }
    const finalLines = mergeLines(mine)
    const email = buildEmail({ s, venue, outlet, delivery, merged: finalLines, extra: p.extra, trial, ref: orderRef(order.id) })
    let subtotal = 0
    const poLines = finalLines.map((m) => {
      const lineTotal = Math.round(m.packPrice * m.quantity * 100) / 100
      subtotal += lineTotal
      return {
        orderId: order.id,
        description: m.packSize ? `${m.name} (${m.packSize})` : m.name,
        quantity: new Decimal(m.quantity),
        unit: "pack",
        unitPrice: new Decimal(m.packPrice),
        lineTotal: new Decimal(lineTotal),
        ingredientId: m.ingredientId,
        note: m.supplierCode ? `code ${m.supplierCode}` : null,
      }
    })
    await tx.purchaseOrderLine.createMany({ data: poLines })
    await tx.purchaseOrder.update({
      where: { id: order.id },
      data: {
        status: "SUBMITTED",
        submittedAt: p.now,
        submittedBy: p.by,
        subtotal: new Decimal(Math.round(subtotal * 100) / 100),
        emailSubject: email.subject,
        emailBody: email.body,
        emailTo: to,
        emailCc: cc,
        placedVia: "EMAIL",
        account: outlet.account,
        outlet: outlet.name,
        trial,
      },
    })
    return { orderId: order.id, email, count: finalLines.length }
  }, { timeout: 20_000, maxWait: 10_000 })
  if (!raised) return { ...base, outcome: "skipped" }
  const { orderId, email, count } = raised
  const done = { ...base, subject: email.subject, body: email.body, lines: count, orderId }
  const r = await attemptSend(orderId, new Date(), 0)
  if (r.outcome === "sent") return { ...done, outcome: "sent" }
  if (r.outcome === "busy" || r.outcome === "gone") {
    // Another run picked this order up in the same second. It is theirs to finish: no alarm from here.
    const now2 = await db.purchaseOrder.findUnique({ where: { id: orderId }, select: { emailSentAt: true } })
    return { ...done, outcome: now2?.emailSentAt ? "sent" : "sending" }
  }
  // The order stands (lines stay claimed, so nothing goes twice). It shows
  // as NOT SENT, the run retries it, and the kitchen is told.
  await alertUnsent(orderId).catch((e) => console.error("[supplier-orders] alert failed", e))
  return { ...done, outcome: "failed", error: r.error }
}

// ─── Sending an order's email, once ─────────────────────────────────────────

/**
 * The transport. Outside production, SUPPLIER_ORDER_FAKE_SEND=1 swaps Gmail
 * for a stand-in so the whole flow can be exercised on a bench database:
 * AppSetting supplierOrderFakeSend = "fail" makes every send fail.
 */
async function deliver(m: { to: string; cc: string | null; subject: string; body: string; messageId: string }): Promise<{ id?: string; threadId?: string }> {
  if (fakeTransport()) {
    const row = await db.appSetting.findUnique({ where: { key: "supplierOrderFakeSend" } })
    if (row?.value === "fail") throw new Error("Gmail send failed (bench stand-in)")
    return { id: `bench-${Date.now()}` }
  }
  return sendEmail({ to: m.to, cc: m.cc ?? undefined, subject: m.subject, body: m.body, messageId: m.messageId })
}

function fakeTransport(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.SUPPLIER_ORDER_FAKE_SEND === "1"
}

/** Is an earlier try of this order already in Sent? Looks by our Message-ID, then by the order ref in the body. */
async function findInSent(orderId: string, attempts: number): Promise<{ id: string; threadId: string } | null> {
  if (fakeTransport()) return null
  // Every try that could have sent, newest first, all at once. (A failed look in Sent is not counted as a try, so this stays a handful.)
  const tries = Array.from({ length: Math.min(attempts, 8) }, (_, i) => attempts - i)
  const byId = await Promise.all(tries.map((n) => findSentByMessageId(orderMessageId(orderId, n))))
  const hit = byId.find((h) => h != null)
  if (hit) return hit
  const token = await getValidGmailAccessToken()
  const hits = await searchMessages(token, `in:sent "${orderRef(orderId)}" newer_than:7d`, 1, 15_000)
  return hits[0] ?? null
}

/**
 * Try to send one order's email. Safe to call from two places at once: the
 * try is claimed first, and before any second try Gmail's Sent is checked,
 * so one order never becomes two emails.
 */
export async function attemptSend(orderId: string, now: Date, minAgeMs: number): Promise<{ outcome: "sent" | "failed" | "busy" | "gone"; error?: string }> {
  const o = await db.purchaseOrder.findUnique({
    where: { id: orderId },
    select: { id: true, venue: true, trial: true, status: true, placedVia: true, emailSentAt: true, emailTriedAt: true, emailAttempts: true, emailError: true, emailTo: true, emailCc: true, emailSubject: true, emailBody: true, supplier: { select: { name: true } } },
  })
  if (!o || o.placedVia !== "EMAIL" || o.status !== "SUBMITTED" || o.emailSentAt) return { outcome: "gone" }
  if (!o.emailTo || !o.emailSubject || !o.emailBody) return { outcome: "failed", error: "The order has no email on it" }
  const sinceTry = o.emailTriedAt ? now.getTime() - o.emailTriedAt.getTime() : Infinity
  // A try is in the air (claimed, and neither sent nor failed yet), or the
  // last one may have gone (a timeout, a dropped line) and needs time to
  // show in Sent: never start a second beside it.
  if (tryInAir(o, now)) return { outcome: "busy" }
  // The scheduled run spaces its retries out; a person tapping Send again passes 0 and does not wait.
  if (sinceTry < minAgeMs) return { outcome: "busy" }
  // The switch as it stands this second, not as it stood when the run began:
  // a real order only goes while it is On, a trial's only during a trial.
  // An earlier try may have gone (a timeout, or no word at all): a later plain failure must not wipe that out.
  const doubt = mayHaveGone(o)
  const keep = (text: string) => (doubt ? `${text} (${DOUBT_MARK})` : text)
  const state = await getSendingState()
  if (o.trial ? state.mode !== "trial" : state.mode !== "live") {
    const error = keep("Supplier emails were switched off before this went")
    await db.purchaseOrder.updateMany({ where: { id: o.id, emailSentAt: null }, data: { emailError: error } })
    return { outcome: "failed", error }
  }
  const attempt = o.emailAttempts + 1
  // The claim. Only an order that is still an unsent email order: one a chef has just marked as ordered another way, or that was handed back, is left alone.
  const claim = await db.purchaseOrder.updateMany({
    where: { id: o.id, status: "SUBMITTED", placedVia: "EMAIL", emailSentAt: null, emailAttempts: o.emailAttempts },
    data: { emailAttempts: attempt, emailTriedAt: now, emailError: null },
  })
  if (claim.count !== 1) return { outcome: "busy" }
  const fail = async (error: string) => {
    await db.purchaseOrder.update({ where: { id: o.id }, data: { emailError: error.slice(0, 300) } })
    return { outcome: "failed" as const, error }
  }
  try {
    if (o.emailAttempts > 0) {
      const earlier = await findInSent(o.id, o.emailAttempts)
      if (earlier) {
        await db.purchaseOrder.update({ where: { id: o.id }, data: { emailSentAt: new Date(), emailGmailId: earlier.id, emailThreadId: earlier.threadId, emailError: null } })
        return { outcome: "sent" }
      }
    }
  } catch (e) {
    // Could not look in Sent: do not risk a second copy. Try again next run.
    // Nothing was sent on this try, so it is not counted as one.
    const error = `${keep("Could not check Sent")}: ${e instanceof Error ? e.message : String(e)}`
    await db.purchaseOrder.update({ where: { id: o.id }, data: { emailError: error.slice(0, 300), emailAttempts: o.emailAttempts } })
    return { outcome: "failed", error }
  }
  const messageId = orderMessageId(o.id, attempt)
  let ref: { id?: string; threadId?: string }
  try {
    ref = await deliver({ to: o.emailTo, cc: o.emailCc, subject: o.emailSubject, body: o.emailBody, messageId })
  } catch (e) {
    return fail(keep(e instanceof Error ? e.message : String(e)))
  }
  // Gmail has it. Whatever happens below, it is sent.
  try {
    await db.purchaseOrder.update({
      where: { id: o.id },
      data: { emailSentAt: new Date(), emailMessageId: messageId, emailGmailId: ref.id ?? null, emailThreadId: ref.threadId ?? null, emailError: null },
    })
  } catch (e) {
    // Could not write it down. The try stays "in the air", and the next one finds the email in Sent: no second copy, no false alarm.
    console.error("[supplier-orders] sent but not recorded", o.id, e)
    return { outcome: "busy" }
  }
  // Belt and braces: nothing may cancel or take over an order while its try is
  // in the air, but if that ever happened, say so loudly rather than let a
  // chef order it a second time.
  try {
    const after = await db.purchaseOrder.findUnique({ where: { id: o.id }, select: { status: true, placedVia: true } })
    if (after && o.venue && !o.trial && (after.status !== "SUBMITTED" || after.placedVia !== "EMAIL")) {
      await orderAlert(o.venue, `${o.supplier.name} DID get the order by email`, `${venueWord(o.venue)}: the email went through after all. Do not order it again. If you already have, ring ${o.supplier.name}.`)
    }
  } catch (e) {
    console.error("[supplier-orders] after-send check failed", o.id, e)
  }
  return { outcome: "sent" }
}

// ─── Telling the kitchen ────────────────────────────────────────────────────

const venueWord = (v: Venue) => ORDER_SITES[v]?.name.replace(/^Tarte\s+/, "") ?? v

/** A push to the venue's order devices, and (not in a trial) the GM's phone. */
export async function orderAlert(venue: Venue, title: string, body: string, opts: { trial?: boolean } = {}): Promise<{ devices: number; sent: number; told: number }> {
  const url = `/kitchen/order/sheet?venue=${venue}`
  const r = await sendOrderPush(venue, title, body, undefined, url)
  const gm = opts.trial ? { sent: 0 } : await sendGmPush(title, body, url).catch(() => ({ sent: 0 }))
  // `told`: how many devices really took it. Nought means nobody knows yet.
  return { ...r, told: r.sent + gm.sent }
}

/** Once per order: its email has not gone. */
async function alertUnsent(orderId: string): Promise<void> {
  const o = await db.purchaseOrder.findUnique({ where: { id: orderId }, select: { id: true, venue: true, trial: true, emailSentAt: true, emailAlertedAt: true, expectedDate: true, supplier: { select: { name: true } } } })
  if (!o || !o.venue || o.emailSentAt || o.emailAlertedAt) return
  // A trial: the chef places every order by hand anyway. A test email that has not reached our own inbox is ours to look at, not the kitchen's.
  if (o.trial) return
  const claim = await db.purchaseOrder.updateMany({ where: { id: o.id, emailAlertedAt: null }, data: { emailAlertedAt: new Date() } })
  if (claim.count !== 1) return
  const day = o.expectedDate ? ` for ${fmtDay(o.expectedDate.toISOString().slice(0, 10))}` : ""
  let told = 0
  try {
    told = (
      await orderAlert(
        o.venue,
        `${o.trial ? "TRIAL: " : ""}${o.supplier.name} order NOT sent`,
        `${venueWord(o.venue)}: the email${day} did not go. The app keeps trying. Open the order sheet. If you order another way, tap "I ordered it another way" so it is not sent twice.`,
        { trial: o.trial }
      )
    ).told
  } finally {
    // Nobody got it (no device has alerts on, or the push failed): it is not "alerted". The next run tries again.
    if (told === 0) await db.purchaseOrder.updateMany({ where: { id: o.id }, data: { emailAlertedAt: null } }).catch(() => undefined)
  }
}

// ─── The run ────────────────────────────────────────────────────────────────

export interface HeldReport {
  supplier: string
  supplierId: string
  venue: Venue
  outlet: string
  account: string | null
  why: "late" | "missed"
  wanted: string
  /** The delivery an email can still reach. */
  next: string
  lines: number
  depts: OrderDept[]
}

export interface DispatchReport {
  mode: SendingMode
  live: boolean
  since: string | null
  trigger: "approve" | "cron" | "preview"
  results: DispatchResult[]
  /** Batch lines on track, waiting for their time. */
  waiting: Array<{ supplier: string; supplierId: string; venue: Venue; outlet: string; lines: number; deliveryDate: string; sendAt: string | null; reason: string }>
  /** Lines the app will not send until a person decides. */
  held: HeldReport[]
  /** Orders whose email had not gone and what this run did about each. */
  retried: Array<{ orderId: string; supplier: string; venue: Venue | null; outcome: "sent" | "failed" | "busy" | "gone" | "released" }>
  nudges: Array<{ venue: Venue; title: string; devices: number; sent: number }>
  replies: number
  /** Anything that fell over in this run. One supplier failing never stops the rest. */
  errors: string[]
}

/**
 * Send what is due. `trigger`:
 *  - approve: a section just approved. Everything due at that venue goes
 *    now (a batch supplier only once its time has come).
 *  - cron: every 15 minutes. Retries orders whose email has not gone,
 *    sends what is due, chases what is held, nudges sections that have not
 *    approved, and reads the order threads for bounces and replies.
 *  - preview: never sends; for each email supplier and venue, the email it
 *    would send now (a sample of its items when nothing is approved).
 */
export async function dispatchSupplierOrders(p: {
  trigger: "approve" | "cron" | "preview"
  venue?: Venue
  now?: Date
  dry?: boolean
  by?: string
}): Promise<DispatchReport> {
  const now = p.now ?? new Date()
  const state = await getSendingState()
  const mode: RunMode = p.trigger === "preview" || p.dry || !state.active ? "dry" : state.mode === "trial" ? "trial" : "live"
  const suppliers = await loadEmailSuppliers()
  const report: DispatchReport = {
    mode: state.mode,
    live: mode === "live",
    since: state.since?.toISOString() ?? null,
    trigger: p.trigger,
    results: [],
    waiting: [],
    held: [],
    retried: [],
    nudges: [],
    replies: 0,
    errors: [],
  }
  const oops = (what: string, e: unknown) => {
    console.error(`[supplier-orders] ${what}`, e)
    report.errors.push(`${what}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300))
  }
  const housekeeping = p.trigger === "cron" && !p.dry
  // The run as a whole fell over (not just one supplier): it must not look healthy.
  let broke = false
  let groups = 0
  let fell = 0

  // First: orders already raised whose email has not gone. One past its
  // cut-off hands its lines back, so the loop below holds them for a person.
  if (housekeeping && mode !== "dry") {
    try {
      report.retried = await retryUnsent({ suppliers, now, trial: mode === "trial", since: state.since, oops })
    } catch (e) {
      oops("retry of unsent orders", e)
      broke = true
    }
  }

  for (const s of suppliers) {
    for (const [v, cfg] of Object.entries(s.venues) as Array<[Venue, EmailSupplierVenue]>) {
      if (p.venue && p.venue !== v) continue
      // Not confirmed: the chef places it himself. Only the preview shows what its email would look like.
      if (!s.confirmed && p.trigger !== "preview") continue
      // Each supplier and venue stands alone: one falling over never stops the others.
      let lines: PendingLine[]
      groups++
      try {
        lines = await pendingLines({ venue: v, supplierId: s.id, now, approvedSince: state.active ? approvedSince(state.since, s) : null })
      } catch (e) {
        oops(`${s.name} ${venueWord(v)}`, e)
        fell++
        continue
      }

      if (p.trigger === "preview") {
        try {
          const groups = lines.length ? groupByOutlet(cfg, lines) : [{ outlet: { account: cfg.account, name: cfg.name }, lines: await sampleLines(s.id, v) }]
          for (const g of groups) {
            report.results.push(await raiseAndSend({ supplier: s, venue: v, outlet: g.outlet, lines: g.lines, delivery: nextDelivery(cfg.schedule, now), extra: false, by: "preview", mode: "dry", now, sample: lines.length === 0 }))
          }
        } catch (e) {
          oops(`${s.name} ${venueWord(v)} preview`, e)
        }
        continue
      }

      for (const g of groupByOutlet(cfg, lines)) {
        try {
          const sentFor = await sentDeliveries({ venue: v, supplierId: s.id, account: g.outlet.account, trial: mode === "trial", now })
          const sort = sortPending(cfg.schedule, g.lines, now, sentFor)
          for (const why of ["late", "missed"] as const) {
            const held = sort.held.filter((h) => h.why === why)
            if (!held.length) continue
            report.held.push({
              supplier: s.name,
              supplierId: s.id,
              venue: v,
              outlet: g.outlet.name,
              account: g.outlet.account,
              why,
              wanted: held.map((h) => h.wanted).sort()[0],
              next: sort.delivery.date,
              lines: held.length,
              depts: [...new Set(held.map((h) => h.line.dept))],
            })
            if (housekeeping && mode === "live") {
              const newest = Math.max(...held.map((h) => h.line.approvedAt?.getTime() ?? 0))
              if (why === "missed" || now.getTime() - newest >= HELD_ALERT_AFTER_MS) {
                // A push that falls over must never stop this supplier's order going.
                const n = await alertHeld({ supplier: s, venue: v, why, wanted: held.map((h) => h.wanted).sort()[0], next: sort.delivery.date, trial: false, now }).catch(() => null)
                if (n) report.nudges.push(n)
              }
            }
          }
          if (!sort.ready.length) continue
          if (sort.waiting) {
            report.waiting.push({
              supplier: s.name,
              supplierId: s.id,
              venue: v,
              outlet: g.outlet.name,
              lines: sort.ready.length,
              deliveryDate: sort.delivery.date,
              sendAt: sort.delivery.sendAt?.toISOString() ?? null,
              reason: `goes at ${fmtTime(cfg.schedule.batchAt)}`,
            })
            continue
          }
          const by = p.trigger === "cron" ? (cfg.schedule.sendMode === "BATCH" && !sort.extra ? `Automatic (${fmtTime(cfg.schedule.batchAt)} order)` : "Automatic") : (p.by ?? "Order sheet")
          report.results.push(await raiseAndSend({ supplier: s, venue: v, outlet: g.outlet, lines: sort.ready, delivery: sort.delivery, extra: sort.extra, by, mode, now }))
        } catch (e) {
          // The order could not be raised. Its lines are still on the sheet as "not sent yet"; tell the kitchen once so nobody waits on it.
          oops(`${s.name} ${venueWord(v)}`, e)
          if (mode === "live") await alertStuck({ supplier: s, venue: v, trial: false, now }).catch(() => undefined)
        }
      }
    }
  }

  if (housekeeping) {
    if (mode !== "dry") {
      for (const fn of [() => nudgeUnapproved({ suppliers, now, since: state.since, trial: mode === "trial", only: p.venue }), () => sweepUnapproved({ now, trial: mode === "trial", only: p.venue })]) {
        try {
          report.nudges.push(...(await fn()))
        } catch (e) {
          console.error("[supplier-orders] nudge failed", e)
        }
      }
      try {
        report.replies = await watchReplies(now)
      } catch (e) {
        console.error("[supplier-orders] reply watch failed", e)
      }
    }
    // The heartbeat says "the sender is working". A run that could not read
    // its orders at all does not get one, so the pages show the sender as down.
    if (groups > 0 && fell === groups) broke = true
    if (!broke) await db.appSetting.upsert({ where: { key: HEARTBEAT_KEY }, create: { key: HEARTBEAT_KEY, value: now.toISOString() }, update: { value: now.toISOString() } })
  }
  return report
}

/** A handful of the supplier's items at the venue, one each: the preview when nothing is approved. */
async function sampleLines(supplierId: string, venue: Venue): Promise<PendingLine[]> {
  const items = await db.approvedSupplierItem.findMany({
    where: { supplierId, active: true, OR: [{ venues: { isEmpty: true } }, { venues: { has: venue } }] },
    orderBy: [{ supplierCode: { sort: "asc", nulls: "last" } }, { name: "asc" }],
    take: 4,
    select: { id: true, name: true, packSize: true, packPrice: true, supplierCode: true, ingredientId: true, dept: true },
  })
  return items.map((i) => ({
    id: `sample-${i.id}`,
    dept: i.dept ?? "KITCHEN",
    quantity: 1,
    note: null,
    approvedItemId: i.id,
    approvedAt: null,
    lateOkFor: null,
    item: { name: i.name, packSize: i.packSize, packPrice: Number(i.packPrice), supplierCode: i.supplierCode, ingredientId: i.ingredientId },
  }))
}

// ─── Orders whose email has not gone ────────────────────────────────────────

/**
 * Every order raised in the last few days whose email Gmail has not taken:
 * try again (Sent is checked first). Past the cut-off for its delivery the
 * email is no use any more: the order is cancelled and its lines go back
 * to the sheet as held, for a person to decide.
 */
async function retryUnsent(p: { suppliers: EmailSupplier[]; now: Date; trial: boolean; since: Date | null; oops: (what: string, e: unknown) => void }): Promise<DispatchReport["retried"]> {
  // Only orders raised since the switch last went on are sent again: nothing
  // from an older way of working is ever picked up and emailed. An older one
  // is still handed back at its cut-off, so it never sits claimed for good.
  const orders = await db.purchaseOrder.findMany({
    where: { placedVia: "EMAIL", status: "SUBMITTED", emailSentAt: null, trial: p.trial, submittedAt: { gte: lookbackDate(p.now) }, deptOrderLines: { some: {} } },
    select: { id: true, venue: true, supplierId: true, expectedDate: true, submittedAt: true, emailTriedAt: true, emailError: true, emailAttempts: true, supplier: { select: { name: true } } },
    orderBy: { submittedAt: "asc" },
  })
  const out: DispatchReport["retried"] = []
  for (const o of orders) {
    // One order falling over never stops the next.
    try {
      const es = p.suppliers.find((s) => s.id === o.supplierId)
      const cfg = o.venue ? es?.venues[o.venue] : undefined
      const date = o.expectedDate?.toISOString().slice(0, 10)
      const closes = cfg && date ? closesAt(deliveryOn(cfg.schedule, date)) : null
      // The app no longer emails this supplier here (taken off email, or unticked): it must not send, so the lines go back.
      const stopped = !es || !cfg || !es.confirmed
      if (stopped || (closes && p.now.getTime() >= closes.getTime())) {
        if (tryInAir(o, p.now)) {
          // A try is in the air this second, or one may just have gone. Leave it: the next run hands it back, or finds it sent.
          out.push({ orderId: o.id, supplier: o.supplier.name, venue: o.venue, outcome: "busy" })
          continue
        }
        // One last look in Sent before giving the lines back.
        const r = await checkSent(o.id)
        if (r === "sent") {
          out.push({ orderId: o.id, supplier: o.supplier.name, venue: o.venue, outcome: "sent" })
          await alertNowSent(o.id).catch(() => undefined)
          continue
        }
        // The stock matters most: it goes back to the sheet for a person even when Sent could not be read.
        const n = await releaseOrder(o.id, stopped ? "The app no longer emails this supplier" : "Not sent before the cut-off", p.now)
        out.push({ orderId: o.id, supplier: o.supplier.name, venue: o.venue, outcome: n > 0 ? "released" : "busy" })
        // But if a try may have gone and nobody could look, say so plainly: ring before ordering twice.
        if (n > 0 && r === "unknown" && mayHaveGone(o) && !p.trial && o.venue) await alertMaybeSent({ venue: o.venue, supplier: o.supplier.name }).catch(() => undefined)
        continue
      }
      // Raised before the switch last went on: not sent again by the app (its card says so, and Send again still works).
      if (p.since && o.submittedAt && o.submittedAt.getTime() < p.since.getTime()) continue
      const r = await attemptSend(o.id, p.now, RETRY_AFTER_MS)
      out.push({ orderId: o.id, supplier: o.supplier.name, venue: o.venue, outcome: r.outcome })
      if (r.outcome === "failed") await alertUnsent(o.id).catch(() => undefined)
      if (r.outcome === "sent") await alertNowSent(o.id).catch(() => undefined)
    } catch (e) {
      p.oops(`${o.supplier.name} unsent order`, e)
      await alertUnsent(o.id).catch(() => undefined)
    }
  }
  return out
}

/** Is it in Sent after all? Never sends. */
/**
 * One look in Gmail's Sent for an order whose email is not marked as gone,
 * sending nothing. "sent" = it is there (and is now marked so). Used before
 * an order is handed back or marked ordered another way.
 */
export async function checkSent(orderId: string): Promise<"sent" | "no" | "unknown"> {
  const o = await db.purchaseOrder.findUnique({ where: { id: orderId }, select: { id: true, emailAttempts: true, emailSentAt: true } })
  if (!o) return "no"
  if (o.emailSentAt) return "sent"
  if (o.emailAttempts === 0) return "no"
  let hit: { id: string; threadId: string } | null
  try {
    hit = await findInSent(o.id, o.emailAttempts)
  } catch (e) {
    // Sent could not be read: that is "do not know", never "not there".
    console.error("[supplier-orders] could not read Sent", o.id, e)
    return "unknown"
  }
  try {
    if (!hit) return "no"
    // Only an order that is still an unsent email order: never one a person has just taken over.
    const set = await db.purchaseOrder.updateMany({
      where: { id: o.id, status: "SUBMITTED", placedVia: "EMAIL", emailSentAt: null },
      data: { emailSentAt: new Date(), emailGmailId: hit.id, emailThreadId: hit.threadId, emailError: null },
    })
    return set.count === 1 ? "sent" : "no"
  } catch {
    return "unknown"
  }
}

/** An order handed back at its cut-off when nobody could confirm whether an earlier try went: say so, once. */
async function alertMaybeSent(p: { venue: Venue; supplier: string }): Promise<void> {
  await orderAlert(
    p.venue,
    `${p.supplier} order: ring them before you re-order`,
    `${venueWord(p.venue)}: the app could not confirm whether its email reached ${p.supplier}. Ring ${p.supplier} to check before you order it again.`
  )
}

/** After a "not sent" alert, the good news: it has gone, do not order it again. */
async function alertNowSent(orderId: string): Promise<void> {
  const o = await db.purchaseOrder.findUnique({ where: { id: orderId }, select: { venue: true, trial: true, emailAlertedAt: true, expectedDate: true, supplier: { select: { name: true } } } })
  if (!o?.venue || !o.emailAlertedAt) return
  const day = o.expectedDate ? ` for ${fmtDay(o.expectedDate.toISOString().slice(0, 10))}` : ""
  await orderAlert(o.venue, `${o.trial ? "TRIAL: " : ""}${o.supplier.name} order has now gone`, `${venueWord(o.venue)}: the email${day} went on a retry. No need to order it again.`, { trial: o.trial })
}

/**
 * Cancel an order whose email never went and hand its lines back to the
 * sheet. A line whose item already has a new waiting line on the same
 * request is folded into it (one waiting line per item).
 */
export async function releaseOrder(orderId: string, reason: string, now = new Date()): Promise<number> {
  return db.$transaction(
    async (tx) => {
      // Cancel first, and only an order that is still ours to cancel: an unsent
      // email order with no try in the air. One that is being sent this second
      // is left alone (its email may be landing), so an order never goes to
      // the supplier AND comes back to the sheet.
      const o = await tx.purchaseOrder.findUnique({ where: { id: orderId }, select: { emailTriedAt: true, emailError: true, emailAttempts: true } })
      if (!o || tryInAir(o, now)) return 0
      const cancelled = await tx.purchaseOrder.updateMany({
        // emailAttempts as just read: a try claimed since then bumps it, and this cancel then does nothing.
        where: { id: orderId, status: "SUBMITTED", placedVia: "EMAIL", emailSentAt: null, emailAttempts: o.emailAttempts },
        data: { status: "CANCELLED", emailError: reason },
      })
      if (cancelled.count !== 1) return 0
      const lines = await tx.deptOrderLine.findMany({ where: { purchaseOrderId: orderId } })
      for (const l of lines) {
        const open = await tx.deptOrderLine.findFirst({ where: { requestId: l.requestId, approvedItemId: l.approvedItemId, orderedAt: null } })
        if (open) {
          await tx.deptOrderLine.update({ where: { id: open.id }, data: { quantity: new Decimal(open.quantity).plus(l.quantity) } })
          await tx.deptOrderLine.delete({ where: { id: l.id } })
        } else {
          await tx.deptOrderLine.update({ where: { id: l.id }, data: { purchaseOrderId: null, orderedAt: null, lateOkFor: null } })
        }
      }
      return lines.length
    },
    { timeout: 20_000, maxWait: 10_000 }
  )
}

/** Once a day per supplier and venue: its order could not even be raised (a database fault), so it sits as "not sent yet". */
async function alertStuck(p: { supplier: EmailSupplier; venue: Venue; trial: boolean; now: Date }) {
  const key = `orderAlert:${p.venue}:${p.supplier.id}:stuck:${aestParts(p.now).date}`
  if (!(await once(key, p.now))) return
  let told = 0
  try {
    told = (
      await orderAlert(
        p.venue,
        `${p.trial ? "TRIAL: " : ""}${p.supplier.name} order NOT sent`,
        `${venueWord(p.venue)}: the app could not send it. Open the order sheet and tap Send now, or order it another way and tap "I ordered it another way".`,
        { trial: p.trial }
      )
    ).told
  } finally {
    // Nobody got it (or the push fell over): it is not "told". The next run tries again.
    if (told === 0) await db.appSetting.delete({ where: { key } }).catch(() => undefined)
  }
}

/** Once per supplier, venue, reason and wanted day: lines are held and nobody has decided. */
async function alertHeld(p: { supplier: EmailSupplier; venue: Venue; why: "late" | "missed"; wanted: string; next: string; trial: boolean; now: Date }) {
  const key = `orderAlert:${p.venue}:${p.supplier.id}:${p.why}:${p.wanted}`
  if (!(await once(key, p.now))) return null
  const title = `${p.trial ? "TRIAL: " : ""}${p.supplier.name} order NOT sent`
  const body =
    p.why === "late"
      ? `${venueWord(p.venue)}: it was approved after ${p.supplier.name}'s email cut-off for ${fmtDay(p.wanted)}. Open the order sheet and choose: email it for ${fmtDay(p.next)}, or order it another way.`
      : `${venueWord(p.venue)}: the order for ${fmtDay(p.wanted)} did not go in time. Open the order sheet and choose: email it for ${fmtDay(p.next)}, or order it another way now.`
  let r: { devices: number; sent: number; told: number } | null = null
  try {
    r = await orderAlert(p.venue, title, body, { trial: p.trial })
  } finally {
    // Nobody got it (or the push fell over): it is not "told". The next run tries again.
    if (!r || r.told === 0) await db.appSetting.delete({ where: { key } }).catch(() => undefined)
  }
  return { venue: p.venue, title, devices: r.devices, sent: r.sent }
}

// ─── Nudges: entered but not approved ───────────────────────────────────────

async function once(key: string, now: Date): Promise<boolean> {
  if (await db.appSetting.findUnique({ where: { key } })) return false
  try {
    await db.appSetting.create({ data: { key, value: now.toISOString() } })
    return true
  } catch {
    return false
  }
}

const deptList = (depts: OrderDept[]) => {
  const names = depts.map((d) => DEPT_LABEL[d])
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
}

/**
 * An hour before a confirmed supplier's order closes (its batch time, or
 * its cut-off): a push when a section has that supplier's items on today's
 * order and has not approved it, and for a batch supplier when nothing at
 * all is on tomorrow's order. Once per supplier, venue and delivery.
 */
async function nudgeUnapproved(p: { suppliers: EmailSupplier[]; now: Date; since: Date | null; trial: boolean; only?: Venue }): Promise<DispatchReport["nudges"]> {
  const out: DispatchReport["nudges"] = []
  const today = todayDate(p.now)
  for (const s of p.suppliers) {
    if (!s.confirmed) continue
    for (const [v, cfg] of Object.entries(s.venues) as Array<[Venue, EmailSupplierVenue]>) {
      if (p.only && p.only !== v) continue
      const d = nextDelivery(cfg.schedule, p.now)
      const deadline = d.sendAt ?? d.cutoffAt
      if (!deadline) continue
      const left = deadline.getTime() - p.now.getTime()
      if (left <= 0 || left > NUDGE_WINDOW_MS) continue
      const open = await db.deptOrderLine.findMany({
        where: { orderedAt: null, item: { supplierId: s.id }, request: { venue: v, status: "OPEN", requestDate: today } },
        select: { request: { select: { dept: true } } },
      })
      const depts = [...new Set(open.map((l) => l.request.dept))]
      const when = fmtDeadline(deadline, p.now)
      let title: string | null = null
      let body = ""
      if (depts.length) {
        title = `${s.name} order closes ${when}`
        body = `${venueWord(v)}: ${deptList(depts)} ${depts.length === 1 ? "has" : "have"} ${s.name} items on today's order and ${depts.length === 1 ? "has" : "have"} not approved it. Approve before ${fmtDeadline(deadline, p.now)} for delivery ${fmtDay(d.date)}.`
      } else if (cfg.schedule.sendMode === "BATCH" && d.date === addDays(aestParts(p.now).date, 1)) {
        const any = await db.deptOrderLine.count({ where: { item: { supplierId: s.id }, request: { venue: v, status: "APPROVED", requestDate: { gte: lookbackDate(p.now) } }, OR: [{ orderedAt: null }, { purchaseOrder: { expectedDate: new Date(`${d.date}T00:00:00Z`) } }] } })
        if (any === 0) {
          title = `Nothing on ${s.name} for ${fmtDay(d.date)} yet`
          body = `${venueWord(v)}: the ${s.name} order goes ${when}. Approve your section's order before then.`
        }
      }
      if (!title) continue
      const key = `orderNudge:${v}:${s.id}:${d.date}`
      if (!(await once(key, p.now))) continue
      const r = await sendOrderPush(v, `${p.trial ? "TRIAL: " : ""}${title}`, body).catch(() => ({ devices: 0, sent: 0 }))
      // Nobody got it: the next run tries again.
      if (r.sent === 0) await db.appSetting.delete({ where: { key } }).catch(() => undefined)
      out.push({ venue: v, title, ...r })
    }
  }
  return out
}

/** 6pm: a section put items on today's order and never approved it, so nothing on it has been ordered. */
async function sweepUnapproved(p: { now: Date; trial: boolean; only?: Venue }): Promise<DispatchReport["nudges"]> {
  const { date, minutes } = aestParts(p.now)
  if (minutes < SWEEP_FROM_MIN || minutes >= SWEEP_TO_MIN) return []
  const open = await db.deptOrderRequest.findMany({
    where: { status: "OPEN", requestDate: todayDate(p.now), lines: { some: {} }, ...(p.only ? { venue: p.only } : {}) },
    select: { venue: true, dept: true },
  })
  const out: DispatchReport["nudges"] = []
  for (const v of [...new Set(open.map((r) => r.venue))]) {
    if (!ORDER_SITES[v]) continue
    if (!(await once(`orderSweep:${v}:${date}`, p.now))) continue
    const depts = open.filter((r) => r.venue === v).map((r) => r.dept)
    const title = `${deptList(depts)} order not approved`
    const r = await orderAlert(v, `${p.trial ? "TRIAL: " : ""}${title}`, `${venueWord(v)}: items are on today's order but it was never approved, so nothing on it has been ordered. Open Ordering and approve it, or order another way.`, { trial: p.trial })
    out.push({ venue: v, title, ...r })
  }
  return out
}

// ─── Bounces and supplier replies ───────────────────────────────────────────

/**
 * Read the thread of each order emailed in the last few days. A bounce
 * marks the order as not delivered and alerts the kitchen; a reply from
 * the supplier ("out of stock", "can't do Friday") is put on the order
 * sheet and pushed. Returns how many new things it found.
 */
export async function watchReplies(now: Date): Promise<number> {
  if (fakeTransport()) return 0
  const orders = await db.purchaseOrder.findMany({
    where: { placedVia: "EMAIL", status: "SUBMITTED", trial: false, emailSentAt: { gte: lookbackDate(now) } },
    select: { id: true, venue: true, emailThreadId: true, emailAttempts: true, emailSentAt: true, emailBouncedAt: true, replyAt: true, expectedDate: true, supplier: { select: { name: true } } },
    orderBy: { emailSentAt: "desc" },
    take: 60,
  })
  let found = 0
  for (const o of orders) {
    if (!o.venue) continue
    if (!o.emailThreadId) {
      // Sent, but Gmail's answer carried no thread: find it in Sent, or its bounce would never be seen.
      try {
        const hit = await findInSent(o.id, Math.max(1, o.emailAttempts))
        if (hit) {
          await db.purchaseOrder.update({ where: { id: o.id }, data: { emailGmailId: hit.id, emailThreadId: hit.threadId } })
          o.emailThreadId = hit.threadId
        }
      } catch (e) {
        console.error("[supplier-orders] thread lookup failed", o.id, e)
      }
    }
    if (!o.emailThreadId) continue
    let msgs
    try {
      msgs = await threadMessages(o.emailThreadId)
    } catch (e) {
      console.error("[supplier-orders] thread read failed", o.id, e)
      continue
    }
    const incoming = msgs.filter((m) => !m.sent)
    const kinds = incoming.map((m) => ({ m, kind: classifyReply(m.from, m.subject) }))
    const bounce = kinds.find((k) => k.kind === "bounce")
    const reply = kinds.filter((k) => k.kind === "reply").pop()
    const day = o.expectedDate ? ` for ${fmtDay(o.expectedDate.toISOString().slice(0, 10))}` : ""
    if (bounce && !o.emailBouncedAt) {
      await db.purchaseOrder.update({ where: { id: o.id }, data: { emailBouncedAt: bounce.m.at, emailError: `Bounced: ${bounce.m.snippet.slice(0, 200)}`, replyCheckedAt: now } })
      await orderAlert(o.venue, `${o.supplier.name} did NOT get the order`, `${venueWord(o.venue)}: the email${day} bounced back. Order it another way now, then tap "I ordered it another way" on the order sheet.`)
      found++
      continue
    }
    if (reply && (!o.replyAt || reply.m.at.getTime() > o.replyAt.getTime())) {
      await db.purchaseOrder.update({ where: { id: o.id }, data: { replyAt: reply.m.at, replyFrom: reply.m.from.slice(0, 120), replySnippet: reply.m.snippet.slice(0, 300), replyCheckedAt: now } })
      await sendOrderPush(o.venue, `${o.supplier.name} replied about the order${day}`, reply.m.snippet.slice(0, 160) || "Open the order sheet to read it.", undefined, `/kitchen/order/sheet?venue=${o.venue}`)
      found++
      continue
    }
    await db.purchaseOrder.update({ where: { id: o.id }, data: { replyCheckedAt: now } })
  }
  return found
}

// ─── Push to the venue's order devices ──────────────────────────────────────

export async function sendOrderPush(venue: Venue, title: string, body: string, only?: string, url?: string): Promise<{ devices: number; sent: number }> {
  const pub = pushPublicKey()
  if (!pub || !process.env.VAPID_PRIVATE_KEY) return { devices: 0, sent: 0 }
  webpush.setVapidDetails("mailto:accounts@tarte.com.au", pub, process.env.VAPID_PRIVATE_KEY)
  const subs = await db.orderPushSub.findMany({ where: only ? { endpoint: only } : { venue } })
  let sent = 0
  for (const s of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ title, body, url: url ?? `/kitchen/order?venue=${venue}` }),
        { TTL: 6 * 60 * 60 }
      )
      sent++
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode
      if (code === 404 || code === 410) await db.orderPushSub.delete({ where: { id: s.id } }).catch(() => undefined)
    }
  }
  return { devices: subs.length, sent }
}
