/**
 * Shared types + non-async constants for the live spend tracker.
 * Kept separate from `current-week.ts` because Next.js requires
 * "use server" files to export only async functions.
 */

import { Venue } from "@/generated/prisma/client"
import type { StillToComeRow } from "./still-to-come"
import type { OverdueGapRow } from "./overdue-gap"
import type { StockLine } from "./bought-ahead"

export type { StillToComeRow, OverdueGapRow }

// Two reporting buckets: Burleigh (its own venue) and Currumbin
// (BEACH_HOUSE + TEA_GARDEN combined for COGS).
export type SpendBucket = "BURLEIGH" | "CURRUMBIN"

export const SPEND_BUCKETS: SpendBucket[] = ["BURLEIGH", "CURRUMBIN"]

export const SPEND_BUCKET_LABEL: Record<SpendBucket, string> = {
  BURLEIGH: "Burleigh",
  CURRUMBIN: "Currumbin (Beach House + Tea Garden)",
}

export function venueToBucket(v: Venue | null): SpendBucket | null {
  if (v === "BURLEIGH") return "BURLEIGH"
  if (v === "BEACH_HOUSE" || v === "TEA_GARDEN") return "CURRUMBIN"
  return null
}

export interface DailySpendCell {
  /// AEST yyyy-mm-dd
  date: string
  /// AEST day-of-week name (Wed/Thu/.../Tue)
  dayName: string
  amount: number
  cumulative: number
  invoiceCount: number
}

export interface DailyRevenueCell {
  /// AEST yyyy-mm-dd
  date: string
  dayName: string
  /// Takings ex GST for this completed day, tills + Uber + functions (0 until the till figure lands)
  amount: number
  cumulative: number
  /// True once at least one venue in the bucket has a final figure for the day
  reported: boolean
  /// Today only: intraday takings so far (Square sync), not in amount/cumulative
  soFar?: number
  /// A completed day whose figure looks partial (well under the weekday's
  /// 8-week average). Shown, never counted in the pace. See guards.ts.
  suspect?: boolean
}

export interface SupplierSpendCell {
  supplier: string
  amount: number
  invoiceCount: number
  /// Average $/wk over the last 4 weeks at this venue, for context.
  fourWeekAvg: number | null
}

export interface CoverageRow {
  canonicalName: string
  category: string
  critical: boolean
  note?: string
  /// Latest invoice received (any venue, any time)
  lastInvoiceDate: string | null
  /// Days since last invoice
  daysSinceLast: number | null
  /// Days expected between invoices
  expectedIntervalDays: number
  /// "ok" | "due-soon" | "overdue" | "missing"
  status: "ok" | "due-soon" | "overdue" | "missing"
  /// Estimated weekly spend (for the small ones we can pad into the
  /// budget when invoices haven't arrived yet). Derived from the last
  /// 8 weeks of COGS xlsx data if we have it, else null.
  estimatedWeeklySpend: number | null
}

export interface UnassignedInvoice {
  id: string
  supplierName: string
  invoiceDate: string | null
  total: number | null
  invoiceNumber: string | null
}

export interface BucketSpendData {
  bucket: SpendBucket
  label: string
  spentToDate: number
  forecastRevenue: number | null
  /// Delivered this week, not invoiced because the supplier's invoices have
  /// stopped (ex GST): its usual for each day before today with no invoice,
  /// in a run longer than the overdue rule allows (overdue-gap.ts). Off the
  /// headline and in the pace once, never in estimatedSpentToDate or
  /// usualStillToCome. 0 when nobody is overdue. Since 25 Oct 2026; it
  /// replaced the COGS xlsx 4-week averages the pace used to add in full.
  overdueGap: number
  /// Who is overdue and for which days, biggest first; sums to overdueGap
  overdueGapRows: OverdueGapRow[]
  targetPct: number
  budget: number | null
  /// Spent so far: spentToDate plus the deliveries of the days before today
  /// that are normally not invoiced yet at this point in the week (8-wk
  /// arrival-lag profile). Today's invoices count as they are. Less stock
  /// bought ahead this week, plus stock bought earlier used this week.
  estimatedSpentToDate: number
  /// Delivered, not invoiced yet: estimatedSpentToDate minus spentToDate,
  /// before the stock (boughtAhead, fromStock). Never negative.
  estimatedUninvoiced: number
  /// Stock bought ahead this week, ex GST: invoiced (in spentToDate) but
  /// spread over the weeks it is used, so not in estimatedSpentToDate
  /// (bought-ahead.ts). Optional for older stored snapshots.
  boughtAhead?: number
  /// Counted this week from stock bought ahead in an earlier week, ex GST:
  /// in estimatedSpentToDate though not invoiced this week
  fromStock?: number
  /// The suppliers behind boughtAhead and fromStock
  stock?: StockLine[]
  /// One plain line per supplier for every page and email showing the
  /// week's COGS, beside the invoices ("Includes $4,948 of Parallel
  /// Roasters bought ahead, spread over the next 2 weeks"; the weeks after,
  /// "Plus $2,863 of Parallel Roasters bought ahead in the week of 23 Dec")
  stockNotes?: string[]
  /// The deliveries that usually still land before Tuesday close (ex GST):
  /// each supplier's 8-wk usual for the rest of today (if it has not
  /// invoiced for today yet) and the days after, at this week's trade.
  /// Sum of stillToCome when there is supplier history.
  usualStillToCome: number
  /// Who usually still delivers, biggest first (still-to-come.ts). Empty
  /// when the history is too thin for a supplier pattern.
  stillToCome: StillToComeRow[]
  /// budget minus estimatedSpentToDate minus overdueGap minus
  /// usualStillToCome: what can still be ordered once the overdue invoices
  /// are in and the usual deliveries land. THE "left to spend" figure,
  /// everywhere: the /spend page, the Sunday email, the Friday digest and
  /// Shifts' owner note all lead with this (checkSpendSnapshot in guards.ts
  /// enforces the sum).
  leftToSpend: number | null
  /// budget minus estimatedSpentToDate minus overdueGap: left before the
  /// usual deliveries still to come. Printed only as the secondary line
  /// under leftToSpend.
  leftBeforeStillToCome: number | null
  /// Full-week spend projection: estimatedSpentToDate + overdueGap +
  /// usualStillToCome, so it always agrees with leftToSpend. Method
  /// "usual" when the supplier pattern is there. Fallbacks for thin
  /// history: "weighted" divides by the days through today's share of a
  /// week's deliveries; "flat" is spent ÷ days × 7.
  projectedEndOfWeek: number
  spendProjectionMethod: "usual" | "weighted" | "flat"
  /// How projectedRevenueExGst was derived (null = no revenue yet):
  /// "roster" = takings so far + the roster's forecast for the days to come
  /// (the wage % basis); "forecast" / "usual" = takings so far + that week's
  /// share for the days to come; "weighted" / "flat" scale takings so far up
  revenueProjectionMethod: "roster" | "forecast" | "usual" | "weighted" | "flat" | null
  /// projectedEndOfWeek vs budget
  paceStatus: "on-track" | "watch" | "over" | "no-forecast"
  invoiceCount: number
  daily: DailySpendCell[]
  suppliers: SupplierSpendCell[]

  // ---- Live revenue (tills + Uber + functions, ex GST) ----
  /// All revenue ex GST, tills + Uber + Xero events (takings.ts, the wage %
  /// basis), for completed days that passed the suspect-day guard (a shut
  /// day always passes: the roster has it at $0, or with no roster it is a
  /// public holiday). Null when none yet this week.
  revenueToDateExGst: number | null
  /// Number of completed trading days counted (0-7)
  revenueDaysReported: number
  /// AEST date of the most recent counted day this week
  lastRevenueDate: string | null
  /// Full-week takings: so far plus the forecast for the days to come
  projectedRevenueExGst: number | null
  revenueDaily: DailyRevenueCell[]
  /// Today's intraday takings ex GST (Square), shown as "so far" and kept
  /// out of revenueToDateExGst and the pace. Null when none yet.
  todaySoFarExGst: number | null
  /// Plain-language caveats on the revenue side (suspect days left out of
  /// the pace). Printed under the takings wherever the bucket is shown.
  revenueNotes: string[]
}

export interface CurrentWeekSpendSnapshot {
  weekStartWed: string
  weekEndTue: string
  /// AEST today yyyy-mm-dd
  todayAest: string
  /// 1-7, where 1 = Wed (first day of trading week)
  dayOfWeek: number
  daysElapsedFull: number
  buckets: BucketSpendData[]
  coverage: CoverageRow[]
  unassigned: UnassignedInvoice[]
}
