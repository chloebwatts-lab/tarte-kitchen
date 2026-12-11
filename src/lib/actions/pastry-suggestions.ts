"use server"

/**
 * Suggest a change, in Pastry Orders (Shawna, 9 Dec 2026). Since 11 Dec 2026
 * only Shawna and Chloe have it (getSuggestViewer is null for everyone else);
 * they see them all, set the status and reply. There is no delete: closed
 * ones stay as history. Rules and wording in src/lib/pastry-orders/suggest.ts.
 */
import { revalidatePath } from "next/cache"
import { db } from "@/lib/db"
import { checkRequestFile, requestFileName } from "@/lib/kitchen-requests"
import { sendHtmlEmail } from "@/lib/gmail/send"
import { PASTRY_ORDERS_PATH } from "@/lib/pastry-orders/push"
import { getSuggestViewer } from "@/lib/pastry-orders/suggest-auth"
import { renderSuggestionEmail } from "@/lib/pastry-orders/suggest-email"
import {
  PER_HOUR,
  REPLY_MAX,
  SUGGEST_TO,
  cleanReply,
  cleanSuggestion,
  isSuggestionStatus,
  type SuggestionInput,
} from "@/lib/pastry-orders/suggest"

type Result = { ok: true } | { ok: false; error: string }

const SIGN_IN = "Sign in first."
const MANAGERS_ONLY = "Only an owner or manager can do that."

export interface SuggestionDto {
  id: string
  byId: string
  byName: string
  screen: string
  what: string
  why: string
  urgency: string
  status: string
  statusBy: string
  reply: string
  replyBy: string
  repliedIso: string | null
  createdIso: string
  hasPhoto: boolean
  photoUrl: string | null
}

const SELECT = {
  id: true,
  byId: true,
  byName: true,
  screen: true,
  what: true,
  why: true,
  urgency: true,
  status: true,
  statusBy: true,
  reply: true,
  replyBy: true,
  repliedAt: true,
  createdAt: true,
  photoType: true,
} as const

type Row = {
  id: string
  byId: string
  byName: string
  screen: string
  what: string
  why: string
  urgency: string
  status: string
  statusBy: string
  reply: string
  replyBy: string
  repliedAt: Date | null
  createdAt: Date
  photoType: string
}

const toDto = (r: Row): SuggestionDto => ({
  id: r.id,
  byId: r.byId,
  byName: r.byName,
  screen: r.screen,
  what: r.what,
  why: r.why,
  urgency: r.urgency,
  status: r.status,
  statusBy: r.statusBy,
  reply: r.reply,
  replyBy: r.replyBy,
  repliedIso: r.repliedAt?.toISOString() ?? null,
  createdIso: r.createdAt.toISOString(),
  hasPhoto: !!r.photoType,
  photoUrl: r.photoType ? `${PASTRY_ORDERS_PATH}/suggest/photo/${r.id}` : null,
})

function refresh() {
  revalidatePath(PASTRY_ORDERS_PATH)
  revalidatePath("/staffaccess")
}

/** Send a suggestion. Name, day and screen are filled in here and by the page. */
export async function suggestChange(input: SuggestionInput & { photo?: { dataUrl: string; name: string } | null }): Promise<Result> {
  const me = await getSuggestViewer()
  if (!me) return { ok: false, error: SIGN_IN }
  const clean = cleanSuggestion(input)
  if (!clean.ok) return clean
  let photo: { photo: string; photoType: string; photoName: string } | null = null
  if (input?.photo) {
    const dataUrl = typeof input.photo.dataUrl === "string" ? input.photo.dataUrl : ""
    const check = checkRequestFile(dataUrl)
    if (!check.ok) return { ok: false, error: check.error }
    if (!check.mimeType.startsWith("image/")) return { ok: false, error: "A photo or screenshot only." }
    photo = { photo: dataUrl, photoType: check.mimeType, photoName: requestFileName(typeof input.photo.name === "string" ? input.photo.name : "", check.mimeType, 0) }
  }
  const recent = await db.pastrySuggestion.count({ where: { byId: me.id, createdAt: { gte: new Date(Date.now() - 3600_000) } } })
  if (recent >= PER_HOUR) return { ok: false, error: "That is a lot of suggestions in one hour. Try again a bit later." }
  const row = await db.pastrySuggestion.create({
    data: { byId: me.id, byName: me.name, ...clean.value, ...(photo ?? {}) },
    select: { createdAt: true },
  })
  // Shawna hears about every new one; a Gmail hiccup never loses the suggestion.
  try {
    const mail = renderSuggestionEmail({ ...clean.value, byName: me.name, createdIso: row.createdAt.toISOString(), hasPhoto: !!photo })
    await sendHtmlEmail({
      to: SUGGEST_TO,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      attachments: photo ? [{ filename: photo.photoName, mimeType: photo.photoType, content: Buffer.from(photo.photo.slice(photo.photo.indexOf(",") + 1), "base64") }] : undefined,
    })
  } catch (err) {
    console.error("[pastry-suggest] email failed:", err)
  }
  refresh()
  return { ok: true }
}

/** Owners and managers: every suggestion. Everyone else: their own. */
export async function listSuggestions(): Promise<{ ok: true; manage: boolean; items: SuggestionDto[] } | { ok: false; error: string }> {
  const me = await getSuggestViewer()
  if (!me) return { ok: false, error: SIGN_IN }
  const rows = await db.pastrySuggestion.findMany({
    where: me.manage ? {} : { byId: me.id },
    orderBy: { createdAt: "desc" },
    take: 500,
    select: SELECT,
  })
  return { ok: true, manage: me.manage, items: rows.map(toDto) }
}

/** Owners and managers: how many are New, and how many of those are urgent. Null for everyone else. */
export async function countNewSuggestions(): Promise<{ fresh: number; urgent: number } | null> {
  const me = await getSuggestViewer()
  if (!me?.manage) return null
  const rows = await db.pastrySuggestion.findMany({ where: { status: "NEW" }, select: { urgency: true } })
  return { fresh: rows.length, urgent: rows.filter((r) => r.urgency === "URGENT").length }
}

/** Owners and managers: set the status and the reply note the person sees. */
export async function updateSuggestion(id: string, status: string, reply: string): Promise<Result> {
  const me = await getSuggestViewer()
  if (!me) return { ok: false, error: SIGN_IN }
  if (!me.manage) return { ok: false, error: MANAGERS_ONLY }
  if (!isSuggestionStatus(status)) return { ok: false, error: "Pick a status." }
  const note = cleanReply(reply)
  if (note === null) return { ok: false, error: `Keep the reply under ${REPLY_MAX} characters.` }
  const row = typeof id === "string" && id ? await db.pastrySuggestion.findUnique({ where: { id }, select: { status: true, reply: true } }) : null
  if (!row) return { ok: false, error: "That suggestion is not there any more." }
  const now = new Date()
  const data = {
    ...(row.status !== status ? { status, statusBy: me.name, statusAt: now } : {}),
    ...(row.reply !== note ? { reply: note, replyBy: note ? me.name : "", repliedAt: note ? now : null } : {}),
  }
  if (Object.keys(data).length) await db.pastrySuggestion.update({ where: { id }, data })
  refresh()
  return { ok: true }
}
