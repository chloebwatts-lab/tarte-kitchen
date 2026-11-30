/** Database side of uber-orders.ts: Square's Uber orders, kept apart from the till. */
import { db } from "@/lib/db"
import Decimal from "decimal.js"
import type { Prisma, Venue } from "@/generated/prisma/client"
import {
  afterRefunds, fetchTillDay, uberCountedBySquare, uberSplitOn,
  type SquareUberRow, type TillDay, type UberInside, type UberRefunds,
} from "./uber-orders"

/** How far back a refund can reach and still be known as an Uber refund. */
const REFUND_LOOKBACK_DAYS = 60

function lookback(dateStr: string): { gte: Date; lte: Date } {
  const lte = new Date(dateStr)
  return { gte: new Date(lte.getTime() - REFUND_LOOKBACK_DAYS * 86400_000), lte }
}

async function recentUberIds(venue: Venue, dateStr: string): Promise<string[]> {
  if (!uberSplitOn(dateStr)) return []
  const rows = await db.squareUberOrder.findMany({ where: { venue, date: lookback(dateStr) }, select: { orderId: true } })
  return rows.map((r) => r.orderId)
}

const refundsIn = (v: unknown): UberRefunds => (v && typeof v === "object" ? (v as UberRefunds) : {})
const asJson = (v: UberRefunds) => v as unknown as Prisma.InputJsonValue

/** fetchTillDay for a venue, knowing its earlier Uber orders. */
export async function fetchVenueTillDay(token: string, locationId: string, venue: Venue, dateStr: string): Promise<TillDay> {
  return fetchTillDay(token, locationId, dateStr, await recentUberIds(venue, dateStr))
}

/**
 * Adds or refreshes completed Uber orders found on a trading day, each under
 * the day it was placed. Refunds already saved are kept. Never deletes.
 */
export async function saveSquareUberOrders(venue: Venue, dateStr: string, rows: SquareUberRow[]) {
  if (!rows.length) return
  const saved = await db.squareUberOrder.findMany({ where: { venue, date: lookback(dateStr) }, select: { orderId: true, refunds: true } })
  const savedRefunds = new Map(saved.map((r) => [r.orderId, refundsIn(r.refunds)]))
  for (const r of rows) {
    const date = new Date(r.date)
    const refunds = { ...savedRefunds.get(r.orderId), ...r.refunds }
    const data = {
      placedAt: r.placedAt, closedAt: r.closedAt, menuIncGst: r.menuIncGst, paidIncGst: r.paidIncGst, paidExGst: r.paidExGst,
      salesIncGst: afterRefunds(r.menuIncGst, r.paidIncGst, refunds), refunds: asJson(refunds),
    }
    await db.squareUberOrder.upsert({
      where: { venue_date_orderId: { venue, date, orderId: r.orderId } },
      update: data,
      create: { venue, date, orderId: r.orderId, ...data },
    })
  }
}

/** Takes refunds off Uber orders saved on an earlier day. Saving the same refund again changes nothing. */
export async function saveSquareUberRefunds(venue: Venue, dateStr: string, refundsOf: Map<string, UberRefunds>) {
  if (!refundsOf.size) return
  const saved = await db.squareUberOrder.findMany({ where: { venue, date: lookback(dateStr), orderId: { in: [...refundsOf.keys()] } } })
  for (const r of saved) {
    const refunds = { ...refundsIn(r.refunds), ...refundsOf.get(r.orderId) }
    const salesIncGst = afterRefunds(new Decimal(r.menuIncGst.toString()), new Decimal(r.paidIncGst.toString()), refunds)
    await db.squareUberOrder.update({ where: { id: r.id }, data: { refunds: asJson(refunds), salesIncGst } })
  }
}

/** What Square's totals for a day counted of the saved Uber orders; null when there is nothing. */
export async function savedUberInside(venue: Venue, date: Date): Promise<UberInside | null> {
  const day = date.toISOString().slice(0, 10)
  if (!uberSplitOn(day)) return null
  const rows = await db.squareUberOrder.findMany({
    where: { venue, date: lookback(day) },
    select: { closedAt: true, paidIncGst: true, paidExGst: true, refunds: true },
  })
  return uberCountedBySquare(
    rows.map((r) => ({
      closedAt: r.closedAt,
      paidIncGst: new Decimal(r.paidIncGst.toString()),
      paidExGst: new Decimal(r.paidExGst.toString()),
      refunds: refundsIn(r.refunds),
    })),
    day
  )
}
