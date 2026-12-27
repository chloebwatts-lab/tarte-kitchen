/**
 * Friday weekly digest aggregator. Builds the structured snapshot that
 * gets handed to Claude for narrative synthesis.
 *
 * The whole digest is anchored to Tarte's trading week (Wed → Tue) via
 * `lastCompletedTarteWeek()`, by Friday 08:00 AEST the freshest closed
 * week is the Wed → Tue that ended on Tuesday, which is also the
 * payroll cycle Chloe's labour PDF covers.
 *
 * Per the dept-wage-targets memory we group raw wage fields into
 * combined buckets when comparing to band targets, never show Chef
 * vs KP separately when the target is the pair, and fold wagesBarista
 * into FOH for Beach House.
 */

import { db } from "@/lib/db"
import { Venue, ReviewSentiment } from "@/generated/prisma/enums"
import { lastCompletedTarteWeek } from "@/lib/dates"
import { TG_PASTRY_REVENUE_SHARE } from "@/lib/labour/buckets"
import { recodeLabourWeek } from "@/lib/labour/recode"
import {
  PAY_RUN_ORG_VENUES,
  postedPayRunTotals,
  shiftsPayRunsConfigured,
} from "@/lib/labour/payruns"
import {
  labourFromPayWeek,
  loadPayWeekFigures,
  PAYWEEK_CUTOVER,
  type PostedTotals,
} from "@/lib/labour/payweek-figures"
import { uberSalesExGst } from "@/lib/uber/client"
import { loadUberDays } from "@/lib/uber/days"
import { sharedSplit } from "@/lib/spend/shared-split"
import { gapDaysLabel } from "@/lib/spend/overdue-gap"
import {
  buildCommitmentsSection,
  type CommitmentsSection,
} from "@/lib/commitments/digest"
import {
  buildMaintenanceSection,
  type MaintenanceSection,
} from "@/lib/maintenance/digest"
import { buildSeoSection, type SeoSection } from "@/lib/seo/scoreboard"
import { cogsTargetFor } from "@/lib/targets/summer"

const SINGLE_VENUES: Venue[] = [
  Venue.BURLEIGH,
  Venue.BEACH_HOUSE,
  Venue.TEA_GARDEN,
]

const VENUE_LABEL: Record<Venue, string> = {
  BURLEIGH: "Burleigh",
  BEACH_HOUSE: "Beach House",
  TEA_GARDEN: "Tea Garden",
  BOTH: "All",
}

// Department-wage targets (per tarte_dept_wage_targets.md).
const WAGE_TARGETS: Record<
  "BURLEIGH" | "BEACH_HOUSE",
  Record<string, { min: number; max: number; label: string }>
> = {
  BURLEIGH: {
    chefsKp: { min: 11.5, max: 12.0, label: "Chefs + KP" },
    fohBarista: { min: 20.5, max: 21.0, label: "FOH + Barista" },
    pastry: { min: 4.75, max: 5.25, label: "Pastry" },
  },
  BEACH_HOUSE: {
    chefsKp: { min: 12.5, max: 13.5, label: "Chefs + KP" },
    foh: { min: 21.5, max: 22.5, label: "FOH (incl. Barista)" },
    pastry: { min: 2.5, max: 3.0, label: "Pastry" },
  },
}

export interface WeeklyDigestSnapshot {
  weekStart: string // YYYY-MM-DD AEST
  weekEnd: string // YYYY-MM-DD AEST
  labourWeekStart: string | null
  labourWeekEnd: string | null

  reviews: ReviewsSection
  priceSpikes: PriceSpikesSection
  wastage: WastageSection
  cogs: CogsSection
  labour: LabourSection
  topSellers: TopSellersSection
  sales: SalesSection
  operations: OperationsSection
  /// Pacing snapshot for the CURRENT (in-flight) trading week, what
  /// the kitchen has spent on invoices so far this week and what's
  /// left in the cap. Distinct from `cogs` (which is the just-closed
  /// week's xlsx-sourced actuals).
  spendPacing: SpendPacingSection
  /// Said + Done tracker: overdue one-off promises plus standing
  /// commitments missed 2+ weeks running (Mon-anchored weeks, unlike
  /// the trading-week sections above).
  commitments: CommitmentsSection
  /// Equipment: open faults (booked or not, under warranty or not) and
  /// warranties running out in the next 60 days. Live state, not week-bound.
  maintenance: MaintenanceSection
  /// Search and Google: Search Console clicks and pages indexed (read by
  /// hand monthly), exact Google ratings and Google posts published (pushed
  /// daily by the SEO engine). Live state, not week-bound.
  seo: SeoSection
}

interface SpendPacingSection {
  weekStartWed: string
  weekEndTue: string
  dayOfWeek: number
  daysElapsedFull: number
  buckets: Array<{
    bucket: "BURLEIGH" | "CURRUMBIN"
    label: string
    forecastRevenue: number | null
    targetPct: number
    budget: number | null
    spentToDate: number
    /// Delivered, not invoiced because the supplier's invoices have stopped
    /// (same basis as /spend), already off `remaining`
    overdueGap: number
    /// Who, for the line under the spend figure ("Pixel Bread Thu to Sat")
    overdueGapLabel: string
    /// spentToDate grossed up for deliveries not yet invoiced (same basis as /spend)
    estimatedSpentToDate: number
    estimatedUninvoiced: number
    /// Stock bought ahead, spread over the weeks it is used (bought-ahead.ts):
    /// one plain line per supplier. Optional for older stored snapshots.
    stockNotes?: string[]
    /// Usual deliveries still to come before Tuesday close (same basis as /spend)
    usualStillToCome: number
    projectedEndOfWeek: number
    /// The /spend headline: budget minus spend so far minus usualStillToCome
    remaining: number | null
    /// Budget minus spend so far, before the usual deliveries still to come
    remainingBeforeStillToCome: number | null
    paceStatus: "on-track" | "watch" | "over" | "no-forecast"
  }>
  coverageProblems: Array<{
    canonicalName: string
    status: "overdue" | "missing"
    daysSinceLast: number | null
    expectedIntervalDays: number
    note?: string
  }>
}

interface ReviewsSection {
  totalCount: number
  averageRating: number | null
  perVenue: Array<{
    venue: string
    count: number
    averageThisWeek: number | null
    aggregateRating: number | null
    aggregateTotalRatings: number | null
    /// YYYY-MM-DD (Brisbane) the rating above was last refreshed. The tile
    /// prints it when it is more than a week old, so a dead feed shows.
    aggregateAsAt?: string | null
    sentimentBreakdown: Record<string, number>
    topThemes: string[]
    staffMentioned: string[]
    notable: Array<{
      rating: number
      sentiment: string | null
      author: string | null
      summary: string | null
      text: string | null
    }>
  }>
  overallNegatives: Array<{
    venue: string
    rating: number
    author: string | null
    summary: string | null
    text: string | null
  }>
  /// Rolling 28-day watch on negative-review replies (Google owner
  /// responses). Added after the Q2 2026 ReviewPro report showed
  /// negatives averaging 11.5 days to answer, with some never answered.
  responseWatch: {
    windowDays: number
    negativesTotal: number
    negativesAnswered: number
    /// Median days from publish to owner reply, for negatives answered
    /// inside the window. Null when none answered yet.
    medianResponseDays: number | null
    unanswered: Array<{
      venue: string
      rating: number
      author: string | null
      summary: string | null
      daysWaiting: number
    }>
  }
}

interface PriceAlertDigestItem {
  ingredient: string
  supplier: string | null
  /// Per-unit prices in `unit` (the ingredient's purchase base unit,
  /// per g / ml / piece), NOT per carton/pack.
  oldPrice: number
  newPrice: number
  unit: string
  changePct: number
  /// Recent purchase volume × delta, computed by the alert engine.
  /// Negative = weekly saving (price drop).
  weeklyImpactDollars: number | null
  /// Alert first fired inside the digest week.
  isNew: boolean
}

interface PriceSpikesSection {
  count: number
  produce: PriceAlertDigestItem[]
  stable: PriceAlertDigestItem[]
  /// Total OPEN alerts per stream, the lists above are capped, and the
  /// email says "top N of M" rather than silently truncating.
  produceTotal: number
  stableTotal: number
  /// Charged above the latest quote (order-form price), from the nightly
  /// cost-card audit (src/lib/price-alerts/card-sync.ts). The card is held
  /// at the quote; these are the gaps to chase or accept. Optional so older
  /// snapshots still render.
  aboveQuote?: AboveQuoteDigestItem[]
  aboveQuoteTotal?: number
  /// Card moves over 50% the sync would not make on its own.
  heldCards?: { ingredient: string; oldPrice: number; newPrice: number; changePct: number }[]
  /// Bought from a dearer supplier this week when a cheaper one for the
  /// same product was there (src/lib/price-alerts/dearer-supplier.ts,
  /// Chloe 13 Nov 2026). Optional so older snapshots still render.
  dearer?: DearerDigestSection
}

interface DearerDigestSection {
  rows: {
    item: string
    venue: string
    boughtFrom: string
    cheaperFrom: string
    /// Net per `unit` (per g / ml / piece / kg / L / each).
    paid: number
    cheaper: number
    unit: string
    pct: number
    extraWeek: number
    formSaysElsewhere: boolean
  }[]
  weekTotal: number
  /// Last 8 weeks, and that as a yearly rate.
  windowTotal: number
  yearRate: number
  byVenueWeek: { venue: string; dollars: number }[]
}

interface AboveQuoteDigestItem {
  ingredient: string
  supplier: string | null
  quoteName: string
  /// Per purchase unit (per g / ml / piece), like the alert prices.
  quoted: number
  charged: number
  unit: string
  pct: number
  weeklyGapDollars: number | null
}

interface WastageSection {
  totalDollarsThisWeek: number
  totalDollarsLastWeek: number
  wowChangePct: number | null
  perVenue: Array<{ venue: string; total: number }>
  topItems: Array<{
    name: string
    venue: string
    occurrences: number
    totalDollars: number
    totalQty: number
    unit: string
    reason: string | null
  }>
  recurringOffenders: Array<{ name: string; daysSeen: number; venues: string[] }>
}

interface CogsSection {
  weekStartWed: string | null
  /** "report" = Louise's COGS sheet for the digest week (Xero bills ex gas);
   * "invoices" = supplier invoices in hand, provisional, her sheet not in
   * yet; null = nothing usable for the week. */
  source?: "report" | "invoices" | null
  perVenue: Array<{
    venue: string
    revenueExGst: number | null
    totalCogs: number
    cogsPct: number | null
    targetPct: number | null
    delta: number | null
    biggestCategory: { name: string; dollars: number } | null
    /// Non-food (FOH) spend = Total COGS − Food cost. Null when the food
    /// line is missing for the week. Derived from the directly-read total
    /// so it also captures any FOH/sundries line outside the named cats.
    nonFoodFoh: number | null
    /// Optional human-readable note shown below the venue row. Used to
    /// flag combined accounting (Beach House row covers BH+TG, Tea
    /// Garden row points back at BH).
    note?: string
  }>
}

interface LabourSection {
  weekStartWed: string | null
  /** "payweek" = the Xero pay runs placed by venue and department, from the
   * Thursday venue cards' figures file (the source from w/e 10 Nov 2026);
   * "report" = Louise's payroll PDFs (weeks before that only); "payrun" =
   * the posted Xero pay runs per entity, provisional, no venue split yet;
   * null = nothing usable for the week. */
  source?: "payweek" | "report" | "payrun" | null
  /** Plain sentences about the pay runs' state (draft, not posted, ties to
   * the posted runs), shown under the wage tables. */
  notes?: string[]
  perVenue: Array<{
    venue: string
    revenueExGst: number | null
    grossWages: number
    overallPct: number | null
    /** Louise's headline wage % exactly as her report states it (before
     * the standing cross-venue salary adjustment in overallPct). */
    reportedPct?: number | null
    /** True for the pay-run fallback: venue totals only, no dept split. */
    provisional?: boolean
    /** Wage % with admin salaries stripped (Olivia + the Shawna half),
     * the number to compare against Deputy's view. Standing ask from
     * Chloe 2026-08-28: always show this beside the headline. */
    exAdminPct: number | null
    /** Line 3: ex admin and ex the payslips' leave, TOIL and backpay lines
     * (pay-run weeks only). */
    exAdminLeavePct?: number | null
    /** Pay-run weeks: the company's run was still a draft when read. */
    fromDraft?: boolean
    departmentGroups: Array<{
      label: string
      dollars: number
      pct: number | null
      target: { min: number; max: number } | null
      status: "ok" | "amber" | "red" | "no-target"
    }>
    /** True when splits were rebuilt from Deputy worked areas rather than
     * taken from the bookkeeper's report columns. */
    recoded?: boolean
  }>
}

interface TopSellersSection {
  perVenue: Array<{
    venue: string
    byQuantity: Array<{ name: string; qty: number; revenue: number }>
    byRevenue: Array<{ name: string; qty: number; revenue: number }>
    risers: string[]
  }>
}

interface OperationsSection {
  perVenue: Array<{
    venue: string
    runsCompleted: number
    overdueAlerts: number
    tempReadings: number
    tempBreaches: Array<{
      template: string
      label: string
      tempCelsius: number
      hotCheck: boolean
      runDate: string
    }>
  }>
  cooling: {
    total: number
    breaches: Array<{
      venue: string
      itemName: string
      reason: string
      startedAt: string
    }>
  }
}

interface SalesSection {
  totalThisWeek: number
  totalLastWeek: number
  wowChangePct: number | null
  perVenue: Array<{
    venue: string
    thisWeek: number
    lastWeek: number
    wowPct: number | null
  }>
}

// ─── Date helpers ────────────────────────────────────────────────────

interface DigestWeek {
  start: Date
  end: Date
  startKey: string
  endKey: string
}

function dateKey(d: Date): string {
  return d.toISOString().split("T")[0]
}

// ─── Section builders ────────────────────────────────────────────────

const RESPONSE_WATCH_DAYS = 28

async function buildReviewsSection(week: DigestWeek): Promise<ReviewsSection> {
  const watchStart = new Date(
    week.end.getTime() - RESPONSE_WATCH_DAYS * 24 * 60 * 60 * 1000
  )
  const [thisWeekReviews, places, watchNegatives] = await Promise.all([
    db.googleReview.findMany({
      where: { publishTime: { gte: week.start, lte: week.end } },
      orderBy: [{ rating: "asc" }, { publishTime: "desc" }],
    }),
    db.googleVenuePlace.findMany(),
    db.googleReview.findMany({
      where: {
        publishTime: { gte: watchStart, lte: week.end },
        OR: [
          { rating: { lte: 3 } },
          {
            sentiment: {
              in: [ReviewSentiment.NEGATIVE, ReviewSentiment.MIXED],
            },
          },
        ],
      },
      orderBy: { publishTime: "asc" },
    }),
  ])

  const perVenue: ReviewsSection["perVenue"] = SINGLE_VENUES.map((v) => {
    const venueReviews = thisWeekReviews.filter((r) => r.venue === v)
    const place = places.find((p) => p.venue === v)
    const themeCount = new Map<string, number>()
    const sentimentBreakdown: Record<string, number> = {}
    const staff = new Set<string>()
    for (const r of venueReviews) {
      for (const t of r.themes) themeCount.set(t, (themeCount.get(t) ?? 0) + 1)
      if (r.sentiment)
        sentimentBreakdown[r.sentiment] =
          (sentimentBreakdown[r.sentiment] ?? 0) + 1
      for (const s of r.staffMentions) staff.add(s)
    }
    return {
      venue: VENUE_LABEL[v],
      count: venueReviews.length,
      averageThisWeek: venueReviews.length
        ? venueReviews.reduce((s, r) => s + r.rating, 0) / venueReviews.length
        : null,
      aggregateRating: place?.rating != null ? Number(place.rating) : null,
      aggregateTotalRatings: place?.ratingCount ?? null,
      aggregateAsAt: place?.lastFetchedAt
        ? place.lastFetchedAt.toLocaleDateString("en-CA", { timeZone: "Australia/Brisbane" })
        : null,
      sentimentBreakdown,
      topThemes: Array.from(themeCount.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([t]) => t),
      staffMentioned: Array.from(staff),
      notable: venueReviews.slice(0, 3).map((r) => ({
        rating: r.rating,
        sentiment: r.sentiment,
        author: r.authorName,
        summary: r.taggedSummary,
        text: r.text ? truncate(r.text, 400) : null,
      })),
    }
  })

  const overallNegatives = thisWeekReviews
    .filter(
      (r) =>
        r.sentiment === ReviewSentiment.NEGATIVE ||
        r.sentiment === ReviewSentiment.MIXED ||
        r.rating <= 3
    )
    .slice(0, 6)
    .map((r) => ({
      venue: VENUE_LABEL[r.venue],
      rating: r.rating,
      author: r.authorName,
      summary: r.taggedSummary,
      text: r.text ? truncate(r.text, 400) : null,
    }))

  // A negative counts as answered if Google's payload shows a reply OR
  // we posted one through the app (replyStatus POSTED), the GBP list
  // can lag behind a successful post.
  const answered = watchNegatives.filter(
    (r) =>
      (r.replyText && r.replyText.trim().length > 0) ||
      r.replyStatus === "POSTED"
  )
  const responseDays = answered
    .map((r) => r.replyTime ?? r.replyPostedAt)
    .map((t, i) =>
      t
        ? (t.getTime() - answered[i].publishTime.getTime()) /
          (24 * 60 * 60 * 1000)
        : null
    )
    .filter((d): d is number => d != null && d >= 0)
    .sort((a, b) => a - b)
  const medianResponseDays = responseDays.length
    ? responseDays[Math.floor(responseDays.length / 2)]
    : null
  // 2-day grace: brand-new negatives already show under "Needs
  // attention", this list is for ones going stale without a reply.
  const unanswered = watchNegatives
    .filter(
      (r) =>
        (!r.replyText || r.replyText.trim().length === 0) &&
        r.replyStatus !== "POSTED"
    )
    .map((r) => ({
      venue: VENUE_LABEL[r.venue],
      rating: r.rating,
      author: r.authorName,
      summary: r.taggedSummary,
      daysWaiting: Math.floor(
        (week.end.getTime() - r.publishTime.getTime()) / (24 * 60 * 60 * 1000)
      ),
    }))
    .filter((r) => r.daysWaiting >= 2)

  return {
    totalCount: thisWeekReviews.length,
    averageRating: thisWeekReviews.length
      ? thisWeekReviews.reduce((s, r) => s + r.rating, 0) /
        thisWeekReviews.length
      : null,
    perVenue,
    overallNegatives,
    responseWatch: {
      windowDays: RESPONSE_WATCH_DAYS,
      negativesTotal: watchNegatives.length,
      negativesAnswered: answered.length,
      medianResponseDays:
        medianResponseDays != null
          ? Math.round(medianResponseDays * 10) / 10
          : null,
      unanswered,
    },
  }
}

async function buildPriceSpikes(week: DigestWeek): Promise<PriceSpikesSection> {
  // v2: read the PriceAlert table (rebuilt nightly by
  // /api/cron/compute-price-alerts) instead of re-deriving moves from raw
  // InvoiceLineItem.priceChanged flags. The alert engine already handles
  // unit normalisation, the produce-vs-stable split, multi-delivery
  // confirmation for produce (so one-off market moves never reach Chloe),
  // and chef dismissals sticking. The digest must not second-guess it.
  const alerts = await db.priceAlert.findMany({
    where: { status: "OPEN" },
  })

  const toItem = (a: (typeof alerts)[number]): PriceAlertDigestItem => ({
    ingredient: a.canonicalName,
    // Who actually billed the triggering price, not the ingredient's
    // default supplier, those diverge when the chef shops around.
    supplier: a.supplierName,
    oldPrice: Number(a.priorPrice),
    newPrice: Number(a.currentPrice),
    unit: a.currentUnit,
    changePct: Number(a.changePct),
    weeklyImpactDollars:
      a.weeklyImpactDollars != null ? Number(a.weeklyImpactDollars) : null,
    isNew: a.firstSeenAt >= week.start,
  })

  // Dollar impact ranks the list, a 6% flour move can cost more per week
  // than a 40% saffron move. Alerts without an impact estimate sort after
  // the ones with dollars attached, by |%| among themselves.
  const byImpact = (a: PriceAlertDigestItem, b: PriceAlertDigestItem) => {
    if (a.weeklyImpactDollars != null && b.weeklyImpactDollars != null) {
      return (
        Math.abs(b.weeklyImpactDollars) - Math.abs(a.weeklyImpactDollars)
      )
    }
    if (a.weeklyImpactDollars != null) return -1
    if (b.weeklyImpactDollars != null) return 1
    return Math.abs(b.changePct) - Math.abs(a.changePct)
  }

  const stableAll = alerts.filter((a) => a.stream === "STABLE")
  const produceAll = alerts.filter((a) => a.stream === "PRODUCE")
  const stable = stableAll.map(toItem).sort(byImpact).slice(0, 12)
  const produce = produceAll.map(toItem).sort(byImpact).slice(0, 8)

  // The cost-card audit against quotes, planned dry so the digest shows
  // exactly what tonight's sync holds back. Never fails the digest.
  let aboveQuote: AboveQuoteDigestItem[] = []
  let aboveQuoteTotal = 0
  let heldCards: PriceSpikesSection["heldCards"] = []
  try {
    const { planCostCardSync } = await import("@/lib/price-alerts/card-sync-service")
    const plan = await planCostCardSync()
    aboveQuoteTotal = plan.aboveQuote.length
    aboveQuote = plan.aboveQuote.slice(0, 10).map((a) => ({
      ingredient: a.ingredient,
      supplier: a.supplierName,
      quoteName: a.quoteName,
      quoted: a.quoted,
      charged: a.charged,
      unit: a.unit,
      pct: a.pct,
      weeklyGapDollars: a.weeklyGapDollars,
    }))
    heldCards = plan.held.slice(0, 8).map((h) => ({
      ingredient: h.ingredient,
      oldPrice: h.oldPrice,
      newPrice: h.newPrice,
      changePct: h.changePct,
    }))
  } catch (e) {
    console.error("[weekly-digest] cost-card audit failed", e)
  }

  // Bought from the dearer supplier this week. Never fails the digest.
  let dearer: DearerDigestSection | undefined
  try {
    const { loadDearerBuys } = await import("@/lib/price-alerts/dearer-supplier-service")
    const r = await loadDearerBuys(week.start, week.end)
    const label = (v: string) => VENUE_LABEL[v as Venue] ?? v
    dearer = {
      rows: r.rows.slice(0, 10).map((x) => ({
        item: x.item,
        venue: label(x.venue),
        boughtFrom: x.boughtFrom,
        cheaperFrom: x.cheaperFrom,
        paid: x.paid,
        cheaper: x.cheaper,
        unit: x.unit,
        pct: x.pct,
        extraWeek: x.extraWeek,
        formSaysElsewhere: x.formSaysElsewhere,
      })),
      weekTotal: r.weekTotal,
      windowTotal: r.windowTotal,
      yearRate: r.yearRate,
      byVenueWeek: Object.entries(r.byVenueWeek)
        .map(([v, dollars]) => ({ venue: label(v), dollars }))
        .sort((a, b) => b.dollars - a.dollars),
    }
  } catch (e) {
    console.error("[weekly-digest] dearer-supplier check failed", e)
  }

  return {
    count: stable.length + produce.length,
    produce,
    stable,
    produceTotal: produceAll.length,
    stableTotal: stableAll.length,
    aboveQuote,
    aboveQuoteTotal,
    heldCards,
    dearer,
  }
}

/** The Friday digest's dearer-supplier section on its own (weekly-digest ?dearer=1). */
export async function buildDigestDearer(now: Date = new Date()) {
  const week = lastCompletedTarteWeek(now)
  const { loadDearerBuys } = await import("@/lib/price-alerts/dearer-supplier-service")
  return { weekStart: week.startKey, weekEnd: week.endKey, ...(await loadDearerBuys(week.start, week.end)) }
}

async function buildWastage(week: DigestWeek): Promise<WastageSection> {
  const lastWeek: DigestWeek = {
    start: new Date(week.start.getTime() - 7 * 86400000),
    end: new Date(week.end.getTime() - 7 * 86400000),
    startKey: "",
    endKey: "",
  }

  const [thisWeekEntries, lastWeekEntries] = await Promise.all([
    db.wasteEntry.findMany({
      where: { date: { gte: week.start, lte: week.end } },
    }),
    db.wasteEntry.findMany({
      where: { date: { gte: lastWeek.start, lte: lastWeek.end } },
      select: { estimatedCost: true },
    }),
  ])

  const totalDollarsThisWeek = thisWeekEntries.reduce(
    (s, e) => s + Number(e.estimatedCost),
    0
  )
  const totalDollarsLastWeek = lastWeekEntries.reduce(
    (s, e) => s + Number(e.estimatedCost),
    0
  )

  const perVenueMap = new Map<Venue, number>()
  for (const e of thisWeekEntries) {
    perVenueMap.set(
      e.venue,
      (perVenueMap.get(e.venue) ?? 0) + Number(e.estimatedCost)
    )
  }

  // Top items by total $
  const byItem = new Map<
    string,
    {
      name: string
      venue: string
      occurrences: number
      totalDollars: number
      totalQty: number
      unit: string
      dayKeys: Set<string>
      reasons: Map<string, number>
    }
  >()
  for (const e of thisWeekEntries) {
    const key = `${e.itemName.toLowerCase()}|${e.venue}`
    const cur = byItem.get(key) ?? {
      name: e.itemName,
      venue: VENUE_LABEL[e.venue],
      occurrences: 0,
      totalDollars: 0,
      totalQty: 0,
      unit: e.unit,
      dayKeys: new Set<string>(),
      reasons: new Map<string, number>(),
    }
    cur.occurrences++
    cur.totalDollars += Number(e.estimatedCost)
    cur.totalQty += Number(e.quantity)
    cur.dayKeys.add(dateKey(e.date))
    cur.reasons.set(e.reason, (cur.reasons.get(e.reason) ?? 0) + 1)
    byItem.set(key, cur)
  }
  const topItems = Array.from(byItem.values())
    .sort((a, b) => b.totalDollars - a.totalDollars)
    .slice(0, 8)
    .map((x) => ({
      name: x.name,
      venue: x.venue,
      occurrences: x.occurrences,
      totalDollars: x.totalDollars,
      totalQty: x.totalQty,
      unit: x.unit,
      reason:
        Array.from(x.reasons.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ??
        null,
    }))

  // Recurring offenders, same itemName showing up on 3+ different days
  const offenderMap = new Map<
    string,
    { name: string; dayKeys: Set<string>; venues: Set<string> }
  >()
  for (const e of thisWeekEntries) {
    const k = e.itemName.toLowerCase()
    const cur = offenderMap.get(k) ?? {
      name: e.itemName,
      dayKeys: new Set<string>(),
      venues: new Set<string>(),
    }
    cur.dayKeys.add(dateKey(e.date))
    cur.venues.add(VENUE_LABEL[e.venue])
    offenderMap.set(k, cur)
  }
  const recurringOffenders = Array.from(offenderMap.values())
    .filter((x) => x.dayKeys.size >= 3)
    .sort((a, b) => b.dayKeys.size - a.dayKeys.size)
    .slice(0, 5)
    .map((x) => ({
      name: x.name,
      daysSeen: x.dayKeys.size,
      venues: Array.from(x.venues),
    }))

  return {
    totalDollarsThisWeek,
    totalDollarsLastWeek,
    wowChangePct:
      totalDollarsLastWeek > 0
        ? ((totalDollarsThisWeek - totalDollarsLastWeek) /
            totalDollarsLastWeek) *
          100
        : null,
    perVenue: SINGLE_VENUES.map((v) => ({
      venue: VENUE_LABEL[v],
      total: perVenueMap.get(v) ?? 0,
    })),
    topItems,
    recurringOffenders,
  }
}

/**
 * POS revenue (Lightspeed / Square end-of-day, ex GST) plus Uber Eats sales
 * ex GST plus Xero event invoices ex GST, per venue, for a date range. This is Louise's revenue basis when
 * her report is not in yet: for w/e 13 Oct 2026 her Beach House revenue
 * equalled Square + Uber ex GST within 6 cents, Tea Garden to the cent and
 * Burleigh within $70.
 */
async function posPlusUberRevenue(start: Date, end: Date): Promise<Map<Venue, number>> {
  // Plus Xero event invoices dated in the week (Chloe, 12 Nov 2026: the
  // wage % counts all revenue, events included; DailyEventSales).
  const [pos, uber, events] = await Promise.all([
    db.dailySalesSummary.findMany({
      where: { date: { gte: start, lte: end } },
      select: { venue: true, totalRevenueExGst: true },
    }),
    loadUberDays({ gte: start, lte: end }),
    db.dailyEventSales.findMany({
      where: { date: { gte: start, lte: end } },
      select: { venue: true, exGst: true },
    }),
  ])
  const out = new Map<Venue, number>()
  for (const r of pos) out.set(r.venue, (out.get(r.venue) ?? 0) + Number(r.totalRevenueExGst))
  for (const r of uber) out.set(r.venue, (out.get(r.venue) ?? 0) + uberSalesExGst(r.salesIncGst))
  for (const r of events) out.set(r.venue, (out.get(r.venue) ?? 0) + Number(r.exGst))
  return out
}

async function buildCogs(week: DigestWeek): Promise<CogsSection> {
  // Louise's COGS sheet for THIS digest week only. Until 16 Oct 2026 the
  // digest took the latest sheet in the table, so a week whose sheet had
  // not arrived silently went out with the previous week's figures under
  // the current week's header (w/e 13 Oct 2026 showed w/e 6 Oct's 22%;
  // hers were 24.4% Burleigh / 29.4% Currumbin). A missing sheet now falls
  // back to the invoices in hand, labelled provisional.
  const rows = await db.weeklyCogs.findMany({
    where: { weekStartWed: week.start },
  })
  if (rows.length === 0) return buildCogsFromInvoices(week)

  // Tea Garden has no separate COGS report: Louise's "Currumbin" xlsx
  // covers Beach House + Tea Garden combined ingredient/coffee costs.
  // To get a meaningful BH cogs%, we add the Tea Garden weekly revenue
  // (pulled separately from the Tea Garden Mge PDF into LabourWeekActual)
  // to the Beach House denominator before computing pct. The xlsx's own
  // pct is left as the "as-reported" number; we override with the
  // combined-revenue pct so the digest reflects reality.
  const labour = await db.labourWeekActual.findMany({
    where: { weekStartWed: week.start },
    select: { venue: true, revenueExGst: true },
  })
  const tgRevenue =
    labour.find((l) => l.venue === "TEA_GARDEN")?.revenueExGst != null
      ? Number(labour.find((l) => l.venue === "TEA_GARDEN")!.revenueExGst)
      : null

  // 3-line layout per Chloe 2026-05-22:
  //   1. Burleigh
  //   2. Beach House + Tea Garden (combined), primary, drives the headline %
  //   3. Beach House (BH revenue only), as-reported from the Currumbin
  //      xlsx, kept "out of interest" so we can spot whether the combine
  //      step changes the picture materially.
  // Tea Garden no longer renders as its own row (it had no separate COGS
  // to show).
  const perVenue: CogsSection["perVenue"] = []
  for (const v of ["BURLEIGH", "BEACH_HOUSE"] as const) {
    const r = rows.find((x) => x.venue === v)
    if (!r) {
      perVenue.push({
        venue: VENUE_LABEL[v],
        revenueExGst: null,
        totalCogs: 0,
        cogsPct: null,
        targetPct: null,
        delta: null,
        biggestCategory: null,
        nonFoodFoh: null,
      })
      if (v === "BEACH_HOUSE") {
        // No BH data → no combined row to derive, skip the "out of
        // interest" row too rather than render two identical blanks.
      }
      continue
    }
    const cats: Array<{ name: string; dollars: number }> = []
    if (r.cogsFood != null)
      cats.push({ name: "Food", dollars: Number(r.cogsFood) })
    if (r.cogsCoffee != null)
      cats.push({ name: "Coffee", dollars: Number(r.cogsCoffee) })
    if (r.cogsConsumables != null)
      cats.push({ name: "Consumables", dollars: Number(r.cogsConsumables) })
    const sorted = cats.sort((a, b) => b.dollars - a.dollars)
    const xlsxRevenue = r.revenueExGst ? Number(r.revenueExGst) : null
    const totalCogs = Number(r.totalCogs)
    const xlsxPct = r.cogsPct ? Number(r.cogsPct) : null
    const targetPct = r.cogsTargetPct ? Number(r.cogsTargetPct) : null
    const nonFoodFoh =
      r.cogsFood != null ? totalCogs - Number(r.cogsFood) : null

    if (v === "BURLEIGH") {
      perVenue.push({
        venue: VENUE_LABEL[v],
        revenueExGst: xlsxRevenue,
        totalCogs,
        cogsPct: xlsxPct,
        targetPct,
        delta: xlsxPct != null && targetPct != null ? xlsxPct - targetPct : null,
        biggestCategory: sorted[0] ?? null,
        nonFoodFoh,
      })
      continue
    }

    // Beach House, push the combined row first (primary), then the
    // standalone row for reference.
    if (xlsxRevenue != null && tgRevenue != null) {
      const combined = xlsxRevenue + tgRevenue
      const combinedPct = Math.round((totalCogs / combined) * 1000) / 10
      perVenue.push({
        venue: `${VENUE_LABEL[v]} + Tea Garden`,
        revenueExGst: combined,
        totalCogs,
        cogsPct: combinedPct,
        targetPct,
        delta: targetPct != null ? combinedPct - targetPct : null,
        biggestCategory: sorted[0] ?? null,
        nonFoodFoh,
        note: `BH $${xlsxRevenue.toLocaleString()} + TG $${tgRevenue.toLocaleString()} = $${combined.toLocaleString()} ex-GST. Kitchen shares stock across both venues, combined view is the operationally meaningful one.`,
      })
    }
    perVenue.push({
      venue: `${VENUE_LABEL[v]} (BH only, as-reported)`,
      revenueExGst: xlsxRevenue,
      totalCogs,
      cogsPct: xlsxPct,
      targetPct,
      delta: xlsxPct != null && targetPct != null ? xlsxPct - targetPct : null,
      biggestCategory: sorted[0] ?? null,
      nonFoodFoh,
      note: tgRevenue != null
        ? "Reference only: Louise's Currumbin xlsx with BH revenue only."
        : undefined,
    })
  }

  return {
    weekStartWed: dateKey(week.start),
    source: "report",
    perVenue,
  }
}

const UNCOUNTED_INVOICE_STATUSES = ["ERROR", "STATEMENT", "DUPLICATE", "ORDER_CONFIRMATION", "REJECTED"] as const

/**
 * COGS from the supplier invoices ingested at accounts@ for the week, used
 * only while Louise's sheet for the week is missing. Same ex-GST amount and
 * shared-invoice split as the live /spend tracker. Reads low until the late
 * invoices land, so every row says so.
 */
async function buildCogsFromInvoices(week: DigestWeek): Promise<CogsSection> {
  const empty: CogsSection = { weekStartWed: null, source: null, perVenue: [] }
  const nextWed = new Date(week.start.getTime() + 7 * 86400000)
  const { exGstInvoiceAmount } = await import("@/lib/spend/gst")
  const { bucketStockLedgers, bucketStockLines, STOCK_HISTORY_WEEKS } = await import("@/lib/spend/snapshot")
  const { STOCK_KEEPS_ALIASES } = await import("@/lib/spend/expected-suppliers")
  const { stockNotes } = await import("@/lib/spend/bought-ahead")
  const stockFrom = new Date(week.start.getTime() - STOCK_HISTORY_WEEKS * 7 * 86400000)
  const [invoices, revenue, targets, stockRows] = await Promise.all([
    db.invoice.findMany({
      where: {
        invoiceDate: { gte: week.start, lt: nextWed },
        status: { notIn: [...UNCOUNTED_INVOICE_STATUSES] },
      },
      select: { venue: true, supplierName: true, total: true, subtotal: true, gst: true },
    }),
    posPlusUberRevenue(week.start, week.end),
    db.venueCogsTarget.findMany(),
    // Suppliers whose stock keeps, the week and the STOCK_HISTORY_WEEKS
    // before: stock bought ahead counts over the weeks it is used, as on the
    // live tracker
    db.invoice.findMany({
      where: {
        invoiceDate: { gte: stockFrom, lt: nextWed },
        status: { notIn: [...UNCOUNTED_INVOICE_STATUSES] },
        venue: { not: null },
        OR: STOCK_KEEPS_ALIASES.map((a) => ({ supplierName: { equals: a, mode: "insensitive" as const } })),
      },
      select: { invoiceDate: true, venue: true, supplierName: true, total: true, subtotal: true, gst: true },
    }),
  ])
  if (invoices.length === 0) return empty

  const spend = { BURLEIGH: 0, CURRUMBIN: 0 }
  let unassigned = 0
  for (const inv of invoices) {
    const amt = exGstInvoiceAmount(inv)
    if (inv.venue === Venue.BURLEIGH) spend.BURLEIGH += amt
    else if (inv.venue === Venue.BEACH_HOUSE || inv.venue === Venue.TEA_GARDEN) spend.CURRUMBIN += amt
    else if (inv.venue === Venue.BOTH) {
      const sp = sharedSplit(inv.supplierName)
      spend.BURLEIGH += amt * sp.BURLEIGH
      spend.CURRUMBIN += amt * sp.CURRUMBIN
    } else unassigned += amt
  }
  // Stock bought ahead this week comes off, stock bought earlier and used
  // this week goes on (bought-ahead.ts, Chloe 27 Dec 2026: "Spread it")
  const ledgers = bucketStockLedgers(stockRows, week.start)
  const stock = { BURLEIGH: bucketStockLines(ledgers.BURLEIGH, week.start), CURRUMBIN: bucketStockLines(ledgers.CURRUMBIN, week.start) }
  for (const b of ["BURLEIGH", "CURRUMBIN"] as const) for (const l of stock[b]) spend[b] += l.fromStock - l.boughtAhead
  const stockNote = (b: "BURLEIGH" | "CURRUMBIN") => (stock[b].length ? ` ${stockNotes(stock[b]).join(". ")}.` : "")
  const targetFor = (v: Venue) => {
    const t = targets.find((x) => x.venue === v)
    return cogsTargetFor(v, week.start, t ? Number(t.targetPct) : null)
  }
  const caveat =
    `Provisional: supplier invoices received at accounts@ so far, ex GST, before late invoices` +
    (unassigned > 0 ? `; $${Math.round(unassigned).toLocaleString()} of invoices have no venue yet and are left out` : "") +
    `. Louise's Xero COGS replaces this once her COGS sheet for the week is uploaded.`
  const row = (venue: string, dollars: number, rev: number, target: number | null, note: string) => {
    const pct = rev > 0 ? Math.round((dollars / rev) * 1000) / 10 : null
    return {
      venue,
      revenueExGst: rev > 0 ? Math.round(rev * 100) / 100 : null,
      totalCogs: Math.round(dollars * 100) / 100,
      cogsPct: pct,
      targetPct: target,
      delta: pct != null && target != null ? pct - target : null,
      biggestCategory: null,
      nonFoodFoh: null,
      note,
    }
  }
  const burleighRev = revenue.get(Venue.BURLEIGH) ?? 0
  const currumbinRev = (revenue.get(Venue.BEACH_HOUSE) ?? 0) + (revenue.get(Venue.TEA_GARDEN) ?? 0)
  return {
    weekStartWed: dateKey(week.start),
    source: "invoices",
    perVenue: [
      row("Burleigh", spend.BURLEIGH, burleighRev, targetFor(Venue.BURLEIGH), caveat + stockNote("BURLEIGH")),
      row(
        "Beach House + Tea Garden",
        spend.CURRUMBIN,
        currumbinRev,
        targetFor(Venue.BEACH_HOUSE),
        "Same basis. Revenue is POS plus Uber Eats plus Xero event invoices, ex GST." + stockNote("CURRUMBIN")
      ),
    ],
  }
}

async function buildLabour(week: DigestWeek): Promise<LabourSection> {
  // From w/e Tue 10 Nov 2026 the wages come from the Xero pay runs: the
  // Thursday venue cards' figures file for this digest week (venue and
  // department split, three lines), checked against the runs Xero shows as
  // posted now. Louise's payroll PDFs stopped when she left payroll, and a
  // week without the cards file never falls back to her old totals: it shows
  // the posted runs per entity (provisional) or says the run is not posted.
  const key = dateKey(week.start)
  const [cards, posted] = await Promise.all([
    loadPayWeekFigures(key),
    postedPayRunTotals(week.start),
  ])
  if (cards.figures && Object.keys(cards.figures.venues).length > 0) {
    return labourFromPayWeek(cards.figures, posted)
  }
  const cardsNote = cards.problem
    ? `This week's venue cards file could not be used (${cards.problem}), so the venue and department split is not in.`
    : cards.figures?.stop
      ? "The Thursday venue cards ran before every pay run for the week existed, so the venue and department split is not in."
      : null
  if (key >= PAYWEEK_CUTOVER) return buildLabourFromPayRuns(week, posted, cardsNote)

  // Weeks before the cutover: Louise's payroll PDFs for THIS digest week
  // only. Until 16 Oct 2026 the digest took the latest week in the table, so
  // a week whose PDFs had not arrived went out with the previous week's wage
  // % under the current week's header (w/e 13 Oct 2026 showed w/e 6 Oct's
  // 36.6% / 35.9%; hers were 39.1% / 38.2%).
  const rows = await db.labourWeekActual.findMany({
    where: { weekStartWed: week.start },
  })
  if (rows.length === 0) return buildLabourFromPayRuns(week, posted, cardsNote)

  // Rebuild dept splits from worked areas where timesheet coverage allows:
  // the bookkeeper's columns code people by home profile, not the area
  // they worked, which mis-grades the bucket targets (see
  // src/lib/labour/recode.ts). Venue cash totals stay the bookkeeper's.
  const recode = await recodeLabourWeek(week.start).catch(() => null)

  const perVenue: LabourSection["perVenue"] = SINGLE_VENUES.map((v) => {
    const r = rows.find((x) => x.venue === v)
    if (!r)
      return {
        venue: VENUE_LABEL[v],
        revenueExGst: null,
        grossWages: 0,
        overallPct: null,
        reportedPct: null,
        exAdminPct: null,
        departmentGroups: [],
      }
    const rc = v === Venue.TEA_GARDEN ? undefined : recode?.[v]
    const rev = r.revenueExGst ? Number(r.revenueExGst) : null
    const gross = rc ? rc.adjustedGrossWages : Number(r.grossWages)
    const overallPct = rev && rev > 0 ? (gross / rev) * 100 : null
    // Her headline, untouched, so the digest can be read against her report.
    const reportedPct = rev && rev > 0 ? (Number(r.grossWages) / rev) * 100 : null
    const admin = r.wagesAdmin != null ? Number(r.wagesAdmin) : 0
    const exAdminPct =
      rev && rev > 0 && admin > 0 ? ((gross - admin) / rev) * 100 : null

    const groups: LabourSection["perVenue"][number]["departmentGroups"] = []
    const targets = (WAGE_TARGETS as Record<string, typeof WAGE_TARGETS["BURLEIGH"]>)[v]

    function addGroup(
      label: string,
      dollars: number,
      target: { min: number; max: number } | null,
      denomOverride?: number | null
    ) {
      const denom = denomOverride ?? rev
      const pct = denom && denom > 0 ? (dollars / denom) * 100 : null
      let status: "ok" | "amber" | "red" | "no-target" = "no-target"
      if (pct != null && target) {
        // For wage targets, only overspend is bad. Coming in under the
        // band is fine, cheaper labour, more margin. Only flag amber/
        // red when we exceed the top of the band.
        if (pct <= target.max) status = "ok"
        else if (pct <= target.max + 0.5) status = "amber"
        else status = "red"
      }
      groups.push({ label, dollars, pct, target, status })
    }

    if (v === Venue.BURLEIGH) {
      const chefsKp = rc ? rc.buckets.chefsKp : Number(r.wagesChef ?? 0) + Number(r.wagesKp ?? 0)
      const fohBar = rc ? rc.buckets.fohBarista : Number(r.wagesFoh ?? 0) + Number(r.wagesBarista ?? 0)
      const pastry = rc ? rc.buckets.pastry : Number(r.wagesPastry ?? 0)
      addGroup("Chefs + KP", chefsKp, targets?.chefsKp ?? null)
      addGroup("FOH + Barista", fohBar, targets?.fohBarista ?? null)
      addGroup("Pastry", pastry, targets?.pastry ?? null)
    } else if (v === Venue.BEACH_HOUSE) {
      const chefsKp = rc ? rc.buckets.chefsKp : Number(r.wagesChef ?? 0) + Number(r.wagesKp ?? 0)
      const foh = rc ? rc.buckets.fohBarista : Number(r.wagesFoh ?? 0) + Number(r.wagesBarista ?? 0)
      const pastry = rc ? rc.buckets.pastry : Number(r.wagesPastry ?? 0)
      // Beach House pastry also supplies Tea Garden, credit half of TG's
      // ex-GST revenue into the pastry denominator (see TG_PASTRY_REVENUE_SHARE).
      const tgRow = rows.find((x) => x.venue === Venue.TEA_GARDEN)
      const tgRev = tgRow?.revenueExGst ? Number(tgRow.revenueExGst) : 0
      const pastryDenom =
        rev != null ? rev + tgRev * TG_PASTRY_REVENUE_SHARE : null
      addGroup("Chefs + KP", chefsKp, targets?.chefsKp ?? null)
      addGroup("FOH (incl. Barista)", foh, targets?.foh ?? null)
      addGroup("Pastry", pastry, targets?.pastry ?? null, pastryDenom)
    } else {
      // Tea Garden, targets TBD per memory; just show raw groupings.
      const chefsKp = Number(r.wagesChef ?? 0) + Number(r.wagesKp ?? 0)
      const foh = Number(r.wagesFoh ?? 0) + Number(r.wagesBarista ?? 0)
      const pastry = Number(r.wagesPastry ?? 0)
      addGroup("Chefs + KP", chefsKp, null)
      addGroup("FOH (incl. Barista)", foh, null)
      if (pastry > 0) addGroup("Pastry", pastry, null)
    }

    return {
      venue: VENUE_LABEL[v],
      revenueExGst: rev,
      grossWages: gross,
      overallPct,
      reportedPct,
      exAdminPct,
      departmentGroups: groups,
      recoded: !!rc,
    }
  })

  return { weekStartWed: dateKey(week.start), source: "report", perVenue }
}

/**
 * Venue wage totals from the posted Xero pay runs (gross + super) on POS +
 * Uber revenue, per entity only: Tarte Bakery pays Burleigh, Tarte Currumbin
 * pays Beach House + Tea Garden, before salaries are placed by the days
 * worked. No dept split: that comes from the Thursday venue cards. Every
 * posted run for the week is summed. A company with nothing posted is named
 * in the notes; nothing is ever taken from another week.
 */
async function buildLabourFromPayRuns(
  week: DigestWeek,
  posted: PostedTotals,
  cardsNote: string | null
): Promise<LabourSection> {
  const notes: string[] = []
  const notPosted: string[] = []
  const unchecked: string[] = []
  const revenue = await posPlusUberRevenue(week.start, week.end)
  const perVenue: LabourSection["perVenue"] = []
  for (const o of PAY_RUN_ORG_VENUES) {
    const p = posted.get(o.org) ?? null
    if (p == null) {
      unchecked.push(o.org)
      continue
    }
    if (p.runs === 0) {
      notPosted.push(o.org)
      continue
    }
    const rev = o.venues.reduce((s, v) => s + (revenue.get(v as Venue) ?? 0), 0)
    perVenue.push({
      venue: o.label,
      revenueExGst: rev > 0 ? Math.round(rev * 100) / 100 : null,
      grossWages: p.total,
      overallPct: rev > 0 ? (p.total / rev) * 100 : null,
      reportedPct: null,
      exAdminPct: null,
      departmentGroups: [],
      provisional: true,
    })
  }
  const weekLabel = `w/e Tue ${week.end.getUTCDate()} ${week.end.toLocaleString("en-AU", { month: "short", timeZone: "UTC" })}`
  if (notPosted.length) notes.push(`No posted Xero pay run for ${weekLabel} yet: ${notPosted.join(" and ")}.`)
  if (unchecked.length)
    notes.push(
      shiftsPayRunsConfigured()
        ? `Could not reach the Xero pay runs through Tarte Shifts just now for ${unchecked.join(" and ")}.`
        : "The Tarte Shifts pay-runs feed is not set up on this server."
    )
  if (perVenue.length)
    notes.push(cardsNote ?? "The venue and department split comes from the Thursday venue cards, which have not run for this week yet.")
  else if (cardsNote) notes.push(cardsNote)
  if (perVenue.length === 0) return { weekStartWed: null, source: null, perVenue: [], notes }
  return { weekStartWed: dateKey(week.start), source: "payrun", perVenue, notes }
}

/** The labour section alone for the digest week containing `now` (the
 * route's ?labour=1 dry run). Read only: no narrative, email or row. */
export async function buildDigestLabour(now = new Date()): Promise<LabourSection> {
  return buildLabour(lastCompletedTarteWeek(now))
}

async function buildTopSellers(
  week: DigestWeek
): Promise<TopSellersSection> {
  const [thisWeekRows, lastWeekRows] = await Promise.all([
    db.dailySales.findMany({
      where: { date: { gte: week.start, lte: week.end } },
      select: {
        venue: true,
        menuItemName: true,
        quantitySold: true,
        revenue: true,
      },
    }),
    db.dailySales.findMany({
      where: {
        date: {
          gte: new Date(week.start.getTime() - 7 * 86400000),
          lte: new Date(week.end.getTime() - 7 * 86400000),
        },
      },
      select: { venue: true, menuItemName: true, quantitySold: true },
    }),
  ])

  type Agg = { qty: number; revenue: number }
  const perVenueOut = SINGLE_VENUES.map((v) => {
    const tw = new Map<string, Agg>()
    for (const r of thisWeekRows.filter((x) => x.venue === v)) {
      const cur = tw.get(r.menuItemName) ?? { qty: 0, revenue: 0 }
      cur.qty += r.quantitySold
      cur.revenue += Number(r.revenue)
      tw.set(r.menuItemName, cur)
    }
    const lw = new Map<string, number>()
    for (const r of lastWeekRows.filter((x) => x.venue === v)) {
      lw.set(r.menuItemName, (lw.get(r.menuItemName) ?? 0) + r.quantitySold)
    }
    const byQuantity = Array.from(tw.entries())
      .map(([name, a]) => ({ name, qty: a.qty, revenue: a.revenue }))
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 10)
    const byRevenue = Array.from(tw.entries())
      .map(([name, a]) => ({ name, qty: a.qty, revenue: a.revenue }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 10)

    const lastTopNames = new Set(
      Array.from(lw.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([n]) => n)
    )
    const risers = byQuantity
      .filter((x) => !lastTopNames.has(x.name))
      .slice(0, 5)
      .map((x) => x.name)

    return {
      venue: VENUE_LABEL[v],
      byQuantity,
      byRevenue,
      risers,
    }
  })

  return { perVenue: perVenueOut }
}

async function buildSales(week: DigestWeek): Promise<SalesSection> {
  const lastWeekStart = new Date(week.start.getTime() - 7 * 86400000)
  const lastWeekEnd = new Date(week.end.getTime() - 7 * 86400000)

  // Prefer Louise Kilgour's Mge-PDF revenue (LabourWeekActual.revenueExGst).
  // It includes online sales + event revenue that the POS misses. Fall
  // back to POS end-of-day plus Uber Eats ex GST (her basis, see
  // posPlusUberRevenue) if the PDF hasn't been uploaded for that week yet.
  const [
    thisWeekSummaries,
    lastWeekSummaries,
    thisWeekLouise,
    lastWeekLouise,
  ] = await Promise.all([
    posPlusUberRevenue(week.start, week.end),
    posPlusUberRevenue(lastWeekStart, lastWeekEnd),
    db.labourWeekActual.findMany({
      where: { weekStartWed: week.start },
      select: { venue: true, revenueExGst: true },
    }),
    db.labourWeekActual.findMany({
      where: { weekStartWed: lastWeekStart },
      select: { venue: true, revenueExGst: true },
    }),
  ])

  const sumSummariesBy = (rows: typeof thisWeekSummaries, v: Venue) => rows.get(v) ?? 0

  const louiseFor = (rows: typeof thisWeekLouise, v: Venue): number | null => {
    const row = rows.find((r) => r.venue === v)
    return row?.revenueExGst != null ? Number(row.revenueExGst) : null
  }

  const revenueFor = (
    louiseRows: typeof thisWeekLouise,
    summaryRows: typeof thisWeekSummaries,
    v: Venue
  ) => louiseFor(louiseRows, v) ?? sumSummariesBy(summaryRows, v)

  const perVenue = SINGLE_VENUES.map((v) => {
    const thisW = revenueFor(thisWeekLouise, thisWeekSummaries, v)
    const lastW = revenueFor(lastWeekLouise, lastWeekSummaries, v)
    return {
      venue: VENUE_LABEL[v],
      thisWeek: thisW,
      lastWeek: lastW,
      wowPct: lastW > 0 ? ((thisW - lastW) / lastW) * 100 : null,
    }
  })

  const totalThisWeek = perVenue.reduce((s, p) => s + p.thisWeek, 0)
  const totalLastWeek = perVenue.reduce((s, p) => s + p.lastWeek, 0)

  return {
    totalThisWeek,
    totalLastWeek,
    wowChangePct:
      totalLastWeek > 0
        ? ((totalThisWeek - totalLastWeek) / totalLastWeek) * 100
        : null,
    perVenue,
  }
}

async function buildOperations(week: DigestWeek): Promise<OperationsSection> {
  const [runs, alerts, tempItems, coolingLogs] = await Promise.all([
    db.checklistRun.findMany({
      where: {
        runDate: { gte: week.start, lte: week.end },
        status: "COMPLETED",
      },
      select: { venue: true },
    }),
    db.checklistAlert.findMany({
      where: { runDate: { gte: week.start, lte: week.end } },
      select: { venue: true },
    }),
    db.checklistRunItem.findMany({
      where: {
        tempCelsius: { not: null },
        run: { runDate: { gte: week.start, lte: week.end } },
      },
      select: {
        tempCelsius: true,
        run: { select: { venue: true, runDate: true } },
        templateItem: {
          select: {
            label: true,
            hotCheck: true,
            template: { select: { name: true } },
          },
        },
      },
    }),
    db.coolingLog.findMany({
      where: { startedAt: { gte: week.start, lte: week.end } },
      select: {
        venue: true,
        itemName: true,
        startedAt: true,
        twoHourTempC: true,
        sixHourTempC: true,
      },
    }),
  ])

  const perVenue = SINGLE_VENUES.map((v) => {
    const venueTemps = tempItems.filter((t) => t.run.venue === v)
    const breaches = venueTemps
      .map((t) => {
        const temp = Number(t.tempCelsius)
        const hot = t.templateItem.hotCheck
        const failed = hot ? temp < 60 : temp > 5
        return failed
          ? {
              template: t.templateItem.template.name,
              label: t.templateItem.label,
              tempCelsius: temp,
              hotCheck: hot,
              runDate: t.run.runDate.toISOString().split("T")[0],
            }
          : null
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
    return {
      venue: VENUE_LABEL[v],
      runsCompleted: runs.filter((r) => r.venue === v).length,
      overdueAlerts: alerts.filter((a) => a.venue === v).length,
      tempReadings: venueTemps.length,
      tempBreaches: breaches,
    }
  })

  const coolingBreaches = coolingLogs
    .map((c) => {
      const twoHr = c.twoHourTempC != null ? Number(c.twoHourTempC) : null
      const sixHr = c.sixHourTempC != null ? Number(c.sixHourTempC) : null
      const reasons: string[] = []
      if (twoHr != null && twoHr > 21)
        reasons.push(`2h temp ${twoHr.toFixed(1)}°C (target ≤21°C)`)
      if (sixHr != null && sixHr > 5)
        reasons.push(`6h temp ${sixHr.toFixed(1)}°C (target ≤5°C)`)
      if (reasons.length === 0) return null
      return {
        venue: VENUE_LABEL[c.venue],
        itemName: c.itemName,
        reason: reasons.join(" · "),
        startedAt: c.startedAt.toISOString(),
      }
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)

  return {
    perVenue,
    cooling: {
      total: coolingLogs.length,
      breaches: coolingBreaches,
    },
  }
}

function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n) + "…" : s
}

export async function buildWeeklyDigestSnapshot(
  now = new Date()
): Promise<WeeklyDigestSnapshot> {
  const week = lastCompletedTarteWeek(now)
  const [reviews, priceSpikes, wastage, cogs, labour, topSellers, sales, operations, spendPacing, commitments, maintenance, seo] =
    await Promise.all([
      buildReviewsSection(week),
      buildPriceSpikes(week),
      buildWastage(week),
      buildCogs(week),
      buildLabour(week),
      buildTopSellers(week),
      buildSales(week),
      buildOperations(week),
      buildSpendPacing(),
      buildCommitmentsSection(),
      buildMaintenanceSection(now),
      buildSeoSection(now),
    ])

  return {
    weekStart: week.startKey,
    weekEnd: week.endKey,
    labourWeekStart: labour.weekStartWed ?? cogs.weekStartWed,
    labourWeekEnd:
      (labour.weekStartWed ?? cogs.weekStartWed)
        ? dateKey(new Date(new Date((labour.weekStartWed ?? cogs.weekStartWed)!).getTime() + 6 * 86400000))
        : null,
    reviews,
    priceSpikes,
    wastage,
    cogs,
    labour,
    topSellers,
    sales,
    operations,
    spendPacing,
    commitments,
    maintenance,
    seo,
  }
}

async function buildSpendPacing(): Promise<SpendPacingSection> {
  // Import lazily to keep this file's tree-shaking clean, the
  // aggregator is also imported by build-time paths.
  const { getCurrentWeekSpend } = await import("@/lib/spend/current-week")
  const snap = await getCurrentWeekSpend()
  return {
    weekStartWed: snap.weekStartWed,
    weekEndTue: snap.weekEndTue,
    dayOfWeek: snap.dayOfWeek,
    daysElapsedFull: snap.daysElapsedFull,
    buckets: snap.buckets.map((b) => ({
      bucket: b.bucket,
      label: b.label,
      forecastRevenue: b.forecastRevenue,
      targetPct: Number(b.targetPct),
      budget: b.budget,
      spentToDate: b.spentToDate,
      overdueGap: b.overdueGap,
      overdueGapLabel: b.overdueGapRows.map((r) => `${r.supplier} ${gapDaysLabel(r.days)}`).join(", "),
      estimatedSpentToDate: b.estimatedSpentToDate,
      estimatedUninvoiced: b.estimatedUninvoiced,
      stockNotes: b.stockNotes ?? [],
      usualStillToCome: b.usualStillToCome,
      projectedEndOfWeek: b.projectedEndOfWeek,
      // Same basis as the /spend headline and the Sunday email: what is
      // left once the usual deliveries still to come have landed.
      remaining: b.leftToSpend,
      remainingBeforeStillToCome: b.leftBeforeStillToCome,
      paceStatus: b.paceStatus,
    })),
    coverageProblems: snap.coverage
      .filter((c) => c.status === "overdue" || c.status === "missing")
      .filter((c) => c.critical)
      .map((c) => ({
        canonicalName: c.canonicalName,
        status: c.status as "overdue" | "missing",
        daysSinceLast: c.daysSinceLast,
        expectedIntervalDays: c.expectedIntervalDays,
        note: c.note,
      })),
  }
}
