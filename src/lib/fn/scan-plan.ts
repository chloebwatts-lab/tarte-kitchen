/**
 * One run of the Functions scan as a plan: what to fill, create, link and
 * flag. Pure, so the first test import report and the hourly scan are the
 * same code, and the rules are unit tested. scan.ts applies the plan.
 */

import { duplicateChecks, overdueCheck, rowChecks, type FlagDraft } from "./flags"
import {
  bookingsFromInbox,
  compareWithInvoice,
  enquiryStatus,
  functionFromBooking,
  isBooked,
  isOpenQuote,
  linkBookings,
  paymentEvidence,
  primaryBooking,
  type EnquiryRow,
  type FieldChange,
  type FnLite,
  type InboxBooking,
  type InboxInvoiceRow,
  type InboxPaymentRow,
  type MatchHow,
  type AccountsPayment,
  payerMatches,
} from "./match"
import { addDays, dmy, money, nameWords } from "./shared"

export interface PlanFn extends FnLite {
  arrive: string
  oldStatus: string
  scanSeen: Record<string, unknown> | null
  dietText: string
  extras: string
  eventType: string
  source: string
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
}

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
  creates: { tempId: string; booking: InboxBooking; fn: ReturnType<typeof functionFromBooking> }[]
  newInvoices: NewInvoice[]
  /** Scan-owned invoice fields: number on an unnumbered row, money seen. */
  invoicePatches: { id: string; patch: { number?: string; paidAmount?: number; status?: string; paidHow?: string } }[]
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
 * or the inbox's own booking state.
 */
export function rowFromInbox(b: InboxBooking, inv: InboxInvoiceRow): Omit<NewInvoice, "functionId"> {
  const kind = KIND_OF[inv.kind] ?? "other"
  const state = b.bookingState
  if (kind === "balance") {
    // As the inbox's balance PDF: that invoice's own total less what came in for the deposit
    // (or less the deposit asked for, before any money is seen).
    const less = b.saveTheDate ? 0 : b.paid > 0 ? Math.min(b.paid, b.deposit) : b.deposit
    const amount = Math.max(0, Math.round((inv.amount - less) * 100) / 100)
    const byMoney = b.paid > 0 && inv.amount > 0 && b.paid >= inv.amount - 0.005
    const paid = byMoney || state === "paid"
    return {
      kind,
      number: inv.number,
      amount,
      paidAmount: Math.max(0, Math.round((b.paid - less) * 100) / 100),
      status: paid ? "paid" : "outstanding",
      paidHow: paid ? (byMoney ? "Xero bank feed or verified payment (inbox)" : `the inbox marked ${b.mainRef} paid`) : "",
      label: `Balance (${money(inv.amount)} less deposit)${inv.sentSeen ? "" : ", not seen sent yet"}`,
    }
  }
  const amount = b.saveTheDate ? inv.amount : b.deposit
  const byMoney = b.paid > 0 && b.paid >= amount - 0.005
  const byState = ["deposit_paid", "paid", "balance_invoiced"].includes(state)
  return {
    kind,
    number: inv.number,
    amount,
    paidAmount: Math.min(b.paid, amount),
    status: byMoney || byState ? "paid" : "outstanding",
    paidHow: byMoney ? "Xero bank feed (inbox)" : byState ? `the inbox marked ${b.mainRef} "${state.replace("_", " ")}"` : "",
    label: b.saveTheDate ? "Save the date deposit" : b.depositPct ? `Deposit (${b.depositPct}% of ${money(b.total)})` : "Deposit",
  }
}

export function planScan(input: ScanInput): ScanPlan {
  const { today } = input
  const bookings = bookingsFromInbox(input.inbox.invoices, input.inbox.payments)
  const byThread = new Map(bookings.map((b) => [b.threadId, b]))
  const live = input.functions.filter((f) => f.status !== "hidden")
  const { links, wrongRefs } = linkBookings(live, bookings)
  const linkedThreads = new Set(links.map((l) => l.threadId))
  const flags: FlagDraft[] = []
  const updates: FnUpdate[] = []
  const newInvoices: NewInvoice[] = []
  const invoicePatches: ScanPlan["invoicePatches"] = []
  const fnById = new Map(input.functions.map((f) => [f.id, f]))
  const paymentLinks: ScanPlan["paymentLinks"] = []

  // 1. Every function on its own: impossible values, TBC, Georgia's oddities.
  for (const f of input.functions) flags.push(...rowChecks(f, today, "scan"))
  flags.push(...duplicateChecks(input.functions.map((f) => ({ ...f, words: nameWords(f.name) })), "scan"))

  // 2. Functions the inbox knows: compare, fill, link invoices, check money.
  const linksByFn = new Map<string, { threadId: string; how: MatchHow }[]>()
  for (const l of links) linksByFn.set(l.fnId, [...(linksByFn.get(l.fnId) ?? []), { threadId: l.threadId, how: l.how }])
  for (const [fnId, ls] of linksByFn) {
    const f = fnById.get(fnId)!
    const list = ls.map((l) => byThread.get(l.threadId)!).filter(Boolean)
    const main = primaryBooking(list)!
    const how = ls.find((l) => l.threadId === main.threadId)?.how ?? ls[0].how
    const cmp = compareWithInvoice(f, main, f.scanSeen)
    // Disagreements on a function that has been and gone change nothing now: fill only.
    if (!f.date || f.date >= today) flags.push(...cmp.flags)
    const extra: FieldChange[] = []
    if (!f.dietText && main.dietaries) extra.push({ field: "dietText", from: "", to: main.dietaries })
    if (!f.extras && main.addOns) extra.push({ field: "extras", from: "", to: main.addOns })
    if (!f.eventType && main.eventType) extra.push({ field: "eventType", from: "", to: main.eventType })
    const refs = [...new Set([...f.refs, ...list.flatMap((b) => b.refs)])].sort()
    const threads = [...new Set([...f.threads, ...list.map((b) => b.threadId)])]
    updates.push({ fnId, changes: [...cmp.fill, ...extra], refs, threads, seen: cmp.seen, how, mainRef: main.mainRef })

    if (how === "day_pax") {
      flags.push({
        key: `${fnId}:linked_by_day:${main.threadId}`,
        functionId: fnId,
        kind: "link",
        reason: `Linked to invoice ${main.mainRef} (${main.name}) by the day and guest count only. The names do not match.`,
        detail: "Check it is the same booking.",
        fixes: [{ label: "Same booking", kind: "keep" }],
        source: "scan",
      })
    }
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

    // Invoices: link numbers, add the ones the function does not have (from the
    // booking that stands for it), check money.
    const mine = input.invoices.filter((i) => i.functionId === fnId)
    for (const inv of main.invoices) {
      const row = mine.find((m) => m.number === inv.number)
      const want = rowFromInbox(main, inv)
      if (row) {
        if (row.source === "scan") {
          // A line the scan made follows the inbox, except what a person set on it (never overwritten).
          const mineManual = row.manual ?? []
          const patch: ScanPlan["invoicePatches"][number]["patch"] = {}
          if (!mineManual.includes("paidAmount") && Math.abs(row.paidAmount - want.paidAmount) > 0.005) patch.paidAmount = want.paidAmount
          if (!mineManual.includes("status") && row.status !== "paid" && want.status === "paid") Object.assign(patch, { status: "paid", paidHow: want.paidHow })
          if (Object.keys(patch).length) invoicePatches.push({ id: row.id, patch })
        }
        continue
      }
      const open = mine.filter((m) => m.kind === want.kind && !m.number && !invoicePatches.some((p) => p.id === m.id))
      const sameKind = main.invoices.filter((x) => (KIND_OF[x.kind] ?? "other") === want.kind)
      if (open.length === 1 && sameKind.length === 1) {
        invoicePatches.push({ id: open[0].id, patch: { number: inv.number } })
        continue
      }
      if (mine.some((m) => m.kind === want.kind && m.source !== "scan")) continue
      if (want.kind === "balance" && want.amount <= 0) continue
      if (newInvoices.some((n) => n.functionId === fnId && n.number === inv.number)) continue
      newInvoices.push({ functionId: fnId, ...want })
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
    const mine = input.invoices.filter((i) => i.functionId === fnId)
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

  // 4. Booked in the inbox, not in Functions yet: new functions.
  const creates: ScanPlan["creates"] = []
  for (const b of bookings) {
    if (linkedThreads.has(b.threadId) || !isBooked(b, today)) continue
    // Same customer, same day, two threads (save the date + live): one function.
    const twin = creates.find((c) => c.booking.date === b.date && (c.booking.email === b.email || c.booking.name.toLowerCase() === b.name.toLowerCase()))
    if (twin) {
      twin.fn.refs = [...new Set([...twin.fn.refs, ...b.refs])].sort()
      twin.fn.threads = [...new Set([...twin.fn.threads, b.threadId])]
      if (b.rank > twin.booking.rank && b.pax && !b.saveTheDate) {
        const keep = { refs: twin.fn.refs, threads: twin.fn.threads }
        twin.booking = b
        twin.fn = { ...functionFromBooking(b), ...keep }
      }
      continue
    }
    const tempId = `new:${b.threadId}`
    creates.push({ tempId, booking: b, fn: functionFromBooking(b) })
  }
  for (const c of creates) {
    const b = c.booking
    flags.push({
      key: `${c.tempId}:new_from_inbox`,
      functionId: c.tempId,
      kind: "new",
      reason: `New from invoice ${b.mainRef}: booked in hello@ but was not in Georgia's app.`,
      detail: [b.pkg, b.pax ? `${b.pax} guests` : "", b.paid > 0 ? `${money(b.paid)} paid` : ""].filter(Boolean).join(", "),
      fixes: [{ label: "Looks right", kind: "keep" }, { label: "Not a function", kind: "hide" }],
      source: "scan",
    })
    const pseudo = { id: c.tempId, name: c.fn.name, date: c.fn.date, arrive: "", start: c.fn.start, finish: c.fn.finish, pax: c.fn.pax, status: c.fn.status, oldStatus: "" }
    flags.push(...rowChecks(pseudo, today, "scan"))
    for (const inv of b.invoices) {
      const row = rowFromInbox(b, inv)
      if (row.kind === "balance" && row.amount <= 0) continue
      newInvoices.push({ functionId: c.tempId, ...row })
    }
  }

  // 5. Enquiries: open quotes, and new enquiries not yet linked to a function.
  const enquiries: ScanPlan["enquiries"] = []
  const since = addDays(today, -(input.enquiryDays ?? 45))
  const createdThreads = new Set(creates.flatMap((c) => c.fn.threads))
  const quoteThreads = new Map<string, InboxBooking>()
  for (const b of bookings) if (!linkedThreads.has(b.threadId) && !createdThreads.has(b.threadId) && isOpenQuote(b, today)) quoteThreads.set(b.threadId, b)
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

  const open = flags.filter((f) => f.source === "scan")
  return {
    updates,
    creates,
    newInvoices,
    invoicePatches,
    flags: open,
    paymentLinks,
    enquiries,
    stats: {
      inboxBookings: bookings.length,
      linked: links.length,
      linkedByRef: links.filter((l) => l.how === "ref" || l.how === "thread").length,
      linkedByEmail: links.filter((l) => l.how === "email").length,
      linkedByName: links.filter((l) => l.how === "name").length,
      linkedByDayPax: links.filter((l) => l.how === "day_pax").length,
      newFunctions: creates.length,
      newInvoices: newInvoices.length,
      enquiries: enquiries.length,
      flags: open.length,
    },
  }
}
