/**
 * Shift phase and due status for the staff checklist screens (/kitchen).
 *
 * A person walks up to the iPad knowing where they are in the day, not what
 * a list is called, so lists are grouped Opening, Mid, Closing. A list with
 * a due hour says in plain words whether it is still coming or already late.
 * Late uses the same rule as the overdue alert (checklist-alerts.ts): the
 * AEST hour has reached the template's dueByHour and the list is not done.
 */

export type Phase = "OPEN" | "MID" | "CLOSE" | "ANY"

/** Fixed order on every screen, so a list is always in the same place. */
export const PHASE_ORDER: Phase[] = ["OPEN", "MID", "CLOSE", "ANY"]

export const PHASE_LABEL: Record<Phase, string> = {
  OPEN: "Opening",
  MID: "Mid",
  CLOSE: "Closing",
  ANY: "Any time",
}

/** 9 -> "9am", 12 -> "12pm", 15 -> "3pm", 0 -> "12am". */
export function hourLabel(hour: number): string {
  const h = ((Math.round(hour) % 24) + 24) % 24
  const twelve = h % 12 === 0 ? 12 : h % 12
  return `${twelve}${h < 12 ? "am" : "pm"}`
}

/** Hour of the day in Brisbane (UTC+10, no daylight saving). */
export function aestHour(now: Date = new Date()): number {
  return new Date(now.getTime() + 10 * 60 * 60 * 1000).getUTCHours()
}

export interface DueStatus {
  late: boolean
  /** "Due by 9am" or "Due since 9am". */
  label: string
}

/**
 * What to say about a list's due time, or null to say nothing: no due hour,
 * already complete, or not a daily list (weekly and monthly lists stay open
 * all cycle, so a time of day means nothing on them).
 */
export function dueStatus(
  t: { cadence: string; dueByHour: number | null | undefined; complete: boolean },
  nowHour: number
): DueStatus | null {
  if (t.complete) return null
  if (t.cadence !== "DAILY") return null
  if (t.dueByHour === null || t.dueByHour === undefined) return null
  const late = nowHour >= t.dueByHour
  return {
    late,
    label: `${late ? "Due since" : "Due by"} ${hourLabel(t.dueByHour)}`,
  }
}

/**
 * Split lists into phase groups in the fixed order, dropping empty phases.
 * Order inside a group is left as given.
 */
export function groupByPhase<T extends { shift: string }>(
  lists: T[]
): { phase: Phase; label: string; lists: T[] }[] {
  return PHASE_ORDER.map((phase) => ({
    phase,
    label: PHASE_LABEL[phase],
    lists: lists.filter((l) =>
      phase === "ANY"
        ? !PHASE_ORDER.slice(0, 3).includes(l.shift as Phase)
        : l.shift === phase
    ),
  })).filter((g) => g.lists.length > 0)
}
