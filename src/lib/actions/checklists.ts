"use server"

import { db } from "@/lib/db"
import { revalidatePath } from "next/cache"
import {
  Venue,
  ChecklistCadence,
  ChecklistShift,
  ChecklistRunStatus,
} from "@/generated/prisma/client"
import Decimal from "decimal.js"
import { sendFoodSafetyEmail } from "@/lib/gmail/send"
import { cadenceUsesDays, lineOnDate } from "@/lib/checklists/days"

export interface ChecklistTemplateSummary {
  id: string
  name: string
  area: string | null
  venue: Venue
  cadence: ChecklistCadence
  shift: ChecklistShift
  isFoodSafety: boolean
  /** Hour of the day (0 to 23, AEST) the list is due by, null = no due time. */
  dueByHour: number | null
  itemCount: number
  todayRun: {
    id: string
    status: ChecklistRunStatus
    completedItems: number
    totalItems: number
  } | null
}

export interface ChecklistRunDetail {
  id: string
  templateId: string
  templateName: string
  area: string | null
  venue: Venue
  runDate: string
  shift: ChecklistShift
  status: ChecklistRunStatus
  isFoodSafety: boolean
  /** DAILY / WEEKLY / MONTHLY / ON_DEMAND, from the template. */
  cadence: string
  items: {
    id: string
    label: string
    instructions: string | null
    /** Heading this line sits under on the run screen, null = none. */
    section?: string | null
    requireTemp: boolean
    requireNote: boolean
    hotCheck: boolean
    checkedAt: string | null
    checkedBy: string | null
    tempCelsius: number | null
    note: string | null
  }[]
  photos: {
    id: string
    url: string
    publicId: string
    uploadedBy: string | null
  }[]
}

function todayAest(): Date {
  const now = new Date()
  const aest = new Date(now.getTime() + 10 * 60 * 60 * 1000)
  aest.setUTCHours(0, 0, 0, 0)
  return new Date(aest.toISOString().split("T")[0])
}

function ymd(d: Date): string {
  return d.toISOString().split("T")[0]
}

/**
 * The date a run is filed under, given the template's cadence (all AEST):
 *   DAILY / ON_DEMAND → today
 *   WEEKLY            → Monday of the current week
 *   MONTHLY           → the 1st of the current month
 *
 * Weekly/monthly runs are cycle-anchored (not stamped with the day they
 * happened to be started) so a part-done list stays open and continuable
 * for the whole cycle, you chip items off across days against one run,
 * instead of looking "not started" again the next morning.
 */
function cycleAnchor(cadence: ChecklistCadence, ref?: Date): Date {
  const base = ref ? new Date(ymd(ref)) : todayAest()
  if (cadence === "WEEKLY") {
    const d = new Date(base)
    const daysSinceMonday = (d.getUTCDay() + 6) % 7 // getUTCDay: 0=Sun..6=Sat
    d.setUTCDate(d.getUTCDate() - daysSinceMonday)
    return d
  }
  if (cadence === "MONTHLY") {
    const d = new Date(base)
    d.setUTCDate(1)
    return d
  }
  return base
}

/** The distinct set of anchor dates in play right now (today, this Monday,
 *  the 1st) so one run query can serve templates of every cadence. */
function distinctAnchorDates(): Date[] {
  const byKey = new Map<string, Date>()
  for (const c of ["DAILY", "WEEKLY", "MONTHLY"] as ChecklistCadence[]) {
    const a = cycleAnchor(c)
    byKey.set(ymd(a), a)
  }
  return [...byKey.values()]
}

export async function listChecklistTemplates(params?: {
  venue?: Venue | "ALL"
}): Promise<ChecklistTemplateSummary[]> {
  // The single venue being displayed, when the caller asked for one (the
  // /kitchen tiles). null = the ALL view on /checklists.
  const displayVenue =
    !params?.venue || params.venue === "ALL" ? null : params.venue
  const venueFilter = displayVenue
    ? { venue: { in: [displayVenue, "BOTH"] as Venue[] } }
    : {}
  const templates = await db.checklistTemplate.findMany({
    where: { isActive: true, ...venueFilter },
    include: {
      // Day rules of every live line, so a daily tile counts only the lines
      // on today's list ("Order alcohol" is not on a Thursday's).
      items: {
        where: { archived: false },
        select: { days: true, alsoOnPublicHolidays: true },
      },
      runs: {
        // Pull runs for every cadence's current anchor (today / this Monday /
        // the 1st); each template then picks the one matching its own cadence.
        // Scoped to the displayed venue so a BOTH-venue template's tile never
        // shows the OTHER venue's progress, and ordered deterministically so
        // repeat renders always pick the same run.
        where: {
          runDate: { in: distinctAnchorDates() },
          ...(displayVenue ? { venue: displayVenue } : {}),
        },
        include: { _count: { select: { items: true } }, items: { select: { checkedAt: true } } },
        orderBy: [{ venue: "asc" }, { shift: "asc" }, { createdAt: "asc" }],
        take: 10,
      },
    },
    orderBy: [{ cadence: "asc" }, { name: "asc" }],
  })

  const todayYmd = ymd(todayAest())
  return templates.map((t) => {
    const anchor = cycleAnchor(t.cadence)
    // The run for THIS cadence's current cycle (weekly/monthly stay open all
    // cycle; daily is still just today). `todayRun` kept as the field name so
    // existing callers (/checklists, /kitchen) don't need to change.
    // Match the template's shift too, so an AM template never surfaces a PM
    // run's progress. Runs started before shift was threaded through carry
    // ANY, which stays acceptable for any template shift.
    const currentRun =
      t.runs.find(
        (r) =>
          ymd(r.runDate) === ymd(anchor) &&
          (r.shift === t.shift || r.shift === "ANY")
      ) ?? null
    const completed = currentRun
      ? currentRun.items.filter((i) => i.checkedAt !== null).length
      : 0
    return {
      id: t.id,
      name: t.name,
      area: t.area,
      venue: t.venue,
      cadence: t.cadence,
      shift: t.shift,
      isFoodSafety: t.isFoodSafety,
      dueByHour: t.dueByHour,
      itemCount: cadenceUsesDays(t.cadence)
        ? t.items.filter((i) => lineOnDate(i, todayYmd)).length
        : t.items.length,
      todayRun: currentRun
        ? {
            id: currentRun.id,
            status: currentRun.status,
            completedItems: completed,
            totalItems: currentRun._count.items,
          }
        : null,
    }
  })
}

export async function createChecklistTemplate(params: {
  name: string
  area?: string
  venue: Venue
  cadence: ChecklistCadence
  shift?: ChecklistShift
  isFoodSafety?: boolean
  dueByHour?: number | null
  alertEmails?: string[]
  items: {
    label: string
    instructions?: string
    requireTemp?: boolean
    requireNote?: boolean
  }[]
}) {
  const template = await db.checklistTemplate.create({
    data: {
      name: params.name,
      area: params.area,
      venue: params.venue,
      cadence: params.cadence,
      shift: params.shift ?? "ANY",
      isFoodSafety: params.isFoodSafety ?? false,
      dueByHour:
        params.dueByHour !== undefined && params.dueByHour !== null
          ? params.dueByHour
          : null,
      alertEmails: params.alertEmails ?? [],
      items: {
        create: params.items.map((it, idx) => ({
          sortOrder: idx,
          label: it.label,
          instructions: it.instructions,
          requireTemp: it.requireTemp ?? false,
          requireNote: it.requireNote ?? false,
        })),
      },
    },
  })
  revalidatePath("/checklists")
  return template.id
}

/**
 * Idempotently create today's run for a template (or return existing).
 */
export async function startChecklistRun(params: {
  templateId: string
  venue: Venue
  shift?: ChecklistShift
}) {
  // Anchor the run to its cadence's cycle so weekly/monthly checklists file
  // every day's ticks against one open run for the week/month.
  const template = await db.checklistTemplate.findUnique({
    where: { id: params.templateId },
    select: { cadence: true },
  })
  const cadence = template?.cadence ?? "DAILY"
  const date = cycleAnchor(cadence)
  const shift = params.shift ?? "ANY"
  const existing = await db.checklistRun.findUnique({
    where: {
      templateId_venue_runDate_shift: {
        templateId: params.templateId,
        venue: params.venue,
        runDate: date,
        shift,
      },
    },
  })
  if (existing) {
    return existing.id
  }
  const allItems = await db.checklistTemplateItem.findMany({
    where: { templateId: params.templateId, archived: false },
    orderBy: { sortOrder: "asc" },
    select: { id: true, days: true, alsoOnPublicHolidays: true },
  })
  // A daily run carries only the lines that apply on its date, so progress,
  // completion and the council folder never wait on an off-day line.
  const items = cadenceUsesDays(cadence)
    ? allItems.filter((i) => lineOnDate(i, ymd(date)))
    : allItems
  const run = await db.checklistRun.create({
    data: {
      templateId: params.templateId,
      venue: params.venue,
      runDate: date,
      shift,
      status: "IN_PROGRESS",
      items: {
        create: items.map((i) => ({ templateItemId: i.id })),
      },
    },
  })
  return run.id
}

export async function getChecklistRun(id: string): Promise<ChecklistRunDetail | null> {
  const run = await db.checklistRun.findUnique({
    where: { id },
    include: {
      template: true,
      items: {
        include: { templateItem: true },
        orderBy: { templateItem: { sortOrder: "asc" } },
      },
      photos: { orderBy: { uploadedAt: "asc" } },
    },
  })
  if (!run) return null
  return {
    id: run.id,
    templateId: run.templateId,
    templateName: run.template.name,
    area: run.template.area,
    venue: run.venue,
    runDate: run.runDate.toISOString().split("T")[0],
    shift: run.shift,
    status: run.status,
    isFoodSafety: run.template.isFoodSafety,
    cadence: run.template.cadence,
    items: run.items.map((i) => ({
      id: i.id,
      label: i.templateItem.label,
      instructions: i.templateItem.instructions,
      section: i.templateItem.section,
      requireTemp: i.templateItem.requireTemp,
      requireNote: i.templateItem.requireNote,
      hotCheck: i.templateItem.hotCheck,
      checkedAt: i.checkedAt ? i.checkedAt.toISOString() : null,
      checkedBy: i.checkedBy,
      tempCelsius: i.tempCelsius !== null ? Number(i.tempCelsius) : null,
      note: i.note,
    })),
    photos: run.photos.map((p) => ({
      id: p.id,
      url: p.url,
      publicId: p.publicId,
      uploadedBy: p.uploadedBy,
    })),
  }
}

export async function forceCompleteRun(runId: string) {
  const completedAt = new Date()
  const completedRun = await db.checklistRun.update({
    where: { id: runId },
    data: { status: "COMPLETED", completedAt },
    include: {
      template: { select: { name: true, isFoodSafety: true } },
      items: {
        include: { templateItem: { select: { label: true, requireTemp: true, hotCheck: true } } },
        orderBy: { templateItem: { sortOrder: "asc" } },
      },
    },
  })
  if (completedRun.template.isFoodSafety) {
    const staffNames = [
      ...new Set(completedRun.items.map((i) => i.checkedBy).filter(Boolean) as string[]),
    ]
    sendFoodSafetyEmail({
      venue: completedRun.venue,
      templateName: completedRun.template.name,
      runDate: completedRun.runDate.toISOString().split("T")[0],
      completedAt,
      staffNames,
      items: completedRun.items.map((i) => {
        const temp = i.tempCelsius !== null ? Number(i.tempCelsius) : null
        return {
          label: i.templateItem.label,
          tempCelsius: temp,
          requireTemp: i.templateItem.requireTemp,
          passed: i.templateItem.requireTemp && temp !== null
            ? i.templateItem.hotCheck ? temp >= 60 : temp <= 5
            : null,
          note: i.note,
          checkedBy: i.checkedBy,
        }
      }),
    }).catch((err) => console.error("[food-safety-email]", err))
  }
  revalidatePath(`/checklists/runs/${runId}`)
  revalidatePath("/checklists")
}

export async function tickChecklistItem(params: {
  runId: string
  runItemId: string
  checked: boolean
  tempCelsius?: number | null
  note?: string | null
  by?: string | null
}) {
  await db.checklistRunItem.update({
    where: { id: params.runItemId },
    data: {
      checkedAt: params.checked ? new Date() : null,
      checkedBy: params.checked ? params.by ?? null : null,
      tempCelsius:
        params.tempCelsius !== undefined && params.tempCelsius !== null
          ? new Decimal(params.tempCelsius)
          : params.tempCelsius === null
            ? null
            : undefined,
      note: params.note === undefined ? undefined : params.note,
    },
  })
  // If all items checked, mark run completed
  const remaining = await db.checklistRunItem.count({
    where: { runId: params.runId, checkedAt: null },
  })
  if (remaining === 0) {
    const completedAt = new Date()
    const completedRun = await db.checklistRun.update({
      where: { id: params.runId },
      data: { status: "COMPLETED", completedAt },
      include: {
        template: { select: { name: true, isFoodSafety: true } },
        items: {
          include: { templateItem: { select: { label: true, requireTemp: true, hotCheck: true } } },
          orderBy: { templateItem: { sortOrder: "asc" } },
        },
      },
    })

    if (completedRun.template.isFoodSafety) {
      const staffNames = [
        ...new Set(completedRun.items.map((i) => i.checkedBy).filter(Boolean) as string[]),
      ]
      sendFoodSafetyEmail({
        venue: completedRun.venue,
        templateName: completedRun.template.name,
        runDate: completedRun.runDate.toISOString().split("T")[0],
        completedAt,
        staffNames,
        items: completedRun.items.map((i) => {
          const temp = i.tempCelsius !== null ? Number(i.tempCelsius) : null
          return {
            label: i.templateItem.label,
            tempCelsius: temp,
            requireTemp: i.templateItem.requireTemp,
            passed: i.templateItem.requireTemp && temp !== null
            ? i.templateItem.hotCheck ? temp >= 60 : temp <= 5
            : null,
            note: i.note,
            checkedBy: i.checkedBy,
          }
        }),
      }).catch((err) => console.error("[food-safety-email]", err))
    }
  } else {
    await db.checklistRun.update({
      where: { id: params.runId },
      data: { status: "IN_PROGRESS", completedAt: null },
    })
  }
  revalidatePath(`/checklists/runs/${params.runId}`)
  revalidatePath("/checklists")
}

// ─── FOOD SAFETY LOG ────────────────────────────────────────────────────────

export interface FoodSafetyRun {
  id: string
  date: string
  venue: Venue
  templateName: string
  status: ChecklistRunStatus
  completedAt: string | null
  staffNames: string[]
  items: {
    label: string
    tempCelsius: number | null
    note: string | null
    checkedAt: string | null
    checkedBy: string | null
    requireTemp: boolean
    hotCheck: boolean
    passed: boolean | null // null = temp not required or not yet entered
  }[]
}

export async function getFoodSafetyLog(params?: {
  venue?: Venue
  dateFrom?: string
  dateTo?: string
}): Promise<FoodSafetyRun[]> {
  const where: Record<string, unknown> = {
    template: { isFoodSafety: true },
  }
  if (params?.venue) where.venue = params.venue
  if (params?.dateFrom || params?.dateTo) {
    where.runDate = {}
    if (params.dateFrom)
      (where.runDate as Record<string, unknown>).gte = new Date(params.dateFrom)
    if (params.dateTo)
      (where.runDate as Record<string, unknown>).lte = new Date(params.dateTo)
  }

  const runs = await db.checklistRun.findMany({
    where,
    orderBy: { runDate: "desc" },
    include: {
      template: { select: { name: true } },
      items: {
        include: { templateItem: { select: { label: true, requireTemp: true, hotCheck: true } } },
        orderBy: { templateItem: { sortOrder: "asc" } },
      },
    },
  })

  return runs.map((run) => {
    const staffNames = [
      ...new Set(run.items.map((i) => i.checkedBy).filter(Boolean) as string[]),
    ]
    return {
      id: run.id,
      date: run.runDate.toISOString().split("T")[0],
      venue: run.venue,
      templateName: run.template.name,
      status: run.status,
      completedAt: run.completedAt ? run.completedAt.toISOString() : null,
      staffNames,
      items: run.items.map((i) => {
        const temp = i.tempCelsius !== null ? Number(i.tempCelsius) : null
        const passed =
          i.templateItem.requireTemp && temp !== null
            ? i.templateItem.hotCheck ? temp >= 60 : temp <= 5
            : null
        return {
          label: i.templateItem.label,
          tempCelsius: temp,
          note: i.note,
          checkedAt: i.checkedAt ? i.checkedAt.toISOString() : null,
          checkedBy: i.checkedBy,
          requireTemp: i.templateItem.requireTemp,
          hotCheck: i.templateItem.hotCheck,
          passed,
        }
      }),
    }
  })
}

// ─── CHECKLIST PHOTOS ───────────────────────────────────────────────────────

export async function saveChecklistPhoto(params: {
  runId: string
  url: string
  publicId: string
  uploadedBy?: string | null
}) {
  await db.checklistRunPhoto.create({
    data: {
      id: crypto.randomUUID(),
      runId: params.runId,
      url: params.url,
      publicId: params.publicId,
      uploadedBy: params.uploadedBy ?? null,
    },
  })
  revalidatePath(`/checklists/runs/${params.runId}`)
}

export async function deleteChecklistPhoto(params: {
  photoId: string
  runId: string
}) {
  await db.checklistRunPhoto.delete({ where: { id: params.photoId } })
  revalidatePath(`/checklists/runs/${params.runId}`)
}

export async function getChecklistPhotos(runId: string) {
  return db.checklistRunPhoto.findMany({
    where: { runId },
    orderBy: { uploadedAt: "asc" },
  })
}
