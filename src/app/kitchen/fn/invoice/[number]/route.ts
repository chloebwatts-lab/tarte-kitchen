import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { Prisma } from "@/generated/prisma/client"
import { whoAmI } from "@/lib/fn/data"
import { mayOpen } from "@/lib/tier-auth"

export const dynamic = "force-dynamic"

const NUMBER_RE = /^TARTE-\d{4}-\d{5}$/

/**
 * A function invoice PDF as tarte-inbox stored it (inbox_invoices.pdf_bytes,
 * a table that app writes in the same Postgres). Managers only, read only.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ number: string }> }) {
  const me = await whoAmI()
  if (!me?.manager || !(await mayOpen("/kitchen/fn"))) return new NextResponse("Managers only.", { status: 403 })
  const { number: raw } = await params
  const number = (raw ?? "").trim().toUpperCase()
  if (!NUMBER_RE.test(number)) return new NextResponse("Not found", { status: 404 })

  let rows: { pdf_bytes: Uint8Array | Buffer | null }[]
  try {
    rows = await db.$queryRaw<{ pdf_bytes: Uint8Array | Buffer | null }[]>(Prisma.sql`
      SELECT pdf_bytes FROM inbox_invoices
       WHERE invoice_number = ${number} AND pdf_bytes IS NOT NULL
       ORDER BY id DESC LIMIT 1`)
  } catch {
    return new NextResponse("Not found", { status: 404 })
  }
  const bytes = rows[0]?.pdf_bytes
  if (!bytes || !bytes.length) return new NextResponse("Not found", { status: 404 })
  const body = new Uint8Array(bytes)
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(body.length),
      "Content-Disposition": `inline; filename="${number}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}
