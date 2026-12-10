/**
 * Where every supplier's order stands at a venue, as one list of cards the
 * order sheet, the section pages and the Ordering hub all read. Built from
 * the same rules the sender uses (dispatch.ts, dispatch-rules sortPending),
 * so a page can never say "sent" about something the sender has not sent.
 *
 * Server only (reads the database). The wording is in card-text.ts.
 */
import type { OrderDept, Venue } from "@/generated/prisma/client"
import { db } from "@/lib/db"
import { VENUE_LABEL } from "@/lib/venues"
import { emailOrderTarget, orderText, placeInstruction } from "./channels"
import {
  bouncedWords,
  heldWords,
  manualWords,
  placedWords,
  readyWords,
  sentWords,
  trialPendingWords,
  trialWords,
  unsentWords,
  waitingWords,
  type CardTone,
} from "./card-text"
import { approvedSince, cronHeartbeat, getSendingState, HEARTBEAT_STALE_MS, inPlay, loadEmailSuppliers, lookbackDate, sentDeliveries } from "./dispatch"
import { groupByOutlet, sortPending, type EmailSupplier, type SendingMode } from "./dispatch-rules"
import { aestInstant, aestParts, closesAt, deliveryOn } from "./schedule"

export type CardState = "manual" | "ready" | "waiting" | "held" | "unsent" | "bounced" | "sent" | "trial" | "placed"

export type CardLine = {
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

export type OrderCard = {
  key: string
  supplierId: string
  supplierName: string
  /** The supplier's name for the account, when it has more than one here. */
  outlet: string | null
  account: string | null
  state: CardState
  tone: CardTone
  headline: string
  detail: string | null
  /** yyyy-mm-dd the order is for, when known. */
  deliveryDate: string | null
  lines: CardLine[]
  total: number
  depts: OrderDept[]
  /** The waiting lines on the card, for the buttons. Empty once an order is raised. */
  pending: Array<{ id: string; dept: OrderDept }>
  /** Set once an order has been raised. */
  orderId: string | null
  /** Some of these lines were approved on an earlier day. */
  carried: boolean
  by: string | null
  emailTo: string | null
  cc: string | null
  missingCodes: number
  reply: { at: string; from: string | null; snippet: string } | null
  /** What the chef can tap. */
  can: {
    /** "Placed" / "I ordered it another way". */
    placed: boolean
    /** Held lines: email them for this later delivery (yyyy-mm-dd). */
    emailFor: string | null
    /** Send the waiting lines now. */
    sendNow: boolean
    /** Send the raised order's email again. */
    resend: boolean
    /** Sending is off: show the email that would go. */
    preview: boolean
  }
  /** Where the chef places it when the app cannot. */
  placeHow: string
  /** The order as text, to paste into an app, a text or an email. */
  orderText: string
}

export type OrderBoard = {
  venue: Venue
  cards: OrderCard[]
  sending: { mode: SendingMode; forcedOff: boolean }
  cron: { stale: boolean; lastAt: string | null }
}

type LineRow = {
  id: string
  quantity: number
  note: string | null
  enteredBy: string | null
  lateOkFor: string | null
  dept: OrderDept
  approvedAt: Date | null
  requestDate: Date
  /** When the line last changed: a line handed back from an order that did not go counts from then. */
  touchedAt: Date
  item: { id: string; name: string; packSize: string | null; packPrice: number; supplierCode: string | null }
}

function mergeCardLines(rows: LineRow[]): CardLine[] {
  const by = new Map<string, CardLine>()
  for (const r of rows) {
    const cur =
      by.get(r.item.id) ??
      ({ approvedItemId: r.item.id, code: r.item.supplierCode, name: r.item.name, packSize: r.item.packSize, packPrice: r.item.packPrice, quantity: 0, lineTotal: 0, contributions: [] } as CardLine)
    cur.quantity = Math.round((cur.quantity + r.quantity) * 100) / 100
    cur.contributions.push({ dept: r.dept, quantity: r.quantity, by: r.enteredBy, note: r.note })
    by.set(r.item.id, cur)
  }
  return [...by.values()].map((l) => ({ ...l, lineTotal: Math.round(l.quantity * l.packPrice * 100) / 100 })).sort((a, b) => a.name.localeCompare(b.name))
}

/** Minutes a due order has been due and not gone: since it was approved, or since its batch time if that is later. */
function dueFor(rows: Array<{ approvedAt: Date | null; touchedAt: Date }>, sendAt: Date | null, now: Date): number {
  // The latest of: approved, its batch time, and the last time a person acted on it (say, "email it for the later day").
  const approved = Math.max(0, ...rows.map((r) => Math.max(r.approvedAt?.getTime() ?? 0, r.touchedAt.getTime())))
  const from = Math.max(approved, sendAt?.getTime() ?? 0)
  return from > 0 ? (now.getTime() - from) / 60_000 : 0
}

const sum = (lines: CardLine[]) => Math.round(lines.reduce((s, l) => s + l.lineTotal, 0) * 100) / 100
const TONE_RANK: Record<CardTone, number> = { bad: 0, wait: 1, plain: 2, ok: 3 }

export async function buildOrderBoard(venue: Venue, now = new Date()): Promise<OrderBoard> {
  const today = new Date(`${aestParts(now).date}T00:00:00Z`)
  /** Midnight this morning, Brisbane, as an instant. */
  const dayStart = aestInstant(aestParts(now).date, 0)
  const [sending, emailSuppliers, heartbeat] = await Promise.all([getSendingState(), loadEmailSuppliers(), cronHeartbeat()])
  const cronStale = sending.active && (!heartbeat || now.getTime() - heartbeat.getTime() > HEARTBEAT_STALE_MS)
  const venueLabel = VENUE_LABEL[venue].replace(/\s*\(.*\)$/, "")

  const lineSelect = {
    id: true,
    quantity: true,
    note: true,
    enteredBy: true,
    lateOkFor: true,
    updatedAt: true,
    request: { select: { dept: true, approvedAt: true, requestDate: true } },
    item: { select: { id: true, name: true, packSize: true, packPrice: true, supplierCode: true, supplierId: true } },
  } as const
  const toRow = (l: {
    id: string
    quantity: unknown
    note: string | null
    enteredBy: string | null
    lateOkFor: string | null
    updatedAt: Date
    request: { dept: OrderDept; approvedAt: Date | null; requestDate: Date }
    item: { id: string; name: string; packSize: string | null; packPrice: unknown; supplierCode: string | null }
  }): LineRow => ({
    id: l.id,
    quantity: Number(l.quantity),
    note: l.note,
    enteredBy: l.enteredBy,
    lateOkFor: l.lateOkFor,
    dept: l.request.dept,
    approvedAt: l.request.approvedAt,
    requestDate: l.request.requestDate,
    touchedAt: l.updatedAt,
    item: { id: l.item.id, name: l.item.name, packSize: l.item.packSize, packPrice: Number(l.item.packPrice), supplierCode: l.item.supplierCode },
  })

  const [pendingRaw, orders] = await Promise.all([
    // Approved and not on an order yet. A few days back, so a held line is
    // never lost at midnight; older days only count for suppliers the app
    // sends itself (anything else from yesterday was placed by hand).
    db.deptOrderLine.findMany({
      where: { orderedAt: null, request: { venue, status: "APPROVED" }, ...inPlay(now) },
      select: lineSelect,
      orderBy: { createdAt: "asc" },
    }),
    // Orders raised from department requests: today's, and emailed ones
    // from the last few days that still matter (not gone, bounced, or the
    // delivery is still to come).
    db.purchaseOrder.findMany({
      where: {
        venue,
        deptOrderLines: { some: {} },
        status: { not: "CANCELLED" },
        submittedAt: { not: null },
        OR: [
          { orderDate: today },
          { placedVia: "EMAIL", submittedAt: { gte: lookbackDate(now) }, OR: [{ emailSentAt: null }, { emailBouncedAt: { not: null } }, { expectedDate: { gte: today } }] },
        ],
      },
      select: {
        id: true,
        supplierId: true,
        submittedAt: true,
        submittedBy: true,
        placedVia: true,
        expectedDate: true,
        emailTo: true,
        emailCc: true,
        emailSentAt: true,
        emailAttempts: true,
        emailBouncedAt: true,
        trial: true,
        account: true,
        outlet: true,
        replyAt: true,
        replyFrom: true,
        replySnippet: true,
        supplier: { select: { name: true, orderChannel: true, orderEmail: true, orderNote: true } },
        deptOrderLines: { select: lineSelect },
      },
      orderBy: { submittedAt: "desc" },
    }),
  ])

  const supplierIds = [...new Set(pendingRaw.map((l) => l.item.supplierId))]
  const supplierRows = supplierIds.length
    ? await db.supplier.findMany({ where: { id: { in: supplierIds } }, select: { id: true, name: true, orderChannel: true, orderEmail: true, orderNote: true } })
    : []
  const supById = new Map(supplierRows.map((s) => [s.id, s]))
  const emailById = new Map(emailSuppliers.map((s) => [s.id, s]))
  const cards: OrderCard[] = []

  const base = (p: { supplierId: string; name: string; channel: { orderChannel: string | null; orderEmail: string | null; orderNote: string | null }; rows: LineRow[]; es: EmailSupplier | undefined }) => {
    const lines = mergeCardLines(p.rows)
    // A confirmed email supplier's note says what to do when the email cannot
    // make it; for everyone else it says where the order is placed.
    const isEmail = !!emailOrderTarget(p.channel)
    const note = p.channel.orderNote?.trim() || null
    const placeHow = !isEmail ? placeInstruction(p.channel) : p.es?.confirmed || !note ? "Place it the usual way" : note
    return {
      supplierId: p.supplierId,
      supplierName: p.name,
      lines,
      total: sum(lines),
      depts: [...new Set(p.rows.map((r) => r.dept))],
      pending: p.rows.map((r) => ({ id: r.id, dept: r.dept })),
      carried: p.rows.some((r) => r.requestDate.getTime() < today.getTime()),
      missingCodes: lines.filter((l) => !l.code?.trim()).length,
      placeHow,
      fallback: isEmail && p.es?.confirmed ? note : null,
      orderText: orderText({ supplierName: p.name, venueLabel, lines: lines.map((l) => ({ name: l.name, packSize: l.packSize, quantity: l.quantity })) }),
    }
  }

  // ── Lines waiting to go ───────────────────────────────────────────────────
  const pendingBySupplier = new Map<string, LineRow[]>()
  for (const l of pendingRaw) {
    const arr = pendingBySupplier.get(l.item.supplierId) ?? []
    arr.push(toRow(l))
    pendingBySupplier.set(l.item.supplierId, arr)
  }
  for (const [supplierId, all] of pendingBySupplier) {
    const meta = supById.get(supplierId)
    if (!meta) continue
    const channel = { orderChannel: meta.orderChannel, orderEmail: meta.orderEmail, orderNote: meta.orderNote }
    const es = emailById.get(supplierId)
    const cfg = es?.venues[venue]
    const since = es ? approvedSince(sending.since, es) : null
    // The app sends this supplier itself: confirmed, switched on, set up here.
    const auto = !!(es && cfg && es.confirmed && sending.active)
    const mine = auto ? all.filter((r) => r.approvedAt && (!since || r.approvedAt.getTime() >= since.getTime())) : []
    const mineIds = new Set(mine.map((r) => r.id))
    // Everything else is the chef's to place: today's lines, and any line
    // handed back today from an order that did not go (whatever day it was
    // first asked for), so a hand-back never drops out of sight.
    const byHand = all.filter((r) => !mineIds.has(r.id) && (r.requestDate.getTime() >= today.getTime() || r.touchedAt.getTime() >= dayStart.getTime()))

    if (byHand.length) {
      const b = base({ supplierId, name: meta.name, channel, rows: byHand, es })
      const w = manualWords({ placeHow: b.placeHow })
      cards.push({
        ...b,
        key: `hand|${supplierId}`,
        outlet: null,
        account: null,
        state: "manual",
        ...w,
        deliveryDate: null,
        orderId: null,
        by: null,
        emailTo: null,
        cc: null,
        reply: null,
        can: { placed: true, emailFor: null, sendNow: false, resend: false, preview: !!(es && cfg && !sending.active) },
      })
    }
    if (!auto || !es || !cfg || !mine.length) continue

    const multi = Object.keys(cfg.depts).length > 0
    for (const g of groupByOutlet(cfg, mine.map((r) => ({ ...r, approvedItemId: r.item.id, item: { ...r.item, ingredientId: null } })))) {
      const sentFor = await sentDeliveries({ venue, supplierId, account: g.outlet.account, trial: sending.mode === "trial", now })
      const groupRows = mine.filter((r) => g.lines.some((x) => x.id === r.id))
      const sort = sortPending(cfg.schedule, groupRows, now, sentFor)
      const common = { outlet: multi ? g.outlet.name : null, account: g.outlet.account, orderId: null, by: null, emailTo: es.to, cc: es.cc, reply: null }
      if (sending.mode === "trial") {
        // A trial: nothing here goes to the supplier, whatever its timing
        // would be. One card that says so, with Placed on it.
        const b = base({ supplierId, name: es.name, channel, rows: groupRows, es })
        cards.push({
          ...b,
          ...common,
          key: `trial|${supplierId}|${g.outlet.account ?? ""}`,
          state: "trial",
          ...trialPendingWords({ supplier: es.name }),
          deliveryDate: sort.delivery.date,
          can: { placed: true, emailFor: null, sendNow: false, resend: false, preview: false },
        })
        continue
      }
      if (sort.held.length) {
        const rows = sort.held.map((h) => h.line)
        const b = base({ supplierId, name: es.name, channel, rows, es })
        const why = sort.held.some((h) => h.why === "missed") ? "missed" : "late"
        const wanted = sort.held.map((h) => h.wanted).sort()[0]
        cards.push({
          ...b,
          ...common,
          key: `held|${supplierId}|${g.outlet.account ?? ""}`,
          state: "held",
          ...heldWords({ supplier: es.name, why, wanted, next: sort.delivery.date, fallback: b.fallback, now }),
          deliveryDate: sort.delivery.date,
          can: { placed: true, emailFor: sort.delivery.date, sendNow: false, resend: false, preview: false },
        })
      }
      if (sort.ready.length) {
        const b = base({ supplierId, name: es.name, channel, rows: sort.ready, es })
        cards.push({
          ...b,
          ...common,
          key: `ready|${supplierId}|${g.outlet.account ?? ""}`,
          state: sort.waiting ? "waiting" : "ready",
          ...(sort.waiting ? waitingWords({ supplier: es.name, delivery: sort.delivery, now }) : readyWords({ supplier: es.name, delivery: sort.delivery, now, cronStale, overdueMin: dueFor(sort.ready, sort.delivery.sendAt, now) })),
          deliveryDate: sort.delivery.date,
          can: { placed: true, emailFor: null, sendNow: true, resend: false, preview: false },
        })
      }
    }
  }

  // ── Orders already raised ─────────────────────────────────────────────────
  for (const o of orders) {
    if (!o.submittedAt) continue
    const rows = o.deptOrderLines.map(toRow)
    const channel = { orderChannel: o.supplier.orderChannel, orderEmail: o.supplier.orderEmail, orderNote: o.supplier.orderNote }
    const es = emailById.get(o.supplierId)
    const b = base({ supplierId: o.supplierId, name: o.supplier.name, channel, rows, es })
    const date = o.expectedDate ? o.expectedDate.toISOString().slice(0, 10) : null
    const none = { placed: false, emailFor: null, sendNow: false, resend: false, preview: false }
    let state: CardState
    let words: { headline: string; detail: string | null; tone: CardTone }
    let can = none
    if (o.placedVia !== "EMAIL") {
      state = "placed"
      words = placedWords({ by: o.submittedBy, at: o.submittedAt, via: o.placedVia, now })
    } else if (o.trial && !o.emailBouncedAt) {
      // A trial's order, whether or not its test email has reached our inbox:
      // the supplier has not got it, the chef places it the usual way.
      state = "trial"
      words = trialWords({ supplier: o.supplier.name, at: o.emailSentAt, now })
      can = { ...none, placed: true }
    } else if (!o.emailSentAt) {
      const cfg = es?.venues[venue]
      state = "unsent"
      words = unsentWords({
        supplier: o.supplier.name,
        attempts: o.emailAttempts,
        closes: cfg && date ? closesAt(deliveryOn(cfg.schedule, date)) : null,
        // A trial's order only retries while the trial is on; a real one only while live.
        sendingOn: o.trial ? sending.mode === "trial" : sending.mode === "live",
        stale: sending.since != null && o.submittedAt.getTime() < sending.since.getTime(),
        fallback: b.fallback,
        now,
      })
      can = { ...none, placed: true, resend: true }
    } else if (o.emailBouncedAt) {
      state = "bounced"
      words = bouncedWords({ supplier: o.supplier.name, fallback: b.fallback })
      // No "send again": the address is not taking mail. It has to be ordered another way.
      can = { ...none, placed: true }
    } else {
      state = "sent"
      words = sentWords({ supplier: o.supplier.name, at: o.emailSentAt, deliveryDate: date, now, reply: !!o.replyAt })
    }
    cards.push({
      ...b,
      key: `order|${o.id}`,
      outlet: o.outlet && es && Object.keys(es.venues[venue]?.depts ?? {}).length > 0 ? o.outlet : null,
      account: o.account,
      state,
      ...words,
      deliveryDate: date,
      pending: [],
      orderId: o.id,
      carried: false,
      by: o.submittedBy,
      // A trial's email went to our own inbox: show where the real one would go.
      emailTo: o.placedVia !== "EMAIL" ? null : o.trial ? (es?.to ?? null) : o.emailTo,
      cc: o.placedVia !== "EMAIL" ? null : o.trial ? (es?.cc ?? null) : o.emailCc,
      reply: o.replyAt && o.replySnippet ? { at: o.replyAt.toISOString(), from: o.replyFrom, snippet: o.replySnippet } : null,
      can,
    })
  }

  // Worst first: what needs a person, then what is waiting, then what is done.
  const rank = (c: OrderCard) => (c.orderId && TONE_RANK[c.tone] >= 2 ? 10 : 0) + TONE_RANK[c.tone]
  cards.sort((a, b) => rank(a) - rank(b) || a.supplierName.localeCompare(b.supplierName))

  return {
    venue,
    cards,
    sending: { mode: sending.mode, forcedOff: sending.forcedOff },
    cron: { stale: cronStale, lastAt: heartbeat?.toISOString() ?? null },
  }
}

/** Sections that put items on an order on an earlier day and never approved it: nothing on it was ordered. */
export async function neverApproved(venue: Venue, now = new Date()): Promise<Array<{ dept: OrderDept; date: string; lines: number }>> {
  const today = new Date(`${aestParts(now).date}T00:00:00Z`)
  const rows = await db.deptOrderRequest.findMany({
    where: { venue, status: "OPEN", requestDate: { gte: new Date(today.getTime() - 2 * 86_400_000), lt: today }, lines: { some: {} } },
    select: { dept: true, requestDate: true, _count: { select: { lines: true } } },
    orderBy: { requestDate: "desc" },
  })
  // The latest day per section is enough.
  const seen = new Set<OrderDept>()
  return rows.filter((r) => (seen.has(r.dept) ? false : (seen.add(r.dept), true))).map((r) => ({ dept: r.dept, date: r.requestDate.toISOString().slice(0, 10), lines: r._count.lines }))
}

/**
 * The board as one section sees it: only cards that carry its lines, each
 * cut down to what that section asked for.
 */
export function cardsForDept(cards: OrderCard[], dept: OrderDept): OrderCard[] {
  const out: OrderCard[] = []
  for (const c of cards) {
    const lines = c.lines
      .map((l) => {
        const mine = l.contributions.filter((x) => x.dept === dept)
        if (!mine.length) return null
        const quantity = Math.round(mine.reduce((s, x) => s + x.quantity, 0) * 100) / 100
        return { ...l, contributions: mine, quantity, lineTotal: Math.round(quantity * l.packPrice * 100) / 100 }
      })
      .filter((l): l is CardLine => l != null)
    if (!lines.length) continue
    out.push({ ...c, lines, total: sum(lines), depts: [dept], pending: c.pending.filter((x) => x.dept === dept) })
  }
  return out
}

/** Prices are for managers: everyone else gets the same cards with the money blanked. */
export function withoutPrices(cards: OrderCard[]): OrderCard[] {
  return cards.map((c) => ({ ...c, total: 0, lines: c.lines.map((l) => ({ ...l, packPrice: 0, lineTotal: 0 })) }))
}
