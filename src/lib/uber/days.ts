/**
 * Uber Eats per venue-day from the database: Uber's own figure filled in with
 * Square's Uber orders (combine.ts). Read Uber through this, never straight
 * from DailyUberSales, so every page and the wage % use the one figure.
 */
import { db } from "@/lib/db"
import type { Venue } from "@/generated/prisma/client"
import { combineUberDays, type UberDayFigure, type UberSquareOrder } from "./combine"

const ymd = (d: Date) => d.toISOString().slice(0, 10)

export type UberDayRow = { date: string; venue: Venue } & UberDayFigure

export async function loadUberDays(range: { gte?: Date; lte?: Date; lt?: Date }, venue?: Venue): Promise<UberDayRow[]> {
  const where = { date: range, ...(venue ? { venue } : {}) }
  const [feed, square] = await Promise.all([
    db.dailyUberSales.findMany({ where, select: { date: true, venue: true, salesIncGst: true, orders: true, updatedAt: true } }),
    db.squareUberOrder.findMany({ where, select: { date: true, venue: true, salesIncGst: true, placedAt: true, closedAt: true } }),
  ])
  return combineUberDays(
    feed.map((f) => ({ date: ymd(f.date), venue: f.venue, salesIncGst: Number(f.salesIncGst), orders: f.orders, asOf: f.updatedAt })),
    square.map((s) => ({ date: ymd(s.date), venue: s.venue, salesIncGst: Number(s.salesIncGst), placedAt: s.placedAt, closedAt: s.closedAt }))
  )
}

/** One venue-day's Uber orders in Square. */
export async function squareUberOrdersOn(venue: Venue, date: string): Promise<UberSquareOrder[]> {
  const rows = await db.squareUberOrder.findMany({ where: { venue, date: new Date(date) }, select: { salesIncGst: true, placedAt: true, closedAt: true } })
  return rows.map((r) => ({ salesIncGst: Number(r.salesIncGst), placedAt: r.placedAt, closedAt: r.closedAt }))
}
