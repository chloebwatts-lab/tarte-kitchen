import { db } from "@/lib/db"
import { KitchenBreadcrumb } from "@/components/kitchen/KitchenBreadcrumb"
import { SpendCapPanel } from "./SpendCapPanel"
import { parseSummerPlan, sectionsFor, SUMMER_PAGE_TITLE, SUMMER_PLAN_SETTING_KEY, type Block, type Cell, type RowTone, type SummerAccess, type SummerPage } from "@/lib/summer/plan"

/**
 * One page of the summer plan (Chloe, 7 Dec 2026: each venue and each
 * department its own tile; "keep things big and simple for them"). Lays out
 * whatever AppSetting `summerPlan` holds for this page; see
 * src/lib/summer/plan.ts. A page with more than one section (pastry, one per
 * venue) shows each section's own heading.
 */
export async function SummerVenueView({ page, access }: { page: SummerPage; access: SummerAccess }) {
  const row = await db.appSetting.findUnique({ where: { key: SUMMER_PLAN_SETTING_KEY } })
  const plan = parseSummerPlan(row?.value)
  const sections = plan ? sectionsFor(plan, access, page) : []
  const title = SUMMER_PAGE_TITLE[page]
  const many = sections.length > 1

  return (
    <div className="mx-auto max-w-[960px] space-y-6 pb-16">
      <KitchenBreadcrumb crumbs={[{ label: "Staff tools", href: "/staffaccess" }, { label: title }]} />
      <div className="px-1">
        <h1 className="tk-display leading-none text-[var(--tk-charcoal)]" style={{ fontSize: "clamp(36px, 6vw, 52px)", fontWeight: 700, letterSpacing: "-0.025em" }}>
          {title}
        </h1>
        {!many && sections[0]?.sub ? <p className="mt-2 text-[18px] text-[var(--tk-ink-soft)]">{sections[0].sub}</p> : null}
      </div>

      {/* Currumbin's spend caps with the live count beside them: Jose's kitchen page and Jess's pastry page. */}
      {page === "BEACH_HOUSE" ? <SpendCapPanel section="KITCHEN" /> : null}
      {page === "PASTRY" ? <SpendCapPanel section="PASTRY" /> : null}

      {sections.length === 0 ? (
        <p className="rounded-[14px] border border-[var(--tk-line)] bg-[var(--tk-card)] p-4 text-[17px] text-[var(--tk-ink-soft)]">No plan here yet.</p>
      ) : null}

      {sections.map((s, si) => (
        <section key={`${s.venue}-${si}`} className="space-y-5">
          {many ? (
            <div className="px-1 pt-2">
              <h2 className="text-[30px] font-bold leading-tight text-[var(--tk-ink)]">{s.title}</h2>
              {s.sub ? <p className="mt-1 text-[17px] text-[var(--tk-ink-soft)]">{s.sub}</p> : null}
            </div>
          ) : null}
          {s.blocks.map((b, i) => (
            <BlockView key={`${s.venue}-${si}-${i}`} block={b} />
          ))}
        </section>
      ))}

      {plan && sections.length > 0 ? <p className="px-1 text-[13px] text-[var(--tk-ink-mute)]">Made {plan.madeOn}.</p> : null}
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
        {block.title ? <h2 className="px-1 text-[22px] font-bold text-[var(--tk-ink)]">{block.title}</h2> : null}
        <div className={`grid grid-cols-2 gap-3 ${block.tiles.length === 3 ? "md:grid-cols-3" : "md:grid-cols-4"}`}>
          {block.tiles.map((t) => (
            <div key={t.label} className="rounded-[14px] border border-[var(--tk-line)] bg-[var(--tk-card)] p-4">
              <div className="text-[16px] font-semibold text-[var(--tk-ink-soft)]">{t.label}</div>
              <div className="mt-1 text-[32px] font-bold leading-none tabular-nums text-[var(--tk-ink)]">{t.value}</div>
              {t.sub ? <div className="mt-1.5 text-[15px] text-[var(--tk-ink-soft)]">{t.sub}</div> : null}
            </div>
          ))}
        </div>
      </div>
    )
  }
  if (block.kind === "notes") {
    return (
      <div className="space-y-2 rounded-[16px] border border-[var(--tk-line)] bg-[var(--tk-card)] p-4 md:p-5">
        <h2 className="text-[22px] font-bold text-[var(--tk-ink)]">{block.title}</h2>
        <ul className="list-disc space-y-1.5 pl-5 text-[18px] leading-snug text-[var(--tk-ink)]">
          {block.lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      </div>
    )
  }
  // A column holding sentences reads left to right; numbers sit right.
  const wordy = block.head.map((_, ci) => ci > 0 && block.rows.some((r) => typeof r.cells[ci] === "string" && (r.cells[ci] as string).length > 24))
  return (
    <div className="space-y-3 rounded-[16px] border border-[var(--tk-line)] bg-[var(--tk-card)] p-3 md:p-5">
      <div className="px-1 md:px-0">
        <h2 className="text-[22px] font-bold text-[var(--tk-ink)]">{block.title}</h2>
        {block.sub ? <p className="mt-1 text-[16px] text-[var(--tk-ink-soft)]">{block.sub}</p> : null}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[16px] md:text-[17px]">
          <thead>
            <tr className="text-[11px] uppercase tracking-[0.03em] text-[var(--tk-ink-mute)] md:text-[13px] md:tracking-[0.07em]">
              {block.head.map((h, i) => (
                <th
                  key={i}
                  className={`py-2 pr-2 align-bottom font-bold md:pr-3 ${i === 0 || wordy[i] ? "" : "whitespace-nowrap text-right"}`}
                  style={i === 0 ? { minWidth: 96 } : wordy[i] ? { minWidth: 220 } : undefined}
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
                    className={`py-2.5 pr-2 align-top md:pr-3 ${ci === 0 ? "font-semibold text-[var(--tk-ink)]" : wordy[ci] ? "text-[16px] leading-snug text-[var(--tk-ink-soft)]" : `whitespace-nowrap text-right tabular-nums ${typeof c === "number" ? "font-semibold text-[var(--tk-ink)]" : "text-[var(--tk-ink-soft)]"}`}`}
                  >
                    {fmt(c)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {block.foot ? <p className="text-[15px] text-[var(--tk-ink-mute)]">{block.foot}</p> : null}
    </div>
  )
}
