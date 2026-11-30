/**
 * The Uber Eats figure for a venue-day: one number, used for the Uber line on
 * the Sales pages, the end of day email, and the Uber part of the wage %.
 *
 * Uber's own figure (DailyUberSales) is the source of truth. It covers every
 * order, whether or not it also reached Square (on the first day only some
 * did), and it is the basis all the history is on. Square's Uber orders are the same orders seen again, so they are
 * never simply added. They only fill what Uber's figure cannot have yet:
 *
 *  - orders placed after Uber's figure was last read (between syncs, or
 *    after the Uber session died). Placed, not closed: Square closes an order
 *    well after it is placed, so one closed since the read may already be in
 *    Uber's figure. Placed since the read, it cannot be. An order being made
 *    at the read waits for the next one, which errs low and fixes itself.
 *  - a day Uber's figure is missing, or has fewer orders than Square alone
 *    (Uber has answered $0 by mistake). When Uber knows at least as many
 *    orders, its figure stands even if lower: that is Uber's own refund.
 *    Orders refunded in full in Square are not counted on Square's side, and
 *    neither is one placed one Brisbane day and closed another (ordered the
 *    evening before, or closed late): Uber may count it on either day, so it
 *    can never be the reason Square replaces Uber's figure.
 *
 * Both sides are menu value inc GST, before offers and commission. Pure.
 */
import { aestDateOf } from "@/lib/square/client"

export interface UberFeedDay {
  salesIncGst: number
  orders: number
  /** When Uber's figure was read. */
  asOf: Date
}

export interface UberSquareOrder {
  /** Menu value inc GST, less refunds. */
  salesIncGst: number
  placedAt: Date
  /** When Square closed it; taken as the day it was placed when not given. */
  closedAt?: Date
}

export interface UberDayFigure {
  salesIncGst: number
  orders: number
}

const round2 = (n: number) => Math.round(n * 100) / 100
const total = (orders: UberSquareOrder[]) => orders.reduce((s, o) => s + o.salesIncGst, 0)

function closedSameDay(o: UberSquareOrder): boolean {
  return !o.closedAt || aestDateOf(o.placedAt.toISOString()) === aestDateOf(o.closedAt.toISOString())
}

export function combineUberDay(feed: UberFeedDay | null, squareOrders: UberSquareOrder[]): UberDayFigure {
  const square = squareOrders.filter((o) => o.salesIncGst > 0)
  if (!feed) return { salesIncGst: round2(total(square)), orders: square.length }
  const later = square.filter((o) => o.placedAt.getTime() > feed.asOf.getTime())
  const withLater = feed.salesIncGst + total(later)
  const orders = feed.orders + later.length
  const sure = square.filter(closedSameDay)
  if (orders >= sure.length) return { salesIncGst: round2(withLater), orders }
  return { salesIncGst: round2(Math.max(withLater, total(sure))), orders: sure.length }
}

/** Pure. Pairs each venue-day's Uber figure with its Square orders. */
export function combineUberDays<V extends string>(
  feed: Array<{ date: string; venue: V } & UberFeedDay>,
  square: Array<{ date: string; venue: V } & UberSquareOrder>
): Array<{ date: string; venue: V } & UberDayFigure> {
  const key = (r: { date: string; venue: V }) => `${r.date}|${r.venue}`
  const feedBy = new Map(feed.map((f) => [key(f), f]))
  const squareBy = new Map<string, UberSquareOrder[]>()
  for (const s of square) (squareBy.get(key(s)) ?? squareBy.set(key(s), []).get(key(s))!).push(s)
  return [...new Set([...feedBy.keys(), ...squareBy.keys()])].sort().map((k) => {
    const [date, venue] = k.split("|") as [string, V]
    return { date, venue, ...combineUberDay(feedBy.get(k) ?? null, squareBy.get(k) ?? []) }
  })
}

/** Pure. A page's Uber line (uberDay) with Square's Uber orders filled in. */
export function withSquareUber<T extends { sales: number; orders: number; status: "LIVE" | "STORED" | "NONE"; fetchedAt: string | null }>(
  day: T,
  square: UberSquareOrder[]
): T {
  if (!square.length) return day
  const feed = day.status === "NONE" || !day.fetchedAt ? null : { salesIncGst: day.sales, orders: day.orders, asOf: new Date(day.fetchedAt) }
  const both = combineUberDay(feed, square)
  return { ...day, sales: both.salesIncGst, orders: both.orders, status: day.status === "NONE" ? "STORED" : day.status }
}
