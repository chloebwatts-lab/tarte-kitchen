/**
 * The pure half of one-stop ordering (dispatch.ts): the delivery sites, the
 * sending switch's stored value, email-supplier settings and merging
 * section lines into one order. No database, so it is tested.
 */
import type { OrderDept, Prisma, Venue } from "@/generated/prisma/client"
import { emailOrderTarget } from "./channels"
import type { SendMode, SupplierSchedule } from "./schedule"

/** Where each venue takes deliveries. A venue missing here is never auto-sent. */
export const ORDER_SITES: Partial<Record<Venue, { name: string; address: string }>> = {
  BEACH_HOUSE: { name: "Tarte Beach House", address: "2-4 Thrower Drive, Currumbin QLD 4223" },
  BURLEIGH: { name: "Tarte Bakery", address: "2 West Street, Burleigh Heads QLD 4220" },
}

export function parseSending(value: string | null | undefined): { live: boolean; since: Date | null } {
  const m = /^live:(.+)$/.exec(value ?? "")
  if (!m) return { live: false, since: null }
  const since = new Date(m[1])
  return Number.isNaN(since.getTime()) ? { live: false, since: null } : { live: true, since }
}

export interface EmailSupplier {
  id: string
  name: string
  to: string
  cc: string | null
  orderNote: string | null
  sendMode: SendMode
  venues: Partial<Record<Venue, { account: string | null; schedule: SupplierSchedule }>>
}

type VenueCfg = { account?: string | null; deliveryDays?: number[] }

export function emailSupplierFrom(row: {
  id: string
  name: string
  orderChannel: string | null
  orderEmail: string | null
  orderCc: string | null
  orderNote: string | null
  orderCutoff: string | null
  cutoffSameDay: boolean
  orderSendMode: string | null
  orderBatchAt: string | null
  orderVenues: Prisma.JsonValue | null
}): EmailSupplier | null {
  const to = emailOrderTarget(row)
  if (!to) return null
  const sendMode: SendMode = row.orderSendMode === "BATCH" ? "BATCH" : "ON_APPROVE"
  const venues: EmailSupplier["venues"] = {}
  const cfg = (row.orderVenues && typeof row.orderVenues === "object" && !Array.isArray(row.orderVenues) ? row.orderVenues : {}) as Record<string, VenueCfg>
  for (const [v, c] of Object.entries(cfg)) {
    if (!(v in ORDER_SITES)) continue
    const days = Array.isArray(c?.deliveryDays) ? c.deliveryDays.filter((d) => Number.isInteger(d) && d >= 1 && d <= 7) : []
    venues[v as Venue] = {
      account: typeof c?.account === "string" && c.account.trim() ? c.account.trim() : null,
      schedule: { cutoff: row.orderCutoff, cutoffSameDay: row.cutoffSameDay, sendMode, batchAt: row.orderBatchAt, deliveryDays: days },
    }
  }
  return { id: row.id, name: row.name, to, cc: row.orderCc?.trim() || null, orderNote: row.orderNote, sendMode, venues }
}

export interface PendingLine {
  id: string
  dept: OrderDept
  quantity: number
  note: string | null
  approvedItemId: string
  item: { name: string; packSize: string | null; packPrice: number; supplierCode: string | null; ingredientId: string | null }
}

/** One order line per item, quantities from every section added up. */
export function mergeLines(lines: PendingLine[]): Array<PendingLine["item"] & { approvedItemId: string; quantity: number; note: string | null }> {
  const by = new Map<string, PendingLine["item"] & { approvedItemId: string; quantity: number; notes: string[] }>()
  for (const l of lines) {
    const cur = by.get(l.approvedItemId) ?? { ...l.item, approvedItemId: l.approvedItemId, quantity: 0, notes: [] }
    cur.quantity += l.quantity
    if (l.note?.trim()) cur.notes.push(l.note.trim())
    by.set(l.approvedItemId, cur)
  }
  return [...by.values()]
    .map(({ notes, ...rest }) => ({ ...rest, quantity: Math.round(rest.quantity * 100) / 100, note: notes.length ? notes.join("; ") : null }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

