"use server"

import { assertPage, assertTier, getTier, hasTier } from "@/lib/tier-auth"
import { getPerson } from "@/lib/person-session"
import { mayEditPar, parsePar, parVenue } from "@/lib/dept-par"

import { db } from "@/lib/db"
import { revalidatePath } from "next/cache"
import Decimal from "decimal.js"
import type { OrderDept, Venue } from "@/generated/prisma/client"
import { ORDER_DEPTS, DEPT_LABEL, deptForItem } from "@/lib/departments"
import { orderEmailSnapshot } from "@/lib/orders/order-email"
import { findOrCreateTodayDraftOrder } from "@/lib/actions/order-checklist"
import { isManagerAuthed } from "@/lib/manager-auth"
import { loadOrderInsights, type InsightItem, type OrderInsights, type SupplierOrderInfo } from "@/lib/ordering/insights"
import type { OtherPrice } from "@/lib/ordering/other-suppliers"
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
import {
  approvedSince,
  attemptSend,
  cronHeartbeat,
  dispatchSupplierOrders,
  getSendingState,
  HEARTBEAT_STALE_MS,
  checkSent,
  loadEmailSuppliers,
  inPlay,
  pendingLines,
  raiseAndSend,
  sendOrderPush,
  sentDeliveries,
  setSendingState,
} from "@/lib/ordering/dispatch"
import { groupByOutlet, mayHaveGone, ORDER_SITES, sortPending, tryInAir, type SendingMode } from "@/lib/ordering/dispatch-rules"
import { fmtDay, fmtDayRel, nextDelivery, parseHm } from "@/lib/ordering/schedule"
import { buildOrderBoard, cardsForDept, neverApproved, withoutPrices, type CardLine, type OrderCard } from "@/lib/ordering/cards"
import { deadlineWords } from "@/lib/ordering/card-text"
import { getGmailConnectionStatus } from "@/lib/gmail/token"

// ------------------------------------------------------------------
// Department ordering.
//
//   1. Each department has its own order form in staff tools, holding only
//      that department's items across every supplier. Anyone on the section
//      can add quantities through the day; it saves as they go.
//   2. At close the department head reviews and approves (or taps "nothing
//      needed today" for an empty day).
//   3. Approving is what sends: a supplier that takes email and has
//      confirmed its cut-off gets its order then (Bidfood once at 3:30pm),
//      from src/lib/ordering/dispatch.ts. Everything else sits on the order
//      sheet, regrouped BY SUPPLIER, for the chef to place and tap Placed.
//   4. Every page reads where each order stands from one place
//      (src/lib/ordering/cards.ts), so nothing says "sent" until Gmail has
//      taken the email, and anything that will not arrive as expected is
//      shown in red with what to do.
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
  /** Orders that need a person now: not sent, bounced, or held past a cut-off. */
  problems: Array<{ supplier: string; headline: string }>
  /** Sections that put items on an earlier day's order and never approved it. */
  neverApproved: Array<{ dept: OrderDept; day: string; lines: number }>
  sending: { mode: SendingMode }
  /** Sending is on and the automatic sender has gone quiet. */
  senderDown: boolean
  /** Where the orders stand could not be read: the page says so, it never shows a clean sheet. */
  boardError: boolean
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
  /** Packs waiting to go (not on an order yet). */
  quantity: number | null
  note: string | null
  enteredBy: string | null
  /** Packs already on an order today. More can still be added: it goes as an extra. */
  ordered: number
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
  /**
   * Managers only. `packPrice` is what we were last charged when an invoice
   * says so (Chloe, 12 Dec 2026: "updated to what they are charging and keep
   * in brackets what was quoted"); `quoted` is then the order-form price it
   * replaced, null for an invoice-priced item (it has no quote).
   */
  quoted: number | null
  /** The invoice date `packPrice` is from, when it is from an invoice. */
  chargedOn: string | null
  /** Per kg / L / each of `packPrice`, null when the item has no unit price. */
  perUnit: { price: number; unit: string } | null
  /** The same product at other suppliers, cheapest first: green cheaper, red dearer than ours. */
  others: OtherPrice[]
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
  /** Where this section's lines stand with each supplier (approved lines only). */
  cards: OrderCard[]
  /** Suppliers the app emails itself: when the section has to approve by. Keyed by supplier id. */
  deadlines: Record<string, { text: string; tone: "plain" | "bad" }>
  sending: { mode: SendingMode }
  /** Where the orders stand could not be read: the page says so, it never shows "all ordered". */
  boardError: boolean
}


export type EodSheet = {
  venue: Venue
  dateLabel: string
  /** Departments that haven't approved yet. */
  waitingOn: Array<{ dept: OrderDept; ownerName: string | null }>
  /** Every supplier's order and where it stands, worst first. */
  cards: OrderCard[]
  /** Approved and not on an order yet. */
  grandTotal: number
  /** False = every price and total arrives as 0. */
  showPrices: boolean
  tradePct: number | null
  suppliersInfo: Record<string, OrderSupplierInfo>
  money: OrderMoney | null
  /** Supplier emails: off = nothing goes; trial = to our own inbox only; live = to suppliers. */
  sending: { mode: SendingMode; forcedOff: boolean }
  /** Sending is on and the automatic sender has gone quiet. */
  senderDown: boolean
}

/** What a button on an order card comes back with. */
export type CardActionResult = {
  ok: boolean
  error?: string
  /** One line to show, and how it went. */
  note?: string
  tone?: "ok" | "wait" | "bad"
  /** Test only: what would have gone. */
  preview?: string
  /** The cards again, fresh (the whole sheet, or one section's). */
  cards?: OrderCard[]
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
  const [depts, items, requests, board, stale] = await Promise.all([
    activeDepts(venue),
    itemsByDept(venue),
    db.deptOrderRequest.findMany({
      where: { venue, requestDate: date },
      include: { lines: { include: { item: { select: { packPrice: true } } } } },
    }),
    safeBoard(venue),
    neverApproved(venue).catch(() => []),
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
  // A line counts as placed only when its order has really gone (emailed and
  // taken by Gmail, or placed by hand): not a trial's, not one whose email
  // has not gone or bounced.
  const stateByOrder = new Map((board?.cards ?? []).flatMap((c) => (c.orderId ? [[c.orderId, c.state] as const] : [])))
  for (const l of approvedLines) {
    const sup = itemById.get(l.approvedItemId)?.supplier.id
    if (!sup) continue
    const st = l.purchaseOrderId ? stateByOrder.get(l.purchaseOrderId) : undefined
    // When the board cannot be read, nothing is counted as placed.
    const gone = l.orderedAt != null && board != null && (st === "sent" || st === "placed")
    if (gone) sent.add(sup)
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
    problems: (board?.cards ?? []).filter((c) => c.tone === "bad").map((c) => ({ supplier: c.outlet ? `${c.supplierName} (${c.outlet})` : c.supplierName, headline: c.headline })),
    neverApproved: stale.map((x) => ({ dept: x.dept, day: fmtDayRel(x.date, new Date()), lines: x.lines })),
    sending: { mode: board?.sending.mode ?? "off" },
    senderDown: board?.cron.stale ?? false,
    boardError: board == null,
  }
}

/** Where the orders stand. The order pages must still open if this cannot be read. */
async function safeBoard(venue: Venue) {
  try {
    return await buildOrderBoard(venue)
  } catch (e) {
    console.error("[dept-orders] order board failed", e)
    return null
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

  const [owner, items, request, pars, tier, person, others, board, sendingState, emailSuppliers] = await Promise.all([
    db.deptOrderOwner.findUnique({
      where: { venue_dept: { venue, dept } },
      select: { ownerName: true },
    }),
    itemsByDept(venue),
    db.deptOrderRequest.findUnique({
      where: { venue_dept_requestDate: { venue, dept, requestDate: date } },
      include: { lines: true },
    }),
    db.deptItemPar.findMany({ where: { venue: parVenue(venue) }, select: { approvedItemId: true, par: true } }),
    getTier(),
    getPerson(),
    // Other sections' lines today, not ordered yet: they count against the week too.
    db.deptOrderLine.findMany({
      where: { orderedAt: null, request: { venue, requestDate: date, dept: { not: dept } } },
      select: { quantity: true, item: { select: { supplierId: true, packPrice: true } } },
    }),
    safeBoard(venue),
    getSendingState(),
    loadEmailSuppliers(),
  ])

  // One waiting line per item; anything already on an order is added up beside it.
  const lineByItem = new Map((request?.lines ?? []).filter((l) => !l.orderedAt).map((l) => [l.approvedItemId, l]))
  const orderedByItem = new Map<string, number>()
  for (const l of request?.lines ?? []) {
    if (l.orderedAt) orderedByItem.set(l.approvedItemId, Math.round(((orderedByItem.get(l.approvedItemId) ?? 0) + Number(l.quantity)) * 100) / 100)
  }
  const parByItem = new Map(pars.map((p) => [p.approvedItemId, Number(p.par)]))
  const canEditPar = mayEditPar({
    ownerName: owner?.ownerName,
    person: person ? { id: person.id, name: person.name } : null,
    tier,
  })

  // This section's items, plus anything already on its order today: an item
  // moved to another form (or taken off the list) after it was put on still
  // shows, so nobody approves a line they cannot see.
  const onOrder = new Set((request?.lines ?? []).map((l) => l.approvedItemId))
  const known = new Set(items.map((it) => it.id))
  const strays = [...onOrder].filter((id) => !known.has(id))
  const extra = strays.length
    ? (await db.approvedSupplierItem.findMany({ where: { id: { in: strays } }, include: { supplier: { select: { id: true, name: true } } } })).map((it) => ({ ...it, resolvedDept: dept }))
    : []
  const mine = [...items.filter((it) => it.resolvedDept === dept || onOrder.has(it.id)), ...extra]
  // The suppliers we chose not to use, for the price comparison beside each line (managers only).
  const switchedOff = showPrices
    ? await db.approvedSupplierItem
        .findMany({ where: { active: false, priceSource: "FORM" }, include: { supplier: { select: { id: true, name: true } } } })
        .catch(() => [])
    : []
  const insights = await safeInsights({
    venue,
    items: items.map(toInsightItem),
    rowIds: mine.map((it) => it.id),
    withMoney: showPrices,
    compareAlso: switchedOff.map((it) => ({ ...toInsightItem({ ...it, resolvedDept: dept }), active: false })),
  })

  const rows: DeptFormRow[] = mine
    .map((it) => {
      const line = lineByItem.get(it.id)
      const ins = insights?.rows[it.id]
      const stored = Number(it.packPrice)
      const charged = showPrices ? (ins?.charged ?? null) : null
      const isInvoiceItem = it.priceSource === "INVOICE"
      // An invoice-priced item already carries its latest invoice; a newer one this week wins.
      const useCharged = !!charged && (!isInvoiceItem || !it.priceDate || charged.date >= it.priceDate.toISOString().slice(0, 10))
      const price = useCharged && charged ? charged.pack : stored
      const unitPrice = useCharged && charged ? charged.unit : it.unitPrice == null ? null : Number(it.unitPrice)
      return {
        approvedItemId: it.id,
        name: it.name,
        packSize: it.packSize,
        packPrice: showPrices ? price : 0,
        quoted: showPrices && useCharged && !isInvoiceItem ? stored : null,
        chargedOn: showPrices ? (useCharged && charged ? charged.date : isInvoiceItem && it.priceDate ? it.priceDate.toISOString().slice(0, 10) : null) : null,
        perUnit: showPrices && unitPrice != null && unitPrice > 0 && it.unit ? { price: Math.round(unitPrice * 100) / 100, unit: it.unit } : null,
        others: showPrices ? (ins?.others ?? []) : [],
        unit: it.unit,
        category: it.category,
        supplierId: it.supplier.id,
        supplierName: it.supplier.name,
        quantity: line ? Number(line.quantity) : null,
        note: line?.note ?? null,
        enteredBy: line?.enteredBy ?? null,
        ordered: orderedByItem.get(it.id) ?? 0,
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
    cards: deptCards(board?.cards ?? [], dept, showPrices),
    // Only while suppliers are really emailed: in a trial the chef orders the usual way, to the usual times.
    deadlines: sendingState.live ? deadlinesFor(emailSuppliers, venue, new Set(mine.map((it) => it.supplier.id))) : {},
    sending: { mode: sendingState.mode },
    boardError: board == null,
  }
}

function deptCards(cards: OrderCard[], dept: OrderDept, showPrices: boolean): OrderCard[] {
  const mine = cardsForDept(cards, dept)
  return showPrices ? mine : withoutPrices(mine)
}

/** For each supplier the app emails itself: when this has to be approved by, or that email has closed. */
function deadlinesFor(emailSuppliers: Awaited<ReturnType<typeof loadEmailSuppliers>>, venue: Venue, supplierIds: Set<string>) {
  const now = new Date()
  const out: Record<string, { text: string; tone: "plain" | "bad" }> = {}
  for (const es of emailSuppliers) {
    const cfg = es.venues[venue]
    if (!cfg || !es.confirmed || !supplierIds.has(es.id)) continue
    out[es.id] = deadlineWords({ supplier: es.name, schedule: cfg.schedule, now, fallback: es.orderNote })
  }
  return out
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
  // Tea Garden saves to the Beach House: Currumbin has one set of pars.
  const at = parVenue(venue)
  if (par == null) {
    await db.deptItemPar.deleteMany({ where: { venue: at, approvedItemId } })
  } else {
    await db.deptItemPar.upsert({
      where: { venue_approvedItemId: { venue: at, approvedItemId } },
      create: { venue: at, approvedItemId, par: new Decimal(par), updatedBy: person?.name ?? null },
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

  // The waiting line for this item. A line already on an order is never
  // touched: more of the same item goes on a new line, as an extra order.
  const waitingLine = () => db.deptOrderLine.findFirst({ where: { requestId: request.id, approvedItemId, orderedAt: null } })
  let existing = await waitingLine()

  const stillOpen = { orderedAt: null, request: { status: "OPEN" as const } }
  const tooLate = { ok: false, error: "Already approved. Reopen it to make changes." }
  if (!quantity || quantity <= 0) {
    if (existing) {
      const gone = await db.deptOrderLine.deleteMany({ where: { id: existing.id, ...stillOpen } })
      if (gone.count !== 1) return tooLate
    }
  } else {
    if (!existing) {
      try {
        await db.deptOrderLine.create({
          data: {
            requestId: request.id,
            approvedItemId,
            quantity: new Decimal(quantity),
            note: params.note ?? null,
            enteredBy: params.enteredBy ?? null,
          },
        })
      } catch (e) {
        // Two iPads added the same item at the same moment: the database
        // keeps one waiting line per item, so update the one that won.
        existing = await waitingLine()
        if (!existing) throw e
      }
    }
    if (existing) {
      const changed = await db.deptOrderLine.updateMany({
        where: { id: existing.id, ...stillOpen },
        data: {
          quantity: new Decimal(quantity),
          note: params.note !== undefined ? params.note : existing.note,
          enteredBy: params.enteredBy ?? existing.enteredBy,
        },
      })
      if (changed.count !== 1) return tooLate
    } else {
      // Added in the same second the section was approved: nobody checked it, so it does not ride along.
      const now = await db.deptOrderRequest.findUnique({ where: { id: request.id }, select: { status: true } })
      if (now?.status === "APPROVED") {
        await db.deptOrderLine.deleteMany({ where: { requestId: request.id, approvedItemId, orderedAt: null } })
        return tooLate
      }
    }
  }

  revalidatePath("/kitchen/order")
  return { ok: true }
}

export async function approveDeptRequest(params: {
  venue: Venue
  dept: OrderDept
  approvedBy: string
  notes?: string | null
}): Promise<{ ok: boolean; error?: string; form?: DeptForm }> {
  await assertTier("STAFF") // every chef orders for their section (Chloe, 12 Oct 2026)
  const name = params.approvedBy.trim()
  if (!name) return { ok: false, error: "Put your name in first" }

  const request = await findOrCreateRequest(params.venue, params.dept)
  // A second tap, or an iPad that has not refreshed, changes nothing: moving
  // the approval time could turn an order that is on track into a late one.
  const approved = await db.deptOrderRequest.updateMany({
    where: { id: request.id, status: "OPEN" },
    data: {
      status: "APPROVED",
      approvedBy: name,
      approvedAt: new Date(),
      notes: params.notes ?? request.notes,
    },
  })
  if (approved.count !== 1) return { ok: true, form: await getDeptForm({ venue: params.venue, dept: params.dept }) }

  // One-stop ordering: suppliers that take email and have confirmed their
  // cut-off get their order now (only once an owner has switched sending
  // on; until then nothing goes). Whatever happens here, the form that
  // goes back is read from the database, so the page shows what really went.
  try {
    const sending = await getSendingState()
    if (sending.active) await dispatchSupplierOrders({ trigger: "approve", venue: params.venue, by: name })
  } catch (e) {
    console.error("[dept-orders] dispatch on approve failed", e)
  }

  revalidatePath("/kitchen/order")
  revalidatePath("/kitchen/order/sheet")
  return { ok: true, form: await getDeptForm({ venue: params.venue, dept: params.dept }) }
}

/**
 * Open an approved section again to add or change things. Lines already on
 * an order stay exactly as they went; anything added goes as an extra order
 * when the section is approved again. While it is open, nothing on it that
 * has not gone yet is sent.
 */
export async function reopenDeptRequest(params: {
  venue: Venue
  dept: OrderDept
}): Promise<{ ok: boolean; error?: string; form?: DeptForm }> {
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
  })
  if (!request) return { ok: false, error: "Nothing to reopen" }

  await db.deptOrderRequest.update({
    where: { id: request.id },
    data: { status: "OPEN", approvedBy: null, approvedAt: null },
  })
  revalidatePath("/kitchen/order")
  revalidatePath("/kitchen/order/sheet")
  return { ok: true, form: await getDeptForm({ venue: params.venue, dept: params.dept }) }
}

/**
 * A section put items on an earlier day's order and never approved it, so
 * nothing on it was ordered. Bring those lines into today's order (still
 * to be approved), and clear the old one.
 */
export async function bringForwardUnapproved(params: { venue: Venue; dept: OrderDept }): Promise<{ ok: boolean; error?: string; moved?: number }> {
  await assertTier("STAFF")
  const today = todayAest()
  const olds = await db.deptOrderRequest.findMany({
    where: { venue: params.venue, dept: params.dept, status: "OPEN", requestDate: { gte: new Date(today.getTime() - 2 * 86_400_000), lt: today }, lines: { some: {} } },
    orderBy: { requestDate: "desc" },
    include: { lines: true },
  })
  if (!olds.length) return { ok: false, error: "Nothing to bring forward" }
  const target = await findOrCreateRequest(params.venue, params.dept)
  if (target.status === "APPROVED") return { ok: false, error: "Today's order is already approved. Reopen it first, then bring these in." }
  let moved = 0
  await db.$transaction(async (tx) => {
    // Newest day first: for an item on more than one day, the latest number stands.
    for (const l of olds.flatMap((o) => o.lines)) {
      if (l.orderedAt) continue
      const open = await tx.deptOrderLine.findFirst({ where: { requestId: target.id, approvedItemId: l.approvedItemId, orderedAt: null } })
      // Already on today's order: today's number stands.
      if (open) await tx.deptOrderLine.delete({ where: { id: l.id } })
      else {
        await tx.deptOrderLine.update({ where: { id: l.id }, data: { requestId: target.id, lateOkFor: null } })
        moved++
      }
    }
    // Every older unapproved day for this section is now dealt with.
    await tx.deptOrderLine.deleteMany({ where: { orderedAt: null, request: { venue: params.venue, dept: params.dept, status: "OPEN", requestDate: { lt: today } } } })
  })
  revalidatePath("/kitchen/order")
  return { ok: true, moved }
}

/** "They were ordered another way" for an earlier day's unapproved lines: clear them so they stop being flagged. */
export async function dismissUnapproved(params: { venue: Venue; dept: OrderDept }): Promise<{ ok: boolean }> {
  await assertTier("STAFF")
  const today = todayAest()
  await db.deptOrderLine.deleteMany({ where: { orderedAt: null, request: { venue: params.venue, dept: params.dept, status: "OPEN", requestDate: { lt: today } } } })
  revalidatePath("/kitchen/order")
  return { ok: true }
}

// ─── The order sheet: every supplier's order and where it stands ────────────

/**
 * What the order sheet page shows. Supplier prices and totals are for
 * managers; anyone else on the sign in gets the same sheet with the money
 * blanked, so they can still check quantities and place orders.
 */
export async function getEodSheet(venue: Venue): Promise<EodSheet> {
  await assertPage("/kitchen/order/sheet")
  const date = todayAest()
  const [board, manager, items, depts, requests] = await Promise.all([
    buildOrderBoard(venue),
    isManagerAuthed(),
    itemsByDept(venue),
    activeDepts(venue),
    db.deptOrderRequest.findMany({ where: { venue, requestDate: date }, select: { dept: true, status: true } }),
  ])
  const insights = await safeInsights({
    venue,
    items: items.map(toInsightItem),
    rowIds: [],
    withMoney: manager,
  })
  const reqByDept = new Map(requests.map((r) => [r.dept, r]))
  const waitingOn = depts.filter(({ dept }) => reqByDept.get(dept)?.status !== "APPROVED").map(({ dept, ownerName }) => ({ dept, ownerName }))
  const grandTotal = Math.round(board.cards.filter((c) => !c.orderId).reduce((s, c) => s + c.total, 0) * 100) / 100
  return {
    venue,
    dateLabel: dateLabel(date),
    waitingOn,
    cards: manager ? board.cards : withoutPrices(board.cards),
    grandTotal: manager ? grandTotal : 0,
    showPrices: manager,
    tradePct: insights?.tradePct ?? null,
    suppliersInfo: supplierInfo(insights),
    money: manager && insights?.money ? { ...insights.money, todayIdx: insights.todayIdx, otherSections: {} } : null,
    sending: board.sending,
    senderDown: board.cron.stale,
  }
}

/**
 * The cards a button's caller should show next: one section's (the section
 * pages, any staff) or the whole sheet's (the order sheet). Money only for
 * managers, as everywhere.
 */
async function freshCards(venue: Venue, dept?: OrderDept): Promise<OrderCard[]> {
  const [board, manager] = await Promise.all([buildOrderBoard(venue), isManagerAuthed()])
  const cards = dept ? cardsForDept(board.cards, dept) : board.cards
  return manager ? cards : withoutPrices(cards)
}

function touched() {
  revalidatePath("/kitchen/order")
  revalidatePath("/kitchen/order/sheet")
  revalidatePath("/orders")
}

/** The waiting, approved lines a button was pressed for, checked against the venue and supplier. */
async function waitingLines(p: { venue: Venue; supplierId: string; lineIds: string[] }) {
  if (!p.lineIds.length) return []
  return db.deptOrderLine.findMany({
    where: {
      id: { in: p.lineIds },
      orderedAt: null,
      item: { supplierId: p.supplierId },
      request: { venue: p.venue, status: "APPROVED" },
      ...inPlay(new Date()),
    },
    include: { item: true },
  })
}

/**
 * "Placed" / "I ordered it another way": the chef has placed these lines
 * himself (Fresho, Ordermentum, a web shop, a call). The order is recorded
 * with how it went and the lines are locked, so the app never emails them.
 * Nothing is sent.
 *
 * `force` skips the "every department is in" check on the order sheet, for
 * when a section has gone home without approving and a cutoff is coming.
 * `dryRun` (or SUPPLIER_ORDER_DRY_RUN=1) writes nothing: for testing.
 */
export async function placeOrderByHand(params: {
  venue: Venue
  supplierId: string
  lineIds: string[]
  by: string
  /** A section page passes its section: it gets its own cards back. */
  dept?: OrderDept
  force?: boolean
  dryRun?: boolean
}): Promise<CardActionResult> {
  await assertTier("STAFF")
  const by = params.by.trim()
  if (!by) return { ok: false, error: "Put your name in first" }
  let lineRows = await waitingLines(params)
  if (lineRows.length === 0) return { ok: false, error: "Nothing left to place for that supplier. Refresh the page.", cards: await freshCards(params.venue, params.dept) }

  if (!params.dept && !params.force) {
    const date = todayAest()
    const [depts, requests] = await Promise.all([activeDepts(params.venue), db.deptOrderRequest.findMany({ where: { venue: params.venue, requestDate: date }, select: { dept: true, status: true } })])
    const open = depts.filter((d) => requests.find((r) => r.dept === d.dept)?.status !== "APPROVED")
    if (open.length) return { ok: false, error: `Still waiting on ${open.map((w) => DEPT_LABEL[w.dept]).join(", ")}` }
  }

  const supplier = await db.supplier.findUnique({ where: { id: params.supplierId }, select: { name: true, orderChannel: true } })
  if (!supplier) return { ok: false, error: "Supplier not found" }
  const placedVia = placedViaFor(supplier.orderChannel)

  if (params.dryRun || supplierOrderDryRunForced()) {
    return {
      ok: true,
      tone: "wait",
      note: `Test only: this would record ${supplier.name} as placed. Nothing was sent or saved.`,
      preview: orderText({
        supplierName: supplier.name,
        venueLabel: VENUE_LABEL[params.venue].replace(/\s*\(.*\)$/, ""),
        lines: lineRows.map((l) => ({ name: l.item.name, packSize: l.item.packSize, quantity: Number(l.quantity) })),
      }),
    }
  }

  // A trial: the supplier is never emailed and the chef has placed it the
  // usual way. The test email for these lines still goes to our own inbox
  // (so the trial shows every order), and the order is recorded as placed.
  if (await placedInTrial({ venue: params.venue, supplierId: params.supplierId, lineIds: lineRows.map((l) => l.id), by })) {
    lineRows = await waitingLines(params)
    if (lineRows.length === 0) {
      touched()
      return { ok: true, tone: "ok", note: `${supplier.name} order recorded as placed.`, cards: await freshCards(params.venue, params.dept) }
    }
  }

  const orderId = await findOrCreateTodayDraftOrder(params.supplierId, params.venue)

  // Claim the lines BEFORE anything else, and only lines nothing else has
  // taken: the supplier email run (dispatch.ts) may have just emailed some
  // of them. If something falls over after this, the order is left to
  // finish in admin rather than the lines being free to go out twice.
  await db.deptOrderLine.updateMany({
    where: { id: { in: lineRows.map((l) => l.id) }, orderedAt: null },
    data: { purchaseOrderId: orderId, orderedAt: new Date() },
  })
  const claimedIds = new Set(
    (await db.deptOrderLine.findMany({ where: { id: { in: lineRows.map((l) => l.id) }, purchaseOrderId: orderId }, select: { id: true } })).map((r) => r.id)
  )
  const mineRows = lineRows.filter((l) => claimedIds.has(l.id))
  if (mineRows.length === 0) return { ok: false, error: "Those lines have just gone on another order.", cards: await freshCards(params.venue, params.dept) }

  // Merge to one PO line per item, then upsert by the same description
  // format the admin order form writes, so a line the orderer already
  // ticked in admin is updated rather than duplicated.
  const merged = new Map<string, { item: (typeof lineRows)[number]["item"]; qty: number }>()
  for (const l of mineRows) {
    const cur = merged.get(l.approvedItemId)
    if (cur) cur.qty += Number(l.quantity)
    else merged.set(l.approvedItemId, { item: l.item, qty: Number(l.quantity) })
  }
  try {
   for (const { item, qty } of merged.values()) {
    const description = item.packSize ? `${item.name} (${item.packSize})` : item.name
    const packPrice = Number(item.packPrice)
    const existing = await db.purchaseOrderLine.findFirst({ where: { orderId, description } })
    const data = {
      quantity: new Decimal(qty),
      unit: "pack",
      unitPrice: new Decimal(packPrice),
      lineTotal: new Decimal(Math.round(packPrice * qty * 100) / 100),
      description,
      ingredientId: item.ingredientId,
    }
    if (existing) await db.purchaseOrderLine.update({ where: { id: existing.id }, data })
    else await db.purchaseOrderLine.create({ data: { orderId, ...data } })
   }
   const lines = await db.purchaseOrderLine.findMany({ where: { orderId }, select: { lineTotal: true } })
   await db.purchaseOrder.update({ where: { id: orderId }, data: { subtotal: new Decimal(lines.reduce((s, l) => s + Number(l.lineTotal), 0)) } })

   // Placed by hand: submitted in ONE write with no address, so nothing can
   // ever email it (the admin submit would copy Supplier.email, the invoice
   // sender).
   await submitDeptOrder({ orderId, by, emailTo: null, placedVia })
  } catch (e) {
    // The shared draft could not be finished (someone had it open in admin).
    // The lines are claimed, so they can never be emailed; put them on an
    // order of their own so they still show as placed, not vanish.
    console.error("[dept-orders] placed-by-hand draft failed, recording on its own order", e)
    await db.$transaction(async (tx) => {
      const rows = [...merged.values()].map(({ item, qty }) => {
        const packPrice = Number(item.packPrice)
        return { description: item.packSize ? `${item.name} (${item.packSize})` : item.name, quantity: new Decimal(qty), unit: "pack", unitPrice: new Decimal(packPrice), lineTotal: new Decimal(Math.round(packPrice * qty * 100) / 100), ingredientId: item.ingredientId }
      })
      const own = await tx.purchaseOrder.create({
        data: {
          supplierId: params.supplierId,
          venue: params.venue,
          status: "SUBMITTED",
          orderDate: todayAest(),
          subtotal: new Decimal(rows.reduce((t, r) => t + Number(r.lineTotal), 0)),
          submittedAt: new Date(),
          submittedBy: by,
          placedVia,
          emailTo: null,
        },
        select: { id: true },
      })
      await tx.purchaseOrderLine.createMany({ data: rows.map((r) => ({ orderId: own.id, ...r })) })
      await tx.deptOrderLine.updateMany({ where: { id: { in: [...claimedIds] }, purchaseOrderId: orderId }, data: { purchaseOrderId: own.id } })
    })
  }

  touched()
  return { ok: true, tone: "ok", note: `${supplier.name} order recorded as placed.`, cards: await freshCards(params.venue, params.dept) }
}

/**
 * "Placed" during a trial, for lines the app would email once it is on:
 * raise the trial order (its email goes to our own inbox, never the
 * supplier) and mark it placed by hand. True when it took any lines.
 */
async function placedInTrial(p: { venue: Venue; supplierId: string; lineIds: string[]; by: string }): Promise<boolean> {
  const s = await sortedFor(p)
  if ("error" in s || s.state.mode !== "trial" || !s.lines.length) return false
  let took = false
  for (const g of groupByOutlet(s.cfg, s.lines)) {
    try {
      const r = await raiseAndSend({ supplier: s.es, venue: p.venue, outlet: g.outlet, lines: g.lines, delivery: nextDelivery(s.cfg.schedule, s.now), extra: false, by: p.by, mode: "trial", now: s.now })
      if (!r.orderId) continue
      took = true
      // Only a trial's order: it is ours to close.
      await db.purchaseOrder.updateMany({ where: { id: r.orderId, trial: true, status: "SUBMITTED" }, data: { placedVia: "BY_HAND", submittedBy: p.by, emailCc: null } })
    } catch (e) {
      console.error("[dept-orders] trial order on Placed failed", e)
    }
  }
  return took
}

/** Sending is off: the email this supplier would get for what is on the sheet now. Sends and saves nothing. */
export async function previewOrderEmail(params: { venue: Venue; supplierId: string }): Promise<CardActionResult> {
  await assertTier("STAFF")
  const es = (await loadEmailSuppliers()).find((x) => x.id === params.supplierId)
  const cfg = es?.venues[params.venue]
  if (!es || !cfg) return { ok: false, error: "That supplier isn't set up for email orders at this venue." }
  const now = new Date()
  const lines = (await pendingLines({ venue: params.venue, supplierId: es.id, now, approvedSince: null })).filter((l) => l.approvedAt != null)
  if (lines.length === 0) return { ok: false, error: "Nothing approved for that supplier" }
  const previews: string[] = []
  for (const g of groupByOutlet(cfg, lines)) {
    const r = await raiseAndSend({ supplier: es, venue: params.venue, outlet: g.outlet, lines: g.lines, delivery: nextDelivery(cfg.schedule, now), extra: false, by: "preview", mode: "dry", now })
    previews.push(`To: ${r.to}${r.cc ? `\nCc: ${r.cc}` : ""}\nSubject: ${r.subject}\n\n${r.body}`)
  }
  return { ok: true, tone: "wait", note: `Test only: this is the email ${es.name} would get. Nothing was sent or saved.`, preview: previews.join("\n\n----------\n\n") }
}

/** One supplier's lines, sorted the way the sender sorts them, for the buttons below. */
async function sortedFor(p: { venue: Venue; supplierId: string; lineIds: string[] }) {
  const state = await getSendingState()
  const es = (await loadEmailSuppliers()).find((x) => x.id === p.supplierId)
  const cfg = es?.venues[p.venue]
  if (!state.active) return { error: "Supplier emails are switched off. Order it another way and tap Placed." as const }
  if (!es || !cfg || !es.confirmed) return { error: "The app does not email that supplier. Order it the usual way and tap Placed." as const }
  const now = new Date()
  const ids = new Set(p.lineIds)
  const lines = (await pendingLines({ venue: p.venue, supplierId: es.id, now, approvedSince: approvedSince(state.since, es) })).filter((l) => ids.has(l.id))
  return { state, es, cfg, now, lines }
}

/**
 * A held order, the chef's choice "email it for the later day": the lines
 * were approved after the cut-off for the day they were wanted (or should
 * have gone and did not). This accepts the next delivery an email can still
 * reach and lets them go, now or at the batch time.
 */
export async function emailHeldOrder(params: { venue: Venue; supplierId: string; lineIds: string[]; by: string; dept?: OrderDept }): Promise<CardActionResult> {
  await assertTier("STAFF")
  const by = params.by.trim()
  if (!by) return { ok: false, error: "Put your name in first" }
  const s = await sortedFor(params)
  if ("error" in s) return { ok: false, error: s.error }
  if (!s.lines.length) return { ok: false, error: "Those lines have already gone. Refresh the page.", cards: await freshCards(params.venue, params.dept) }
  const delivery = nextDelivery(s.cfg.schedule, s.now)
  await db.deptOrderLine.updateMany({ where: { id: { in: s.lines.map((l) => l.id) }, orderedAt: null }, data: { lateOkFor: delivery.date } })
  const report = await dispatchSupplierOrders({ trigger: "approve", venue: params.venue, by })
  touched()
  const mine = report.results.filter((r) => r.supplierId === s.es.id)
  const failed = mine.some((r) => r.outcome === "failed")
  const sent = mine.some((r) => r.outcome === "sent")
  return {
    ok: true,
    tone: failed ? "bad" : sent ? "ok" : "wait",
    note: failed
      ? `The email to ${s.es.name} did not go. See the card below.`
      : sent
        ? `${s.state.mode === "trial" ? "TRIAL: emailed to our own inbox, not the supplier." : `Emailed to ${s.es.name}`} for delivery ${fmtDay(delivery.date)}.`
        : `OK. It will be emailed to ${s.es.name} for delivery ${fmtDay(delivery.date)}.`,
    cards: await freshCards(params.venue, params.dept),
  }
}

/** "Send now": lines that are on track and waiting (a batch before its time, or a run that has not come round). */
export async function sendOrderNow(params: { venue: Venue; supplierId: string; lineIds: string[]; by: string; dept?: OrderDept }): Promise<CardActionResult> {
  await assertTier("STAFF")
  const by = params.by.trim()
  if (!by) return { ok: false, error: "Put your name in first" }
  const s = await sortedFor(params)
  if ("error" in s) return { ok: false, error: s.error }
  let sent = 0
  let failed = 0
  let sending = 0
  let deliveryDate: string | null = null
  for (const g of groupByOutlet(s.cfg, s.lines)) {
    const sentFor = await sentDeliveries({ venue: params.venue, supplierId: s.es.id, account: g.outlet.account, trial: s.state.mode === "trial", now: s.now })
    const sort = sortPending(s.cfg.schedule, g.lines, s.now, sentFor)
    // Held lines never go from this button: they need the chef's choice.
    if (!sort.ready.length) continue
    const r = await raiseAndSend({ supplier: s.es, venue: params.venue, outlet: g.outlet, lines: sort.ready, delivery: sort.delivery, extra: sort.extra, by, mode: s.state.mode === "trial" ? "trial" : "live", now: s.now })
    deliveryDate = sort.delivery.date
    if (r.outcome === "sent") sent++
    if (r.outcome === "failed") failed++
    if (r.outcome === "sending") sending++
  }
  touched()
  if (!sent && !failed && !sending) return { ok: false, error: "Nothing was ready to send. Refresh the page.", cards: await freshCards(params.venue, params.dept) }
  if (!sent && !failed) return { ok: true, tone: "wait", note: `It is being sent to ${s.es.name} right now. It turns green when it has gone.`, cards: await freshCards(params.venue, params.dept) }
  return {
    ok: true,
    tone: failed ? "bad" : "ok",
    note: failed
      ? `The email to ${s.es.name} did not go. See the card below.`
      : `${s.state.mode === "trial" ? "TRIAL: emailed to our own inbox, not the supplier." : `Emailed to ${s.es.name}`}${deliveryDate ? ` for delivery ${fmtDay(deliveryDate)}` : ""}.`,
    cards: await freshCards(params.venue, params.dept),
  }
}

/** A raised order from a department request at this venue, for the two buttons below. */
async function raisedOrder(venue: Venue, orderId: string) {
  return db.purchaseOrder.findFirst({
    where: { id: orderId, venue, status: "SUBMITTED", placedVia: "EMAIL", deptOrderLines: { some: {} } },
    select: { id: true, trial: true, emailSentAt: true, emailBouncedAt: true, emailTriedAt: true, emailError: true, emailAttempts: true, supplier: { select: { name: true, orderChannel: true } } },
  })
}

/** "Send again": an order whose email has not gone (Sent is checked first, so it never goes twice), or one that bounced. */
export async function resendOrderEmail(params: { venue: Venue; orderId: string; dept?: OrderDept }): Promise<CardActionResult> {
  await assertTier("STAFF")
  const o = await raisedOrder(params.venue, params.orderId)
  if (!o) return { ok: false, error: "That order is no longer waiting. Refresh the page.", cards: await freshCards(params.venue, params.dept) }
  const state = await getSendingState()
  if (o.trial ? state.mode !== "trial" : state.mode !== "live") return { ok: false, error: "Supplier emails are switched off. Order it another way and tap I ordered it another way." }
  if (o.emailSentAt && o.emailBouncedAt) {
    // A bounce: that address is not taking mail, so the same email again is no use.
    return { ok: false, error: `${o.supplier.name}'s order address bounced it. Order it another way now, then tap I ordered it another way.`, cards: await freshCards(params.venue, params.dept) }
  } else if (o.emailSentAt) {
    return { ok: true, tone: "ok", note: `It has already gone to ${o.supplier.name}.`, cards: await freshCards(params.venue, params.dept) }
  }
  const r = await attemptSend(o.id, new Date(), 0)
  touched()
  return {
    ok: true,
    tone: r.outcome === "sent" ? "ok" : r.outcome === "busy" ? "wait" : "bad",
    note:
      r.outcome === "sent"
        ? `${o.trial ? "TRIAL: emailed to our own inbox, not the supplier." : `Emailed to ${o.supplier.name}.`}`
        : r.outcome === "busy"
          ? "The last try may still be going through. Give it two minutes: if it turns green it has gone, if it is still red tap Send again."
          : `It still did not go. Order it another way now, then tap I ordered it another way.`,
    cards: await freshCards(params.venue, params.dept),
  }
}

/**
 * "I ordered it another way" on an order whose email has not gone or
 * bounced: the chef has placed it himself. The order stops being retried,
 * so the supplier never gets it twice. Also "Placed" on a trial's order,
 * whose email only ever went to our own inbox.
 */
export async function markOrderPlacedByHand(params: { venue: Venue; orderId: string; by: string; dept?: OrderDept }): Promise<CardActionResult> {
  await assertTier("STAFF")
  const by = params.by.trim()
  if (!by) return { ok: false, error: "Put your name in first" }
  const o = await raisedOrder(params.venue, params.orderId)
  if (!o) return { ok: false, error: "That order is no longer waiting. Refresh the page.", cards: await freshCards(params.venue, params.dept) }
  if (!o.trial && o.emailSentAt && !o.emailBouncedAt) return { ok: false, error: `The email has gone to ${o.supplier.name} after all. Do not order it again.`, cards: await freshCards(params.venue, params.dept) }
  // Only if the email has not gone AND no try could still be landing: a try
  // in the air this second, or one that timed out a moment ago and may have
  // gone anyway, would otherwise send the order the chef has just placed
  // himself. (A trial's email only ever goes to our own inbox.)
  // A trial's order is always ours to close: its email only ever goes to our own inbox.
  const settled = o.trial || o.emailBouncedAt != null
  let done = { count: 0 }
  // The chef has ordered it himself, but nobody could confirm whether the email also went: say so.
  let unsure = false
  if (settled || !tryInAir(o, new Date())) {
    // A try that may have gone: one look in Sent before the chef is told to order it himself.
    if (!settled && mayHaveGone(o)) {
      const inSent = await checkSent(o.id)
      if (inSent === "sent") {
        touched()
        return { ok: false, error: `The email has gone to ${o.supplier.name} after all. Do not order it again.`, cards: await freshCards(params.venue, params.dept) }
      }
      unsure = inSent === "unknown"
    }
    done = await db.purchaseOrder.updateMany({
      // emailAttempts as just read: a try claimed since then bumps it, and this then does nothing.
      where: { id: o.id, status: "SUBMITTED", placedVia: "EMAIL", ...(settled ? {} : { emailSentAt: null, emailAttempts: o.emailAttempts }) },
      data: { placedVia: "BY_HAND", submittedBy: by, submittedAt: new Date(), emailTo: null, emailCc: null },
    })
  }
  touched()
  if (done.count !== 1) {
    const after = await db.purchaseOrder.findUnique({ where: { id: o.id }, select: { emailSentAt: true } })
    return {
      ok: false,
      error: after?.emailSentAt
        ? `The email has just gone to ${o.supplier.name}. Do not order it again.`
        : `The email to ${o.supplier.name} is being sent this minute. Wait two minutes: if it turns green it has gone and you do not need to order it. If it is still red, tap this again.`,
      cards: await freshCards(params.venue, params.dept),
    }
  }
  if (unsure) {
    return {
      ok: true,
      tone: "wait",
      note: `${o.supplier.name} order recorded as placed. The app could not confirm whether its email also went: ring ${o.supplier.name} and tell them to ignore a second copy.`,
      cards: await freshCards(params.venue, params.dept),
    }
  }
  return { ok: true, tone: "ok", note: `${o.supplier.name} order recorded as placed.`, cards: await freshCards(params.venue, params.dept) }
}

/**
 * The order pages call this when sending is on and the automatic sender
 * has gone quiet: do its run now, so an open page keeps orders moving.
 */
export async function runOrderSender(params: { venue: Venue; dept?: OrderDept }): Promise<CardActionResult> {
  await assertTier("STAFF")
  const state = await getSendingState()
  const beat = await cronHeartbeat()
  if (!state.active || (beat && Date.now() - beat.getTime() < HEARTBEAT_STALE_MS)) return { ok: true, cards: await freshCards(params.venue, params.dept) }
  try {
    await dispatchSupplierOrders({ trigger: "cron" })
  } catch (e) {
    console.error("[dept-orders] manual sender run failed", e)
    return { ok: false, error: "The automatic sender is not running. Place orders yourself and tell Chloe." }
  }
  touched()
  return { ok: true, cards: await freshCards(params.venue, params.dept) }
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
  /** The supplier has confirmed its email cut-off and delivery days: only then does the app email it. */
  confirmed: boolean
  /** ISO weekdays its order desk reads email (1 = Mon). Empty = every day. */
  orderDeskDays: number[]
  /** yyyy-mm-dd days it is shut, on top of public holidays. "+yyyy-mm-dd" = it does deliver that public holiday. */
  orderClosedDates: string[]
  /** Where the invoices come from: shown so nobody mistakes it for the order address. */
  invoiceEmail: string | null
}

const ISO_DAY = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

function venuesSummary(v: unknown): string {
  if (!v || typeof v !== "object" || Array.isArray(v)) return ""
  return Object.entries(v as Record<string, { account?: string | null; name?: string | null; deliveryDays?: number[]; depts?: Record<string, { account?: string | null; name?: string | null }> }>)
    .map(([venue, c]) => {
      const days = (c?.deliveryDays ?? []).map((d) => ISO_DAY[d] ?? "").filter(Boolean).join(" ")
      const depts = Object.entries(c?.depts ?? {})
        .map(([d, x]) => `${DEPT_LABEL[d as OrderDept] ?? d} on ${x?.account ? `account ${x.account}` : "its own account"}${x?.name ? ` (${x.name})` : ""}`)
        .join(", ")
      return `${VENUE_LABEL[venue as Venue]?.replace(/\s*\(.*\)$/, "") ?? venue}: ${c?.account ? `account ${c.account}` : "no account no."}${c?.name ? ` (${c.name})` : ""}${depts ? `; ${depts}` : ""}${days ? `, delivers ${days}` : ""}`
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
      orderConfirmedAt: true,
      orderDeskDays: true,
      orderClosedDates: true,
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
    confirmed: r.orderConfirmedAt != null,
    orderDeskDays: r.orderDeskDays,
    orderClosedDates: r.orderClosedDates,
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
  /** The supplier has confirmed its email cut-off and delivery days. */
  confirmed?: boolean
  orderDeskDays?: number[]
  orderClosedDates?: string[]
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
  if (mode === "BATCH" && cutoff && batchAt && (parseHm(batchAt) ?? 0) >= (parseHm(cutoff) ?? 0)) return { ok: false, error: "The once-a-day send time has to be before the cut-off" }
  const deskDays = params.orderDeskDays === undefined ? undefined : [...new Set(params.orderDeskDays.filter((d) => Number.isInteger(d) && d >= 1 && d <= 7))].sort()
  const closedDates = params.orderClosedDates === undefined ? undefined : [...new Set(params.orderClosedDates.map((d) => d.trim()).filter(Boolean))].sort()
  if (closedDates?.some((d) => !/^\+?\d{4}-\d{2}-\d{2}$/.test(d))) return { ok: false, error: "Closed days are dates like 2026-12-25, one per line" }
  let confirmedAt: Date | null | undefined
  if (params.confirmed !== undefined) {
    const current = await db.supplier.findUnique({ where: { id: params.supplierId }, select: { orderConfirmedAt: true, orderVenues: true } })
    if (params.confirmed) {
      if (channel !== "EMAIL") return { ok: false, error: "Only an email supplier can be confirmed for automatic emails" }
      if (!current?.orderVenues) return { ok: false, error: "This supplier has no venue accounts or delivery days set up yet" }
      // Confirmed means the cut-off is known: without one the app cannot tell an order that is too late.
      if (params.orderCutoff !== undefined && !cutoff) return { ok: false, error: "Put in the supplier's email cut-off time before ticking Confirmed" }
      // Keep the first time it was confirmed: only sections approved after it are emailed.
      confirmedAt = current.orderConfirmedAt ?? new Date()
    } else confirmedAt = null
  }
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
      ...(deskDays !== undefined ? { orderDeskDays: deskDays } : {}),
      ...(closedDates !== undefined ? { orderClosedDates: closedDates } : {}),
      // Taking a supplier off email also stops the app emailing it.
      ...(confirmedAt !== undefined ? { orderConfirmedAt: confirmedAt } : channel !== "EMAIL" ? { orderConfirmedAt: null } : {}),
    },
  })
  revalidatePath("/order-departments")
  revalidatePath("/kitchen/order")
  revalidatePath("/kitchen/order/sheet")
  return { ok: true }
}

// ─── Admin: the supplier email switch ───────────────────────────────────────

export type SendingReadiness = {
  /** The mailbox orders are sent from is connected. */
  gmail: boolean
  /** The 15-minute sender has run in the last half hour. */
  sender: boolean
  senderLastAt: string | null
  /** Devices with order alerts on, per venue that takes deliveries. */
  alertDevices: Array<{ venue: Venue; label: string; devices: number }>
  /** Suppliers the app will email (confirmed), and email suppliers it will not yet. */
  confirmed: string[]
  unconfirmed: string[]
}

export type SupplierSending = { mode: SendingMode; live: boolean; since: string | null; forcedOff: boolean; ready: SendingReadiness }

async function sendingReadiness(): Promise<SendingReadiness> {
  const [gmail, beat, subs, suppliers] = await Promise.all([
    getGmailConnectionStatus().catch(() => null),
    cronHeartbeat(),
    db.orderPushSub.groupBy({ by: ["venue"], _count: { _all: true } }),
    loadEmailSuppliers(),
  ])
  const venues = Object.keys(ORDER_SITES) as Venue[]
  return {
    gmail: !!gmail?.connected,
    sender: !!beat && Date.now() - beat.getTime() < HEARTBEAT_STALE_MS,
    senderLastAt: beat?.toISOString() ?? null,
    alertDevices: venues.map((v) => ({ venue: v, label: ORDER_SITES[v]!.name, devices: subs.find((s) => s.venue === v)?._count._all ?? 0 })),
    confirmed: suppliers.filter((s) => s.confirmed).map((s) => s.name).sort(),
    unconfirmed: suppliers.filter((s) => !s.confirmed).map((s) => s.name).sort(),
  }
}

export async function getSupplierSending(): Promise<SupplierSending> {
  await assertTier("SENIOR")
  const [st, ready] = await Promise.all([getSendingState(), sendingReadiness()])
  return { mode: st.mode, live: st.live, since: st.since?.toISOString() ?? null, forcedOff: st.forcedOff, ready }
}

/**
 * The supplier email switch. Off by default: nothing is sent. Trial: the
 * whole thing runs, but every email goes to our own inbox and the chefs
 * still place every order the usual way. Live: suppliers are emailed.
 * Going live is refused until the mailbox is connected, the sender is
 * running, and each venue has a device with order alerts on, because an
 * order that fails with nobody told is the one thing this must never do.
 * Switching on only ever sends sections approved from that moment.
 */
export async function setSupplierSending(params: { mode: SendingMode }): Promise<{ ok: boolean; error?: string }> {
  await assertTier("SENIOR")
  // Owners only: this is what lets the app email suppliers for real.
  if (!(await hasTier("OWNER"))) return { ok: false, error: "Only an owner can switch supplier emails on or off." }
  const mode: SendingMode = params.mode === "live" || params.mode === "trial" ? params.mode : "off"
  if (mode !== "off") {
    const ready = await sendingReadiness()
    if (!ready.gmail) return { ok: false, error: "The accounts mailbox is not connected, so nothing could be sent. Connect Gmail in Settings, Integrations first." }
    if (!ready.sender) return { ok: false, error: "The automatic sender has not run in the last half hour. It has to be running before this goes on." }
    if (mode === "live") {
      const none = ready.alertDevices.filter((d) => d.devices === 0)
      if (none.length) return { ok: false, error: `No device has order alerts on at ${none.map((d) => d.label).join(" or ")}. On the kitchen iPad there, open Ordering and tap Turn on alerts, then switch this on.` }
      if (ready.confirmed.length === 0) return { ok: false, error: "No supplier is confirmed for automatic emails yet." }
    }
  }
  await setSendingState(mode)
  revalidatePath("/order-departments")
  revalidatePath("/kitchen/order")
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
  await sendOrderPush(params.venue, "Order alerts are on", "This device will be told if a supplier order does not send, and before an order closes with a section not approved.", params.endpoint).catch(() => undefined)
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
