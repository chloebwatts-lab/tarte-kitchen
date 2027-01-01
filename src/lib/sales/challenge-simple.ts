import { ONLINE_ID, matchHours, matchNames, type OrderTrace } from "@/lib/sales/upsell"

/**
 * The simple challenge board (Chloe, 5 Oct 2026): one list of people, how
 * many sides each sold, and sides per hour worked. Managers are salaried
 * and always work nine-hour days, so they count 9 hours for every day they
 * sold on, whatever the timesheet says. Someone who sold but never clocked
 * in counts their rostered hours instead (11 Dec 2026: Beach House floor
 * staff selling all morning showed "No hours found").
 */
export const MANAGER_DAY_HOURS = 9
/** Hours someone needs in the week before their per-hour number is ranked. */
export const WEEK_MIN_HOURS = 8

/** Early in the week nobody has 8 hours yet: 4 on day one, 8 from day two. */
export function weekMinHours(daysSoFar: number): number {
  return Math.min(WEEK_MIN_HOURS, 4 * Math.max(1, daysSoFar))
}

export interface DayRow {
  date: string
  teamMemberId: string
  staffName: string
  units: number
  eligibleOrders: number
  breakdown: Record<string, number> | null
}

export interface SimpleRow {
  id: string
  name: string
  units: number
  hours: number | null
  perHour: number | null
  manager: boolean
  /** Hours from the roster: they sold but have no timesheet. */
  rostered: boolean
  /**
   * Days this login sold on while its owner was neither rostered nor clocked
   * in: someone else was on it (11 Dec 2026: a Beach House cafe login stayed
   * in use all day while its owner was off). Shown, never ranked.
   */
  offDays: string[]
  rank: number | null
  items: Array<{ name: string; units: number }>
}

export interface SimpleBoard {
  rows: SimpleRow[]
  teamUnits: number
  /** Sides on online orders: counted for the team, nobody's name on them. */
  onlineUnits: number
}

const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ")

/** Who works where: every front-of-house name Shifts knows, and the days each was rostered or clocked in. */
export interface WorkDays {
  known: string[]
  days: Map<string, Set<string>>
}

/** Rank by sides sold (a day) or by sides per hour (the week). */
export function buildSimpleBoard(
  rows: DayRow[],
  timesheetHours: Map<string, number>,
  managerNames: string[],
  by: "UNITS" | "PER_HOUR",
  minHours = WEEK_MIN_HOURS,
  rosterHours: Map<string, number> = new Map(),
  work?: WorkDays
): SimpleBoard {
  const managers = new Set(managerNames.map(key))
  const people = new Map<string, { name: string; units: number; days: Set<string>; items: Map<string, number> }>()
  let onlineUnits = 0
  for (const r of rows) {
    if (r.teamMemberId === ONLINE_ID) { onlineUnits += r.units; continue }
    const p = people.get(r.teamMemberId) ?? { name: r.staffName, units: 0, days: new Set<string>(), items: new Map<string, number>() }
    p.units += r.units
    if (r.eligibleOrders > 0 || r.units > 0) p.days.add(r.date)
    for (const [name, n] of Object.entries(r.breakdown ?? {})) p.items.set(name, (p.items.get(name) ?? 0) + Number(n || 0))
    people.set(r.teamMemberId, p)
  }
  const names = [...people.values()].map((p) => p.name)
  const clocked = matchHours(names, timesheetHours)
  // A roster line belongs to whoever has that name in Shifts: if they clocked
  // in, it is never a fallback for someone else (a near name would take it).
  const spareRoster = new Map([...rosterHours].filter(([n]) => !timesheetHours.has(n)))
  const rostered = matchHours(names.filter((n) => !clocked.has(n)), spareRoster)
  const owner = work ? matchNames(names, work.known) : new Map<string, string[]>()

  const out: SimpleRow[] = [...people.entries()].map(([id, p]) => {
    const manager = managers.has(key(p.name))
    const fromRoster = !manager && !clocked.has(p.name) && rostered.has(p.name)
    const raw = manager ? p.days.size * MANAGER_DAY_HOURS : clocked.get(p.name) ?? rostered.get(p.name) ?? null
    const hours = raw !== null && raw > 0 ? Math.round(raw * 10) / 10 : null
    // Only when we know who the login belongs to: an unknown name is never accused.
    const theirs = owner.get(p.name) ?? []
    const offDays = !work || manager || !theirs.length ? [] : [...p.days].filter((d) => !theirs.some((n) => work.days.get(n)?.has(d))).sort()
    return {
      id, name: p.name, units: p.units, hours, manager, rostered: fromRoster && hours !== null, offDays, rank: null,
      perHour: hours ? Math.round((p.units / hours) * 100) / 100 : null,
      items: [...p.items.entries()].map(([name, units]) => ({ name, units })).filter((i) => i.units > 0).sort((a, b) => b.units - a.units || a.name.localeCompare(b.name)),
    }
  })

  const ranked = (r: SimpleRow) => r.offDays.length === 0 && (by === "UNITS" ? r.units > 0 : r.perHour !== null && (r.hours ?? 0) >= minHours && r.units > 0)
  // Unranked rows sort below everyone ranked, so they never take a place number.
  const score = (r: SimpleRow) => (!ranked(r) ? -1 : by === "UNITS" ? r.units : r.perHour!)
  out.sort((a, b) => score(b) - score(a) || b.units - a.units || a.name.localeCompare(b.name))
  let rank = 0, last: number | null = null
  out.forEach((r, i) => {
    if (!ranked(r)) return
    if (score(r) !== last) { rank = i + 1; last = score(r) }
    r.rank = rank
  })
  return { rows: out, teamUnits: out.reduce((n, r) => n + r.units, 0) + onlineUnits, onlineUnits }
}

/** One order on the "see the orders" list under a name. */
export interface SellerOrder {
  id: string
  /** Table or ticket name, else the register it was paid on. */
  label: string
  /** Brisbane time it was opened, "9:42 am". */
  time: string
  open: boolean
  units: number
  /** Bill total inc GST. */
  total: number
  /** Set when this person rang or took payment for it but the sides count for someone else. */
  countedFor: string | null
  /** Set when none of the order counts. */
  note: string | null
  lines: Array<{ name: string; qty: number; counted: number; why: string | null; addOn: boolean; part: number | null }>
}

const clock = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: "Australia/Brisbane" }) : ""

/**
 * A person's orders for a day, as the sides count saw them: the ones counted
 * for them, then the ones they took payment for that count for whoever
 * opened them. Every item is listed in till order with its paid add-ons
 * after it, so it can be held against the bill line by line.
 */
export function sellerOrders(trace: OrderTrace[], teamMemberId: string): SellerOrder[] {
  return trace
    .filter((t) => t.staffId === teamMemberId || t.payerId === teamMemberId)
    .sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? ""))
    .map((t) => {
      const mine = t.staffId === teamMemberId
      const lines = t.lines.flatMap((l) => [
        { name: l.name, qty: l.qty, counted: l.counted, why: l.why ?? null, addOn: false, part: l.part ?? null },
        ...l.addOns.map((a) => ({ name: a.name, qty: a.qty, counted: a.counted, why: a.why ?? null, addOn: true, part: null })),
      ])
      return {
        id: t.orderId,
        label: t.ticket?.trim() || t.device || (t.channel === "ONLINE" ? "Online order" : "Order"),
        time: clock(t.createdAt),
        open: t.open,
        units: mine ? t.units : 0,
        total: t.total,
        countedFor: mine ? null : t.staffId === ONLINE_ID ? "the team (online order)" : t.staffName,
        note: t.eligible ? null : "No food dish on this order, so nothing on it counts",
        lines,
      }
    })
}
