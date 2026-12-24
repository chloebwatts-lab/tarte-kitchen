export const dynamic = "force-dynamic"

import Link from "next/link"
import {
  ArrowRight,
  CalendarCheck,
  ClipboardCheck,
  ClipboardList,
  Croissant,
  Eye,
  GraduationCap,
  Lock,
  MessageSquarePlus,
  PackageOpen,
  PackageSearch,
  Printer,
  Ruler,
  Scale,
  ShieldCheck,
  ShoppingBasket,
  Snowflake,
  SprayCan,
  Thermometer,
  Wrench,
} from "lucide-react"
import { listChecklistTemplates, type ChecklistTemplateSummary } from "@/lib/actions/checklists"
import { KitchenVenuePicker } from "@/components/kitchen-venue-picker"
import { KitchenStepper } from "@/components/kitchen/KitchenStepper"
import { KitchenCategoryCard } from "@/components/kitchen/KitchenCategoryCard"
import { KitchenBreadcrumb } from "@/components/kitchen/KitchenBreadcrumb"
import { VENUE_SHORT_LABEL } from "@/lib/venues"
import { stripContextPrefix } from "@/lib/display"
import { aestHour, dueStatus, groupByPhase } from "@/lib/checklists/phase"

type Venue = "BURLEIGH" | "BEACH_HOUSE" | "TEA_GARDEN"
type Category = "cleaning" | "compliance"

function isCompliance(t: ChecklistTemplateSummary) {
  return t.isFoodSafety || t.area === "Food Safety"
}

function progressTotals(templates: ChecklistTemplateSummary[]) {
  const total = templates.length
  const done = templates.filter((t) => t.todayRun?.status === "COMPLETED").length
  const inProgress = templates.filter(
    (t) => t.todayRun && t.todayRun.status !== "COMPLETED"
  ).length
  const notStarted = total - done - inProgress
  const pct = total === 0 ? 0 : Math.round((done / total) * 100)
  return { total, done, inProgress, notStarted, pct }
}

/** Past its due hour today and not finished: the overdue alert's own rule. */
function isLate(t: ChecklistTemplateSummary, nowHour: number) {
  return (
    dueStatus(
      {
        cadence: t.cadence,
        dueByHour: t.dueByHour,
        complete: t.todayRun?.status === "COMPLETED",
      },
      nowHour
    )?.late ?? false
  )
}

export default async function KitchenPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const sp = await searchParams
  const venueParam = typeof sp.venue === "string" ? sp.venue : null
  // Missing or invalid venue always shows the picker (which is also how
  // staff change the remembered tk-venue cookie). Never silently default.
  const venue: Venue | null =
    venueParam === "BURLEIGH" ||
    venueParam === "BEACH_HOUSE" ||
    venueParam === "TEA_GARDEN"
      ? venueParam
      : null
  if (!venue) return <KitchenVenuePicker />

  const categoryParam = typeof sp.category === "string" ? sp.category : null
  const category: Category | null =
    categoryParam === "cleaning" || categoryParam === "compliance"
      ? categoryParam
      : null

  const departmentParam =
    typeof sp.department === "string" ? sp.department : null

  const templates = await listChecklistTemplates({ venue })

  if (!category) return <CategoryPicker templates={templates} venue={venue} />

  const categoryTemplates =
    category === "cleaning"
      ? templates.filter((t) => !isCompliance(t))
      : templates.filter(isCompliance)

  if (!departmentParam) {
    return (
      <DepartmentPicker
        templates={categoryTemplates}
        venue={venue}
        category={category}
      />
    )
  }

  return (
    <TemplateList
      templates={categoryTemplates}
      venue={venue}
      category={category}
      department={departmentParam}
    />
  )
}

function ProgressRing({
  pct,
  color,
  size = 52,
  label,
}: {
  pct: number
  color: string
  size?: number
  label?: string
}) {
  const r = size / 2 - 4
  const c = 2 * Math.PI * r
  const offset = c - (pct / 100) * c
  return (
    <div
      className="relative flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full -rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke="var(--tk-line)"
          strokeWidth="4"
          fill="none"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth="4"
          fill="none"
          strokeDasharray={c}
          strokeDashoffset={offset}
          strokeLinecap="round"
          style={{ transition: "stroke-dashoffset .3s ease" }}
        />
      </svg>
      <span className="absolute text-[13px] font-semibold tabular-nums text-[var(--tk-charcoal)]">
        {label ?? `${pct}%`}
      </span>
    </div>
  )
}

function TemplateRow({
  t,
  venue,
  accent,
  department,
  nowHour,
  grouped,
}: {
  t: ChecklistTemplateSummary
  venue: string
  accent: "sage" | "gold"
  /** Section shown on the surrounding page; stripped from the name. */
  department?: string
  nowHour: number
  /** True when the row sits under an Opening / Mid / Closing heading. */
  grouped: boolean
}) {
  const total = t.todayRun?.totalItems ?? t.itemCount
  const done = t.todayRun?.completedItems ?? 0
  const pct = total === 0 ? 0 : Math.round((done / total) * 100)
  const isDone = t.todayRun?.status === "COMPLETED"
  const inProgress = !!t.todayRun && !isDone
  const href = t.todayRun
    ? `/kitchen/run/${t.todayRun.id}`
    : `/kitchen/start/${t.id}?venue=${venue}`

  const due = dueStatus(
    { cadence: t.cadence, dueByHour: t.dueByHour, complete: isDone },
    nowHour
  )
  const late = due?.late ?? false

  const ringColor = isDone
    ? "var(--tk-done)"
    : late
      ? "var(--tk-warn)"
      : accent === "sage"
        ? "var(--tk-sage)"
        : "var(--tk-gold)"

  const statusChip = isDone
    ? { label: "Complete", bg: "var(--tk-done-soft)", fg: "var(--tk-done)" }
    : late
      ? { label: "Late", bg: "var(--tk-warn-soft)", fg: "var(--tk-warn)" }
      : inProgress
        ? { label: "In progress", bg: "var(--tk-gold-soft)", fg: "#8a6d1f" }
        : { label: "Not started", bg: "var(--tk-charcoal-soft)", fg: "var(--tk-ink-soft)" }

  return (
    <Link
      href={href}
      className="group flex min-h-[76px] items-center gap-3.5 rounded-[16px] border bg-white px-4 py-4 transition active:scale-[0.997] sm:min-h-[88px] sm:gap-5 sm:px-5"
      style={{ borderColor: late ? "var(--tk-warn)" : "var(--tk-line)" }}
    >
      <ProgressRing pct={pct} color={ringColor} />
      <div className="min-w-0 flex-1">
        <div
          className="text-[18px] font-semibold leading-snug text-[var(--tk-charcoal)]"
          style={{ letterSpacing: "-0.01em" }}
        >
          {stripContextPrefix(t.name, department)}
        </div>
        {due ? (
          <div
            className="mt-0.5 text-[14px] font-semibold"
            style={{ color: late ? "var(--tk-warn)" : "var(--tk-ink-soft)" }}
          >
            {due.label}
          </div>
        ) : grouped ? null : (
          <div className="mt-0.5 text-[14px] text-[var(--tk-ink-soft)]">
            {t.shift.toLowerCase()} shift
          </div>
        )}
      </div>
      <div
        className="hidden shrink-0 items-center rounded-full px-3 py-1.5 text-[12px] font-semibold md:inline-flex"
        style={{ background: statusChip.bg, color: statusChip.fg }}
      >
        {statusChip.label}
      </div>
      <div className="shrink-0 text-right tabular-nums">
        <div className="tk-display text-[22px] font-bold leading-none text-[var(--tk-charcoal)]">
          {done}/{total}
        </div>
        <div className="mt-1 text-[12px] text-[var(--tk-ink-soft)]">items</div>
      </div>
      <div className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--tk-bg)] text-[var(--tk-ink-soft)] transition group-hover:bg-[var(--tk-charcoal)] group-hover:text-white sm:flex">
        <ArrowRight className="h-[18px] w-[18px]" />
      </div>
    </Link>
  )
}

function DepartmentRow({
  name,
  templates,
  venue,
  category,
  accent,
  nowHour,
}: {
  name: string
  templates: ChecklistTemplateSummary[]
  venue: Venue
  category: Category
  accent: "sage" | "gold"
  nowHour: number
}) {
  const { total, done, inProgress, pct } = progressTotals(templates)
  const isDone = total > 0 && done === total
  const lateCount = templates.filter((t) => isLate(t, nowHour)).length
  const ringColor = isDone
    ? "var(--tk-done)"
    : lateCount > 0
      ? "var(--tk-warn)"
      : accent === "sage"
        ? "var(--tk-sage)"
        : "var(--tk-gold)"

  const statusChip = isDone
    ? { label: "Complete", bg: "var(--tk-done-soft)", fg: "var(--tk-done)" }
    : lateCount > 0
      ? { label: "Late", bg: "var(--tk-warn-soft)", fg: "var(--tk-warn)" }
      : inProgress > 0
      ? { label: "In progress", bg: "var(--tk-gold-soft)", fg: "#8a6d1f" }
      : { label: "Not started", bg: "var(--tk-charcoal-soft)", fg: "var(--tk-ink-soft)" }

  return (
    <Link
      href={`/kitchen?venue=${venue}&category=${category}&department=${encodeURIComponent(name)}`}
      className="group flex min-h-[76px] items-center gap-3.5 rounded-[16px] border bg-white px-4 py-4 transition active:scale-[0.997] sm:min-h-[88px] sm:gap-5 sm:px-5"
      style={{ borderColor: lateCount > 0 ? "var(--tk-warn)" : "var(--tk-line)" }}
    >
      <ProgressRing pct={pct} color={ringColor} />
      <div className="min-w-0 flex-1">
        <div
          className="text-[20px] font-semibold leading-snug text-[var(--tk-charcoal)]"
          style={{ letterSpacing: "-0.015em" }}
        >
          {name}
        </div>
        <div className="mt-0.5 text-[14px] text-[var(--tk-ink-soft)]">
          {total} checklist{total === 1 ? "" : "s"}
          {lateCount > 0 && (
            <span className="font-semibold" style={{ color: "var(--tk-warn)" }}>
              {" · "}
              {lateCount} late
            </span>
          )}
        </div>
      </div>
      <div
        className="hidden shrink-0 items-center rounded-full px-3 py-1.5 text-[12px] font-semibold md:inline-flex"
        style={{ background: statusChip.bg, color: statusChip.fg }}
      >
        {statusChip.label}
      </div>
      <div className="shrink-0 text-right tabular-nums">
        <div className="tk-display text-[22px] font-bold leading-none text-[var(--tk-charcoal)]">
          {done}/{total}
        </div>
        <div className="mt-1 text-[12px] text-[var(--tk-ink-soft)]">done</div>
      </div>
      <div className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--tk-bg)] text-[var(--tk-ink-soft)] transition group-hover:bg-[var(--tk-charcoal)] group-hover:text-white sm:flex">
        <ArrowRight className="h-[18px] w-[18px]" />
      </div>
    </Link>
  )
}

function CategoryPicker({
  templates,
  venue,
}: {
  templates: ChecklistTemplateSummary[]
  venue: Venue
}) {
  const cleaning = templates.filter((t) => !isCompliance(t))
  const compliance = templates.filter(isCompliance)
  const cleaningDue = cleaning.filter((t) => t.todayRun?.status !== "COMPLETED").length
  const complianceDue = compliance.filter((t) => t.todayRun?.status !== "COMPLETED").length

  return (
    <div className="space-y-5 md:space-y-8">
      <KitchenBreadcrumb
        crumbs={[
          { label: "Venues", href: "/kitchen" },
          { label: VENUE_SHORT_LABEL[venue] },
        ]}
      />
      <KitchenStepper currentStep={2} />

      <h1
        className="tk-display text-[30px] leading-[1.05] text-[var(--tk-charcoal)] md:text-[44px]"
        style={{ fontWeight: 600, letterSpacing: "-0.03em" }}
      >
        What are you logging today?
      </h1>

      <div className="grid gap-3 md:grid-cols-2 md:gap-4">
        <KitchenCategoryCard
          tone="sage"
          title="Cleaning"
          subtitle="Opening, during-service and close-down cleaning checklists, by area."
          icon={<SprayCan className="h-8 w-8" strokeWidth={1.8} />}
          stats={[
            { label: "Lists", value: cleaning.length },
            { label: "Due today", value: cleaningDue },
          ]}
          href={`/kitchen?venue=${venue}&category=cleaning`}
        />
        <KitchenCategoryCard
          tone="gold"
          title="Food Temp Logs"
          subtitle="Fridge, freezer and hot-hold readings. Logged throughout the day."
          icon={<Thermometer className="h-8 w-8" strokeWidth={1.8} />}
          stats={[
            { label: "Lists", value: compliance.length },
            { label: "Due today", value: complianceDue },
          ]}
          href={`/kitchen?venue=${venue}&category=compliance`}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        <SecondaryTile
          title="Staff training"
          subtitle="Food handler records, one per staff member."
          icon={<GraduationCap className="h-6 w-6" strokeWidth={1.8} />}
          href={`/kitchen/training?venue=${venue}`}
        />
        <SecondaryTile
          title="Prep list"
          subtitle="Count at close, make prep in the morning, daily report."
          icon={<PackageOpen className="h-6 w-6" strokeWidth={1.8} />}
          href={`/kitchen/restock?venue=${venue}`}
        />
        <SecondaryTile
          title="Prep walk-through"
          subtitle="Tomorrow's prep, one tap at a time."
          icon={<ClipboardList className="h-6 w-6" strokeWidth={1.8} />}
          href={`/kitchen/prep?venue=${venue}`}
        />
        <SecondaryTile
          title="Pastry rotation"
          subtitle="Log prepared / sold / discarded per bake."
          icon={<Croissant className="h-6 w-6" strokeWidth={1.8} />}
          href={`/kitchen/pastry/rotation?venue=${venue}`}
        />
        <SecondaryTile
          title="Portion guide"
          subtitle="What goes on every plate, in grams."
          icon={<Ruler className="h-6 w-6" strokeWidth={1.8} />}
          href={`/kitchen/portions?venue=${venue}`}
        />
        <SecondaryTile
          title="Coolroom serves"
          subtitle="Weight on the tub → how many full serves it holds."
          icon={<Scale className="h-6 w-6" strokeWidth={1.8} />}
          href={`/kitchen/serves?venue=${venue}`}
        />
        <SecondaryTile
          title="Cooling log"
          subtitle="Per-batch HACCP record for cooked items."
          icon={<Snowflake className="h-6 w-6" strokeWidth={1.8} />}
          href={`/kitchen/cooling?venue=${venue}`}
        />
        <SecondaryTile
          title="Inspection view"
          subtitle="Council-ready read-out of the last 30 days."
          icon={<ClipboardCheck className="h-6 w-6" strokeWidth={1.8} />}
          href={`/kitchen/inspection?venue=${venue}`}
        />
        <SecondaryTile
          title="Service calendar"
          subtitle="Grease trap, pest control, fire checks: when done, when due."
          icon={<CalendarCheck className="h-6 w-6" strokeWidth={1.8} />}
          href={`/kitchen/services?venue=${venue}`}
        />
        <SecondaryTile
          title="Something broken?"
          subtitle="Scan the machine's QR or find it here: quick fixes, who to call, warranty."
          icon={<Wrench className="h-6 w-6" strokeWidth={1.8} />}
          href={`/kitchen/fix?venue=${venue}`}
        />
        <SecondaryTile
          title="Printer down?"
          subtitle="Epson docket printers: power, NBN, IP address, iPads, replace."
          icon={<Printer className="h-6 w-6" strokeWidth={1.8} />}
          href="/kitchen/printers"
        />
        <SecondaryTile
          title="Spotted something?"
          subtitle="Low on something, rubbish, a clean, a broken chair. Ten seconds, goes on the morning board."
          icon={<Eye className="h-6 w-6" strokeWidth={1.8} />}
          href={`/kitchen/report?venue=${venue}`}
        />
        <SecondaryTile
          title="Stock walk"
          subtitle="Crockery, packaging, the small stuff. Tap Low or Out, it goes on the order list."
          icon={<PackageSearch className="h-6 w-6" strokeWidth={1.8} />}
          href={`/kitchen/stock?venue=${venue}`}
        />
        <SecondaryTile
          title="Managers"
          subtitle="Line-up, morning board, Said + Done, agenda. Password."
          icon={<Lock className="h-6 w-6" strokeWidth={1.8} />}
          href="/kitchen/managers"
        />
        <SecondaryTile
          title="Raise something"
          subtitle="Anything for the next management meeting. Goes straight on the agenda."
          icon={<MessageSquarePlus className="h-6 w-6" strokeWidth={1.8} />}
          href={`/kitchen/raise?venue=${venue}`}
        />
        <SecondaryTile
          title="Ordering & supplies"
          subtitle="Where we buy what, who to call, bread facts."
          icon={<ShoppingBasket className="h-6 w-6" strokeWidth={1.8} />}
          href="/kitchen/ordering"
        />
      </div>
    </div>
  )
}

function SecondaryTile({
  title,
  subtitle,
  icon,
  href,
}: {
  title: string
  subtitle: string
  icon: React.ReactNode
  href: string
}) {
  // Phones get a compact two-column tile (icon + title, like the
  // maintenance category grid); the fuller row with subtitle and arrow
  // starts at sm.
  return (
    <Link
      href={href}
      className="group flex flex-col items-start gap-3 rounded-[18px] border border-[var(--tk-line)] bg-white px-4 py-4 transition active:scale-[0.997] sm:flex-row sm:items-center sm:gap-4 sm:px-5"
    >
      <div
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] sm:h-12 sm:w-12 sm:rounded-[14px]"
        style={{ background: "var(--tk-sage-soft)", color: "var(--tk-sage)" }}
      >
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <div
          className="text-[15px] font-semibold leading-tight text-[var(--tk-charcoal)] sm:text-[17px]"
          style={{ letterSpacing: "-0.01em" }}
        >
          {title}
        </div>
        <div className="mt-0.5 hidden text-[13px] leading-snug text-[var(--tk-ink-soft)] sm:block">
          {subtitle}
        </div>
      </div>
      <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--tk-bg)] text-[var(--tk-ink-soft)] transition group-hover:bg-[var(--tk-charcoal)] group-hover:text-white sm:flex">
        <ArrowRight className="h-[16px] w-[16px]" />
      </div>
    </Link>
  )
}

function DepartmentPicker({
  templates,
  venue,
  category,
}: {
  templates: ChecklistTemplateSummary[]
  venue: Venue
  category: Category
}) {
  const accent: "sage" | "gold" = category === "cleaning" ? "sage" : "gold"
  const nowHour = aestHour()

  // Group by area (department). Null area = "General".
  const groups = new Map<string, ChecklistTemplateSummary[]>()
  for (const t of templates) {
    const key = t.area ?? "General"
    const list = groups.get(key) ?? []
    list.push(t)
    groups.set(key, list)
  }
  const ordered = Array.from(groups.entries()).sort((a, b) =>
    a[0].localeCompare(b[0])
  )

  const heading = category === "cleaning" ? "Pick your section" : "Temperature logs by area"
  const subhead =
    category === "cleaning"
      ? "Barista, FOH, KP, Market, Pastry, Takeaway. Pick yours to see today's cleaning checklists."
      : "Fridges, freezers and hot-hold readings grouped by area."

  return (
    <div className="space-y-5 md:space-y-8">
      <KitchenBreadcrumb
        crumbs={[
          { label: "Venues", href: "/kitchen" },
          { label: VENUE_SHORT_LABEL[venue], href: `/kitchen?venue=${venue}` },
          { label: category === "cleaning" ? "Cleaning" : "Food Temp Logs" },
        ]}
      />
      <KitchenStepper currentStep={3} />

      <div className="flex items-end justify-between gap-4">
        <div>
          <h1
            className="tk-display text-[30px] leading-[1.05] text-[var(--tk-charcoal)] md:text-[44px]"
            style={{ fontWeight: 600, letterSpacing: "-0.03em" }}
          >
            {heading}
          </h1>
          <p className="mt-2 max-w-xl text-[14px] text-[var(--tk-ink-soft)] md:text-[15px]">
            {subhead}
          </p>
        </div>
        {category === "compliance" && (
          <div className="mb-1 flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[var(--tk-done)]" />
            <span className="tk-caps" style={{ color: "var(--tk-ink-soft)" }}>
              HACCP
            </span>
          </div>
        )}
      </div>

      {ordered.length === 0 ? (
        <div className="rounded-[20px] border border-dashed border-[var(--tk-line)] bg-white p-10 text-center">
          <p className="text-[15px] font-semibold text-[var(--tk-charcoal)]">
            No{" "}
            {category === "cleaning" ? "cleaning checklists" : "food temperature logs"}{" "}
            for this venue yet.
          </p>
          <p className="mt-2 text-[13px] text-[var(--tk-ink-soft)]">
            Ask a manager to create one in the full admin app.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {ordered.map(([name, templates]) => (
            <DepartmentRow
              key={name}
              name={name}
              templates={templates}
              venue={venue}
              category={category}
              accent={accent}
              nowHour={nowHour}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function TemplateList({
  templates,
  venue,
  category,
  department,
}: {
  templates: ChecklistTemplateSummary[]
  venue: Venue
  category: Category
  department: string
}) {
  const filtered = templates.filter((t) => (t.area ?? "General") === department)

  const accent: "sage" | "gold" = category === "cleaning" ? "sage" : "gold"

  const nowHour = aestHour()

  // Inside a phase: late first, then started, then not started, done last.
  const rank = (t: ChecklistTemplateSummary) =>
    t.todayRun?.status === "COMPLETED"
      ? 3
      : isLate(t, nowHour)
        ? 0
        : t.todayRun
          ? 1
          : 2
  const ordered = [...filtered].sort((a, b) => rank(a) - rank(b))
  // Opening, Mid, Closing, Any time. Headings only earn their space when
  // the section has more than one phase.
  const groups = groupByPhase(ordered)
  const grouped = groups.length > 1

  return (
    <div className="space-y-5 md:space-y-8">
      <KitchenBreadcrumb
        crumbs={[
          { label: "Venues", href: "/kitchen" },
          { label: VENUE_SHORT_LABEL[venue], href: `/kitchen?venue=${venue}` },
          {
            label: category === "cleaning" ? "Cleaning" : "Food Temp Logs",
            href: `/kitchen?venue=${venue}&category=${category}`,
          },
          { label: department },
        ]}
      />
      <KitchenStepper currentStep={4} />

      <div className="flex items-end justify-between gap-4">
        <div>
          <h1
            className="tk-display text-[30px] leading-[1.05] text-[var(--tk-charcoal)] md:text-[44px]"
            style={{ fontWeight: 600, letterSpacing: "-0.03em" }}
          >
            {department}
          </h1>
          <p className="mt-2 max-w-xl text-[14px] text-[var(--tk-ink-soft)] md:text-[15px]">
            Pick a checklist to open.
          </p>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-[20px] border border-dashed border-[var(--tk-line)] bg-white p-10 text-center text-[14px] text-[var(--tk-ink-soft)]">
          No checklists in this section.
        </div>
      ) : (
        <div className="space-y-6 md:space-y-8">
          {groups.map((g) => {
            const doneCount = g.lists.filter(
              (t) => t.todayRun?.status === "COMPLETED"
            ).length
            return (
              <section key={g.phase} className="space-y-2.5">
                {grouped && (
                  <div className="flex items-baseline justify-between gap-3 px-1">
                    <h2
                      className="tk-display text-[24px] leading-none text-[var(--tk-charcoal)] md:text-[28px]"
                      style={{ fontWeight: 600, letterSpacing: "-0.02em" }}
                    >
                      {g.label}
                    </h2>
                    <span className="text-[14px] tabular-nums text-[var(--tk-ink-soft)]">
                      {doneCount} of {g.lists.length} done
                    </span>
                  </div>
                )}
                {g.lists.map((t) => (
                  <TemplateRow
                    key={t.id}
                    t={t}
                    venue={venue}
                    accent={accent}
                    department={department}
                    nowHour={nowHour}
                    grouped={grouped}
                  />
                ))}
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}
