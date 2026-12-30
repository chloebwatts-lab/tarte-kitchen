/**
 * "Needs review" flags (Shawna's Step 2 and Step 5): every problem is raised
 * with its reason and never fixed silently. A flag carries one-tap fixes a
 * manager can apply. Pure: the checks here read rows, not the database.
 */

import { addDays, clock, daysBetween, dmy, likelyPm, minutesOf } from "./shared"

/** Fields a flag fix may set on a function. */
export const FIXABLE_FIELDS = ["date", "arrive", "start", "finish", "pax", "name", "style", "space", "venue", "customerName", "customerEmail", "status"] as const
export type FixField = (typeof FIXABLE_FIELDS)[number]

export type FlagFix =
  | { label: string; kind: "set"; field: FixField; value: string | number | null }
  | { label: string; kind: "invoice"; invoiceId: string; patch: { status?: "paid" | "outstanding"; paidHow?: string; paidAt?: string; number?: string; file?: string } }
  | { label: string; kind: "package"; packageId: string; patch: { unit?: "pp" | "each" } }
  | { label: string; kind: "hide" }
  | { label: string; kind: "keep" }

export interface FlagDraft {
  key: string
  functionId: string
  enquiryId?: string
  kind: string
  reason: string
  detail?: string
  fixes?: FlagFix[]
  source: "import" | "scan"
}

export interface FnRowForChecks {
  id: string
  name: string
  date: string
  arrive: string
  start: string
  finish: string
  pax: number | null
  status: string
  oldStatus: string
}

/** Functions this far ahead or more are "years out" (Shawna: dates years out). */
export const FAR_DAYS = 400

/**
 * The checks that need nothing but the function itself: impossible values,
 * missing details (shown TBC), and Georgia's own oddities. `today` is a
 * Brisbane day. Past functions are checked too; the screens show those apart.
 */
export function rowChecks(f: FnRowForChecks, today: string, source: FlagDraft["source"]): FlagDraft[] {
  const out: FlagDraft[] = []
  if (f.status === "hidden" || f.status === "cancelled") return out
  const key = (k: string, sig = "") => `${f.id}:${k}${sig ? `:${sig}` : ""}`

  if (f.id.startsWith("00000000-0000-0000-0000-")) {
    out.push({
      key: key("sample"),
      functionId: f.id,
      kind: "sample",
      reason: "Sample row from when Georgia's app was set up, probably not a real function.",
      detail: "Its id is one of the three test rows her setup script made. Hide it if it is not real.",
      fixes: [{ label: "Hide it", kind: "hide" }, { label: "It is real", kind: "keep" }],
      source,
    })
  }

  if (f.date && daysBetween(today, f.date) >= FAR_DAYS) {
    const yearEarlier = `${Number(f.date.slice(0, 4)) - 1}${f.date.slice(4)}`
    out.push({
      key: key("far", f.date),
      functionId: f.id,
      kind: "date",
      reason: `Dated ${dmy(f.date)}, more than a year away. Typo in the year?`,
      fixes: [
        ...(yearEarlier > today ? [{ label: `Change to ${dmy(yearEarlier)}`, kind: "set" as const, field: "date" as const, value: yearEarlier }] : []),
        { label: `Keep ${dmy(f.date)}`, kind: "keep" },
      ],
      source,
    })
  }

  if (f.pax != null && f.pax > 0 && f.pax <= 2) {
    out.push({
      key: key("pax_low", String(f.pax)),
      functionId: f.id,
      kind: "pax",
      reason: `${f.pax} guest${f.pax === 1 ? "" : "s"}. Functions start at 12, so this is probably not the real number.`,
      detail: "Order numbers are worked out from guests, so they are wrong until this is fixed.",
      fixes: [{ label: "Keep it", kind: "keep" }],
      source,
    })
  }

  // Times on a function that has been and gone change nothing now.
  const upcoming = !f.date || f.date >= today
  const pm = upcoming ? likelyPm(f.start, f.finish) : ""
  if (!upcoming) {
    // no time checks
  } else if (pm) {
    out.push({
      key: key("finish", f.finish),
      functionId: f.id,
      kind: "time",
      reason: `Finishes at ${clock(f.finish)}, before it starts at ${clock(f.start)}.`,
      detail: "Georgia's app took times on a 12 hour clock, so this is most likely the afternoon.",
      fixes: [{ label: `Use ${clock(pm)}`, kind: "set", field: "finish", value: pm }],
      source,
    })
  } else {
    const s = minutesOf(f.start)
    const e = minutesOf(f.finish)
    if (s != null && e != null && e <= s) {
      out.push({
        key: key("finish", f.finish),
        functionId: f.id,
        kind: "time",
        reason: `Finishes at ${clock(f.finish)}, not after it starts at ${clock(f.start)}.`,
        source,
      })
    }
  }

  const a = minutesOf(f.arrive)
  const s = minutesOf(f.start)
  if (upcoming && a != null && s != null && a > s) {
    out.push({ key: key("arrive", f.arrive), functionId: f.id, kind: "time", reason: `Guests arrive at ${clock(f.arrive)}, after the ${clock(f.start)} start.`, source })
  }

  if (f.oldStatus === "completed" && f.date && f.date > today) {
    out.push({
      key: key("completed_future"),
      functionId: f.id,
      kind: "status",
      reason: `Marked completed in Georgia's app, but it is on ${dmy(f.date)}, still to come.`,
      detail: "Check it is a real booking and still on.",
      fixes: [{ label: "It is on", kind: "keep" }, { label: "Cancel it", kind: "set", field: "status", value: "cancelled" }],
      source,
    })
  }

  // Missing details show as TBC; only upcoming ones need chasing.
  if (f.date >= today || !f.date) {
    const missing = [!f.date && "date", !f.start && "start time", !f.pax && "guests"].filter(Boolean) as string[]
    if (missing.length) {
      out.push({
        key: key("tbc", missing.join("+")),
        functionId: f.id,
        kind: "tbc",
        reason: `No ${missing.join(", ")} yet, so it shows as TBC.`,
        source,
      })
    }
  }
  return out
}

/** Two rows that look like the same function (same day, a shared name word). */
export function duplicateChecks(rows: (FnRowForChecks & { words: string[] })[], source: FlagDraft["source"]): FlagDraft[] {
  const out: FlagDraft[] = []
  const live = rows.filter((r) => r.date && r.status !== "hidden" && r.status !== "cancelled")
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i]
      const b = live[j]
      const shared = a.words.filter((w) => b.words.includes(w)).length
      // Two words in common (Joshua Walker twice), or one word and the same start time.
      if (a.date !== b.date || !(shared >= 2 || (shared >= 1 && !!a.start && a.start === b.start))) continue
      const [x, y] = [a, b].sort((p, q) => p.id.localeCompare(q.id))
      out.push({
        key: `${x.id}:duplicate:${y.id}`,
        functionId: x.id,
        kind: "duplicate",
        reason: `Looks like the same function twice on ${dmy(a.date)}: "${x.name}" and "${y.name}".`,
        detail: `Keep one and hide the other. Other id: ${y.id}`,
        fixes: [{ label: "Hide this one", kind: "hide" }, { label: "They are different", kind: "keep" }],
        source,
      })
    }
  }
  return out
}

export interface InvoiceForChecks {
  id: string
  functionId: string
  kind: string
  amount: number
  due: string
  status: string
  number: string
  file: string
}

/**
 * Overdue: unpaid, has an amount, due date passed. `paidElsewhere` is what the
 * inbox and accounts@ show for that invoice; when money was found the flag
 * says so instead of "overdue" (Shawna: check accounts@ before alerting).
 */
export function overdueCheck(
  inv: InvoiceForChecks,
  fnName: string,
  today: string,
  paidElsewhere: { amount: number; how: string; at?: string } | null,
  source: FlagDraft["source"]
): FlagDraft | null {
  if (inv.status === "paid" || !(inv.amount > 0) || !inv.due || inv.due >= today) return null
  const what = `${inv.kind === "other" ? "Invoice" : inv.kind === "deposit" ? "Deposit" : "Balance"}${inv.number ? ` ${inv.number}` : ""}`
  if (paidElsewhere && paidElsewhere.amount <= 0 && paidElsewhere.how) {
    return {
      key: `${inv.functionId}:paid_found:${inv.id}`,
      functionId: inv.functionId,
      kind: "payment",
      reason: `${what} shows unpaid, but ${paidElsewhere.how}.`,
      detail: `${fnName}. Due ${dmy(inv.due)}, $${inv.amount}. No amount was matched in the bank feed, so check Xero before marking it paid.`,
      fixes: [{ label: "Mark paid", kind: "invoice", invoiceId: inv.id, patch: { status: "paid", paidHow: paidElsewhere.how } }, { label: "Leave unpaid", kind: "keep" }],
      source,
    }
  }
  if (paidElsewhere && paidElsewhere.amount > 0) {
    const covers = paidElsewhere.amount >= inv.amount - 0.005
    return {
      key: `${inv.functionId}:paid_found:${inv.id}`,
      functionId: inv.functionId,
      kind: "payment",
      reason: `${what} shows unpaid, but ${covers ? "the money" : `$${paidElsewhere.amount}`} was found: ${paidElsewhere.how}.`,
      detail: `${fnName}. Due ${dmy(inv.due)}, $${inv.amount}.`,
      fixes: covers
        ? [{ label: "Mark paid", kind: "invoice", invoiceId: inv.id, patch: { status: "paid", paidHow: paidElsewhere.how, paidAt: paidElsewhere.at ?? "" } }, { label: "Leave unpaid", kind: "keep" }]
        : [{ label: "Leave unpaid", kind: "keep" }],
      source,
    }
  }
  return {
    key: `${inv.functionId}:overdue:${inv.id}:${inv.due}`,
    functionId: inv.functionId,
    kind: "overdue",
    reason: `${what} for $${inv.amount} was due ${dmy(inv.due)} and no payment has been found.`,
    detail: `${fnName}. Checked against the Xero bank feed the inbox reads and the Xero payment notices in accounts@.`,
    fixes: [{ label: "Mark paid", kind: "invoice", invoiceId: inv.id, patch: { status: "paid" } }, { label: "Still owed", kind: "keep" }],
    source,
  }
}

/** Invoice due within this many days shows "Due soon". */
export const DUE_SOON_DAYS = 7

export type InvoiceState = "paid" | "overdue" | "due_soon" | "outstanding" | "says_paid" | "nothing"

export function invoiceState(inv: { status: string; due: string; amount: number; kind?: string; source?: string }, today: string, saysPaid = false): InvoiceState {
  if (inv.status === "paid") return "paid"
  // The scan only leaves a balance at $0 when the inbox works out nothing is owing. A $0 line from anyone else is an amount not known.
  if (inv.kind === "balance" && inv.source === "scan" && !(inv.amount > 0)) return "nothing"
  if (saysPaid) return "says_paid"
  if (inv.due && inv.due < today && inv.amount > 0) return "overdue"
  if (inv.due && inv.due <= addDays(today, DUE_SOON_DAYS)) return "due_soon"
  return "outstanding"
}
