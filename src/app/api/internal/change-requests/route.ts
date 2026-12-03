import { NextRequest } from "next/server"
import { db } from "@/lib/db"
import { OPEN_STATUSES, SCREENS, bearerMatches, checkClaudeUpdate } from "@/lib/kitchen-requests"
import { transcriptFor, turnsFrom } from "@/lib/claude-ask/rules"

export const dynamic = "force-dynamic"

/**
 * Claude's side of Ask Claude + changes (bearer CRON_SECRET). The run on
 * Chloe's Mac (scheduled task tarte-kitchen-improve-requests) calls this on
 * the droplet itself, ssh then curl http://localhost:3000, so it never goes
 * through Caddy and the secret never leaves the box.
 *
 *   GET   /api/internal/change-requests   every open request, oldest first, with files[]
 *                                         and fromQuestion (the Ask Claude conversation it came from)
 *   PATCH /api/internal/change-requests   { id, status?, claudeNote?, commit? }
 *
 * The run may build (-> DONE), hold for Chloe (-> HELD, note required) or
 * ask a question (ASKED with a note). It can never approve, decline or
 * withdraw: those are Chloe's and the asker's moves, on the page.
 */
export async function GET(req: NextRequest) {
  if (!bearerMatches(req.headers.get("authorization"), process.env.CRON_SECRET)) return new Response("Unauthorized", { status: 401 })
  const rows = await db.kitchenChangeRequest.findMany({
    where: { status: { in: OPEN_STATUSES } },
    orderBy: { createdAt: "asc" },
    include: { files: { select: { id: true, name: true, mimeType: true, bytes: true }, orderBy: { createdAt: "asc" } }, question: { select: { askedByName: true, messages: true } } },
  })
  return Response.json({
    requests: rows.map((r) => ({
      id: r.id,
      status: r.status,
      screen: r.screen,
      text: r.text,
      requestedById: r.requestedById,
      requestedByName: r.requestedByName,
      claudeNote: r.claudeNote,
      decidedByName: r.decidedByName,
      decisionNote: r.decisionNote,
      askedAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      // Screenshots or PDFs. GET /api/internal/change-requests/file/<id> with the same bearer.
      files: r.files.map((f) => ({ id: f.id, name: f.name, mimeType: f.mimeType, bytes: f.bytes, path: `/api/internal/change-requests/file/${f.id}` })),
      // Sent from Ask Claude: the questions and answers that led to it, in plain words.
      fromQuestion: r.question ? transcriptFor(turnsFrom(r.question.messages, SCREENS), r.question.askedByName) : null,
    })),
  })
}

export async function PATCH(req: NextRequest) {
  if (!bearerMatches(req.headers.get("authorization"), process.env.CRON_SECRET)) return new Response("Unauthorized", { status: 401 })
  let body: { id?: unknown; status?: unknown; claudeNote?: unknown; commit?: unknown }
  try {
    body = await req.json()
  } catch {
    return Response.json({ ok: false, error: "JSON body required" }, { status: 400 })
  }
  if (typeof body.id !== "string" || !body.id) return Response.json({ ok: false, error: "id required" }, { status: 400 })
  const row = await db.kitchenChangeRequest.findUnique({ where: { id: body.id } })
  if (!row) return Response.json({ ok: false, error: "No such request" }, { status: 404 })
  const check = checkClaudeUpdate(row, body)
  if (!check.ok) return Response.json({ ok: false, error: check.error }, { status: check.status })
  // Only move it if nobody else did in the meantime (Chloe deciding, the asker withdrawing).
  const commit = body.commit === undefined ? row.commit : typeof body.commit === "string" ? body.commit.trim().slice(0, 40) || null : null
  const moved = await db.kitchenChangeRequest.updateMany({
    where: { id: row.id, status: row.status },
    data: { status: check.to, claudeNote: check.note, commit, doneAt: check.to === "DONE" ? new Date() : row.doneAt },
  })
  if (!moved.count) return Response.json({ ok: false, error: "It changed while you were working on it. Fetch it again" }, { status: 409 })
  return Response.json({ ok: true, id: row.id, status: check.to, claudeNote: check.note, commit })
}
