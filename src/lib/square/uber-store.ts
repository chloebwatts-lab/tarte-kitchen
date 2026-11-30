/** Database side of uber-orders.ts: Square's Uber orders, kept apart from the till. */
import { db } from "@/lib/db"
import Decimal from "decimal.js"
import type { Venue } from "@/generated/prisma/client"
import { fetchTillDay, uberSplitOn, type SquareUberRow, type TillDay, type UberInside } from "./uber-orders"

/** How far back a refund can reach and still be known as an Uber refund. */
const REFUND_LOOKBACK_DAYS = 60

async function recentUberIds(venue: Venue, dateStr: string): Promise<string[]> {
  if (!uberSplitOn(dateStr)) return []
  const to = new Date(dateStr)
  const from = new Date(to.getTime() - REFUND_LOOKBACK_DAYS * 86400_000)
  const rows = await db.squareUberOrder.findMany({ where: { venue, date: { gte: from, lte: to } }, select: { orderId: true } })
  return rows.map((r) => r.orderId)
}

/** fetchTillDay for a venue, knowing its earlier Uber orders. */
export async function fetchVenueTillDay(token: string, locationId: string, venue: Venue, dateStr: string): Promise<TillDay> {
  return fetchTillDay(token, locationId, dateStr, await recentUberIds(venue, dateStr))
}

/** Adds or refreshes a day's completed Uber orders. Never deletes. */
export async function saveSquareUberOrders(venue: Venue, dateStr: string, rows: SquareUberRow[]) {
  const date = new Date(dateStr)
  for (const r of rows) {
    const data = { closedAt: r.closedAt, salesIncGst: r.salesIncGst, paidIncGst: r.paidIncGst, paidExGst: r.paidExGst }
    await db.squareUberOrder.upsert({
      where: { venue_date_orderId: { venue, date, orderId: r.orderId } },
      update: data,
      create: { venue, date, orderId: r.orderId, ...data },
    })
  }
}

/** What Square's totals counted for the day's saved Uber orders; null when there are none. */
export async function savedUberInside(venue: Venue, date: Date): Promise<UberInside | null> {
  const rows = await db.squareUberOrder.findMany({ where: { venue, date }, select: { paidIncGst: true, paidExGst: true } })
  if (!rows.length) return null
  return {
    incGst: rows.reduce((s, r) => s.plus(r.paidIncGst.toString()), new Decimal(0)),
    exGst: rows.reduce((s, r) => s.plus(r.paidExGst.toString()), new Decimal(0)),
    orders: rows.length,
  }
}
