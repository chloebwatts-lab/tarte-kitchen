/** Set lunches and brunches booked in Now Book It, as feed items (Shawna, 26 Dec 2026). */
export async function readSetMenus(range: FeedRange): Promise<FeedItem[]> {
  return setMenuFeedItems(await loadSetMenuBookings(range.from, range.to), range.from, range.to)
}

/**
 * Reads what the upcoming events feed needs. Read only: a few SELECTs and one
 * Google Calendar read (the hello@ token helper may refresh the shared token
 * row, as every hello@ reader does). The merge rules are in ./merge.ts.
 */

import { db } from "@/lib/db"
import { CAKE_ORDERS_RETIRED } from "@/lib/cakes/shared"
import { Prisma } from "@/generated/prisma/client"
import { getTeamCalendarEvents } from "@/lib/functions/calendar"
import { pastryFeedRows, type PastryFeedRow, type PastryLine } from "@/lib/pastry-orders/shared"
import { SENT_ROW } from "@/lib/fn/shared"
import { loadSetMenuBookings } from "@/lib/set-menus/data"
import { setMenuFeedItems } from "@/lib/set-menus/rules"
import { buildFeed, type CakeRowIn, type FeedItem, type FeedRange, type InvoiceRowIn, type OffFunction } from "./merge"

interface InvoiceSql {
  id: bigint | number | string
  invoice_number: string
  kind: string
  thread_id: string
  customer_name: string | null
  amount: string | number
  editable: Record<string, unknown> | null
  booking_state: string | null
  sent_seen_at: Date | string | null
  cancelled_at: Date | string | null
  guard_state: string | null
  paid_here: boolean
}

/**
 * tarte-inbox's function invoices (table written by tarte-inbox in the same
 * database, not part of the Prisma schema). Same "real invoice" rule as
 * tarte-inbox's own lists and sweeps: not PENDING, has a thread, and an app
 * invoice (thread fn:...) only once its email was drafted.
 */
export async function readFunctionInvoices(range: FeedRange): Promise<InvoiceRowIn[]> {
  let rows: InvoiceSql[]
  try {
    rows = await db.$queryRaw<InvoiceSql[]>(Prisma.sql`
      SELECT i.id, i.invoice_number, i.kind, i.thread_id, i.customer_name, i.amount, i.editable, i.sent_seen_at, i.cancelled_at,
             (SELECT g.state FROM inbox_calendar_guard g WHERE g.thread_id = i.thread_id) AS guard_state,
             (SELECT b.state FROM inbox_bookings b WHERE b.thread_id = i.thread_id ORDER BY b.id DESC LIMIT 1) AS booking_state,
             EXISTS (SELECT 1 FROM inbox_payments p WHERE p.thread_id = i.thread_id AND p.invoice_number = i.invoice_number AND p.status = 'verified' AND p.amount > 0) AS paid_here
        FROM inbox_invoices i
       WHERE i.invoice_number <> 'PENDING'
         AND i.thread_id IS NOT NULL AND i.thread_id <> ''
         AND (i.thread_id NOT LIKE 'fn:%' OR i.drafted_at IS NOT NULL)
         AND i.editable IS NOT NULL
         AND i.thread_id IN (
           SELECT thread_id FROM inbox_invoices
            WHERE (editable->>'event_date') ~ '^\\d{4}-\\d{2}-\\d{2}$'
              AND (editable->>'event_date') BETWEEN ${range.from} AND ${range.to}
         )`)
  } catch (e) {
    // Table absent (tarte-inbox not installed): no invoices, not an error for the feed.
    if (String(e).includes("inbox_invoices")) return []
    throw e
  }
  // What the Functions scan found in Sent mail and the inbox never noted. Without it a moved booking shows on both days.
  const found = await db.fnScan.findUnique({ where: { id: SENT_ROW }, select: { stats: true } }).catch(() => null)
  const sent = new Set((found?.stats as { numbers?: string[] } | null)?.numbers ?? [])
  return rows.map((r) => ({
    id: Number(r.id),
    invoiceNumber: r.invoice_number,
    kind: r.kind,
    threadId: r.thread_id,
    customerName: r.customer_name,
    amount: Number(r.amount) || 0,
    editable: r.editable,
    bookingState: r.booking_state,
    sentSeen: r.sent_seen_at !== null || sent.has(r.invoice_number),
    paidHere: r.paid_here,
    guardState: r.guard_state,
    cancelled: r.cancelled_at !== null,
  }))
}

export async function readCakePickups(range: FeedRange): Promise<CakeRowIn[]> {
  // Cake orders retired (4 Dec 2026): Pastry Orders' rows carry every cake now,
  // so Tarte Shifts shows each one once.
  if (CAKE_ORDERS_RETIRED) return []
  const rows = await db.cakeOrder.findMany({
    where: {
      status: { notIn: ["CANCELLED", "COLLECTED"] },
      // Paid in full only (Chloe, 29 Nov 2026): an unpaid cake is not an order yet.
      paid: true,
      pickupDate: { gte: new Date(`${range.from}T00:00:00.000Z`), lte: new Date(`${range.to}T00:00:00.000Z`) },
    },
    select: {
      id: true,
      orderRef: true,
      venue: true,
      pickupDate: true,
      pickupTime: true,
      customerName: true,
      product: true,
      quantity: true,
      details: true,
      message: true,
      dietary: true,
      status: true,
    },
  })
  return rows.map((r) => ({ ...r, pickupDate: r.pickupDate ? r.pickupDate.toISOString().slice(0, 10) : null }))
}

/** Pastry Orders still to be picked up in range, plus the order numbers they carry (to drop doubles). */
export async function readPastryOrders(range: FeedRange): Promise<{ rows: PastryFeedRow[]; orderNumbers: string[] }> {
  const inRange = await db.pastryOrder.findMany({ where: { date: { gte: range.from, lte: range.to } } })
  const rows = pastryFeedRows(inRange as unknown as PastryLine[], range.from, range.to)
  // Only an order that is really in the feed may stand in for its website
  // cake row: a pastry line with no date (or another day) hides nothing.
  return { rows, orderNumbers: [...new Set(rows.map((r) => r.id.split(":")[1]))] }
}

/** What people have cancelled in Functions, and the hello@ threads of the functions still on. */
export async function readOffFunctions(): Promise<{ off: OffFunction[]; liveThreads: Set<string> }> {
  const rows = await db.fnFunction.findMany({ where: { OR: [{ NOT: { threads: { isEmpty: true } } }, { source: "calendar" }] }, select: { id: true, date: true, threads: true, refs: true, status: true, cancelledAt: true } })
  return {
    off: rows.filter((r) => r.status === "cancelled").map((r) => ({ id: r.id, date: r.date, threads: r.threads, refs: r.refs, cancelledAt: r.cancelledAt })),
    liveThreads: new Set(rows.filter((r) => r.status === "confirmed" || r.status === "tbc").flatMap((r) => r.threads)),
  }
}

export async function loadUpcomingFeed(range: FeedRange): Promise<{ items: FeedItem[]; warnings: string[] }> {
  const warnings: string[] = []
  const [invoices, calendar, cakes, pastry, setMenus, functions] = await Promise.all([
    readFunctionInvoices(range),
    getTeamCalendarEvents(range.from, range.to).catch(() => null),
    readCakePickups(range),
    // Pastry Orders must never take the functions down with it.
    readPastryOrders(range).catch((e) => {
      console.error("[upcoming-events] pastry orders", e instanceof Error ? e.message : e)
      return null
    }),
    // Nor the Now Book It set menus.
    readSetMenus(range).catch((e) => {
      console.error("[upcoming-events] set menus", e instanceof Error ? e.message : e)
      return null
    }),
    // Nor Functions: without it a cancelled booking shows, which beats a real one missing.
    readOffFunctions().catch((e) => {
      console.error("[upcoming-events] functions", e instanceof Error ? e.message : e)
      return null
    }),
  ])
  if (pastry === null) warnings.push("pastry orders not readable this time")
  if (setMenus === null) warnings.push("Now Book It set menus not readable this time")
  if (calendar === null) warnings.push("hello@ calendar not readable this time: calendar-only entries missing, onCalendar is null")
  return { items: buildFeed({ range, invoices, calendar, cakes, pastry: pastry?.rows, pastryOrderNumbers: pastry?.orderNumbers, setMenus: setMenus ?? [], off: functions?.off, liveThreads: functions?.liveThreads }), warnings }
}
