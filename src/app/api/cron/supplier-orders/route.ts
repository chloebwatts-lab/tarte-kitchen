import { NextRequest } from "next/server"
import type { Venue } from "@/generated/prisma/client"
import { dispatchSupplierOrders } from "@/lib/ordering/dispatch"

export const dynamic = "force-dynamic"
export const maxDuration = 300

/**
 * Every 15 minutes (one-stop ordering, src/lib/ordering/dispatch.ts):
 *  - retries any order whose email has not gone (Sent is checked first),
 *    and hands an order back for a person to decide once its cut-off passes;
 *  - emails each confirmed supplier the approved lines that are due
 *    (Bidfood once at 3:30pm for the next delivery);
 *  - pushes the kitchen about anything held, and an hour before an order
 *    closes with a section not approved;
 *  - reads the order threads for bounces and supplier replies.
 * Nothing is sent to a supplier until an owner switches supplier emails on
 * (admin, Ordering Departments). In a trial every email goes to our own
 * mailbox instead.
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
    // ok only when nothing in the run fell over: what did is in report.errors.
    return Response.json({ ok: report.errors.length === 0, ...report })
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}
