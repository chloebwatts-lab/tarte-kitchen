/**
 * Nightly: rebuild the invoice-priced order items for one venue group
 * (./invoice-items.ts says what and why). Writes only ApprovedSupplierItem
 * rows with priceSource INVOICE; order-form rows are never touched.
 *
 *  - New product: a new row, on the venue group's order pages.
 *  - Known product: price, price date, name and pack follow the latest
 *    invoice. A department moved by hand in admin stays where it was put.
 *  - Not bought in the window any more: switched off (active = false), not
 *    deleted, so past order lines still point at it.
 */
import { db } from "@/lib/db"
import type { Venue } from "@/generated/prisma/client"
import Decimal from "decimal.js"
import type { SpendBucket } from "@/lib/spend/types"
import { BUCKET_VENUES } from "./insights"
import { buildInvoiceItems, INVOICE_ITEM_SUPPLIERS, INVOICE_ITEM_WINDOW_DAYS, type InvoiceItemLine, type InvoiceItemSpec } from "./invoice-items"
import { formItemCodes } from "./item-lines"

const BAD_STATUS = ["ERROR", "STATEMENT", "DUPLICATE", "ORDER_CONFIRMATION", "REJECTED"] as const
const DAY = 86_400_000
const LIVE_NOTE = "Latest invoice price, updated nightly"
/** The note the sync leaves when it switches a row off, so it knows which ones it may switch back on. */
export const SWITCHED_OFF_NOTE = "Not bought in the last 8 weeks, back on when it is"

export interface InvoiceItemSyncResult {
  bucket: SpendBucket
  dry: boolean
  items: number
  created: number
  updated: number
  switchedOff: number
  /** Order-form rows given a supplier product code from the invoices (only rows that had none). */
  formCodes: number
  bySupplier: Record<string, number>
  sample: Array<Pick<InvoiceItemSpec, "supplierName" | "name" | "packSize" | "packPrice" | "unitPrice" | "unit"> & { priceDate: string }>
}

export async function syncInvoiceItems(params: { bucket: SpendBucket; dry?: boolean; now?: Date }): Promise<InvoiceItemSyncResult> {
  const now = params.now ?? new Date()
  const venues = BUCKET_VENUES[params.bucket]
  const from = new Date(now.getTime() - (INVOICE_ITEM_WINDOW_DAYS + 1) * DAY)
  const supplierNames = Object.keys(INVOICE_ITEM_SUPPLIERS)

  const rows = await db.invoiceLineItem.findMany({
    where: {
      invoice: {
        venue: { in: venues },
        invoiceDate: { gte: from },
        status: { notIn: [...BAD_STATUS] },
        supplierName: { in: supplierNames },
        supplierId: { not: null },
      },
    },
    select: {
      description: true,
      productCode: true,
      unit: true,
      quantity: true,
      unitPrice: true,
      lineTotal: true,
      invoice: { select: { supplierId: true, supplierName: true, invoiceDate: true, createdAt: true } },
    },
  })
  const lines: InvoiceItemLine[] = rows.flatMap((r) =>
    r.invoice.supplierId && r.invoice.invoiceDate
      ? [
          {
            supplierId: r.invoice.supplierId,
            supplierName: r.invoice.supplierName,
            invoiceDate: r.invoice.invoiceDate,
            createdAt: r.invoice.createdAt,
            description: r.description,
            productCode: r.productCode,
            unit: r.unit,
            quantity: r.quantity == null ? null : Number(r.quantity),
            unitPrice: r.unitPrice == null ? null : Number(r.unitPrice),
            lineTotal: r.lineTotal == null ? null : Number(r.lineTotal),
          },
        ]
      : []
  )
  const specs = buildInvoiceItems(lines, now)
  const supplierIds = [...new Set(specs.map((s) => s.supplierId))]

  const existing = await db.approvedSupplierItem.findMany({
    where: { priceSource: "INVOICE", supplier: { name: { in: supplierNames } } },
    select: { id: true, supplierId: true, invoiceKey: true, name: true, venues: true, active: true, notes: true },
  })
  const formNames = await db.approvedSupplierItem.findMany({
    where: { supplierId: { in: supplierIds }, priceSource: { not: "INVOICE" } },
    select: { supplierId: true, name: true },
  })
  const takenByForm = new Set(formNames.map((f) => `${f.supplierId}|${f.name.toLowerCase()}`))
  const byKey = new Map(existing.map((e) => [`${e.supplierId}|${e.invoiceKey}`, e]))

  const bySupplier: Record<string, number> = {}
  let created = 0
  let updated = 0
  const seen = new Set<string>()
  const ownNames = new Map(existing.map((e) => [`${e.supplierId}|${e.name.toLowerCase()}`, e.id]))

  for (const s of specs) {
    bySupplier[s.supplierName] = (bySupplier[s.supplierName] ?? 0) + 1
    const k = `${s.supplierId}|${s.invoiceKey}`
    const row = byKey.get(k)
    // Never take a name an order-form row (or another invoice product) already has.
    let name = s.name
    const nameKey = `${s.supplierId}|${name.toLowerCase()}`
    if (takenByForm.has(nameKey) || (ownNames.has(nameKey) && ownNames.get(nameKey) !== row?.id)) {
      name = `${name} [${s.invoiceKey.replace(/^(code|desc):/, "").slice(0, 24)}]`
    }
    const data = {
      name,
      category: s.category,
      ...(s.supplierCode ? { supplierCode: s.supplierCode } : {}),
      packSize: s.packSize,
      packPrice: new Decimal(s.packPrice),
      unit: s.unit,
      unitPrice: s.unitPrice == null ? null : new Decimal(s.unitPrice),
      priceDate: s.priceDate,
    }
    if (row) {
      seen.add(row.id)
      const venuesNext = [...new Set<Venue>([...row.venues, ...venues])]
      // Back on only if the sync switched it off; someone switching it off
      // in admin is a decision the nightly run never undoes.
      const backOn = !row.active && row.notes === SWITCHED_OFF_NOTE
      if (!params.dry) {
        await db.approvedSupplierItem.update({
          where: { id: row.id },
          data: { ...data, venues: venuesNext, ...(backOn ? { active: true, notes: LIVE_NOTE } : {}) },
        })
      }
      updated++
    } else {
      if (!params.dry) {
        const made = await db.approvedSupplierItem.create({
          data: {
            ...data,
            active: true,
            supplierId: s.supplierId,
            priceSource: "INVOICE",
            invoiceKey: s.invoiceKey,
            venues,
            notes: LIVE_NOTE,
          },
          select: { id: true },
        })
        ownNames.set(`${s.supplierId}|${name.toLowerCase()}`, made.id)
      }
      created++
    }
  }

  // Products this venue group stopped buying: off its pages.
  let switchedOff = 0
  for (const e of existing) {
    if (seen.has(e.id) || !e.active) continue
    if (!e.venues.some((v) => venues.includes(v))) continue
    const others = e.venues.filter((v) => !venues.includes(v))
    if (!params.dry) {
      await db.approvedSupplierItem.update({
        where: { id: e.id },
        data: others.length ? { venues: others } : { active: false, notes: SWITCHED_OFF_NOTE },
      })
    }
    switchedOff++
  }

  const formCodes = await fillFormCodes({ from, dry: !!params.dry })

  return {
    bucket: params.bucket,
    dry: !!params.dry,
    items: specs.length,
    created,
    updated,
    switchedOff,
    formCodes,
    bySupplier,
    sample: specs.slice(0, 40).map((s) => ({
      supplierName: s.supplierName,
      name: s.name,
      packSize: s.packSize,
      packPrice: s.packPrice,
      unitPrice: s.unitPrice,
      unit: s.unit,
      priceDate: s.priceDate.toISOString().slice(0, 10),
    })),
  }
}

/**
 * Order-form rows with no supplier product code get one from the
 * supplier's invoices (any venue). A code already set (the Bidfood quote,
 * a hand edit) is never overwritten.
 */
async function fillFormCodes(p: { from: Date; dry: boolean }): Promise<number> {
  const forms = await db.approvedSupplierItem.findMany({
    where: { priceSource: { not: "INVOICE" }, supplierCode: null },
    select: { id: true, supplierId: true, name: true, packPrice: true, unit: true, unitPrice: true, priceSource: true, invoiceKey: true, supplier: { select: { name: true } } },
  })
  if (forms.length === 0) return 0
  const supplierIds = [...new Set(forms.map((f) => f.supplierId))]
  const rows = await db.invoiceLineItem.findMany({
    where: {
      productCode: { not: null },
      invoice: { invoiceDate: { gte: p.from }, status: { notIn: [...BAD_STATUS] }, supplierId: { in: supplierIds } },
    },
    select: {
      description: true,
      productCode: true,
      unit: true,
      quantity: true,
      unitPrice: true,
      lineTotal: true,
      invoice: { select: { supplierId: true, supplierName: true, invoiceDate: true, createdAt: true } },
    },
  })
  const lines: InvoiceItemLine[] = rows.flatMap((r) =>
    r.invoice.supplierId && r.invoice.invoiceDate
      ? [
          {
            supplierId: r.invoice.supplierId,
            supplierName: r.invoice.supplierName,
            invoiceDate: r.invoice.invoiceDate,
            createdAt: r.invoice.createdAt,
            description: r.description,
            productCode: r.productCode,
            unit: r.unit,
            quantity: r.quantity == null ? null : Number(r.quantity),
            unitPrice: r.unitPrice == null ? null : Number(r.unitPrice),
            lineTotal: r.lineTotal == null ? null : Number(r.lineTotal),
          },
        ]
      : []
  )
  const codes = formItemCodes(
    forms.map((f) => ({
      id: f.id,
      supplierId: f.supplierId,
      supplierName: f.supplier.name,
      name: f.name,
      packPrice: Number(f.packPrice),
      unit: f.unit,
      unitPrice: f.unitPrice == null ? null : Number(f.unitPrice),
      priceSource: f.priceSource,
      invoiceKey: f.invoiceKey,
    })),
    lines
  )
  if (!p.dry) {
    for (const [id, code] of codes) {
      await db.approvedSupplierItem.updateMany({ where: { id, supplierCode: null }, data: { supplierCode: code } })
    }
  }
  return codes.size
}
