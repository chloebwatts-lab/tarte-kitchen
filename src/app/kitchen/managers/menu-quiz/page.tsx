export const dynamic = "force-dynamic"

import { db } from "@/lib/db"
import { requireManager } from "@/lib/manager-auth"
import { KitchenBreadcrumb } from "@/components/kitchen/KitchenBreadcrumb"
import { PASS_SCORE } from "@/lib/menu-guide/quiz"

const DAYS = 90

function day(d: Date): string {
  return d.toLocaleDateString("en-AU", { timeZone: "Australia/Brisbane", weekday: "short", day: "numeric", month: "short" })
}

function windowStart(): Date {
  return new Date(Date.now() - DAYS * 24 * 60 * 60 * 1000)
}

/** Who has done the menu quiz in the last 90 days, and what gets missed most. */
export default async function MenuQuizResultsPage() {
  await requireManager("/kitchen/managers/menu-quiz")
  const since = windowStart()
  const attempts = await db.menuQuizAttempt.findMany({
    where: { createdAt: { gte: since } },
    orderBy: { createdAt: "desc" },
    take: 3000,
  })

  const people = new Map<string, { name: string; tries: number; best: number; last: number; total: number; lastAt: Date }>()
  const missed = new Map<string, number>()
  for (const a of attempts) {
    const p = people.get(a.personId)
    if (!p) people.set(a.personId, { name: a.personName, tries: 1, best: a.score, last: a.score, total: a.total, lastAt: a.createdAt })
    else {
      p.tries += 1
      p.best = Math.max(p.best, a.score)
    }
    for (const m of a.missed) missed.set(m, (missed.get(m) ?? 0) + 1)
  }
  const rows = [...people.values()].sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime())
  const hardest = [...missed.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)

  return (
    <div className="space-y-6">
      <KitchenBreadcrumb crumbs={[{ label: "Managers", href: "/kitchen/managers" }, { label: "Menu quiz results" }]} />
      <div className="px-1">
        <div className="tk-display leading-none text-[var(--tk-charcoal)]" style={{ fontSize: 44, fontWeight: 700, letterSpacing: "-0.025em" }}>
          Menu quiz results
        </div>
        <p className="mt-2 text-[16px] text-[var(--tk-ink-soft)]">Last {DAYS} days. {PASS_SCORE} out of 12 is a pass.</p>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-2xl border border-[var(--tk-line)] bg-[var(--tk-card)] p-5 text-[17px] text-[var(--tk-ink-soft)]">Nobody has done the quiz yet.</p>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[var(--tk-line)] bg-[var(--tk-card)]">
          <table className="w-full text-left text-[16px]">
            <thead className="text-[12px] uppercase tracking-wider text-[var(--tk-ink-mute)]">
              <tr>
                <th className="px-4 py-3 font-semibold">Name</th>
                <th className="px-2 py-3 font-semibold">Best</th>
                <th className="px-2 py-3 font-semibold">Last</th>
                <th className="px-2 py-3 font-semibold">Tries</th>
                <th className="px-4 py-3 font-semibold">Last done</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name + r.lastAt.toISOString()} className="border-t border-[var(--tk-line)]">
                  <td className="px-4 py-3 font-semibold text-[var(--tk-charcoal)]">{r.name}</td>
                  <td className="px-2 py-3">
                    <span className={`rounded-full px-2.5 py-1 text-[14px] font-semibold ${r.best >= PASS_SCORE ? "bg-[var(--tk-done-soft)] text-[var(--tk-done)]" : "bg-[var(--tk-warn-soft)] text-[var(--tk-warn)]"}`}>
                      {r.best} / {r.total}
                    </span>
                  </td>
                  <td className="px-2 py-3 text-[var(--tk-ink-soft)]">{r.last} / {r.total}</td>
                  <td className="px-2 py-3 text-[var(--tk-ink-soft)]">{r.tries}</td>
                  <td className="px-4 py-3 text-[var(--tk-ink-soft)]">{day(r.lastAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {hardest.length > 0 && (
        <div className="rounded-2xl border border-[var(--tk-line)] bg-[var(--tk-card)] p-5">
          <div className="text-[12px] font-semibold uppercase tracking-wider text-[var(--tk-ink-mute)]">Missed most</div>
          <ul className="mt-2 space-y-2 text-[16px] text-[var(--tk-charcoal)]">
            {hardest.map(([prompt, n]) => (
              <li key={prompt} className="flex items-start justify-between gap-4">
                <span>{prompt}</span>
                <span className="shrink-0 text-[var(--tk-ink-soft)]">{n} wrong</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
