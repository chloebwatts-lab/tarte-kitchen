import { NextRequest } from "next/server"
import type { Venue } from "@/generated/prisma/client"
import { dispatchSupplierOrders } from "@/lib/ordering/dispatch"

export const dynamic = "force-dynamic"
export const maxDuration = 300

/**
 * Every 15 minutes: email each email-taking supplier the approved lines that
 * are due (one-stop ordering, 4 Dec 2026). ON_APPROVE suppliers are mostly
 * sent the moment a section approves; this catches anything that did not
 * go. Bidfood goes once at 3:30pm for the next delivery, with a 2:30pm push
 * when nothing is approved for tomorrow. Nothing is sent until an owner
 * switches supplier emails on (admin, Ordering Departments).
 *
 *   ?dry=1        work out what is due, write and send nothing
 *   ?preview=1    the email each supplier would get now (a sample of its
 *                 items when nothing is approved); never sends
 *   ?venue=BEACH_HOUSE
 */
export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization")
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response("Unauthorized", { status: 401 })
  }
  const url = new URL(req.url)
  const v = url.searchParams.get("venue")
  const venue = v === "BEACH_HOUSE" || v === "BURLEIGH" ? (v as Venue) : undefined
  try {
    const report = await dispatchSupplierOrders({
      trigger: url.searchParams.get("preview") === "1" ? "preview" : "cron",
      venue,
      dry: url.searchParams.get("dry") === "1",
    })
    return Response.json({ ok: true, ...report })
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}
