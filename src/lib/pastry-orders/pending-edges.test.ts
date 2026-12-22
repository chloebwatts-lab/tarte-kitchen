import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  backfillConfirmed,
  cakeStrips,
  cakesTomorrowPush,
  cleanLine,
  countCards,
  counted,
  groupCards,
  isConfirmedLine,
  morningPush,
  pastryFeedRows,
  scanCancels,
  scanPatch,
  searchCards,
  showCards,
  toMake,
  todayLine,
  type CancelPatch,
  type PastryLine,
} from "./shared"
import { liveCards, prepPrint } from "./print"

/**
 * Pre-push guard tests for Pastry Orders CHANGE 2 (pending orders, Confirm
 * order, tracker cancels, the confirmed backfill), 23 Dec 2026. Made-up
 * customers only: this repo is public.
 */

const TODAY = "2026-12-23"
const EVE = "2026-12-24"
const BOXING = "2026-12-26"
const NOW = "2026-12-23T09:30:00+10:00"

function line(p: Partial<PastryLine> & { id: string }): PastryLine {
  return {
    order: p.id.replace(/-\d+$/, ""),
    customer: "Sample Buyer",
    venue: "Burleigh",
    date: EVE,
    time: "10:00",
    item: "Croissant Baked",
    qty: 1,
    price: 0,
    contact: "",
    notes: "",
    flag: "",
    flagKind: "",
    status: "active",
    source: "Squarespace",
    channel: "",
    payment: "",
    takenBy: "",
    staffStatus: "",
    staffStatusBy: "",
    staffStatusAt: "",
    staffStatusNote: "",
    changeNote: "",
    pickedUp: false,
    pickedUpBy: "",
    pickedUpAt: "",
    flagResolved: false,
    resolvedBy: "",
    resolvedAt: "",
    resolvedNote: "",
    confirmed: null,
    confirmedBy: "",
    confirmedAt: "",
    updatedAt: "",
    ...p,
  }
}

const CANCEL = { staffStatus: "cancelled", staffStatusBy: "Tracker Person", staffStatusAt: "2026-12-22T16:41:00+10:00", staffStatusNote: "Customer rang to cancel." }
const REFUND = { staffStatus: "refunded", staffStatusBy: "Tracker Person", staffStatusAt: "2026-12-22T17:05:00+10:00", staffStatusNote: "Refunded to card." }

/** The rows as the app would hold them after the intake applied the patches. */
function applied(rows: PastryLine[], patches: CancelPatch[]): PastryLine[] {
  const by = new Map(patches.map((p) => [p.id, p]))
  return rows.map((r) => {
    const p = by.get(r.id)
    if (!p) return r
    const { id: _id, ...data } = p
    void _id
    return { ...r, ...data }
  })
}

const ids = (patches: CancelPatch[]) => patches.map((p) => p.id).sort()

// ---------------------------------------------------------------------------
// scanCancels: mixed lines and refunds in one post.

test("tracker cancels: one post with whole cancels, whole refunds and mixed orders patches only the whole ones", () => {
  const here = [
    line({ id: "8101-1" }),
    line({ id: "8101-2", item: "Cherry Pie Baked" }),
    line({ id: "8102-1" }),
    line({ id: "8102-2", item: "Pain au Chocolat" }),
    line({ id: "8103-1" }),
    line({ id: "8103-2" }),
    line({ id: "8104-1" }),
    line({ id: "8104-2" }),
    line({ id: "8105-1" }),
    line({ id: "8105-2" }),
    line({ id: "8106-1" }),
    line({ id: "8107-1" }),
    line({ id: "8107-2" }),
  ]
  const at = (id: string) => here.find((l) => l.id === id)!
  const sent = [
    // Whole order cancelled.
    { ...at("8101-1"), ...CANCEL },
    { ...at("8101-2"), ...CANCEL },
    // Whole order refunded; the second line came with no who, when or note.
    { ...at("8102-1"), ...REFUND },
    { ...at("8102-2"), staffStatus: "refunded", staffStatusBy: "", staffStatusAt: "", staffStatusNote: "" },
    // One line refunded, one cancelled (either order): not one outcome, so nothing.
    { ...at("8103-1"), ...REFUND },
    { ...at("8103-2"), ...CANCEL },
    { ...at("8107-1"), ...CANCEL },
    { ...at("8107-2"), ...REFUND },
    // Cancelled plus not collected: nothing.
    { ...at("8104-1"), ...CANCEL },
    { ...at("8104-2"), staffStatus: "notcollected" },
    // One line cancelled, one still live: nothing.
    { ...at("8105-1"), ...CANCEL },
    at("8105-2"),
    // Not collected in the tracker never comes across.
    { ...at("8106-1"), staffStatus: "notcollected", staffStatusBy: "Tracker Person", staffStatusAt: "2026-12-22T18:00:00+10:00" },
  ]
  const out = scanCancels(here, sent, NOW)
  assert.deepEqual(ids(out), ["8101-1", "8101-2", "8102-1", "8102-2"])
  const byId = new Map(out.map((p) => [p.id, p]))
  assert.deepEqual(byId.get("8101-2"), { id: "8101-2", ...CANCEL })
  assert.deepEqual(byId.get("8102-1"), { id: "8102-1", ...REFUND })
  assert.deepEqual(byId.get("8102-2"), { id: "8102-2", staffStatus: "refunded", staffStatusBy: "Tracker", staffStatusAt: NOW, staffStatusNote: "" })

  // After the intake applies them: two orders greyed, the other five still made.
  const cards = groupCards(applied(here, out))
  const state = Object.fromEntries(cards.map((c) => [c.order, c.state]))
  assert.equal(state["8101"], "cancelled")
  assert.equal(state["8102"], "refunded")
  for (const o of ["8103", "8104", "8105", "8106", "8107"]) assert.equal(state[o], "confirmed", o)
  assert.equal(toMake(cards, "Burleigh")[0].total, 9)
})

test("tracker cancels: a cancel sent twice is idempotent once the row is marked here", () => {
  const here = [line({ id: "8111-1" })]
  const sent = [{ ...here[0], ...CANCEL }]
  const first = scanCancels(here, sent, NOW)
  assert.equal(first.length, 1)
  // Next hour the row carries the cancel already: nothing more to do.
  assert.deepEqual(scanCancels(applied(here, first), sent, NOW), [])
})

// ---------------------------------------------------------------------------
// An order whose lines span two pickup days.

test("two pickup days: a whole cancel greys both days; a cancel of one day's lines greys that day only", () => {
  const here = [
    line({ id: "8201-1", date: EVE, item: "Croissant Baked", qty: 12 }),
    line({ id: "8201-2", date: BOXING, item: "Cherry Pie Baked", qty: 2 }),
  ]
  const all = scanCancels(here, here.map((l) => ({ ...l, ...CANCEL })), NOW)
  assert.deepEqual(ids(all), ["8201-1", "8201-2"])
  assert.equal(groupCards(applied(here, all)).every((c) => c.dead), true)

  const eveOnly = scanCancels(here, [{ ...here[0], ...CANCEL }, here[1]], NOW)
  assert.deepEqual(ids(eveOnly), ["8201-1"])
  const cards = groupCards(applied(here, eveOnly))
  assert.equal(cards.find((c) => c.date === EVE)!.dead, true)
  assert.equal(cards.find((c) => c.date === BOXING)!.dead, false)
  assert.equal(toMake(cards, "Burleigh")[0].total, 2)
})

test("two pickup days: pending and confirmed are per pickup day (one card each)", () => {
  // The scan confirmed the Christmas Eve line only; the Boxing Day line came with no say.
  const rows = [
    line({ id: "8202-1", date: EVE, source: "Email or form", confirmed: true, qty: 6 }),
    line({ id: "8202-2", date: BOXING, source: "Email or form", qty: 4 }),
  ]
  const cards = groupCards(rows)
  assert.equal(cards.find((c) => c.date === EVE)!.pending, false)
  assert.equal(cards.find((c) => c.date === BOXING)!.pending, true)
  assert.equal(toMake(cards, "Burleigh")[0].total, 6)
  const n = countCards(cards, TODAY)
  assert.equal(n.all, 1)
  assert.equal(n.pending, 1)
  // The backfill reads the log by order number, so it confirms both days.
  const b = backfillConfirmed(rows, [{ order: "8202", action: "Confirmed", at: "2026-12-21T12:00:00+10:00" }], NOW)
  assert.deepEqual([...b.keys()].sort(), ["8202-1", "8202-2"])
})

// ---------------------------------------------------------------------------
// A Manual line inside a scan order.

test("a Manual line inside a scan order: the scan never patches or cancels it, and it makes the order count", () => {
  const web = line({ id: "8301-1", source: "Email or form", qty: 3 })
  const shop = line({ id: "8301-2", source: "Manual", channel: "In store", payment: "Paid", item: "Cherry Pie Baked", qty: 1 })
  const cards = groupCards([web, shop])
  assert.equal(cards.length, 1)
  assert.equal(cards[0].pending, false)
  assert.equal(toMake(cards, "Burleigh")[0].total, 4)

  // The scan's say never reaches the Manual row.
  assert.equal(scanPatch(shop, { ...shop, confirmed: false, qty: 5, updatedAt: "u" }), null)
  // A tracker cancel for the order marks the scan's line, never the Manual one,
  // even when the post carries the Manual id too.
  assert.deepEqual(ids(scanCancels([web, shop], [{ ...web, ...CANCEL }], NOW)), ["8301-1"])
  assert.deepEqual(ids(scanCancels([web, shop], [{ ...web, ...CANCEL }, { ...shop, ...CANCEL }], NOW)), ["8301-1"])
  // The backfill leaves a Manual line alone unless the log says Confirmed.
  assert.equal(backfillConfirmed([shop], [], NOW).size, 0)
})

// ---------------------------------------------------------------------------
// scanPatch never sets confirmed when the scan does not say.

test("scanPatch: a post that does not say confirmed never writes confirmed, even when other fields change", () => {
  for (const was of [true, false, null, undefined] as const) {
    const existing = line({ id: "8401-1", source: "Email or form", confirmed: was })
    const p = scanPatch(existing, { ...existing, confirmed: null, time: "11:15", updatedAt: "2026-12-23T10:13:00+10:00" })!
    assert.deepEqual(p, { time: "11:15", updatedAt: "2026-12-23T10:13:00+10:00" }, String(was))
    assert.equal("confirmed" in p, false, String(was))
    // Nothing else changed: no patch at all.
    assert.equal(scanPatch(existing, { ...existing, confirmed: null }), null, String(was))
  }
  // The same through cleanLine: a raw post with no confirmed field, or a word the scan does not use.
  const existing = line({ id: "8402-1", source: "Email or form", confirmed: true })
  for (const raw of [{}, { confirmed: "yes" }, { confirmed: 1 }, { confirmed: "" }]) {
    const incoming = cleanLine({ ...existing, confirmedBy: undefined, confirmedAt: undefined, ...raw, qty: 3 })!
    const p = scanPatch(existing, incoming)!
    assert.equal(p.qty, 3)
    assert.equal("confirmed" in p, false, JSON.stringify(raw))
  }
  // A post that says the same as what is stored is no change.
  assert.equal(scanPatch(existing, { ...existing, confirmed: true }), null)
})

// ---------------------------------------------------------------------------
// isConfirmedLine and the string "false".

test("confirmed sent as the string \"false\" holds a website order back; any other word reads as not said", () => {
  const web = cleanLine({ id: "8501-1", order: "8501", source: "Squarespace", date: EVE, item: "Croissant Baked", confirmed: "false" })!
  assert.equal(web.confirmed, false)
  assert.equal(isConfirmedLine(web), false)
  assert.equal(groupCards([web])[0].pending, true)
  const email = cleanLine({ id: "8502-1", order: "8502", source: "Email or form", date: EVE, item: "Croissant Baked", confirmed: "true" })!
  assert.equal(isConfirmedLine(email), true)

  // Only exact true/false (boolean or string) count; anything else falls back to the source.
  for (const v of ["FALSE", "False", " false", 0, "0", "no", null]) {
    assert.equal(cleanLine({ id: "8503-1", source: "Squarespace", confirmed: v })!.confirmed, null, String(v))
    assert.equal(isConfirmedLine(cleanLine({ id: "8503-1", source: "Squarespace", confirmed: v })!), true, String(v))
    assert.equal(isConfirmedLine(cleanLine({ id: "8503-1", source: "Email or form", confirmed: v })!), false, String(v))
  }
  // isConfirmedLine itself only reads booleans: a raw string that skipped
  // cleanLine reads as "not said". Every way in (cleanLine, Prisma) gives a boolean.
  assert.equal(isConfirmedLine({ source: "Squarespace", confirmed: "false" as unknown as boolean }), true)
  assert.equal(isConfirmedLine({ source: "Email or form", confirmed: "false" as unknown as boolean }), false)
})

// ---------------------------------------------------------------------------
// counted() everywhere totals are made.

test("a paid, flagged cake order due today that is pending is in no total, count, strip, push, printout or feed", () => {
  const P = line({
    id: "8601-1",
    customer: "Paid Pending",
    date: TODAY,
    item: "Celebration cake 8in vanilla",
    source: "Email or form",
    payment: "Paid",
    flag: "Check the message on the cake.",
    flagKind: "check",
  })
  const cards = groupCards([P])
  assert.equal(counted(cards[0]), false)
  const n = countCards(cards, TODAY)
  assert.deepEqual(n, { today: 0, tomorrow: 0, next7: 0, cakes: 0, attention: 0, all: 0, pending: 1, days: [] })
  assert.deepEqual(toMake(cards).map((c) => c.total), [0, 0])
  assert.equal(todayLine(cards, TODAY), "Today, Wednesday 23 December: 0 items to make, 0 pickups, 0 cakes")
  assert.deepEqual(cakeStrips(cards, TODAY), [])
  assert.equal(morningPush(cards, TODAY), null)
  assert.equal(cakesTomorrowPush(cards, "2026-12-22"), null)
  assert.deepEqual(pastryFeedRows([P], TODAY, TODAY), [])
  assert.deepEqual(liveCards([P]), [])
  assert.equal(prepPrint(liveCards([P]), TODAY, "Both").columns.reduce((s, c) => s + c.total, 0), 0)
  for (const show of ["today", "tomorrow", "next7", "cakes", "attention", "all", `day:${TODAY}`] as const) {
    assert.deepEqual(showCards(cards, show, TODAY), [], show)
  }
  // Staff can still find it by search, and it lists under Pending.
  assert.equal(searchCards(cards, "Paid Pending").length, 1)
  assert.equal(showCards(cards, "pending", TODAY).length, 1)

  // Confirmed in Staff tools: in everything again.
  const ok = { ...P, confirmed: true, confirmedBy: "Test Manager", confirmedAt: "2026-12-23T07:00:00+10:00" }
  const live = groupCards([ok])
  const m = countCards(live, TODAY)
  assert.equal(m.today, 1)
  assert.equal(m.cakes, 1)
  assert.equal(m.attention, 1)
  assert.equal(m.pending, 0)
  assert.equal(cakeStrips(live, TODAY).length, 1)
  assert.deepEqual(morningPush(live, TODAY), { title: "Pastry orders today: 1 pickup", body: "Burleigh: 1 item. 1 cake. 1 need attention this week." })
  assert.equal(cakesTomorrowPush(live, "2026-12-22")!.title, "1 cake due tomorrow")
  assert.equal(pastryFeedRows([ok], TODAY, TODAY).length, 1)
  assert.equal(liveCards([ok]).length, 1)
})

test("the morning push's needs-attention count leaves a flagged pending order out", () => {
  const paid = line({ id: "8602-1", date: TODAY, qty: 4 })
  const ask = line({ id: "Ask8603-1", order: "Ask8603", date: EVE, source: "Email or form", flag: "Ask about the box.", flagKind: "check" })
  assert.deepEqual(morningPush(groupCards([paid, ask]), TODAY), { title: "Pastry orders today: 1 pickup", body: "Burleigh: 4 items." })
})

test("no pastry total in the lib code filters on dead alone (pending must go too)", () => {
  const root = process.cwd()
  const files = [
    "src/lib/pastry-orders/shared.ts",
    "src/lib/pastry-orders/print.ts",
    "src/lib/pastry-orders/intake.ts",
    "src/lib/pastry-orders/alerts.ts",
    "src/lib/actions/pastry-orders.ts",
    "src/lib/upcoming/load.ts",
  ]
  for (const f of files) {
    const src = readFileSync(join(root, f), "utf8")
    src.split("\n").forEach((text, i) => {
      if (/\.dead\b/.test(text)) assert.match(text, /pending/, `${f}:${i + 1} filters on .dead without pending: ${text.trim()}`)
    })
  }
})

// ---------------------------------------------------------------------------
// backfillConfirmed with log entries keyed by line id.

test("backfill: log entries keyed by a line id confirm that line; the latest of order and line entries wins", () => {
  const rows = [
    { id: "9401-1", order: "9401", source: "Email or form", payment: "", updatedAt: "", confirmedAt: "" },
    { id: "9401-2", order: "9401", source: "Email or form", payment: "", updatedAt: "", confirmedAt: "" },
    { id: "9402-1", order: "9402", source: "Squarespace", payment: "Paid", updatedAt: "2026-12-20T08:00:00+10:00", confirmedAt: "" },
    { id: "9403-1", order: "9403", source: "Squarespace", payment: "Pay on pickup", updatedAt: "x", confirmedAt: "" },
    { id: "9404-1", order: "9404", source: "Email or form", payment: "", updatedAt: "x", confirmedAt: "" },
    { id: "9405-1", order: "9405", source: "Email or form", payment: "", updatedAt: "x", confirmedAt: "" },
  ]
  const log = [
    { order: "9401", action: "Confirmed", at: "2026-12-20T10:00:00+10:00" },
    { order: "9401-2", action: "Confirmed", at: "2026-12-21T10:00:00+10:00" },
    { order: "9402", action: "Added", at: "2026-12-19T08:00:00+10:00" },
    { order: "9402-1", action: "Added", at: "2026-12-19T09:00:00+10:00" },
    // A Squarespace order not paid in full is confirmed only by the log, here by line id.
    { order: "9403-1", action: "Confirmed", at: "2026-12-22T09:00:00+10:00" },
    // No time, another action, another case: none of these confirm.
    { order: "9404", action: "Confirmed", at: "" },
    { order: "9404", action: "Confirm undone", at: "2026-12-22T11:00:00+10:00" },
    { order: "9404-1", action: "confirmed", at: "2026-12-22T11:00:00+10:00" },
    // An entry for a line id of another order does not leak across.
    { order: "9405-2", action: "Confirmed", at: "2026-12-22T12:00:00+10:00" },
  ]
  const b = backfillConfirmed(rows, log, NOW)
  assert.deepEqual([...b.entries()].sort(), [
    ["9401-1", "2026-12-20T10:00:00+10:00"],
    ["9401-2", "2026-12-21T10:00:00+10:00"],
    ["9402-1", "2026-12-19T09:00:00+10:00"],
    ["9403-1", "2026-12-22T09:00:00+10:00"],
  ])

  // Only one line of an order logged by line id: the whole order counts (any confirmed line).
  const onlyLine = backfillConfirmed(rows.slice(0, 2), [{ order: "9401-2", action: "Confirmed", at: "2026-12-21T10:00:00+10:00" }], NOW)
  assert.deepEqual([...onlyLine.keys()], ["9401-2"])
  const after = rows.slice(0, 2).map((r) => line({ id: r.id, source: r.source, qty: 2, ...(onlyLine.has(r.id) ? { confirmed: true, confirmedBy: "backfill", confirmedAt: onlyLine.get(r.id) } : {}) }))
  const cards = groupCards(after)
  assert.equal(cards[0].pending, false)
  assert.equal(toMake(cards, "Burleigh")[0].total, 4)
  // The backfill never shows as "Confirmed by" a person, but it is recorded.
  assert.deepEqual(cards[0].confirmedBy, { by: "backfill", at: "2026-12-21T10:00:00+10:00" })
})

test("backfill: a paid website line already confirmed is not re-dated, a logged one is (same as the SQL)", () => {
  const rows = [
    { id: "9411-1", order: "9411", source: "Squarespace", payment: "", updatedAt: "2026-12-20T08:00:00+10:00", confirmedAt: "2026-12-21T08:00:00+10:00" },
    { id: "9412-1", order: "9412", source: "Email or form", payment: "", updatedAt: "", confirmedAt: "2026-12-21T08:00:00+10:00" },
  ]
  const b = backfillConfirmed(rows, [{ order: "9412", action: "Confirmed", at: "2026-12-22T08:00:00+10:00" }], NOW)
  assert.deepEqual([...b.entries()], [["9412-1", "2026-12-22T08:00:00+10:00"]])
})

// ---------------------------------------------------------------------------
// Duplicate lines stay out.

test("duplicate lines stay out: a confirmed duplicate never makes a pending order count", () => {
  const rows = [
    line({ id: "9501-1", source: "Email or form", qty: 6 }),
    line({ id: "9501-2", source: "Email or form", qty: 20, staffStatus: "duplicate", confirmed: true, confirmedBy: "Test Manager", confirmedAt: "2026-12-23T08:00:00+10:00" }),
  ]
  const cards = groupCards(rows)
  assert.equal(cards[0].lines.length, 1)
  assert.equal(cards[0].pending, true)
  assert.equal(cards[0].confirmedBy, null)
  const n = countCards(cards, TODAY)
  assert.equal(n.all, 0)
  assert.equal(n.pending, 1)
  assert.equal(toMake(cards, "Burleigh")[0].total, 0)
})

test("duplicate lines stay out of To make, printouts and the feed, through the backfill and a tracker cancel", () => {
  const rows = [line({ id: "9601-1", qty: 6 }), line({ id: "9601-2", qty: 6, staffStatus: "duplicate" })]
  assert.equal(toMake(groupCards(rows), "Burleigh")[0].total, 6)
  assert.equal(liveCards(rows)[0].lines.length, 1)
  assert.equal(prepPrint(liveCards(rows), EVE, "Burleigh").columns[0].total, 6)
  assert.deepEqual(pastryFeedRows(rows, EVE, EVE).map((r) => r.title), ["Sample Buyer, 6x Croissant Baked"])

  // The backfill may mark the duplicate (a paid website line) but it stays out.
  const b = backfillConfirmed(rows, [], NOW)
  assert.equal(b.has("9601-2"), true)
  const after = rows.map((r) => ({ ...r, confirmed: true, confirmedBy: "backfill", confirmedAt: b.get(r.id) ?? "" }))
  assert.equal(toMake(groupCards(after), "Burleigh")[0].total, 6)

  // The tracker cancelling only the duplicate line (whole post or that line alone) changes nothing here.
  assert.deepEqual(scanCancels(rows, [rows[0], { ...rows[1], ...CANCEL }], NOW), [])
  assert.deepEqual(scanCancels(rows, [{ ...rows[1], ...CANCEL }], NOW), [])
  // The scan can change the duplicate's own fields but never bring it back.
  const p = scanPatch(rows[1], { ...rows[1], staffStatus: "", qty: 7, updatedAt: "u" })!
  assert.equal("staffStatus" in p, false)
})

// ---------------------------------------------------------------------------
// A post that carries part of an order (or MAX_ROWS cuts one).

test("tracker cancels: a post that carries only some lines of an order never greys the lines it did not carry", () => {
  const here = [line({ id: "8701-1", item: "Celebration cake 8in vanilla" }), line({ id: "8701-2", item: "Croissant Baked", qty: 12 })]
  // This hour's post carries only line 1, cancelled in the tracker.
  const out = scanCancels(here, [{ ...here[0], ...CANCEL }], NOW)
  assert.deepEqual(out, [])
  assert.equal(groupCards(applied(here, out))[0].dead, false)
  // Next hour the whole order comes, cancelled: it lands.
  assert.equal(scanCancels(here, here.map((l) => ({ ...l, ...CANCEL })), NOW).length, 2)
  // A Manual line or a duplicate on the same card does not have to be in the post.
  const withShop = [...here, line({ id: "MDDDDDD-1", order: "8701", source: "Manual" }), line({ id: "Dup-2", order: "8701", staffStatus: "duplicate" })]
  assert.equal(scanCancels(withShop, here.map((l) => ({ ...l, ...CANCEL })), NOW).length, 2)
})

test("a pending order later cancelled still lists, greyed, so Undo is reachable", () => {
  const c = groupCards([line({ id: "Enq2-1", order: "Enq2", source: "Email or form", date: "2026-12-24", ...CANCEL })])
  assert.equal(c[0].pending, true)
  assert.equal(c[0].dead, true)
  assert.equal(showCards(c, "day:2026-12-24", "2026-12-23").length, 1)
  assert.equal(showCards(c, "pending", "2026-12-23").length, 0)
  assert.equal(toMake(c, "Both").reduce((n, col) => n + col.total, 0), 0)
})

test("intake hands scanCancels every row of the posted orders, not only the posted ids", () => {
  // takeScanPost needs the database, so this pins the wiring in its source:
  // a part post must be judged against the lines it left out.
  const src = readFileSync(join(process.cwd(), "src/lib/pastry-orders/intake.ts"), "utf8")
  const call = src.indexOf("scanCancels(")
  const load = src.indexOf("where: { order: { in: postedOrders } }")
  assert.ok(load > 0 && call > load, "every row of the posted orders is loaded before scanCancels")
  assert.ok(src.indexOf("scanPatch(was, l)") < load, "loaded after the patches, so dates are current")
  assert.match(src.slice(call, call + 40), /^scanCancels\(ordersHere,/)
})
