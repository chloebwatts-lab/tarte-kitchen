import { NextRequest } from "next/server"
import { db } from "@/lib/db"
import { getSuggestViewer } from "@/lib/pastry-orders/suggest-auth"
import { maySeeSuggestion } from "@/lib/pastry-orders/suggest"

export const dynamic = "force-dynamic"

/**
 * The photo on a Pastry Orders suggestion: for owners and managers, and for
 * the person who sent it. Anyone else gets "Not found".
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await getSuggestViewer()
  if (!me) return new Response("Not found", { status: 404 })
  const { id } = await params
  const s = await db.pastrySuggestion.findUnique({ where: { id }, select: { byId: true, photo: true, photoType: true, photoName: true } })
  if (!s?.photo || !s.photoType || !maySeeSuggestion(me, s.byId)) return new Response("Not found", { status: 404 })
  const b64 = s.photo.slice(s.photo.indexOf(",") + 1)
  return new Response(Buffer.from(b64, "base64"), {
    headers: {
      "Content-Type": s.photoType,
      "Content-Disposition": `inline; filename="${s.photoName.replace(/"/g, "")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}
