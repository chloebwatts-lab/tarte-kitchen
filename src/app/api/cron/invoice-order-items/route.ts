import { NextRequest } from "next/server"
import { syncInvoiceItems } from "@/lib/ordering/invoice-items-sync"
import type { SpendBucket } from "@/lib/spend/types"

export const dynamic = "force-dynamic"
export const maxDuration = 300

/**
 * Nightly rebuild of the invoice-priced order items (department ordering,
 * 4 Dec 2026): produce, fish, meat, eggs, bread, coffee and milk at their
 * latest invoiced price, for the suppliers with no order form. Currumbin
 * only for now; Burleigh orders from the forms.
 *
 *   ?dry=1              work it out, write nothing (returns counts and a sample)
 *   ?bucket=CURRUMBIN   venue group (BURLEIGH or CURRUMBIN)
 */
export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization")
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response("Unauthorized", { status: 401 })
  }
  const url = new URL(req.url)
  const dry = url.searchParams.get("dry") === "1"
  const b = url.searchParams.get("bucket")
  const bucket: SpendBucket = b === "BURLEIGH" ? "BURLEIGH" : "CURRUMBIN"
  try {
    const result = await syncInvoiceItems({ bucket, dry })
    return Response.json({ ok: true, ...result })
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}
