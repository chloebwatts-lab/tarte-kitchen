/**
 * One run of the Functions scan as a plan: what to fill, create, link and
 * flag. Pure, so the first test import report and the hourly scan are the
 * same code, and the rules are unit tested. scan.ts applies the plan.
 */

import type { RawCalendarEvent } from "@/lib/functions/calendar"
import { NO_CANCEL_TIME, checkKey, flagNewFromCalendar, planCalendar, type CalendarFunction, type Intake, type IntakeFn, type MissingItem } from "./calendar-intake"
import type { DiffOther } from "./calendar-diff"
import { duplicateChecks, overdueCheck, rowChecks, type FlagDraft } from "./flags"
import {
  bookedAgain,
  bookingsFromInbox,
  certainMatch,
  compareWithInvoice,
  depositAsk,
  depositNumbers,
  enquiryStatus,
  functionFromBooking,
  isBooked,
  isFunctionInvoice,
  isOpenQuote,
  linkBookings,
  maybeSame,
  paymentEvidence,
  primaryBooking,
  type EnquiryRow,
  type FieldChange,
  type FnLite,
  type InboxBooking,
  type InboxInvoiceRow,
  type InboxPaymentRow,
  type MatchHow,
  type MaybeSame,
  type AccountsPayment,
  payerMatches,
} from "./match"
import { PAID_STATES, addDays, dmy, money, nameWords, plain, shortDay, validDay } from "./shared"

export interface PlanFn extends FnLite {
  arrive: string
  oldStatus: string
  scanSeen: Record<string, unknown> | null
  dietText: string
  extras: string
  eventType: string
  source: string
  /** When a person cancelled it, null when not known. */
  cancelledAt?: string | null
}

export interface PlanInvoice {
  id: string
  functionId: string
  kind: string
  number: string
  amount: number
  paidAmount: number
  due: string
  status: string
  file: string
  source: string
  label?: string
  /** Fields a person set on this invoice: the scan leaves them alone. */
  manual?: string[]
}

export interface PlanEnquiry {
  id: string
  threadId: string
  status: string
  manual: string[]
  functionId: string
}

export interface ScanInput {
  today: string
  functions: PlanFn[]
  invoices: PlanInvoice[]
  enquiries: PlanEnquiry[]
  inbox: { invoices: InboxInvoiceRow[]; payments: InboxPaymentRow[]; enquiries: EnquiryRow[] }
  /** Xero "Payment has been made by ..." notices found in accounts@. */
  accounts?: AccountsPayment[]
  /** How far back an enquiry is still worth listing. */
  enquiryDays?: number
  /** hello@'s calendar from today on, CANCELLED entries included. Null when it could not be read: nothing is concluded from it. */
  calendar?: RawCalendarEvent[] | null
  /** Now Book It groups, so a regular high tea on the calendar can say where it is. */
  groups?: DiffOther[]
  /** Set menus still on that something says may be off (set-menus/data.ts), for the daily check. */
  doubts?: MissingItem[]
  /** Daily check items a manager has said are not functions. */
  dismissed?: string[]
}

/** How far ahead the calendar is read: events are booked a year and more out. */
export const CALENDAR_AHEAD_DAYS = 800

export interface FnUpdate {
  fnId: string
  changes: FieldChange[]
  refs: string[]
  threads: string[]
  seen: Record<string, unknown>
  how: MatchHow
  mainRef: string
}

export interface NewInvoice {
  functionId: string
  kind: string
  number: string
  amount: number
  paidAmount: number
  status: string
  paidHow: string
  label: string
}

export interface ScanPlan {
  updates: FnUpdate[]
  /** `others`: the same customer's other threads for that day, merged into it. */
  creates: { tempId: string; booking: InboxBooking; others: InboxBooking[]; fn: ReturnType<typeof functionFromBooking> }[]
  newInvoices: NewInvoice[]
  /** Scan-owned invoice fields: number on an unnumbered row, money seen. */
  invoicePatches: { id: string; patch: { number?: string; amount?: number; label?: string; paidAmount?: number; status?: string; paidHow?: string } }[]
  /** Deposit rows whose invoice was replaced by a later one: taken off the function, never deleted. */
  replacedInvoices: { id: string; functionId: string; number: string; by: string }[]
  /** Holds and bookings on the hello@ calendar that were no function yet. */
  calendarCreates: CalendarFunction[]
  calendarUpdates: Intake["updates"]
  /** Entries on the calendar that are a function already on. */
  calendarCovered: Intake["covered"]
  /** The daily check: on the calendar or invoiced, and not in Functions. */
  missing: MissingItem[]
  flags: FlagDraft[]
  /** Xero payment notices matched to a function, for its email timeline. */
  paymentLinks: { fnId: string; payment: AccountsPayment }[]
  enquiries: { threadId: string; existingId: string | null; status: string; name: string; email: string; pax: number | null; date: string; space: string; receivedAt: string; lastAt: string; ref: string }[]
  stats: Record<string, number>
}

const KIND_OF: Record<string, string> = { standard: "deposit", balance: "balance" }

/**
 * An inbox invoice as a deposit or balance line. The inbox keeps the full
 * function total on both PDFs, so the deposit is the deposit asked for and
 * the balance is the total less that; paid comes from the bank feed amount
 * or the inbox's own booking state. `deposits`: what the deposit lines really
 * come to, when a paid one kept its amount after the numbers changed.
 * How much of the money goes on which line is moneyLines, below.
 */
export function rowFromInbox(b: InboxBooking, inv: InboxInvoiceRow, deposits?: number): Omit<NewInvoice, "functionId"> {
  const kind = KIND_OF[inv.kind] ?? "other"
  const state = b.bookingState
  // Each deposit invoice asks for its own amount: another on the thread does not change it.
  const own = inv.number === b.mainRef ? { amount: b.deposit, pct: b.depositPct, saveTheDate: b.saveTheDate } : depositAsk(inv)
  if (kind === "balance") {
    // As the inbox's balance PDF: that invoice's own total less what came in for the deposit
    // (or less the deposit asked for, before any money is seen). A balance invoice for a save-the-date
    // totals only the save-the-date itself, so nothing is owing until the package is invoiced.
    const less = deposits ?? b.deposit
    // One made for the save-the-date and not made again since the package went on the deposit invoice: that total counts.
    const total = depositAsk(inv).saveTheDate && b.total > inv.amount ? b.total : inv.amount
    const amount = Math.max(0, Math.round((total - less) * 100) / 100)
    const byMoney = b.paid > 0 && total > 0 && b.paid >= total - 0.005
    const paid = amount > 0 && (byMoney || state === "paid")
    return {
      kind,
      number: inv.number,
      amount,
      paidAmount: Math.max(0, Math.round((b.paid - less) * 100) / 100),
      status: paid ? "paid" : "outstanding",
      paidHow: paid ? (byMoney ? "Xero bank feed or verified payment (inbox)" : `the inbox marked ${b.mainRef} paid`) : "",
      label: inv.amount > 0 && amount <= 0 ? (b.saveTheDate ? "No balance until the package is invoiced" : "Covered by the deposit") : `Balance (${money(total)} less deposit)${inv.sentSeen ? "" : ", not seen sent yet"}`,
    }
  }
  const amount = own.saveTheDate ? inv.amount : own.amount
  const byMoney = b.paid > 0 && b.paid >= amount - 0.005
  const byState = PAID_STATES.includes(state)
  return {
    kind,
    number: inv.number,
    amount,
    paidAmount: Math.min(b.paid, amount),
    status: byMoney || byState ? "paid" : "outstanding",
    paidHow: byMoney ? "Xero bank feed (inbox)" : byState ? `the inbox marked ${b.mainRef} "${state.replace("_", " ")}"` : "",
    label: own.saveTheDate ? "Save the date deposit" : own.pct ? `Deposit (${own.pct}% of ${money(inv.amount > 0 ? inv.amount : b.total)})` : "Deposit",
  }
}

const EPS = 0.005
const cents = (n: number) => Math.round(n * 100) / 100
const LINE_ORDER: Record<string, number> = { deposit: 0, other: 1, balance: 2 }

export interface LinePlan {
  adds: Omit<NewInvoice, "functionId">[]
  patches: ScanPlan["invoicePatches"]
  /** Lines whose invoice a later one replaced. */
  replaced: { id: string; number: string }[]
}

/**
 * One booking's invoices as lines on its function, with the money that came in
 * shared over them: deposits first (oldest first), the balance last. Each
 * dollar counts once, so a line is paid only up to what really came in and the
 * lines together never show more paid than was received (30 Dec 2026).
 *
 *  - A paid deposit keeps the amount that was paid when the guests change
 *    after it; the balance takes the difference.
 *  - What is owing on a balance is what the inbox works out: that invoice's
 *    total less the money received. A balance invoice made for a save-the-date
 *    totals only the save-the-date, so its line goes to $0, "Nothing owing".
 *  - A second day on the same emails is its own function: `elsewhere` is the lines of the others from
 *    those emails. An invoice is a line on one of them, and its money counts there.
 *  - Lines a person or Georgia's app set stand, and their money is taken out first
 *    in the same order.
 *  - "deposit paid" in the inbox with no figure is one deposit, not all of them.
 *  - A line already marked paid is only turned back when a known amount does not
 *    cover it. With no figure to go on it is left as it is (it was marked on something).
 */
export function moneyLines(b: InboxBooking, rows: readonly PlanInvoice[], addNew: boolean, elsewhere: readonly PlanInvoice[] = []): LinePlan {
  const out: LinePlan = { adds: [], patches: [], replaced: [] }
  for (const n of [...b.superseded, ...b.drafts.map((d) => d.number)]) {
    const row = rows.find((r) => r.number === n)
    if (row && row.source === "scan" && !(row.manual ?? []).length) out.replaced.push({ id: row.id, number: n })
  }
  const left = rows.filter((r) => !out.replaced.some((x) => x.id === r.id))
  const stands = b.invoices.filter((i) => !b.superseded.includes(i.number))
  const kindOf = (i: InboxInvoiceRow) => KIND_OF[i.kind] ?? "other"

  const items: { inv: InboxInvoiceRow | null; row: PlanInvoice | null; kind: string }[] = []
  const used = new Set<string>()
  for (const inv of stands) {
    const kind = kindOf(inv)
    let row = left.find((r) => r.number === inv.number) ?? null
    if (!row && (!addNew || elsewhere.some((r) => r.number === inv.number))) continue
    if (!row) {
      // The one line of this kind has no number yet: it is this invoice.
      const open = left.filter((r) => r.kind === kind && !r.number && !used.has(r.id))
      if (open.length === 1 && stands.filter((x) => kindOf(x) === kind).length === 1) {
        out.patches.push({ id: open[0].id, patch: { number: inv.number } })
        used.add(open[0].id)
        items.push({ inv: null, row: open[0], kind })
        continue
      }
      // A person or Georgia's app already has this line.
      if (left.some((r) => r.kind === kind && r.source !== "scan")) continue
      row = null
    } else used.add(row.id)
    items.push({ inv, row, kind: row?.kind ?? kind })
  }
  for (const row of left) if (!used.has(row.id)) items.push({ inv: null, row, kind: row.kind })
  items.sort((x, y) => (LINE_ORDER[x.kind] ?? 1) - (LINE_ORDER[y.kind] ?? 1) || (x.inv?.id ?? 0) - (y.inv?.id ?? 0))

  const measured = b.paid > 0
  // Already on another function from the same emails, against another invoice: the same dollar does not count here too.
  const spent = elsewhere.filter((r) => r.status === "paid" && !!r.number && b.refs.includes(r.number) && !left.some((x) => x.number === r.number))
  let pool = Math.max(0, cents(b.paid - spent.reduce((s, r) => s + (r.paidAmount > 0 ? r.paidAmount : r.amount), 0)))
  // Marked paid in the inbox with no figure: the first deposit, or everything when it says paid in full.
  let marks = measured || !PAID_STATES.includes(b.bookingState) ? 0 : b.bookingState === "paid" ? Infinity : 1
  // A deposit already marked paid is the one it says.
  marks = Math.max(0, marks - items.filter((x) => x.kind !== "balance" && x.row?.status === "paid").length - spent.filter((r) => r.kind !== "balance").length)
  let main = b.deposit
  let others = 0
  for (const { inv, row, kind } of items) {
    const manual = row?.manual ?? []
    if (row && (row.source !== "scan" || manual.includes("status"))) {
      pool = Math.max(0, cents(pool - (row.status === "paid" ? (row.paidAmount > 0 ? row.paidAmount : row.amount) : Math.min(pool, row.amount))))
      if (kind !== "balance" && row.status !== "paid" && marks > 0) marks--
      // The balance is the total less this line, so the two add up to the total. Never less than the deposit
      // asked for or the money in: a line typed at the whole total must not hide a balance still owing.
      if (kind === "deposit" && inv?.number === b.mainRef && row.amount > 0) main = Math.min(row.amount, Math.max(b.deposit, b.paid))
      continue
    }
    // A line the scan made whose invoice is no longer there keeps its amount, but is held to the money like the rest.
    const want = inv ? rowFromInbox(b, inv, cents(main + others)) : null
    const nothing = kind === "balance" && !!want && inv!.amount > 0 && want.amount <= 0 && !manual.includes("amount")
    let amount = nothing ? 0 : manual.includes("amount") || !want || !(want.amount > 0) ? (row?.amount ?? want?.amount ?? 0) : want.amount
    const kept = !measured && row?.status === "paid" && !nothing
    if (kept) amount = row!.amount
    else if (row && row.status === "paid" && row.amount > 0 && kind !== "balance") {
      const grows = measured && amount > row.amount && pool >= amount - EPS
      if (!grows && (!measured || pool >= row.amount - EPS)) amount = row.amount
    }
    let paid = kept
    let got = 0
    if (measured) {
      paid = amount > 0 && pool >= amount - EPS
      got = cents(Math.min(pool, amount))
      pool = cents(pool - got)
    } else if (!kept && !nothing && marks > 0 && (kind !== "balance" || b.bookingState === "paid")) {
      paid = true
      marks--
    }
    const status = paid ? "paid" : "outstanding"
    const paidHow = !paid ? "" : !measured ? `the inbox marked ${b.mainRef} "${b.bookingState.replace("_", " ")}"` : kind === "balance" ? "Xero bank feed or verified payment (inbox)" : "Xero bank feed (inbox)"
    if (kind === "deposit") {
      if (inv?.number === b.mainRef) main = amount
      else if (paid) others = cents(others + amount)
    }
    if (!row) {
      if (want && addNew && !(kind === "balance" && want.amount <= 0)) out.adds.push({ ...want, amount, paidAmount: got, status, paidHow })
      continue
    }
    const patch: ScanPlan["invoicePatches"][number]["patch"] = {}
    if (Math.abs(row.amount - amount) > EPS) {
      patch.amount = amount
      if (want && !manual.includes("label")) patch.label = want.label
    }
    if (!kept && !manual.includes("paidAmount") && Math.abs(row.paidAmount - got) > EPS) patch.paidAmount = got
    if (row.status !== status) Object.assign(patch, { status, paidHow })
    if (Object.keys(patch).length) out.patches.push({ id: row.id, patch })
  }
  return out
}

/** Newer invoices that wait until they are seen sent (unsentDrafts), on a booking with a day still to come: worth asking Sent mail about. */
export function draftsToCheck(inbox: Pick<ScanInput["inbox"], "invoices" | "payments">, today: string): string[] {
  return bookingsFromInbox(inbox.invoices, inbox.payments)
    .filter((b) => !b.cancelled)
    .flatMap((b) => b.drafts.filter((d) => b.date >= today || d.date >= today).map((d) => d.number))
}

export function planScan(input: ScanInput): ScanPlan {
  const { today } = input
  const bookings = bookingsFromInbox(input.inbox.invoices, input.inbox.payments)
  const byThread = new Map(bookings.map((b) => [b.threadId, b]))
  const live = input.functions.filter((f) => f.status !== "hidden")
  // Only a certain match writes to a function. The rest go on the daily check for a person.
  const { links, wrongRefs } = linkBookings(live, bookings)
  const linkedThreads = new Set(links.map((l) => l.threadId))
  const flags: FlagDraft[] = []
  const replacedInvoices: ScanPlan["replacedInvoices"] = []
  const updates: FnUpdate[] = []
  const newInvoices: NewInvoice[] = []
  const invoicePatches: ScanPlan["invoicePatches"] = []
  const fnById = new Map(input.functions.map((f) => [f.id, f]))
  const paymentLinks: ScanPlan["paymentLinks"] = []
  /** Each linked function's invoice lines as this scan leaves them. */
  const linesNow = new Map<string, PlanInvoice[]>()
  /** The lines of the other functions on from the same emails (a second day someone added). */
  const elsewhere = (b: InboxBooking, fnId: string) =>
    input.invoices.filter((i) => i.functionId !== fnId && input.functions.some((f) => f.id === i.functionId && f.status !== "cancelled" && f.status !== "hidden" && f.threads.includes(b.threadId)))

  // 1. Every function on its own: impossible values, TBC, Georgia's oddities.
  for (const f of input.functions) flags.push(...rowChecks(f, today, "scan"))
  flags.push(...duplicateChecks(input.functions.map((f) => ({ ...f, words: nameWords(f.name) })), "scan"))

  // 2. Functions the inbox knows: compare, fill, link invoices, check money.
  const linksByFn = new Map<string, { threadId: string; how: MatchHow }[]>()
  for (const l of links) linksByFn.set(l.fnId, [...(linksByFn.get(l.fnId) ?? []), { threadId: l.threadId, how: l.how }])
  for (const [fnId, ls] of linksByFn) {
    const f = fnById.get(fnId)!
    // Cancelled here: the scan leaves all of it alone.
    if (f.status === "cancelled") continue
    const list = ls.map((l) => byThread.get(l.threadId)!).filter(Boolean)
    const main = primaryBooking(list)!
    const how = ls.find((l) => l.threadId === main.threadId)?.how ?? ls[0].how
    const cmp = compareWithInvoice(f, main, f.scanSeen)
    // Cancelled in hello@ and still on here: a person says which (the flag below). It changes nothing until then.
    if (main.cancelled) Object.assign(cmp, { fill: [], flags: [], seen: f.scanSeen ?? {} })
    // Disagreements on a function that has been and gone change nothing now: fill only.
    if (!f.date || f.date >= today) flags.push(...cmp.flags)
    const extra: FieldChange[] = []
    if (!main.cancelled && !f.dietText && main.dietaries) extra.push({ field: "dietText", from: "", to: main.dietaries })
    if (!main.cancelled && !f.extras && main.addOns) extra.push({ field: "extras", from: "", to: main.addOns })
    if (!main.cancelled && !f.eventType && main.eventType) extra.push({ field: "eventType", from: "", to: main.eventType })
    const upcoming = !f.date || f.date >= today
    const mine = input.invoices.filter((i) => i.functionId === fnId)

    // Invoices and money: each booking's own money over its own lines. Only the
    // booking that stands for the function adds lines it does not have.
    const listed = new Set(list.flatMap((b) => b.refs))
    const patched = new Map(mine.map((m) => [m.id, m]))
    for (const b of list.filter((x) => !x.cancelled)) {
      const rows = mine.filter((m) => b.refs.includes(m.number) || (b === main && !listed.has(m.number)))
      const lines = moneyLines(b, rows, b === main, elsewhere(b, fnId))
      for (const r of lines.replaced) {
        replacedInvoices.push({ ...r, functionId: fnId, by: b.mainRef })
        patched.delete(r.id)
      }
      for (const x of lines.patches) {
        invoicePatches.push(x)
        patched.set(x.id, { ...patched.get(x.id)!, ...x.patch })
      }
      for (const a of lines.adds) {
        newInvoices.push({ functionId: fnId, ...a })
        patched.set(`new:${a.number}`, { id: `new:${a.number}`, functionId: fnId, due: "", file: "", source: "scan", ...a })
      }
    }
    linesNow.set(fnId, [...patched.values()])

    // Space and package follow the invoice on what is still to come; what is done stays as it was run.
    const fill = cmp.fill.filter((c) => upcoming || (c.field !== "space" && c.field !== "style"))
    // Confirmed or TBC follows the invoice until a person sets it (a function added by hand starts
    // as confirmed by default, even for a save-the-date nobody has paid). Georgia's own rows stand.
    if (upcoming && f.source !== "georgia" && !f.manual.includes("status") && !main.cancelled) {
      // Money in counts wherever it was marked: in the inbox, or on this function by a manager.
      const booked = [...patched.values()].some((i) => i.status === "paid") || list.some((b) => !b.cancelled && (b.confirmed || b.paid > 0 || PAID_STATES.includes(b.bookingState)))
      if (f.status === "tbc" && booked) extra.push({ field: "status", from: "tbc", to: "confirmed" })
      if (f.status === "confirmed" && !booked && (main.sent || main.guardLive)) extra.push({ field: "status", from: "confirmed", to: "tbc" })
    }
    const refs = [...new Set([...f.refs, ...list.flatMap((b) => b.refs)])].sort()
    const threads = [...new Set([...f.threads, ...list.map((b) => b.threadId)])]
    updates.push({ fnId, changes: [...fill, ...extra], refs, threads, seen: cmp.seen, how, mainRef: main.mainRef })

    if (main.cancelled) {
      flags.push({
        key: `${fnId}:cancelled_in_inbox:${main.threadId}`,
        functionId: fnId,
        kind: "status",
        reason: `Invoice ${main.mainRef} was cancelled in hello@ (the Cancel Function label), but the function is still on.`,
        fixes: [{ label: "Cancel the function", kind: "set", field: "status", value: "cancelled" }, { label: "It is still on", kind: "keep" }],
        source: "scan",
      })
    }

    if (main.declined && f.status === "tbc" && upcoming) {
      flags.push({
        key: `${fnId}:declined_in_inbox:${main.threadId}`,
        functionId: fnId,
        kind: "status",
        reason: `The customer turned down ${main.mainRef} in hello@, but the function is still held as TBC.`,
        fixes: [{ label: "Cancel the function", kind: "set", field: "status", value: "cancelled" }, { label: "It is still on", kind: "keep" }],
        source: "scan",
      })
    }

    const inboxKind = new Map(input.inbox.invoices.map((r) => [r.number, r.kind]))
    for (const inv of mine) {
      if (inv.kind === "deposit" && inv.number && inboxKind.get(inv.number) === "balance") {
        flags.push({
          key: `${fnId}:deposit_is_balance:${inv.number}`,
          functionId: fnId,
          kind: "invoice",
          reason: `The deposit has the balance invoice attached (${inv.number}).`,
          detail: `${f.name}. The deposit and the balance may both be pointing at the balance PDF.`,
          fixes: [{ label: "Unlink that PDF", kind: "invoice", invoiceId: inv.id, patch: { number: "", file: "" } }, { label: "Leave it", kind: "keep" }],
          source: "scan",
        })
      }
    }
  }

  // 2b. Money, for every function: what the inbox's bank feed sweep and the
  // Xero payment notices in accounts@ show, against each unpaid invoice.
  for (const f of input.functions) {
    if (f.status === "hidden") continue
    const fnId = f.id
    const list = (linksByFn.get(fnId) ?? []).map((l) => byThread.get(l.threadId)!).filter(Boolean)
    const mine = linesNow.get(fnId) ?? input.invoices.filter((i) => i.functionId === fnId)
    const acc = (input.accounts ?? []).filter((p) => payerMatches(f, p))
    for (const p of acc) paymentLinks.push({ fnId, payment: p })
    const accTotal = acc.reduce((s, p) => s + p.amount, 0)
    const inboxFound = list.map(paymentEvidence).filter(Boolean).sort((a, b) => b!.amount - a!.amount)[0] ?? null
    const found =
      accTotal > 0 && accTotal >= (inboxFound?.amount ?? 0)
        ? { amount: accTotal, how: `Xero payment notice${acc.length > 1 ? "s" : ""} in accounts@ (${acc.map((p) => `${money(p.amount)} on ${dmy(p.at.slice(0, 10))} from ${p.payer}`).join("; ")})`, at: acc.map((p) => p.at).sort().pop() ?? "" }
        : inboxFound
    const stateHow = list.find((b) => ["deposit_paid", "paid", "balance_invoiced"].includes(b.bookingState))
    // Paid marks with less money found are not flagged: the bank feed sweep only
    // ever records the deposit, so "less found" is normal, not a problem.
    //
    // Each dollar is evidence for one invoice only. A notice whose amount is an
    // invoice already marked paid is that invoice's money (a 50% deposit equals
    // the balance, so the deposit's notice must not "pay" the balance too). What
    // is left over is shared out deposit first, then other, then balance.
    const freeNotices = [...acc]
    const paidRows = mine.filter((m) => m.status === "paid")
    for (const m of paidRows) {
      const i = freeNotices.findIndex((p) => Math.abs(p.amount - m.amount) < 0.01)
      if (i >= 0) freeNotices.splice(i, 1)
    }
    let pool = Math.max(0, (found?.amount ?? 0) - paidRows.reduce((s, m) => s + (m.amount || 0), 0))
    const ORDER: Record<string, number> = { deposit: 0, other: 1, balance: 2 }
    const unpaid = mine.filter((m) => m.status !== "paid" && m.source !== "scan").sort((a, b) => (ORDER[a.kind] ?? 1) - (ORDER[b.kind] ?? 1) || a.due.localeCompare(b.due))
    for (const inv of unpaid) {
      let ev: { amount: number; how: string; at?: string } | null = null
      const ni = freeNotices.findIndex((p) => Math.abs(p.amount - inv.amount) < 0.01)
      if (ni >= 0) {
        const exact = freeNotices.splice(ni, 1)[0]
        ev = { amount: exact.amount, how: `Xero payment notice in accounts@: ${money(exact.amount)} on ${dmy(exact.at.slice(0, 10))} from ${exact.payer}`, at: exact.at }
        pool = Math.max(0, pool - exact.amount)
      } else if (found && pool > 0.005) {
        const take = Math.min(pool, inv.amount)
        ev = { amount: take, how: found.how, at: found.at }
        pool -= take
      } else if (stateHow && (inv.kind === "deposit" || stateHow.bookingState === "paid")) {
        ev = { amount: 0, how: `the inbox marked ${stateHow.mainRef} "${stateHow.bookingState.replace("_", " ")}"` }
      }
      const od = overdueCheck(inv, f.name, today, ev, "scan")
      if (od) flags.push(od)
      else if (inv.amount > 0 && ev && ev.amount >= inv.amount - 0.005) {
        flags.push({
          key: `${fnId}:paid_found:${inv.id}`,
          functionId: fnId,
          kind: "payment",
          reason: `${inv.kind === "deposit" ? "Deposit" : inv.kind === "balance" ? "Balance" : "Invoice"} shows unpaid, but the money was found: ${ev.how}.`,
          detail: `${f.name}. ${money(inv.amount)}${inv.due ? `, due ${dmy(inv.due)}` : ""}.`,
          fixes: [{ label: "Mark paid", kind: "invoice", invoiceId: inv.id, patch: { status: "paid", paidHow: ev.how, paidAt: ev.at ?? "" } }, { label: "Leave unpaid", kind: "keep" }],
          source: "scan",
        })
      }
    }
    const claimed = list.flatMap((b) => b.claimed)
    if (claimed.length && !found) {
      flags.push({
        key: `${fnId}:says_paid:${claimed.map((c) => c.at).sort().pop()}`,
        functionId: fnId,
        kind: "says_paid",
        reason: `The customer says they paid${claimed[0].amount ? ` ${money(claimed[0].amount)}` : ""}, but no payment has been found yet.`,
        detail: "Check the bank feed or ask for the remittance.",
        fixes: [{ label: "Found it", kind: "keep" }],
        source: "scan",
      })
    }
  }

  // Wrong PDFs: a reference on a function that belongs to someone else's booking.
  for (const w of wrongRefs) {
    const f = fnById.get(w.fnId)
    const row = input.invoices.find((i) => i.functionId === w.fnId && i.number === w.ref)
    flags.push({
      key: `${w.fnId}:wrong_ref:${w.ref}`,
      functionId: w.fnId,
      kind: "invoice",
      reason: `The ${row?.kind ?? "invoice"} PDF on this function is ${w.ref}, which is ${w.belongsTo || "another customer"}'s invoice${w.date ? ` (${dmy(w.date)})` : ""}.`,
      detail: f ? `${f.name}, ${dmy(f.date)}. The wrong file was attached in Georgia's app.` : "",
      fixes: row ? [{ label: "Unlink that PDF", kind: "invoice", invoiceId: row.id, patch: { number: "", file: "" } }, { label: "Leave it", kind: "keep" }] : [{ label: "Leave it", kind: "keep" }],
      source: "scan",
    })
  }

  // 3. Confirmed functions with no invoice anywhere.
  for (const f of input.functions) {
    if (f.status !== "confirmed" || !f.date || f.date < today) continue
    const hasInv = input.invoices.some((i) => i.functionId === f.id) || linksByFn.has(f.id)
    if (!hasInv) {
      flags.push({
        key: `${f.id}:no_invoice`,
        functionId: f.id,
        kind: "no_invoice",
        reason: "Confirmed, but no invoice has been found for it in hello@.",
        detail: "Send the deposit invoice, or tell the scan which invoice it is by adding the TARTE number.",
        fixes: [{ label: "Invoice is sorted", kind: "keep" }],
        source: "scan",
      })
    }
  }

  // 3b. Two functions holding one hello@ booking: the enquiry someone pressed "Make it a
  // function" on, and the one added by hand. The invoices went to the other one.
  for (const f of input.functions) {
    if (f.status === "hidden" || f.status === "cancelled" || linksByFn.has(f.id) || (f.date && f.date < today)) continue
    const l = links.find((x) => f.threads.includes(x.threadId) && x.fnId !== f.id)
    const other = l && fnById.get(l.fnId)
    if (!other || other.status === "cancelled") continue
    // Two days invoiced on the same emails are two functions, each on its own day.
    const b = byThread.get(l.threadId)
    if (b && f.date && f.date !== other.date && [...b.invoices.map((i) => validDay(i.editable?.event_date)), ...b.drafts.map((d) => d.date)].includes(f.date)) continue
    flags.push({
      key: `${f.id}:same_booking:${other.id}`,
      functionId: f.id,
      kind: "duplicate",
      reason: `Same hello@ booking as "${other.name}"${other.date ? ` on ${dmy(other.date)}` : ""}, which has its invoices.`,
      detail: "Keep that one and hide this.",
      fixes: [{ label: "Hide this one", kind: "hide" }, { label: "They are different", kind: "keep" }],
      source: "scan",
    })
  }

  // 4. Sent from hello@ with a day still to come, not in Functions yet: new functions.
  const creates: ScanPlan["creates"] = []
  // Hidden by a person ("Not a function"): never made again. The daily check still lists it if money or a yes came in.
  const hiddenBy = (b: InboxBooking) => input.functions.filter((f) => f.status === "hidden" && f.threads.includes(b.threadId))
  // What each one might be, against the functions as this scan leaves them (one may just have moved to another day).
  const changed = new Map(updates.map((u) => [u.fnId, Object.fromEntries([...u.changes.map((c) => [c.field, c.to]), ["refs", u.refs], ["threads", u.threads]])]))
  const now = live.map((f) => ({ ...f, ...changed.get(f.id) }) as PlanFn)
  const maybeOf = new Map<string, Omit<MaybeSame, "threadId">>()
  for (const b of bookings) {
    const m = linkedThreads.has(b.threadId) ? null : maybeSame(now, b)
    if (m) maybeOf.set(b.threadId, m)
  }
  // Booked ones first, so of two that may be the same the one with money in is the one made. Those that
  // might be a function already on go last: only for a certain match with one being made now.
  const waiting = bookings
    .filter((b) => !linkedThreads.has(b.threadId) && isFunctionInvoice(b, today) && !hiddenBy(b).length)
    .sort((a, b) => Number(maybeOf.has(a.threadId)) - Number(maybeOf.has(b.threadId)) || Number(isBooked(b, today)) - Number(isBooked(a, today)) || b.rank - a.rank)
  const asFn = (c: ScanPlan["creates"][number]): FnLite => ({ id: c.tempId, ...c.fn })
  for (const b of waiting) {
    // The same email address on the same day, two threads (save the date + live): one function.
    const sure = certainMatch(creates.map(asFn), b)
    const twin = sure ? creates.find((c) => c.tempId === sure.f.id) : undefined
    if (twin) {
      twin.fn.refs = [...new Set([...twin.fn.refs, ...b.refs])].sort()
      twin.fn.threads = [...new Set([...twin.fn.threads, b.threadId])]
      twin.others.push(b)
      const booked = isBooked(b, today) || twin.fn.status === "confirmed"
      const all = [twin.booking, ...twin.others]
      const stands = primaryBooking(all)!
      if (stands !== twin.booking) {
        const keep = { refs: twin.fn.refs, threads: twin.fn.threads }
        twin.booking = stands
        twin.others = all.filter((x) => x !== stands)
        twin.fn = { ...functionFromBooking(stands), ...keep }
      }
      // The save-the-date is paid and the quote after it is not answered yet: it is still booked.
      if (booked) twin.fn.status = "confirmed"
      continue
    }
    if (maybeOf.has(b.threadId)) continue
    // Looks like one being made in this same run: a person decides.
    const like = maybeSame(creates.map(asFn), b)
    if (like) {
      maybeOf.set(b.threadId, like)
      continue
    }
    creates.push({ tempId: `new:${b.threadId}`, booking: b, others: [], fn: functionFromBooking(b) })
  }
  for (const c of creates) {
    const b = c.booking
    flags.push({
      key: `${c.tempId}:new_from_inbox`,
      functionId: c.tempId,
      kind: "new",
      reason: c.fn.status === "confirmed" ? `New from invoice ${b.mainRef}: booked in hello@ but was not in Georgia's app.` : `New from invoice ${b.mainRef}: sent from hello@, not confirmed or paid yet, so it shows as TBC.`,
      detail: [b.pkg, b.pax ? `${b.pax} guests` : "", b.paid > 0 ? `${money(b.paid)} paid` : ""].filter(Boolean).join(", "),
      fixes: [{ label: "Looks right", kind: "keep" }, { label: "Not a function", kind: "hide" }],
      source: "scan",
    })
    const pseudo = { id: c.tempId, name: c.fn.name, date: c.fn.date, arrive: "", start: c.fn.start, finish: c.fn.finish, pax: c.fn.pax, status: c.fn.status, oldStatus: "" }
    flags.push(...rowChecks(pseudo, today, "scan"))
    for (const row of moneyLines(b, [], true).adds) newInvoices.push({ functionId: c.tempId, ...row })
  }

  // 5. Enquiries: open quotes, and new enquiries not yet linked to a function.
  const enquiries: ScanPlan["enquiries"] = []
  const since = addDays(today, -(input.enquiryDays ?? 45))
  const createdThreads = new Set(creates.flatMap((c) => c.fn.threads))
  const quoteThreads = new Map<string, InboxBooking>()
  for (const b of bookings) if (!linkedThreads.has(b.threadId) && !createdThreads.has(b.threadId) && isOpenQuote(b) && b.createdAt.slice(0, 10) >= since) quoteThreads.set(b.threadId, b)
  const seenThread = new Set<string>()
  for (const b of quoteThreads.values()) {
    seenThread.add(b.threadId)
    const ex = input.enquiries.find((e) => e.threadId === b.threadId)
    enquiries.push({ threadId: b.threadId, existingId: ex?.id ?? null, status: "quote_sent", name: b.name || b.mainRef, email: b.email, pax: b.pax, date: b.date, space: b.space || b.venue, receivedAt: b.createdAt, lastAt: b.createdAt, ref: b.mainRef })
  }
  for (const e of input.inbox.enquiries) {
    if (!e.threadId || seenThread.has(e.threadId) || linkedThreads.has(e.threadId) || createdThreads.has(e.threadId)) continue
    if (e.createdAt.slice(0, 10) < since) continue
    if (input.functions.some((f) => f.threads.includes(e.threadId))) continue
    const status = enquiryStatus(e, false)
    if (!status) continue
    seenThread.add(e.threadId)
    const ex = input.enquiries.find((q) => q.threadId === e.threadId)
    if (!ex && status === "declined") continue
    enquiries.push({ threadId: e.threadId, existingId: ex?.id ?? null, status, name: e.name || "Enquiry", email: e.email, pax: e.pax, date: e.date, space: e.venue === "tea_garden" ? "Tea Garden" : e.venue === "beach_house" ? "Beach House" : "", receivedAt: e.createdAt, lastAt: e.lastAt ?? "", ref: "" })
  }

  // 6. The hello@ calendar: holds and bookings with no function make one, and
  // whatever is left over is the daily check.
  const linkedRefs = new Map(updates.map((u) => [u.fnId, u]))
  const intakeFns: IntakeFn[] = [
    ...input.functions.map((f) => {
      const up = linkedRefs.get(f.id)
      const at = (k: "date" | "start" | "status" | "pax" | "space" | "venue") => up?.changes.find((c) => c.field === k)?.to
      return {
        ...f,
        date: String(at("date") ?? f.date),
        start: String(at("start") ?? f.start),
        status: String(at("status") ?? f.status),
        space: String(at("space") ?? f.space),
        venue: String(at("venue") ?? f.venue),
        pax: (at("pax") as number | undefined) ?? f.pax,
        refs: up?.refs ?? f.refs,
        hasInvoice: !!up,
      }
    }),
    ...creates.map((c) => ({ id: c.tempId, name: c.fn.name, date: c.fn.date, start: c.fn.start, finish: c.fn.finish, pax: c.fn.pax, venue: c.fn.venue, space: c.fn.space, status: c.fn.status, refs: c.fn.refs, source: "scan", manual: [], customerName: c.fn.customerName, hasInvoice: true })),
  ]
  const intake: Intake = input.calendar
    ? planCalendar({ from: today, to: addDays(today, CALENDAR_AHEAD_DAYS), functions: intakeFns, events: input.calendar, others: input.groups })
    : { creates: [], updates: [], flags: [], missing: [], covered: [] }
  flags.push(...intake.flags)
  for (const c of intake.creates) {
    flags.push(flagNewFromCalendar(c))
    flags.push(...rowChecks({ id: c.id, name: c.name, date: c.date, arrive: "", start: c.start, finish: c.finish, pax: c.pax, status: c.status, oldStatus: "" }, today, "scan"))
  }

  // 7. The daily check: every invoice with a day still to come that is on no
  // function, with the reason. Nothing is left out in silence.
  const dismissed = new Set(input.dismissed ?? [])
  const missing: MissingItem[] = [...intake.missing, ...(input.doubts ?? [])]
  const isOn = (f: PlanFn) => f.status !== "cancelled" && f.status !== "hidden"
  for (const b of bookings) {
    const booked = isBooked(b, today)
    const list = (kind: MissingItem["kind"], why: string, words: string, canAdd: boolean, more: { fnId?: string; same?: boolean; ref?: string; date?: string } = {}) => {
      const date = more.date ?? b.date
      const ref = more.ref ?? b.mainRef
      missing.push({ key: checkKey(`inv:${ref}`, { why, fnId: more.fnId, date, booked }), date, text: `${ref} ${b.name} (${words})`, kind, canAdd: canAdd && !!date, ...(more.same ? { fnId: more.fnId } : {}) })
    }

    // Another deposit invoice on the same emails, for another day still to come: moved, or a second event? No function is on that day.
    for (const i of b.invoices) {
      const day = validDay(i.editable?.event_date)
      if (i.kind !== "standard" || i.number === b.mainRef || i.cancelled || b.superseded.includes(i.number) || !day || day < today || day === b.date) continue
      if (now.some((f) => isOn(f) && f.date === day && f.threads.includes(b.threadId))) continue
      list("check", "otherday", `the same emails have a newer invoice, ${b.mainRef}${b.date ? `, for ${shortDay(b.date)}` : ""}: if this day is still on too, add it`, true, { ref: i.number, date: day })
    }

    // A newer one on the same emails that nobody can say was sent: it changes nothing yet, and that is said.
    for (const d of b.cancelled ? [] : b.drafts) {
      const ahead = d.date >= today
      if (!ahead && (b.date ? b.date < today : !!d.date || b.createdAt.slice(0, 10) < since)) continue
      const other = ahead && d.date !== b.date
      if (other && now.some((f) => isOn(f) && f.date === d.date && f.threads.includes(b.threadId))) continue
      const has = `${b.mainRef}${b.date ? ` for ${shortDay(b.date)}` : ""}`
      list("check", "draft", other ? `not seen sent yet, and the same emails have ${has}: if the booking moved, change its day; if it is a second one, add it` : `not seen sent yet, so ${has} still stands: send it, or tick it off here if it is not needed`, other, { ref: d.number, date: ahead ? d.date : b.date })
    }

    if (b.date && b.date < today) continue
    const on = links.find((l) => l.threadId === b.threadId)
    const linked = on && fnById.get(on.fnId)
    if (linked?.status === "cancelled") {
      // The function for this very booking was cancelled here. Money since then is news.
      if (!linked.cancelledAt) {
        list("check", "notime", NO_CANCEL_TIME, true, { fnId: linked.id })
        continue
      }
      const later = [...b.verified, ...b.claimed].some((p) => !!p.at && Date.parse(p.at) > Date.parse(linked.cancelledAt!))
      list(later ? "check" : "off", later ? "paidafter" : "cancelled", later ? "cancelled in Functions, and money came in after that" : "cancelled in Functions", true, { fnId: linked.id })
      continue
    }
    if (on || createdThreads.has(b.threadId)) {
      // On, and an earlier function for the same email thread was cancelled here.
      for (const g of input.functions) {
        if (g.status !== "cancelled" || !g.threads.includes(b.threadId) || (g.date === b.date && !bookedAgain(g, depositNumbers(b)))) continue
        list("check", "again", `cancelled in Functions${g.date ? ` on ${shortDay(g.date)}` : ""}, then booked again in hello@, so it is on`, false, { fnId: g.id })
      }
      // On a function that is on another day: two threads for one booking that moved. Which day is a flag when a person typed it, else said here.
      const f = now.find((x) => x.id === on?.fnId)
      if (f && !b.cancelled && b.date && f.date && f.date !== b.date && !flags.some((x) => x.key === `${f.id}:date:${b.date}`) && !now.some((x) => isOn(x) && x.date === b.date && x.threads.includes(b.threadId)))
        list("check", "movedday", `on "${plain(f.name, 80)}", which is on ${shortDay(f.date)} now: if this day is still on too, add it`, true, { fnId: f.id })
      continue
    }
    const like = maybeOf.get(b.threadId)
    const hid = hiddenBy(b)
    const old = !b.date && !booked && b.paid <= 0 && !b.confirmed && b.createdAt.slice(0, 10) < since
    if (b.cancelled) list("off", "cancelled", "cancelled in hello@", false)
    else if (hid.length && !booked && hid.some((f) => !b.date || f.date === b.date)) list("off", "hidden", "hidden in Functions", true)
    else if (hid.length) list("invoice", "hidden", booked ? "booked in hello@, but hidden in Functions" : `hidden in Functions${hid[0].date ? ` on ${shortDay(hid[0].date)}` : ""}, now on this day`, true)
    else if (b.declined && !booked) list("off", "declined", "the customer said no", false)
    else if (old) list("off", "old", "no event date on the invoice, over six weeks old", false)
    else if (like) list("check", "same", `might be the same booking as "${plain(like.name, 80)}": ${like.why}`, true, { fnId: like.fnId, same: true })
    else if (!b.date) list("invoice", "noday", "no event date on the invoice", false)
    else list("invoice", "unsent", "not seen sent from hello@ yet", true)
  }
  missing.sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999") || a.text.localeCompare(b.text))

  const open = flags.filter((f) => f.source === "scan")
  return {
    updates,
    creates,
    newInvoices,
    invoicePatches,
    replacedInvoices,
    calendarCreates: intake.creates,
    calendarUpdates: intake.updates,
    calendarCovered: intake.covered,
    missing: missing.filter((m) => !dismissed.has(m.key)),
    flags: open,
    paymentLinks,
    enquiries,
    stats: {
      inboxBookings: bookings.length,
      linked: links.length,
      linkedByThread: links.filter((l) => l.how === "thread").length,
      linkedByEmail: links.filter((l) => l.how === "email").length,
      maybeSame: missing.filter((m) => m.kind === "check").length,
      newFunctions: creates.length,
      fromCalendar: intake.creates.length,
      notInFunctions: missing.filter((m) => !dismissed.has(m.key)).length,
      newInvoices: newInvoices.length,
      enquiries: enquiries.length,
      flags: open.length,
    },
  }
}
