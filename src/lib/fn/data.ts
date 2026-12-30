/**
 * Functions: what each screen reads. Server only. Everyone signed in sees the
 * functions, run sheets, numbers and dietaries; money and customer contact
 * details go to managers, supervisors and owners only (Shawna's mockups:
 * Invoices and Manager review are managers only).
 */

import { db } from "@/lib/db"
import { getPerson, isOwnerSession } from "@/lib/person-session"
import { isManagerRole } from "@/lib/person-auth"
import { invoiceState, type FlagFix, type InvoiceState } from "./flags"
import { ENQUIRY_STATUS_WORDS, nbiGroups, type NbiRow } from "./match"
import { allergyAllocations, clashes, diffPlan, planOrder, type GuestDiet, type OrderLine, type Ratio } from "./plan"
import { addDays, brisbaneDay, brisbaneIso, guideStyleOf, helloThreadLink, newId, statusTag, validDay, type StatusTag } from "./shared"
import { Prisma } from "@/generated/prisma/client"
import { loadSetMenuBookings } from "@/lib/set-menus/data"
import { setMenuFeedItems, setMenuLabel } from "@/lib/set-menus/rules"
import { MISSING_ROW, type MissingState } from "./scan"

export interface Me {
  id: string
  name: string
  manager: boolean
  owner: boolean
}

export async function whoAmI(): Promise<Me | null> {
  const p = await getPerson()
  if (p) return { id: p.id, name: p.name, manager: isManagerRole(p.role), owner: p.role === "OWNER" }
  if (await isOwnerSession()) return { id: "office", name: "Office", manager: true, owner: true }
  return null
}

export async function requireMe(): Promise<Me> {
  const me = await whoAmI()
  if (!me) throw new Error("Sign in first.")
  return me
}

export interface FnCard {
  id: string
  name: string
  date: string
  arrive: string
  start: string
  finish: string
  pax: number | null
  kidsPax: number
  venue: string
  space: string
  style: string
  status: string
  tag: StatusTag
  openFlags: number
  dietary: number
  allergies: number
  refs: string[]
  setupNotes: string
  source: string
}

type FnRow = Awaited<ReturnType<typeof db.fnFunction.findMany>>[number]

async function cards(where: Prisma.FnFunctionWhereInput, orderBy: Prisma.FnFunctionOrderByWithRelationInput[] = [{ date: "asc" }, { start: "asc" }]): Promise<FnCard[]> {
  const fns = await db.fnFunction.findMany({ where: { AND: [where, { status: { not: "hidden" } }] }, orderBy })
  if (!fns.length) return []
  const ids = fns.map((f) => f.id)
  const [flags, invs, diets] = await Promise.all([
    db.fnFlag.groupBy({ by: ["functionId"], where: { functionId: { in: ids }, status: "open" }, _count: { _all: true } }),
    db.fnInvoice.findMany({ where: { functionId: { in: ids } }, select: { functionId: true, kind: true, status: true, amount: true } }),
    db.fnDietary.findMany({ where: { functionId: { in: ids } }, select: { functionId: true, count: true, allergens: true } }),
  ])
  const flagN = new Map(flags.map((f) => [f.functionId, f._count._all]))
  return fns.map((f) => toCard(f, flagN.get(f.id) ?? 0, invs.filter((i) => i.functionId === f.id), diets.filter((d) => d.functionId === f.id)))
}

function toCard(f: FnRow, openFlags: number, invoices: { kind: string; status: string; amount: number }[], diets: { count: number; allergens: string[] }[]): FnCard {
  return {
    id: f.id,
    name: f.name,
    date: f.date,
    arrive: f.arrive,
    start: f.start,
    finish: f.finish,
    pax: f.pax,
    kidsPax: f.kidsPax,
    venue: f.venue,
    space: f.space,
    style: f.style,
    status: f.status,
    tag: statusTag({ status: f.status, date: f.date, start: f.start, pax: f.pax, openFlags, invoices }),
    openFlags,
    dietary: diets.reduce((s, d) => s + d.count, 0),
    allergies: diets.filter((d) => d.allergens.length).reduce((s, d) => s + d.count, 0),
    refs: f.refs,
    setupNotes: f.setupNotes,
    source: f.source,
  }
}

export interface NbiGroup {
  ref: string
  date: string
  time: string
  pax: number
  name: string
  service: string
  status: string
}

export async function readNbi(from: string, to: string): Promise<NbiGroup[]> {
  try {
    const rows = await db.$queryRaw<{ booking_ref: string; booking_date: Date; booking_time: string; service: string; pax: number; first_name: string | null; last_name: string | null; status: string; seat_location: string | null; notes: string | null }[]>(Prisma.sql`
      SELECT booking_ref, booking_date, booking_time::text AS booking_time, service, pax, first_name, last_name, status, seat_location, notes
        FROM inbox_nbi_bookings WHERE pax >= 10 AND booking_date BETWEEN ${from}::date AND ${to}::date`)
    const list: NbiRow[] = rows.map((r) => ({
      ref: r.booking_ref,
      date: r.booking_date.toISOString().slice(0, 10),
      time: String(r.booking_time).slice(0, 5),
      service: r.service,
      pax: r.pax,
      name: [r.first_name, r.last_name].filter(Boolean).join(" ") || "Now Book It group",
      status: r.status,
      seat: r.seat_location ?? "",
      notes: r.notes ?? "",
    }))
    return nbiGroups(list, from, to).map((r) => ({ ref: r.ref, date: r.date, time: r.time, pax: r.pax, name: r.name, service: r.service, status: r.status }))
  } catch {
    return []
  }
}

export interface EnquiryCard {
  id: string
  name: string
  eventType: string
  pax: number | null
  date: string
  dateText: string
  space: string
  status: string
  statusWords: string
  notes: string
  receivedAt: string
  threadId: string
  email: string
}

export async function readEnquiries(open = true): Promise<EnquiryCard[]> {
  const rows = await db.fnEnquiry.findMany({ where: open ? { status: { notIn: ["booked", "declined"] } } : {}, orderBy: { receivedAt: "desc" }, take: 200 })
  const me = await whoAmI()
  return rows.map((e) => ({
    id: e.id,
    name: e.name,
    eventType: e.eventType,
    pax: e.pax,
    date: e.date,
    dateText: e.dateText,
    space: e.space,
    status: e.status,
    statusWords: ENQUIRY_STATUS_WORDS[e.status] ?? e.status,
    notes: e.notes,
    receivedAt: e.receivedAt,
    threadId: me?.manager ? e.threadId : "",
    email: me?.manager ? e.email : "",
  }))
}

export interface SetMenuCard {
  id: string
  date: string
  time: string
  name: string
  guests: number | null
  space: string
  /** "SET BRUNCH", or "SET BRUNCH, PENDING" while it is not in Now Book It. */
  label: string
}

/** Set lunches and brunches still to come: from Now Book It, or agreed on hello@ and not in there yet. */
export async function readSetMenuCards(from: string, to: string): Promise<SetMenuCard[]> {
  try {
    return setMenuFeedItems(await loadSetMenuBookings(from, to), from, to).map((s) => ({
      id: s.id,
      date: s.date,
      time: s.startMinutes == null ? "" : `${String(Math.floor(s.startMinutes / 60)).padStart(2, "0")}:${String(s.startMinutes % 60).padStart(2, "0")}`,
      name: s.title,
      guests: s.guests,
      space: s.space || (s.venue === "TEA_GARDEN" ? "Tea Garden" : s.venue === "BURLEIGH" ? "Burleigh" : "Beach House"),
      label: setMenuLabel(s.status),
    }))
  } catch (e) {
    console.error("[fn] set menus", e instanceof Error ? e.message : e)
    return []
  }
}

export interface MissingView extends MissingState {
  /** When it was last worked out, Gold Coast time. */
  label: string
}

export interface HomeData {
  me: Me
  today: string
  scanLabel: string
  next: FnCard | null
  upcoming: FnCard[]
  month: FnCard[]
  nbi: NbiGroup[]
  enquiries: EnquiryCard[]
  setMenus: SetMenuCard[]
  /** The daily check: on the hello@ calendar or invoiced, not in Functions. Null before its first run. */
  missing: MissingView | null
  needs: { flags: number; overdue: number; noReply: number; todos: number }
}

export async function getHome(monthStart?: string): Promise<HomeData> {
  const me = await requireMe()
  const today = brisbaneDay()
  const m0 = validDay(monthStart) ? monthStart!.slice(0, 7) + "-01" : today.slice(0, 7) + "-01"
  const m1 = addDays(addDays(m0, 32).slice(0, 7) + "-01", -1)
  const in30 = addDays(today, 30)
  const from = m0 < today ? m0 : today
  const to = m1 > in30 ? m1 : in30
  const [all, nbi, enquiries, scan, invs, todos, flagFns, setMenus, missing] = await Promise.all([
    cards({ OR: [{ date: { gte: from, lte: to } }, { date: "" }] }),
    readNbi(from, to),
    readEnquiries(),
    db.fnScan.findUnique({ where: { id: "latest" } }),
    db.fnInvoice.findMany({ where: { status: { not: "paid" } }, select: { functionId: true, due: true, amount: true, status: true } }),
    db.fnTodo.count({ where: { done: false } }),
    db.fnFlag.findMany({ where: { status: "open" }, select: { functionId: true } }),
    readSetMenuCards(today, in30),
    db.fnScan.findUnique({ where: { id: MISSING_ROW } }),
  ])
  const live = all.filter((f) => f.status !== "cancelled")
  const upcoming = live.filter((f) => f.date >= today && f.date <= in30)
  const fnIds = new Set((await db.fnFunction.findMany({ where: { date: { gte: today }, status: { notIn: ["hidden", "cancelled"] } }, select: { id: true } })).map((f) => f.id))
  const overdueFns = invs.filter((i) => fnIds.has(i.functionId) && invoiceState(i, today) === "overdue")
  return {
    me,
    today,
    scanLabel: scan?.label ?? "",
    next: upcoming.find((f) => f.status === "confirmed") ?? null,
    upcoming,
    month: live.filter((f) => f.date >= m0 && f.date <= m1),
    nbi,
    enquiries,
    setMenus,
    missing: missing ? { ...(missing.stats as unknown as MissingState), label: missing.label } : null,
    needs: {
      flags: new Set(flagFns.filter((f) => f.functionId === "" || fnIds.has(f.functionId)).map((f) => f.functionId || "x")).size,
      overdue: overdueFns.length,
      noReply: enquiries.filter((e) => e.status === "new").length,
      todos,
    },
  }
}

export interface InvoiceView {
  id: string
  functionId: string
  functionName: string
  functionDate: string
  kind: string
  label: string
  number: string
  amount: number
  paidAmount: number
  due: string
  status: string
  state: InvoiceState
  paidHow: string
  paidAt: string
  source: string
  hasPdf: boolean
}

export interface FlagView {
  id: string
  functionId: string
  kind: string
  reason: string
  detail: string
  fixes: FlagFix[]
  status: string
  createdAt: string
  resolvedBy: string
  resolvedAt: string
  resolvedNote: string
  /** The function's hello@ thread, for "Open email" (managers only). */
  link?: string
}

function toFlag(f: Awaited<ReturnType<typeof db.fnFlag.findMany>>[number]): FlagView {
  return {
    id: f.id,
    functionId: f.functionId,
    kind: f.kind,
    reason: f.reason,
    detail: f.detail,
    fixes: (Array.isArray(f.fixes) ? f.fixes : []) as unknown as FlagFix[],
    status: f.status,
    createdAt: f.createdAt.toISOString(),
    resolvedBy: f.resolvedBy,
    resolvedAt: f.resolvedAt,
    resolvedNote: f.resolvedNote,
  }
}

async function pdfNumbers(numbers: string[]): Promise<Set<string>> {
  if (!numbers.length) return new Set()
  try {
    const rows = await db.$queryRaw<{ invoice_number: string }[]>(Prisma.sql`SELECT invoice_number FROM inbox_invoices WHERE invoice_number IN (${Prisma.join(numbers)}) AND pdf_bytes IS NOT NULL`)
    return new Set(rows.map((r) => r.invoice_number))
  } catch {
    return new Set()
  }
}

export async function readInvoices(where: Prisma.FnInvoiceWhereInput, fnNames: Map<string, { name: string; date: string }>): Promise<InvoiceView[]> {
  const today = brisbaneDay()
  const rows = await db.fnInvoice.findMany({ where, orderBy: [{ due: "asc" }] })
  const pdfs = await pdfNumbers([...new Set(rows.map((r) => r.number).filter(Boolean))])
  return rows.map((i) => ({
    id: i.id,
    functionId: i.functionId,
    functionName: fnNames.get(i.functionId)?.name ?? "",
    functionDate: fnNames.get(i.functionId)?.date ?? "",
    kind: i.kind,
    label: i.label,
    number: i.number,
    amount: i.amount,
    paidAmount: i.paidAmount,
    due: i.due,
    status: i.status,
    state: invoiceState(i, today),
    paidHow: i.paidHow,
    paidAt: i.paidAt,
    source: i.source,
    hasPdf: !!i.number && pdfs.has(i.number),
  }))
}

export interface StaffSuggestion {
  name: string
  area: string
  start: string
  end: string
}

/** Who Tarte Shifts has rostered at the function's venue that day, overlapping its time. Names and areas only. */
export async function rosterFor(venue: string, date: string, start: string, finish: string): Promise<StaffSuggestion[]> {
  const v = venue === "Tea Garden" ? "TEA_GARDEN" : venue === "Beach House" ? "BEACH_HOUSE" : venue === "Burleigh" ? "BURLEIGH" : null
  if (!v || !validDay(date)) return []
  const dayStart = new Date(`${date}T00:00:00+10:00`)
  const dayEnd = new Date(dayStart.getTime() + 86_400_000)
  const rows = await db.labourShift.findMany({
    where: { venue: v as "TEA_GARDEN", source: "ROSTER", isOpen: false, shiftStart: { gte: dayStart, lt: dayEnd } },
    select: { employeeName: true, area: true, shiftStart: true, shiftEnd: true },
    orderBy: { shiftStart: "asc" },
  })
  const t = (d: Date) => new Date(d.getTime() + 10 * 3_600_000).toISOString().slice(11, 16)
  const s = start || "00:00"
  const e = finish || "23:59"
  const seen = new Set<string>()
  return rows
    .filter((r) => t(r.shiftStart) < e && t(r.shiftEnd) > s)
    .filter((r) => (seen.has(r.employeeName) ? false : (seen.add(r.employeeName), true)))
    .map((r) => ({ name: r.employeeName, area: r.area ?? "", start: t(r.shiftStart), end: t(r.shiftEnd) }))
}

const MONEY_FLAGS = new Set(["payment", "overdue", "invoice", "says_paid", "no_invoice", "new"])

export async function getFunction(id: string) {
  const me = await requireMe()
  const f = await db.fnFunction.findUnique({ where: { id } })
  if (!f) return null
  const today = brisbaneDay()
  const [flags, dietary, runItems, roles, items, emails, logs, card] = await Promise.all([
    db.fnFlag.findMany({ where: { functionId: id }, orderBy: { createdAt: "desc" } }),
    db.fnDietary.findMany({ where: { functionId: id }, orderBy: { createdAt: "asc" } }),
    db.fnRunItem.findMany({ where: { functionId: id }, orderBy: [{ sort: "asc" }, { createdAt: "asc" }] }),
    db.fnRole.findMany({ where: { functionId: id }, orderBy: { sort: "asc" } }),
    db.fnOrderItem.findMany({ where: { functionId: id }, select: { included: true, computed: true, override: true } }),
    db.fnEmail.findMany({ where: { functionId: id }, orderBy: { at: "desc" }, take: 80 }),
    db.fnLog.findMany({ where: { functionId: id }, orderBy: { createdAt: "desc" }, take: 120 }),
    cards({ id }),
  ])
  const invoices = me.manager ? await readInvoices({ functionId: id }, new Map([[id, { name: f.name, date: f.date }]])) : []
  const roster = me.manager && f.date >= today ? await rosterFor(f.venue, f.date, f.arrive || f.start, f.finish) : []
  // The style's own photos, else brunch photos for a brunch, else high tea.
  const styles = [guideStyleOf(f.style), /brunch/i.test(f.style) ? "Brunch" : "", "High Tea"].filter(Boolean)
  const allSetups = await db.fnSetup.findMany({ where: { style: { in: styles } }, orderBy: { createdAt: "asc" } })
  const setups = allSetups.filter((s) => s.style === styles.find((st) => allSetups.some((x) => x.style === st)))
  return {
    me,
    today,
    card: card[0] ?? null,
    fn: {
      ...f,
      customerEmail: me.manager ? f.customerEmail : "",
      customerPhone: me.manager ? f.customerPhone : "",
      scanSeen: null,
      createdAt: f.createdAt.toISOString(),
    },
    // Money stays with managers: payment and invoice flags, and invoice history, carry amounts and payers.
    flags: flags.filter((x) => me.manager || !MONEY_FLAGS.has(x.kind)).map(toFlag),
    dietary: dietary.map((d) => ({ ...d, createdAt: d.createdAt.toISOString() })),
    runItems: runItems.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
    roles,
    numbers: { lines: items.filter((i) => i.included).length, pieces: items.filter((i) => i.included).reduce((s, i) => s + (i.override ?? i.computed), 0) },
    // Customer emails stay with managers; staff see the function, not the conversation.
    emails: me.manager ? emails.map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })) : [],
    logs: logs.filter((l) => me.manager || !/^(Invoice|Flag)/.test(l.action)).map((l) => ({ ...l, createdAt: l.createdAt.toISOString() })),
    invoices,
    roster,
    setups: setups.map((s) => ({ id: s.id, image: s.image, caption: s.caption, style: s.style })),
  }
}
export type FunctionDetail = NonNullable<Awaited<ReturnType<typeof getFunction>>>

function toLine(r: Awaited<ReturnType<typeof db.fnOrderItem.findMany>>[number]): OrderLine {
  return {
    id: r.id,
    category: r.category,
    item: r.item,
    ratio: r.ratio,
    computed: r.computed,
    override: r.override,
    role: r.role,
    done: r.done,
    doneBy: r.doneBy,
    doneAt: r.doneAt,
    due: r.due,
    included: r.included,
    allergens: r.allergens,
    allergensConfirmed: r.allergensConfirmed,
    allergyPlate: r.allergyPlate,
    allergyNote: r.allergyNote,
    sort: r.sort,
  }
}

/**
 * Order numbers for a function, kept in step on every load (Georgia's rule):
 * once numbers exist (or on the first open when the package has ratios), the
 * plan is re-run from guests and allergy guests and the differences applied.
 */
export async function syncNumbers(functionId: string): Promise<void> {
  const f = await db.fnFunction.findUnique({ where: { id: functionId } })
  if (!f) return
  const [ratios, dietary, items] = await Promise.all([
    db.fnRatio.findMany({ where: { style: f.style }, orderBy: { sort: "asc" } }),
    db.fnDietary.findMany({ where: { functionId } }),
    db.fnOrderItem.findMany({ where: { functionId } }),
  ])
  const firstRun = items.length === 0 && ratios.length > 0
  if (!(f.numbersAt || firstRun) || f.pax == null) return
  const plan = planOrder(f.pax, ratios as Ratio[], dietary as GuestDiet[])
  const changes = diffPlan(plan, items.map(toLine), true)
  if (!changes.inserts.length && !changes.updates.length && !changes.deletes.length) return
  for (const u of changes.updates) await db.fnOrderItem.update({ where: { id: u.id }, data: u.patch })
  if (changes.deletes.length) await db.fnOrderItem.deleteMany({ where: { id: { in: changes.deletes }, allergyPlate: true } })
  for (const p of changes.inserts) {
    await db.fnOrderItem.create({
      data: { id: newId("item"), functionId, category: p.category, item: p.item, ratio: p.ratio, computed: p.computed, role: p.role, sort: p.sort, allergens: p.allergens, allergensConfirmed: p.allergensConfirmed, allergyPlate: p.allergyPlate, allergyNote: p.allergyNote, included: p.included },
    })
  }
  if (firstRun) await db.fnFunction.update({ where: { id: functionId }, data: { numbersAt: brisbaneIso() } })
}

export async function getNumbers(functionId: string) {
  const me = await requireMe()
  await syncNumbers(functionId)
  const f = await db.fnFunction.findUnique({ where: { id: functionId } })
  if (!f) return null
  const [ratios, dietary, items, guide] = await Promise.all([
    db.fnRatio.findMany({ where: { style: f.style }, orderBy: { sort: "asc" } }),
    db.fnDietary.findMany({ where: { functionId }, orderBy: { createdAt: "asc" } }),
    db.fnOrderItem.findMany({ where: { functionId }, orderBy: [{ sort: "asc" }, { createdAt: "asc" }] }),
    db.fnGuide.findMany({ where: { style: guideStyleOf(f.style) }, orderBy: { sort: "asc" } }),
  ])
  const lines = items.map(toLine)
  const diets = dietary as GuestDiet[]
  return {
    me,
    fn: { id: f.id, name: f.name, date: f.date, start: f.start, finish: f.finish, arrive: f.arrive, pax: f.pax, kidsPax: f.kidsPax, style: f.style, venue: f.venue, space: f.space, extras: f.extras, dietText: f.dietText, numbersAt: f.numbersAt },
    lines,
    hasRatios: ratios.length > 0,
    dietary: diets,
    allocations: allergyAllocations(ratios as Ratio[], diets).map((a) => ({ who: a.who, category: a.category, role: a.role, replaces: a.replaces, makes: a.makes.map((m) => ({ item: m.item.item, qty: m.qty, confirmed: m.item.allergensConfirmed })), noSafeOption: a.noSafeOption, guestId: a.guest.id, requirement: a.guest.requirement, count: a.guest.count })),
    clashes: clashes(lines, diets),
    guide: guide.map((g) => ({ id: g.id, requirement: g.requirement, note: g.note })),
  }
}
export type NumbersData = NonNullable<Awaited<ReturnType<typeof getNumbers>>>

/** BOH and pastry lists: functions from `from` for `days`, their lines for one prep role. */
export async function getPrepLists(role: "kitchen" | "pastry", from: string, days = 7) {
  const me = await requireMe()
  const to = addDays(from, days - 1)
  const fns = await db.fnFunction.findMany({ where: { date: { gte: from, lte: to }, status: "confirmed" }, orderBy: [{ date: "asc" }, { start: "asc" }] })
  for (const f of fns) await syncNumbers(f.id)
  const ids = fns.map((f) => f.id)
  const [items, dietary] = await Promise.all([
    db.fnOrderItem.findMany({ where: { functionId: { in: ids }, role, included: true }, orderBy: [{ sort: "asc" }, { createdAt: "asc" }] }),
    db.fnDietary.findMany({ where: { functionId: { in: ids } } }),
  ])
  return {
    me,
    from,
    to,
    functions: fns.map((f) => ({
      id: f.id,
      name: f.name,
      date: f.date,
      start: f.start,
      arrive: f.arrive,
      pax: f.pax,
      kidsPax: f.kidsPax,
      venue: f.venue,
      space: f.space,
      style: f.style,
      extras: f.extras,
      lines: items.filter((i) => i.functionId === f.id).map(toLine),
      dietary: dietary.filter((d) => d.functionId === f.id).map((d) => ({ id: d.id, count: d.count, guest: d.guest, requirement: d.requirement, allergens: d.allergens, note: d.note })),
    })),
  }
}

export async function getReview() {
  const me = await requireMe()
  const today = brisbaneDay()
  const flags = await db.fnFlag.findMany({ where: { status: "open" }, orderBy: { createdAt: "asc" } })
  const fns = await db.fnFunction.findMany({ where: { id: { in: [...new Set(flags.map((f) => f.functionId).filter(Boolean))] } } })
  const byId = new Map(fns.map((f) => [f.id, f]))
  const groups = new Map<string, { fn: { id: string; name: string; date: string; status: string; start: string; pax: number | null; venue: string } | null; flags: FlagView[] }>()
  for (const fl of flags) {
    const f = byId.get(fl.functionId)
    if (f && (f.status === "hidden")) continue
    const key = fl.functionId || "general"
    const g = groups.get(key) ?? { fn: f ? { id: f.id, name: f.name, date: f.date, status: f.status, start: f.start, pax: f.pax, venue: f.venue } : null, flags: [] }
    g.flags.push({ ...toFlag(fl), link: me.manager && f ? helloThreadLink(f.threads[f.threads.length - 1] ?? "") : "" })
    groups.set(key, g)
  }
  const list = [...groups.values()].sort((a, b) => (a.fn?.date || "9999").localeCompare(b.fn?.date || "9999"))
  return {
    me,
    today,
    upcoming: list.filter((g) => !g.fn || !g.fn.date || g.fn.date >= today),
    past: list.filter((g) => g.fn && g.fn.date && g.fn.date < today),
    enquiries: await readEnquiries(),
  }
}

export async function getInvoicesPage() {
  const me = await requireMe()
  const today = brisbaneDay()
  const fns = await db.fnFunction.findMany({ where: { status: { notIn: ["hidden"] }, OR: [{ date: { gte: addDays(today, -45) } }, { date: "" }] }, select: { id: true, name: true, date: true, status: true } })
  const names = new Map(fns.map((f) => [f.id, { name: f.name, date: f.date }]))
  const invoices = me.manager ? await readInvoices({ functionId: { in: fns.map((f) => f.id) } }, names) : []
  const withInv = new Set(invoices.map((i) => i.functionId))
  const noInvoice = fns.filter((f) => f.status === "confirmed" && f.date >= today && !withInv.has(f.id)).map((f) => ({ id: f.id, name: f.name, date: f.date }))
  const claims = me.manager ? await db.fnFlag.findMany({ where: { status: "open", kind: "says_paid" }, select: { functionId: true } }) : []
  const says = new Set(claims.map((c) => c.functionId))
  return {
    me,
    today,
    invoices: invoices.map((i) => (i.status !== "paid" && i.state !== "nothing" && says.has(i.functionId) ? { ...i, state: "says_paid" as const } : i)),
    noInvoice,
  }
}

export async function getWeek(from: string) {
  const me = await requireMe()
  const to = addDays(from, 6)
  const [fns, nbi] = await Promise.all([cards({ date: { gte: from, lte: to }, status: { not: "cancelled" } }), readNbi(from, to)])
  const ids = fns.map((f) => f.id)
  const diets = await db.fnDietary.findMany({ where: { functionId: { in: ids } } })
  const extra = await db.fnFunction.findMany({ where: { id: { in: ids } }, select: { id: true, setupNotes: true, dietText: true, extras: true } })
  return {
    me,
    from,
    to,
    functions: fns.map((f) => ({ ...f, diets: diets.filter((d) => d.functionId === f.id).map((d) => ({ count: d.count, requirement: d.requirement, allergens: d.allergens })), ...(extra.find((x) => x.id === f.id) ?? {}) })),
    nbi,
  }
}

export async function getPast(limit = 200) {
  const me = await requireMe()
  const today = brisbaneDay()
  return { me, today, functions: await cards({ date: { lt: today, not: "" } }, [{ date: "desc" }]).then((c) => c.slice(0, limit)) }
}

export async function searchFunctions(q: string) {
  await requireMe()
  const t = q.trim().slice(0, 80)
  if (!t) return []
  return cards({ OR: [{ name: { contains: t, mode: "insensitive" } }, { customerName: { contains: t, mode: "insensitive" } }, { refs: { has: t.toUpperCase() } }] }, [{ date: "desc" }])
}

export { ENQUIRY_STATUS_WORDS }
