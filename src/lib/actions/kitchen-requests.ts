"use server"

/**
 * Ask for a change to Tarte Kitchen (Chloe and Shawna only): lodge one, add
 * to it, take it back, or (Chloe) say yes or no to a held one. Claude's run
 * reads and updates these through /api/internal/change-requests. Rules and
 * status wording live in src/lib/kitchen-requests.ts. Copied from Tarte
 * Shifts (src/lib/actions/requests.ts there).
 */
import { revalidatePath } from "next/cache"
import { db } from "@/lib/db"
import { assertImproveViewer } from "@/lib/improve-auth"
import {
  CLOSED_STATUSES,
  IMPROVE_HREF,
  MAX_FILES_PER_REQUEST,
  NOTE_MAX,
  OPEN_STATUSES,
  SCREENS,
  TEXT_MAX,
  TEXT_MIN,
  appendNote,
  canAddNote,
  canDecide,
  canFollowUp,
  canWithdraw,
  checkRequestFile,
  followUpText,
  requestFileName,
  type KitchenRequestStatus,
} from "@/lib/kitchen-requests"

export type ActionResult<T> = T | { __error: string }
async function safe<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return await fn()
  } catch (e) {
    return { __error: e instanceof Error ? e.message : String(e) }
  }
}

export interface KitchenRequestFileDto {
  id: string
  name: string
  mimeType: string
  bytes: number
  url: string
}

export interface KitchenRequestDto {
  id: string
  requestedById: string
  requestedByName: string
  screen: string | null
  text: string
  status: KitchenRequestStatus
  claudeNote: string | null
  commit: string | null
  decidedByName: string | null
  decisionNote: string | null
  askedIso: string
  updatedIso: string
  doneIso: string | null
  files: KitchenRequestFileDto[]
}

/** What the browser sends for each attachment: the data-URL (already shrunk) and the original file name. */
export interface RequestFileInput {
  dataUrl: string
  name: string
}

const FILE_SELECT = { select: { id: true, name: true, mimeType: true, bytes: true }, orderBy: { createdAt: "asc" as const } }
type FileRow = { id: string; name: string; mimeType: string; bytes: number }
type Row = {
  id: string
  requestedById: string
  requestedByName: string
  screen: string | null
  text: string
  status: KitchenRequestStatus
  claudeNote: string | null
  commit: string | null
  decidedByName: string | null
  decisionNote: string | null
  createdAt: Date
  updatedAt: Date
  doneAt: Date | null
  files: FileRow[]
}
const toFileDto = (f: FileRow): KitchenRequestFileDto => ({ id: f.id, name: f.name, mimeType: f.mimeType, bytes: f.bytes, url: `${IMPROVE_HREF}/file/${f.id}` })
const toDto = (r: Row): KitchenRequestDto => ({
  id: r.id,
  requestedById: r.requestedById,
  requestedByName: r.requestedByName,
  screen: r.screen,
  text: r.text,
  status: r.status,
  claudeNote: r.claudeNote,
  commit: r.commit,
  decidedByName: r.decidedByName,
  decisionNote: r.decisionNote,
  askedIso: r.createdAt.toISOString(),
  updatedIso: r.updatedAt.toISOString(),
  doneIso: r.doneAt?.toISOString() ?? null,
  files: r.files.map(toFileDto),
})

/** Checks each attachment and shapes it for the database. Throws the first problem in plain words. */
function prepareFiles(files: RequestFileInput[] | undefined, already: number): { name: string; mimeType: string; dataUrl: string; bytes: number }[] {
  const list = Array.isArray(files) ? files : []
  if (already + list.length > MAX_FILES_PER_REQUEST) throw new Error(`Up to ${MAX_FILES_PER_REQUEST} files on one request. Send the rest as a note or a second request`)
  return list.map((f, i) => {
    const check = checkRequestFile(typeof f.dataUrl === "string" ? f.dataUrl : "")
    if (!check.ok) throw new Error(check.error)
    return { name: requestFileName(typeof f.name === "string" ? f.name : "", check.mimeType, already + i), mimeType: check.mimeType, dataUrl: f.dataUrl, bytes: check.bytes }
  })
}

const AEST_DAY = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "Australia/Brisbane" })
const refresh = () => {
  revalidatePath(IMPROVE_HREF)
  revalidatePath("/kitchen/managers")
}

export async function listKitchenRequests(): Promise<{ open: KitchenRequestDto[]; closed: KitchenRequestDto[] }> {
  await assertImproveViewer()
  const [open, closed] = await Promise.all([
    db.kitchenChangeRequest.findMany({ where: { status: { in: OPEN_STATUSES } }, orderBy: { createdAt: "asc" }, include: { files: FILE_SELECT } }),
    db.kitchenChangeRequest.findMany({ where: { status: { in: CLOSED_STATUSES }, updatedAt: { gte: new Date(Date.now() - 90 * 86400_000) } }, orderBy: { updatedAt: "desc" }, take: 50, include: { files: FILE_SELECT } }),
  ])
  return { open: open.map(toDto), closed: closed.map(toDto) }
}

/** A new change. `questionId` links the Ask Claude conversation it came from (the asker's own), so the builder reads it too. */
export async function askForKitchenChange(input: { screen: string | null; text: string; files?: RequestFileInput[]; questionId?: string | null }) {
  return safe(async () => {
    const v = await assertImproveViewer()
    const text = typeof input.text === "string" ? input.text.trim() : ""
    if (text.length < TEXT_MIN) throw new Error("Say a little more, so Claude knows what to change")
    if (text.length > TEXT_MAX) throw new Error(`Keep it under ${TEXT_MAX} characters, or send it as two requests`)
    const screen = input.screen && (SCREENS as readonly string[]).includes(input.screen) ? input.screen : null
    const files = prepareFiles(input.files, 0)
    let questionId: string | null = null
    if (input.questionId) {
      const t = await db.kitchenAskThread.findUnique({ where: { id: input.questionId }, select: { askedById: true } })
      if (!t || t.askedById !== v.id) throw new Error("That conversation is not yours")
      questionId = input.questionId
    }
    const row = await db.kitchenChangeRequest.create({ data: { requestedById: v.id, requestedByName: v.name, screen, text, questionId, files: { create: files } } })
    refresh()
    return { ok: true, id: row.id }
  })
}

export async function addNoteToKitchenRequest(id: string, note: string, files?: RequestFileInput[]) {
  return safe(async () => {
    const v = await assertImproveViewer()
    const row = await db.kitchenChangeRequest.findUniqueOrThrow({ where: { id }, include: { _count: { select: { files: true } } } })
    if (!canAddNote(row, v.id)) throw new Error("That one can't be added to any more")
    const clean = (note ?? "").trim()
    const adding = prepareFiles(files, row._count.files)
    if (!clean && !adding.length) throw new Error("Type the note first")
    if (clean.length > NOTE_MAX) throw new Error(`Keep the note under ${NOTE_MAX} characters`)
    const words = clean || (adding.length === 1 ? "(file attached)" : `(${adding.length} files attached)`)
    const text = appendNote(row.text, words, AEST_DAY.format(new Date()))
    if (text.length > TEXT_MAX + NOTE_MAX * 3) throw new Error("This one has grown too long. Take it back and ask again in two parts")
    // A question from Claude is answered by the note, so it goes back to plain waiting.
    await db.kitchenChangeRequest.update({ where: { id }, data: { text, claudeNote: row.status === "ASKED" ? null : row.claudeNote, files: { create: adding } } })
    refresh()
    return { ok: true }
  })
}

/** A reply to a built change: a new request that quotes the old one, so the same point keeps going. */
export async function followUpKitchenRequest(id: string, reply: string, files?: RequestFileInput[]) {
  return safe(async () => {
    const v = await assertImproveViewer()
    const prev = await db.kitchenChangeRequest.findUniqueOrThrow({ where: { id } })
    if (!canFollowUp(prev)) throw new Error("Only a change that is live can be replied to. Add a note to it instead")
    const clean = (reply ?? "").trim()
    if (clean.length < TEXT_MIN) throw new Error("Say a little more, so Claude knows what to change")
    if (clean.length > TEXT_MAX) throw new Error(`Keep it under ${TEXT_MAX} characters, or send it as two requests`)
    const prepared = prepareFiles(files, 0)
    const text = followUpText(prev, clean, AEST_DAY.format(prev.doneAt ?? prev.updatedAt))
    const row = await db.kitchenChangeRequest.create({ data: { requestedById: v.id, requestedByName: v.name, screen: prev.screen, text, files: { create: prepared } } })
    refresh()
    return { ok: true, id: row.id }
  })
}

export async function withdrawKitchenRequest(id: string) {
  return safe(async () => {
    const v = await assertImproveViewer()
    const row = await db.kitchenChangeRequest.findUniqueOrThrow({ where: { id } })
    if (!canWithdraw(row, v.id)) throw new Error("Only the person who asked can take it back, and only while it is open")
    await db.kitchenChangeRequest.updateMany({ where: { id, status: { in: OPEN_STATUSES } }, data: { status: "WITHDRAWN" } })
    refresh()
    return { ok: true }
  })
}

/** Chloe's yes or no. She stays the final say; Claude never decides. */
export async function decideKitchenRequest(id: string, approve: boolean, note?: string | null) {
  return safe(async () => {
    const v = await assertImproveViewer()
    const row = await db.kitchenChangeRequest.findUniqueOrThrow({ where: { id } })
    if (!canDecide(row, v.isChloe)) throw new Error(v.isChloe ? "That one is past deciding" : "Only Chloe says yes or no to these")
    const decisionNote = note?.trim().slice(0, 300) || null
    const moved = await db.kitchenChangeRequest.updateMany({
      where: { id, status: { in: ["ASKED", "HELD"] } },
      data: { status: approve ? "APPROVED" : "DECLINED", decidedByName: v.name, decidedAt: new Date(), decisionNote },
    })
    if (!moved.count) throw new Error("Someone already answered that one")
    refresh()
    return { ok: true }
  })
}

/** Undo for a one-tap decision: back to where it was. Only the decider. */
export async function reopenKitchenRequest(id: string) {
  return safe(async () => {
    const v = await assertImproveViewer()
    const row = await db.kitchenChangeRequest.findUniqueOrThrow({ where: { id } })
    if (row.decidedByName !== v.name) throw new Error("Only the person who decided can undo it")
    if (row.status !== "APPROVED" && row.status !== "DECLINED") throw new Error("That one has moved on")
    // Only while it still stands as decided: the builder may have built it in the meantime.
    const moved = await db.kitchenChangeRequest.updateMany({ where: { id, status: row.status }, data: { status: row.claudeNote ? "HELD" : "ASKED", decidedByName: null, decidedAt: null, decisionNote: null } })
    if (!moved.count) throw new Error("That one has moved on")
    refresh()
    return { ok: true }
  })
}

/** Managers tile badge: held changes waiting on Chloe. 0 for anyone else. */
export async function countHeldForChloe(): Promise<number> {
  const v = await assertImproveViewer().catch(() => null)
  if (!v?.isChloe) return 0
  return db.kitchenChangeRequest.count({ where: { status: "HELD" } })
}
