/**
 * One-stop ordering (Chloe, 4 Dec 2026: "when they click submit it will
 * auto send to relevant supplier for the relevant products"): the chef
 * approves a section's order once, and each supplier that takes email gets
 * its own order, with no second tap.
 *
 *  - Only lines a person approved are ever sent, and only lines approved
 *    after sending was switched on (so switching it on never sends a
 *    backlog of orders already placed by hand).
 *  - ON_APPROVE suppliers go as soon as a section approves; the 15-minute
 *    cron sends anything an approve did not (a Gmail hiccup).
 *  - BATCH suppliers (Bidfood) go once at their batch time for the next
 *    delivery (schedule.ts).
 *  - Each order is a fresh SUBMITTED PurchaseOrder: placedVia EMAIL,
 *    expectedDate = the delivery date, the email snapshot on it. Lines are
 *    claimed before sending, so two runs never send the same line twice.
 *  - Sending is OFF until an owner switches it on (AppSetting
 *    supplierOrderSending = "live:<when>"). Off, every run is a dry run:
 *    it writes nothing, sends nothing and returns the emails it would send.
 *
 * Claude never places an order: this sends only what a person approved,
 * and only once Chloe has said go.
 */
import Decimal from "decimal.js"
import webpush from "web-push"
import type { Venue } from "@/generated/prisma/client"
import { db } from "@/lib/db"
import { sendEmail } from "@/lib/gmail/send"
import { pushPublicKey } from "@/lib/gm/push"
import { supplierOrderDryRunForced } from "./channels"
import { emailSupplierFrom, mergeLines, ORDER_SITES, parseSending, type EmailSupplier, type PendingLine } from "./dispatch-rules"

export { ORDER_SITES, parseSending, emailSupplierFrom, mergeLines }
export type { EmailSupplier, PendingLine }
import { addDays, aestParts, batchState, fmtDay, fmtTime, nextDelivery, type Delivery } from "./schedule"
import { supplierOrderEmail } from "./supplier-email"

export const SENDING_KEY = "supplierOrderSending"
/** Our books name the platform; the email greets the business. */
const GREETING: Record<string, string> = { EasyVend: "Independent Dairy Co" }
/** Lines approved in the last few days are still eligible (a Bidfood line approved after Friday's batch goes on Saturday's). */
const LOOKBACK_DAYS = 3
/** 2:30pm Brisbane: nudge if nothing is approved for tomorrow's batch delivery. */
const NUDGE_FROM_MIN = 14 * 60 + 30
const NUDGE_TO_MIN = 14 * 60 + 45

// ─── The switch ─────────────────────────────────────────────────────────────

export interface SendingState {
  live: boolean
  since: Date | null
  /** Forced off by SUPPLIER_ORDER_DRY_RUN on the server. */
  forcedOff: boolean
}

export async function getSendingState(): Promise<SendingState> {
  const row = await db.appSetting.findUnique({ where: { key: SENDING_KEY } })
  const forcedOff = supplierOrderDryRunForced()
  const p = parseSending(row?.value)
  return { live: p.live && !forcedOff, since: p.since, forcedOff }
}

export async function setSendingState(live: boolean, now = new Date()): Promise<void> {
  const value = live ? `live:${now.toISOString()}` : "test"
  await db.appSetting.upsert({ where: { key: SENDING_KEY }, create: { key: SENDING_KEY, value }, update: { value } })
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
    },
  })
  return rows.map(emailSupplierFrom).filter((s): s is EmailSupplier => s != null)
}

// ─── Lines waiting to go ────────────────────────────────────────────────────

function todayDate(now: Date): Date {
  return new Date(`${aestParts(now).date}T00:00:00Z`)
}

/**
 * Approved, unsent lines for a supplier at a venue. `onlyToday`: today's
 * requests only (ON_APPROVE suppliers and the manual Send: an old line was
 * most likely phoned in already). BATCH suppliers look back a few days so a
 * line approved after the batch goes on the next one.
 */
export async function pendingLines(p: { venue: Venue; supplierId: string; now: Date; approvedSince: Date | null; onlyToday?: boolean }): Promise<PendingLine[]> {
  const since = p.onlyToday ? todayDate(p.now) : new Date(todayDate(p.now).getTime() - LOOKBACK_DAYS * 86_400_000)
  const rows = await db.deptOrderLine.findMany({
    where: {
      orderedAt: null,
      item: { supplierId: p.supplierId },
      request: {
        venue: p.venue,
        status: "APPROVED",
        requestDate: { gte: since },
        ...(p.approvedSince ? { approvedAt: { gte: p.approvedSince } } : {}),
      },
    },
    include: {
      request: { select: { dept: true } },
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
    item: {
      name: r.item.name,
      packSize: r.item.packSize,
      packPrice: Number(r.item.packPrice),
      supplierCode: r.item.supplierCode,
      ingredientId: r.item.ingredientId,
    },
  }))
}

/** Delivery dates this supplier's emailed orders already cover at the venue (BATCH: one batch per delivery). */
async function sentDeliveries(venue: Venue, supplierId: string, now: Date): Promise<Set<string>> {
  const rows = await db.purchaseOrder.findMany({
    where: { venue, supplierId, placedVia: "EMAIL", status: "SUBMITTED", expectedDate: { gte: todayDate(now) } },
    select: { expectedDate: true },
  })
  return new Set(rows.flatMap((r) => (r.expectedDate ? [r.expectedDate.toISOString().slice(0, 10)] : [])))
}

// ─── Raise and send one supplier's order ────────────────────────────────────

export interface DispatchResult {
  supplier: string
  venue: Venue
  to: string
  cc: string | null
  deliveryDate: string
  subject: string
  body: string
  lines: number
  missingCodes: number
  /** sent = emailed; dry = would have sent; failed = order raised, email did not go; skipped = nothing left to claim. */
  outcome: "sent" | "dry" | "failed" | "skipped"
  orderId?: string
  sample?: boolean
  error?: string
}

function buildEmail(s: EmailSupplier, venue: Venue, delivery: Delivery, merged: ReturnType<typeof mergeLines>) {
  const site = ORDER_SITES[venue]!
  return supplierOrderEmail({
    supplierName: s.name,
    greeting: GREETING[s.name] ?? null,
    venueName: site.name,
    address: site.address,
    account: s.venues[venue]?.account ?? null,
    deliveryDate: delivery.date,
    lines: merged.map((m) => ({ code: m.supplierCode, name: m.name, packSize: m.packSize, quantity: m.quantity, note: m.note })),
  })
}

export async function raiseAndSend(p: {
  supplier: EmailSupplier
  venue: Venue
  lines: PendingLine[]
  delivery: Delivery
  by: string
  live: boolean
  now: Date
  sample?: boolean
}): Promise<DispatchResult> {
  const { supplier: s, venue, delivery } = p
  const merged = mergeLines(p.lines)
  const preview = buildEmail(s, venue, delivery, merged)
  const base = {
    supplier: s.name,
    venue,
    to: s.to,
    cc: s.cc,
    deliveryDate: delivery.date,
    subject: preview.subject,
    body: preview.body,
    lines: merged.length,
    missingCodes: merged.filter((m) => !m.supplierCode?.trim()).length,
    sample: p.sample,
  }
  if (!p.live || p.sample) return { ...base, outcome: "dry" }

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
    await tx.deptOrderLine.updateMany({ where: { id: { in: ids }, orderedAt: null }, data: { purchaseOrderId: order.id, orderedAt: p.now } })
    const claimed = new Set((await tx.deptOrderLine.findMany({ where: { purchaseOrderId: order.id }, select: { id: true } })).map((c) => c.id))
    const mine = p.lines.filter((l) => claimed.has(l.id))
    if (mine.length === 0) {
      // Nothing left: undo the empty order inside the same transaction.
      await tx.purchaseOrder.delete({ where: { id: order.id } })
      return null
    }
    const finalLines = mergeLines(mine)
    const email = buildEmail(s, venue, delivery, finalLines)
    let subtotal = 0
    for (const m of finalLines) {
      const lineTotal = Math.round(m.packPrice * m.quantity * 100) / 100
      subtotal += lineTotal
      await tx.purchaseOrderLine.create({
        data: {
          orderId: order.id,
          description: m.packSize ? `${m.name} (${m.packSize})` : m.name,
          quantity: new Decimal(m.quantity),
          unit: "pack",
          unitPrice: new Decimal(m.packPrice),
          lineTotal: new Decimal(lineTotal),
          ingredientId: m.ingredientId,
          note: m.supplierCode ? `code ${m.supplierCode}` : null,
        },
      })
    }
    await tx.purchaseOrder.update({
      where: { id: order.id },
      data: {
        status: "SUBMITTED",
        submittedAt: p.now,
        submittedBy: p.by,
        subtotal: new Decimal(Math.round(subtotal * 100) / 100),
        emailSubject: email.subject,
        emailBody: email.body,
        emailTo: s.to,
        emailCc: s.cc,
        placedVia: "EMAIL",
      },
    })
    return { orderId: order.id, email, count: finalLines.length }
  })
  if (!raised) return { ...base, outcome: "skipped" }
  const { orderId, email, count } = raised
  const done = { ...base, subject: email.subject, body: email.body, lines: count, orderId }
  try {
    await sendEmail({ to: s.to, cc: s.cc ?? undefined, subject: email.subject, body: email.body })
    await db.purchaseOrder.update({ where: { id: orderId }, data: { emailSentAt: new Date() } })
    return { ...done, outcome: "sent" }
  } catch (e) {
    // The order stands (lines stay claimed, so nothing goes twice); the
    // sheet shows it as not emailed and admin Orders resends it to the
    // order address on it.
    return { ...done, outcome: "failed", error: e instanceof Error ? e.message : String(e) }
  }
}

// ─── The run ────────────────────────────────────────────────────────────────

export interface DispatchReport {
  live: boolean
  since: string | null
  trigger: "approve" | "cron" | "preview"
  results: DispatchResult[]
  waiting: Array<{ supplier: string; venue: Venue; lines: number; reason: string }>
  nudges: Array<{ supplier: string; venue: Venue; deliveryDate: string; devices: number; sent: number }>
}

/**
 * Send what is due. `trigger`:
 *  - approve: ON_APPROVE suppliers at that venue only (a section just approved).
 *  - cron: everything due, BATCH suppliers at their time, and the 2:30pm nudge.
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
  const live = state.live && !p.dry && p.trigger !== "preview"
  const suppliers = await loadEmailSuppliers()
  const report: DispatchReport = { live, since: state.since?.toISOString() ?? null, trigger: p.trigger, results: [], waiting: [], nudges: [] }

  for (const s of suppliers) {
    for (const [v, cfg] of Object.entries(s.venues) as Array<[Venue, NonNullable<EmailSupplier["venues"][Venue]>]>) {
      if (p.venue && p.venue !== v) continue
      const lines = await pendingLines({
        venue: v,
        supplierId: s.id,
        now,
        approvedSince: state.live ? state.since : null,
        onlyToday: cfg.schedule.sendMode === "ON_APPROVE",
      })

      if (p.trigger === "preview") {
        const delivery = cfg.schedule.sendMode === "BATCH" ? batchState(cfg.schedule, now, await sentDeliveries(v, s.id, now)).delivery : nextDelivery(cfg.schedule, now)
        const use = lines.length ? lines : await sampleLines(s.id, v)
        report.results.push(await raiseAndSend({ supplier: s, venue: v, lines: use, delivery, by: "preview", live: false, now, sample: lines.length === 0 }))
        continue
      }

      if (cfg.schedule.sendMode === "ON_APPROVE") {
        if (lines.length === 0) continue
        report.results.push(await raiseAndSend({ supplier: s, venue: v, lines, delivery: nextDelivery(cfg.schedule, now), by: p.by ?? "Order sheet", live, now }))
        continue
      }

      // BATCH: only the cron sends it, at its time.
      if (p.trigger !== "cron") {
        if (lines.length) report.waiting.push({ supplier: s.name, venue: v, lines: lines.length, reason: `goes at ${fmtTime(cfg.schedule.batchAt)}` })
        continue
      }
      const st = batchState(cfg.schedule, now, await sentDeliveries(v, s.id, now))
      if (st.state === "send" && lines.length) {
        report.results.push(await raiseAndSend({ supplier: s, venue: v, lines, delivery: st.delivery, by: "Order sheet (3:30pm batch)", live, now }))
      } else if (lines.length) {
        report.waiting.push({ supplier: s.name, venue: v, lines: lines.length, reason: st.state === "gone" ? `next batch for ${fmtDay(st.next.date)}` : `goes at ${fmtTime(cfg.schedule.batchAt)}` })
      }
      if (live && st.state === "waiting") {
        const n = await maybeNudge({ supplier: s, venue: v, delivery: st.delivery, lines: lines.length, now })
        if (n) report.nudges.push(n)
      }
    }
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
    item: { name: i.name, packSize: i.packSize, packPrice: Number(i.packPrice), supplierCode: i.supplierCode, ingredientId: i.ingredientId },
  }))
}

// ─── 2:30pm nudge ───────────────────────────────────────────────────────────

/**
 * At 2:30pm, when tomorrow is a batch delivery and nothing is approved for
 * it yet, a push to the iPads and phones that turned ordering reminders on
 * for that venue. Once per supplier, venue and delivery.
 */
async function maybeNudge(p: { supplier: EmailSupplier; venue: Venue; delivery: Delivery; lines: number; now: Date }) {
  const { date, minutes } = aestParts(p.now)
  if (minutes < NUDGE_FROM_MIN || minutes >= NUDGE_TO_MIN) return null
  if (p.delivery.date !== addDays(date, 1) || p.lines > 0) return null
  const key = `orderNudge:${p.venue}:${p.supplier.id}:${p.delivery.date}`
  const done = await db.appSetting.findUnique({ where: { key } })
  if (done) return null
  await db.appSetting.create({ data: { key, value: p.now.toISOString() } })
  const r = await sendOrderPush(
    p.venue,
    `${p.supplier.name} order goes at ${fmtTime(p.supplier.venues[p.venue]?.schedule.batchAt)}`,
    `Nothing is approved for ${fmtDay(p.delivery.date)} yet. Approve your section's order before ${fmtTime(p.supplier.venues[p.venue]?.schedule.batchAt)}.`
  )
  return { supplier: p.supplier.name, venue: p.venue, deliveryDate: p.delivery.date, ...r }
}

export async function sendOrderPush(venue: Venue, title: string, body: string, only?: string): Promise<{ devices: number; sent: number }> {
  const pub = pushPublicKey()
  if (!pub || !process.env.VAPID_PRIVATE_KEY) return { devices: 0, sent: 0 }
  webpush.setVapidDetails("mailto:accounts@tarte.com.au", pub, process.env.VAPID_PRIVATE_KEY)
  const subs = await db.orderPushSub.findMany({ where: only ? { endpoint: only } : { venue } })
  let sent = 0
  for (const s of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ title, body, url: `/kitchen/order?venue=${venue}` }),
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
