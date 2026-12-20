import { db } from "@/lib/db"
import { exGstInvoiceAmount } from "@/lib/spend/gst"
import { sharedSplit } from "@/lib/spend/shared-split"
import { capRows, dollars, parseSpendCaps, SPEND_CAPS_SETTING_KEY, todayAest, weekSpan, type CapInvoice, type CapRow, type CapSection } from "@/lib/summer/spend-caps"

/**
 * The most a Currumbin section may order in each big week, with what has
 * been invoiced so far beside it (Chloe, 21 Dec 2026). Sits at the top of
 * Jose's kitchen page and Jess's pastry page. Supplier dollars only. Shows
 * nothing when AppSetting `summerSpendCaps` is missing. See
 * src/lib/summer/spend-caps.ts.
 */
export async function SpendCapPanel({ section, title }: { section: CapSection; title?: string }) {
  const row = await db.appSetting.findUnique({ where: { key: SPEND_CAPS_SETTING_KEY } })
  const caps = parseSpendCaps(row?.value)
  if (!caps) return null

  const first = new Date(`${caps.weeks[0].weekStartWed}T00:00:00Z`)
  const end = new Date(`${caps.weeks[caps.weeks.length - 1].weekStartWed}T00:00:00Z`)
  end.setUTCDate(end.getUTCDate() + 7)
  // The same invoices Live spend counts, Currumbin only (Tea Garden is Currumbin).
  const found = await db.invoice.findMany({
    where: {
      invoiceDate: { gte: first, lt: end },
      venue: { in: ["BEACH_HOUSE", "TEA_GARDEN", "BOTH"] },
      status: { notIn: ["ERROR", "STATEMENT", "DUPLICATE", "ORDER_CONFIRMATION", "REJECTED"] },
    },
    select: { supplierName: true, invoiceDate: true, venue: true, total: true, subtotal: true, gst: true },
  })
  const invoices: CapInvoice[] = []
  for (const i of found) {
    if (!i.invoiceDate) continue
    const share = i.venue === "BOTH" ? sharedSplit(i.supplierName).CURRUMBIN : 1
    invoices.push({ supplierName: i.supplierName, invoiceDate: i.invoiceDate.toISOString().slice(0, 10), exGst: exGstInvoiceAmount(i) * share })
  }

  const rows = capRows(caps, section, invoices, todayAest(new Date()))
  if (rows.length === 0) return null
  const rules = caps.rules[section] ?? []

  return (
    <div className="space-y-3 rounded-[16px] border-2 border-[var(--tk-charcoal)] bg-[var(--tk-card)] p-4 md:p-5">
      <div>
        <h2 className="text-[24px] font-bold leading-tight text-[var(--tk-ink)]">{title ?? (section === "PASTRY" ? "Currumbin pastry: what we can spend" : "What we can spend")}</h2>
        <p className="mt-1 text-[16px] text-[var(--tk-ink-soft)]">The most to order each week, before GST. Spent so far is the invoices in.</p>
      </div>
      <div className="space-y-3">
        {rows.map((r) => (
          <WeekCard key={r.weekStartWed} r={r} />
        ))}
      </div>
      {rules.length > 0 ? (
        <ul className="list-disc space-y-1.5 pl-5 pt-1 text-[18px] leading-snug text-[var(--tk-ink)]">
          {rules.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function WeekCard({ r }: { r: CapRow }) {
  const now = r.state === "now"
  const red = "var(--tk-danger, #b23a2e)"
  return (
    <div className={`rounded-[14px] border p-4 ${now ? "border-[var(--tk-charcoal)] bg-[var(--tk-bg)]" : "border-[var(--tk-line)]"}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <div className="text-[20px] font-bold text-[var(--tk-ink)]">
          {r.label}
          {now ? <span className="ml-2 rounded-full bg-[var(--tk-charcoal)] px-2.5 py-0.5 align-middle text-[13px] font-semibold text-white">This week</span> : null}
        </div>
        <div className="text-[15px] text-[var(--tk-ink-soft)]">{weekSpan(r.weekStartWed)}</div>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Fig label="Most to order" value={dollars(r.cap)} />
        {r.state === "coming" ? (
          <div className="col-span-2 self-end pb-1 text-[16px] text-[var(--tk-ink-mute)]">Starts {weekSpan(r.weekStartWed).split(" to ")[0]}</div>
        ) : (
          <>
            <Fig label="Spent so far" value={dollars(r.spent)} />
            <Fig label={r.over ? "Over by" : "Left"} value={dollars(r.left)} color={r.over ? red : undefined} />
          </>
        )}
      </div>
      {r.state === "coming" ? null : (
        <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-[var(--tk-line)]">
          <div className="h-full rounded-full" style={{ width: `${Math.round(r.fill * 100)}%`, background: r.over ? red : "var(--tk-charcoal)" }} />
        </div>
      )}
    </div>
  )
}

function Fig({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div>
      <div className="text-[13px] font-semibold uppercase tracking-[0.05em] text-[var(--tk-ink-mute)]">{label}</div>
      <div className="mt-0.5 text-[26px] font-bold leading-none tabular-nums text-[var(--tk-ink)] md:text-[32px]" style={color ? { color } : undefined}>
        {value}
      </div>
    </div>
  )
}
