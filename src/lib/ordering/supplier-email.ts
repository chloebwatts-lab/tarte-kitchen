/**
 * The order email a supplier gets from the department order sheet. Pure.
 *
 * What the suppliers asked for (4 Dec 2026 replies in accounts@):
 *  - Bidfood: our account number, their product codes and quantities on
 *    every order (Sales.goldcoast@bidfood.com.au keys them by hand).
 *  - The Fish Factory: account code TARTE and the delivery date in the
 *    subject or body.
 * So every order carries, in the subject and at the top: venue, account
 * (when we have one), delivery date and delivery address; then one line per
 * item with the supplier's code, quantity and pack. No prices: the supplier
 * charges its own, and an order is not the place to argue one.
 */
import { fmtDay, fmtDayLong } from "./schedule"
import { fmtQty } from "./channels"

export interface OrderEmailLine {
  code: string | null
  name: string
  packSize: string | null
  quantity: number
  note?: string | null
}

export interface OrderEmailInput {
  supplierName: string
  /** Who "Hi ..." is to, when the supplier's name in our books is a platform (EasyVend is Independent Dairy Co). */
  greeting?: string | null
  /** "Tarte Beach House". */
  venueName: string
  address: string
  account: string | null
  /** yyyy-mm-dd, Brisbane. */
  deliveryDate: string
  lines: OrderEmailLine[]
  /** Free text for the end, e.g. a section's order notes. */
  notes?: string | null
  /** An earlier order has already gone for this delivery: this one adds to it. */
  extra?: boolean
  /** Trial run: the supplier address this would have gone to. The email goes to us instead. */
  trialFor?: string | null
  /** Our short reference for the order, printed at the foot. */
  orderRef?: string | null
}

/** Units the order quantity is counted in directly: "2.5 kg", "6 bunch". */
const UNIT_WORDS = new Set(["kg", "g", "l", "ml", "each", "bunch", "punnet", "tray", "box", "carton", "bag", "case", "pack", "bottle", "tin", "jar", "drum", "piece", "dozen"])

/** Our item names and notes, made fit for a supplier: no long dashes (house style), single spaces. */
export function clean(text: string): string {
  return text.replace(/\s*[\u2013\u2014]\s*/g, " - ").replace(/\s+/g, " ").trim()
}

/** "Hi Fish Factory": our books' name without a leading "The", or the greeting override. */
export function greetingFor(supplierName: string, greeting?: string | null): string {
  return clean(greeting?.trim() || supplierName.replace(/^the\s+/i, ""))
}

/** "2 x 5 kg", "2.5 kg", "6 bunch", "3". */
export function qtyText(quantity: number, packSize: string | null): string {
  const q = fmtQty(quantity)
  const p = (packSize ?? "").trim()
  if (!p) return q
  if (p.toLowerCase() === "each") return q
  if (UNIT_WORDS.has(p.toLowerCase())) return `${q} ${p}`
  return `${q} x ${p}`
}

export function supplierOrderEmail(input: OrderEmailInput): { subject: string; body: string } {
  const acct = input.account?.trim() || null
  const trial = input.trialFor?.trim() || null
  const subject =
    (trial ? `TRIAL, not sent to ${greetingFor(input.supplierName, input.greeting)}: ` : "") +
    [`${input.extra ? "Extra order" : "Order"}: ${input.venueName}`, acct ? `account ${acct}` : null, `delivery ${fmtDay(input.deliveryDate)}`]
      .filter(Boolean)
      .join(", ")

  const rows = input.lines.map((l) => {
    const code = l.code?.trim() ? `[${l.code.trim()}] ` : ""
    const note = l.note?.trim() ? ` (${clean(l.note).slice(0, 160)})` : ""
    return `${qtyText(l.quantity, l.packSize ? clean(l.packSize) : null)}  ${code}${clean(l.name)}${note}`
  })

  const body = [
    trial ? `TRIAL RUN. This email was NOT sent to the supplier. It would have gone to ${trial}.` : null,
    trial ? `` : null,
    `Hi ${greetingFor(input.supplierName, input.greeting)},`,
    ``,
    input.extra
      ? `Please add the order below to the one we sent earlier for the same delivery. It is extra, not a replacement.`
      : `Please deliver the order below.`,
    ``,
    `Venue: ${input.venueName}`,
    acct ? `Account: ${acct}` : null,
    `Delivery date: ${fmtDayLong(input.deliveryDate)}`,
    `Deliver to: ${input.address}`,
    ``,
    ...rows,
    ``,
    input.notes?.trim() ? `Notes: ${clean(input.notes)}` : null,
    input.notes?.trim() ? `` : null,
    `If anything is unavailable or will be short, please reply to this email.`,
    ``,
    `Thanks,`,
    input.venueName,
    input.orderRef?.trim() ? `` : null,
    input.orderRef?.trim() ? `Our ref: ${input.orderRef.trim()}` : null,
  ]
    .filter((x) => x !== null)
    .join("\n")

  return { subject, body }
}
