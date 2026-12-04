import ExcelJS from "exceljs"
import { db } from "@/lib/db"
import { assertManager } from "@/lib/manager-auth"
import { hasTier } from "@/lib/tier-auth"
import { rowToItem, type AskKbData } from "@/lib/ask/kb"
import { answerSheet, contactSheet, exportFileName, type Sheet } from "@/lib/ask/export"

export const dynamic = "force-dynamic"

/**
 * Ask me anything: Export to Excel (4 Dec 2026), the backup now the
 * spreadsheets are retired. Owners only, the same test as changing answers.
 * Anyone else gets a plain 404.
 */
export async function GET() {
  try {
    await assertManager()
  } catch {
    return new Response("Not found", { status: 404 })
  }
  if (!(await hasTier("OWNER"))) return new Response("Not found", { status: 404 })

  const [answers, cur] = await Promise.all([
    db.askAnswer.findMany({ orderBy: [{ sort: "asc" }, { id: "asc" }] }),
    db.askKb.findFirst({ orderBy: { createdAt: "desc" } }),
  ])
  const copy = cur ? (cur.data as unknown as AskKbData) : null
  const items = answers.length
    ? answers.map((r) => ({ ...rowToItem(r), updatedBy: r.updatedBy, updatedAt: r.updatedAt.toISOString().slice(0, 10) }))
    : (copy?.items ?? []).map((it) => ({ ...it, updatedBy: "", updatedAt: "" }))

  const sheets: Sheet[] = [answerSheet(items), ...contactSheet(copy?.contacts ?? [], copy?.people ?? {})]
  const wb = new ExcelJS.Workbook()
  wb.creator = "Tarte Kitchen"
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name, { views: [{ state: "frozen", ySplit: 1 }] })
    ws.columns = s.columns.map((c) => ({ header: c.header, width: c.width }))
    ws.getRow(1).font = { bold: true }
    // ExcelJS writes a string as text, never a formula, so "= ..." stays as typed.
    for (const r of s.rows) ws.addRow(r)
    ws.eachRow((row, n) => {
      if (n > 1) row.alignment = { vertical: "top", wrapText: true }
    })
  }
  const buf = await wb.xlsx.writeBuffer()
  return new Response(buf as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${exportFileName(new Date())}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}
