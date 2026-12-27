import { NextRequest } from "next/server"
import { getCurrentWeekSpend } from "@/lib/spend/current-week"

export const dynamic = "force-dynamic"

/**
 * Where each venue's COGS is tracking this week, for Tarte Shifts' daily
 * owner note (Chloe + Shawna, 16 Oct 2026). Same numbers as /spend and the
 * Sunday email: estimated spend to date (invoices grossed up for deliveries
 * not yet invoiced) against takings to date (tills, Uber and functions, the
 * wage % basis, since 27 Dec 2026), plus the week's pace.
 * leftToSpend is the /spend headline since 23 Oct 2026: budget minus spend
 * so far minus the usual deliveries still to come (usualStillToCome);
 * leftBeforeStillToCome is budget minus spend so far. Since 25 Oct 2026 both
 * also take off overdueGap (delivered, not invoiced because the supplier's
 * invoices stopped, overdueGapRows say who), which projectedEndOfWeek and
 * projectedPct count once. Since 27 Dec 2026 stock bought ahead is spread
 * over the weeks it is used (bought-ahead.ts): boughtAhead is invoiced this
 * week but not counted in it, fromStock counted though invoiced earlier, and
 * stockNotes the one line per supplier the owner note shows.
 * Bearer = CRON_SECRET like the other internal routes.
 */
export async function GET(req: NextRequest) {
  const auth = req.headers.get("authorization")
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) return new Response("Unauthorized", { status: 401 })
  const snap = await getCurrentWeekSpend()
  return Response.json({
    weekStartWed: snap.weekStartWed,
    todayAest: snap.todayAest,
    buckets: snap.buckets.map((b) => ({
      bucket: b.bucket,
      label: b.label,
      spentToDate: Math.round(b.spentToDate),
      estimatedSpentToDate: Math.round(b.estimatedSpentToDate),
      boughtAhead: Math.round(b.boughtAhead ?? 0),
      fromStock: Math.round(b.fromStock ?? 0),
      stockNotes: b.stockNotes ?? [],
      revenueToDateExGst: b.revenueToDateExGst == null ? null : Math.round(b.revenueToDateExGst),
      revenueDaysReported: b.revenueDaysReported,
      lastRevenueDate: b.lastRevenueDate,
      cogsPctToDate: b.revenueToDateExGst && b.revenueToDateExGst > 0 ? Math.round((b.estimatedSpentToDate / b.revenueToDateExGst) * 1000) / 10 : null,
      targetPct: b.targetPct,
      budget: b.budget == null ? null : Math.round(b.budget),
      leftToSpend: b.leftToSpend == null ? null : Math.round(b.leftToSpend),
      usualStillToCome: Math.round(b.usualStillToCome),
      overdueGap: Math.round(b.overdueGap),
      overdueGapRows: b.overdueGapRows.slice(0, 5).map((r) => ({ supplier: r.supplier, amount: Math.round(r.amount), days: r.days })),
      leftBeforeStillToCome: b.leftBeforeStillToCome == null ? null : Math.round(b.leftBeforeStillToCome),
      stillToCome: b.stillToCome.slice(0, 5).map((r) => ({ supplier: r.supplier, amount: Math.round(r.amount), days: r.days })),
      projectedEndOfWeek: Math.round(b.projectedEndOfWeek),
      projectedRevenueExGst: b.projectedRevenueExGst == null ? null : Math.round(b.projectedRevenueExGst),
      projectedPct: b.projectedRevenueExGst && b.projectedRevenueExGst > 0 ? Math.round((b.projectedEndOfWeek / b.projectedRevenueExGst) * 1000) / 10 : null,
      paceStatus: b.paceStatus,
    })),
  })
}
