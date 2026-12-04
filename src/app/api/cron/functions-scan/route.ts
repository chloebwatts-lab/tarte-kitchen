export const dynamic = "force-dynamic"
export const maxDuration = 300

import { runScan } from "@/lib/fn/scan"

/**
 * Functions scan (Shawna, 2 Dec 2026): hourly 6am to 8pm Gold Coast time.
 * Reads tarte-inbox's invoices, payments and enquiries (never writes them)
 * and fills, links and flags the Functions tables. ?dry=1 returns what it
 * would do and writes nothing. Bearer CRON_SECRET.
 */
export async function GET(request: Request) {
  const auth = request.headers.get("authorization")
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) return new Response("Unauthorized", { status: 401 })
  const url = new URL(request.url)
  const dry = ["1", "true", "yes"].includes((url.searchParams.get("dry") ?? "").toLowerCase())
  try {
    const r = await runScan({ dry, timelines: url.searchParams.get("timelines") !== "0" })
    console.log(`[fn-scan]${dry ? " DRY" : ""} ${JSON.stringify(r.stats)}`)
    return Response.json(r)
  } catch (err) {
    console.error("[fn-scan]", err instanceof Error ? err.message : err)
    return Response.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
