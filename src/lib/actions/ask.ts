"use server"

import { revalidatePath } from "next/cache"
import { db } from "@/lib/db"
import { assertManager } from "@/lib/manager-auth"
import { hasTier } from "@/lib/tier-auth"
import { getPerson } from "@/lib/person-session"
import { parseAskKb, type AskKbData, type LeftOut } from "@/lib/ask/kb"

// ------------------------------------------------------------------
// Ask me anything: the answers live in ask_kb, newest row is live.
// Reading is for anyone the Managers area lets in; changing the
// answers is owners only (Chloe and Shawna, the office login).
// ------------------------------------------------------------------

const PATH = "/kitchen/managers/ask"
/** Copies kept to go back to. Older rows are removed after an upload. */
const KEEP = 10

export interface AskKbState {
  data: AskKbData | null
  uploadedBy: string
  uploadedAt: string | null
  /** Built label of the copy before this one, or null when there is none. */
  previousBuilt: string | null
}

export async function getAskKb(): Promise<AskKbState> {
  await assertManager()
  const rows = await db.askKb.findMany({ orderBy: { createdAt: "desc" }, take: 2 })
  const cur = rows[0]
  if (!cur) return { data: null, uploadedBy: "", uploadedAt: null, previousBuilt: null }
  return {
    data: cur.data as unknown as AskKbData,
    uploadedBy: cur.uploadedBy,
    uploadedAt: cur.createdAt.toISOString(),
    previousBuilt: rows[1] ? rows[1].built || "an earlier copy" : null,
  }
}

async function assertOwner(): Promise<string> {
  await assertManager()
  if (!(await hasTier("OWNER"))) throw new Error("Only an owner can change the answers.")
  return (await getPerson())?.name ?? "Office"
}

export type UploadResult = { ok: true; count: number; leftOut: LeftOut[] } | { ok: false; error: string }

/** `text` is the contents of data.js as built by build.py. Parsed as JSON, never run. */
export async function uploadAskAnswers(text: string): Promise<UploadResult> {
  const by = await assertOwner()
  const parsed = parseAskKb(text)
  if (!parsed.ok) return parsed
  await db.askKb.create({
    data: {
      data: parsed.data as unknown as object,
      built: parsed.data.built,
      itemCount: parsed.data.items.length,
      uploadedBy: by,
    },
  })
  const old = await db.askKb.findMany({ orderBy: { createdAt: "desc" }, skip: KEEP, select: { id: true } })
  if (old.length) await db.askKb.deleteMany({ where: { id: { in: old.map((r) => r.id) } } })
  revalidatePath(PATH)
  return { ok: true, count: parsed.data.items.length, leftOut: parsed.leftOut }
}

/** Puts the copy before the live one back on top. The live one is kept underneath. */
export async function restorePreviousAskAnswers(): Promise<{ ok: boolean; error?: string }> {
  const by = await assertOwner()
  const rows = await db.askKb.findMany({ orderBy: { createdAt: "desc" }, take: 2 })
  const prev = rows[1]
  if (!prev) return { ok: false, error: "There is no earlier copy to go back to." }
  await db.askKb.create({
    data: { data: prev.data as object, built: prev.built, itemCount: prev.itemCount, uploadedBy: `${by} (went back)` },
  })
  revalidatePath(PATH)
  return { ok: true }
}
