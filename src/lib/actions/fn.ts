"use server"

/**
 * Functions: what staff do on the screens (Shawna, 2 Dec 2026).
 *
 * Every change records the name of the person signed in, in the function's
 * change log. Managers, supervisors and owners edit, resolve flags and manage
 * invoices; everyone signed in can tick run sheet steps and prep lines off.
 * A field a person changes is marked theirs, so the inbox scan never
 * overwrites it (it raises a flag instead).
 */

import { revalidatePath } from "next/cache"
import { db } from "@/lib/db"
import { whoAmI, type Me } from "@/lib/fn/data"
import { mayOpen } from "@/lib/tier-auth"
import { FIXABLE_FIELDS, type FlagFix } from "@/lib/fn/flags"
import { GUEST_OPTIONS } from "@/lib/fn/plan"
import { FN_PATH, brisbaneIso, cleanTime, dmy, invoiceNumber, newId, plain, validDay } from "@/lib/fn/shared"
import { bookingsFromInbox, functionFromBooking } from "@/lib/fn/match"
import { DISMISSED_ROW, MISSING_ROW, readDismissed, readInbox, type MissingState } from "@/lib/fn/scan"
import { checkSource, functionFromEntry } from "@/lib/fn/calendar-intake"
import { calendarEntries } from "@/lib/upcoming/merge"
import { getTeamCalendarEvents } from "@/lib/functions/calendar"
import type { Prisma } from "@/generated/prisma/client"

type Result = { ok: true; id?: string } | { ok: false; error: string; /** The invoice is on this other function: the same press with `move` takes it off there. */ on?: string }

const SIGN_IN = "Sign in first."
const MANAGERS_ONLY = "Only a manager, supervisor or owner can change this."

async function me(manager = true): Promise<Me | string> {
  const m = await whoAmI()
  if (!m) return SIGN_IN
  // Actions can be called by id with just a staff cookie: the same gate as the pages
  // (owners only until Shawna signs off the first import, src/lib/access/tiers.ts).
  if (!(await mayOpen("/kitchen/fn"))) return "Functions is not open on this sign in yet."
  if (manager && !m.manager) return MANAGERS_ONLY
  return m
}

function refresh(id?: string) {
  revalidatePath(FN_PATH, "layout")
  if (id) revalidatePath(`${FN_PATH}/${id}`, "layout")
}

async function log(functionId: string, action: string, detail: string, by: Me, enquiryId = "") {
  await db.fnLog.create({ data: { functionId, enquiryId, at: brisbaneIso(), action, detail: detail.slice(0, 1000), by: by.name, source: "staff" } })
}

const TEXT_FIELDS = ["name", "customerName", "customerEmail", "customerPhone", "eventType", "style", "venue", "space", "setupNotes", "notes", "dietText", "extras"] as const
const TIME_FIELDS = ["arrive", "start", "finish"] as const

export interface FunctionPatch {
  name?: string
  customerName?: string
  customerEmail?: string
  customerPhone?: string
  eventType?: string
  style?: string
  venue?: string
  space?: string
  setupNotes?: string
  notes?: string
  dietText?: string
  extras?: string
  date?: string
  arrive?: string
  start?: string
  finish?: string
  pax?: number | null
  kidsPax?: number
  status?: string
  thankYouSent?: boolean
}

function cleanPatch(p: FunctionPatch): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const k of TEXT_FIELDS) if (typeof p[k] === "string") out[k] = plain(p[k], k === "setupNotes" || k === "notes" ? 4000 : 300)
  for (const k of TIME_FIELDS) if (typeof p[k] === "string") out[k] = cleanTime(p[k])
  if (typeof p.date === "string") out.date = validDay(p.date)
  if (p.pax === null) out.pax = null
  else if (typeof p.pax === "number" && Number.isFinite(p.pax)) out.pax = Math.max(0, Math.min(500, Math.round(p.pax)))
  if (typeof p.kidsPax === "number" && Number.isFinite(p.kidsPax)) out.kidsPax = Math.max(0, Math.min(200, Math.round(p.kidsPax)))
  if (typeof p.status === "string" && ["confirmed", "tbc", "cancelled", "hidden"].includes(p.status)) out.status = p.status
  if (typeof p.thankYouSent === "boolean") out.thankYouSent = p.thankYouSent
  return out
}

/** When it was cancelled: the feed and the daily check tell a booking made again from one that is off by this. */
const offAt = (status: unknown) => (status === "cancelled" ? brisbaneIso() : null)

export async function updateFunction(id: string, patch: FunctionPatch): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const f = await db.fnFunction.findUnique({ where: { id } })
  if (!f) return { ok: false, error: "Function not found." }
  const data = cleanPatch(patch)
  const changed = Object.keys(data).filter((k) => JSON.stringify((f as Record<string, unknown>)[k]) !== JSON.stringify(data[k]))
  if (!changed.length) return { ok: true }
  const manual = [...new Set([...f.manual, ...changed.filter((k) => k !== "thankYouSent" && k !== "notes")])]
  await db.fnFunction.update({ where: { id }, data: { ...data, ...(changed.includes("status") ? { cancelledAt: offAt(data.status) } : {}), manual, updatedAt: brisbaneIso(), updatedBy: m.name } })
  await log(id, "Edited", changed.map((k) => `${k}: ${String((f as Record<string, unknown>)[k] ?? "")} -> ${String(data[k] ?? "")}`).join("; "), m)
  // Order numbers follow guests: they are worked out again the next time they are opened.
  refresh(id)
  return { ok: true }
}

export async function createFunction(patch: FunctionPatch): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const data = cleanPatch(patch)
  if (!data.name) return { ok: false, error: "Give it a name." }
  const id = newId("fn")
  // A hold added here is not a person's last word on the status: it turns confirmed when the deposit comes in.
  await db.fnFunction.create({ data: { id, name: String(data.name), ...data, cancelledAt: offAt(data.status), manual: Object.keys(data).filter((k) => k !== "status"), source: "manual", updatedAt: brisbaneIso(), updatedBy: m.name } as never })
  await log(id, "Created", "Added by hand", m)
  refresh(id)
  return { ok: true, id }
}

/** Apply one of a flag's fixes (or just resolve it), with an optional note. */
export async function resolveFlag(flagId: string, fixIndex: number | null, note = ""): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const flag = await db.fnFlag.findUnique({ where: { id: flagId } })
  if (!flag) return { ok: false, error: "That flag is gone." }
  if (flag.status !== "open") return { ok: true }
  const fixes = (Array.isArray(flag.fixes) ? flag.fixes : []) as unknown as FlagFix[]
  const fix = fixIndex == null ? null : fixes[fixIndex]
  let did = fix?.label ?? "Resolved"
  if (fix?.kind === "set" && flag.functionId && (FIXABLE_FIELDS as readonly string[]).includes(fix.field)) {
    const r = await updateFunction(flag.functionId, { [fix.field]: fix.value } as FunctionPatch)
    if (!r.ok) return r
  } else if (fix?.kind === "hide" && flag.functionId) {
    await db.fnFunction.update({ where: { id: flag.functionId }, data: { status: "hidden", cancelledAt: null, updatedAt: brisbaneIso(), updatedBy: m.name } })
    await log(flag.functionId, "Hidden", flag.reason, m)
  } else if (fix?.kind === "invoice") {
    const inv = await db.fnInvoice.findUnique({ where: { id: fix.invoiceId } })
    if (inv) {
      const patch: Record<string, unknown> = { ...fix.patch, updatedAt: brisbaneIso(), updatedBy: m.name }
      if (fix.patch.status === "paid") patch.paidAt = fix.patch.paidAt || brisbaneIso().slice(0, 10)
      if (fix.patch.status === "paid" && !fix.patch.paidHow) patch.paidHow = m.name
      await db.fnInvoice.update({ where: { id: inv.id }, data: { ...patch, manual: [...new Set([...inv.manual, ...Object.keys(fix.patch)])] } })
      // Someone else's PDF taken off: its number comes off the function too, or it keeps showing as this booking's reference.
      if (fix.patch.number === "" && inv.number) {
        const f = await db.fnFunction.findUnique({ where: { id: inv.functionId }, select: { refs: true } })
        if (f?.refs.includes(inv.number)) await db.fnFunction.update({ where: { id: inv.functionId }, data: { refs: f.refs.filter((r) => r !== inv.number) } })
      }
      await log(inv.functionId, "Invoice", `${fix.label}: ${inv.kind} ${inv.number}`.trim(), m)
    }
  } else if (fix?.kind === "package") {
    await db.fnPackage.update({ where: { id: fix.packageId }, data: { ...fix.patch, updatedBy: m.name } })
  } else if (fix?.kind === "keep" && flag.functionId) {
    // Keep what is there: the field becomes the person's, so the same email will not raise it again.
    did = fix.label
  }
  await db.fnFlag.update({ where: { id: flagId }, data: { status: "resolved", resolvedBy: m.name, resolvedAt: brisbaneIso(), resolvedNote: [did, plain(note, 500)].filter(Boolean).join(". ") } })
  if (flag.functionId) await log(flag.functionId, "Flag resolved", `${flag.reason} -> ${did}${note ? ` (${plain(note, 300)})` : ""}`, m)
  refresh(flag.functionId || undefined)
  return { ok: true }
}

export async function reopenFlag(flagId: string): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const flag = await db.fnFlag.update({ where: { id: flagId }, data: { status: "open", resolvedBy: "", resolvedAt: "", resolvedNote: "" } })
  if (flag.functionId) await log(flag.functionId, "Flag reopened", flag.reason, m)
  refresh(flag.functionId || undefined)
  return { ok: true }
}

// ---- invoices -------------------------------------------------------------

export interface InvoicePatch {
  kind?: string
  label?: string
  number?: string
  amount?: number
  due?: string
  status?: string
  /** The number is on another function: take the booking's invoices off there and put them here. */
  move?: boolean
}

/**
 * Put a TARTE number on a function: its reference and hello@ thread come too, so
 * the next scan keeps it here. When the number (or another invoice on the same
 * thread) sits on a different function, `move` brings those lines across.
 */
async function claimNumber(functionId: string, number: string, move: boolean, m: Me, inbox: Awaited<ReturnType<typeof readInbox>>): Promise<{ ok: true; rowId: string | null } | { ok: false; error: string; on?: string }> {
  const f = await db.fnFunction.findUnique({ where: { id: functionId } })
  if (!f) return { ok: false, error: "Function not found." }
  const here = await db.fnInvoice.findFirst({ where: { functionId, number } })
  if (here && f.refs.includes(number)) return { ok: true, rowId: here.id }
  const thread = inbox.invoices.find((i) => i.number === number)?.threadId ?? ""
  const booking = thread ? bookingsFromInbox(inbox.invoices.filter((i) => i.threadId === thread)).find((b) => b.threadId === thread) : undefined
  const numbers = booking ? [...new Set([number, ...booking.refs])] : [number]
  const rows = await db.fnInvoice.findMany({ where: { number: { in: numbers }, NOT: { functionId: "" } } })
  const others = await db.fnFunction.findMany({ where: { id: { not: functionId }, status: { not: "hidden" }, OR: [{ id: { in: rows.map((r) => r.functionId) } }, ...(thread ? [{ threads: { has: thread } }] : []), { refs: { has: number } }] } })
  if (others.length && !move) {
    const o = others[0]
    return { ok: false, error: `${number} is on "${o.name}"${o.date ? `, ${dmy(o.date)}` : ""}.`, on: o.name }
  }
  const at = brisbaneIso()
  for (const o of others) {
    const mine = rows.filter((r) => r.functionId === o.id)
    await db.fnFunction.update({ where: { id: o.id }, data: { refs: o.refs.filter((r) => !numbers.includes(r)), threads: o.threads.filter((t) => t !== thread), updatedAt: at, updatedBy: m.name } })
    if (mine.length) await db.fnInvoice.updateMany({ where: { id: { in: mine.map((r) => r.id) } }, data: { functionId, updatedAt: at, updatedBy: m.name } })
    await log(o.id, "Invoice moved", `${numbers.join(", ")} moved to "${f.name}"`, m)
    await log(functionId, "Invoice moved", `${numbers.join(", ")} moved here from "${o.name}"`, m)
  }
  await db.fnFunction.update({ where: { id: functionId }, data: { refs: [...new Set([...f.refs, ...numbers])].sort(), threads: thread ? [...new Set([...f.threads, thread])] : f.threads } })
  if (thread && others.length) await db.fnEnquiry.updateMany({ where: { threadId: thread, functionId: { in: others.map((o) => o.id) } }, data: { functionId, updatedAt: at, updatedBy: m.name } })
  const row = await db.fnInvoice.findFirst({ where: { functionId, number } })
  return { ok: true, rowId: row?.id ?? null }
}

export async function saveInvoice(functionId: string, invoiceId: string | null, p: InvoicePatch): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const data: Record<string, unknown> = {}
  if (p.kind && ["deposit", "balance", "other"].includes(p.kind)) data.kind = p.kind
  if (typeof p.label === "string") data.label = plain(p.label, 120)
  const inbox = p.number?.trim() ? await readInbox() : null
  if (typeof p.number === "string") {
    const n = invoiceNumber(p.number, inbox?.invoices.map((i) => i.number))
    // Never saved without its number in silence: that looked like nothing had happened.
    if (n === null) return { ok: false, error: `"${plain(p.number, 40)}" does not look like an invoice number. Type it like TARTE-2026-00000, or leave it blank.` }
    data.number = n
  }
  if (typeof p.amount === "number" && Number.isFinite(p.amount)) data.amount = Math.max(0, Math.round(p.amount * 100) / 100)
  if (typeof p.due === "string") data.due = validDay(p.due)
  if (p.status === "paid" || p.status === "outstanding") {
    data.status = p.status
    data.paidAt = p.status === "paid" ? brisbaneIso().slice(0, 10) : ""
    data.paidHow = p.status === "paid" ? m.name : ""
  }
  const at = brisbaneIso()
  if (invoiceId) {
    const inv = await db.fnInvoice.findUnique({ where: { id: invoiceId } })
    if (!inv || inv.functionId !== functionId) return { ok: false, error: "Invoice not found." }
    if (data.number && data.number !== inv.number) {
      const c = await claimNumber(functionId, String(data.number), !!p.move, m, inbox!)
      if (!c.ok) return c
    }
    await db.fnInvoice.update({ where: { id: invoiceId }, data: { ...data, manual: [...new Set([...inv.manual, ...Object.keys(data)])], updatedAt: at, updatedBy: m.name } })
    await log(functionId, "Invoice", `${inv.kind} ${inv.number}: ${Object.entries(data).map(([k, v]) => `${k} ${v}`).join(", ")}`, m)
  } else {
    if (!data.number && !(Number(data.amount) > 0)) return { ok: false, error: "Type the invoice number or the amount." }
    if (data.number) {
      const c = await claimNumber(functionId, String(data.number), !!p.move, m, inbox!)
      if (!c.ok) return c
      if (c.rowId) {
        // It is on this function already (just moved here, or the scan had it): what was typed goes on that line.
        const typed = Object.fromEntries(Object.entries(data).filter(([k, v]) => k !== "number" && k !== "kind" && v !== "" && !(k === "amount" && !(Number(v) > 0))))
        const row = await db.fnInvoice.findUnique({ where: { id: c.rowId } })
        if (row && Object.keys(typed).length) await db.fnInvoice.update({ where: { id: c.rowId }, data: { ...typed, manual: [...new Set([...row.manual, ...Object.keys(typed)])], updatedAt: at, updatedBy: m.name } })
        await log(functionId, "Invoice added", `${data.number}${typed.amount ? ` ${typed.amount}` : ""}`, m)
        refresh()
        refresh(functionId)
        return { ok: true }
      }
    }
    const id = newId("inv")
    await db.fnInvoice.create({ data: { id, functionId, kind: String(data.kind ?? "other"), ...data, source: "manual", manual: Object.keys(data), updatedAt: at, updatedBy: m.name } as never })
    await log(functionId, "Invoice added", `${data.kind ?? "other"} ${data.number ?? ""} ${data.amount ?? ""}`, m)
  }
  refresh(functionId)
  return { ok: true }
}

// ---- the daily check: on the calendar or invoiced, not in Functions ----------

/** Put one line of the daily check in Functions: from its calendar entry, or its hello@ invoice. */
export async function addFromCheck(key: string): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const state = (await db.fnScan.findUnique({ where: { id: MISSING_ROW } }))?.stats as unknown as MissingState | null
  const item = state?.items.find((i) => i.key === key)
  if (!item || !item.date) return { ok: false, error: "That one is no longer on the list." }
  const at = brisbaneIso()
  const from = checkSource(key)
  let id = ""
  if (from.cal) {
    const events = await getTeamCalendarEvents(item.date, item.date)
    if (!events) return { ok: false, error: "The hello@ calendar could not be read just now. Try again in a minute." }
    const c = calendarEntries(events, { from: item.date, to: item.date }).find((x) => x.item.id === `cal:${from.cal}`)
    const raw = events.find((e) => e.id === from.cal)
    if (!c || !raw) return { ok: false, error: "That entry has moved or gone from the calendar." }
    const f = functionFromEntry(raw, c)
    id = f.id
    const was = await db.fnFunction.findUnique({ where: { id }, select: { status: true, manual: true } })
    if (was?.status === "cancelled" || was?.status === "hidden") {
      // It was taken off here, and a person says it is on.
      await db.fnFunction.update({ where: { id }, data: { date: f.date, start: f.start, finish: f.finish, ...(f.pax ? { pax: f.pax } : {}), status: f.status, cancelledAt: null, manual: was.manual.filter((x) => x !== "status"), updatedAt: at, updatedBy: m.name } })
      await log(id, "On again", `From the daily check: ${f.title}`, m)
    } else if (!was) {
      await db.fnFunction.create({ data: { id, name: f.name, date: f.date, start: f.start, finish: f.finish, pax: f.pax, venue: f.venue, space: f.space, style: f.style, status: f.status, source: "calendar", updatedAt: at, updatedBy: m.name } })
      await log(id, "Created", `From the daily check: ${f.title}`, m)
    }
  } else {
    const ref = from.inv ?? ""
    const inbox = await readInbox()
    // The booking the invoice stands for, or, when a newer one on the same emails is for another day, that invoice on its own.
    const b =
      bookingsFromInbox(inbox.invoices, inbox.payments).find((x) => x.mainRef === ref) ??
      bookingsFromInbox(inbox.invoices.filter((i) => i.number === ref), inbox.payments.filter((p) => p.invoiceNumber === ref))[0]
    if (!b || !b.date) return { ok: false, error: "That invoice could not be read." }
    const holders = await db.fnFunction.findMany({ where: { threads: { has: b.threadId } }, select: { id: true, date: true, status: true, manual: true } })
    // Already on for that day. One hidden here comes back; one that was cancelled stays as it was and a new one is made.
    const on = holders.find((h) => (h.status === "confirmed" || h.status === "tbc") && h.date === b.date)
    const hid = holders.find((h) => h.status === "hidden")
    id = on?.id ?? hid?.id ?? newId("fn")
    if (!on && hid) {
      await db.fnFunction.update({ where: { id }, data: { date: b.date, status: functionFromBooking(b).status, cancelledAt: null, manual: hid.manual.filter((x) => x !== "status"), updatedAt: at, updatedBy: m.name } })
      await log(id, "On again", `From the daily check: ${ref}`, m)
    } else if (!on) {
      const f = functionFromBooking(b)
      await db.fnFunction.create({ data: { id, name: f.name, customerName: f.customerName, customerEmail: f.customerEmail, eventType: f.eventType, style: f.style, venue: f.venue, space: f.space, date: f.date, start: f.start, finish: f.finish, pax: f.pax, status: f.status, dietText: f.dietText, extras: f.extras, refs: f.refs, threads: f.threads, source: "scan", updatedAt: at, updatedBy: m.name } })
      await log(id, "Created", `From the daily check: ${ref}`, m)
    }
  }
  await db.fnScan.update({ where: { id: MISSING_ROW }, data: { stats: { ...state!, items: state!.items.filter((i) => i.key !== key) } as unknown as Prisma.InputJsonValue } })
  refresh(id)
  return { ok: true, id }
}

/**
 * "Same booking": a person says the invoice on the daily check is this
 * function. It gets the invoice's email thread, so the next scan is certain of
 * it and fills in the rest. A calendar entry has nothing to carry over: it is
 * only ticked off.
 */
export async function sameFromCheck(key: string): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const { inv } = checkSource(key)
  if (!inv) return dismissFromCheck(key)
  const state = (await db.fnScan.findUnique({ where: { id: MISSING_ROW } }))?.stats as unknown as MissingState | null
  const item = state?.items.find((i) => i.key === key)
  if (!state || !item?.fnId) return { ok: false, error: "That one is no longer on the list." }
  const f = await db.fnFunction.findUnique({ where: { id: item.fnId } })
  if (!f || f.status === "cancelled" || f.status === "hidden") return { ok: false, error: "That function is no longer on. Use Add it instead." }
  const inbox = await readInbox()
  const b = bookingsFromInbox(inbox.invoices, inbox.payments).find((x) => x.mainRef === inv)
  if (!b) return { ok: false, error: "That invoice could not be read." }
  const taken = await db.fnFunction.findFirst({ where: { id: { not: f.id }, status: { in: ["confirmed", "tbc"] }, threads: { has: b.threadId } }, select: { name: true } })
  if (taken) return { ok: false, error: `${inv} is on "${taken.name}" now.` }
  await db.fnFunction.update({ where: { id: f.id }, data: { threads: [...new Set([...f.threads, b.threadId])], refs: [...new Set([...f.refs, ...b.refs])].sort(), updatedAt: brisbaneIso(), updatedBy: m.name } })
  await log(f.id, "Invoice linked", `${b.refs.join(", ")}, from the daily check. The next check fills in the rest.`, m)
  await db.fnScan.update({ where: { id: MISSING_ROW }, data: { stats: { ...state, items: state.items.filter((i) => i.key !== key) } as unknown as Prisma.InputJsonValue } })
  refresh(f.id)
  return { ok: true, id: f.id }
}

/** "Not a function": it drops off the daily check and stays off. */
export async function dismissFromCheck(key: string): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const state = (await db.fnScan.findUnique({ where: { id: MISSING_ROW } }))?.stats as unknown as MissingState | null
  const item = state?.items.find((i) => i.key === key)
  if (!state || !item) return { ok: true }
  const stats = { keys: { ...(await readDismissed()), [key]: { by: m.name, at: brisbaneIso(), text: item.text.slice(0, 200) } } } as unknown as Prisma.InputJsonValue
  await db.fnScan.upsert({ where: { id: DISMISSED_ROW }, create: { id: DISMISSED_ROW, stats }, update: { stats } })
  await db.fnScan.update({ where: { id: MISSING_ROW }, data: { stats: { ...state, items: state.items.filter((i) => i.key !== key) } as unknown as Prisma.InputJsonValue } })
  refresh()
  return { ok: true }
}

// ---- dietaries --------------------------------------------------------------

export async function saveDietary(functionId: string, dietId: string | null, d: { count: number; guest: string; requirement: string; allergens: string[]; note: string }): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const keys = new Set(GUEST_OPTIONS.map((o) => o.key))
  const data = {
    count: Math.max(1, Math.min(200, Math.round(Number(d.count) || 1))),
    guest: plain(d.guest, 120),
    requirement: plain(d.requirement, 300),
    allergens: (d.allergens ?? []).filter((a) => keys.has(a)),
    note: plain(d.note, 1000),
  }
  if (!data.requirement && !data.allergens.length) return { ok: false, error: "Say what the requirement is." }
  if (dietId) await db.fnDietary.update({ where: { id: dietId }, data })
  else await db.fnDietary.create({ data: { id: newId("diet"), functionId, ...data, source: "manual" } })
  await log(functionId, dietId ? "Dietary changed" : "Dietary added", `${data.count} x ${data.requirement || data.allergens.join(", ")}${data.guest ? ` (${data.guest})` : ""}`, m)
  refresh(functionId)
  return { ok: true }
}

export async function removeDietary(dietId: string): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const d = await db.fnDietary.findUnique({ where: { id: dietId } })
  if (!d) return { ok: true }
  await db.fnDietary.delete({ where: { id: dietId } })
  await log(d.functionId, "Dietary removed", `${d.count} x ${d.requirement}${d.guest ? ` (${d.guest})` : ""}`, m)
  refresh(d.functionId)
  return { ok: true }
}

// ---- run sheet ----------------------------------------------------------------

export async function saveRunItem(functionId: string, itemId: string | null, r: { time: string; title: string; detail: string; sort?: number }): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const data = { time: plain(r.time, 20), title: plain(r.title, 300), detail: plain(r.detail, 1000) }
  if (!data.title) return { ok: false, error: "Give the step a name." }
  if (itemId) await db.fnRunItem.update({ where: { id: itemId }, data })
  else {
    const n = await db.fnRunItem.count({ where: { functionId } })
    await db.fnRunItem.create({ data: { id: newId("run"), functionId, ...data, sort: r.sort ?? n } })
  }
  await log(functionId, itemId ? "Run sheet changed" : "Run sheet step added", `${data.time} ${data.title}`, m)
  refresh(functionId)
  return { ok: true }
}

export async function removeRunItem(itemId: string): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const r = await db.fnRunItem.findUnique({ where: { id: itemId } })
  if (!r) return { ok: true }
  await db.fnRunItem.delete({ where: { id: itemId } })
  await log(r.functionId, "Run sheet step removed", `${r.time} ${r.title}`, m)
  refresh(r.functionId)
  return { ok: true }
}

/** Anyone signed in ticks a run sheet step off; their name goes on it. */
export async function tickRunItem(itemId: string, done: boolean): Promise<Result> {
  const m = await me(false)
  if (typeof m === "string") return { ok: false, error: m }
  const r = await db.fnRunItem.update({ where: { id: itemId }, data: { done, doneBy: done ? m.name : "", doneAt: done ? brisbaneIso() : "" } })
  await log(r.functionId, done ? "Ticked off" : "Unticked", `${r.time} ${r.title}`, m)
  refresh(r.functionId)
  return { ok: true }
}

// ---- order numbers -----------------------------------------------------------

/** Anyone signed in ticks a prep line off (cook list, bake list). */
export async function tickOrderItem(itemId: string, done: boolean): Promise<Result> {
  const m = await me(false)
  if (typeof m === "string") return { ok: false, error: m }
  const r = await db.fnOrderItem.update({ where: { id: itemId }, data: { done, doneBy: done ? m.name : "", doneAt: done ? brisbaneIso() : "" } })
  await log(r.functionId, done ? "Prep done" : "Prep undone", r.item, m)
  refresh(r.functionId)
  return { ok: true }
}

export async function setOrderOverride(itemId: string, value: number | null): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const v = value == null || !Number.isFinite(value) ? null : Math.max(0, Math.min(5000, Math.round(value)))
  const r = await db.fnOrderItem.update({ where: { id: itemId }, data: { override: v } })
  await log(r.functionId, "Order number", `${r.item}: ${v == null ? `back to ${r.computed}` : v}`, m)
  refresh(r.functionId)
  return { ok: true }
}

export async function setOrderIncluded(itemId: string, included: boolean): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const r = await db.fnOrderItem.update({ where: { id: itemId }, data: { included } })
  await log(r.functionId, included ? "Serving" : "Not serving", r.item, m)
  refresh(r.functionId)
  return { ok: true }
}

export async function renameOrderItem(itemId: string, name: string): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const n = plain(name, 200)
  if (!n) return { ok: false, error: "Give it a name." }
  const was = await db.fnOrderItem.findUnique({ where: { id: itemId } })
  if (!was) return { ok: false, error: "That line is gone." }
  // Menu lines are matched to the package by name: renaming one here would add it again on the next sync.
  if (was.ratio != null || was.allergyPlate) return { ok: false, error: "Rename menu items in Packages." }
  const r = await db.fnOrderItem.update({ where: { id: itemId }, data: { item: n } })
  await log(r.functionId, "Item renamed", n, m)
  refresh(r.functionId)
  return { ok: true }
}

/** "Ready by" for one course of a function. */
export async function setCourseDue(functionId: string, category: string, due: string): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  await db.fnOrderItem.updateMany({ where: { functionId, category }, data: { due: plain(due, 40) } })
  await log(functionId, "Ready by", `${category}: ${due}`, m)
  refresh(functionId)
  return { ok: true }
}

/** An extra on the order (a cake, more scones): never touched by the guest maths. */
export async function addOrderExtra(functionId: string, x: { item: string; qty: number; role: string; category?: string }): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const item = plain(x.item, 200)
  if (!item) return { ok: false, error: "Say what the extra is." }
  const role = ["pastry", "kitchen", "foh"].includes(x.role) ? x.role : "pastry"
  await db.fnOrderItem.create({ data: { id: newId("item"), functionId, category: plain(x.category ?? "Extras", 80) || "Extras", item, ratio: null, computed: Math.max(0, Math.round(Number(x.qty) || 0)), role, sort: 3000, allergensConfirmed: false } })
  await db.fnFunction.update({ where: { id: functionId }, data: { numbersAt: brisbaneIso() } }).catch(() => null)
  await log(functionId, "Extra added", `${x.qty} x ${item} (${role})`, m)
  refresh(functionId)
  return { ok: true }
}

/** Only extras can be removed; a menu item is unticked instead (Georgia's rule). */
export async function removeOrderExtra(itemId: string): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const r = await db.fnOrderItem.findUnique({ where: { id: itemId } })
  if (!r) return { ok: true }
  if (r.ratio != null || r.allergyPlate) return setOrderIncluded(itemId, false)
  await db.fnOrderItem.delete({ where: { id: itemId } })
  await log(r.functionId, "Extra removed", r.item, m)
  refresh(r.functionId)
  return { ok: true }
}

export async function setItemAllergens(itemId: string, allergens: string[], confirmed: boolean): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const clean = allergens.map((a) => plain(a, 20)).filter(Boolean)
  const r = await db.fnOrderItem.update({ where: { id: itemId }, data: { allergens: clean, allergensConfirmed: confirmed } })
  // As in Georgia's app: the package's item takes the same tags, so later functions start right.
  const f = await db.fnFunction.findUnique({ where: { id: r.functionId }, select: { style: true } })
  if (f?.style && r.ratio != null) await db.fnRatio.updateMany({ where: { style: f.style, item: { equals: r.item, mode: "insensitive" } }, data: { allergens: clean, allergensConfirmed: confirmed, updatedBy: m.name } })
  await log(r.functionId, "Allergens", `${r.item}: ${clean.join(", ") || "none"}${confirmed ? " (confirmed)" : ""}`, m)
  refresh(r.functionId)
  return { ok: true }
}

/** Work the numbers out from the package for the first time (or again after a package change). */
export async function generateNumbers(functionId: string): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  await db.fnFunction.update({ where: { id: functionId }, data: { numbersAt: brisbaneIso() } })
  const { syncNumbers } = await import("@/lib/fn/data")
  await syncNumbers(functionId)
  await log(functionId, "Order numbers worked out", "", m)
  refresh(functionId)
  return { ok: true }
}

// ---- staff on the function ------------------------------------------------------

export async function saveRole(functionId: string, roleId: string | null, r: { role: string; name: string; staffId?: string }): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const data = { role: plain(r.role, 120) || "Staff", name: plain(r.name, 120), staffId: plain(r.staffId ?? "", 80) }
  if (roleId) await db.fnRole.update({ where: { id: roleId }, data })
  else await db.fnRole.create({ data: { id: newId("role"), functionId, ...data, sort: await db.fnRole.count({ where: { functionId } }) } })
  await log(functionId, "Staff", `${data.role}: ${data.name}`, m)
  refresh(functionId)
  return { ok: true }
}

export async function removeRole(roleId: string): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const r = await db.fnRole.findUnique({ where: { id: roleId } })
  if (!r) return { ok: true }
  await db.fnRole.delete({ where: { id: roleId } })
  await log(r.functionId, "Staff removed", `${r.role}: ${r.name}`, m)
  refresh(r.functionId)
  return { ok: true }
}

// ---- enquiries -----------------------------------------------------------------

export async function saveEnquiry(enquiryId: string | null, e: { name?: string; eventType?: string; pax?: number | null; date?: string; dateText?: string; space?: string; status?: string; notes?: string }): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  // Only what was passed is changed and becomes the person's: a status tap does not lock the name.
  const data: Record<string, unknown> = {}
  if (typeof e.name === "string") data.name = plain(e.name, 200)
  if ((!enquiryId || typeof e.name === "string") && !data.name) return { ok: false, error: "Give it a name." }
  if (typeof e.eventType === "string") data.eventType = plain(e.eventType, 120)
  if (e.pax === null || typeof e.pax === "number") data.pax = e.pax == null ? null : Math.max(0, Math.round(e.pax))
  if (typeof e.date === "string") data.date = validDay(e.date)
  if (typeof e.dateText === "string") data.dateText = plain(e.dateText, 120)
  if (typeof e.space === "string") data.space = plain(e.space, 80)
  if (typeof e.status === "string" && ["new", "replied", "package_sent", "quote_sent", "deposit_paid", "declined", "booked"].includes(e.status)) data.status = e.status
  if (typeof e.notes === "string") data.notes = plain(e.notes, 2000)
  const at = brisbaneIso()
  let id = enquiryId
  if (enquiryId) {
    const ex = await db.fnEnquiry.findUnique({ where: { id: enquiryId } })
    if (!ex) return { ok: false, error: "Enquiry not found." }
    await db.fnEnquiry.update({ where: { id: enquiryId }, data: { ...data, manual: [...new Set([...ex.manual, ...Object.keys(data)])], updatedAt: at, updatedBy: m.name } })
  } else {
    id = newId("enq")
    await db.fnEnquiry.create({ data: { id, ...(data as { name: string }), source: "manual", manual: Object.keys(data), receivedAt: at, updatedAt: at, updatedBy: m.name } })
  }
  await log("", enquiryId ? "Enquiry changed" : "Enquiry added", `${data.name ?? enquiryId}: ${Object.entries(data).map(([k, v]) => `${k} ${String(v ?? "")}`).join(", ")}`, m, id ?? "")
  refresh()
  return { ok: true, id: id ?? undefined }
}

/** Turn an enquiry into a function (a deposit came in some other way). */
export async function enquiryToFunction(enquiryId: string): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const e = await db.fnEnquiry.findUnique({ where: { id: enquiryId } })
  if (!e) return { ok: false, error: "Enquiry not found." }
  if (e.functionId) return { ok: true, id: e.functionId }
  const id = newId("fn")
  await db.fnFunction.create({
    data: { id, name: e.name, eventType: e.eventType, pax: e.pax, date: e.date, space: e.space, customerEmail: e.email, threads: e.threadId ? [e.threadId] : [], notes: e.notes, status: e.date ? "confirmed" : "tbc", source: "manual", manual: ["name", "pax", "date"], updatedAt: brisbaneIso(), updatedBy: m.name },
  })
  await db.fnEnquiry.update({ where: { id: enquiryId }, data: { status: "booked", functionId: id, updatedAt: brisbaneIso(), updatedBy: m.name } })
  await log(id, "Created from enquiry", e.name, m, enquiryId)
  refresh(id)
  return { ok: true, id }
}

// ---- to dos ----------------------------------------------------------------------

export async function addTodo(text: string): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const t = plain(text, 1000)
  if (!t) return { ok: false, error: "Write the to do first." }
  await db.fnTodo.create({ data: { id: newId("todo"), text: t, createdBy: m.name } })
  refresh()
  return { ok: true }
}

export async function tickTodo(id: string, done: boolean): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  await db.fnTodo.update({ where: { id }, data: { done, doneBy: done ? m.name : "", doneAt: done ? brisbaneIso() : "" } })
  refresh()
  return { ok: true }
}

// ---- packages, ratios, guide, setup photos ---------------------------------------------

export async function savePackage(id: string | null, p: { name: string; description: string; price: number | null; unit: string; category: string; sort?: number; hidden?: boolean }): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const data = { name: plain(p.name, 200), description: plain(p.description, 2000), price: p.price == null || !Number.isFinite(p.price) ? null : Math.max(0, p.price), unit: p.unit === "each" ? "each" : "pp", category: plain(p.category, 80), sort: Math.round(p.sort ?? 0), hidden: !!p.hidden, updatedBy: m.name }
  if (!data.name) return { ok: false, error: "Give the package a name." }
  if (id) await db.fnPackage.update({ where: { id }, data })
  else await db.fnPackage.create({ data: { id: newId("pkg"), ...data } })
  refresh()
  return { ok: true }
}

export async function saveRatio(id: string | null, r: { style: string; category: string; item: string; ratio: number; role: string; allergens: string[]; allergensConfirmed: boolean; optional: boolean; sort: number }): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const data = { style: plain(r.style, 120), category: plain(r.category, 80), item: plain(r.item, 200), ratio: Math.max(0, Number(r.ratio) || 0), role: ["pastry", "kitchen", "foh"].includes(r.role) ? r.role : "pastry", allergens: r.allergens.map((a) => plain(a, 20)).filter(Boolean), allergensConfirmed: !!r.allergensConfirmed, optional: !!r.optional, sort: Math.round(r.sort || 0), updatedBy: m.name }
  if (!data.style || !data.item) return { ok: false, error: "Package and item are needed." }
  if (id) await db.fnRatio.update({ where: { id }, data })
  else await db.fnRatio.create({ data: { id: newId("ratio"), ...data } })
  refresh()
  return { ok: true }
}

export async function saveGuide(id: string | null, g: { style: string; requirement: string; note: string; sort?: number }): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  const data = { style: plain(g.style, 80), requirement: plain(g.requirement, 200), note: plain(g.note, 2000), sort: Math.round(g.sort ?? 0), updatedBy: m.name }
  if (!data.style || !data.requirement) return { ok: false, error: "Style and requirement are needed." }
  if (id) await db.fnGuide.update({ where: { id }, data })
  else await db.fnGuide.create({ data: { id: newId("guide"), ...data } })
  refresh()
  return { ok: true }
}

/** A setup photo as a data URL (phone camera), kept small. */
export async function addSetupPhoto(style: string, caption: string, dataUrl: string): Promise<Result> {
  const m = await me()
  if (typeof m === "string") return { ok: false, error: m }
  if (!/^data:image\/(jpeg|png|webp);base64,/.test(dataUrl) || dataUrl.length > 2_800_000) return { ok: false, error: "Use a photo under 2 MB." }
  await db.fnSetup.create({ data: { id: newId("setup"), style: plain(style, 80) || "High Tea", caption: plain(caption, 300), image: dataUrl, addedBy: m.name } })
  refresh()
  return { ok: true }
}
