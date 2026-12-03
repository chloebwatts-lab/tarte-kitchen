import { NextRequest } from "next/server"
import { db } from "@/lib/db"
import { getImproveViewer } from "@/lib/improve-auth"

export const dynamic = "force-dynamic"

/** A screenshot or PDF on a change request, for Chloe and Shawna on the page. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getImproveViewer())) return new Response("Not found", { status: 404 })
  const { id } = await params
  const f = await db.kitchenChangeRequestFile.findUnique({ where: { id }, select: { name: true, mimeType: true, dataUrl: true } })
  if (!f) return new Response("Not found", { status: 404 })
  const b64 = f.dataUrl.slice(f.dataUrl.indexOf(",") + 1)
  return new Response(Buffer.from(b64, "base64"), {
    headers: { "Content-Type": f.mimeType, "Content-Disposition": `inline; filename="${f.name.replace(/"/g, "")}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  })
}
