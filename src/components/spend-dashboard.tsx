"use client"

import { useState, useTransition } from "react"
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
} from "recharts"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { assignInvoiceVenue } from "@/lib/spend/current-week"
import { sharedSplitLabel } from "@/lib/spend/shared-split"
import { gapDaysLabel } from "@/lib/spend/overdue-gap"
import type {
  CurrentWeekSpendSnapshot,
  BucketSpendData,
} from "@/lib/spend/types"
import { Venue } from "@/generated/prisma/client"

const fmt = (n: number | null | undefined) =>
  n == null
    ? "—"
    : new Intl.NumberFormat("en-AU", {
        style: "currency",
        currency: "AUD",
        maximumFractionDigits: 0,
      }).format(n)

const paceBadge: Record<
  BucketSpendData["paceStatus"],
  { label: string; variant: "green" | "amber" | "red" | "outline" }
> = {
  "on-track": { label: "On track", variant: "green" },
  watch: { label: "Watch", variant: "amber" },
  over: { label: "Over budget pace", variant: "red" },
  "no-forecast": { label: "No forecast set", variant: "outline" },
}

function PaceBadge({ status }: { status: BucketSpendData["paceStatus"] }) {
  const { label, variant } = paceBadge[status]
  const cls =
    variant === "green"
      ? "border-green-text/30 bg-green-light text-green-text"
      : variant === "amber"
      ? "border-amber-text/30 bg-amber-light text-amber-text"
      : variant === "red"
      ? "border-red-text/30 bg-red-light text-red-text"
      : "border-input bg-white text-muted-foreground"
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium",
        cls
      )}
    >
      {label}
    </span>
  )
}

/** Who usually still delivers before Tuesday close, biggest first. */
function StillToComeList({ bucket }: { bucket: BucketSpendData }) {
  const SHOW = 8
  const shown = bucket.stillToCome.slice(0, SHOW)
  const rest = bucket.stillToCome.slice(SHOW)
  const restTotal = rest.reduce((s, r) => s + r.amount, 0)
  return (
    <div className="rounded-md border border-border px-3 py-2 text-xs">
      <div className="mb-1 font-medium">
        Usually still to come: about {fmt(bucket.usualStillToCome)}
      </div>
      <p className="mb-1.5 text-muted-foreground">
        Standing orders and usual delivery days not in yet, at the 8-week
        average for this week&apos;s trade. Already counted against the
        budget, so only order on top of these if there is room left.
      </p>
      <ul className="space-y-0.5">
        {shown.map((r) => (
          <li key={r.supplier} className="flex justify-between gap-2">
            <span>
              {r.supplier}{" "}
              <span className="text-muted-foreground">{r.days.join(", ")}</span>
            </span>
            <span className="tabular-nums">~{fmt(r.amount)}</span>
          </li>
        ))}
        {rest.length > 0 && (
          <li className="flex justify-between gap-2 text-muted-foreground">
            <span>{rest.length} more</span>
            <span className="tabular-nums">~{fmt(restTotal)}</span>
          </li>
        )}
      </ul>
    </div>
  )
}

/** "Wed 21 Oct" from an AEST yyyy-mm-dd. */
function dayDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" })
}

/**
 * Suppliers whose invoices have stopped coming in this week: the days
 * delivered but not invoiced, at the usual for those days (overdue-gap.ts).
 */
function OverdueGapList({ bucket }: { bucket: BucketSpendData }) {
  return (
    <div className="rounded-md border border-amber-text/20 bg-amber-light px-3 py-2 text-xs text-amber-text">
      <div className="mb-1 font-medium">
        Overdue invoices: about {fmt(bucket.overdueGap)}
      </div>
      <p className="mb-1.5 text-amber-text/80">
        Delivered but not invoiced, because these suppliers&apos; invoices have
        stopped coming in. Counted at their usual for those days, so it is
        already off left to spend and in the pace. Chase the invoices (see
        Coverage).
      </p>
      <ul className="space-y-0.5">
        {bucket.overdueGapRows.map((r) => (
          <li key={r.supplier} className="flex justify-between gap-2">
            <span>
              {r.supplier} {gapDaysLabel(r.days)}{" "}
              {r.lastInvoiceDate && (
                <span className="text-amber-text/80">(last invoice {dayDate(r.lastInvoiceDate)})</span>
              )}
            </span>
            <span className="tabular-nums">~{fmt(r.amount)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function BucketCard({ bucket }: { bucket: BucketSpendData }) {
  const hasStillToCome = Math.round(bucket.usualStillToCome) >= 1
  const hasOverdue = Math.round(bucket.overdueGap) >= 1
  const remainPct =
    bucket.budget && bucket.budget > 0
      ? (bucket.leftToSpend ?? 0) / bucket.budget
      : null
  const projectedPct =
    bucket.budget && bucket.budget > 0
      ? bucket.projectedEndOfWeek / bucket.budget
      : null
  // Where the week's COGS % lands if spend keeps this pace, against the
  // sales forecast ("137% of budget" ⇒ 137% × target%).
  const projectedCogsPct =
    bucket.forecastRevenue && bucket.forecastRevenue > 0
      ? (bucket.projectedEndOfWeek / bucket.forecastRevenue) * 100
      : null
  // Same, but against the week's takings pace (tills, Uber and functions,
  // the wage % basis), the honest read when trade runs above/below forecast.
  const liveCogsPct =
    bucket.projectedRevenueExGst && bucket.projectedRevenueExGst > 0
      ? (bucket.projectedEndOfWeek / bucket.projectedRevenueExGst) * 100
      : null
  const revenuePaceOfForecast =
    bucket.projectedRevenueExGst != null &&
    bucket.forecastRevenue != null &&
    bucket.forecastRevenue > 0
      ? (bucket.projectedRevenueExGst / bucket.forecastRevenue) * 100
      : null

  const cogsTone = (pct: number | null): "green" | "amber" | "red" | undefined =>
    pct == null
      ? undefined
      : pct <= bucket.targetPct + 0.5
      ? "green"
      : pct <= bucket.targetPct + 2.5
      ? "amber"
      : "red"

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0">
        <div>
          <CardTitle className="text-base">{bucket.label}</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            Target {Number(bucket.targetPct).toFixed(0)}% · Forecast{" "}
            {fmt(bucket.forecastRevenue)}
          </p>
        </div>
        <PaceBadge status={bucket.paceStatus} />
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Tile
            className="col-span-2"
            label={hasStillToCome ? "Left to spend after the usual deliveries" : "Left to spend"}
            value={fmt(bucket.leftToSpend)}
            sub={
              bucket.leftToSpend == null
                ? "No forecast, so no budget"
                : (bucket.leftToSpend < 0
                    ? `${fmt(-bucket.leftToSpend)} over budget by Tuesday close`
                    : `${Math.round((remainPct ?? 0) * 100)}% of the budget still free to order, to Tuesday close`) +
                  (hasOverdue
                    ? `, counting about ${fmt(bucket.overdueGap)} of overdue invoices (${bucket.overdueGapRows
                        .map((r) => `${r.supplier} ${gapDaysLabel(r.days)}`)
                        .join(", ")})`
                    : "") +
                  (hasStillToCome
                    ? `, once about ${fmt(bucket.usualStillToCome)} of usual deliveries still to come have landed. Before them: ${
                        (bucket.leftBeforeStillToCome ?? 0) < 0
                          ? `${fmt(-(bucket.leftBeforeStillToCome ?? 0))} over`
                          : `${fmt(bucket.leftBeforeStillToCome)} left`
                      }.`
                    : ".")
            }
            valueTone={
              bucket.leftToSpend == null
                ? undefined
                : bucket.leftToSpend < 0
                ? "red"
                : remainPct != null && remainPct < 0.1
                ? "amber"
                : "green"
            }
          />
          <Tile
            label="Spent so far"
            value={fmt(bucket.estimatedSpentToDate)}
            sub={
              (bucket.estimatedUninvoiced > 0
                ? `${fmt(bucket.spentToDate)} invoiced (${bucket.invoiceCount}) plus about ${fmt(bucket.estimatedUninvoiced)} delivered but not invoiced yet`
                : bucket.stockNotes?.length
                ? `${fmt(bucket.spentToDate)} invoiced (${bucket.invoiceCount})`
                : `${bucket.invoiceCount} invoices`) +
              // Stock bought ahead, spread over the weeks it is used (bought-ahead.ts)
              (bucket.stockNotes?.length ? `. ${bucket.stockNotes.join(". ")}` : "")
            }
          />
          <Tile
            label="Usual still to come"
            value={fmt(bucket.usualStillToCome)}
            sub={
              bucket.stillToCome.length > 0
                ? "what normally still lands by Tuesday close, see below"
                : bucket.usualStillToCome > 0
                ? "rest of the week at this week's pace"
                : "nothing usually still to come"
            }
          />
          <Tile
            label="Budget"
            value={fmt(bucket.budget)}
            sub={`@ ${Number(bucket.targetPct).toFixed(0)}% of forecast`}
          />
          <Tile
            label="Pace projection"
            value={fmt(bucket.projectedEndOfWeek)}
            sub={
              projectedPct == null
                ? bucket.spendProjectionMethod === "usual"
                  ? hasOverdue
                    ? "spent so far, overdue invoices and the usual still to come"
                    : "spent so far plus the usual still to come"
                  : bucket.spendProjectionMethod === "weighted"
                  ? "weighted for remaining trading days"
                  : "@ current daily rate"
                : projectedCogsPct == null
                ? `${Math.round(projectedPct * 100)}% of budget`
                : `${Math.round(projectedPct * 100)}% of budget = ${projectedCogsPct.toFixed(1)}% COGS (target ${Number(bucket.targetPct).toFixed(0)}%)`
            }
            valueTone={
              projectedPct == null
                ? undefined
                : projectedPct > 1.05
                ? "red"
                : projectedPct > 0.95
                ? "amber"
                : "green"
            }
          />
        </div>

        {hasOverdue && <OverdueGapList bucket={bucket} />}

        {bucket.stillToCome.length > 0 && (
          <StillToComeList bucket={bucket} />
        )}

        {projectedCogsPct != null && (
          <div
            className={cn(
              "rounded-md border px-3 py-2 text-xs",
              cogsTone(liveCogsPct ?? projectedCogsPct) === "red"
                ? "border-red-text/20 bg-red-light text-red-text"
                : cogsTone(liveCogsPct ?? projectedCogsPct) === "amber"
                ? "border-amber-text/20 bg-amber-light text-amber-text"
                : "border-green-text/20 bg-green-light text-green-text"
            )}
          >
            <strong>Where COGS lands:</strong> with a usual rest of week the
            week finishes at ≈{projectedCogsPct.toFixed(1)}% of{" "}
            <em>forecast</em> revenue (target{" "}
            {Number(bucket.targetPct).toFixed(0)}%).
            {liveCogsPct != null && revenuePaceOfForecast != null && (
              <>
                {" "}
                Actual revenue is pacing at{" "}
                {Math.round(revenuePaceOfForecast)}% of forecast, so against{" "}
                <em>real</em> takings COGS lands at ≈
                <strong>{liveCogsPct.toFixed(1)}%</strong>.
              </>
            )}
          </div>
        )}

        <div>
          <div className="mb-2 flex items-baseline justify-between">
            <span className="text-xs font-medium text-muted-foreground">
              Live revenue: tills, Uber and functions (ex GST)
            </span>
            {bucket.lastRevenueDate && (
              <span className="text-[10px] text-muted-foreground">
                through {bucket.lastRevenueDate}
              </span>
            )}
          </div>
          {bucket.revenueToDateExGst == null ? (
            <p className="text-xs text-muted-foreground">
              No completed trading day reported yet this week.
            </p>
          ) : (
            <>
              <div className="mb-2 grid grid-cols-3 gap-3">
                <Tile
                  label="Takings so far"
                  value={fmt(bucket.revenueToDateExGst)}
                  sub={`${bucket.revenueDaysReported} of 7 days reported`}
                />
                <Tile
                  label="Full-week pace"
                  value={fmt(bucket.projectedRevenueExGst)}
                  sub={
                    (revenuePaceOfForecast == null
                      ? "no forecast to compare"
                      : `${Math.round(revenuePaceOfForecast)}% of ${fmt(bucket.forecastRevenue)} forecast`) +
                    (bucket.revenueProjectionMethod === "roster"
                      ? " · rest of week at the roster's forecast"
                      : bucket.revenueProjectionMethod === "forecast"
                      ? " · rest of week at forecast"
                      : bucket.revenueProjectionMethod === "usual"
                      ? " · rest of week at the 8-week average"
                      : bucket.revenueProjectionMethod === "weighted"
                      ? " · weekday-weighted"
                      : "")
                  }
                  valueTone={
                    revenuePaceOfForecast == null
                      ? undefined
                      : revenuePaceOfForecast >= 100
                      ? "green"
                      : revenuePaceOfForecast >= 90
                      ? "amber"
                      : "red"
                  }
                />
                <Tile
                  label="COGS on real takings"
                  value={
                    liveCogsPct == null ? "—" : `${liveCogsPct.toFixed(1)}%`
                  }
                  sub={`spend pace ÷ revenue pace · target ${Number(bucket.targetPct).toFixed(0)}%`}
                  valueTone={cogsTone(liveCogsPct)}
                />
              </div>
              <div className="overflow-x-auto rounded-md border border-border">
                <table className="w-full text-xs">
                  <thead className="bg-muted/30">
                    <tr className="text-left">
                      <th className="px-2 py-1.5 font-medium">Day</th>
                      <th className="px-2 py-1.5 text-right font-medium">
                        Takings
                      </th>
                      <th className="px-2 py-1.5 text-right font-medium">
                        Running total
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {bucket.revenueDaily.map((d) => (
                      <tr key={d.date} className="border-t border-border">
                        <td className="px-2 py-1.5">
                          {d.dayName}{" "}
                          <span className="text-muted-foreground">
                            {d.date.slice(5)}
                          </span>
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">
                          {d.reported ? (
                            fmt(d.amount)
                          ) : d.suspect && d.soFar != null ? (
                            <span className="text-amber-700" title="Looks incomplete, not counted in the pace">
                              {fmt(d.soFar)} looks incomplete
                            </span>
                          ) : d.soFar != null ? (
                            <span className="text-muted-foreground">
                              {fmt(d.soFar)} so far
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums text-muted-foreground">
                          {d.reported ? fmt(d.cumulative) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {bucket.revenueNotes.length > 0 && (
                <ul className="mt-2 space-y-1 text-[11px] text-amber-700">
                  {bucket.revenueNotes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              )}
              <p className="mt-1 text-[10px] text-muted-foreground">
                All revenue, the same takings as the wage %: the tills, Uber
                Eats and Xero function invoices. The days to come are the
                roster&apos;s forecast when Shifts sends it. Today&apos;s
                running figure is shown but not counted until the day closes.
              </p>
            </>
          )}
        </div>

        <div>
          <div className="mb-2 text-xs font-medium text-muted-foreground">
            Daily spend (cumulative, this week)
          </div>
          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={bucket.daily}
                margin={{ top: 6, right: 6, left: 6, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                <XAxis dataKey="dayName" tick={{ fontSize: 11 }} />
                <YAxis
                  tick={{ fontSize: 11 }}
                  tickFormatter={(v: number) => `$${(v / 1000).toFixed(0)}k`}
                />
                <Tooltip
                  formatter={(v, name) => {
                    const num = typeof v === "number" ? v : Number(v ?? 0)
                    return name === "amount"
                      ? [fmt(num), "Spent today"]
                      : [fmt(num), "Cumulative"]
                  }}
                />
                {bucket.budget != null && (
                  <ReferenceLine
                    y={bucket.budget}
                    stroke="#dc2626"
                    strokeDasharray="4 4"
                    label={{
                      value: `Cap ${fmt(bucket.budget)}`,
                      fontSize: 10,
                      fill: "#dc2626",
                      position: "right",
                    }}
                  />
                )}
                <Bar
                  dataKey="cumulative"
                  fill="#3b82f6"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div>
          <div className="mb-2 text-xs font-medium text-muted-foreground">
            This week by supplier
          </div>
          {bucket.suppliers.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No invoices yet this week.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full text-xs">
                <thead className="bg-muted/30">
                  <tr className="text-left">
                    <th className="px-2 py-1.5 font-medium">Supplier</th>
                    <th className="px-2 py-1.5 text-right font-medium">
                      This wk
                    </th>
                    <th className="px-2 py-1.5 text-right font-medium">
                      4-wk avg
                    </th>
                    <th className="px-2 py-1.5 text-right font-medium">
                      Δ
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {bucket.suppliers.map((s) => {
                    const delta =
                      s.fourWeekAvg == null
                        ? null
                        : s.amount - s.fourWeekAvg
                    return (
                      <tr key={s.supplier} className="border-t border-border">
                        <td className="px-2 py-1.5">{s.supplier}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">
                          {fmt(s.amount)}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums text-muted-foreground">
                          {fmt(s.fourWeekAvg)}
                        </td>
                        <td
                          className={cn(
                            "px-2 py-1.5 text-right tabular-nums",
                            delta == null
                              ? "text-muted-foreground"
                              : delta > 0
                              ? "text-red-text"
                              : "text-green-text"
                          )}
                        >
                          {delta == null
                            ? "—"
                            : delta > 0
                            ? `+${fmt(delta)}`
                            : fmt(delta)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

function Tile({
  label,
  value,
  sub,
  valueTone,
  className,
}: {
  label: string
  value: string
  sub?: string
  valueTone?: "green" | "amber" | "red"
  className?: string
}) {
  const toneCls =
    valueTone === "red"
      ? "text-red-text"
      : valueTone === "amber"
      ? "text-amber-text"
      : valueTone === "green"
      ? "text-green-text"
      : "text-foreground"
  return (
    <div className={cn("rounded-xl border-[1.5px] border-border bg-card p-4", className)}>
      <div className="font-serif text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        {label}
      </div>
      <div
        className={cn(
          "mt-1.5 font-serif text-2xl font-semibold tabular-nums",
          toneCls
        )}
      >
        {value}
      </div>
      {sub && (
        <div className="mt-1 text-[11px] text-muted-foreground">{sub}</div>
      )}
    </div>
  )
}

function CoveragePanel({
  rows,
}: {
  rows: CurrentWeekSpendSnapshot["coverage"]
}) {
  const problems = rows.filter(
    (r) => r.status === "overdue" || r.status === "missing"
  )
  const dueSoon = rows.filter((r) => r.status === "due-soon")
  const ok = rows.filter((r) => r.status === "ok")

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Supplier coverage</CardTitle>
        <p className="text-xs text-muted-foreground">
          Suppliers we expect to receive invoices from at accounts@. Items
          in red haven't invoiced for &gt; 2× their expected cadence, so chase
          them to add accounts@tarte.com.au to their billing list.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {problems.length > 0 && (
          <CoverageSection
            title={`Action needed (${problems.length})`}
            rows={problems}
            highlight
          />
        )}
        {dueSoon.length > 0 && (
          <CoverageSection
            title={`Due soon (${dueSoon.length})`}
            rows={dueSoon}
          />
        )}
        {ok.length > 0 && (
          <CoverageSection title={`Healthy (${ok.length})`} rows={ok} muted />
        )}
      </CardContent>
    </Card>
  )
}

function CoverageSection({
  title,
  rows,
  highlight,
  muted,
}: {
  title: string
  rows: CurrentWeekSpendSnapshot["coverage"]
  highlight?: boolean
  muted?: boolean
}) {
  return (
    <div>
      <div
        className={cn(
          "mb-1.5 font-serif text-xs font-semibold uppercase tracking-[0.14em]",
          highlight ? "text-red-text" : muted ? "text-muted-foreground" : ""
        )}
      >
        {title}
      </div>
      <div className="overflow-x-auto rounded-md border border-border">
        <table className="w-full text-xs">
          <thead className="bg-muted/30">
            <tr className="text-left">
              <th className="px-2 py-1.5 font-medium">Supplier</th>
              <th className="px-2 py-1.5 font-medium">Cat.</th>
              <th className="px-2 py-1.5 font-medium">Last seen</th>
              <th className="px-2 py-1.5 text-right font-medium">
                Days ago
              </th>
              <th className="px-2 py-1.5 text-right font-medium">
                Est. $/wk
              </th>
              <th className="px-2 py-1.5 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.canonicalName} className="border-t border-border">
                <td className="px-2 py-1.5">
                  <div className="font-medium">{r.canonicalName}</div>
                  {r.note && (
                    <div className="text-[10px] text-muted-foreground">
                      {r.note}
                    </div>
                  )}
                </td>
                <td className="px-2 py-1.5 text-muted-foreground">
                  {r.category}
                </td>
                <td className="px-2 py-1.5 text-muted-foreground">
                  {r.lastInvoiceDate ?? "never"}
                </td>
                <td className="px-2 py-1.5 text-right tabular-nums">
                  {r.daysSinceLast ?? "—"}
                </td>
                <td className="px-2 py-1.5 text-right tabular-nums text-muted-foreground">
                  {fmt(r.estimatedWeeklySpend)}
                </td>
                <td className="px-2 py-1.5">
                  <StatusPill status={r.status} critical={r.critical} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function StatusPill({
  status,
  critical,
}: {
  status: CurrentWeekSpendSnapshot["coverage"][number]["status"]
  critical: boolean
}) {
  const map: Record<typeof status, { label: string; cls: string }> = {
    ok: { label: "OK", cls: "border-green-text/30 bg-green-light text-green-text" },
    "due-soon": {
      label: "Due soon",
      cls: "border-amber-text/30 bg-amber-light text-amber-text",
    },
    overdue: {
      label: critical ? "OVERDUE" : "Overdue",
      cls: "border-red-text/30 bg-red-light text-red-text",
    },
    missing: {
      label: critical ? "MISSING" : "Not seen",
      cls: critical
        ? "border-red-text/30 bg-red-light text-red-text"
        : "border-input bg-muted/50 text-foreground",
    },
  }
  const { label, cls } = map[status]
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium",
        cls
      )}
    >
      {label}
    </span>
  )
}

function UnassignedPanel({
  rows,
  onAssigned,
}: {
  rows: CurrentWeekSpendSnapshot["unassigned"]
  onAssigned: () => void
}) {
  const [isPending, startTransition] = useTransition()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (rows.length === 0) return null

  const handleAssign = (id: string, venue: Venue) => {
    setBusyId(id)
    setError(null)
    startTransition(async () => {
      try {
        await assignInvoiceVenue({ invoiceId: id, venue })
        onAssigned()
      } catch {
        setError("Could not assign that invoice. Please try again.")
      } finally {
        setBusyId(null)
      }
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base text-amber-text">
          Unassigned invoices ({rows.length})
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          These invoices came through without a venue tag. Assign each one
          so it counts toward the right bucket. Genuinely shared invoices
          (like Breadtop) can be split across both venues with the Both
          button, 50/50 unless the supplier has its own ratio (Parallel
          Roasters coffee is 55 Burleigh, 45 Currumbin).
        </p>
      </CardHeader>
      <CardContent>
        {error && (
          <p className="mb-2 text-xs font-medium text-red-text">{error}</p>
        )}
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full text-xs">
            <thead className="bg-muted/30">
              <tr className="text-left">
                <th className="px-2 py-1.5 font-medium">Date</th>
                <th className="px-2 py-1.5 font-medium">Supplier</th>
                <th className="px-2 py-1.5 font-medium">Inv #</th>
                <th className="px-2 py-1.5 text-right font-medium">Total</th>
                <th className="px-2 py-1.5 font-medium">Assign to</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="px-2 py-1.5">{r.invoiceDate ?? "—"}</td>
                  <td className="px-2 py-1.5">{r.supplierName}</td>
                  <td className="px-2 py-1.5 text-muted-foreground">
                    {r.invoiceNumber ?? "—"}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums">
                    {fmt(r.total)}
                  </td>
                  <td className="px-2 py-1.5">
                    <div className="flex gap-1">
                      {(
                        ["BURLEIGH", "BEACH_HOUSE", "TEA_GARDEN", "BOTH"] as Venue[]
                      ).map((v) => (
                        <Button
                          key={v}
                          size="sm"
                          variant="outline"
                          disabled={isPending && busyId === r.id}
                          onClick={() => handleAssign(r.id, v)}
                        >
                          {v === "BURLEIGH"
                            ? "Bur"
                            : v === "BEACH_HOUSE"
                            ? "BH"
                            : v === "TEA_GARDEN"
                            ? "TG"
                            : `Both (${sharedSplitLabel(r.supplierName)})`}
                        </Button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  )
}

export function SpendDashboard({ data }: { data: CurrentWeekSpendSnapshot }) {
  // No router; rely on the Next.js page-level revalidate on re-load.
  const reload = () => {
    if (typeof window !== "undefined") window.location.reload()
  }

  return (
    <div className="space-y-6">
      <div className="rounded-md border border-border bg-muted/30 px-4 py-2 text-xs text-muted-foreground">
        Trading week <strong>{data.weekStartWed}</strong> → <strong>{data.weekEndTue}</strong>.{" "}
        Today is day {data.dayOfWeek} of 7 ({data.daysElapsedFull} full days
        elapsed). Projections are what is in so far plus a usual rest of
        week: takings at the forecast, deliveries at the last 8 weeks&apos;
        spend per dollar of takings, each spread by the weekday&apos;s typical
        share of the week, so one day is never multiplied up to seven.
      </div>

      <UnassignedPanel rows={data.unassigned} onAssigned={reload} />

      <div className="grid gap-4 md:grid-cols-2">
        {data.buckets.map((b) => (
          <BucketCard key={b.bucket} bucket={b} />
        ))}
      </div>

      <CoveragePanel rows={data.coverage} />
    </div>
  )
}
