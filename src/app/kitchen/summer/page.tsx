export const dynamic = "force-dynamic"

import { db } from "@/lib/db"
import { KitchenBreadcrumb } from "@/components/kitchen/KitchenBreadcrumb"
import { requireSummer } from "@/lib/summer/summer-auth"
import { parseSummerPlan, sectionsFor, SUMMER_PLAN_SETTING_KEY, type Block, type Cell, type RowTone } from "@/lib/summer/plan"

/** Summer plan: Christmas to mid January, per venue (Chloe, 7 Dec 2026). See src/lib/summer/plan.ts. */
export default async function SummerPlanPage() {
  const access = await requireSummer()
  const row = await db.appSetting.findUnique({ where: { key: SUMMER_PLAN_SETTING_KEY } })
  const plan = parseSummerPlan(row?.value)
  const sections = plan ? sectionsFor(plan, access) : []

  return (
    <div className="mx-auto max-w-[960px] space-y-8 pb-16">
      <KitchenBreadcrumb crumbs={[{ label: "Staff tools", href: "/staffaccess" }, { label: "Summer plan" }]} />
      <div className="px-1">
        <h1 className="tk-display leading-none text-[var(--tk-charcoal)]" style={{ fontSize: "clamp(34px, 6vw, 48px)", fontWeight: 700, letterSpacing: "-0.025em" }}>
          Summer plan
        </h1>
        <p className="mt-2 text-[16px] text-[var(--tk-ink-soft)]">
          Christmas to mid January. Worked out from last summer&apos;s sales and what we sell and buy now.
          {plan ? ` Made ${plan.madeOn}.` : ""}
        </p>
      </div>

      {sections.length === 0 ? (
        <p className="rounded-[14px] border border-[var(--tk-line)] bg-[var(--tk-card)] p-4 text-[16px] text-[var(--tk-ink-soft)]">No plan here yet.</p>
      ) : null}

      {sections.map((s) => (
        <section key={s.venue} className="space-y-4">
          <div className="px-1">
            <h2 className="text-[28px] font-bold leading-tight text-[var(--tk-ink)]">{s.title}</h2>
            {s.sub ? <p className="mt-1 text-[15px] text-[var(--tk-ink-soft)]">{s.sub}</p> : null}
          </div>
          {s.blocks.map((b, i) => (
            <BlockView key={`${s.venue}-${i}`} block={b} />
          ))}
        </section>
      ))}
    </div>
  )
}

const TONE_CLASS: Record<RowTone, string> = {
  peak: "bg-[var(--tk-warn-soft)]",
  busy: "bg-[var(--tk-bg)]",
  holiday: "bg-[var(--tk-bg)]",
  closed: "text-[var(--tk-ink-mute)]",
  quiet: "",
}

function fmt(c: Cell): string {
  if (c === null) return ""
  if (typeof c === "number") return c.toLocaleString("en-AU")
  return c
}

function BlockView({ block }: { block: Block }) {
  if (block.kind === "tiles") {
    return (
      <div className="space-y-2">
        {block.title ? <h3 className="px-1 text-[18px] font-bold text-[var(--tk-ink)]">{block.title}</h3> : null}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {block.tiles.map((t) => (
            <div key={t.label} className="rounded-[14px] border border-[var(--tk-line)] bg-[var(--tk-card)] p-4">
              <div className="text-[14px] font-semibold text-[var(--tk-ink-soft)]">{t.label}</div>
              <div className="mt-1 text-[26px] font-bold leading-none tabular-nums text-[var(--tk-ink)]">{t.value}</div>
              {t.sub ? <div className="mt-1.5 text-[13px] text-[var(--tk-ink-soft)]">{t.sub}</div> : null}
            </div>
          ))}
        </div>
      </div>
    )
  }
  if (block.kind === "notes") {
    return (
      <div className="space-y-2 rounded-[16px] border border-[var(--tk-line)] bg-[var(--tk-card)] p-4 md:p-5">
        <h3 className="text-[18px] font-bold text-[var(--tk-ink)]">{block.title}</h3>
        <ul className="list-disc space-y-1.5 pl-5 text-[16px] leading-snug text-[var(--tk-ink)]">
          {block.lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      </div>
    )
  }
  // A column holding sentences (prep notes, holiday notes) reads left to right; numbers sit right.
  const wordy = block.head.map((_, ci) => ci > 0 && block.rows.some((r) => typeof r.cells[ci] === "string" && (r.cells[ci] as string).length > 24))
  return (
    <div className="space-y-3 rounded-[16px] border border-[var(--tk-line)] bg-[var(--tk-card)] p-4 md:p-5">
      <div>
        <h3 className="text-[18px] font-bold text-[var(--tk-ink)]">{block.title}</h3>
        {block.sub ? <p className="mt-1 text-[14px] text-[var(--tk-ink-soft)]">{block.sub}</p> : null}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[15px]">
          <thead>
            <tr className="text-[12px] uppercase tracking-[0.07em] text-[var(--tk-ink-mute)]">
              {block.head.map((h, i) => (
                <th
                  key={i}
                  className={`py-2 pr-3 align-bottom font-bold ${i === 0 || wordy[i] ? "" : "whitespace-nowrap text-right"}`}
                  style={i === 0 ? { minWidth: 170 } : wordy[i] ? { minWidth: 240 } : undefined}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((r, ri) => (
              <tr key={ri} className={`border-t border-[var(--tk-line)] ${r.tone ? TONE_CLASS[r.tone] : ""}`}>
                {r.cells.map((c, ci) => (
                  <td
                    key={ci}
                    className={`py-2 pr-3 align-top ${ci === 0 ? "font-semibold text-[var(--tk-ink)]" : wordy[ci] ? "text-[14px] leading-snug text-[var(--tk-ink-soft)]" : `whitespace-nowrap text-right tabular-nums ${typeof c === "number" ? "text-[var(--tk-ink)]" : "text-[var(--tk-ink-soft)]"}`}`}
                  >
                    {fmt(c)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {block.foot ? <p className="text-[13px] text-[var(--tk-ink-mute)]">{block.foot}</p> : null}
    </div>
  )
}
