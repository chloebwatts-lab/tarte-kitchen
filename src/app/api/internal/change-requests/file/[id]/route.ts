import { NextRequest } from "next/server"
import { db } from "@/lib/db"
import { bearerMatches } from "@/lib/kitchen-requests"

export const dynamic = "force-dynamic"

/** A screenshot or PDF on a change request, for the builder run (bearer CRON_SECRET, from the droplet itself). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!bearerMatches(req.headers.get("authorization"), process.env.CRON_SECRET)) return new Response("Unauthorized", { status: 401 })
  const { id } = await params
  const f = await db.kitchenChangeRequestFile.findUnique({ where: { id }, select: { name: true, mimeType: true, dataUrl: true } })
  if (!f) return new Response("Not found", { status: 404 })
  const b64 = f.dataUrl.slice(f.dataUrl.indexOf(",") + 1)
  return new Response(Buffer.from(b64, "base64"), {
    headers: { "Content-Type": f.mimeType, "Content-Disposition": `inline; filename="${f.name.replace(/"/g, "")}"`, "Cache-Control": "private, no-store" },
  })
}
