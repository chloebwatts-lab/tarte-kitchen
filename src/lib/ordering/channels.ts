/**
 * How each supplier takes our orders, and what the order sheet does about
 * it. Pure, no database.
 *
 * Department ordering (4 Dec 2026, the Currumbin head chef's ordering):
 * the chef approves every order himself. The app only ever emails a
 * supplier when that supplier's channel is EMAIL and an order address is
 * on file, and only on the chef's tap. For everyone else (Fresho,
 * Ordermentum, a web shop, a phone call, or not confirmed yet) the sheet
 * lays the order out for the chef to place the usual way, and he taps
 * "Placed" so it is recorded. Claude never places or sends an order.
 *
 * `Supplier.email` is NOT an order address: for most suppliers it is the
 * address the invoices come from (a Xero mailer, accounts receivable). The
 * order sheet never falls back to it.
 */

export const ORDER_CHANNELS = ["EMAIL", "FRESHO", "ORDERMENTUM", "EASYVEND", "PORTAL", "PHONE"] as const
export type OrderChannel = (typeof ORDER_CHANNELS)[number]

export const CHANNEL_LABEL: Record<OrderChannel, string> = {
  EMAIL: "Email from the app",
  FRESHO: "Fresho app",
  ORDERMENTUM: "Ordermentum app",
  EASYVEND: "EasyVend app",
  PORTAL: "Their website",
  PHONE: "Phone or text",
}

export function isOrderChannel(v: unknown): v is OrderChannel {
  return typeof v === "string" && (ORDER_CHANNELS as readonly string[]).includes(v)
}

const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[a-z]{2,}$/i

export function isEmailAddress(v: string | null | undefined): boolean {
  return !!v && EMAIL_RE.test(v.trim())
}

/**
 * The address the app may email this supplier's order to, or null when the
 * chef places it himself. Only an EMAIL channel with a valid order address.
 */
export function emailOrderTarget(s: { orderChannel: string | null; orderEmail: string | null }): string | null {
  if (s.orderChannel !== "EMAIL") return null
  const to = s.orderEmail?.trim() ?? ""
  return isEmailAddress(to) ? to : null
}

/** The line on the sheet telling the chef where this one goes. */
export function placeInstruction(s: { orderChannel: string | null; orderNote: string | null }): string {
  const note = s.orderNote?.trim()
  if (note) return note
  switch (s.orderChannel) {
    case "FRESHO":
      return "Order in the Fresho app"
    case "ORDERMENTUM":
      return "Order in the Ordermentum app"
    case "EASYVEND":
      return "Order in the EasyVend app"
    case "PORTAL":
      return "Order on their website"
    case "PHONE":
      return "Call or text the order through"
    case "EMAIL":
      return "No order email on file yet, place it the usual way"
    default:
      return "Place it the usual way (app, phone or rep)"
  }
}

/** What PurchaseOrder.placedVia records for an order the chef placed himself. */
export function placedViaFor(orderChannel: string | null): string {
  return isOrderChannel(orderChannel) && orderChannel !== "EMAIL" ? orderChannel : "BY_HAND"
}

/**
 * Department order sheet only (/kitchen/order/sheet): SUPPLIER_ORDER_DRY_RUN=1
 * makes every Send or Placed there a dry run (local testing, or to pause it
 * on prod). A dry run writes nothing and sends nothing; it returns what would
 * have happened. The admin Orders page's own Send button does not read it.
 */
export function supplierOrderDryRunForced(env: Record<string, string | undefined> = process.env): boolean {
  const v = env.SUPPLIER_ORDER_DRY_RUN?.trim().toLowerCase()
  return v === "1" || v === "true" || v === "yes"
}

/** Plain-text order for pasting into an app, a text or an email. */
export function orderText(input: {
  supplierName: string
  venueLabel: string
  lines: Array<{ name: string; packSize: string | null; quantity: number }>
}): string {
  const rows = input.lines.map((l) => `${fmtQty(l.quantity)} x ${l.name}${l.packSize ? ` (${l.packSize})` : ""}`)
  const venue = /^tarte\b/i.test(input.venueLabel.trim()) ? input.venueLabel.trim() : `Tarte ${input.venueLabel.trim()}`
  return [`${input.supplierName} order for ${venue}`, "", ...rows].join("\n")
}

export function fmtQty(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100)
}
