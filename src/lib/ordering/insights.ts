/**
 * Everything the department order pages show beside the quantities: each
 * item's usual and suggested order, its flags, each supplier's next
 * delivery and week to date, and the money Live spend says is left. Reads
 * the database; the logic is in the pure modules beside it.
 *
 * Not a server action on purpose: only the order pages' own loaders call it.
 */
import { db } from "@/lib/db"
import type { Venue } from "@/generated/prisma/client"
import { currentTarteWeekRange } from "@/lib/dates"
import { getCurrentWeekSpend } from "@/lib/spend/current-week"
import { spendSupplierKey } from "@/lib/spend/snapshot"
import { venueToBucket, type SpendBucket } from "@/lib/spend/types"
import type { StillToComeDays } from "./budget"
import { flagText, orderFlags, type FlagItem } from "./flags"
import type { InvoiceItemLine } from "./invoice-items"
import { chargedPriceByItem, linesByItem, type ItemForLines } from "./item-lines"
import { otherSuppliers, type OtherPrice, type PriceItem } from "./other-suppliers"
import {
  DAY_LONG,
  deliveryDays,
  forecastScale,
  itemUsual,
  nextDelivery,
  suggestQty,
  tradingDayIdx,
  usualWeekTakings,
  USUAL_WEEKS,
  type NextDelivery,
} from "./usual"

export const BUCKET_VENUES: Record<SpendBucket, Venue[]> = {
  BURLEIGH: ["BURLEIGH"],
  CURRUMBIN: ["BEACH_HOUSE", "TEA_GARDEN"],
}

const BAD_STATUS = ["ERROR", "STATEMENT", "DUPLICATE", "ORDER_CONFIRMATION", "REJECTED"] as const
const DAY = 86_400_000

export type InsightItem = ItemForLines & FlagItem & { active?: boolean }

export interface SupplierOrderInfo {
  supplierId: string
  /** Live spend's name for this supplier (spendSupplierKey). */
  canonical: string
  /** Invoiced at this venue this week, ex GST. Null when money is hidden. */
  weekToDate: number | null
  /** The day an order placed now usually lands. */
  delivery: (NextDelivery & { label: string }) | null
  /** Orders placed through the app, not invoiced yet, still to land. Empty when money is hidden. */
  placed: Array<{ amount: number; deliveryIdx: number | null; nextWeek: boolean }>
}

export interface RowInsight {
  /** The usual for the delivery day at this week's trade (unrounded). */
  usual: number | null
  suggested: number | null
  /** A usual week at this week's trade, for items with no regular day. */
  weekly: number | null
  flags: string[]
  /** What we were last charged for it, off the invoices. Null when money is hidden or nothing matched. */
  charged: { pack: number; unit: number | null; date: string } | null
  /** The same product at other suppliers, cheapest first. Empty when money is hidden. */
  others: OtherPrice[]
}

export interface OrderInsights {
  /** 0 = Wed ... 6 = Tue. */
  todayIdx: number
  /** This week's forecast against a usual week, in percent (-12 = 12% below). Null = no forecast. */
  tradePct: number | null
  /** Null when the viewer does not see dollars, or Live spend could not be read. */
  money: { leftToSpend: number | null; stillToCome: StillToComeDays[] } | null
  suppliers: Record<string, SupplierOrderInfo>
  rows: Record<string, RowInsight>
}

function aestToday(now: Date): Date {
  const d = new Date(now.getTime() + 10 * 3_600_000)
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
}

/** The first usual delivery date after `from` (a UTC-midnight AEST date). */
function deliveryDateAfter(days: boolean[], from: Date): Date | null {
  const nd = nextDelivery(days, tradingDayIdx(from))
  if (!nd) return null
  let k = 1
  while (tradingDayIdx(new Date(from.getTime() + k * DAY)) !== nd.idx) k++
  return new Date(from.getTime() + k * DAY)
}

function deliveryLabel(nd: NextDelivery, todayIdx: number): string {
  if (!nd.nextWeek && nd.idx === todayIdx + 1) return "tomorrow"
  if (nd.nextWeek && nd.idx === (todayIdx + 1) % 7) return "tomorrow"
  return DAY_LONG[nd.idx]
}

export async function loadOrderInsights(params: {
  venue: Venue
  /** Every active order item at the venue (match and compare candidates). */
  items: InsightItem[]
  /** The items to work out suggestions and flags for. */
  rowIds: string[]
  /** The viewer sees dollars (managers). */
  withMoney: boolean
  /** Items switched off (the suppliers we chose not to use): price comparison only. */
  compareAlso?: InsightItem[]
  now?: Date
}): Promise<OrderInsights> {
  const now = params.now ?? new Date()
  const bucket = venueToBucket(params.venue) ?? "CURRUMBIN"
  const venues = BUCKET_VENUES[bucket]
  const { start: weekStart, end: weekEnd } = currentTarteWeekRange(now)
  const historyStart = new Date(weekStart.getTime() - USUAL_WEEKS * 7 * DAY)
  const today = aestToday(now)
  const todayIdx = tradingDayIdx(today)

  const [lineRows, sales, forecasts, placedOrders, latestInvoices, snapshot] = await Promise.all([
    db.invoiceLineItem.findMany({
      where: {
        invoice: {
          venue: { in: venues },
          // This week too: the usual reads only whole past weeks, the latest price reads everything.
          invoiceDate: { gte: historyStart },
          status: { notIn: [...BAD_STATUS] },
          supplierId: { not: null },
        },
      },
      select: {
        description: true,
        productCode: true,
        unit: true,
        quantity: true,
        unitPrice: true,
        lineTotal: true,
        invoice: { select: { supplierId: true, supplierName: true, invoiceDate: true, createdAt: true } },
      },
    }),
    db.dailySalesSummary.findMany({
      where: { venue: { in: venues }, date: { gte: historyStart, lt: weekStart } },
      select: { date: true, totalRevenueExGst: true },
    }),
    db.managerSalesForecast.findMany({
      where: { venue: { in: venues }, weekStartWed: { gte: weekStart, lte: weekEnd } },
      select: { weekStartWed: true, amount: true },
    }),
    params.withMoney
      ? db.purchaseOrder.findMany({
          where: {
            venue: { in: venues },
            status: "SUBMITTED",
            placedVia: { not: null },
            orderDate: { gte: new Date(weekStart.getTime() - 7 * DAY) },
          },
          select: { supplierId: true, orderDate: true, subtotal: true },
        })
      : Promise.resolve([]),
    params.withMoney
      ? db.invoice.groupBy({
          by: ["supplierId"],
          _max: { invoiceDate: true },
          where: {
            venue: { in: venues },
            invoiceDate: { gte: new Date(weekStart.getTime() - 7 * DAY) },
            status: { notIn: [...BAD_STATUS] },
            supplierId: { not: null },
            total: { gt: 0 },
          },
        })
      : Promise.resolve([]),
    params.withMoney ? getCurrentWeekSpend().catch(() => null) : Promise.resolve(null),
  ])

  const allLines: InvoiceItemLine[] = []
  for (const r of lineRows) {
    if (!r.invoice.supplierId || !r.invoice.invoiceDate) continue
    allLines.push({
      supplierId: r.invoice.supplierId,
      supplierName: r.invoice.supplierName,
      invoiceDate: r.invoice.invoiceDate,
      createdAt: r.invoice.createdAt,
      description: r.description,
      productCode: r.productCode,
      unit: r.unit,
      quantity: r.quantity == null ? null : Number(r.quantity),
      unitPrice: r.unitPrice == null ? null : Number(r.unitPrice),
      lineTotal: r.lineTotal == null ? null : Number(r.lineTotal),
    })
  }

  // Whole past weeks: what the usual, the suggestions and the delivery days are read from.
  const lines = allLines.filter((l) => l.invoiceDate.getTime() < weekStart.getTime())

  // How busy this week (and next, for orders landing after Tuesday) looks against a usual week.
  const usualWeek = usualWeekTakings(
    sales.map((s) => ({ date: s.date, amount: Number(s.totalRevenueExGst ?? 0) })),
    weekStart
  )
  const forecastFor = (wk: Date) => {
    const rows = forecasts.filter((f) => f.weekStartWed.getTime() === wk.getTime())
    return rows.length ? rows.reduce((a, f) => a + Number(f.amount), 0) : null
  }
  const scaleThis = forecastScale(forecastFor(weekStart), usualWeek)
  const scaleNext = forecastScale(forecastFor(weekEnd), usualWeek)
  const hasForecast = forecastFor(weekStart) != null && usualWeek != null

  // Each supplier's regular delivery days at this venue.
  const datesBySupplier = new Map<string, Date[]>()
  for (const l of lines) {
    const arr = datesBySupplier.get(l.supplierId) ?? []
    arr.push(l.invoiceDate)
    datesBySupplier.set(l.supplierId, arr)
  }
  const daysBySupplier = new Map<string, boolean[]>()
  for (const [sid, dates] of datesBySupplier) daysBySupplier.set(sid, deliveryDays(dates, weekStart))

  const bucketData = snapshot?.buckets.find((b) => b.bucket === bucket) ?? null
  const weekToDateByCanonical = new Map<string, number>()
  for (const s of bucketData?.suppliers ?? []) {
    const k = spendSupplierKey(s.supplier)
    weekToDateByCanonical.set(k, (weekToDateByCanonical.get(k) ?? 0) + s.amount)
  }
  const latestInvoiceBy = new Map(latestInvoices.map((r) => [r.supplierId, r._max.invoiceDate]))

  const suppliers: Record<string, SupplierOrderInfo> = {}
  const supplierNames = new Map(params.items.map((i) => [i.supplierId, i.supplierName]))
  for (const [sid, name] of supplierNames) {
    const canonical = spendSupplierKey(name)
    const days = daysBySupplier.get(sid) ?? null
    const nd = days ? nextDelivery(days, todayIdx) : null
    const placed: SupplierOrderInfo["placed"] = []
    for (const po of placedOrders) {
      if (po.supplierId !== sid) continue
      const lands = (days && deliveryDateAfter(days, po.orderDate)) ?? new Date(po.orderDate.getTime() + DAY)
      // Landed already: Live spend has it (its invoice, or the usual for the day).
      if (lands.getTime() <= today.getTime()) continue
      const lastInv = latestInvoiceBy.get(sid)
      if (lastInv && lastInv.getTime() >= lands.getTime()) continue
      placed.push({
        amount: Number(po.subtotal),
        deliveryIdx: days ? tradingDayIdx(lands) : null,
        nextWeek: lands.getTime() >= weekEnd.getTime(),
      })
    }
    suppliers[sid] = {
      supplierId: sid,
      canonical,
      weekToDate: bucketData ? Math.round((weekToDateByCanonical.get(canonical) ?? 0) * 100) / 100 : null,
      delivery: nd ? { ...nd, label: deliveryLabel(nd, todayIdx) } : null,
      placed,
    }
  }

  // Usual and suggestion per item, flags against every item at the venue.
  const want = new Set(params.rowIds)
  const itemLines = linesByItem(params.items, lines)
  // Prices: the latest invoice of every item, the switched-off ones too, so
  // an order that went to the other supplier is that supplier's price.
  const priced = params.withMoney && want.size > 0
  const compareItems = priced ? [...params.items, ...(params.compareAlso ?? [])] : []
  const charged = priced ? chargedPriceByItem(compareItems, allLines) : new Map()
  const priceItems: PriceItem[] = compareItems.map((c) => ({
    id: c.id,
    supplierId: c.supplierId,
    supplier: c.supplierName,
    name: c.name,
    packSize: c.packSize,
    packPrice: c.packPrice,
    unit: c.unit,
    unitPrice: c.unitPrice,
    priceSource: c.priceSource,
    active: c.active ?? true,
  }))
  const priceById = new Map(priceItems.map((p) => [p.id, p]))
  const rows: Record<string, RowInsight> = {}
  for (const it of params.items) {
    if (!want.has(it.id)) continue
    const ls = itemLines.get(it.id)
    const usual = ls?.length ? itemUsual(ls, weekStart) : null
    const nd = suppliers[it.supplierId]?.delivery ?? null
    const metricPack = it.priceSource === "INVOICE" && /^(kg|l)$/i.test(it.packSize ?? "")
    const s = suggestQty(usual, nd?.idx ?? null, nd?.nextWeek ? scaleNext : scaleThis, metricPack ? it.packSize : null)
    const ch = charged.get(it.id)
    const self = priceById.get(it.id)
    const others = priced && self ? otherSuppliers(self, priceItems, charged) : []
    // The prices beside the line say it already: no "X has it cheaper" as well.
    const shownSuppliers = new Set(others.map((o) => o.supplier))
    const flags = orderFlags(it, params.items).filter((f) => !(f.kind === "cheaper" && shownSuppliers.has(f.supplier)))
    rows[it.id] = {
      usual: s.usual == null ? null : Math.round(s.usual * 100) / 100,
      suggested: s.suggested,
      weekly: s.weekly == null ? null : Math.round(s.weekly * 100) / 100,
      flags: flags.map(flagText),
      charged: priced && ch ? { pack: ch.pack, unit: ch.unit, date: ch.date.toISOString().slice(0, 10) } : null,
      others,
    }
  }

  return {
    todayIdx,
    tradePct: hasForecast ? Math.round((scaleThis - 1) * 100) : null,
    money:
      params.withMoney && bucketData
        ? {
            leftToSpend: bucketData.leftToSpend,
            stillToCome: bucketData.stillToCome.map((r) => ({ supplier: r.supplier, byDay: r.byDay ?? [] })),
          }
        : null,
    suppliers,
    rows,
  }
}
