export const dynamic = "force-dynamic"

import { db } from "@/lib/db"
import { requireManager } from "@/lib/manager-auth"
import { KitchenBreadcrumb } from "@/components/kitchen/KitchenBreadcrumb"
import { LEVELS } from "@/lib/menu-guide/quiz"
import {
  GUIDE_PATH, GUIDE_SINCE, VENUE_WORD, dayTime, dueBeforeShift, guideViews, levelName, passFor, rosterWindow, trackerRows, usualVenues,
  type DueRow, type PersonRow,
} from "@/lib/menu-guide/tracker"
import { SALARY_ID_PREFIX } from "@/lib/shifts/labour"
import { LAST_SHIFTS_SYNC_KEY } from "@/lib/labour/sync"

/** Days of roster the "do it before your shift" list looks ahead. */
const DAYS_AHEAD = 3
/** The roster is synced from Tarte Shifts every 15 minutes; older than this is worth saying. */
const STALE_MS = 2 * 3_600_000

const card = "overflow-x-auto rounded-2xl border border-[var(--tk-line)] bg-[var(--tk-card)]"
const head = "text-[12px] uppercase tracking-wider text-[var(--tk-ink-mute)]"

function Score({ best, total, level = 1 }: { best: number | null; total: number; level?: number }) {
  if (best === null) return <span className="text-[var(--tk-warn)] font-semibold">Not tried</span>
  return (
    <span className={`rounded-full px-2.5 py-1 text-[15px] font-semibold ${best >= passFor(level) ? "bg-[var(--tk-done-soft)] text-[var(--tk-done)]" : "bg-[var(--tk-warn-soft)] text-[var(--tk-warn)]"}`}>
      {best} / {total}
    </span>
  )
}

/** How far through the guide: a percent once tracked, "Opened" for a read before tracking began. */
function Read({ pct, opened, asked = false }: { pct: number | null; opened: Date | null; asked?: boolean }) {
  if (pct !== null) return <span className="font-semibold text-[var(--tk-charcoal)]">{pct}%{asked && <span className="block text-[12px] font-semibold text-[var(--tk-ink-soft)]">Asked a question</span>}</span>
  if (opened) return <span className="font-semibold text-[var(--tk-charcoal)]">Opened</span>
  return <span className="text-[var(--tk-warn)] font-semibold">Not opened</span>
}

function DueTable({ title, rows }: { title: string; rows: DueRow[] }) {
  if (rows.length === 0) return null
  return (
    <div className={card}>
      <div className="px-4 pt-4 text-[17px] font-bold text-[var(--tk-charcoal)]">{title} <span className="text-[var(--tk-ink-soft)]">({rows.length})</span></div>
      <table className="mt-2 w-full min-w-[680px] text-left text-[16px]">
        <thead className={head}>
          <tr>
            <th className="px-4 py-2 font-semibold">Name</th>
            <th className="px-2 py-2 font-semibold">First shift</th>
            <th className="px-2 py-2 font-semibold">Guide</th>
            <th className="px-2 py-2 font-semibold">Last opened</th>
            <th className="px-4 py-2 font-semibold">Best quiz</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={(r.personId ?? r.name) + r.firstShift.toISOString()} className="border-t border-[var(--tk-line)]">
              <td className="px-4 py-3 text-[17px] font-semibold text-[var(--tk-charcoal)]">{r.name}</td>
              <td className="px-2 py-3 text-[var(--tk-charcoal)]">
                {dayTime(r.firstShift)}
                <div className="text-[14px] text-[var(--tk-ink-soft)]">{[VENUE_WORD[r.venue], r.area].filter(Boolean).join(", ")}</div>
              </td>
              <td className="px-2 py-3"><Read pct={r.readPct} opened={r.lastOpened} /></td>
              <td className="px-2 py-3 text-[var(--tk-ink-soft)]">{r.lastOpened ? dayTime(r.lastOpened) : ""}</td>
              <td className="px-4 py-3"><Score best={r.best} total={r.total} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Everyone({ rows }: { rows: PersonRow[] }) {
  return (
    <div className={card}>
      <table className="w-full min-w-[1040px] text-left text-[16px]">
        <thead className={head}>
          <tr>
            <th className="px-4 py-3 font-semibold">Name</th>
            <th className="px-2 py-3 font-semibold">Venue</th>
            <th className="px-2 py-3 font-semibold">First opened</th>
            <th className="px-2 py-3 font-semibold">Last opened</th>
            <th className="px-2 py-3 font-semibold">How far</th>
            <th className="px-2 py-3 font-semibold">Quizzes</th>
            <th className="px-2 py-3 font-semibold">Best</th>
            <th className="px-2 py-3 font-semibold">Latest</th>
            <th className="px-2 py-3 font-semibold">Level</th>
            <th className="px-4 py-3 font-semibold">Keeps missing</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.personId} className="border-t border-[var(--tk-line)] align-top">
              <td className="px-4 py-3 text-[17px] font-semibold text-[var(--tk-charcoal)]">{r.name}</td>
              <td className="px-2 py-3 text-[var(--tk-ink-soft)]">{r.venue ? VENUE_WORD[r.venue] : ""}</td>
              <td className="px-2 py-3 text-[var(--tk-ink-soft)]">{r.opened ? dayTime(r.opened) : ""}</td>
              <td className="px-2 py-3 text-[var(--tk-ink-soft)]">{r.lastOpened ? dayTime(r.lastOpened) : ""}</td>
              <td className="px-2 py-3"><Read pct={r.readPct} opened={r.opened} asked={r.asked} /></td>
              <td className="px-2 py-3 text-[var(--tk-charcoal)]">{r.attempts}</td>
              <td className="px-2 py-3">
                {r.attempts > 0 ? <Score best={r.best} total={r.total} level={r.onLevel} /> : <span className="text-[var(--tk-ink-mute)]">None</span>}
                {r.onLevel > 1 && <div className="mt-1.5 text-[13px] text-[var(--tk-ink-soft)]">on {levelName(r.onLevel)}</div>}
              </td>
              <td className="px-2 py-3 text-[var(--tk-ink-soft)]">{r.latest === null ? "" : `${r.latest} / ${r.total}`}</td>
              <td className="px-2 py-3">
                {r.level > 0 ? <span className="font-bold text-[var(--tk-done)]">{levelName(r.level)}</span> : <span className="font-bold text-[var(--tk-warn)]">None yet</span>}
              </td>
              <td className="px-4 py-3 text-[15px] leading-snug text-[var(--tk-charcoal)]">
                {r.missed.length === 0 ? (
                  <span className="text-[var(--tk-ink-mute)]">{r.attempts > 0 ? "Nothing" : ""}</span>
                ) : (
                  <ul className="space-y-1">
                    {r.missed.map((m) => (
                      <li key={m.prompt}>
                        {m.prompt}
                        {m.times > 1 && <span className="font-semibold text-[var(--tk-warn)]"> x{m.times}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * Menu guide tracker (Chloe, 26 Dec 2026, for her and Shawna): who has read
 * the guide and how far, who has done the quiz and how they went, and who is
 * rostered in the next few days without a pass, Beach House front of house
 * first. Same Managers gate as before; the URL stays so old links still work.
 */
export default async function MenuGuideTrackerPage() {
  await requireManager("/kitchen/managers/menu-quiz")
  const now = new Date()
  const { to } = rosterWindow(now, DAYS_AHEAD)

  const [attempts, reads, views, roster, synced] = await Promise.all([
    db.menuQuizAttempt.findMany({ orderBy: { createdAt: "desc" }, take: 5000 }),
    db.menuGuideRead.findMany(),
    // Who opened the guide and when: the page views Kitchen already logs.
    db.accessEvent.findMany({
      where: { kind: "VIEW", at: { gte: GUIDE_SINCE }, staffId: { not: null }, path: { startsWith: GUIDE_PATH } },
      select: { staffId: true, staffName: true, path: true, at: true },
      // Newest first, so a cap ever reached drops the oldest views, not today's.
      orderBy: { at: "desc" },
      take: 50_000,
    }),
    db.labourShift.findMany({
      where: {
        source: "ROSTER",
        isOpen: false,
        shiftEnd: { gt: now },
        shiftStart: { lt: to },
        NOT: { deputyId: { startsWith: SALARY_ID_PREFIX } },
      },
      select: { employeeId: true, employeeName: true, venue: true, area: true, shiftStart: true, shiftEnd: true },
      orderBy: { shiftStart: "asc" },
    }),
    db.appSetting.findUnique({ where: { key: LAST_SHIFTS_SYNC_KEY } }),
  ])

  const opens = guideViews(views)
  const ids = [...new Set([...attempts.map((a) => a.personId), ...reads.map((r) => r.personId), ...opens.map((v) => v.personId)])]
  const worked = ids.length
    ? await db.labourShift.findMany({
        where: { employeeId: { in: ids }, shiftStart: { gte: new Date(now.getTime() - 35 * 86_400_000), lt: to } },
        select: { employeeId: true, venue: true },
      })
    : []

  const people = trackerRows(attempts, reads, opens, usualVenues(worked))
  const due = dueBeforeShift(roster, people, now, to)
  const dueCount = due.beachHouseFoh.length + due.others.length + due.unmatched.length
  const syncedAt = synced?.value ? new Date(synced.value) : null
  const stale = !syncedAt || !Number.isFinite(syncedAt.getTime()) || now.getTime() - syncedAt.getTime() > STALE_MS

  return (
    <div className="space-y-6">
      <KitchenBreadcrumb crumbs={[{ label: "Managers", href: "/kitchen/managers" }, { label: "Menu guide tracker" }]} />
      <div className="px-1">
        <div className="tk-display leading-none text-[var(--tk-charcoal)]" style={{ fontSize: 44, fontWeight: 700, letterSpacing: "-0.025em" }}>
          Menu guide tracker
        </div>
        <p className="mt-2 text-[17px] text-[var(--tk-ink-soft)]">Four levels: {LEVELS.map((l) => l.name).join(", ")}. Passing the first makes a Beginner. How far they read shows from 26 Dec.</p>
      </div>

      <section className="space-y-3">
        <h2 className="px-1 text-[24px] font-bold leading-tight text-[var(--tk-charcoal)]">
          Rostered in the next {DAYS_AHEAD} days and not a Beginner yet{dueCount > 0 ? `: ${dueCount}` : ""}
        </h2>
        {stale && (
          <p className="rounded-2xl bg-[var(--tk-warn-soft)] p-4 text-[16px] font-semibold text-[var(--tk-warn)]">
            The roster from Tarte Shifts has not updated {syncedAt && Number.isFinite(syncedAt.getTime()) ? `since ${dayTime(syncedAt)}` : "yet"}. This list may be out of date.
          </p>
        )}
        {dueCount === 0 ? (
          <p className="rounded-2xl border border-[var(--tk-line)] bg-[var(--tk-card)] p-5 text-[17px] font-semibold text-[var(--tk-done)]">Everyone rostered has passed Beginner.</p>
        ) : (
          <>
            <DueTable title="Beach House front of house" rows={due.beachHouseFoh} />
            <DueTable title="Everyone else rostered" rows={due.others} />
            {due.unmatched.length > 0 && (
              <div className={`${card} p-4`}>
                <div className="text-[17px] font-bold text-[var(--tk-charcoal)]">On the roster, no sign in to match</div>
                <ul className="mt-2 space-y-1 text-[16px] text-[var(--tk-charcoal)]">
                  {due.unmatched.map((u) => (
                    <li key={u.name}>
                      <b>{u.name}</b> <span className="text-[var(--tk-ink-soft)]">{dayTime(u.firstShift)}, {VENUE_WORD[u.venue]}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="px-1 text-[24px] font-bold leading-tight text-[var(--tk-charcoal)]">Everyone who has started</h2>
        {people.length === 0 ? (
          <p className="rounded-2xl border border-[var(--tk-line)] bg-[var(--tk-card)] p-5 text-[17px] text-[var(--tk-ink-soft)]">Nobody has opened the guide or done the quiz yet.</p>
        ) : (
          <Everyone rows={people} />
        )}
      </section>
    </div>
  )
}
