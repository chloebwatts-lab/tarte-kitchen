import { test } from "node:test"
import assert from "node:assert/strict"
import { renderDigestHtml, renderDigestText, seoLines, type DigestNarrative } from "./html-renderer"
import type { WeeklyDigestSnapshot } from "./aggregator"

// A realistic closed week: Wed 16 Sep -> Tue 22 Sep 2026. Everything here is
// hand-built so the renderer can be exercised with no database.

const narrative: DigestNarrative = {
  headline: "Burleigh down 7% on quieter weekday mornings; Beach House pastry over band.",
  sectionNotes: { sales: "Burleigh soft, Currumbin flat.", wages: "BH pastry 3.4% vs 3.0% cap." },
  actionItems: ["Re-quote olive oil: Bidfood up 18% since April", "Call Stoddart re Meiko warranty"],
}

function snapshot(over: Partial<WeeklyDigestSnapshot> = {}): WeeklyDigestSnapshot {
  return {
    weekStart: "2026-09-16",
    weekEnd: "2026-09-22",
    labourWeekStart: "2026-09-16",
    labourWeekEnd: "2026-09-22",
    reviews: {
      totalCount: 3,
      averageRating: 4.3333,
      perVenue: [
        {
          venue: "Burleigh",
          count: 2,
          averageThisWeek: 4,
          aggregateRating: 4.7,
          aggregateTotalRatings: 1234,
          aggregateAsAt: "2026-09-21",
          sentimentBreakdown: { POSITIVE: 2 },
          topThemes: ["pastry"],
          staffMentioned: [],
          notable: [],
        },
        {
          venue: "Beach House",
          count: 1,
          averageThisWeek: 5,
          aggregateRating: 4.6,
          aggregateTotalRatings: 2100,
          aggregateAsAt: "2026-09-01",
          sentimentBreakdown: {},
          topThemes: [],
          staffMentioned: [],
          notable: [],
        },
        {
          venue: "Tea Garden",
          count: 0,
          averageThisWeek: null,
          aggregateRating: null,
          aggregateTotalRatings: null,
          sentimentBreakdown: {},
          topThemes: [],
          staffMentioned: [],
          notable: [],
        },
      ],
      overallNegatives: [
        { venue: "Burleigh", rating: 2, author: "Sam <T>", summary: "Cold coffee", text: "Latte was lukewarm & slow" },
      ],
      responseWatch: {
        windowDays: 28,
        negativesTotal: 3,
        negativesAnswered: 1,
        medianResponseDays: 2.5,
        unanswered: [{ venue: "Burleigh", rating: 2, author: null, summary: "Cold coffee", daysWaiting: 4 }],
      },
    },
    priceSpikes: {
      count: 3,
      produce: [
        {
          ingredient: "Avocado",
          supplier: "Provedores",
          oldPrice: 1.8,
          newPrice: 2.4,
          unit: "ea",
          changePct: 33.333,
          weeklyImpactDollars: 42.5,
          isNew: true,
        },
      ],
      stable: [
        {
          ingredient: "Anchor butter 5kg",
          supplier: "Fermex",
          oldPrice: 0.0123,
          newPrice: 0.0141,
          unit: "g",
          changePct: 14.634,
          weeklyImpactDollars: 88.2,
          isNew: false,
        },
        {
          ingredient: "Bridor croissant",
          supplier: "Eustralis",
          oldPrice: 1.5,
          newPrice: 1.35,
          unit: "piece",
          changePct: -10,
          weeklyImpactDollars: -27,
          isNew: false,
        },
      ],
      produceTotal: 1,
      stableTotal: 5,
    },
    wastage: {
      totalDollarsThisWeek: 412.5,
      totalDollarsLastWeek: 0,
      wowChangePct: null,
      perVenue: [
        { venue: "Burleigh", total: 300 },
        { venue: "Beach House", total: 112.5 },
        { venue: "Tea Garden", total: 0 },
      ],
      topItems: [
        { name: "Ham & Cheese Croissant", venue: "Burleigh", occurrences: 4, totalDollars: 96.4, totalQty: 22, unit: "ea", reason: "END_OF_DAY" },
      ],
      recurringOffenders: [{ name: "Ham & Cheese Croissant", daysSeen: 4, venues: ["Burleigh"] }],
    },
    cogs: {
      weekStartWed: "2026-09-16",
      perVenue: [
        {
          venue: "Burleigh",
          revenueExGst: 61000,
          totalCogs: 17812,
          cogsPct: 29.2,
          targetPct: 28,
          delta: 1.2,
          biggestCategory: { name: "Food", dollars: 15000 },
          nonFoodFoh: 2812,
        },
        {
          venue: "Beach House + Tea Garden",
          revenueExGst: 95000,
          totalCogs: 27000,
          cogsPct: 28.4,
          targetPct: 29,
          delta: -0.6,
          biggestCategory: { name: "Food", dollars: 22000 },
          nonFoodFoh: 5000,
          note: "BH $80,000 + TG $15,000",
        },
        {
          venue: "Beach House (BH only, as-reported)",
          revenueExGst: 80000,
          totalCogs: 27000,
          cogsPct: 33.75,
          targetPct: 29,
          delta: 4.75,
          biggestCategory: null,
          nonFoodFoh: 5000,
          note: "Reference only",
        },
      ],
    },
    labour: {
      weekStartWed: "2026-09-16",
      perVenue: [
        {
          venue: "Burleigh",
          revenueExGst: 61000,
          grossWages: 27450,
          overallPct: 45,
          exAdminPct: 41.2,
          departmentGroups: [
            { label: "Chefs + KP", dollars: 7000, pct: 11.48, target: { min: 11.5, max: 12 }, status: "ok" },
            { label: "FOH + Barista", dollars: 13000, pct: 21.31, target: { min: 20.5, max: 21 }, status: "amber" },
            { label: "Pastry", dollars: 3700, pct: 6.07, target: { min: 4.75, max: 5.25 }, status: "red" },
          ],
          recoded: true,
        },
        { venue: "Beach House", revenueExGst: null, grossWages: 0, overallPct: null, exAdminPct: null, departmentGroups: [] },
        {
          venue: "Tea Garden",
          revenueExGst: 15000,
          grossWages: 4500,
          overallPct: 30,
          exAdminPct: null,
          departmentGroups: [{ label: "FOH (incl. Barista)", dollars: 4500, pct: 30, target: null, status: "no-target" }],
        },
      ],
    },
    topSellers: {
      perVenue: [
        {
          venue: "Burleigh",
          byQuantity: [
            { name: "Plain croissant", qty: 812, revenue: 5684 },
            { name: "Ham & Cheese Croissant", qty: 300, revenue: 3000 },
          ],
          byRevenue: [{ name: "Plain croissant", qty: 812, revenue: 5684 }],
          risers: ["Ham & Cheese Croissant"],
        },
        { venue: "Beach House", byQuantity: [], byRevenue: [], risers: [] },
        { venue: "Tea Garden", byQuantity: [], byRevenue: [], risers: [] },
      ],
    },
    sales: {
      totalThisWeek: 156000,
      totalLastWeek: 160000,
      wowChangePct: -2.5,
      perVenue: [
        { venue: "Burleigh", thisWeek: 61000, lastWeek: 65600, wowPct: -7.0122 },
        { venue: "Beach House", thisWeek: 80000, lastWeek: 79000, wowPct: 1.2658 },
        { venue: "Tea Garden", thisWeek: 15000, lastWeek: 0, wowPct: null },
      ],
    },
    operations: {
      perVenue: [
        {
          venue: "Burleigh",
          runsCompleted: 21,
          overdueAlerts: 0,
          tempReadings: 84,
          tempBreaches: [
            { template: "Cafe Kitchen - Open", label: "Display fridge", tempCelsius: 7.4, hotCheck: false, runDate: "2026-09-18" },
          ],
        },
        { venue: "Beach House", runsCompleted: 30, overdueAlerts: 2, tempReadings: 120, tempBreaches: [] },
        { venue: "Tea Garden", runsCompleted: 0, overdueAlerts: 0, tempReadings: 0, tempBreaches: [] },
      ],
      cooling: {
        total: 5,
        breaches: [{ venue: "Beach House", itemName: "Pumpkin soup", reason: "6h temp 7.0°C (target ≤21°C)", startedAt: "2026-09-19T05:00:00.000Z" }],
      },
    },
    spendPacing: {
      weekStartWed: "2026-09-23",
      weekEndTue: "2026-09-29",
      dayOfWeek: 3,
      daysElapsedFull: 2,
      buckets: [
        {
          bucket: "BURLEIGH",
          label: "Burleigh",
          forecastRevenue: 60000,
          targetPct: 28,
          budget: 16800,
          spentToDate: 5000,
          overdueGap: 400,
          overdueGapLabel: "Pixel Bread Thu and Fri",
          estimatedSpentToDate: 5600,
          estimatedUninvoiced: 600,
          usualStillToCome: 11500,
          projectedEndOfWeek: 17500,
          remaining: -700,
          remainingBeforeStillToCome: 10800,
          paceStatus: "watch",
        },
        {
          bucket: "CURRUMBIN",
          label: "Currumbin",
          forecastRevenue: null,
          targetPct: 29,
          budget: null,
          spentToDate: 3000,
          overdueGap: 0,
          overdueGapLabel: "",
          estimatedSpentToDate: 3000,
          estimatedUninvoiced: 0,
          usualStillToCome: 7500,
          projectedEndOfWeek: 10500,
          remaining: null,
          remainingBeforeStillToCome: null,
          paceStatus: "no-forecast",
        },
      ],
      coverageProblems: [
        { canonicalName: "Son of a Bunn", status: "overdue", daysSinceLast: 12, expectedIntervalDays: 7, note: "meats" },
        { canonicalName: "Alsco", status: "missing", daysSinceLast: null, expectedIntervalDays: 7 },
      ],
    },
    commitments: {
      overdueOneOffs: [
        {
          promise: "Send Fermex the butter quote",
          saidBy: "CHLOE",
          agreedOn: "2026-09-01",
          effectiveDueOn: "2026-09-15",
          wasRescheduled: true,
          missedReason: "waiting on Trent",
          daysOverdue: 7,
        },
      ],
      standingConcerns: [{ title: "Sunday stock walk", consecutiveMissedWeeks: 3, lastNote: null }],
      overdueMeetingActions: [],
      openCount: 4,
      doneLast7Days: 2,
    },
    maintenance: {
      openCount: 2,
      safetyCount: 1,
      unbookedCount: 1,
      fixedLast7Days: 3,
      openIssues: [
        {
          venue: "Burleigh",
          machine: "Meiko dishwasher, Takeaway",
          slug: "B07",
          title: "Not draining",
          daysOpen: 9,
          isSafety: false,
          bookedFor: null,
          underWarranty: true,
          warrantyProvider: "Stoddart",
        },
        {
          venue: "Beach House",
          machine: null,
          slug: null,
          title: "Gas smell at the fryer",
          daysOpen: 0,
          isSafety: true,
          bookedFor: "2026-09-24",
          underWarranty: false,
          warrantyProvider: null,
        },
      ],
      warrantiesEnding: [
        {
          venue: "Burleigh",
          machine: "Turbo Air underbench fridge",
          slug: "B12",
          endsOn: "2026-10-30",
          daysLeft: 1,
          warrantyProvider: "CKC",
          hasOpenIssue: true,
        },
      ],
    },
    seo: {
      available: true,
      pushedOn: "2026-09-25",
      pushAgeDays: 0,
      searchConsole: {
        readOn: "2026-09-01",
        windowEnd: "2026-08-31",
        clicks3mo: 9500,
        previous: { windowEnd: "2026-05-31", clicks3mo: 8000 },
        pagesIndexed: 41,
        pagesNotIndexed: 3,
        changePct: 18.75,
      },
      ratings: [
        { label: "Beach House", reviewCount: 2100, exact: 4.5537, displayed: 4.6, oneStarsToDrop: 1, fiveStarsToRise: 250 },
        { label: "Burleigh", reviewCount: 1234, exact: 4.72, displayed: 4.7, oneStarsToDrop: 12, fiveStarsToRise: null },
      ],
      posts: { windowDays: 7, published: [{ label: "Beach House", count: 2 }, { label: "Burleigh", count: 1 }], draftsWaiting: 1 },
    },
    ...over,
  }
}

// ------------------------------------------------------------- date range

test("header date range: same month collapses, cross-month and cross-year spell both months", () => {
  assert.ok(renderDigestText(snapshot(), narrative).includes("16–22 September 2026"))
  const crossMonth = renderDigestText(snapshot({ weekStart: "2026-09-30", weekEnd: "2026-10-06" }), narrative)
  assert.ok(crossMonth.includes("30 September – 6 October 2026"))
  const crossYear = renderDigestText(snapshot({ weekStart: "2026-12-30", weekEnd: "2027-01-05" }), narrative)
  assert.ok(crossYear.includes("30 December – 5 January 2027"))
})

// ----------------------------------------------------- percent formatting

test("week-on-week percentages are signed and a zero baseline shows as no comparison", () => {
  const text = renderDigestText(snapshot(), narrative)
  assert.match(text, /Burleigh\s+\$61,000\s+\(-7\.0%\)/)
  assert.match(text, /Beach House\s+\$80,000\s+\(\+1\.3%\)/)
  assert.match(text, /Tea Garden\s+\$15,000\s+\(—\)/, "null WoW (last week $0) prints a placeholder, never NaN or Infinity")
  assert.ok(text.includes("WASTAGE  $413 this week (no comparison)"))
  assert.ok(!/NaN|Infinity/.test(text))
})

test("tiles: sales WoW text, wastage no comparison, reviews average", () => {
  const html = renderDigestHtml(snapshot(), narrative)
  assert.ok(html.includes("-2.5% vs last week"))
  assert.ok(html.includes("no comparison"))
  assert.ok(html.includes("4.3★ avg"))
  assert.ok(html.includes("$156,000"))
  assert.ok(!/NaN|Infinity|undefined/.test(html))
})

test("a positive sales week prints a plus sign", () => {
  const html = renderDigestHtml(
    snapshot({ sales: { totalThisWeek: 100, totalLastWeek: 80, wowChangePct: 25, perVenue: [] } }),
    narrative
  )
  assert.ok(html.includes("+25.0% vs last week"))
})

// ----------------------------------------------------------- wages / cogs

test("wages section renders bands, statuses, ex-admin line and skips venues with no groups", () => {
  const html = renderDigestHtml(snapshot(), narrative)
  assert.ok(html.includes("11.50–12.00%"))
  assert.ok(html.includes("On target"))
  assert.ok(html.includes("Close"))
  assert.ok(html.includes("Off target"))
  assert.ok(html.includes("No target"))
  assert.ok(html.includes("Overall 45.00% · ex admin 41.20% · $27,450 wages on $61,000 revenue"))
  assert.ok(html.includes("Department splits are rebuilt from Deputy worked areas"))
  const text = renderDigestText(snapshot(), narrative)
  assert.ok(text.includes("Burleigh, overall 45.0% (ex admin 41.2%)"))
  assert.ok(!text.includes("Beach House, overall"), "venue with no department groups is skipped")
  assert.ok(text.includes("Tea Garden, overall 30.0%"))
})

test("wages section says so when nothing is uploaded", () => {
  const html = renderDigestHtml(
    snapshot({ labour: { weekStartWed: null, perVenue: [{ venue: "Burleigh", revenueExGst: null, grossWages: 0, overallPct: null, exAdminPct: null, departmentGroups: [] }] } }),
    narrative
  )
  assert.ok(html.includes("No labour figures for this week yet."))
})

test("COGS delta pills and the BH-only reference row do not pull the tile average", () => {
  const html = renderDigestHtml(snapshot(), narrative)
  assert.ok(html.includes("+1.20%"))
  assert.ok(html.includes("-0.60%"))
  // avg of Burleigh 29.2 and combined 28.4 = 28.8, reference row 33.75 excluded
  assert.ok(html.includes(">28.8%<"))
  assert.ok(!html.includes(">30.5%<"))
})

// ------------------------------------------------------------- price alerts

test("price alerts: per-kg prices, signed change, savings, and 'top N of M'", () => {
  const html = renderDigestHtml(snapshot(), narrative)
  // per-g alert prices print per kg, the way suppliers quote them
  assert.ok(html.includes("$12.30/kg"))
  assert.ok(html.includes("$14.10/kg"))
  assert.ok(!html.includes("/g<"), "no fractions-of-a-cent per gram")
  assert.ok(html.includes("$1.50/piece"))
  assert.ok(html.includes("vs the price paid before"))
  assert.ok(html.includes("+14.6%"))
  assert.ok(html.includes("-10.0%"))
  assert.ok(html.includes("+$88.20/wk"))
  assert.ok(html.includes("-$27.00/wk"))
  assert.ok(html.includes("top 2 of 5"))
  assert.ok(!html.includes("top 1 of 1"), "no 'top N of N' when the list is complete")
  assert.ok(html.includes(">new<"), "isNew badge")
})

test("price alerts: per-ml prints per litre, unit case is ignored, kg and ea stay as they are", () => {
  const item = (unit: string, oldPrice: number, newPrice: number) => ({
    ingredient: `Item ${unit}`,
    supplier: "The Provedores",
    oldPrice,
    newPrice,
    unit,
    changePct: ((newPrice - oldPrice) / oldPrice) * 100,
    weeklyImpactDollars: null,
    isNew: false,
  })
  const html = renderDigestHtml(
    snapshot({
      priceSpikes: {
        count: 4,
        produce: [],
        stable: [
          item("ml", 0.0165, 0.0224), // creme fraiche $16.50/l to $22.40/l
          item("G", 0.0165, 0.01756), // Yarde Farm pats $16.50/kg to $17.56/kg
          item("kg", 12.16, 10.8),
          item("ea", 0.05, 0.06),
          item("l", 3.05, 2.78), // oat milk, already per litre
        ],
        produceTotal: 0,
        stableTotal: 5,
      },
    }),
    narrative
  )
  // Litres print as "L" so "/l" can't read as "/1"
  assert.ok(html.includes("$16.50/L"))
  assert.ok(html.includes("$22.40/L"))
  assert.ok(html.includes("$3.05/L") && html.includes("$2.78/L"))
  assert.ok(!html.includes("/l<"))
  assert.ok(html.includes("$17.56/kg"), "8dp per-g price no longer rounds to $17.60")
  assert.ok(html.includes("$12.16/kg"))
  assert.ok(html.includes("$10.80/kg"))
  assert.ok(html.includes("$0.0500/ea"), "sub-10c per-each prices keep 4dp")
  assert.ok(!html.includes("/ml<") && !html.includes("/G<"))
})

test("no open alerts renders the quiet line", () => {
  const html = renderDigestHtml(
    snapshot({ priceSpikes: { count: 0, produce: [], stable: [], produceTotal: 0, stableTotal: 0 } }),
    narrative
  )
  assert.ok(html.includes("No open price alerts."))
})

// Cost-card audit against quotes (13 Nov 2026). Prices per g, like the alerts.
const yardeAboveQuote = {
  ingredient: "Salted butter",
  supplier: "Bidfood",
  quoteName: "Butter Salted Yardefarm 500g",
  quoted: 0.0165,
  charged: 0.01756,
  unit: "g",
  pct: 6.42,
  weeklyGapDollars: 2.38,
}

test("charged above quote with no open alerts: quiet line, then the quote table; text gets one header", () => {
  const s = snapshot({
    priceSpikes: {
      count: 0,
      produce: [],
      stable: [],
      produceTotal: 0,
      stableTotal: 0,
      aboveQuote: [yardeAboveQuote, { ...yardeAboveQuote, ingredient: "Prosecco", unit: "ml", quoted: 0.01536, charged: 0.01981, pct: 29, weeklyGapDollars: null }],
      aboveQuoteTotal: 13,
      heldCards: [],
    },
  })
  const html = renderDigestHtml(s, narrative)
  assert.ok(html.includes("No open price alerts."))
  assert.ok(html.includes("Charged above quote"))
  assert.ok(html.includes("top 2 of 13"))
  assert.ok(html.includes("$16.50/kg") && html.includes("$17.56/kg"), "per-g quote and charge print per kg")
  assert.ok(html.includes("$15.36/L") && html.includes("$19.81/L"))
  assert.ok(html.includes("+6.4%") && html.includes("+29.0%"))
  assert.ok(html.includes("+$2.38/wk"))
  assert.ok(!html.includes("undefined") && !html.includes("NaN"))
  assert.ok(!html.includes("Cost cards not moved"), "no held line when nothing is held")

  const text = renderDigestText(s, narrative)
  assert.equal(text.split("SUPPLIER PRICE CHANGES").length - 1, 1)
  assert.ok(text.includes("Salted butter (Bidfood): quoted $16.50/kg, charged $17.56/kg (+6.4%, ~+$2.38/wk)"))
  assert.ok(text.includes("Prosecco (Bidfood): quoted $15.36/L, charged $19.81/L (+29.0%)"), "no gap shown when there is no volume")
  assert.ok(!text.includes("undefined") && !text.includes("NaN"))
})

test("charged above quote alongside open alerts: the text header is printed once", () => {
  const base = snapshot()
  const s = snapshot({ priceSpikes: { ...base.priceSpikes, aboveQuote: [yardeAboveQuote], aboveQuoteTotal: 1 } })
  const text = renderDigestText(s, narrative)
  assert.equal(text.split("SUPPLIER PRICE CHANGES").length - 1, 1)
  assert.ok(text.indexOf("Charged above quote") > text.indexOf("Staples:"))
  const html = renderDigestHtml(s, narrative)
  assert.ok(html.includes("Charged above quote") && !html.includes("top 1 of 1"))
})

test("held cards: $0 cards stored as null change print as new, the list stops at five", () => {
  // planCardSync gives a $0 card changePct Infinity; the stored snapshot is JSON, so it comes back null.
  const held = JSON.parse(
    JSON.stringify([
      { ingredient: "Vanilla bean paste", oldPrice: 0, newPrice: 17.53, changePct: Infinity },
      { ingredient: "Bridor croissant", oldPrice: 1.5, newPrice: 3.3, changePct: 120 },
      { ingredient: "A", oldPrice: 1, newPrice: 2, changePct: 100 },
      { ingredient: "B", oldPrice: 1, newPrice: 2, changePct: 100 },
      { ingredient: "C", oldPrice: 1, newPrice: 2, changePct: 100 },
      { ingredient: "D", oldPrice: 1, newPrice: 2, changePct: 100 },
      { ingredient: "E", oldPrice: 1, newPrice: 2, changePct: -60 },
    ])
  )
  const s = snapshot({ priceSpikes: { count: 0, produce: [], stable: [], produceTotal: 0, stableTotal: 0, heldCards: held } })
  const html = renderDigestHtml(s, narrative)
  assert.ok(html.includes("Vanilla bean paste (new)"))
  assert.ok(html.includes("Bridor croissant (+120%)"))
  assert.ok(html.includes("+2 more"))
  assert.ok(!html.includes("Charged above quote"), "no quote table when nothing is above quote")
  assert.ok(!html.includes("null") && !html.includes("NaN") && !html.includes("Infinity"))
  const text = renderDigestText(s, narrative)
  assert.ok(text.includes("SUPPLIER PRICE CHANGES"))
  assert.ok(text.includes("Cost cards not moved on their own (over 50%, check mapping or pack): Vanilla bean paste, Bridor croissant, A, B, C"))
})

test("a digest stored before 13 Nov (no aboveQuote, aboveQuoteTotal or heldCards) still renders", () => {
  for (const count of [0, 3]) {
    const base = snapshot()
    const ps = count === 0 ? { count: 0, produce: [], stable: [], produceTotal: 0, stableTotal: 0 } : base.priceSpikes
    assert.equal("aboveQuote" in ps, false)
    const s = snapshot({ priceSpikes: ps })
    const html = renderDigestHtml(s, narrative)
    const text = renderDigestText(s, narrative)
    assert.ok(!html.includes("Charged above quote") && !html.includes("Cost cards not moved"))
    assert.ok(!text.includes("Charged above quote") && !text.includes("Cost cards not moved"))
    assert.ok(!html.includes("undefined") && !text.includes("undefined"))
    assert.equal(text.includes("SUPPLIER PRICE CHANGES"), count > 0, "no empty price header for a quiet week")
  }
})

// ------------------------------------------------------------- top sellers

test("top sellers render per venue with risers; empty venues are dropped", () => {
  const html = renderDigestHtml(snapshot(), narrative)
  assert.ok(html.includes("Plain croissant"))
  assert.ok(html.includes("new in top 10: Ham &amp; Cheese Croissant"))
  const none = renderDigestHtml(
    snapshot({ topSellers: { perVenue: [{ venue: "Burleigh", byQuantity: [], byRevenue: [], risers: [] }] } }),
    narrative
  )
  assert.ok(none.includes("No POS sales data synced for this week."))
})

// ------------------------------------------------------------ operations

test("operations: temp and cooling breaches are listed with the rule they broke", () => {
  const html = renderDigestHtml(snapshot(), narrative)
  assert.ok(html.includes("7.4°C"))
  assert.ok(html.includes("cold ≤5°C required"))
  assert.ok(html.includes("Cooling-log breaches"))
  assert.ok(html.includes("5 cooling logs started this week · 1 breach."))
  const text = renderDigestText(snapshot(), narrative)
  assert.ok(text.includes("! Burleigh: Display fridge: 7.4°C (≤5°C reqd) 2026-09-18"))
  assert.ok(text.includes("Cooling breaches: 1 of 5 logs"))
  assert.match(text, /Burleigh\s+21 runs · 0 overdue · 84 temps · 1 breach$/m)
  assert.match(text, /Beach House\s+30 runs · 2 overdue · 120 temps · 0 breaches$/m)
})

// ---------------------------------------------------------------- reviews

test("reviews: stale rating note only when the aggregate is over 10 days old", () => {
  const html = renderDigestHtml(snapshot(), narrative)
  // Beach House as-at 1 Sep vs week end 22 Sep = 21 days -> note
  assert.match(html, /as at 1 Sep/)
  // Burleigh as-at 21 Sep -> no note
  assert.doesNotMatch(html, /as at 21 Sep/)
  assert.ok(html.includes("1 of 3 negatives in the last 28 days have a reply · median 2.5 days to respond"))
  assert.ok(html.includes("Still waiting: Burleigh · 2★ · Anonymous · 4d"))
  assert.ok(html.includes("Sam &lt;T&gt;"), "author is escaped")
})

test("reviews text block", () => {
  const text = renderDigestText(snapshot(), narrative)
  assert.ok(text.includes("Reply watch: 1/3 negatives answered (last 28d), median 2.5d"))
  assert.ok(text.includes("Still waiting: Burleigh 2★ Anonymous (4d)"))
  assert.match(text, /Tea Garden\s+—\s+0 new/)
})

// ------------------------------------------------------- commitments/equipment

test("commitments: overdue promises, moved-once note and slipping standing items", () => {
  const html = renderDigestHtml(snapshot(), narrative)
  assert.ok(html.includes("Send Fermex the butter quote"))
  assert.ok(html.includes("Moved once: waiting on Trent"))
  assert.ok(html.includes(">Chloe<"), "saidBy is title-cased")
  assert.ok(html.includes("7d overdue"))
  assert.ok(html.includes("3 weeks running"))
  const text = renderDigestText(snapshot(), narrative)
  assert.ok(text.includes("! Send Fermex the butter quote (CHLOE), due 2026-09-15, 7d overdue (already moved once)"))
  assert.ok(text.includes("! Sunday stock walk, missed 3 weeks running"))
})

test("commitments all clear wording", () => {
  const clear = snapshot({
    commitments: { overdueOneOffs: [], standingConcerns: [], overdueMeetingActions: [], openCount: 2, doneLast7Days: 1 },
  })
  assert.ok(renderDigestHtml(clear, narrative).includes("Nothing overdue. 2 open promises on track, 1 closed this week."))
  const one = snapshot({
    commitments: { overdueOneOffs: [], standingConcerns: [], overdueMeetingActions: [], openCount: 1, doneLast7Days: 0 },
  })
  assert.ok(renderDigestHtml(one, narrative).includes("Nothing overdue. 1 open promise on track."))
  assert.ok(!renderDigestText(clear, narrative).includes("COMMITMENTS"))
})

test("equipment: safety badge, nobody called, warranty-first, days left", () => {
  const html = renderDigestHtml(snapshot(), narrative)
  assert.ok(html.includes("SAFETY"))
  assert.ok(html.includes("Nobody called yet"))
  assert.ok(html.includes("Trade booked 2026-09-24"))
  assert.ok(html.includes("Under warranty, call Stoddart first"))
  assert.ok(html.includes("Open faults (2, 1 with no trade booked)"))
  assert.ok(html.includes("<strong>1 day left</strong>"))
  assert.ok(html.includes("has an open fault, claim it now"))
  const text = renderDigestText(snapshot(), narrative)
  assert.ok(text.includes("EQUIPMENT  2 open faults, 1 with no trade booked"))
  assert.ok(text.includes("! Burleigh: Not draining (Meiko dishwasher, Takeaway), 9d open, nobody called yet, under warranty"))
  assert.ok(text.includes("! Beach House: [SAFETY] Gas smell at the fryer, 0d open, trade booked 2026-09-24"))
  assert.ok(text.includes("Warranty ending: Turbo Air underbench fridge (B12, Burleigh) on 2026-10-30, 1d left, has an open fault"))
})

test("equipment all clear wording, and stored digests without the block still render", () => {
  const clear = snapshot({
    maintenance: { openCount: 0, safetyCount: 0, unbookedCount: 0, fixedLast7Days: 3, openIssues: [], warrantiesEnding: [] },
  })
  assert.ok(renderDigestHtml(clear, narrative).includes("No open faults. 3 fixed this week."))
  const legacy = snapshot({ maintenance: undefined as unknown as WeeklyDigestSnapshot["maintenance"], seo: undefined as unknown as WeeklyDigestSnapshot["seo"] })
  const html = renderDigestHtml(legacy, narrative)
  assert.ok(!html.includes("Equipment"))
  assert.ok(!html.includes("Search and Google"))
  assert.ok(!renderDigestText(legacy, narrative).includes("SEARCH AND GOOGLE"))
})

// ---------------------------------------------------------------- SEO lines

test("seoLines: unavailable, and the full three-line read", () => {
  assert.deepEqual(seoLines(undefined), [])
  assert.deepEqual(seoLines({ available: false, pushedOn: null, pushAgeDays: null, searchConsole: null, ratings: [], posts: null }), [
    "No numbers received from the SEO engine yet, so nothing to show here this week.",
  ])
  const lines = seoLines(snapshot().seo)
  assert.equal(lines.length, 3)
  assert.ok(lines[0].includes("9.5K clicks in the 3 months to 31 Aug"))
  assert.ok(lines[0].includes("up 19% on the 31 May reading (8.0K)"))
  assert.ok(lines[0].includes("41 pages indexed, 3 not"))
  assert.ok(lines[1].includes("Beach House 4.5537, shows 4.6 (1 one-star from 4.5, 250 straight five-stars to 4.7)"))
  assert.ok(lines[1].includes("Burleigh 4.7200, shows 4.7 (12 one-stars from 4.6)"))
  assert.ok(lines[2].includes("last 7 days: 3 (Beach House 2, Burleigh 1)"))
  assert.ok(lines[2].includes("1 draft is waiting"))
})

test("seoLines: stale-push warning and plural drafts", () => {
  const seo = snapshot().seo
  const lines = seoLines({
    ...seo,
    pushedOn: "2026-09-20",
    pushAgeDays: 5,
    searchConsole: null,
    posts: { windowDays: 7, published: [], draftsWaiting: 2 },
  })
  assert.equal(lines.length, 3)
  assert.ok(lines[1].includes("published in the last 7 days: 0."))
  assert.ok(lines[1].includes("2 drafts are waiting"))
  // ICU prints September as "Sept" in en-AU, so match either spelling.
  assert.match(lines[2], /^Heads up: the SEO engine last sent ratings and posts on 20 Sept?, 5 days ago/)
})

// --------------------------------------------------------- footer + actions

test("footer names the trading week and the labour week; actions are numbered in text", () => {
  const html = renderDigestHtml(snapshot(), narrative)
  assert.ok(html.includes("Labour &amp; COGS reflect Wed 2026-09-16 → Tue 2026-09-22."))
  const noLabour = renderDigestHtml(snapshot({ labourWeekStart: null, labourWeekEnd: null }), narrative)
  assert.ok(noLabour.includes("Labour &amp; COGS not yet uploaded for this week."))
  const text = renderDigestText(snapshot(), narrative)
  assert.ok(text.includes("  1. Re-quote olive oil: Bidfood up 18% since April"))
  assert.ok(text.includes("  2. Call Stoddart re Meiko warranty"))
  assert.ok(text.endsWith("Open dashboard: https://kitchen.tarte.com.au/dashboard"))
})

test("headline and section notes are escaped into the HTML", () => {
  const html = renderDigestHtml(snapshot(), { ...narrative, headline: "Fish & chips <b>up</b>" })
  assert.ok(html.includes("Fish &amp; chips &lt;b&gt;up&lt;/b&gt;"))
  assert.ok(html.includes("Burleigh soft, Currumbin flat."))
})

// ------------------------------------------------- week-anchored labour (16 Oct 2026)

test("pay-run fallback renders a provisional wage line per entity, no department table, and says why", () => {
  const html = renderDigestHtml(
    snapshot({
      labourWeekStart: "2026-10-07",
      labourWeekEnd: "2026-10-13",
      labour: {
        weekStartWed: "2026-10-07",
        source: "payrun",
        perVenue: [
          { venue: "Burleigh", revenueExGst: 117948.37, grossWages: 45686.46, overallPct: 38.73, reportedPct: null, exAdminPct: null, departmentGroups: [], provisional: true },
          { venue: "Beach House + Tea Garden", revenueExGst: 111062.96, grossWages: 42651.16, overallPct: 38.4, reportedPct: null, exAdminPct: null, departmentGroups: [], provisional: true },
        ],
      },
    }),
    narrative
  )
  assert.ok(html.includes("Provisional 38.73%"))
  assert.ok(html.includes("$45,686 posted pay run incl super"))
  assert.ok(html.includes("Beach House + Tea Garden"))
  assert.ok(html.includes("Provisional: these are the posted Xero pay runs per company"))
  assert.ok(!/Louise/.test(html), "pay-run weeks no longer point at her PDFs")
  assert.ok(!html.includes("No labour figures for this week yet."))
  assert.ok(html.includes("Some figures are provisional, as marked in their sections."))
  const text = renderDigestText(
    snapshot({
      labour: {
        weekStartWed: "2026-10-07",
        source: "payrun",
        perVenue: [{ venue: "Burleigh", revenueExGst: 117948.37, grossWages: 45686.46, overallPct: 38.73, exAdminPct: null, departmentGroups: [], provisional: true }],
      },
    }),
    narrative
  )
  assert.ok(text.includes("Burleigh, provisional (posted pay run) 38.7%"))
})

test("Louise's own headline is printed beside the adjusted overall when the cross-venue shift moves it", () => {
  const base = snapshot()
  // Burleigh carries the +$1,400 cross-venue salary, so our 45% is above
  // her printed 43.9%; Tea Garden has no adjustment and the two agree.
  const html = renderDigestHtml(
    snapshot({
      labour: {
        ...base.labour,
        source: "report",
        perVenue: base.labour.perVenue.map((v) =>
          v.venue === "Burleigh" ? { ...v, reportedPct: 43.9 } : { ...v, reportedPct: v.overallPct }
        ),
      },
    }),
    narrative
  )
  assert.ok(html.includes("Louise&#39;s report 43.90%") || html.includes("Louise's report 43.90%"))
  // Venues where the two agree do not repeat the number.
  assert.equal((html.match(/Louise(&#39;|')s report/g) ?? []).length, 1)
  const text = renderDigestText(
    snapshot({
      labour: {
        ...base.labour,
        perVenue: base.labour.perVenue.map((v) => (v.venue === "Burleigh" ? { ...v, reportedPct: 43.9 } : v)),
      },
    }),
    narrative
  )
  assert.ok(text.includes("Burleigh, overall 45.0% (ex admin 41.2%) (Louise's report 43.9%)"))
})

// ------------------------------------------ invoice COGS fallback (16 Oct 2026)
// When Louise's COGS sheet for the week is missing the aggregator builds two
// provisional rows from supplier invoices: no food/non-food split, a caveat
// in the note, and the footer must flag the whole labour/COGS block.

test("invoice fallback: provisional COGS rows render with the caveat, blanks for non-food and category, and the footer says so", () => {
  const snap = snapshot({
    labourWeekStart: "2026-10-07",
    labourWeekEnd: "2026-10-13",
    cogs: {
      weekStartWed: "2026-10-07",
      source: "invoices",
      perVenue: [
        {
          venue: "Burleigh",
          revenueExGst: 117948.37,
          totalCogs: 26656.33,
          cogsPct: 22.6,
          targetPct: 28,
          delta: 22.6 - 28,
          biggestCategory: null,
          nonFoodFoh: null,
          note: "Provisional: supplier invoices received at accounts@ so far, ex GST, before late invoices; $1,204 of invoices have no venue yet and are left out. Louise's Xero COGS replaces this once her COGS sheet for the week is uploaded.",
        },
        {
          venue: "Beach House + Tea Garden",
          revenueExGst: 111062.96,
          totalCogs: 28432.12,
          cogsPct: 25.6,
          targetPct: 29,
          delta: 25.6 - 29,
          biggestCategory: null,
          nonFoodFoh: null,
          note: "Same basis. Revenue is POS plus Uber Eats, ex GST.",
        },
      ],
    },
  })
  const html = renderDigestHtml(snap, narrative)
  assert.ok(html.includes("22.60%"))
  assert.ok(html.includes("25.60%"))
  assert.ok(html.includes("-5.40%"), "under target reads as a negative delta pill")
  assert.ok(html.includes("-3.40%"))
  assert.ok(html.includes("$1,204 of invoices have no venue yet and are left out"))
  assert.ok(html.includes("Revenue is POS plus Uber Eats, ex GST."))
  assert.ok(html.includes(">24.1%<"), "COGS tile averages the two provisional rows")
  assert.ok(html.includes("Labour &amp; COGS reflect Wed 2026-10-07 → Tue 2026-10-13. Some figures are provisional, as marked in their sections."))
  assert.ok(!/NaN|Infinity|undefined/.test(html))
  const text = renderDigestText(snap, narrative)
  assert.match(text, /Burleigh\s+22\.6%\s+target 28\.0%\s+non-food —/)
  assert.match(text, /Beach House \+ Tea Garden 25\.6%\s+target 29\.0%\s+non-food —/)
})

test("report-sourced labour and COGS carry no provisional wording anywhere", () => {
  const base = snapshot()
  const html = renderDigestHtml(
    snapshot({ labour: { ...base.labour, source: "report" }, cogs: { ...base.cogs, source: "report" } }),
    narrative
  )
  assert.ok(!/[Pp]rovisional/.test(html))
  assert.ok(html.includes("Labour &amp; COGS reflect Wed 2026-09-16 → Tue 2026-09-22."))
  // Stored digests from before the source field existed behave the same.
  const legacy = renderDigestHtml(snapshot(), narrative)
  assert.ok(!/[Pp]rovisional/.test(legacy))
})

test("labour from her report but COGS from invoices still flags the footer as provisional", () => {
  const base = snapshot()
  const html = renderDigestHtml(
    snapshot({ labour: { ...base.labour, source: "report" }, cogs: { ...base.cogs, source: "invoices" } }),
    narrative
  )
  assert.ok(html.includes("Some figures are provisional, as marked in their sections."))
  assert.ok(!html.includes("Provisional 45.00%"), "the wage rows themselves stay as reported")
})

test("nothing for the week at all: wages section explains both sources are missing and the footer says not yet uploaded", () => {
  const nothing = snapshot({
    labourWeekStart: null,
    labourWeekEnd: null,
    labour: { weekStartWed: null, source: null, perVenue: [] },
    cogs: { weekStartWed: null, source: null, perVenue: [] },
  })
  const html = renderDigestHtml(nothing, narrative)
  assert.ok(html.includes("No labour figures for this week yet."))
  assert.ok(html.includes("No posted Xero pay run was found for it."))
  assert.ok(html.includes("Labour &amp; COGS not yet uploaded for this week."))
  assert.ok(!/provisional, as marked/.test(html))
  assert.ok(!/NaN|Infinity|undefined/.test(html))
  const text = renderDigestText(nothing, narrative)
  assert.ok(text.includes("WAGES vs TARGET\n\nCOGS\n\n"), "no venue lines under either heading")
})

test("pay run posted but no POS revenue on file yet: dollars shown, no percentage, no division by zero", () => {
  const labour: WeeklyDigestSnapshot["labour"] = {
    weekStartWed: "2026-10-07",
    source: "payrun",
    perVenue: [
      { venue: "Burleigh", revenueExGst: null, grossWages: 45686.46, overallPct: null, reportedPct: null, exAdminPct: null, departmentGroups: [], provisional: true },
    ],
  }
  const html = renderDigestHtml(snapshot({ labour }), narrative)
  assert.ok(html.includes("$45,686 posted pay run incl super, no revenue on file for the week yet"))
  assert.ok(!html.includes("Provisional —"))
  assert.ok(!/NaN|Infinity|undefined/.test(html))
  const text = renderDigestText(snapshot({ labour }), narrative)
  assert.ok(text.includes("Burleigh, provisional (posted pay run) n/a"), "placeholder, never an em dash")
})

test("Louise's headline is not repeated when it matches ours to within half a basis point, or is unknown", () => {
  const base = snapshot()
  const nearlySame = snapshot({
    labour: {
      ...base.labour,
      perVenue: base.labour.perVenue.map((v) => ({ ...v, reportedPct: v.overallPct != null ? v.overallPct + 0.004 : null })),
    },
  })
  assert.ok(!/Louise(&#39;|')s report/.test(renderDigestHtml(nearlySame, narrative)))
  assert.ok(!renderDigestText(nearlySame, narrative).includes("Louise's report"))
  // Just over the line it shows, with her number not ours.
  const over = snapshot({
    labour: {
      ...base.labour,
      perVenue: base.labour.perVenue.map((v) => (v.venue === "Burleigh" ? { ...v, reportedPct: 45.006 } : v)),
    },
  })
  assert.match(renderDigestHtml(over, narrative), /Louise(&#39;|')s report 45\.01%/)
})

test("live spend: Remaining is the /spend headline after the usual deliveries, negatives read -$, old figure second", () => {
  const html = renderDigestHtml(snapshot(), narrative)
  assert.match(html, /-\$700<div[^>]*>after about \$11,500 of usual deliveries still to come, \$10,800 before them<\/div>/)
  assert.doesNotMatch(html, /\$-700/)
  // the overdue invoices are named under the spend, and only where there are some
  assert.match(html, /\+ about \$400 overdue invoices \(Pixel Bread Thu and Fri\)/)
  assert.equal(html.match(/overdue invoices/g)?.length, 1)
  // no budget: no headline, no still-to-come line under the dash
  assert.doesNotMatch(html, /\$7,500 of usual deliveries/)
})

test("live spend: half dollars round away from zero like the Sunday email, so the 18 Oct -$4,319.50 reads -$4,320", () => {
  const base = snapshot()
  const b0 = base.spendPacing!.buckets[0]
  const html = renderDigestHtml(
    snapshot({ spendPacing: { ...base.spendPacing!, buckets: [{ ...b0, remaining: -4319.5, remainingBeforeStillToCome: 4376.5, usualStillToCome: 8696 }] } }),
    narrative
  )
  assert.match(html, /-\$4,320<div[^>]*>after about \$8,696 of usual deliveries still to come, \$4,377 before them<\/div>/)
  assert.doesNotMatch(html, /\$4,319/)
})

test("live spend: stock bought ahead shows the invoices and the one line under spent to date", () => {
  const base = snapshot()
  const b0 = base.spendPacing!.buckets[0]
  const html = renderDigestHtml(
    snapshot({
      spendPacing: {
        ...base.spendPacing!,
        buckets: [{ ...b0, spentToDate: 12000, estimatedSpentToDate: 7000, estimatedUninvoiced: 0, stockNotes: ["Includes $5,000 of Parallel Roasters bought ahead, spread over the next 2 weeks"] }],
      },
    }),
    narrative
  )
  assert.match(html, /\$7,000<div[^>]*>\$12,000 invoiced<\/div><div[^>]*>Includes \$5,000 of Parallel Roasters bought ahead, spread over the next 2 weeks<\/div>/)
})

test("live spend: a digest stored before 23 Oct (no still-to-come fields) still renders its % of cap, no undefined or NaN", () => {
  const base = snapshot()
  const { usualStillToCome: _u, remainingBeforeStillToCome: _r, overdueGap: _g, overdueGapLabel: _l, ...old } = base.spendPacing!.buckets[0]
  const stored = { ...old, remaining: 11200 } as unknown as (typeof base.spendPacing)["buckets"][number]
  const html = renderDigestHtml(snapshot({ spendPacing: { ...base.spendPacing!, buckets: [stored] } }), narrative)
  assert.match(html, /\$11,200<div[^>]*>67% of cap<\/div>/)
  assert.doesNotMatch(html, /undefined|NaN/)
})

// ------------------------------------- wages from the Xero pay runs (11 Nov 2026)
// From w/e Tue 10 Nov 2026 the wage block reads the Thursday venue cards'
// figures (three lines, departments) and notes on the pay runs' state.
// Made-up numbers: the repo is public.

const payweekLabour: WeeklyDigestSnapshot["labour"] = {
  weekStartWed: "2026-11-04",
  source: "payweek",
  notes: ["Ties to the posted Xero pay runs to the cent (Tarte Bakery and Tarte Currumbin)."],
  perVenue: [
    {
      venue: "Burleigh",
      revenueExGst: 100000,
      grossWages: 30100,
      overallPct: 30.1,
      reportedPct: null,
      exAdminPct: 28.5,
      exAdminLeavePct: 26.5,
      fromDraft: false,
      departmentGroups: [
        { label: "Chefs + KP", dollars: 11000, pct: 11, target: { min: 11.5, max: 12 }, status: "ok" },
        { label: "FOH + Barista", dollars: 15000, pct: 15, target: { min: 20.5, max: 21 }, status: "ok" },
        { label: "Pastry", dollars: 2500, pct: 2.5, target: { min: 4.75, max: 5.25 }, status: "ok" },
        { label: "Admin", dollars: 1600, pct: 1.6, target: null, status: "no-target" },
      ],
    },
    {
      venue: "Tea Garden",
      revenueExGst: 4000,
      grossWages: 1500,
      overallPct: 37.5,
      reportedPct: null,
      exAdminPct: 37.5,
      exAdminLeavePct: 30,
      fromDraft: true,
      departmentGroups: [{ label: "FOH (incl. Barista)", dollars: 1500, pct: 37.5, target: null, status: "no-target" }],
    },
  ],
}

test("pay-run weeks: three wage lines per venue, the run-state notes, the method line, no Louise and no provisional wording", () => {
  const html = renderDigestHtml(snapshot({ labourWeekStart: "2026-11-04", labourWeekEnd: "2026-11-10", labour: payweekLabour }), narrative)
  assert.ok(html.includes("Total 30.10% · ex admin 28.50% · ex admin and leave 26.50% · $30,100 wages on $100,000 revenue"))
  assert.ok(html.includes("Total 37.50% · ex admin 37.50% · ex admin and leave 30.00% · $1,500 wages on $4,000 revenue · from the draft pay run, not posted yet"))
  assert.ok(html.includes("Ties to the posted Xero pay runs to the cent (Tarte Bakery and Tarte Currumbin)."))
  assert.ok(html.includes("the same figures as the Thursday venue cards"))
  assert.ok(html.includes(">Admin<"))
  assert.ok(!/Louise/.test(html))
  assert.ok(!/[Pp]rovisional/.test(html))
  assert.ok(!html.includes("50% of Tea Garden revenue"), "the cards measure Beach House pastry on Beach House revenue")
  const wages = html.slice(html.indexOf("Wages vs target"), html.indexOf(">COGS<"))
  assert.ok(wages.length > 0)
  assert.ok(!wages.includes("\u2014"), "no em dash anywhere in the wage block")
  const text = renderDigestText(snapshot({ labour: payweekLabour }), narrative)
  assert.ok(text.includes("  Burleigh, total 30.1% (ex admin 28.5%, ex admin and leave 26.5%)\n"))
  assert.ok(text.includes("  Tea Garden, total 37.5% (ex admin 37.5%, ex admin and leave 30.0%), from the draft pay run"))
  assert.ok(text.includes("    Admin "))
  assert.ok(text.includes("  Ties to the posted Xero pay runs to the cent"))
})

test("pay-run weeks with nothing posted: the wage block names the companies and never shows another week", () => {
  const labour: WeeklyDigestSnapshot["labour"] = {
    weekStartWed: null,
    source: null,
    perVenue: [],
    notes: ["No posted Xero pay run for w/e Tue 10 Nov yet: Tarte Bakery and Tarte Currumbin."],
  }
  const html = renderDigestHtml(snapshot({ labourWeekStart: null, labourWeekEnd: null, labour }), narrative)
  assert.ok(html.includes("No labour figures for this week yet. No posted Xero pay run for w/e Tue 10 Nov yet: Tarte Bakery and Tarte Currumbin."))
  assert.ok(!html.includes("No posted Xero pay run was found for it."))
  const text = renderDigestText(snapshot({ labour }), narrative)
  assert.ok(text.includes("WAGES vs TARGET\n  No posted Xero pay run for w/e Tue 10 Nov yet"))
})

test("pay runs posted but the cards not in yet: provisional per company, with the reason under it", () => {
  const labour: WeeklyDigestSnapshot["labour"] = {
    weekStartWed: "2026-11-04",
    source: "payrun",
    notes: ["The venue and department split comes from the Thursday venue cards, which have not run for this week yet."],
    perVenue: [
      { venue: "Burleigh", revenueExGst: 100000, grossWages: 30000, overallPct: 30, reportedPct: null, exAdminPct: null, departmentGroups: [], provisional: true },
    ],
  }
  const html = renderDigestHtml(snapshot({ labour }), narrative)
  assert.ok(html.includes("Provisional 30.00% · $30,000 posted pay run incl super"))
  assert.ok(html.includes("which have not run for this week yet."))
  assert.ok(!/Louise/.test(html))
})

// ------------------------------------------------- bought from dearer supplier

const DEARER = {
  rows: [
    { item: "Chicken breast", venue: "Burleigh", boughtFrom: "Marrow Meats", cheaperFrom: "Son Of A Bunn", paid: 12.5, cheaper: 11, unit: "kg", pct: 13.6, extraWeek: 81, formSaysElsewhere: false },
    { item: "Ghee", venue: "Burleigh", boughtFrom: "Bidfood", cheaperFrom: "The Provedores", paid: 0.01558, cheaper: 0.01495, unit: "g", pct: 4.2, extraWeek: 6.3, formSaysElsewhere: true },
  ],
  weekTotal: 301.11,
  windowTotal: 2149.28,
  yearRate: 13970,
  byVenueWeek: [{ venue: "Burleigh", dollars: 232.22 }, { venue: "Beach House", dollars: 68.89 }],
}

test("dearer supplier: summary, venues, rows and the order-form mark, in HTML and text", () => {
  const base = snapshot()
  const s = snapshot({ priceSpikes: { ...base.priceSpikes, dearer: DEARER } })
  const html = renderDigestHtml(s, narrative)
  assert.ok(html.includes("Bought from the dearer supplier"))
  assert.ok(html.includes("$301 extra this week (Burleigh $232, Beach House $69)"))
  assert.ok(html.includes("$2,149 over 8 weeks, about $13,970 a year"))
  assert.ok(html.includes("Marrow Meats") && html.includes("$12.50/kg") && html.includes("+$81"))
  assert.ok(html.includes("$15.58/kg"), "per-g ghee prints per kg")
  assert.equal((html.match(/\(order form\)/g) ?? []).length, 1)
  const text = renderDigestText(s, narrative)
  assert.ok(text.includes("Bought from the dearer supplier: $301 extra this week (Burleigh $232, Beach House $69); $2,149 over 8 weeks, about $13,970 a year"))
  assert.ok(text.includes("Ghee (Burleigh): Bidfood $15.58/kg, The Provedores $14.95/kg (order form), +$6"))
})

test("dearer supplier: nothing to show renders nothing; no open alerts still shows the block", () => {
  const base = snapshot()
  const none = renderDigestHtml(snapshot({ priceSpikes: { ...base.priceSpikes, dearer: { ...DEARER, rows: [], weekTotal: 0, windowTotal: 0, yearRate: 0, byVenueWeek: [] } } }), narrative)
  assert.ok(!none.includes("Bought from the dearer supplier"))
  const quiet = renderDigestHtml(snapshot({ priceSpikes: { count: 0, produce: [], stable: [], produceTotal: 0, stableTotal: 0, dearer: DEARER } }), narrative)
  assert.ok(quiet.includes("No open price alerts.") && quiet.includes("Bought from the dearer supplier"))
  const quietText = renderDigestText(snapshot({ priceSpikes: { count: 0, produce: [], stable: [], produceTotal: 0, stableTotal: 0, dearer: DEARER } }), narrative)
  assert.equal((quietText.match(/SUPPLIER PRICE CHANGES/g) ?? []).length, 1)
})

test("dearer supplier: an older snapshot with no dearer key renders as before", () => {
  const base = snapshot()
  const ps = { ...base.priceSpikes } as Record<string, unknown>
  delete ps.dearer
  const old = snapshot({ priceSpikes: ps as unknown as WeeklyDigestSnapshot["priceSpikes"] })
  const html = renderDigestHtml(old, narrative)
  assert.ok(html.includes("</html>"), "renders the whole email")
  assert.ok(!html.includes("Bought from the dearer supplier"))
  assert.ok(!renderDigestText(old, narrative).includes("Bought from the dearer supplier"))
  // Nothing this week but some in the 8 weeks: the block still shows the 8-week rate.
  const quietWeek = renderDigestHtml(snapshot({ priceSpikes: { ...base.priceSpikes, dearer: { rows: [], weekTotal: 0, windowTotal: 120, yearRate: 780, byVenueWeek: [] } } }), narrative)
  assert.ok(quietWeek.includes("$0 extra this week · $120 over 8 weeks, about $780 a year"))
})
