"use server"

/**
 * Ask Claude (Chloe and Shawna only): her own past questions, and one
 * conversation read back as questions and answers. Asking itself streams
 * through /kitchen/managers/improve/ask. Each of them sees only her own
 * conversations. Copied from Tarte Shifts (src/lib/actions/ask.ts there).
 */
import { db } from "@/lib/db"
import { assertImproveViewer } from "@/lib/improve-auth"
import { SCREENS } from "@/lib/kitchen-requests"
import { turnsFrom, type AskTurn } from "@/lib/claude-ask/rules"

export interface AskThreadSummary {
  id: string
  title: string
  turns: number
  updatedIso: string
  /// Changes sent from this conversation.
  changes: number
}

export interface AskThreadDto {
  id: string
  title: string
  turns: AskTurn[]
  /// Change requests already sent from it, newest first, so the page can say so.
  changes: { id: string; status: string; text: string }[]
}

export async function listClaudeThreads(): Promise<AskThreadSummary[]> {
  const v = await assertImproveViewer()
  const rows = await db.kitchenAskThread.findMany({
    where: { askedById: v.id },
    orderBy: { updatedAt: "desc" },
    take: 20,
    select: { id: true, title: true, turns: true, updatedAt: true, _count: { select: { changeRequests: true } } },
  })
  return rows.map((r) => ({ id: r.id, title: r.title, turns: r.turns, updatedIso: r.updatedAt.toISOString(), changes: r._count.changeRequests }))
}

export async function getClaudeThread(id: string): Promise<AskThreadDto | { __error: string }> {
  try {
    const v = await assertImproveViewer()
    const t = await db.kitchenAskThread.findUnique({
      where: { id },
      select: { id: true, title: true, askedById: true, messages: true, changeRequests: { select: { id: true, status: true, text: true }, orderBy: { createdAt: "desc" } } },
    })
    if (!t || t.askedById !== v.id) throw new Error("That conversation has gone")
    return { id: t.id, title: t.title, turns: turnsFrom(t.messages, SCREENS), changes: t.changeRequests }
  } catch (e) {
    return { __error: e instanceof Error ? e.message : String(e) }
  }
}
