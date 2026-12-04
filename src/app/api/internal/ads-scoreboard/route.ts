import { NextRequest } from "next/server"
import { db } from "@/lib/db"
import { ADS_SCOREBOARD_KEY, freshAdsHeadline, parseAdsScoreboardPayload } from "@/lib/ads/scoreboard"

export const dynamic = "force-dynamic"

// Internal feed from the twice-weekly Instagram ads audit: one headline and a
// link to the full report, shown in Tarte Shifts' 17:00 "Tarte today" email
// to Chloe while fresh (see src/lib/ads/scoreboard.ts). Same lock as the
// other internal feeds: the CRON_SECRET bearer token.
//
// POST stores it (one AppSetting row, overwritten each run). GET returns what
// the 5pm email would show right now.
function authed(req: NextRequest): boolean {
  const authHeader = req.headers.get("authorization")
  return !!process.env.CRON_SECRET && authHeader === `Bearer ${process.env.CRON_SECRET}`
}

export async function POST(req: NextRequest) {
  if (!authed(req)) return new Response("Unauthorized", { status: 401 })
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 })
  }
  const parsed = parseAdsScoreboardPayload(body)
  if (typeof parsed === "string") return Response.json({ error: parsed }, { status: 400 })
  const value = JSON.stringify(parsed)
  await db.appSetting.upsert({ where: { key: ADS_SCOREBOARD_KEY }, create: { key: ADS_SCOREBOARD_KEY, value }, update: { value } })
  return Response.json({ ok: true, showing: freshAdsHeadline(value) })
}

export async function GET(req: NextRequest) {
  if (!authed(req)) return new Response("Unauthorized", { status: 401 })
  const row = await db.appSetting.findUnique({ where: { key: ADS_SCOREBOARD_KEY } })
  return Response.json({ ok: true, showing: freshAdsHeadline(row?.value) })
}
