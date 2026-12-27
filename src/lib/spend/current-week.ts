"use server"

/**
 * Live current-week spend aggregator. Pulls every Invoice with an
 * `invoiceDate` inside the current Tarte trading week (Wed → Tue AEST),
 * plus 8 weeks of invoice and takings history, and hands the rows to
 * buildSpendSnapshot (snapshot.ts, pure) for the shape the live `/spend`
 * page, the Sunday email, the Friday digest and Shifts' owner note all
 * render off.
 *
 * Venue split: most supplier deliveries are for one venue. Genuinely
 * shared invoices (per Chris 2026-07-14, e.g. Breadtop) carry venue
 * BOTH and are split between the two buckets, 50/50 unless the supplier
 * has its own ratio in shared-split.ts. Invoices with a
 * null `venue` field are surfaced as "unassigned" so they can be
 * assigned manually, not silently lumped into a "Shared" bucket.
 *
 * Revenue is all revenue, the wage % basis (Chloe, 12 Nov 2026): the tills
 * (DailySalesSummary: Lightspeed EOD emails at Burleigh, Square at
 * Currumbin) plus Uber Eats (loadUberDays, counted once) plus Xero event
 * invoices (DailyEventSales), with the roster's own forecast for the days to
 * come (takings.ts). Today's intraday figure is reported separately and never
 * counted as a finished day.
 *
 * BEACH_HOUSE here represents Currumbin's COGS, which per the Mge PDF
 * combines Beach House + Tea Garden, so we sum TEA_GARDEN spend and
 * forecast into BEACH_HOUSE for the budget read.
 */

import { db } from "@/lib/db"
import { Venue } from "@/generated/prisma/client"
import { buildSpendSnapshot, snapshotWindow } from "./snapshot"
import { cogsTargetFor } from "@/lib/targets/summer"
import { loadUberDays } from "@/lib/uber/days"
import { ROSTER_DAY_FORECASTS_KEY, parseRosterDays } from "@/lib/shifts/labour"
import { STOCK_KEEPS_ALIASES } from "./expected-suppliers"
import type { CurrentWeekSpendSnapshot } from "./types"

export async function getCurrentWeekSpend(): Promise<CurrentWeekSpendSnapshot> {
  const now = new Date()
  const { start, end, historyStart: earliest8wkStart, stockHistoryStart } = snapshotWindow(now)
  // Today's weekday on the 4 weeks before, for how much of a day's takings
  // is usually in by now (the wage % does the same, labour-live.ts)
  const todayKey = new Date(`${new Date(now.getTime() + 10 * 60 * 60 * 1000).toISOString().slice(0, 10)}T00:00:00Z`)
  const sameWeekdays = [7, 14, 21, 28].map((n) => new Date(todayKey.getTime() - n * 24 * 60 * 60 * 1000))

  // ------- Pull invoices for the current week, in parallel with
  //         forecasts, targets, and COGS history.
  const [
    invoices,
    forecasts,
    targets,
    cogsSupplierHistory,
    unassignedRaw,
    latestInvoiceByAlias,
    salesSummaries,
    salesHistory,
    invoiceHistory,
    uber,
    events,
    rosterDaysRow,
    hourlyRows,
    olderInvoiceHistory,
  ] = await Promise.all([
    db.invoice.findMany({
      where: {
        invoiceDate: { gte: start, lt: end },
        status: { notIn: ["ERROR", "STATEMENT", "DUPLICATE", "ORDER_CONFIRMATION", "REJECTED"] },
      },
      select: {
        id: true,
        supplierName: true,
        invoiceDate: true,
        venue: true,
        total: true,
        subtotal: true,
        gst: true,
      },
    }),
    db.managerSalesForecast.findMany({
      where: { weekStartWed: start },
    }),
    db.venueCogsTarget.findMany(),
    db.cogsSupplierLine.findMany({
      where: { weekStartWed: { gte: earliest8wkStart, lt: start } },
      select: {
        venue: true,
        supplier: true,
        amount: true,
        weekStartWed: true,
      },
    }),
    db.invoice.findMany({
      where: {
        invoiceDate: { gte: start, lt: end },
        venue: null,
        status: { notIn: ["ERROR", "STATEMENT", "DUPLICATE", "ORDER_CONFIRMATION", "REJECTED"] },
      },
      select: {
        id: true,
        supplierName: true,
        invoiceDate: true,
        total: true,
        subtotal: true,
        invoiceNumber: true,
      },
      orderBy: { invoiceDate: "desc" },
    }),
    db.invoice.groupBy({
      by: ["supplierName"],
      _max: { invoiceDate: true },
      where: { status: { notIn: ["ERROR", "STATEMENT", "DUPLICATE", "ORDER_CONFIRMATION", "REJECTED"] } },
    }),
    // POS revenue for the week (Lightspeed EOD emails at Burleigh, Square
    // at Currumbin). `date` is a @db.Date stored at UTC midnight of the
    // AEST calendar day, so it sits inside [start, end). `source` tells a
    // final EMAIL figure from the intraday API row the half-hourly Square
    // sync keeps rewriting for today.
    db.dailySalesSummary.findMany({
      where: { date: { gte: start, lt: end } },
      select: { date: true, venue: true, totalRevenueExGst: true, source: true },
    }),
    // 8 weeks of revenue history, weekday-share weights for projections
    db.dailySalesSummary.findMany({
      where: { date: { gte: earliest8wkStart, lt: start } },
      select: { date: true, venue: true, totalRevenueExGst: true },
    }),
    // 8 weeks of invoice history, weekday-share weights for spend pace
    db.invoice.findMany({
      where: {
        invoiceDate: { gte: earliest8wkStart, lt: start },
        status: { notIn: ["ERROR", "STATEMENT", "DUPLICATE", "ORDER_CONFIRMATION", "REJECTED"] },
        venue: { not: null },
      },
      select: { invoiceDate: true, createdAt: true, venue: true, supplierName: true, total: true, subtotal: true, gst: true },
    }),
    // Uber Eats and Xero events, this week and the 8 before: all revenue
    loadUberDays({ gte: earliest8wkStart, lt: end }),
    db.dailyEventSales.findMany({
      where: { date: { gte: earliest8wkStart, lt: end } },
      select: { venue: true, date: true, exGst: true },
    }),
    // The roster's forecast, day by day (Tarte Shifts feed)
    db.appSetting.findUnique({ where: { key: ROSTER_DAY_FORECASTS_KEY } }),
    db.hourlySales.findMany({
      where: { date: { in: sameWeekdays } },
      select: { venue: true, date: true, hour: true, revenueIncGst: true },
    }),
    // The weeks before the history, suppliers whose stock keeps only: a
    // stock-up spread into the history weeks and the usual it is judged
    // against (bought-ahead.ts, STOCK_HISTORY_WEEKS)
    db.invoice.findMany({
      where: {
        invoiceDate: { gte: stockHistoryStart, lt: earliest8wkStart },
        status: { notIn: ["ERROR", "STATEMENT", "DUPLICATE", "ORDER_CONFIRMATION", "REJECTED"] },
        venue: { not: null },
        OR: STOCK_KEEPS_ALIASES.map((a) => ({ supplierName: { equals: a, mode: "insensitive" as const } })),
      },
      select: { invoiceDate: true, venue: true, supplierName: true, total: true, subtotal: true, gst: true },
    }),
  ])

  const iso = (d: Date) => d.toISOString().slice(0, 10)
  const startKey = iso(start)
  const endKey = iso(end)

  return buildSpendSnapshot(
    {
      invoices,
      forecasts,
      // Summer weeks (26 Dec to 25 Jan) run to the summer COGS targets: src/lib/targets/summer.ts.
      targets: targets.map((t) => ({ ...t, targetPct: cogsTargetFor(t.venue, start, Number(t.targetPct)) ?? Number(t.targetPct) })),
      cogsSupplierHistory,
      unassignedRaw,
      latestInvoiceByAlias,
      salesSummaries,
      salesHistory,
      invoiceHistory,
      uber,
      events: events.map((e) => ({ date: iso(e.date), venue: e.venue, exGst: Number(e.exGst) })),
      rosterDays: parseRosterDays(rosterDaysRow?.value).filter((r) => r.date >= startKey && r.date < endKey),
      hourlyHistory: hourlyRows.map((h) => ({ date: iso(h.date), venue: h.venue, hour: h.hour, revenueIncGst: Number(h.revenueIncGst) })),
      olderInvoiceHistory,
    },
    now
  )
}

/**
 * Server action to assign a venue to an invoice that came through with
 * a null venue field. Called from the unassigned panel on /spend.
 */
export async function assignInvoiceVenue(params: {
  invoiceId: string
  venue: Venue
}): Promise<void> {
  await db.invoice.update({
    where: { id: params.invoiceId },
    data: { venue: params.venue },
  })
}
