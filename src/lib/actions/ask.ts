"use server"

import { revalidatePath } from "next/cache"
import { db } from "@/lib/db"
import { assertManager } from "@/lib/manager-auth"
import { hasTier } from "@/lib/tier-auth"
import { getPerson } from "@/lib/person-session"
import {
  checkAnswerInput,
  nextAnswerId,
  parseAskKb,
  revDate,
  rowToItem,
  sameItems,
  screenItem,
  stampFor,
  type AskItem,
  type AskKbData,
  type LeftOut,
} from "@/lib/ask/kb"

// ------------------------------------------------------------------
// Ask me anything.
// Since 4 Dec 2026 the live answers are the ask_answer rows (one per
// answer), edited on the page. ask_kb keeps the Who to ask list and
// whole copies: every upload or Go back first saves the answers as
// they were, so either can be undone. Reading is for anyone the
// Managers area lets in; changing anything is owners only (Chloe and
// Shawna, the office login).
// ------------------------------------------------------------------

const PATH = "/kitchen/managers/ask"
/** Copies kept to go back to. Older rows are removed after an upload. */
const KEEP = 20

export interface AskKbState {
  data: AskKbData | null
  /** The answers are the in-app rows, so owners can edit them on the page. */
  editable: boolean
  uploadedBy: string
  uploadedAt: string | null
  /** Built label of the copy before this one, or null when there is none. */
  previousBuilt: string | null
}

const ORDER = [{ sort: "asc" as const }, { id: "asc" as const }]

export async function getAskKb(): Promise<AskKbState> {
  await assertManager()
  const [rows, answers] = await Promise.all([
    db.askKb.findMany({ orderBy: { createdAt: "desc" }, take: 2 }),
    db.askAnswer.findMany({ orderBy: ORDER }),
  ])
  const cur = rows[0]
  const copy = cur ? (cur.data as unknown as AskKbData) : null
  const meta = {
    uploadedBy: cur?.uploadedBy ?? "",
    uploadedAt: cur ? cur.createdAt.toISOString() : null,
    previousBuilt: rows[1] ? rows[1].built || "an earlier copy" : null,
  }
  if (!answers.length) return { data: copy, editable: false, ...meta }
  const latest = answers.reduce((m, r) => (r.updatedAt > m ? r.updatedAt : m), answers[0].updatedAt)
  return {
    data: { built: revDate(latest), items: answers.map(rowToItem), contacts: copy?.contacts ?? [], people: copy?.people ?? {} },
    editable: true,
    ...meta,
  }
}

async function assertOwner(): Promise<string> {
  await assertManager()
  if (!(await hasTier("OWNER"))) throw new Error("Only an owner can change the answers.")
  return (await getPerson())?.name ?? "Office"
}

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0]

/**
 * Saves the answers as they are now as a copy in ask_kb, unless the newest
 * copy already says exactly that. Called before anything replaces them all.
 */
async function saveCopyOfLive(tx: Tx, by: string, why: string, at: Date): Promise<void> {
  const answers = await tx.askAnswer.findMany({ orderBy: ORDER })
  if (!answers.length) return
  const items = answers.map(rowToItem)
  const cur = await tx.askKb.findFirst({ orderBy: { createdAt: "desc" } })
  const copy = cur ? (cur.data as unknown as AskKbData) : null
  if (copy && Array.isArray(copy.items) && sameItems(copy.items, items)) return
  const built = `${revDate(at)} (app)`
  const data: AskKbData = { built, items, contacts: copy?.contacts ?? [], people: copy?.people ?? {} }
  await tx.askKb.create({ data: { data: data as unknown as object, built, itemCount: items.length, uploadedBy: `${by} (${why})`, createdAt: at } })
}

/**
 * Every answer replaced by these, in this order. A data.js from build.py has
 * no staff flag, so an answer already here keeps the one it had and a new
 * one starts managers only.
 */
async function replaceLive(tx: Tx, items: AskItem[], by: string): Promise<void> {
  const before = new Map((await tx.askAnswer.findMany({ select: { id: true, staff: true } })).map((r) => [r.id, r.staff]))
  await tx.askAnswer.deleteMany({})
  await tx.askAnswer.createMany({
    data: items.map((it, i) => ({
      id: it.id, src: it.src ?? "", cat: it.cat || "General", venue: it.venue || "Both", q: it.q ?? "", kw: it.kw ?? "", a: it.a ?? "",
      who: it.who ?? "", st: it.st || "Draft", rev: it.rev ?? "", open: it.open ?? "", confirmedBy: it.by ?? "", updatedBy: by, sort: i + 1,
      staff: typeof it.staff === "boolean" ? it.staff : (before.get(it.id) ?? false),
    })),
  })
}

async function pruneCopies(): Promise<void> {
  const old = await db.askKb.findMany({ orderBy: { createdAt: "desc" }, skip: KEEP, select: { id: true } })
  if (old.length) await db.askKb.deleteMany({ where: { id: { in: old.map((r) => r.id) } } })
}

export type UploadResult = { ok: true; count: number; leftOut: LeftOut[] } | { ok: false; error: string }

/**
 * `text` is the contents of data.js as built by build.py. Parsed as JSON, never run.
 * Replaces every answer, including changes made on the page, so the answers
 * as they were are saved as a copy first (Go back puts them back).
 */
export async function uploadAskAnswers(text: string): Promise<UploadResult> {
  const by = await assertOwner()
  const parsed = parseAskKb(text)
  if (!parsed.ok) return parsed
  const t = Date.now()
  await db.$transaction(
    async (tx) => {
      await saveCopyOfLive(tx, by, "saved before an upload", new Date(t))
      await tx.askKb.create({
        data: {
          data: parsed.data as unknown as object,
          built: parsed.data.built,
          itemCount: parsed.data.items.length,
          uploadedBy: by,
          createdAt: new Date(t + 1),
        },
      })
      await replaceLive(tx, parsed.data.items, by)
    },
    { timeout: 30_000 }
  )
  await pruneCopies()
  revalidatePath(PATH)
  return { ok: true, count: parsed.data.items.length, leftOut: parsed.leftOut }
}

/**
 * Puts back what was live before the last upload or Go back. The answers as
 * they are now are saved first, so going back can itself be undone.
 */
export async function restorePreviousAskAnswers(): Promise<{ ok: boolean; error?: string }> {
  const by = await assertOwner()
  const rows = await db.askKb.findMany({ orderBy: { createdAt: "desc" }, take: 2 })
  const prev = rows[1]
  if (!prev) return { ok: false, error: "There is no earlier copy to go back to." }
  const items = (prev.data as unknown as AskKbData).items
  if (!Array.isArray(items) || !items.length) return { ok: false, error: "The earlier copy has no answers in it." }
  const t = Date.now()
  await db.$transaction(
    async (tx) => {
      await saveCopyOfLive(tx, by, "saved before going back", new Date(t))
      await tx.askKb.create({
        data: { data: prev.data as object, built: prev.built, itemCount: prev.itemCount, uploadedBy: `${by} (went back)`, createdAt: new Date(t + 1) },
      })
      await replaceLive(tx, items, by)
    },
    { timeout: 30_000 }
  )
  await pruneCopies()
  revalidatePath(PATH)
  return { ok: true }
}

// --- one answer at a time ------------------------------------------------

export type SaveResult = { ok: true; item: AskItem } | { ok: false; error: string }

const LOG_FIELDS = { id: true, src: true, cat: true, venue: true, q: true, kw: true, a: true, who: true, st: true, rev: true, open: true, confirmedBy: true, staff: true, updatedBy: true, updatedAt: true } as const

/**
 * Saves one answer. `id` null adds a new question (next M number, last in
 * Browse topics). Checked with the same screen as an upload; anything that
 * fails is not saved. The answer as it was is kept in ask_answer_log.
 */
export async function saveAskAnswer(id: string | null, input: unknown): Promise<SaveResult> {
  const by = await assertOwner()
  const checked = checkAnswerInput(input)
  if (!checked.ok) return checked
  const v = checked.value
  const now = new Date()

  if (id) {
    const before = await db.askAnswer.findUnique({ where: { id }, select: LOG_FIELDS })
    if (!before) return { ok: false, error: "That answer is no longer here. Refresh the page." }
    const [, saved] = await db.$transaction([
      db.askAnswerLog.create({ data: { answerId: id, action: "EDIT", by, before: JSON.parse(JSON.stringify(before)) } }),
      db.askAnswer.update({ where: { id }, data: { ...v, ...stampFor(v.st, before, by, now), updatedBy: by } }),
    ])
    revalidatePath(PATH)
    return { ok: true, item: rowToItem(saved) }
  }

  // Two owners adding at the same moment could pick the same number: try again.
  for (let attempt = 0; attempt < 3; attempt++) {
    const all = await db.askAnswer.findMany({ select: { id: true, sort: true } })
    if (!all.length) return { ok: false, error: "Load the answers first, then add a question." }
    const newId = nextAnswerId(all.map((r) => r.id))
    const sort = all.reduce((m, r) => Math.max(m, r.sort), 0) + 1
    try {
      const [saved] = await db.$transaction([
        db.askAnswer.create({ data: { id: newId, src: "Manager", ...v, ...stampFor(v.st, null, by, now), updatedBy: by, sort } }),
        db.askAnswerLog.create({ data: { answerId: newId, action: "ADD", by } }),
      ])
      revalidatePath(PATH)
      return { ok: true, item: rowToItem(saved) }
    } catch (e) {
      if ((e as { code?: string })?.code !== "P2002") throw e
    }
  }
  return { ok: false, error: "That didn't go through. Try again." }
}

/** Mark confirmed: status Verified, stamped with who and today. The text is not changed. */
export async function confirmAskAnswer(id: string): Promise<SaveResult> {
  const by = await assertOwner()
  const before = await db.askAnswer.findUnique({ where: { id }, select: LOG_FIELDS })
  if (!before) return { ok: false, error: "That answer is no longer here. Refresh the page." }
  // The same screen as every save, in case the rule has tightened since.
  const why = screenItem(before)
  if (why) return { ok: false, error: `Not confirmed: something in it ${why}. Edit it out first.` }
  const [, saved] = await db.$transaction([
    db.askAnswerLog.create({ data: { answerId: id, action: "CONFIRM", by, before: JSON.parse(JSON.stringify(before)) } }),
    db.askAnswer.update({ where: { id }, data: { st: "Verified", ...stampFor("Verified", before, by, new Date()), updatedBy: by } }),
  ])
  revalidatePath(PATH)
  return { ok: true, item: rowToItem(saved) }
}
