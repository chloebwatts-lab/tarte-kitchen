import { test } from "node:test"
import assert from "node:assert/strict"
import { MAX_SPREAD_WEEKS, stillToComeLessStock, stockLedger, stockNotes, type StockLine } from "./bought-ahead"
import { bucketStockLedgers, bucketStockLines, buildSpendSnapshot, STOCK_HISTORY_WEEKS, type SpendSnapshotRows, type StockInvoiceRow } from "./snapshot"
import { checkBucket, checkSpendSnapshot } from "./guards"
import { STILL_TO_COME_MIN_ROW, TRADING_DAY_NAMES, type StillToCome } from "./still-to-come"

const near = (a: number, b: number, msg?: string) => assert.ok(Math.abs(a - b) < 1e-6, `${msg ?? ""} ${a} vs ${b}`)
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

// Parallel Roasters, ex GST, the 8 weeks before Christmas week 2026 and the
// holiday order invoiced Wed 23 Dec (live invoices, rounded to the dollar).
const BURLEIGH_PARALLEL = [2776, 2776, 2864, 2864, 3193, 2864, 2845, 2645, 7802]
const CURRUMBIN_PARALLEL = [1718, 1339, 2056, 2167, 3168, 2258, 1595, 1603, 6988]

test("27 Dec 2026: Parallel's holiday order counts its usual week, the rest is carried", () => {
  const b = stockLedger(BURLEIGH_PARALLEL, 8)
  const w = b[8]
  near(w.usual!, 2853.375)
  near(w.counted, 2853.375)
  near(w.boughtAhead, 7802 - 2853.375)
  near(w.carried, 4948.625)
  assert.equal(w.weeks, 2)
  assert.equal(w.stockWeek, 8)
  // the weeks before are as invoiced
  for (const x of b.slice(0, 8)) assert.equal(x.counted, x.raw)

  const c = stockLedger(CURRUMBIN_PARALLEL, 8)[8]
  near(c.usual!, 1988)
  near(c.boughtAhead, 5000)
  assert.equal(c.weeks, 3)
})

test("the quiet weeks after count the usual from stock, and every dollar counts once", () => {
  const b = stockLedger([...BURLEIGH_PARALLEL, 0, 0, 0], 8)
  // next week: the usual of the 8 weeks as counted (the spike counted as its usual)
  near(b[9].usual!, (2776 + 2864 + 2864 + 3193 + 2864 + 2845 + 2645 + 2853.375) / 8)
  near(b[9].fromStock, b[9].usual!)
  near(b[9].counted, b[9].usual!)
  // the week after: what is left
  near(b[10].fromStock, 4948.625 - b[9].fromStock)
  assert.equal(b[10].carried, 0)
  // then nothing carried: an empty week reads empty
  assert.equal(b[11].counted, 0)
  near(sum(b.map((x) => x.counted)), sum(b.map((x) => x.raw)))
})

test("a supplier that delivers again early is never counted twice: the stock only tops up to the usual", () => {
  const b = stockLedger([...BURLEIGH_PARALLEL, 2000, 3500], 8)
  near(b[9].fromStock, b[9].usual! - 2000)
  near(b[9].counted, b[9].usual!)
  // over the usual: no top-up, the stock stays carried
  assert.equal(b[10].fromStock, 0)
  assert.equal(b[10].counted, 3500)
  near(b[10].carried, 4948.625 - b[9].fromStock)
})

test("stock still carried six weeks on counts that week, so it is counted within six weeks", () => {
  const b = stockLedger([...BURLEIGH_PARALLEL, 3000, 3000, 3000, 3000, 3000, 3000, 3000], 8)
  for (const x of b.slice(9, 14)) assert.equal(x.fromStock, 0)
  near(b[14].fromStock, 4948.625)
  assert.equal(b[14].carried, 0)
  assert.equal(b[15].counted, 3000)
  near(sum(b.map((x) => x.counted)), sum(b.map((x) => x.raw)))
})

test("not a stock-up: under 1.75 times, under $1,000 over, not a weekly supplier, before the rule starts, or fresh food", () => {
  const none = (raw: number[], first = 8, keeps = true) => assert.ok(stockLedger(raw, first, keeps).every((w) => w.boughtAhead === 0 && w.counted === w.raw))
  none([...Array(8).fill(2000), 3400]) // 1.7 times
  none([...Array(8).fill(500), 1400]) // 2.8 times but $900 over
  none([2800, 0, 2800, 0, 2800, 0, 2800, 2800, 9000]) // bought in 5 of 8 weeks
  none(BURLEIGH_PARALLEL, 9) // the week is before the first stock-up week
  none(BURLEIGH_PARALLEL, 8, false) // eggs, meat, bread, produce: a busy week
  none(BURLEIGH_PARALLEL.slice(1), 7) // fewer than 8 weeks to judge against
  // just over both lines
  assert.equal(stockLedger([...Array(8).fill(500), 1500], 8)[8].boughtAhead, 1000)
})

const line = (over: Partial<StockLine>): StockLine => ({
  supplier: "Parallel Roasters",
  boughtAhead: 0,
  fromStock: 0,
  weeks: 0,
  carried: 0,
  usual: 2800,
  invoiced: 0,
  stockWeekStartWed: "2026-12-23",
  coversWeek: true,
  ...over,
})

test("still to come less the stock: covered, nothing to come; running out, the top-up comes off the earliest days", () => {
  const stc = {
    total: 3180,
    rows: [
      { supplier: "Bidfood", amount: 1500, days: ["Tue"], byDay: [0, 0, 0, 0, 0, 0, 1500] },
      { supplier: "Parallel Roasters", amount: 1680, days: ["Sun", "Tue"], byDay: [0, 0, 0, 0, 500, 0, 1180] },
    ],
  }
  assert.deepEqual(stillToComeLessStock(stc, [line({ fromStock: 2800 })]), { total: 1500, rows: [stc.rows[0]] })
  const short = stillToComeLessStock(stc, [line({ usual: 1500, fromStock: 1000, coversWeek: false })])
  assert.deepEqual(short.rows[1], { supplier: "Parallel Roasters", amount: 680, days: ["Tue"], byDay: [0, 0, 0, 0, 0, 0, 680] })
  assert.equal(short.total, 2180)
  assert.equal(stillToComeLessStock(stc, []), stc)
})

test("the one line every page and email shows, plain words", () => {
  assert.deepEqual(
    stockNotes([
      line({ boughtAhead: 4948.45, weeks: 2 }),
      line({ supplier: "Fermex", boughtAhead: 1200, weeks: 1 }),
      line({ fromStock: 2862.99 }),
    ]),
    [
      "Includes $4,948 of Parallel Roasters bought ahead, spread over the next 2 weeks",
      "Includes $1,200 of Fermex bought ahead, spread over the next week",
      "Plus $2,863 of Parallel Roasters bought ahead in the week of 23 Dec",
    ]
  )
  for (const s of stockNotes([line({ boughtAhead: 5000, weeks: 3, fromStock: 10 })])) assert.ok(!/[\u2013\u2014]/.test(s))
})

// ---------------------------------------------------------------------------
// End to end through the code that ships, on the Christmas week fixture of
// holidays.test.ts (every history week the same, $35,000 of takings a week)
// with Parallel Roasters added: $1,400 Wednesday and $1,400 Monday, both
// invoiced on the Monday (its invoices land after the weekend). Christmas
// week: one $7,800 order invoiced Wednesday morning.

const WED = 0, THU = 1, FRI = 2, SAT = 3, SUN = 4, MON = 5, TUE = 6
const DAY = 24 * 60 * 60 * 1000
const H = 60 * 60 * 1000
const WEEK_START = Date.UTC(2026, 11, 23)
const at = (w: number, day: number, hour: number) => new Date(WEEK_START - w * 7 * DAY + day * DAY + hour * H - 10 * H)
const dateOf = (w: number, day: number) => new Date(WEEK_START - w * 7 * DAY + day * DAY)
const ymd = (w: number, day: number) => dateOf(w, day).toISOString().slice(0, 10)

type Inv = SpendSnapshotRows["invoiceHistory"][number]
const inv = (supplierName: string, w: number, day: number, amount: number, created: Date): Inv => ({
  supplierName, invoiceDate: dateOf(w, day), createdAt: created, venue: "BURLEIGH", subtotal: amount, total: amount * 1.1, gst: amount * 0.1,
})

const parallel = (w: number): Inv[] => [inv("Parallel Roasters", w, WED, 1400, at(w, MON, 12)), inv("Parallel Roasters", w, MON, 1400, at(w, MON, 12))]

function usualWeek(w: number): Inv[] {
  return [
    inv("Bidfood", w, WED, 1000, at(w, WED, 8)),
    inv("Bidfood", w, FRI, 2000, at(w, SUN, 12)),
    inv("Bidfood", w, MON, 1800, at(w, MON, 8)),
    inv("Gold Coast Eggs", w, SAT, 800, at(w, MON, 12)),
    inv("Gold Coast Eggs", w, MON, 700, at(w, MON, 12)),
    inv("The Provedores", w, THU, 500, at(w, THU, 10)),
    ...[WED, THU, FRI, SAT, SUN, MON, TUE].map((d) => inv("Pixel Bread", w, d, 300, at(w, d, 18))),
    ...parallel(w),
  ]
}

const CHRISTMAS_WEEK: Inv[] = [
  inv("Bidfood", 0, WED, 1000, at(0, WED, 8)),
  inv("Pixel Bread", 0, WED, 300, at(0, WED, 18)),
  inv("Bidfood", 0, THU, 3000, at(0, THU, 8)),
  inv("Gold Coast Eggs", 0, THU, 800, at(0, THU, 12)),
  inv("The Provedores", 0, THU, 500, at(0, THU, 10)),
  inv("Parallel Roasters", 0, WED, 7800, at(0, WED, 10)),
]

function christmasRows(now: Date): SpendSnapshotRows {
  const weeks = [1, 2, 3, 4, 5, 6, 7, 8]
  return {
    invoices: CHRISTMAS_WEEK.filter((i) => i.createdAt <= now),
    forecasts: [{ venue: "BURLEIGH", amount: 42000 }],
    targets: [{ venue: "BURLEIGH", targetPct: 25 }],
    cogsSupplierHistory: [],
    unassignedRaw: [],
    latestInvoiceByAlias: [],
    salesSummaries: [[WED, 5000], [THU, 4000], [FRI, 35], [SAT, 7965]].map(([d, amt]) => ({ date: dateOf(0, d), venue: "BURLEIGH" as const, totalRevenueExGst: amt, source: "EMAIL" as const })),
    salesHistory: weeks.flatMap((w) => [WED, THU, FRI, SAT, SUN, MON, TUE].map((d) => ({ date: dateOf(w, d), venue: "BURLEIGH" as const, totalRevenueExGst: 5000 }))),
    invoiceHistory: weeks.flatMap(usualWeek),
    uber: [{ date: ymd(0, SAT), venue: "BURLEIGH", salesIncGst: 1100 }],
    events: [{ date: ymd(0, THU), venue: "BURLEIGH", exGst: 2000 }],
    rosterDays: [5000, 6000, 0, 9000, 8000, 7000, 7000].map((amount, d) => ({ date: ymd(0, d), venue: "BURLEIGH" as const, amount })),
  }
}

const burleigh = (rows: SpendSnapshotRows, now: Date, boughtAheadFrom?: string) => {
  const snap = buildSpendSnapshot(rows, now, boughtAheadFrom ? { boughtAheadFrom } : {})
  assert.deepEqual(checkSpendSnapshot(snap), [])
  return snap.buckets.find((b) => b.bucket === "BURLEIGH")!
}

test("27 Dec 2026, Sunday 5pm: the holiday coffee counts its usual week, and adds nothing to the gross-up or still to come", () => {
  const now = at(0, SUN, 17)
  const b = burleigh(christmasRows(now), now)
  // invoices in hand are as invoiced
  assert.equal(b.spentToDate, 13400)
  // $7,800 against a usual $2,800: $5,000 bought ahead, two weeks of it
  assert.equal(b.boughtAhead, 5000)
  assert.equal(b.fromStock, 0)
  assert.deepEqual(b.stockNotes, ["Includes $5,000 of Parallel Roasters bought ahead, spread over the next 2 weeks"])
  // Parallel's invoices land after the weekend, so the gross-up would have
  // read its $7,800 as most of a week still arriving. Left out, nothing is
  // added (the rest of Wednesday and Thursday is all in, as without it).
  assert.equal(b.estimatedUninvoiced, 0)
  assert.equal(b.estimatedSpentToDate, 8400)
  // Its Monday (on Tuesday for the holiday) is not still to come: the stock covers it
  assert.deepEqual(
    b.stillToCome.map((r) => [r.supplier, r.amount]),
    [["Bidfood", 2160], ["Pixel Bread", 1080], ["Gold Coast Eggs", 840]]
  )
  assert.equal(b.overdueGap, 360)
  assert.equal(b.projectedEndOfWeek, 12840)

  // Before the rule: the spike counted in full, grossed up, and Parallel's
  // usual Monday still to come on top
  const raw = burleigh(christmasRows(now), now, "2099-01-07")
  assert.equal(raw.spentToDate, 13400)
  assert.ok(raw.estimatedUninvoiced > 0)
  assert.equal(raw.stillToCome.find((r) => r.supplier === "Parallel Roasters")?.amount, 1680)
  assert.ok(raw.projectedEndOfWeek >= b.projectedEndOfWeek + 5000 + 1680)
})

test("the week after, Sunday 3 Jan 2027: no Parallel invoice, its usual counts from the stock", () => {
  const now = at(-1, SUN, 17)
  const weeks = [1, 2, 3, 4, 5, 6, 7]
  const thisWeek: Inv[] = [
    inv("Bidfood", -1, WED, 1000, at(-1, WED, 8)),
    inv("The Provedores", -1, THU, 500, at(-1, THU, 10)),
    ...[WED, THU, SAT, SUN].map((d) => inv("Pixel Bread", -1, d, 300, at(-1, d, 18))),
  ]
  const rows: SpendSnapshotRows = {
    ...christmasRows(now),
    invoices: thisWeek,
    forecasts: [{ venue: "BURLEIGH", amount: 35000 }],
    salesSummaries: [WED, THU, FRI, SAT].map((d) => ({ date: dateOf(-1, d), venue: "BURLEIGH" as const, totalRevenueExGst: 5000, source: "EMAIL" as const })),
    salesHistory: [0, ...weeks].flatMap((w) => [WED, THU, FRI, SAT, SUN, MON, TUE].map((d) => ({ date: dateOf(w, d), venue: "BURLEIGH" as const, totalRevenueExGst: 5000 }))),
    // Christmas week is now history; the week it is judged against is the 9th back
    invoiceHistory: [...CHRISTMAS_WEEK, ...weeks.flatMap(usualWeek)],
    olderInvoiceHistory: [8, 9, 10, 11, 12, 13, 14, 15].flatMap(parallel),
    uber: [],
    events: [],
    rosterDays: [],
  }
  const b = burleigh(rows, now)
  // the usual is the 8 weeks as counted: Christmas week at its usual $2,800, not $7,800
  assert.deepEqual(b.stock?.map((l) => [l.supplier, l.usual, l.fromStock, l.carried, l.coversWeek]), [["Parallel Roasters", 2800, 2800, 2200, true]])
  assert.equal(b.boughtAhead, 0)
  assert.equal(b.fromStock, 2800)
  assert.deepEqual(b.stockNotes, ["Plus $2,800 of Parallel Roasters bought ahead in the week of 23 Dec"])
  assert.equal(b.estimatedSpentToDate, b.spentToDate + b.estimatedUninvoiced + 2800)
  assert.equal(b.stillToCome.find((r) => r.supplier === "Parallel Roasters"), undefined)
  assert.equal(b.overdueGapRows.find((r) => r.supplier === "Parallel Roasters"), undefined)
})

// ---------------------------------------------------------------------------
// Test guard additions, 27 Dec 2026: credits, a second stock-up, shared
// invoices, the ledger window, still to come and the guard itself.

test("a credit note in the weeks after: the week still counts its usual, the credit uses the stock sooner, every dollar counts once", () => {
  const b = stockLedger([...BURLEIGH_PARALLEL, -500, 0, 0], 8)
  near(b[9].counted, b[9].usual!)
  near(b[9].fromStock, b[9].usual! + 500)
  near(b[10].fromStock, 4948.625 - b[9].fromStock)
  assert.equal(b[10].carried, 0)
  assert.equal(b[11].counted, 0)
  near(sum(b.map((x) => x.counted)), sum(b.map((x) => x.raw)))
  // a credit inside the stock-up week itself: only what is left over the usual is carried
  const c = stockLedger([...BURLEIGH_PARALLEL.slice(0, 8), 7802 - 300], 8)
  near(c[8].boughtAhead, 7502 - 2853.375)
  near(c[8].counted, 2853.375)
})

test("a second stock-up while stock is still carried: both are carried, the six weeks restart, every dollar counts once", () => {
  const raw = [...BURLEIGH_PARALLEL, 0, 9000, ...Array(8).fill(0)]
  const b = stockLedger(raw, 8)
  near(b[9].fromStock, b[9].usual!)
  near(b[10].boughtAhead, 9000 - b[10].usual!)
  near(b[10].counted, b[10].usual!)
  assert.equal(b[10].fromStock, 0)
  near(b[10].carried, b[9].carried + b[10].boughtAhead)
  assert.equal(b[10].stockWeek, 10)
  assert.equal(b[11].stockWeek, 10)
  // with nothing else bought, each week after reads its usual until the stock is gone
  for (const w of b.slice(11)) assert.ok(w.counted <= w.usual! + 1e-6 && w.counted >= 0)
  // all of it counted within six weeks of the second stock-up
  assert.equal(b[10 + MAX_SPREAD_WEEKS].carried, 0)
  near(sum(b.map((x) => x.counted)), sum(raw))
})

test("nasty input: nothing, a missing amount, an empty history, a zero usual", () => {
  assert.deepEqual(stockLedger([], 0), [])
  const n = stockLedger([...Array(8).fill(2800), NaN], 8)
  assert.equal(n[8].raw, 0)
  assert.equal(n[8].counted, 0)
  assert.ok(stockLedger([...Array(8).fill(0), 5000], 8).every((w) => w.boughtAhead === 0 && w.counted === w.raw))
  // credits only: the usual is below zero, never a stock-up
  assert.ok(stockLedger([...Array(8).fill(-200), 5000], 8).every((w) => w.boughtAhead === 0 && w.counted === w.raw))
})

const XMAS = Date.UTC(2026, 11, 23)
const WEEK = 7 * 24 * 60 * 60 * 1000
const stockRow = (supplierName: string, ms: number, venue: StockInvoiceRow["venue"], amount: number): StockInvoiceRow => ({
  supplierName, invoiceDate: new Date(ms), venue, subtotal: amount, total: amount * 1.1, gst: amount * 0.1,
})

test("ledgers per venue: a shared invoice splits by sharedSplit, the week edges hold, other suppliers and rows are left out", () => {
  const start = new Date(XMAS)
  const day = 24 * 60 * 60 * 1000
  const rows: StockInvoiceRow[] = []
  // a weekly shared Parallel invoice every Tuesday (the last day of each week)
  for (let w = 1; w <= STOCK_HISTORY_WEEKS; w++) rows.push(stockRow("Parallel Roasters", XMAS - w * WEEK + 6 * day, "BOTH", 4000))
  // the holiday order, dated the Wednesday the week starts, name in capitals
  rows.push(stockRow("PARALLEL ROASTERS", XMAS, "BOTH", 14000))
  // left out: a fresh food supplier's big week, an unassigned invoice, next
  // week's invoice, one older than the ledger reads, and a row with no amount
  rows.push(stockRow("Bidfood", XMAS, "BURLEIGH", 50000))
  rows.push(stockRow("Parallel Roasters", XMAS + day, null, 99999))
  rows.push(stockRow("Parallel Roasters", XMAS + WEEK, "BURLEIGH", 99999))
  rows.push(stockRow("Parallel Roasters", XMAS - (STOCK_HISTORY_WEEKS + 1) * WEEK, "BURLEIGH", 99999))
  rows.push({ ...stockRow("Parallel Roasters", XMAS + day, "BURLEIGH", 0), subtotal: null, total: null })
  const led = bucketStockLedgers(rows, start)
  assert.deepEqual([...led.BURLEIGH.keys()], ["Parallel Roasters"])
  assert.deepEqual([...led.CURRUMBIN.keys()], ["Parallel Roasters"])
  for (const b of ["BURLEIGH", "CURRUMBIN"] as const) {
    const ledger = led[b].get("Parallel Roasters")!
    assert.equal(ledger.length, STOCK_HISTORY_WEEKS + 1)
    // the Tuesday before is last week; the Wednesday is this week
    assert.equal(ledger[STOCK_HISTORY_WEEKS - 1].raw, 2000)
    assert.equal(ledger[STOCK_HISTORY_WEEKS].raw, 7000)
    assert.deepEqual(bucketStockLines(led[b], start), [
      { supplier: "Parallel Roasters", boughtAhead: 5000, fromStock: 0, weeks: 3, carried: 5000, usual: 2000, invoiced: 7000, stockWeekStartWed: "2026-12-23", coversWeek: true },
    ])
  }
  // the two venues together: the order less the two usual weeks, no more and no less
  const both = [...bucketStockLines(led.BURLEIGH, start), ...bucketStockLines(led.CURRUMBIN, start)]
  assert.equal(sum(both.map((l) => l.boughtAhead)), 14000 - 4000)
  // before the rule starts nothing is a stock-up
  assert.equal(bucketStockLedgers(rows, start, "2026-12-30").BURLEIGH.size, 0)
})

test("9 to 14 weeks after a stock-up the 8 history weeks still read the spread figures, not the empty weeks after it", () => {
  // Parallel at Burleigh: $2,800 a week, $7,800 in Christmas week, nothing
  // the two weeks after (coffee from the stock), then $2,800 a week again
  const rows: StockInvoiceRow[] = []
  for (let w = -40; w <= 20; w++) {
    const amt = w < 0 ? 2800 : w === 0 ? 7800 : w <= 2 ? 0 : 2800
    if (amt) rows.push(stockRow("Parallel Roasters", XMAS + w * WEEK, "BURLEIGH", amt))
  }
  // Christmas week counts its usual, the week after the usual from stock,
  // the week after that the $2,200 left
  const counted = (week: number) => (week === 2 ? 2200 : 2800)
  for (let after = 1; after <= 14; after++) {
    const start = new Date(XMAS + after * WEEK)
    const ledger = bucketStockLedgers(rows, start).BURLEIGH.get("Parallel Roasters")
    assert.ok(ledger, `${after} weeks after: the stock-up is still in the ledger`)
    for (let k = 0; k < 8; k++) near(ledger[STOCK_HISTORY_WEEKS - 1 - k].counted, counted(after - 1 - k), `${after} weeks after, history week ${k}`)
  }
})

test("still to come less the stock: each row's days, byDay and amount agree, and the total is the rows", () => {
  const stc: StillToCome = {
    total: 3700,
    rows: [
      { supplier: "Bidfood", amount: 1500, days: ["Tue"], byDay: [0, 0, 0, 0, 0, 0, 1500] },
      { supplier: "Parallel Roasters", amount: 1680, days: ["Sun", "Mon", "Tue"], byDay: [0, 0, 0, 0, 500, 0.6, 1179.4] },
      { supplier: "Fermex", amount: 400, days: ["Thu"] },
      { supplier: "Joval Wines", amount: 120, days: ["Fri"], byDay: [0, 0, 120, 0, 0, 0, 0] },
    ],
  }
  const lines = [
    line({ usual: 1500, fromStock: 1000, coversWeek: false }),
    line({ supplier: "Fermex", usual: 400, fromStock: 150, coversWeek: false }),
    // a top-up that leaves under a dollar drops the row
    line({ supplier: "Joval Wines", usual: 120, fromStock: 119.5, coversWeek: false }),
    // on stock, its usual met, nothing still to come: nothing changes
    line({ supplier: "Moet Hennessy", usual: 300, fromStock: 300, coversWeek: false }),
  ]
  const out = stillToComeLessStock(stc, lines)
  assert.deepEqual(out.rows.map((r) => r.supplier), ["Bidfood", "Parallel Roasters", "Fermex"])
  near(out.total, sum(out.rows.map((r) => r.amount)))
  near(out.total, 1500 + 680 + 250)
  for (const r of out.rows) {
    assert.ok(r.amount >= STILL_TO_COME_MIN_ROW)
    if (!r.byDay) continue
    near(r.amount, sum(r.byDay), r.supplier)
    assert.deepEqual(r.days, TRADING_DAY_NAMES.filter((_, i) => r.byDay![i] >= STILL_TO_COME_MIN_ROW))
    assert.ok(r.byDay.every((v) => v >= 0))
  }
  // the earliest days go first: Sunday and the Monday cents, then Tuesday
  assert.deepEqual(out.rows[1].byDay, [0, 0, 0, 0, 0, 0, 680])
  assert.deepEqual(out.rows[1].days, ["Tue"])
  // no byDay (an older shape): the amount alone comes down
  assert.deepEqual(out.rows[2], { supplier: "Fermex", amount: 250, days: ["Thu"] })
})

test("guard: stock that does not add up, or covered stock still to come, is caught; older snapshots without it pass", () => {
  const now = at(0, SUN, 17)
  const snap = buildSpendSnapshot(christmasRows(now), now)
  const b = snap.buckets.find((x) => x.bucket === "BURLEIGH")!
  assert.deepEqual(checkBucket(b, snap.todayAest), [])
  // spent so far may sit under invoices in hand by the stock bought ahead
  assert.ok(b.estimatedSpentToDate < b.spentToDate)
  // the identity: used = invoiced + not invoiced yet - bought ahead + from stock
  near(b.estimatedSpentToDate, b.spentToDate + b.estimatedUninvoiced - b.boughtAhead! + b.fromStock!)

  const has = (over: Partial<typeof b>, re: RegExp) => assert.ok(checkBucket({ ...b, ...over }, snap.todayAest).some((m) => re.test(m)), String(re))
  has({ stock: b.stock!.map((l) => ({ ...l, boughtAhead: l.boughtAhead + 100 })) }, /stock rows do not add to boughtAhead/)
  has({ stock: [...b.stock!, line({ supplier: "Fermex", fromStock: 50, coversWeek: false })] }, /stock rows do not add to fromStock/)
  has({ stillToCome: [...b.stillToCome, { supplier: "Parallel Roasters", amount: 1, days: ["Tue"] }], usualStillToCome: b.usualStillToCome + 1 }, /Parallel Roasters is on stock and still to come/)
  has({ boughtAhead: -1 }, /boughtAhead is negative/)
  has({ fromStock: Number.NaN }, /not a finite number/)
  // the stock taken off twice reads as negative "not invoiced yet"
  has({ estimatedSpentToDate: b.estimatedSpentToDate - 5000, estimatedUninvoiced: b.estimatedUninvoiced - 5000 }, /is below invoices in hand/)

  // a snapshot stored before 27 Dec 2026, no stock fields: the old rules
  const { boughtAhead: _a, fromStock: _f, stock: _s, stockNotes: _n, ...old } = b
  const oldShape = { ...old, estimatedSpentToDate: b.spentToDate, estimatedUninvoiced: 0, leftToSpend: b.leftToSpend! - 5000, leftBeforeStillToCome: b.leftBeforeStillToCome! - 5000, projectedEndOfWeek: b.projectedEndOfWeek + 5000 }
  assert.deepEqual(checkBucket(oldShape, snap.todayAest), [])
})

test("Christmas week hour by hour, and the week after with a credit: every guard holds and the stock counts once", () => {
  for (let day = WED; day <= TUE; day++)
    for (const hour of [0, 6, 9, 12, 15, 18, 21]) {
      const now = at(0, day, hour)
      const b = burleigh(christmasRows(now), now)
      near(b.estimatedSpentToDate, b.spentToDate + b.estimatedUninvoiced - (b.boughtAhead ?? 0) + (b.fromStock ?? 0), `day ${day} ${hour}h`)
      if ((b.boughtAhead ?? 0) > 0) {
        assert.equal(b.stillToCome.find((r) => r.supplier === "Parallel Roasters"), undefined)
        assert.equal(b.overdueGapRows.find((r) => r.supplier === "Parallel Roasters"), undefined)
      }
    }

  // the week after: a $300 Parallel credit on Thursday, nothing else from it
  const weeks = [1, 2, 3, 4, 5, 6, 7]
  for (let day = WED; day <= TUE; day++) {
    const now = at(-1, day, 17)
    const thisWeek: Inv[] = [
      inv("Bidfood", -1, WED, 1000, at(-1, WED, 8)),
      { ...inv("Parallel Roasters", -1, THU, -300, at(-1, THU, 12)), total: -330, gst: -30 },
    ].filter((i) => i.createdAt <= now)
    const rows: SpendSnapshotRows = {
      ...christmasRows(now),
      invoices: thisWeek,
      forecasts: [{ venue: "BURLEIGH", amount: 35000 }],
      salesSummaries: [],
      salesHistory: [0, ...weeks].flatMap((w) => [WED, THU, FRI, SAT, SUN, MON, TUE].map((d) => ({ date: dateOf(w, d), venue: "BURLEIGH" as const, totalRevenueExGst: 5000 }))),
      invoiceHistory: [...CHRISTMAS_WEEK, ...weeks.flatMap(usualWeek)],
      olderInvoiceHistory: Array.from({ length: STOCK_HISTORY_WEEKS - 7 }, (_, i) => 8 + i).flatMap(parallel),
      uber: [],
      events: [],
      rosterDays: [],
    }
    const b = burleigh(rows, now)
    const l = b.stock!.find((x) => x.supplier === "Parallel Roasters")!
    // the credit is topped up from the stock: the week counts its usual
    near(l.invoiced + l.fromStock, l.usual, `day ${day}`)
    assert.equal(l.coversWeek, true)
    // and uses the stock sooner; the stock itself is still the $5,000 bought ahead
    near(l.fromStock + l.carried, 5000, `day ${day}`)
  }
})

test("the last week of a spread: what the stock leaves of the usual week is still to come, even once its usual day has gone", () => {
  // Burleigh, week of 6 Jan 2027 if Parallel has not ordered: $2,085 of stock
  // left against a usual $2,874, its Wednesday gone with no invoice yet
  const last = line({ usual: 2874, fromStock: 2085, invoiced: 0, coversWeek: false })
  const bidfood = { supplier: "Bidfood", amount: 1500, days: ["Tue"], byDay: [0, 0, 0, 0, 0, 0, 1500] }
  // nothing of Parallel's usual left on the days to come: the $789 lands by Tuesday
  const gone = stillToComeLessStock({ total: 1500, rows: [bidfood] }, [last])
  assert.deepEqual(gone.rows, [bidfood, { supplier: "Parallel Roasters", amount: 789, days: ["Tue"], byDay: [0, 0, 0, 0, 0, 0, 789] }])
  assert.equal(gone.total, 2289)
  // a Monday delivery still to come, trimmed under the shortfall: topped back up to it
  const mon = stillToComeLessStock(
    { total: 2100, rows: [bidfood, { supplier: "Parallel Roasters", amount: 600, days: ["Mon"], byDay: [0, 0, 0, 0, 0, 600, 0] }] },
    [last]
  )
  assert.deepEqual(mon.rows.find((r) => r.supplier === "Parallel Roasters"), { supplier: "Parallel Roasters", amount: 789, days: ["Tue"], byDay: [0, 0, 0, 0, 0, 0, 789] })
  // with no byDay (an older shape) the amount alone
  assert.equal(
    stillToComeLessStock({ total: 600, rows: [{ supplier: "Parallel Roasters", amount: 600, days: ["Mon"] }] }, [last]).rows[0].amount,
    789
  )
  // part of it invoiced already: only the rest
  assert.equal(stillToComeLessStock({ total: 0, rows: [] }, [line({ usual: 2874, fromStock: 2085, invoiced: 500, coversWeek: false })]).total, 289)
  // the stock covers the week: nothing
  assert.deepEqual(stillToComeLessStock({ total: 0, rows: [] }, [line({ usual: 2874, fromStock: 2874 })]).rows, [])
})
