"use server"

import { assertPage, assertTier, getTier, hasTier } from "@/lib/tier-auth"
import { getPerson } from "@/lib/person-session"
import { mayEditPar, parsePar } from "@/lib/dept-par"

import { db } from "@/lib/db"
import { revalidatePath } from "next/cache"
import Decimal from "decimal.js"
import type { OrderDept, Venue } from "@/generated/prisma/client"
import { ORDER_DEPTS, DEPT_LABEL, deptForItem } from "@/lib/departments"
import { orderEmailSnapshot } from "@/lib/orders/order-email"
import { findOrCreateTodayDraftOrder } from "@/lib/actions/order-checklist"
import { isManagerAuthed } from "@/lib/manager-auth"
import { loadOrderInsights, type InsightItem, type OrderInsights, type SupplierOrderInfo } from "@/lib/ordering/insights"
import {
  emailOrderTarget,
  isEmailAddress,
  isOrderChannel,
  orderText,
  placeInstruction,
  placedViaFor,
  supplierOrderDryRunForced,
} from "@/lib/ordering/channels"
import { VENUE_LABEL } from "@/lib/venues"
import { dispatchSupplierOrders, getSendingState, loadEmailSuppliers, pendingLines, raiseAndSend, sendOrderPush, setSendingState } from "@/lib/ordering/dispatch"
import { batchState, cutoffText, fmtDay, fmtTime, nextDelivery, parseHm } from "@/lib/ordering/schedule"

// ------------------------------------------------------------------
// Department ordering.
//
//   1. Each department has its own order form in staff tools, holding only
//      that department's items across every supplier. Anyone on the section
//      can add quantities through the day; it saves as they go.
//   2. At close the department head reviews and approves (or taps "nothing
//      needed today" for an empty day).
//   3. Once every active department at the venue is in, the end-of-day sheet
//      regroups all approved lines BY SUPPLIER and sends one order each, so
//      Bidfood gets a single order covering four departments, not four
//      emails. Sending reuses the existing PurchaseOrder + Gmail flow.
// ------------------------------------------------------------------

function todayAest(): Date {
  const now = new Date()
  const aest = new Date(now.getTime() + 10 * 60 * 60 * 1000)
  aest.setUTCHours(0, 0, 0, 0)
  return new Date(aest.toISOString().split("T")[0])
}

// ─── Types ──────────────────────────────────────────────────────────────────

export type DeptCard = {
  dept: OrderDept
  ownerName: string | null
  /** Items on this department's forms across all suppliers. */
  itemCount: number
  /** Lines with a quantity on today's request. */
  requestedLines: number
  total: number
  status: "NOT_STARTED" | "OPEN" | "APPROVED"
  approvedBy: string | null
  approvedAt: string | null
}

export type DeptHub = {
  venue: Venue
  dateLabel: string
  depts: DeptCard[]
  /** True once every active department has approved today. */
  allIn: boolean
  /** Suppliers with at least one approved line waiting to be sent. */
  suppliersWaiting: number
  suppliersSent: number
  /** Dollar figures are for managers. False = every amount arrives as 0. */
  showPrices: boolean
}

export type DeptFormRow = {
  approvedItemId: string
  name: string
  packSize: string | null
  packPrice: number
  unit: string | null
  category: string | null
  supplierId: string
  supplierName: string
  quantity: number | null
  note: string | null
  enteredBy: string | null
  /** Set once the line has gone out on an order, locks the row. */
  orderedAt: string | null
  /** Par level in packs for this venue, set by the department head. Null = none set. */
  par: number | null
  /** FORM = order form or quote; INVOICE = the latest price we were charged. */
  priceSource: "FORM" | "INVOICE"
  /** INVOICE rows: the invoice date the price is from (yyyy-mm-dd). */
  priceDate: string | null
  /** Usual for the day this order lands, at this week's trade. Null = no regular pattern. */
  usual: number | null
  /** Suggested packs for that day. Null = no suggestion. */
  suggested: number | null
  /** A usual week at this week's trade, for items with no regular day. */
  weekly: number | null
  /** Plain-words flags: the sheet says another supplier, cheaper elsewhere, dearer pack. */
  flags: string[]
}

/** What the order pages need about each supplier to show the money and the delivery day. */
export type OrderSupplierInfo = Pick<SupplierOrderInfo, "canonical" | "weekToDate" | "delivery" | "placed">

/**
 * The money panel. Only for viewers who see prices (managers). Null when
 * hidden or when Live spend could not be read.
 */
export type OrderMoney = {
  leftToSpend: number | null
  stillToCome: Array<{ supplier: string; byDay: number[] }>
  /** Today, 0 = Wed (orderBudget's todayIdx). */
  todayIdx: number
  /** Other sections' lines today, not sent yet, per supplier id (dept form only). */
  otherSections: Record<string, number>
}

export type DeptForm = {
  venue: Venue
  dept: OrderDept
  ownerName: string | null
  requestId: string | null
  status: "NOT_STARTED" | "OPEN" | "APPROVED"
  approvedBy: string | null
  notes: string | null
  rows: DeptFormRow[]
  /** False = packPrice arrives as 0 on every row. */
  showPrices: boolean
  /** True for the department head (and the owner): the Par column is editable. */
  canEditPar: boolean
  /** This week's forecast against a usual week, percent. Null = no forecast. */
  tradePct: number | null
  suppliers: Record<string, OrderSupplierInfo>
  money: OrderMoney | null
}

export type EodSupplierLine = {
  approvedItemId: string
  /** The supplier's product code (printed on emailed orders). */
  code: string | null
  name: string
  packSize: string | null
  packPrice: number
  quantity: number
  lineTotal: number
  /** Which departments asked, and how much each wanted. */
  contributions: Array<{ dept: OrderDept; quantity: number; by: string | null; note: string | null }>
}

export type EodSupplierOrder = {
  supplierId: string
  supplierName: string
  supplierEmail: string | null
  deliveryDays: number[]
  orderCutoffHour: number | null
  lines: EodSupplierLine[]
  total: number
  depts: OrderDept[]
  /** Set once this supplier's order has been sent today. */
  sent: { orderId: string; at: string; by: string | null; emailed: boolean; placedVia: string | null } | null
  /** Where the app may email this order. Null = the chef places it himself. */
  emailTo: string | null
  /** The line telling the chef where this one goes. */
  placeHow: string
  /** The order as text, to paste into an app, a text or an email. */
  orderText: string
  /** Email suppliers set up at this venue: how and when the order goes. */
  auto: {
    mode: "ON_APPROVE" | "BATCH"
    cutoff: string
    status: string
    /** The email for the next delivery has gone (or its cut-off passed). */
    late: boolean
    deliveryDate: string
    cc: string | null
    account: string | null
    /** Lines on the order with no supplier product code. */
    missingCodes: number
  } | null
}

export type EodSheet = {
  venue: Venue
  dateLabel: string
  /** Departments that haven't approved yet, blocking the send. */
  waitingOn: Array<{ dept: OrderDept; ownerName: string | null }>
  suppliers: EodSupplierOrder[]
  grandTotal: number
  /** False = every price and total arrives as 0. */
  showPrices: boolean
  tradePct: number | null
  suppliersInfo: Record<string, OrderSupplierInfo>
  money: OrderMoney | null
  /** Supplier emails: live = sent for real; off = test mode, nothing goes. */
  sending: { live: boolean; forcedOff: boolean }
}

// ─── Shared loaders ─────────────────────────────────────────────────────────

async function activeDepts(venue: Venue) {
  const owners = await db.deptOrderOwner.findMany({ where: { venue } })
  const byDept = new Map(owners.map((o) => [o.dept, o]))
  return ORDER_DEPTS.filter((d) => byDept.get(d)?.active !== false).map((d) => ({
    dept: d,
    ownerName: byDept.get(d)?.ownerName ?? null,
  }))
}

/**
 * Every active approved item, tagged with the department that orders it.
 * Explicit `dept` wins; otherwise the category default keeps brand-new
 * items on somebody's form instead of nowhere.
 */
async function itemsByDept(venue?: Venue) {
  const items = await db.approvedSupplierItem.findMany({
    // Order-form rows are for every venue; invoice-priced rows for the venues that buy them.
    where: venue ? { active: true, OR: [{ venues: { isEmpty: true } }, { venues: { has: venue } }] } : { active: true },
    include: { supplier: { select: { id: true, name: true } } },
    orderBy: [{ category: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
  })
  return items.map((it) => ({ ...it, resolvedDept: deptForItem(it) }))
}

function dateLabel(d: Date) {
  return d.toLocaleDateString("en-AU", {
    weekday: "long",
    day: "numeric",
    month: "long",
  })
}

// ─── Hub: one card per department ───────────────────────────────────────────

export async function getDeptOrderHub(venue: Venue): Promise<DeptHub> {
  await assertTier("STAFF") // every chef orders for their section (Chloe, 12 Oct 2026)
  const date = todayAest()
  const showPrices = await isManagerAuthed()
  const [depts, items, requests] = await Promise.all([
    activeDepts(venue),
    itemsByDept(venue),
    db.deptOrderRequest.findMany({
      where: { venue, requestDate: date },
      include: { lines: { include: { item: { select: { packPrice: true } } } } },
    }),
  ])

  const reqByDept = new Map(requests.map((r) => [r.dept, r]))
  const itemCounts = new Map<OrderDept, number>()
  for (const it of items) {
    itemCounts.set(it.resolvedDept, (itemCounts.get(it.resolvedDept) ?? 0) + 1)
  }

  const cards: DeptCard[] = depts.map(({ dept, ownerName }) => {
    const req = reqByDept.get(dept)
    const lines = req?.lines ?? []
    return {
      dept,
      ownerName,
      itemCount: itemCounts.get(dept) ?? 0,
      requestedLines: lines.length,
      total: showPrices
        ? lines.reduce(
            (s, l) => s + Number(l.quantity) * Number(l.item.packPrice),
            0
          )
        : 0,
      status: !req ? "NOT_STARTED" : req.status === "APPROVED" ? "APPROVED" : "OPEN",
      approvedBy: req?.approvedBy ?? null,
      approvedAt: req?.approvedAt?.toISOString() ?? null,
    }
  })

  const allIn = cards.length > 0 && cards.every((c) => c.status === "APPROVED")

  // Suppliers touched by today's approved lines, split by sent/unsent.
  const approvedLines = requests
    .filter((r) => r.status === "APPROVED")
    .flatMap((r) => r.lines)
  const itemById = new Map(items.map((i) => [i.id, i]))
  const waiting = new Set<string>()
  const sent = new Set<string>()
  for (const l of approvedLines) {
    const sup = itemById.get(l.approvedItemId)?.supplier.id
    if (!sup) continue
    if (l.orderedAt) sent.add(sup)
    else waiting.add(sup)
  }

  return {
    venue,
    dateLabel: dateLabel(date),
    depts: cards,
    allIn,
    suppliersWaiting: waiting.size,
    suppliersSent: sent.size,
    showPrices,
  }
}

// ─── The department's own form ──────────────────────────────────────────────

export async function getDeptForm(params: {
  venue: Venue
  dept: OrderDept
}): Promise<DeptForm> {
  await assertTier("STAFF") // every chef orders for their section (Chloe, 12 Oct 2026)
  const { venue, dept } = params
  const date = todayAest()
  const showPrices = await isManagerAuthed()

  const [owner, items, request, pars, tier, person, others] = await Promise.all([
    db.deptOrderOwner.findUnique({
      where: { venue_dept: { venue, dept } },
      select: { ownerName: true },
    }),
    itemsByDept(venue),
    db.deptOrderRequest.findUnique({
      where: { venue_dept_requestDate: { venue, dept, requestDate: date } },
      include: { lines: true },
    }),
    db.deptItemPar.findMany({ where: { venue }, select: { approvedItemId: true, par: true } }),
    getTier(),
    getPerson(),
    // Other sections' lines today, not ordered yet: they count against the week too.
    db.deptOrderLine.findMany({
      where: { orderedAt: null, request: { venue, requestDate: date, dept: { not: dept } } },
      select: { quantity: true, item: { select: { supplierId: true, packPrice: true } } },
    }),
  ])

  const lineByItem = new Map((request?.lines ?? []).map((l) => [l.approvedItemId, l]))
  const parByItem = new Map(pars.map((p) => [p.approvedItemId, Number(p.par)]))
  const canEditPar = mayEditPar({
    ownerName: owner?.ownerName,
    person: person ? { id: person.id, name: person.name } : null,
    tier,
  })

  const mine = items.filter((it) => it.resolvedDept === dept)
  const insights = await safeInsights({
    venue,
    items: items.map(toInsightItem),
    rowIds: mine.map((it) => it.id),
    withMoney: showPrices,
  })

  const rows: DeptFormRow[] = mine
    .map((it) => {
      const line = lineByItem.get(it.id)
      const ins = insights?.rows[it.id]
      return {
        approvedItemId: it.id,
        name: it.name,
        packSize: it.packSize,
        packPrice: showPrices ? Number(it.packPrice) : 0,
        unit: it.unit,
        category: it.category,
        supplierId: it.supplier.id,
        supplierName: it.supplier.name,
        quantity: line ? Number(line.quantity) : null,
        note: line?.note ?? null,
        enteredBy: line?.enteredBy ?? null,
        orderedAt: line?.orderedAt?.toISOString() ?? null,
        par: parByItem.get(it.id) ?? null,
        priceSource: it.priceSource === "INVOICE" ? ("INVOICE" as const) : ("FORM" as const),
        priceDate: it.priceDate ? it.priceDate.toISOString().slice(0, 10) : null,
        usual: ins?.usual ?? null,
        suggested: ins?.suggested ?? null,
        weekly: ins?.weekly ?? null,
        flags: ins?.flags ?? [],
      }
    })

  const otherSections: Record<string, number> = {}
  for (const l of others) {
    const sid = l.item.supplierId
    otherSections[sid] = (otherSections[sid] ?? 0) + Number(l.quantity) * Number(l.item.packPrice)
  }

  return {
    venue,
    dept,
    ownerName: owner?.ownerName ?? null,
    requestId: request?.id ?? null,
    status: !request ? "NOT_STARTED" : request.status === "APPROVED" ? "APPROVED" : "OPEN",
    approvedBy: request?.approvedBy ?? null,
    notes: request?.notes ?? null,
    rows,
    showPrices,
    canEditPar,
    tradePct: insights?.tradePct ?? null,
    suppliers: supplierInfo(insights),
    money: showPrices && insights?.money ? { ...insights.money, todayIdx: insights.todayIdx, otherSections } : null,
  }
}

type LoadedItem = Awaited<ReturnType<typeof itemsByDept>>[number]

function toInsightItem(it: LoadedItem): InsightItem {
  return {
    id: it.id,
    supplierId: it.supplier.id,
    supplierName: it.supplier.name,
    supplier: it.supplier.name,
    name: it.name,
    packSize: it.packSize,
    packPrice: Number(it.packPrice),
    unit: it.unit,
    unitPrice: it.unitPrice == null ? null : Number(it.unitPrice),
    priceSource: it.priceSource,
    invoiceKey: it.invoiceKey,
    notes: it.notes,
  }
}

/** Suggestions and money are extras: a failure there never stops anyone ordering. */
async function safeInsights(p: Parameters<typeof loadOrderInsights>[0]): Promise<OrderInsights | null> {
  try {
    return await loadOrderInsights(p)
  } catch (e) {
    console.error("[dept-orders] order insights failed", e)
    return null
  }
}

function supplierInfo(ins: OrderInsights | null): Record<string, OrderSupplierInfo> {
  const out: Record<string, OrderSupplierInfo> = {}
  for (const [id, s] of Object.entries(ins?.suppliers ?? {})) {
    out[id] = { canonical: s.canonical, weekToDate: s.weekToDate, delivery: s.delivery, placed: s.placed }
  }
  return out
}

/**
 * Set or clear the par level for one item at one venue. Department head
 * only (Jess for pastry, 14 Oct 2026), checked here as well as on the form:
 * an action can be called with just the staff cookie.
 */
export async function saveItemPar(params: {
  venue: Venue
  dept: OrderDept
  approvedItemId: string
  /** Packs. Null, 0 or rubbish clears it. */
  par: number | string | null
}): Promise<{ ok: boolean; error?: string; par: number | null }> {
  await assertTier("STAFF")
  const { venue, dept, approvedItemId } = params
  const [owner, tier, person, item] = await Promise.all([
    db.deptOrderOwner.findUnique({ where: { venue_dept: { venue, dept } }, select: { ownerName: true } }),
    getTier(),
    getPerson(),
    db.approvedSupplierItem.findUnique({ where: { id: approvedItemId }, select: { id: true, name: true, category: true, dept: true } }),
  ])
  if (!item) return { ok: false, error: "Item not found", par: null }
  if (deptForItem(item) !== dept) return { ok: false, error: `${item.name} isn't a ${DEPT_LABEL[dept]} item`, par: null }
  const allowed = mayEditPar({
    ownerName: owner?.ownerName,
    person: person ? { id: person.id, name: person.name } : null,
    tier,
  })
  if (!allowed) {
    return { ok: false, error: `Only ${owner?.ownerName ?? "the department head"} can change par levels.`, par: null }
  }
  const par = parsePar(params.par)
  if (par == null) {
    await db.deptItemPar.deleteMany({ where: { venue, approvedItemId } })
  } else {
    await db.deptItemPar.upsert({
      where: { venue_approvedItemId: { venue, approvedItemId } },
      create: { venue, approvedItemId, par: new Decimal(par), updatedBy: person?.name ?? null },
      update: { par: new Decimal(par), updatedBy: person?.name ?? null },
    })
  }
  revalidatePath("/kitchen/order")
  return { ok: true, par }
}

/** The notes box at the bottom of the form: today's request notes, saved as typed. */
export async function saveDeptNotes(params: {
  venue: Venue
  dept: OrderDept
  notes: string
}): Promise<{ ok: boolean; error?: string }> {
  await assertTier("STAFF")
  const request = await findOrCreateRequest(params.venue, params.dept)
  if (request.status === "APPROVED")
    return { ok: false, error: "Already approved. Reopen it to make changes." }
  const notes = params.notes.replace(/\r\n?/g, "\n").slice(0, 2000).trimEnd()
  await db.deptOrderRequest.update({
    where: { id: request.id },
    data: { notes: notes || null },
  })
  revalidatePath("/kitchen/order")
  return { ok: true }
}

/** Create today's request lazily, the first time anyone enters something. */
async function findOrCreateRequest(venue: Venue, dept: OrderDept) {
  const requestDate = todayAest()
  const existing = await db.deptOrderRequest.findUnique({
    where: { venue_dept_requestDate: { venue, dept, requestDate } },
  })
  if (existing) return existing
  return db.deptOrderRequest.create({ data: { venue, dept, requestDate } })
}

export async function saveDeptLine(params: {
  venue: Venue
  dept: OrderDept
  approvedItemId: string
  /** 0 or null removes the line. */
  quantity: number | null
  note?: string | null
  enteredBy?: string | null
}): Promise<{ ok: boolean; error?: string }> {
  await assertTier("STAFF") // every chef orders for their section (Chloe, 12 Oct 2026)
  const { venue, dept, approvedItemId, quantity } = params

  const item = await db.approvedSupplierItem.findUnique({
    where: { id: approvedItemId },
    select: { id: true, name: true, category: true, dept: true },
  })
  if (!item) return { ok: false, error: "Item not found" }
  // Never let one department write onto another's form.
  if (deptForItem(item) !== dept)
    return { ok: false, error: `${item.name} isn't a ${DEPT_LABEL[dept]} item` }

  const request = await findOrCreateRequest(venue, dept)
  if (request.status === "APPROVED")
    return { ok: false, error: "Already approved. Reopen it to make changes." }

  const existing = await db.deptOrderLine.findUnique({
    where: { requestId_approvedItemId: { requestId: request.id, approvedItemId } },
  })
  // A line that's already gone out on an order is frozen.
  if (existing?.orderedAt)
    return { ok: false, error: "That one's already been ordered today" }

  if (!quantity || quantity <= 0) {
    if (existing) await db.deptOrderLine.delete({ where: { id: existing.id } })
  } else if (existing) {
    await db.deptOrderLine.update({
      where: { id: existing.id },
      data: {
        quantity: new Decimal(quantity),
        note: params.note !== undefined ? params.note : existing.note,
        enteredBy: params.enteredBy ?? existing.enteredBy,
      },
    })
  } else {
    await db.deptOrderLine.create({
      data: {
        requestId: request.id,
        approvedItemId,
        quantity: new Decimal(quantity),
        note: params.note ?? null,
        enteredBy: params.enteredBy ?? null,
      },
    })
  }

  revalidatePath("/kitchen/order")
  return { ok: true }
}

export async function approveDeptRequest(params: {
  venue: Venue
  dept: OrderDept
  approvedBy: string
  notes?: string | null
}): Promise<{ ok: boolean; error?: string; sentTo?: string[]; failed?: string[]; waiting?: string[] }> {
  await assertTier("STAFF") // every chef orders for their section (Chloe, 12 Oct 2026)
  const name = params.approvedBy.trim()
  if (!name) return { ok: false, error: "Put your name in first" }

  const request = await findOrCreateRequest(params.venue, params.dept)
  await db.deptOrderRequest.update({
    where: { id: request.id },
    data: {
      status: "APPROVED",
      approvedBy: name,
      approvedAt: new Date(),
      notes: params.notes ?? request.notes,
    },
  })

  // One-stop ordering: suppliers that take email get their order now
  // (only once an owner has switched sending on; until then nothing goes).
  let sentTo: string[] | undefined
  let failed: string[] | undefined
  let waiting: string[] | undefined
  try {
    const sending = await getSendingState()
    if (sending.live) {
      const r = await dispatchSupplierOrders({ trigger: "approve", venue: params.venue, by: name })
      sentTo = r.results.filter((x) => x.outcome === "sent").map((x) => x.supplier)
      failed = r.results.filter((x) => x.outcome === "failed").map((x) => x.supplier)
      waiting = r.waiting.map((w) => `${w.supplier} (${w.reason})`)
    }
  } catch (e) {
    console.error("[dept-orders] dispatch on approve failed", e)
  }

  revalidatePath("/kitchen/order")
  revalidatePath("/kitchen/order/sheet")
  return { ok: true, sentTo, failed, waiting }
}

export async function reopenDeptRequest(params: {
  venue: Venue
  dept: OrderDept
}): Promise<{ ok: boolean; error?: string }> {
  await assertTier("STAFF") // every chef orders for their section (Chloe, 12 Oct 2026)
  const requestDate = todayAest()
  const request = await db.deptOrderRequest.findUnique({
    where: {
      venue_dept_requestDate: {
        venue: params.venue,
        dept: params.dept,
        requestDate,
      },
    },
    include: { lines: { select: { orderedAt: true } } },
  })
  if (!request) return { ok: false, error: "Nothing to reopen" }
  // Reopening after the order has gone is misleading: the supplier already
  // has it. Add-ons go on a fresh order instead.
  if (request.lines.some((l) => l.orderedAt))
    return {
      ok: false,
      error: "Part of this has already been ordered. Add anything extra as a new line.",
    }

  await db.deptOrderRequest.update({
    where: { id: request.id },
    data: { status: "OPEN", approvedBy: null, approvedAt: null },
  })
  revalidatePath("/kitchen/order")
  revalidatePath("/kitchen/order/sheet")
  return { ok: true }
}

// ─── End-of-day sheet, regrouped by supplier ────────────────────────────────

/**
 * What the order sheet page shows. Supplier prices and totals are for
 * managers; anyone else on the staff login gets the same sheet with the
 * money blanked, so they can still check quantities and send.
 */
export async function getEodSheet(venue: Venue): Promise<EodSheet> {
  await assertPage("/kitchen/order/sheet")
  const [sheet, manager, items] = await Promise.all([buildEodSheet(venue), isManagerAuthed(), itemsByDept(venue)])
  const insights = await safeInsights({
    venue,
    items: items.map(toInsightItem),
    rowIds: [],
    withMoney: manager,
  })
  const [sending, emailSuppliers] = await Promise.all([getSendingState(), loadEmailSuppliers()])
  const now = new Date()
  const sentBatches = new Map<string, Set<string>>()
  for (const o of await db.purchaseOrder.findMany({
    where: { venue, placedVia: "EMAIL", status: "SUBMITTED", expectedDate: { gte: todayAest() } },
    select: { supplierId: true, expectedDate: true },
  })) {
    const set = sentBatches.get(o.supplierId) ?? new Set<string>()
    if (o.expectedDate) set.add(o.expectedDate.toISOString().slice(0, 10))
    sentBatches.set(o.supplierId, set)
  }
  const withAuto = sheet.suppliers.map((sup) => {
    if (sup.sent) return sup
    const es = emailSuppliers.find((x) => x.id === sup.supplierId)
    const cfg = es?.venues[venue]
    if (!es || !cfg) return sup
    const sched = cfg.schedule
    let status: string
    let late = false
    let deliveryDate: string
    if (sched.sendMode === "BATCH") {
      const st = batchState(sched, now, sentBatches.get(es.id) ?? new Set())
      deliveryDate = st.delivery.date
      if (st.state === "gone") {
        late = true
        status = `The ${es.name} email for ${fmtDay(st.delivery.date)} has gone. Add anything else on ${es.name}'s website by 8pm, or it goes on the next ${es.name} order (${fmtDay(st.next.date)}).`
      } else {
        status = `Goes to ${es.name} at ${fmtTime(sched.batchAt)} for delivery ${fmtDay(st.delivery.date)}.`
      }
    } else {
      deliveryDate = nextDelivery(sched, now).date
      status = `Emailed as soon as a section approves, for delivery ${fmtDay(deliveryDate)}.`
    }
    return {
      ...sup,
      auto: {
        mode: sched.sendMode,
        cutoff: cutoffText(sched),
        status,
        late,
        deliveryDate,
        cc: es.cc,
        account: cfg.account,
        missingCodes: sup.lines.filter((l) => !l.code?.trim()).length,
      },
    }
  })
  const withInsights: EodSheet = {
    ...sheet,
    suppliers: withAuto,
    sending: { live: sending.live, forcedOff: sending.forcedOff },
    tradePct: insights?.tradePct ?? null,
    suppliersInfo: supplierInfo(insights),
    money: manager && insights?.money ? { ...insights.money, todayIdx: insights.todayIdx, otherSections: {} } : null,
  }
  if (manager) return withInsights
  return {
    ...withInsights,
    showPrices: false,
    grandTotal: 0,
    money: null,
    suppliers: withInsights.suppliers.map((s) => ({
      ...s,
      total: 0,
      lines: s.lines.map((l) => ({ ...l, packPrice: 0, lineTotal: 0 })),
    })),
  }
}

async function buildEodSheet(venue: Venue): Promise<EodSheet> {
  const date = todayAest()
  const [depts, requests] = await Promise.all([
    activeDepts(venue),
    db.deptOrderRequest.findMany({
      where: { venue, requestDate: date },
      include: { lines: true },
    }),
  ])
  // Every item on today's lines, switched off since or not: a line that
  // is on the sheet must be able to go.
  const items = await db.approvedSupplierItem.findMany({
    where: { id: { in: [...new Set(requests.flatMap((r) => r.lines.map((l) => l.approvedItemId)))] } },
    include: { supplier: { select: { id: true, name: true } } },
  })

  const reqByDept = new Map(requests.map((r) => [r.dept, r]))
  const waitingOn = depts
    .filter(({ dept }) => reqByDept.get(dept)?.status !== "APPROVED")
    .map(({ dept, ownerName }) => ({ dept, ownerName }))

  const itemById = new Map(items.map((i) => [i.id, i]))

  // Merge approved lines across departments, keyed by supplier + item.
  type Bucket = Omit<EodSupplierLine, "quantity" | "lineTotal"> & {
    quantity: number
  }
  const bySupplier = new Map<
    string,
    { name: string; email: string | null; lines: Map<string, Bucket> }
  >()

  for (const req of requests) {
    if (req.status !== "APPROVED") continue
    for (const line of req.lines) {
      const item = itemById.get(line.approvedItemId)
      if (!item) continue
      // Sent lines stay visible on the sent order, not the pending list.
      if (line.orderedAt) continue
      const sup =
        bySupplier.get(item.supplier.id) ??
        {
          name: item.supplier.name,
          email: null as string | null,
          lines: new Map<string, Bucket>(),
        }
      const bucket =
        sup.lines.get(item.id) ??
        {
          approvedItemId: item.id,
          code: item.supplierCode,
          name: item.name,
          packSize: item.packSize,
          packPrice: Number(item.packPrice),
          quantity: 0,
          contributions: [],
        }
      bucket.quantity += Number(line.quantity)
      bucket.contributions.push({
        dept: req.dept,
        quantity: Number(line.quantity),
        by: line.enteredBy,
        note: line.note,
      })
      sup.lines.set(item.id, bucket)
      bySupplier.set(item.supplier.id, sup)
    }
  }

  const supplierIds = [...bySupplier.keys()]
  const [supplierRows, sentOrders] = await Promise.all([
    supplierIds.length
      ? db.supplier.findMany({
          where: { id: { in: supplierIds } },
          select: {
            id: true,
            name: true,
            email: true,
            deliveryDays: true,
            orderCutoffHour: true,
            orderChannel: true,
            orderEmail: true,
            orderNote: true,
          },
        })
      : Promise.resolve([]),
    // Today's orders that came out of department requests, so the sheet can
    // show "sent 5:40pm" instead of offering to send it twice.
    db.purchaseOrder.findMany({
      where: {
        venue,
        orderDate: date,
        deptOrderLines: { some: {} },
      },
      select: {
        id: true,
        supplierId: true,
        submittedAt: true,
        submittedBy: true,
        emailSentAt: true,
        placedVia: true,
        subtotal: true,
        supplier: {
          select: { name: true, email: true, deliveryDays: true, orderCutoffHour: true, orderChannel: true, orderNote: true },
        },
      },
    }),
  ])
  const supById = new Map(supplierRows.map((s) => [s.id, s]))

  const suppliers: EodSupplierOrder[] = supplierIds
    .map((id) => {
      const sup = bySupplier.get(id)!
      const meta = supById.get(id)
      const lines: EodSupplierLine[] = [...sup.lines.values()]
        .map((b) => ({
          ...b,
          lineTotal: Math.round(b.quantity * b.packPrice * 100) / 100,
        }))
        .sort((a, b) => a.name.localeCompare(b.name))
      const deptsHere = [
        ...new Set(lines.flatMap((l) => l.contributions.map((c) => c.dept))),
      ]
      const supplierName = meta?.name ?? sup.name
      const channel = {
        orderChannel: meta?.orderChannel ?? null,
        orderEmail: meta?.orderEmail ?? null,
        orderNote: meta?.orderNote ?? null,
      }
      return {
        supplierId: id,
        supplierName,
        supplierEmail: meta?.email ?? null,
        deliveryDays: meta?.deliveryDays ?? [],
        orderCutoffHour: meta?.orderCutoffHour ?? null,
        lines,
        total: Math.round(lines.reduce((s, l) => s + l.lineTotal, 0) * 100) / 100,
        depts: deptsHere,
        sent: null,
        emailTo: emailOrderTarget(channel),
        placeHow: placeInstruction(channel),
        auto: null,
        orderText: orderText({
          supplierName,
          venueLabel: VENUE_LABEL[venue].replace(/\s*\(.*\)$/, ""),
          lines: lines.map((l) => ({ name: l.name, packSize: l.packSize, quantity: l.quantity })),
        }),
      }
    })
    .sort((a, b) => a.supplierName.localeCompare(b.supplierName))

  // Already-sent suppliers appear as read-only cards underneath.
  for (const o of sentOrders) {
    if (!o.submittedAt) continue
    suppliers.push({
      supplierId: o.supplierId,
      supplierName: o.supplier.name,
      supplierEmail: o.supplier.email,
      deliveryDays: o.supplier.deliveryDays,
      orderCutoffHour: o.supplier.orderCutoffHour,
      lines: [],
      total: Number(o.subtotal),
      depts: [],
      sent: {
        orderId: o.id,
        at: o.submittedAt.toISOString(),
        by: o.submittedBy,
        emailed: o.emailSentAt != null,
        placedVia: o.placedVia,
      },
      emailTo: null,
      placeHow: placeInstruction({ orderChannel: o.supplier.orderChannel, orderNote: o.supplier.orderNote }),
      orderText: "",
      auto: null,
    })
  }

  return {
    venue,
    dateLabel: dateLabel(date),
    waitingOn,
    suppliers,
    grandTotal:
      Math.round(
        suppliers.filter((s) => !s.sent).reduce((s, x) => s + x.total, 0) * 100
      ) / 100,
    showPrices: true,
    tradePct: null,
    suppliersInfo: {},
    money: null,
    sending: { live: false, forcedOff: false },
  }
}

/**
 * Turn one supplier's approved department lines into a purchase order, on
 * the chef's tap. Lines are stamped so they can't go out on a second order.
 *
 * Two ways it goes (src/lib/ordering/channels.ts):
 *  - "email": the app emails it, only when the supplier's channel is EMAIL
 *    with an order address on file. Never to Supplier.email, which is
 *    usually where the invoices come from.
 *  - "placed": the chef has placed it himself (Fresho, Ordermentum, a web
 *    shop, a call). The order is recorded with how it went; nothing is sent.
 *
 * `force` skips the "every department is in" gate, for when a section has
 * gone home without approving and the supplier cutoff is now.
 *
 * `dryRun` (or SUPPLIER_ORDER_DRY_RUN=1) writes nothing and sends nothing:
 * it returns what would have gone, for testing on the real sheet.
 */
export async function sendSupplierOrder(params: {
  venue: Venue
  supplierId: string
  by: string
  force?: boolean
  mode?: "email" | "placed"
  dryRun?: boolean
}): Promise<{
  ok: boolean
  error?: string
  emailed?: boolean
  to?: string | null
  dryRun?: boolean
  preview?: string
  placedVia?: string
}> {
  await assertPage("/kitchen/order/sheet")
  const by = params.by.trim()
  if (!by) return { ok: false, error: "Put your name in first" }

  const sheet = await buildEodSheet(params.venue)
  if (sheet.waitingOn.length > 0 && !params.force) {
    const names = sheet.waitingOn.map((w) => DEPT_LABEL[w.dept]).join(", ")
    return { ok: false, error: `Still waiting on ${names}` }
  }

  const supplier = sheet.suppliers.find(
    (s) => s.supplierId === params.supplierId && !s.sent
  )
  if (!supplier || supplier.lines.length === 0)
    return { ok: false, error: "Nothing to send for that supplier" }

  const mode = params.mode ?? (supplier.emailTo ? "email" : "placed")
  if (mode === "email" && !supplier.emailTo)
    return {
      ok: false,
      error: `No order email on file for ${supplier.supplierName}. Place it yourself, then tap Placed.`,
    }
  const channel = await db.supplier.findUnique({
    where: { id: params.supplierId },
    select: { orderChannel: true },
  })
  const placedVia = mode === "email" ? "EMAIL" : placedViaFor(channel?.orderChannel ?? null)

  if (mode === "email") {
    // The same order email the automatic sends use (account, codes, date,
    // address), behind the same switch: until sending is on, a dry run.
    const es = (await loadEmailSuppliers()).find((x) => x.id === params.supplierId)
    const cfg = es?.venues[params.venue]
    if (!es || !cfg) {
      return { ok: false, error: `${supplier.supplierName} isn't set up for email orders at this venue yet. Place it yourself, then tap Placed.` }
    }
    const sending = await getSendingState()
    const live = sending.live && !params.dryRun
    const lines = (await pendingLines({ venue: params.venue, supplierId: es.id, now: new Date(), approvedSince: null, onlyToday: true })).filter((l) =>
      supplier.lines.some((sl) => sl.approvedItemId === l.approvedItemId)
    )
    if (lines.length === 0) return { ok: false, error: "Nothing to send for that supplier" }
    const r = await raiseAndSend({ supplier: es, venue: params.venue, lines, delivery: nextDelivery(cfg.schedule, new Date()), by, live, now: new Date() })
    revalidatePath("/kitchen/order")
    revalidatePath("/kitchen/order/sheet")
    revalidatePath("/orders")
    if (r.outcome === "dry") return { ok: true, dryRun: true, emailed: false, to: r.to, preview: `To: ${r.to}${r.cc ? `\nCc: ${r.cc}` : ""}\nSubject: ${r.subject}\n\n${r.body}`, placedVia }
    if (r.outcome === "skipped") return { ok: false, error: "Those lines have just gone on another order" }
    return { ok: true, emailed: r.outcome === "sent", to: r.to, placedVia }
  }

  if (params.dryRun || supplierOrderDryRunForced()) {
    return {
      ok: true,
      dryRun: true,
      emailed: false,
      to: null,
      preview: supplier.orderText,
      placedVia,
    }
  }

  const orderId = await findOrCreateTodayDraftOrder(params.supplierId, params.venue)

  const date = todayAest()
  const lineRows = await db.deptOrderLine.findMany({
    where: {
      orderedAt: null,
      request: { venue: params.venue, requestDate: date, status: "APPROVED" },
      item: { supplierId: params.supplierId },
    },
    include: { item: true },
  })
  if (lineRows.length === 0)
    return { ok: false, error: "Nothing to send for that supplier" }

  // Claim the lines BEFORE anything else, and only lines nothing else has
  // taken: the 15-minute supplier email run (dispatch.ts) may have just
  // emailed some of them (Bidfood at 3:30pm). If something falls over after
  // this, the order is left to finish in admin rather than the lines being
  // free to go out twice. A duplicate delivery costs money; an order
  // needing one more click doesn't.
  await db.deptOrderLine.updateMany({
    where: { id: { in: lineRows.map((l) => l.id) }, orderedAt: null },
    data: { purchaseOrderId: orderId, orderedAt: new Date() },
  })
  const claimedIds = new Set(
    (await db.deptOrderLine.findMany({ where: { id: { in: lineRows.map((l) => l.id) }, purchaseOrderId: orderId }, select: { id: true } })).map((r) => r.id)
  )
  const mineRows = lineRows.filter((l) => claimedIds.has(l.id))
  if (mineRows.length === 0)
    return { ok: false, error: "Those lines have just gone on another order. Refresh the sheet." }

  // Merge to one PO line per item, then upsert by the same description
  // format the admin order form writes, so a line the orderer already
  // ticked in admin is updated rather than duplicated.
  const merged = new Map<string, { item: (typeof lineRows)[number]["item"]; qty: number }>()
  for (const l of mineRows) {
    const cur = merged.get(l.approvedItemId)
    if (cur) cur.qty += Number(l.quantity)
    else merged.set(l.approvedItemId, { item: l.item, qty: Number(l.quantity) })
  }

  for (const { item, qty } of merged.values()) {
    const description = item.packSize ? `${item.name} (${item.packSize})` : item.name
    const packPrice = Number(item.packPrice)
    const existing = await db.purchaseOrderLine.findFirst({
      where: { orderId, description },
    })
    const data = {
      quantity: new Decimal(qty),
      unit: "pack",
      unitPrice: new Decimal(packPrice),
      lineTotal: new Decimal(Math.round(packPrice * qty * 100) / 100),
      description,
      ingredientId: item.ingredientId,
    }
    if (existing) {
      await db.purchaseOrderLine.update({ where: { id: existing.id }, data })
    } else {
      await db.purchaseOrderLine.create({ data: { orderId, ...data } })
    }
  }

  const lines = await db.purchaseOrderLine.findMany({
    where: { orderId },
    select: { lineTotal: true },
  })
  await db.purchaseOrder.update({
    where: { id: orderId },
    data: {
      subtotal: new Decimal(lines.reduce((s, l) => s + Number(l.lineTotal), 0)),
    },
  })

  // Placed by hand: submitted in ONE write with no address, so nothing can
  // ever email it (the admin submit would copy Supplier.email, the invoice
  // sender).
  await submitDeptOrder({ orderId, by, emailTo: null, placedVia })

  revalidatePath("/kitchen/order")
  revalidatePath("/kitchen/order/sheet")
  revalidatePath("/orders")
  return { ok: true, emailed: false, to: null, placedVia }
}

/**
 * Mark a department order SUBMITTED with its email snapshot, its order
 * address and how it was placed, in one update. Not exported, so it is
 * never a server action anyone can call.
 */
async function submitDeptOrder(p: { orderId: string; by: string; emailTo: string | null; placedVia: string }) {
  const order = await db.purchaseOrder.findUnique({
    where: { id: p.orderId },
    include: {
      supplier: { select: { name: true } },
      lines: { include: { ingredient: { select: { name: true, supplierProductCode: true } } } },
    },
  })
  if (!order) throw new Error("Order not found")
  if (order.status !== "DRAFT") throw new Error("Order is not a draft")
  const { subject, body } = orderEmailSnapshot(order)
  await db.purchaseOrder.update({
    where: { id: p.orderId },
    data: {
      status: "SUBMITTED",
      submittedAt: new Date(),
      submittedBy: p.by,
      emailSubject: subject,
      emailTo: p.emailTo,
      emailBody: body,
      placedVia: p.placedVia,
    },
  })
}

// ─── Admin: how each supplier takes orders ──────────────────────────────────

export type SupplierChannelRow = {
  id: string
  name: string
  orderChannel: string | null
  orderEmail: string | null
  orderNote: string | null
  orderCc: string | null
  /** "HH:MM" AEST. */
  orderCutoff: string | null
  cutoffSameDay: boolean
  orderSendMode: string | null
  orderBatchAt: string | null
  /** Plain summary of the per-venue account numbers and delivery days. */
  venuesText: string
  /** Where the invoices come from: shown so nobody mistakes it for the order address. */
  invoiceEmail: string | null
}

const ISO_DAY = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

function venuesSummary(v: unknown): string {
  if (!v || typeof v !== "object" || Array.isArray(v)) return ""
  return Object.entries(v as Record<string, { account?: string | null; deliveryDays?: number[] }>)
    .map(([venue, c]) => {
      const days = (c?.deliveryDays ?? []).map((d) => ISO_DAY[d] ?? "").filter(Boolean).join(" ")
      return `${VENUE_LABEL[venue as Venue]?.replace(/\s*\(.*\)$/, "") ?? venue}: ${c?.account ? `account ${c.account}` : "no account no."}${days ? `, delivers ${days}` : ""}`
    })
    .join(" · ")
}

export async function listSupplierChannels(): Promise<SupplierChannelRow[]> {
  await assertTier("SENIOR")
  const rows = await db.supplier.findMany({
    where: { OR: [{ approvedItems: { some: { active: true } } }, { orderChannel: "EMAIL" }] },
    select: {
      id: true,
      name: true,
      orderChannel: true,
      orderEmail: true,
      orderNote: true,
      orderCc: true,
      orderCutoff: true,
      cutoffSameDay: true,
      orderSendMode: true,
      orderBatchAt: true,
      orderVenues: true,
      email: true,
    },
    orderBy: { name: "asc" },
  })
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    orderChannel: r.orderChannel,
    orderEmail: r.orderEmail,
    orderNote: r.orderNote,
    orderCc: r.orderCc,
    orderCutoff: r.orderCutoff,
    cutoffSameDay: r.cutoffSameDay,
    orderSendMode: r.orderSendMode,
    orderBatchAt: r.orderBatchAt,
    venuesText: venuesSummary(r.orderVenues),
    invoiceEmail: r.email,
  }))
}

export async function setSupplierChannel(params: {
  supplierId: string
  orderChannel: string | null
  orderEmail: string | null
  orderNote: string | null
  orderCc?: string | null
  orderCutoff?: string | null
  cutoffSameDay?: boolean
  orderSendMode?: string | null
  orderBatchAt?: string | null
}): Promise<{ ok: boolean; error?: string }> {
  await assertTier("SENIOR")
  const channel = params.orderChannel && isOrderChannel(params.orderChannel) ? params.orderChannel : null
  const email = params.orderEmail?.trim() || null
  if (email && !isEmailAddress(email)) return { ok: false, error: "That order email doesn't look right" }
  if (channel === "EMAIL" && !email) return { ok: false, error: "Email ordering needs the order address" }
  const cc = params.orderCc?.trim() || null
  if (cc && !isEmailAddress(cc)) return { ok: false, error: "That cc address doesn't look right" }
  const hm = (v: string | null | undefined) => {
    const t = v?.trim() || null
    if (t && parseHm(t) == null) throw new Error("bad time")
    return t
  }
  let cutoff: string | null
  let batchAt: string | null
  try {
    cutoff = hm(params.orderCutoff)
    batchAt = hm(params.orderBatchAt)
  } catch {
    return { ok: false, error: "Times are 24-hour, like 16:00 or 11:30" }
  }
  const mode = params.orderSendMode === "BATCH" ? "BATCH" : params.orderSendMode === "ON_APPROVE" ? "ON_APPROVE" : null
  if (mode === "BATCH" && !batchAt) return { ok: false, error: "A once-a-day send needs its time" }
  await db.supplier.update({
    where: { id: params.supplierId },
    data: {
      orderChannel: channel,
      orderEmail: email,
      orderNote: params.orderNote?.trim().slice(0, 200) || null,
      ...(params.orderCc !== undefined ? { orderCc: cc } : {}),
      ...(params.orderCutoff !== undefined ? { orderCutoff: cutoff } : {}),
      ...(params.cutoffSameDay !== undefined ? { cutoffSameDay: !!params.cutoffSameDay } : {}),
      ...(params.orderSendMode !== undefined ? { orderSendMode: mode } : {}),
      ...(params.orderBatchAt !== undefined ? { orderBatchAt: batchAt } : {}),
    },
  })
  revalidatePath("/order-departments")
  revalidatePath("/kitchen/order/sheet")
  return { ok: true }
}

// ─── Admin: the supplier email switch ───────────────────────────────────────

export async function getSupplierSending(): Promise<{ live: boolean; since: string | null; forcedOff: boolean }> {
  await assertTier("SENIOR")
  const st = await getSendingState()
  return { live: st.live, since: st.since?.toISOString() ?? null, forcedOff: st.forcedOff }
}

/**
 * Switch supplier emails on or off. Off (test) by default: nothing is sent
 * until an owner turns this on. Switching on only ever sends sections
 * approved from that moment.
 */
export async function setSupplierSending(params: { live: boolean }): Promise<{ ok: boolean; error?: string }> {
  await assertTier("SENIOR")
  // Owners only: this is what lets the app email suppliers for real.
  if (!(await hasTier("OWNER"))) return { ok: false, error: "Only an owner can switch supplier emails on or off." }
  await setSendingState(params.live)
  revalidatePath("/order-departments")
  revalidatePath("/kitchen/order/sheet")
  return { ok: true }
}

// ─── Ordering reminders on this device ──────────────────────────────────────

export async function saveOrderPush(params: { venue: Venue; endpoint: string; p256dh: string; auth: string; label?: string; person?: string }): Promise<{ ok: boolean; error?: string }> {
  await assertTier("STAFF")
  if (!/^https:\/\//.test(params.endpoint) || !params.p256dh || !params.auth) return { ok: false, error: "That device did not give a push address." }
  const label = params.label?.trim().slice(0, 40) || null
  const person = params.person?.trim().slice(0, 60) || null
  await db.orderPushSub.upsert({
    where: { endpoint: params.endpoint },
    create: { endpoint: params.endpoint, p256dh: params.p256dh, auth: params.auth, venue: params.venue, label, person },
    update: { p256dh: params.p256dh, auth: params.auth, venue: params.venue, label, person },
  })
  await sendOrderPush(params.venue, "Ordering reminders are on", "You'll get a nudge at 2:30pm when nothing is approved for tomorrow's Bidfood order.", params.endpoint).catch(() => undefined)
  return { ok: true }
}

// ─── Admin: owners and item assignment ──────────────────────────────────────

export async function listDeptOwners(): Promise<
  Array<{ venue: Venue; dept: OrderDept; ownerName: string | null; active: boolean }>
> {
  await assertTier("SENIOR")
  const rows = await db.deptOrderOwner.findMany({
    orderBy: [{ venue: "asc" }, { dept: "asc" }],
  })
  return rows.map((r) => ({
    venue: r.venue,
    dept: r.dept,
    ownerName: r.ownerName,
    active: r.active,
  }))
}

export async function setDeptOwner(params: {
  venue: Venue
  dept: OrderDept
  ownerName: string | null
  active?: boolean
}): Promise<{ ok: boolean }> {
  await assertTier("SENIOR")
  const { venue, dept } = params
  const ownerName = params.ownerName?.trim() || null
  await db.deptOrderOwner.upsert({
    where: { venue_dept: { venue, dept } },
    create: { venue, dept, ownerName, active: params.active ?? true },
    update: {
      ownerName,
      ...(params.active !== undefined ? { active: params.active } : {}),
    },
  })
  revalidatePath("/order-departments")
  revalidatePath("/kitchen/order")
  return { ok: true }
}

export async function setItemDept(params: {
  approvedItemId: string
  /** Null clears the override and falls back to the category default. */
  dept: OrderDept | null
}): Promise<{ ok: boolean }> {
  await assertTier("SENIOR")
  await db.approvedSupplierItem.update({
    where: { id: params.approvedItemId },
    data: { dept: params.dept },
  })
  revalidatePath("/order-departments")
  revalidatePath("/kitchen/order")
  return { ok: true }
}

export type DeptAssignmentRow = {
  id: string
  name: string
  packSize: string | null
  category: string | null
  supplierName: string
  /** Explicit override, null when it's running on the category default. */
  dept: OrderDept | null
  resolvedDept: OrderDept
}

export async function listDeptAssignments(): Promise<DeptAssignmentRow[]> {
  await assertTier("SENIOR")
  const items = await itemsByDept()
  return items.map((it) => ({
    id: it.id,
    name: it.name,
    packSize: it.packSize,
    category: it.category,
    supplierName: it.supplier.name,
    dept: it.dept,
    resolvedDept: it.resolvedDept,
  }))
}
