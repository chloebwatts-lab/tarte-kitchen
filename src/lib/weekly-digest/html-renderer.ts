/**
 * HTML email renderer for the Friday weekly digest.
 *
 * Pure rendering, no Anthropic calls in here. Takes the aggregator
 * snapshot plus Claude's narrative bits and produces a self-contained
 * HTML string + matching plain-text fallback.
 *
 * Email-safe constraints:
 *   - Inline styles only (most clients strip <style>)
 *   - Tables for layout (Outlook + Gmail-mobile still struggle with flex)
 *   - 600px max content width
 *   - System fonts, no web fonts
 *   - No emoji, colour + typography express status
 */

import type { WeeklyDigestSnapshot } from "./aggregator"
import { BRAND, FONT_BODY, FONT_DISPLAY, esc as escapeHtml } from "@/lib/email/brand"

export interface DigestNarrative {
  /// 1-2 sentence headline, lead-with-action.
  headline: string
  /// Short prose under each section header (1-2 sentences). Keys must
  /// match the section ids below.
  sectionNotes: {
    sales?: string
    wages?: string
    cogs?: string
    wastage?: string
    prices?: string
    topSellers?: string
    reviews?: string
    operations?: string
    commitments?: string
    maintenance?: string
  }
  /// 3-6 concrete action bullets, ranked by impact.
  actionItems: string[]
}

// ─── Design tokens ─────────────────────────────────────────────────
// Mapped onto the shared brand palette (src/lib/email/brand.ts) so the
// digest reads as one family with the other owner emails.
const C = {
  bg: BRAND.bg,
  card: BRAND.card,
  border: BRAND.line,
  borderSoft: "#f1efeb",
  ink: BRAND.ink,
  inkSoft: BRAND.inkSoft,
  inkMute: BRAND.inkMute,
  accent: BRAND.sageDeep,
  accentSoft: BRAND.sageSoft,
  red: BRAND.redDeep,
  redSoft: BRAND.redSoft,
  amber: BRAND.goldDeep,
  amberSoft: BRAND.goldSoft,
  green: BRAND.done,
  greenSoft: BRAND.doneSoft,
}

function fmtMoney(n: number | null | undefined, opts?: { signed?: boolean }) {
  if (n == null || Number.isNaN(n)) return "—"
  // half away from zero like the Sunday email, so -$4,319.50 reads -$4,320 in both
  const r = Math.sign(n) * Math.round(Math.abs(n)) || 0
  // "-$300", never "$-300" (the live-spend headline is often negative)
  const sign = r < 0 ? "-" : opts?.signed && r > 0 ? "+" : ""
  return `${sign}$${Math.abs(r).toLocaleString("en-AU")}`
}

function fmtMoneyFine(n: number | null | undefined) {
  if (n == null || Number.isNaN(n)) return "—"
  return `$${n.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

// Alert prices are per purchase unit (per g / ml / piece). Per g and per ml
// read as fractions of a cent ("$0.0176/g"), so show them per kg and per
// litre, the way suppliers quote them (Chloe, 13 Nov 2026).
function fmtUnitPrice(n: number | null | undefined, unit: string) {
  if (n == null || Number.isNaN(n)) return "—"
  const u = unit.trim().toLowerCase()
  // Litres print as "L": a lowercase "/l" reads like "/1".
  const [value, label] =
    u === "g" ? [n * 1000, "kg"] : u === "ml" ? [n * 1000, "L"] : u === "l" ? [n, "L"] : [n, unit]
  const dp = Math.abs(value) < 0.1 ? 4 : 2
  return `$${value.toLocaleString("en-AU", { minimumFractionDigits: dp, maximumFractionDigits: dp })}/${label}`
}

function fmtImpact(n: number | null | undefined) {
  if (n == null || Number.isNaN(n)) return "—"
  const sign = n > 0 ? "+" : n < 0 ? "-" : ""
  return `${sign}$${Math.abs(n).toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/wk`
}

function fmtPct(n: number | null | undefined, opts?: { signed?: boolean; decimals?: number }) {
  if (n == null || Number.isNaN(n)) return "—"
  const d = opts?.decimals ?? 1
  const sign = opts?.signed && n > 0 ? "+" : ""
  return `${sign}${n.toFixed(d)}%`
}

function statusTone(status: "ok" | "amber" | "red" | "no-target"): {
  bg: string
  ink: string
  label: string
} {
  switch (status) {
    case "ok":
      return { bg: C.greenSoft, ink: C.green, label: "On target" }
    case "amber":
      return { bg: C.amberSoft, ink: C.amber, label: "Close" }
    case "red":
      return { bg: C.redSoft, ink: C.red, label: "Off target" }
    default:
      return { bg: BRAND.charcoalSoft, ink: C.inkMute, label: "No target" }
  }
}

// ─── Section renderers ─────────────────────────────────────────────

function header(snapshot: WeeklyDigestSnapshot, narrative: DigestNarrative) {
  const range = `${formatDateRange(snapshot.weekStart, snapshot.weekEnd)}`
  return `
    <tr>
      <td style="padding:8px 28px 18px 28px;">
        <div style="font-family:${FONT_BODY};font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:${BRAND.sageDeep};font-weight:700;">Tarte Kitchen &middot; Weekly digest</div>
        <div style="margin-top:6px;font-family:${FONT_DISPLAY};font-size:28px;line-height:1.15;color:${BRAND.charcoal};font-weight:600;letter-spacing:-0.01em;">${escapeHtml(range)}</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:14px;background:${C.accentSoft};border-radius:10px;border-left:4px solid ${BRAND.sage};">
          <tr><td style="padding:12px 14px;font-family:${FONT_BODY};font-size:15px;line-height:1.5;color:${C.ink};">${escapeHtml(narrative.headline)}</td></tr>
        </table>
      </td>
    </tr>`
}

function snapshotTiles(snapshot: WeeklyDigestSnapshot) {
  const sales = snapshot.sales
  const tiles = [
    {
      label: "Sales (ex GST)",
      value: fmtMoney(sales.totalThisWeek),
      sub: sales.wowChangePct != null ? `${fmtPct(sales.wowChangePct, { signed: true })} vs last week` : "no comparison",
      tone: sales.wowChangePct != null && sales.wowChangePct < -5 ? "red" : sales.wowChangePct != null && sales.wowChangePct > 0 ? "green" : "neutral",
    },
    {
      label: "Labour total",
      value: fmtMoney(snapshot.labour.perVenue.reduce((s, v) => s + (v.grossWages || 0), 0)),
      sub: avgLabourPct(snapshot) != null ? `${fmtPct(avgLabourPct(snapshot))} avg` : "—",
      tone: "neutral",
    },
    {
      label: "COGS avg",
      value: avgCogsPct(snapshot) != null ? fmtPct(avgCogsPct(snapshot)) : "—",
      sub: snapshot.cogs.weekStartWed ? `wk ${snapshot.cogs.weekStartWed.slice(5)}` : "no data",
      tone: "neutral",
    },
    {
      label: "Wastage",
      value: fmtMoney(snapshot.wastage.totalDollarsThisWeek),
      sub:
        snapshot.wastage.wowChangePct != null
          ? `${fmtPct(snapshot.wastage.wowChangePct, { signed: true })} vs last`
          : "no comparison",
      tone:
        snapshot.wastage.wowChangePct != null && snapshot.wastage.wowChangePct > 10
          ? "red"
          : snapshot.wastage.wowChangePct != null && snapshot.wastage.wowChangePct < -10
            ? "green"
            : "neutral",
    },
    {
      label: "Reviews",
      value: String(snapshot.reviews.totalCount),
      sub:
        snapshot.reviews.averageRating != null
          ? `${snapshot.reviews.averageRating.toFixed(1)}★ avg`
          : "no new reviews",
      tone: "neutral",
    },
  ]

  const toneStyle = (t: string) =>
    t === "green"
      ? `color:${C.green};`
      : t === "red"
        ? `color:${C.red};`
        : `color:${C.inkSoft};`

  return `
    <tr>
      <td style="padding:0 18px;">
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="border-collapse:separate;border-spacing:10px 0;">
          <tr>
            ${tiles
              .map(
                (t) => `
                <td style="background:${C.card};border:1px solid ${C.border};border-radius:14px;padding:14px 12px;vertical-align:top;width:20%;">
                  <div style="font-size:10px;letter-spacing:0.12em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">${escapeHtml(t.label)}</div>
                  <div style="margin-top:6px;font-family:${FONT_DISPLAY};font-size:20px;line-height:1.1;color:${BRAND.charcoal};font-weight:600;">${escapeHtml(t.value)}</div>
                  <div style="margin-top:4px;font-size:11px;${toneStyle(t.tone)}">${escapeHtml(t.sub)}</div>
                </td>`
              )
              .join("")}
          </tr>
        </table>
      </td>
    </tr>
    <tr><td style="height:18px;"></td></tr>`
}

function sectionHeader(title: string, subtitle?: string) {
  return `
    <div style="padding:0 28px;margin-top:8px;">
      <div style="font-family:${FONT_DISPLAY};font-size:18px;line-height:1.2;color:${BRAND.charcoal};font-weight:600;letter-spacing:-0.01em;">${escapeHtml(title)}</div>
      ${subtitle ? `<div style="margin-top:4px;font-size:13px;color:${C.inkSoft};line-height:1.5;">${escapeHtml(subtitle)}</div>` : ""}
    </div>`
}

function salesSection(snapshot: WeeklyDigestSnapshot, narrative: DigestNarrative) {
  const rows = snapshot.sales.perVenue
    .map((v) => {
      const wow = v.wowPct
      const wowColor = wow == null ? C.inkMute : wow < -5 ? C.red : wow > 0 ? C.green : C.inkSoft
      const wowBg = wow == null ? "transparent" : wow < -5 ? C.redSoft : wow > 0 ? C.greenSoft : "transparent"
      return `
        <tr>
          <td style="padding:10px 14px;border-bottom:1px solid ${C.borderSoft};font-size:14px;color:${C.ink};">${escapeHtml(v.venue)}</td>
          <td style="padding:10px 14px;border-bottom:1px solid ${C.borderSoft};font-size:14px;color:${C.ink};text-align:right;font-variant-numeric:tabular-nums;">${fmtMoney(v.thisWeek)}</td>
          <td style="padding:10px 14px;border-bottom:1px solid ${C.borderSoft};font-size:14px;color:${C.inkSoft};text-align:right;font-variant-numeric:tabular-nums;">${fmtMoney(v.lastWeek)}</td>
          <td style="padding:10px 14px;border-bottom:1px solid ${C.borderSoft};text-align:right;">
            <span style="display:inline-block;padding:2px 8px;background:${wowBg};color:${wowColor};border-radius:999px;font-size:13px;font-weight:600;font-variant-numeric:tabular-nums;">${wow == null ? "—" : fmtPct(wow, { signed: true })}</span>
          </td>
        </tr>`
    })
    .join("")

  return `
    ${sectionHeader("Sales movement", narrative.sectionNotes.sales)}
    <div style="padding:14px 18px 4px;">
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background:${C.card};border:1px solid ${C.border};border-radius:14px;border-collapse:collapse;overflow:hidden;">
        <thead>
          <tr style="background:${C.borderSoft};">
            <th style="padding:9px 14px;text-align:left;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Venue</th>
            <th style="padding:9px 14px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">This week</th>
            <th style="padding:9px 14px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Last week</th>
            <th style="padding:9px 14px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">WoW</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`
}

function wagesSection(snapshot: WeeklyDigestSnapshot, narrative: DigestNarrative) {
  const provisional = snapshot.labour.source === "payrun"
  const payweek = snapshot.labour.source === "payweek"
  const notes = snapshot.labour.notes ?? []
  const noteLines = notes
    .map((n) => `
    <div style="padding:4px 28px 0;color:${C.inkSoft};font-size:12px;">${escapeHtml(n)}</div>`)
    .join("")
  if (snapshot.labour.perVenue.every((v) => v.departmentGroups.length === 0 && !v.provisional)) {
    const why = notes.length ? notes.join(" ") : "No posted Xero pay run was found for it."
    return `${sectionHeader("Wages vs target", narrative.sectionNotes.wages)}
      <div style="padding:8px 28px 0;color:${C.inkMute};font-size:13px;">No labour figures for this week yet. ${escapeHtml(why)}</div>`
  }

  const venueBlocks = snapshot.labour.perVenue
    .filter((v) => v.departmentGroups.length > 0 || v.provisional)
    .map((v) => {
      const groupRows = v.departmentGroups
        .map((g) => {
          const tone = statusTone(g.status)
          // No target: the pill already says so, the cell stays blank.
          const targetCell = g.target
            ? `${g.target.min.toFixed(2)}–${g.target.max.toFixed(2)}%`
            : ""
          return `
            <tr>
              <td style="padding:8px 14px;border-bottom:1px solid ${C.borderSoft};font-size:13px;color:${C.ink};">${escapeHtml(g.label)}</td>
              <td style="padding:8px 14px;border-bottom:1px solid ${C.borderSoft};font-size:13px;color:${C.ink};text-align:right;font-variant-numeric:tabular-nums;">${fmtMoney(g.dollars)}</td>
              <td style="padding:8px 14px;border-bottom:1px solid ${C.borderSoft};font-size:13px;color:${C.ink};text-align:right;font-variant-numeric:tabular-nums;font-weight:600;">${g.pct != null ? fmtPct(g.pct, { decimals: 2 }) : "n/a"}</td>
              <td style="padding:8px 14px;border-bottom:1px solid ${C.borderSoft};font-size:12px;color:${C.inkSoft};text-align:right;">${escapeHtml(targetCell)}</td>
              <td style="padding:8px 14px;border-bottom:1px solid ${C.borderSoft};text-align:right;">
                <span style="display:inline-block;padding:2px 8px;background:${tone.bg};color:${tone.ink};border-radius:999px;font-size:11px;font-weight:600;letter-spacing:0.02em;">${escapeHtml(tone.label)}</span>
              </td>
            </tr>`
        })
        .join("")
      // Her headline sits beside ours whenever the standing cross-venue
      // adjustment moves it, so the email reads against her report.
      const louise =
        v.reportedPct != null && v.overallPct != null && Math.abs(v.reportedPct - v.overallPct) >= 0.005
          ? ` · Louise's report ${fmtPct(v.reportedPct, { decimals: 2 })}`
          : ""
      const draft = v.fromDraft ? " · from the draft pay run, not posted yet" : ""
      const overall = payweek
        ? v.overallPct != null
          ? `Total ${fmtPct(v.overallPct, { decimals: 2 })}${v.exAdminPct != null ? ` · ex admin ${fmtPct(v.exAdminPct, { decimals: 2 })}` : ""}${v.exAdminLeavePct != null ? ` · ex admin and leave ${fmtPct(v.exAdminLeavePct, { decimals: 2 })}` : ""} · ${fmtMoney(v.grossWages)} wages on ${fmtMoney(v.revenueExGst ?? 0)} revenue${draft}`
          : `${fmtMoney(v.grossWages)} wages, no revenue on file for the week yet${draft}`
        : v.provisional
        ? v.overallPct != null
          ? `Provisional ${fmtPct(v.overallPct, { decimals: 2 })} · ${fmtMoney(v.grossWages)} posted pay run incl super on ${fmtMoney(v.revenueExGst ?? 0)} POS, Uber Eats and Xero event revenue`
          : `${fmtMoney(v.grossWages)} posted pay run incl super, no revenue on file for the week yet`
        : v.overallPct != null
          ? `Overall ${fmtPct(v.overallPct, { decimals: 2 })}${v.exAdminPct != null ? ` · ex admin ${fmtPct(v.exAdminPct, { decimals: 2 })}` : ""}${louise} · ${fmtMoney(v.grossWages)} wages on ${fmtMoney(v.revenueExGst ?? 0)} revenue`
          : "—"
      return `
        <div style="margin:0 18px 12px;">
          <div style="background:${C.card};border:1px solid ${C.border};border-radius:14px;overflow:hidden;">
            <div style="padding:10px 14px;background:${C.borderSoft};">
              <span style="font-size:13px;font-weight:600;color:${C.ink};">${escapeHtml(v.venue)}</span>
              <span style="margin-left:8px;font-size:12px;color:${C.inkSoft};">${escapeHtml(overall)}</span>
            </div>
            <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="border-collapse:collapse;">
              ${groupRows}
            </table>
          </div>
        </div>`
    })
    .join("")

  return `
    ${sectionHeader("Wages vs target", narrative.sectionNotes.wages)}
    <div style="height:14px;"></div>
    ${venueBlocks}${noteLines}${
      payweek
        ? `
    <div style="padding:4px 28px 0;color:${C.inkMute};font-size:11px;font-style:italic;">From the Xero pay runs, gross pay plus super, the same figures as the Thursday venue cards: hourly staff at the venue that pays them in their Shifts home department, salaries placed by the days worked, Tea Garden hours carved out. Ex admin and leave also takes out the payslips' own leave, TOIL and backpay lines. Revenue is POS plus Uber Eats plus Xero event invoices, ex GST.</div>`
        : provisional
        ? `
    <div style="padding:4px 28px 0;color:${C.inkMute};font-size:11px;font-style:italic;">Provisional: these are the posted Xero pay runs per company (Tarte Bakery pays Burleigh, Tarte Currumbin pays Beach House and Tea Garden) on POS, Uber Eats and Xero event revenue, before salaries are placed by the days worked, admin is split out and departments are coded.</div>`
        : `
    <div style="padding:4px 28px 0;color:${C.inkMute};font-size:11px;font-style:italic;">Beach House Pastry % is measured against Beach House revenue plus 50% of Tea Garden revenue, since that pastry team also bakes for Tea Garden.</div>`
    }${
      snapshot.labour.perVenue.some((v) => v.recoded)
        ? `
    <div style="padding:4px 28px 0;color:${C.inkMute};font-size:11px;font-style:italic;">Department splits are rebuilt from Deputy worked areas (juice bar counts as FOH); venue totals are the bookkeeper's, adjusted for the standing cross-venue salary allocation.</div>`
        : ""
    }`
}

function cogsSection(snapshot: WeeklyDigestSnapshot, narrative: DigestNarrative) {
  const rows = snapshot.cogs.perVenue
    .map((v) => {
      const delta = v.delta
      const tone = delta == null ? "—" : delta > 1 ? "red" : delta > 0 ? "amber" : "green"
      const toneColor = tone === "red" ? C.red : tone === "amber" ? C.amber : tone === "green" ? C.green : C.inkMute
      const toneBg = tone === "red" ? C.redSoft : tone === "amber" ? C.amberSoft : tone === "green" ? C.greenSoft : "transparent"
      const noteRow = v.note
        ? `<tr><td colspan="6" style="padding:0 14px 10px;border-bottom:1px solid ${C.borderSoft};font-size:12px;color:${C.inkMute};font-style:italic;">${escapeHtml(v.note)}</td></tr>`
        : ""
      return `
        <tr>
          <td style="padding:10px 14px;${v.note ? "" : `border-bottom:1px solid ${C.borderSoft};`}font-size:14px;color:${C.ink};">${escapeHtml(v.venue)}</td>
          <td style="padding:10px 14px;${v.note ? "" : `border-bottom:1px solid ${C.borderSoft};`}font-size:14px;color:${C.ink};text-align:right;font-variant-numeric:tabular-nums;">${v.cogsPct != null ? fmtPct(v.cogsPct, { decimals: 2 }) : "—"}</td>
          <td style="padding:10px 14px;${v.note ? "" : `border-bottom:1px solid ${C.borderSoft};`}font-size:13px;color:${C.inkSoft};text-align:right;font-variant-numeric:tabular-nums;">${v.targetPct != null ? fmtPct(v.targetPct, { decimals: 2 }) : "—"}</td>
          <td style="padding:10px 14px;${v.note ? "" : `border-bottom:1px solid ${C.borderSoft};`}text-align:right;">
            ${delta == null ? `<span style="color:${C.inkMute};">—</span>` : `<span style="display:inline-block;padding:2px 8px;background:${toneBg};color:${toneColor};border-radius:999px;font-size:13px;font-weight:600;font-variant-numeric:tabular-nums;">${fmtPct(delta, { signed: true, decimals: 2 })}</span>`}
          </td>
          <td style="padding:10px 14px;${v.note ? "" : `border-bottom:1px solid ${C.borderSoft};`}font-size:13px;color:${C.inkSoft};text-align:right;font-variant-numeric:tabular-nums;">${v.nonFoodFoh != null ? fmtMoney(v.nonFoodFoh) : "—"}</td>
          <td style="padding:10px 14px;${v.note ? "" : `border-bottom:1px solid ${C.borderSoft};`}font-size:12px;color:${C.inkSoft};text-align:right;">${v.biggestCategory ? `${escapeHtml(v.biggestCategory.name)} ${fmtMoney(v.biggestCategory.dollars)}` : "—"}</td>
        </tr>${noteRow}`
    })
    .join("")

  return `
    ${sectionHeader("COGS", narrative.sectionNotes.cogs)}
    <div style="padding:14px 18px 4px;">
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background:${C.card};border:1px solid ${C.border};border-radius:14px;border-collapse:collapse;overflow:hidden;">
        <thead>
          <tr style="background:${C.borderSoft};">
            <th style="padding:9px 14px;text-align:left;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Venue</th>
            <th style="padding:9px 14px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">COGS %</th>
            <th style="padding:9px 14px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Target</th>
            <th style="padding:9px 14px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">vs target</th>
            <th style="padding:9px 14px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Non-food (FOH)</th>
            <th style="padding:9px 14px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Biggest category</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`
}

function spendPacingSection(snapshot: WeeklyDigestSnapshot, narrative: DigestNarrative) {
  const sp = snapshot.spendPacing
  const paceLabel: Record<typeof sp.buckets[number]["paceStatus"], { label: string; bg: string; fg: string }> = {
    "on-track": { label: "On track", bg: C.greenSoft, fg: C.green },
    watch: { label: "Watch", bg: C.amberSoft, fg: C.amber },
    over: { label: "Over budget pace", bg: C.redSoft, fg: C.red },
    "no-forecast": { label: "No forecast", bg: C.borderSoft, fg: C.inkMute },
  }
  const bucketRows = sp.buckets
    .map((b) => {
      const p = paceLabel[b.paceStatus]
      const remainingPctOfBudget =
        b.budget && b.budget > 0 && b.remaining != null
          ? (b.remaining / b.budget) * 100
          : null
      return `
        <tr>
          <td style="padding:10px 14px;border-bottom:1px solid ${C.borderSoft};font-size:14px;color:${C.ink};font-weight:600;">${escapeHtml(b.label)}</td>
          <td style="padding:10px 14px;border-bottom:1px solid ${C.borderSoft};font-size:13px;color:${C.inkSoft};text-align:right;font-variant-numeric:tabular-nums;">${fmtMoney(b.forecastRevenue)}</td>
          <td style="padding:10px 14px;border-bottom:1px solid ${C.borderSoft};font-size:13px;color:${C.inkSoft};text-align:right;font-variant-numeric:tabular-nums;">${fmtMoney(b.budget)}<div style="font-size:11px;color:${C.inkMute};">@ ${b.targetPct.toFixed(0)}%</div></td>
          <td style="padding:10px 14px;border-bottom:1px solid ${C.borderSoft};font-size:14px;color:${C.ink};text-align:right;font-variant-numeric:tabular-nums;font-weight:600;">${fmtMoney(b.estimatedSpentToDate)}${b.estimatedUninvoiced > 0 ? `<div style="font-size:11px;color:${C.inkMute};">${fmtMoney(b.spentToDate)} invoiced + ${fmtMoney(b.estimatedUninvoiced)} not yet invoiced</div>` : b.stockNotes?.length ? `<div style="font-size:11px;color:${C.inkMute};">${fmtMoney(b.spentToDate)} invoiced</div>` : ""}${(b.stockNotes ?? []).map((n) => `<div style="font-size:11px;color:${C.inkMute};">${escapeHtml(n)}</div>`).join("")}${b.overdueGap >= 1 ? `<div style="font-size:11px;color:${C.amber};">+ about ${fmtMoney(b.overdueGap)} overdue invoices${b.overdueGapLabel ? ` (${escapeHtml(b.overdueGapLabel)})` : ""}</div>` : ""}</td>
          <td style="padding:10px 14px;border-bottom:1px solid ${C.borderSoft};font-size:14px;color:${C.ink};text-align:right;font-variant-numeric:tabular-nums;">${fmtMoney(b.remaining)}${b.remaining != null && b.usualStillToCome >= 1 ? `<div style="font-size:11px;color:${C.inkMute};">after about ${fmtMoney(b.usualStillToCome)} of usual deliveries still to come${b.remainingBeforeStillToCome != null ? `, ${fmtMoney(b.remainingBeforeStillToCome)} before them` : ""}</div>` : remainingPctOfBudget != null ? `<div style="font-size:11px;color:${C.inkMute};">${remainingPctOfBudget.toFixed(0)}% of cap</div>` : ""}</td>
          <td style="padding:10px 14px;border-bottom:1px solid ${C.borderSoft};text-align:right;">
            <div style="font-size:14px;color:${C.ink};font-variant-numeric:tabular-nums;font-weight:600;">${fmtMoney(b.projectedEndOfWeek)}</div>
            <div style="display:inline-block;margin-top:2px;padding:2px 8px;background:${p.bg};color:${p.fg};border-radius:999px;font-size:11px;font-weight:600;">${p.label}</div>
          </td>
        </tr>`
    })
    .join("")

  const problemRows = sp.coverageProblems
    .slice(0, 10)
    .map(
      (c) => `
        <tr>
          <td style="padding:7px 14px;border-bottom:1px solid ${C.borderSoft};font-size:13px;color:${C.ink};">${escapeHtml(c.canonicalName)}</td>
          <td style="padding:7px 14px;border-bottom:1px solid ${C.borderSoft};font-size:12px;color:${C.inkSoft};">${c.daysSinceLast == null ? "never received" : `${c.daysSinceLast}d ago (expected every ${c.expectedIntervalDays}d)`}</td>
          <td style="padding:7px 14px;border-bottom:1px solid ${C.borderSoft};font-size:11px;color:${C.inkMute};">${escapeHtml(c.note ?? "")}</td>
        </tr>`
    )
    .join("")

  return `
    ${sectionHeader(
      `Live spend, week in progress (day ${sp.dayOfWeek} of 7)`,
      narrative.sectionNotes.cogs ? undefined : "Pacing on this week's invoice spend vs forecasted revenue × COGS target."
    )}
    <div style="padding:14px 18px 4px;">
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background:${C.card};border:1px solid ${C.border};border-radius:14px;border-collapse:collapse;overflow:hidden;">
        <thead>
          <tr style="background:${C.borderSoft};">
            <th style="padding:9px 14px;text-align:left;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Bucket</th>
            <th style="padding:9px 14px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Forecast rev</th>
            <th style="padding:9px 14px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Budget</th>
            <th style="padding:9px 14px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Spent to date</th>
            <th style="padding:9px 14px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Remaining</th>
            <th style="padding:9px 14px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Pace to end</th>
          </tr>
        </thead>
        <tbody>${bucketRows}</tbody>
      </table>
      ${
        sp.coverageProblems.length > 0
          ? `
        <div style="margin-top:14px;background:${C.redSoft};border:1px solid ${C.red};border-radius:14px;padding:10px 14px;">
          <div style="font-size:12px;color:${C.red};font-weight:700;text-transform:uppercase;letter-spacing:0.06em;margin-bottom:6px;">Coverage gaps (${sp.coverageProblems.length})</div>
          <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="border-collapse:collapse;">
            ${problemRows}
          </table>
          <div style="margin-top:6px;font-size:11px;color:${C.inkSoft};">These suppliers aren't sending invoices to accounts@. Spend tracker has padded estimated $ into the pacing above where 4-wk avg data exists.</div>
        </div>`
          : ""
      }
    </div>`
}

function wastageSection(snapshot: WeeklyDigestSnapshot, narrative: DigestNarrative) {
  const topItemRows = snapshot.wastage.topItems
    .slice(0, 8)
    .map(
      (w) => `
        <tr>
          <td style="padding:8px 14px;border-bottom:1px solid ${C.borderSoft};font-size:13px;color:${C.ink};">${escapeHtml(w.name)}</td>
          <td style="padding:8px 14px;border-bottom:1px solid ${C.borderSoft};font-size:12px;color:${C.inkSoft};">${escapeHtml(w.venue)}</td>
          <td style="padding:8px 14px;border-bottom:1px solid ${C.borderSoft};font-size:13px;color:${C.ink};text-align:right;font-variant-numeric:tabular-nums;">${fmtMoneyFine(w.totalDollars)}</td>
          <td style="padding:8px 14px;border-bottom:1px solid ${C.borderSoft};font-size:13px;color:${C.inkSoft};text-align:right;font-variant-numeric:tabular-nums;">${w.occurrences}×</td>
          <td style="padding:8px 14px;border-bottom:1px solid ${C.borderSoft};font-size:12px;color:${C.inkMute};">${w.reason ? escapeHtml(w.reason.replace(/_/g, " ").toLowerCase()) : "—"}</td>
        </tr>`
    )
    .join("")

  const offenders =
    snapshot.wastage.recurringOffenders.length > 0
      ? `<div style="margin:12px 18px 0;padding:12px 14px;background:${C.amberSoft};border-radius:10px;border:1px solid ${C.amber}33;">
          <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.amber};font-weight:600;">Recurring offenders</div>
          <div style="margin-top:6px;font-size:13px;color:${C.ink};line-height:1.5;">
            ${snapshot.wastage.recurringOffenders.map((o) => `<strong>${escapeHtml(o.name)}</strong>: ${o.daysSeen} days · ${o.venues.map(escapeHtml).join(", ")}`).join("<br/>")}
          </div>
        </div>`
      : ""

  return `
    ${sectionHeader("Wastage", narrative.sectionNotes.wastage)}
    <div style="padding:14px 18px 0;">
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background:${C.card};border:1px solid ${C.border};border-radius:14px;border-collapse:collapse;overflow:hidden;">
        <thead>
          <tr style="background:${C.borderSoft};">
            <th style="padding:9px 14px;text-align:left;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Item</th>
            <th style="padding:9px 14px;text-align:left;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Venue</th>
            <th style="padding:9px 14px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Total $</th>
            <th style="padding:9px 14px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Count</th>
            <th style="padding:9px 14px;text-align:left;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Reason</th>
          </tr>
        </thead>
        <tbody>${topItemRows || `<tr><td colspan="5" style="padding:14px;color:${C.inkMute};font-size:13px;">No wastage logged this week.</td></tr>`}</tbody>
      </table>
    </div>
    ${offenders}`
}

function operationsSection(snapshot: WeeklyDigestSnapshot, narrative: DigestNarrative) {
  const venueRows = snapshot.operations.perVenue
    .map((v) => {
      const breachCount = v.tempBreaches.length
      const breachColor = breachCount === 0 ? C.green : C.red
      const overdueColor = v.overdueAlerts === 0 ? C.green : C.amber
      return `
        <tr>
          <td style="padding:8px 14px;border-bottom:1px solid ${C.borderSoft};font-size:13px;color:${C.ink};">${escapeHtml(v.venue)}</td>
          <td style="padding:8px 14px;border-bottom:1px solid ${C.borderSoft};font-size:13px;color:${C.ink};text-align:right;font-variant-numeric:tabular-nums;">${v.runsCompleted}</td>
          <td style="padding:8px 14px;border-bottom:1px solid ${C.borderSoft};font-size:13px;color:${overdueColor};text-align:right;font-variant-numeric:tabular-nums;font-weight:${v.overdueAlerts === 0 ? 400 : 600};">${v.overdueAlerts}</td>
          <td style="padding:8px 14px;border-bottom:1px solid ${C.borderSoft};font-size:13px;color:${C.ink};text-align:right;font-variant-numeric:tabular-nums;">${v.tempReadings}</td>
          <td style="padding:8px 14px;border-bottom:1px solid ${C.borderSoft};font-size:13px;color:${breachColor};text-align:right;font-variant-numeric:tabular-nums;font-weight:${breachCount === 0 ? 400 : 600};">${breachCount}</td>
        </tr>`
    })
    .join("")

  const allTempBreaches = snapshot.operations.perVenue.flatMap((v) =>
    v.tempBreaches.map((b) => ({ ...b, venue: v.venue }))
  )

  const tempBreachList =
    allTempBreaches.length > 0
      ? `<div style="margin:12px 18px 0;padding:12px 14px;background:${C.redSoft};border-radius:10px;border:1px solid ${C.red}33;">
          <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.red};font-weight:600;">Temp breaches</div>
          <div style="margin-top:6px;font-size:13px;color:${C.ink};line-height:1.5;">
            ${allTempBreaches
              .slice(0, 8)
              .map(
                (b) =>
                  `<strong>${escapeHtml(b.venue)}</strong>: ${escapeHtml(b.label)} (${escapeHtml(b.template)}): <strong>${b.tempCelsius.toFixed(1)}°C</strong> · ${b.hotCheck ? "hot ≥60°C required" : "cold ≤5°C required"} · ${escapeHtml(b.runDate)}`
              )
              .join("<br/>")}
            ${allTempBreaches.length > 8 ? `<br/><span style="color:${C.inkMute};">+ ${allTempBreaches.length - 8} more</span>` : ""}
          </div>
        </div>`
      : ""

  const coolingBreachList =
    snapshot.operations.cooling.breaches.length > 0
      ? `<div style="margin:12px 18px 0;padding:12px 14px;background:${C.redSoft};border-radius:10px;border:1px solid ${C.red}33;">
          <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.red};font-weight:600;">Cooling-log breaches (FSANZ 3.2.2A)</div>
          <div style="margin-top:6px;font-size:13px;color:${C.ink};line-height:1.5;">
            ${snapshot.operations.cooling.breaches
              .slice(0, 6)
              .map(
                (c) =>
                  `<strong>${escapeHtml(c.venue)}</strong>: ${escapeHtml(c.itemName)}: ${escapeHtml(c.reason)}`
              )
              .join("<br/>")}
          </div>
        </div>`
      : ""

  const coolingTotal = snapshot.operations.cooling.total
  const coolingFootnote =
    coolingTotal > 0
      ? `<div style="padding:10px 18px 0;font-size:12px;color:${C.inkMute};">${coolingTotal} cooling log${coolingTotal === 1 ? "" : "s"} started this week · ${snapshot.operations.cooling.breaches.length} breach${snapshot.operations.cooling.breaches.length === 1 ? "" : "es"}.</div>`
      : ""

  return `
    ${sectionHeader("Food safety & ops", narrative.sectionNotes.operations)}
    <div style="padding:14px 18px 0;">
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background:${C.card};border:1px solid ${C.border};border-radius:14px;border-collapse:collapse;overflow:hidden;">
        <thead>
          <tr style="background:${C.borderSoft};">
            <th style="padding:9px 14px;text-align:left;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Venue</th>
            <th style="padding:9px 14px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Runs done</th>
            <th style="padding:9px 14px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Overdue</th>
            <th style="padding:9px 14px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Temps logged</th>
            <th style="padding:9px 14px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Breaches</th>
          </tr>
        </thead>
        <tbody>${venueRows}</tbody>
      </table>
    </div>
    ${tempBreachList}
    ${coolingBreachList}
    ${coolingFootnote}`
}

type PriceAlertRow = WeeklyDigestSnapshot["priceSpikes"]["stable"][number]

function priceAlertTable(
  items: PriceAlertRow[],
  total: number,
  title: string,
  subtitle: string
) {
  if (items.length === 0) return ""
  const countLabel =
    total > items.length ? `top ${items.length} of ${total} · ${subtitle}` : subtitle
  const rows = items
    .map((p) => {
      // Drops are savings, show them green. Increases keep the old
      // severity ramp on |%|.
      const tone =
        p.changePct < 0
          ? "green"
          : Math.abs(p.changePct) >= 15
            ? "red"
            : Math.abs(p.changePct) >= 8
              ? "amber"
              : "neutral"
      const toneColor =
        tone === "red" ? C.red : tone === "amber" ? C.amber : tone === "green" ? C.green : C.inkSoft
      const toneBg =
        tone === "red" ? C.redSoft : tone === "amber" ? C.amberSoft : tone === "green" ? C.greenSoft : "transparent"
      const newBadge = p.isNew
        ? ` <span style="display:inline-block;padding:1px 6px;background:${C.accentSoft};color:${C.accent};border-radius:999px;font-size:10px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;vertical-align:1px;">new</span>`
        : ""
      return `
        <tr>
          <td style="padding:8px 10px;border-bottom:1px solid ${C.borderSoft};font-size:13px;color:${C.ink};">${escapeHtml(p.ingredient)}${newBadge}</td>
          <td style="padding:8px 10px;border-bottom:1px solid ${C.borderSoft};font-size:12px;color:${C.inkSoft};">${escapeHtml(p.supplier ?? "—")}</td>
          <td style="padding:8px 10px;border-bottom:1px solid ${C.borderSoft};font-size:12px;color:${C.inkSoft};text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;">${fmtUnitPrice(p.oldPrice, p.unit)}</td>
          <td style="padding:8px 10px;border-bottom:1px solid ${C.borderSoft};font-size:12px;color:${C.ink};text-align:right;font-variant-numeric:tabular-nums;font-weight:600;white-space:nowrap;">${fmtUnitPrice(p.newPrice, p.unit)}</td>
          <td style="padding:8px 10px;border-bottom:1px solid ${C.borderSoft};text-align:right;">
            <span style="display:inline-block;padding:2px 8px;background:${toneBg};color:${toneColor};border-radius:999px;font-size:13px;font-weight:600;font-variant-numeric:tabular-nums;">${fmtPct(p.changePct, { signed: true })}</span>
          </td>
          <td style="padding:8px 10px;border-bottom:1px solid ${C.borderSoft};font-size:12px;color:${p.weeklyImpactDollars != null && p.weeklyImpactDollars < 0 ? C.green : C.inkSoft};text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;">${fmtImpact(p.weeklyImpactDollars)}</td>
        </tr>`
    })
    .join("")
  return `
    <div style="padding:14px 18px 0;">
      <div style="padding:0 2px 6px;font-size:13px;font-weight:600;color:${C.ink};">${escapeHtml(title)} <span style="font-weight:400;color:${C.inkMute};font-size:12px;">· ${escapeHtml(countLabel)}</span></div>
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background:${C.card};border:1px solid ${C.border};border-radius:14px;border-collapse:collapse;overflow:hidden;">
        <thead>
          <tr style="background:${C.borderSoft};">
            <th style="padding:9px 10px;text-align:left;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Ingredient</th>
            <th style="padding:9px 10px;text-align:left;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Supplier</th>
            <th style="padding:9px 10px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Was</th>
            <th style="padding:9px 10px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Now</th>
            <th style="padding:9px 10px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Change</th>
            <th style="padding:9px 10px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Est. impact</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`
}

type AboveQuoteRow = NonNullable<WeeklyDigestSnapshot["priceSpikes"]["aboveQuote"]>[number]

// Charged above the latest quote: the nightly cost-card sync holds these
// cards at the quote (Chloe, 13 Nov 2026), so they are gaps to chase or,
// if the rise is fair, accept by updating the order-form price.
function aboveQuoteTable(items: AboveQuoteRow[], total: number) {
  if (items.length === 0) return ""
  const countLabel = total > items.length ? `top ${items.length} of ${total}` : `${items.length}`
  const rows = items
    .map(
      (a) => `
        <tr>
          <td style="padding:8px 10px;border-bottom:1px solid ${C.borderSoft};font-size:13px;color:${C.ink};">${escapeHtml(a.ingredient)}</td>
          <td style="padding:8px 10px;border-bottom:1px solid ${C.borderSoft};font-size:12px;color:${C.inkSoft};">${escapeHtml(a.supplier ?? "—")}</td>
          <td style="padding:8px 10px;border-bottom:1px solid ${C.borderSoft};font-size:12px;color:${C.inkSoft};text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;">${fmtUnitPrice(a.quoted, a.unit)}</td>
          <td style="padding:8px 10px;border-bottom:1px solid ${C.borderSoft};font-size:12px;color:${C.ink};text-align:right;font-variant-numeric:tabular-nums;font-weight:600;white-space:nowrap;">${fmtUnitPrice(a.charged, a.unit)}</td>
          <td style="padding:8px 10px;border-bottom:1px solid ${C.borderSoft};text-align:right;">
            <span style="display:inline-block;padding:2px 8px;background:${C.redSoft};color:${C.red};border-radius:999px;font-size:13px;font-weight:600;font-variant-numeric:tabular-nums;">${fmtPct(a.pct, { signed: true })}</span>
          </td>
          <td style="padding:8px 10px;border-bottom:1px solid ${C.borderSoft};font-size:12px;color:${C.inkSoft};text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;">${fmtImpact(a.weeklyGapDollars)}</td>
        </tr>`
    )
    .join("")
  const th = (label: string, align: "left" | "right") =>
    `<th style="padding:9px 10px;text-align:${align};font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">${label}</th>`
  return `
    <div style="padding:14px 18px 0;">
      <div style="padding:0 2px 6px;font-size:13px;font-weight:600;color:${C.ink};">Charged above quote <span style="font-weight:400;color:${C.inkMute};font-size:12px;">· ${escapeHtml(countLabel)} · cost cards held at the quote</span></div>
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background:${C.card};border:1px solid ${C.border};border-radius:14px;border-collapse:collapse;overflow:hidden;">
        <thead>
          <tr style="background:${C.borderSoft};">${th("Ingredient", "left")}${th("Supplier", "left")}${th("Quote", "right")}${th("Charged", "right")}${th("Over", "right")}${th("Est. gap", "right")}</tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`
}

function heldCardsLine(held: NonNullable<WeeklyDigestSnapshot["priceSpikes"]["heldCards"]>) {
  if (held.length === 0) return ""
  const names = held
    .slice(0, 5)
    .map((h) => `${escapeHtml(h.ingredient)} (${Number.isFinite(h.changePct) ? fmtPct(h.changePct, { signed: true, decimals: 0 }) : "new"})`)
    .join(", ")
  return `<div style="padding:8px 28px 0;color:${C.inkSoft};font-size:12px;">Cost cards not moved on their own (over 50% at once, check the mapping or pack): ${names}${held.length > 5 ? `, +${held.length - 5} more` : ""}.</div>`
}

type DearerSection = NonNullable<WeeklyDigestSnapshot["priceSpikes"]["dearer"]>

function fmtDollars(n: number) {
  return `$${Math.round(n).toLocaleString("en-AU")}`
}

// Bought from a dearer supplier when a cheaper one for the same product was
// there (Chloe, 13 Nov 2026). Net of Bidfood's rebate, ex GST.
function dearerBlock(d: DearerSection | undefined) {
  if (!d || !(d.weekTotal > 0 || d.windowTotal > 0)) return ""
  const venues = d.byVenueWeek
    .filter((v) => v.dollars >= 1)
    .map((v) => `${escapeHtml(v.venue)} ${fmtDollars(v.dollars)}`)
    .join(", ")
  const summary = `${fmtDollars(d.weekTotal)} extra this week${venues ? ` (${venues})` : ""} · ${fmtDollars(d.windowTotal)} over 8 weeks, about ${fmtDollars(d.yearRate)} a year`
  const th = (label: string, align: "left" | "right") =>
    `<th style="padding:9px 10px;text-align:${align};font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">${label}</th>`
  const td = `padding:8px 10px;border-bottom:1px solid ${C.borderSoft};font-size:12px;`
  const rows = d.rows
    .map(
      (r) => `
        <tr>
          <td style="${td}font-size:13px;color:${C.ink};">${escapeHtml(r.item)}</td>
          <td style="${td}color:${C.inkSoft};">${escapeHtml(r.venue)}</td>
          <td style="${td}color:${C.inkSoft};">${escapeHtml(r.boughtFrom)}<br><span style="color:${C.ink};font-weight:600;font-variant-numeric:tabular-nums;">${fmtUnitPrice(r.paid, r.unit)}</span></td>
          <td style="${td}color:${C.inkSoft};">${escapeHtml(r.cheaperFrom)}${r.formSaysElsewhere ? ` <span style="color:${C.inkMute};font-size:11px;">(order form)</span>` : ""}<br><span style="font-variant-numeric:tabular-nums;">${fmtUnitPrice(r.cheaper, r.unit)}</span></td>
          <td style="${td}text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;color:${C.red};font-weight:600;">+${fmtDollars(r.extraWeek)}</td>
        </tr>`
    )
    .join("")
  const table = d.rows.length
    ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background:${C.card};border:1px solid ${C.border};border-radius:14px;border-collapse:collapse;overflow:hidden;">
        <thead><tr style="background:${C.borderSoft};">${th("Item", "left")}${th("Venue", "left")}${th("Bought from", "left")}${th("Cheaper at", "left")}${th("Extra", "right")}</tr></thead>
        <tbody>${rows}</tbody>
      </table>`
    : ""
  return `
    <div style="padding:14px 18px 0;">
      <div style="padding:0 2px 6px;font-size:13px;font-weight:600;color:${C.ink};">Bought from the dearer supplier <span style="font-weight:400;color:${C.inkMute};font-size:12px;">· ${summary}</span></div>
      ${table}
    </div>
    <div style="padding:8px 28px 0;color:${C.inkMute};font-size:11px;">Same product cheaper from another supplier on our own invoices, or the order form says buy it there. Net of Bidfood's rebate, ex GST. Rows under $5 for the week are left off the table but count in the totals.</div>`
}

function priceSpikesSection(snapshot: WeeklyDigestSnapshot, narrative: DigestNarrative) {
  const ps = snapshot.priceSpikes
  const quoteBlock = `${aboveQuoteTable(ps.aboveQuote ?? [], ps.aboveQuoteTotal ?? 0)}${heldCardsLine(ps.heldCards ?? [])}${dearerBlock(ps.dearer)}`
  if (ps.count === 0) {
    return `${sectionHeader("Supplier price changes", narrative.sectionNotes.prices)}
      <div style="padding:8px 28px 0;color:${C.inkMute};font-size:13px;">No open price alerts. One-off produce market moves are filtered out automatically.</div>${quoteBlock}`
  }
  return `
    ${sectionHeader("Supplier price changes", narrative.sectionNotes.prices)}
    ${priceAlertTable(ps.stable, ps.stableTotal, "Staples", "vs the price paid before, moves of 5% or more in the last 4 weeks")}
    ${priceAlertTable(ps.produce, ps.produceTotal, "Produce", "25%+ above 4-week median, confirmed on 2+ deliveries")}
    ${quoteBlock}
    <div style="padding:8px 28px 0;color:${C.inkMute};font-size:11px;">Was = what that supplier charged for the same product before the change; staples count once the new price is on 2 deliveries. Est. impact = the last 4 weeks' volume of that product times the change; negative is a saving. Quote = the order-form price; to accept a rise, update it there. Review alerts in Kitchen under Suppliers.</div>`
}

function topSellersSection(snapshot: WeeklyDigestSnapshot, narrative: DigestNarrative) {
  const blocks = snapshot.topSellers.perVenue
    .filter((v) => v.byQuantity.length > 0)
    .map((v) => {
      const list = v.byQuantity
        .slice(0, 6)
        .map(
          (s, i) => `
            <tr>
              <td style="padding:6px 14px;font-size:13px;color:${C.inkMute};width:24px;text-align:right;font-variant-numeric:tabular-nums;">${i + 1}</td>
              <td style="padding:6px 14px;font-size:13px;color:${C.ink};">${escapeHtml(s.name)}</td>
              <td style="padding:6px 14px;font-size:13px;color:${C.inkSoft};text-align:right;font-variant-numeric:tabular-nums;">${s.qty}</td>
              <td style="padding:6px 14px;font-size:13px;color:${C.inkSoft};text-align:right;font-variant-numeric:tabular-nums;">${fmtMoney(s.revenue)}</td>
            </tr>`
        )
        .join("")
      const risers = v.risers.length > 0
        ? `<div style="padding:6px 14px 10px;font-size:12px;color:${C.green};">↑ new in top 10: ${v.risers.map(escapeHtml).join(", ")}</div>`
        : ""
      return `
        <div style="margin:0 18px 12px;">
          <div style="background:${C.card};border:1px solid ${C.border};border-radius:14px;overflow:hidden;">
            <div style="padding:10px 14px;background:${C.borderSoft};font-size:13px;font-weight:600;color:${C.ink};">${escapeHtml(v.venue)}</div>
            <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="border-collapse:collapse;">
              ${list}
            </table>
            ${risers}
          </div>
        </div>`
    })
    .join("")
  if (!blocks)
    return `${sectionHeader("Top sellers", narrative.sectionNotes.topSellers)}
      <div style="padding:8px 28px 0;color:${C.inkMute};font-size:13px;">No POS sales data synced for this week.</div>`
  return `
    ${sectionHeader("Top sellers", narrative.sectionNotes.topSellers)}
    <div style="height:14px;"></div>
    ${blocks}`
}

/** " · as at 6 Aug" when a venue's Google rating has not refreshed for more
 * than 10 days before the digest week ended, so an old number is never
 * passed off as current. Empty for fresh ratings and for stored digests
 * from before this field existed. */
function staleRatingNote(asAt: string | null | undefined, weekEnd: string): string {
  if (!asAt) return ""
  const age = (new Date(`${weekEnd}T00:00:00Z`).getTime() - new Date(`${asAt}T00:00:00Z`).getTime()) / 86_400_000
  if (!(age > 10)) return ""
  const d = new Date(`${asAt}T00:00:00`)
  return ` · as at ${d.toLocaleDateString("en-AU", { day: "numeric", month: "short" })}`
}

function reviewsSection(snapshot: WeeklyDigestSnapshot, narrative: DigestNarrative) {
  const venueTiles = `
    <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="border-collapse:separate;border-spacing:10px 0;">
      <tr>
        ${snapshot.reviews.perVenue
          .map(
            (v) => `
            <td style="background:${C.card};border:1px solid ${C.border};border-radius:14px;padding:12px;vertical-align:top;width:33.33%;">
              <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">${escapeHtml(v.venue)}</div>
              <div style="margin-top:6px;font-family:${FONT_DISPLAY};font-size:22px;line-height:1.1;color:${BRAND.charcoal};font-weight:600;">${v.aggregateRating != null ? v.aggregateRating.toFixed(1) + "★" : "—"}</div>
              <div style="font-size:11px;color:${C.inkMute};">${v.aggregateTotalRatings != null ? v.aggregateTotalRatings.toLocaleString() + " ratings" : ""}${staleRatingNote(v.aggregateAsAt, snapshot.weekEnd)}</div>
              <div style="margin-top:8px;font-size:12px;color:${C.inkSoft};">${v.count > 0 ? v.count + " new · " + (v.averageThisWeek?.toFixed(1) ?? "—") + "★ this wk" : "no new reviews"}</div>
            </td>`
          )
          .join("")}
      </tr>
    </table>`

  const negatives =
    snapshot.reviews.overallNegatives.length > 0
      ? `<div style="margin:12px 18px 0;">
          <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.red};font-weight:600;padding:0 0 6px;">Needs attention</div>
          ${snapshot.reviews.overallNegatives
            .map(
              (r) => `
              <div style="margin-bottom:10px;padding:12px 14px;background:${C.redSoft};border-radius:10px;border-left:3px solid ${C.red};">
                <div style="font-size:12px;color:${C.inkSoft};">${escapeHtml(r.venue)} · ${r.rating}★ · ${escapeHtml(r.author ?? "Anonymous")}</div>
                ${r.summary ? `<div style="margin-top:4px;font-size:13px;font-weight:600;color:${C.ink};">${escapeHtml(r.summary)}</div>` : ""}
                ${r.text ? `<div style="margin-top:4px;font-size:13px;color:${C.ink};line-height:1.5;font-style:italic;">“${escapeHtml(r.text)}”</div>` : ""}
              </div>`
            )
            .join("")}
        </div>`
      : ""

  const watch = snapshot.reviews.responseWatch
  const watchSummary =
    watch.negativesTotal > 0
      ? `${watch.negativesAnswered} of ${watch.negativesTotal} negatives in the last ${watch.windowDays} days have a reply` +
        (watch.medianResponseDays != null
          ? ` · median ${watch.medianResponseDays} days to respond`
          : "")
      : `No negative reviews in the last ${watch.windowDays} days`
  const watchColor = watch.unanswered.length > 0 ? C.red : C.inkSoft
  const responseWatch = `
    <div style="margin:12px 18px 0;padding:10px 14px;background:${C.card};border:1px solid ${C.border};border-radius:10px;">
      <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${watchColor};font-weight:600;">Reply watch</div>
      <div style="margin-top:4px;font-size:13px;color:${C.ink};">${escapeHtml(watchSummary)}</div>
      ${watch.unanswered
        .map(
          (r) => `
          <div style="margin-top:6px;font-size:12px;color:${C.red};">Still waiting: ${escapeHtml(r.venue)} · ${r.rating}★ · ${escapeHtml(r.author ?? "Anonymous")} · ${r.daysWaiting}d${r.summary ? ` · ${escapeHtml(r.summary)}` : ""}</div>`
        )
        .join("")}
    </div>`

  return `
    ${sectionHeader("Google reviews", narrative.sectionNotes.reviews)}
    <div style="padding:14px 18px 0;">
      ${venueTiles}
    </div>
    ${negatives}
    ${responseWatch}`
}

function commitmentsSection(snapshot: WeeklyDigestSnapshot, narrative: DigestNarrative) {
  const c = snapshot.commitments
  const allClear =
    c.overdueOneOffs.length === 0 &&
    c.standingConcerns.length === 0 &&
    c.overdueMeetingActions.length === 0

  if (allClear) {
    const sub =
      c.openCount > 0
        ? `Nothing overdue. ${c.openCount} open promise${c.openCount === 1 ? "" : "s"} on track${c.doneLast7Days > 0 ? `, ${c.doneLast7Days} closed this week` : ""}.`
        : "Nothing overdue and nothing waiting."
    return `
      ${sectionHeader("Commitments (Said + Done)", narrative.sectionNotes.commitments)}
      <div style="padding:8px 28px 0;color:${C.inkMute};font-size:13px;">${escapeHtml(sub)}</div>`
  }

  const overdueRows = c.overdueOneOffs
    .map(
      (o) => `
        <tr>
          <td style="padding:10px 14px;border-bottom:1px solid ${C.borderSoft};font-size:13px;color:${C.ink};">
            ${escapeHtml(o.promise)}
            ${o.missedReason ? `<div style="margin-top:2px;font-size:11px;color:${C.inkMute};">Moved once: ${escapeHtml(o.missedReason)}</div>` : ""}
          </td>
          <td style="padding:10px 14px;border-bottom:1px solid ${C.borderSoft};font-size:13px;color:${C.inkSoft};white-space:nowrap;">${escapeHtml(o.saidBy.charAt(0) + o.saidBy.slice(1).toLowerCase())}</td>
          <td style="padding:10px 14px;border-bottom:1px solid ${C.borderSoft};white-space:nowrap;text-align:right;">
            <span style="display:inline-block;padding:2px 8px;background:${C.redSoft};color:${C.red};border-radius:999px;font-size:12px;font-weight:600;">${o.daysOverdue}d overdue</span>
          </td>
        </tr>`
    )
    .join("")

  const overdueTable = c.overdueOneOffs.length
    ? `
    <div style="padding:14px 18px 4px;">
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background:${C.card};border:1px solid ${C.border};border-radius:14px;border-collapse:collapse;overflow:hidden;">
        <thead>
          <tr style="background:${C.borderSoft};">
            <th style="padding:9px 14px;text-align:left;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Overdue promise</th>
            <th style="padding:9px 14px;text-align:left;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Who</th>
            <th style="padding:9px 14px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Due</th>
          </tr>
        </thead>
        <tbody>${overdueRows}</tbody>
      </table>
    </div>`
    : ""

  const meetingRows = c.overdueMeetingActions
    .map(
      (a) => `
        <tr>
          <td style="padding:10px 14px;border-bottom:1px solid ${C.borderSoft};font-size:13px;color:${C.ink};">
            ${escapeHtml(a.action)}
            <div style="margin-top:2px;font-size:11px;color:${C.inkMute};">${escapeHtml(a.sourceTag)}</div>
          </td>
          <td style="padding:10px 14px;border-bottom:1px solid ${C.borderSoft};font-size:13px;color:${C.inkSoft};white-space:nowrap;">${escapeHtml(a.owner)}</td>
          <td style="padding:10px 14px;border-bottom:1px solid ${C.borderSoft};white-space:nowrap;text-align:right;">
            <span style="display:inline-block;padding:2px 8px;background:${C.redSoft};color:${C.red};border-radius:999px;font-size:12px;font-weight:600;">${a.daysOverdue}d overdue</span>
          </td>
        </tr>`
    )
    .join("")

  const meetingTable = c.overdueMeetingActions.length
    ? `
    <div style="padding:14px 18px 4px;">
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background:${C.card};border:1px solid ${C.border};border-radius:14px;border-collapse:collapse;overflow:hidden;">
        <thead>
          <tr style="background:${C.borderSoft};">
            <th style="padding:9px 14px;text-align:left;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Overdue meeting action</th>
            <th style="padding:9px 14px;text-align:left;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Owner</th>
            <th style="padding:9px 14px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Due</th>
          </tr>
        </thead>
        <tbody>${meetingRows}</tbody>
      </table>
    </div>`
    : ""

  const standingList = c.standingConcerns.length
    ? `
    <div style="margin:12px 18px 0;padding:10px 14px;background:${C.card};border:1px solid ${C.border};border-radius:10px;">
      <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.red};font-weight:600;">Standing commitments slipping</div>
      ${c.standingConcerns
        .map(
          (s) => `
          <div style="margin-top:6px;font-size:13px;color:${C.ink};">${escapeHtml(s.title)}, <span style="color:${C.red};font-weight:600;">${s.consecutiveMissedWeeks} weeks running</span>${s.lastNote ? ` · ${escapeHtml(s.lastNote)}` : ""}</div>`
        )
        .join("")}
    </div>`
    : ""

  return `
    ${sectionHeader("Commitments (Said + Done)", narrative.sectionNotes.commitments)}
    ${overdueTable}
    ${meetingTable}
    ${standingList}`
}

function maintenanceSection(snapshot: WeeklyDigestSnapshot, narrative: DigestNarrative) {
  // Digests stored before this section existed have no maintenance block.
  const m = snapshot.maintenance
  if (!m) return ""

  if (m.openCount === 0 && m.warrantiesEnding.length === 0) {
    const sub =
      m.fixedLast7Days > 0
        ? `No open faults. ${m.fixedLast7Days} fixed this week. No warranties running out in the next 60 days.`
        : "No open faults and no warranties running out in the next 60 days."
    return `
      ${sectionHeader("Equipment", narrative.sectionNotes.maintenance)}
      <div style="padding:8px 28px 0;color:${C.inkMute};font-size:13px;">${escapeHtml(sub)}</div>`
  }

  const issueRows = m.openIssues
    .slice(0, 10)
    .map((i) => {
      const ageColor = i.daysOpen >= 7 ? C.red : i.daysOpen >= 3 ? C.amber : C.inkSoft
      const ageBg = i.daysOpen >= 7 ? C.redSoft : i.daysOpen >= 3 ? C.amberSoft : "transparent"
      const booked = i.bookedFor
        ? `<span style="color:${C.green};">Trade booked ${escapeHtml(i.bookedFor)}</span>`
        : `<span style="color:${C.red};font-weight:600;">Nobody called yet</span>`
      const warranty = i.underWarranty
        ? ` · <span style="color:${C.amber};font-weight:600;">Under warranty${i.warrantyProvider ? `, call ${escapeHtml(i.warrantyProvider)} first` : ""}</span>`
        : ""
      return `
        <tr>
          <td style="padding:10px 14px;border-bottom:1px solid ${C.borderSoft};font-size:13px;color:${C.ink};">
            ${i.isSafety ? `<span style="display:inline-block;padding:1px 6px;margin-right:6px;background:${C.redSoft};color:${C.red};border-radius:999px;font-size:11px;font-weight:700;">SAFETY</span>` : ""}${escapeHtml(i.title)}
            <div style="margin-top:2px;font-size:11px;color:${C.inkMute};">${escapeHtml(i.venue)}${i.machine ? ` · ${escapeHtml(i.machine)}${i.slug ? ` (${escapeHtml(i.slug)})` : ""}` : ""}</div>
            <div style="margin-top:2px;font-size:11px;">${booked}${warranty}</div>
          </td>
          <td style="padding:10px 14px;border-bottom:1px solid ${C.borderSoft};white-space:nowrap;text-align:right;vertical-align:top;">
            <span style="display:inline-block;padding:2px 8px;background:${ageBg};color:${ageColor};border-radius:999px;font-size:12px;font-weight:600;">${i.daysOpen}d open</span>
          </td>
        </tr>`
    })
    .join("")

  const issueTable = m.openIssues.length
    ? `
    <div style="margin:12px 18px 0;background:${C.card};border:1px solid ${C.border};border-radius:14px;overflow:hidden;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
        <thead>
          <tr style="background:${C.borderSoft};">
            <th style="padding:9px 14px;text-align:left;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Open faults (${m.openCount}, ${m.unbookedCount} with no trade booked)</th>
            <th style="padding:9px 14px;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.inkMute};font-weight:600;">Age</th>
          </tr>
        </thead>
        <tbody>${issueRows}</tbody>
      </table>
    </div>${m.openIssues.length > 10 ? `<div style="padding:6px 28px 0;font-size:12px;color:${C.inkMute};">Plus ${m.openIssues.length - 10} more on the maintenance page.</div>` : ""}`
    : `<div style="padding:8px 28px 0;color:${C.inkMute};font-size:13px;">No open faults.</div>`

  const warrantyList = m.warrantiesEnding.length
    ? `
    <div style="margin:12px 18px 0;padding:12px 14px;background:${C.amberSoft};border-radius:10px;border:1px solid ${C.amber}33;">
      <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.amber};font-weight:600;">Warranties running out in the next 60 days</div>
      ${m.warrantiesEnding
        .map(
          (w) => `
          <div style="margin-top:6px;font-size:13px;color:${C.ink};line-height:1.5;"><strong>${escapeHtml(w.machine)}</strong> (${escapeHtml(w.slug)}, ${escapeHtml(w.venue)}): ends ${escapeHtml(w.endsOn)}, <strong>${w.daysLeft} day${w.daysLeft === 1 ? "" : "s"} left</strong>${w.warrantyProvider ? ` · claims via ${escapeHtml(w.warrantyProvider)}` : ""}${w.hasOpenIssue ? ` · <span style="color:${C.red};font-weight:600;">has an open fault, claim it now</span>` : ""}</div>`
        )
        .join("")}
      <div style="margin-top:8px;font-size:12px;color:${C.inkSoft};">Get any niggles reported and claimed before the date.</div>
    </div>`
    : ""

  return `
    ${sectionHeader("Equipment", narrative.sectionNotes.maintenance)}
    ${issueTable}
    ${warrantyList}
    <div style="padding:8px 28px 0;font-size:12px;"><a href="https://kitchen.tarte.com.au/maintenance" style="color:${C.accent};text-decoration:none;">Open maintenance</a></div>`
}

// Search and Google: two or three plain lines, shared by the HTML and the
// plain-text email. Each line says where its number came from and how old it
// is, because Search Console is read by hand once a month while ratings and
// posts arrive from the SEO engine every morning.
function shortDate(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00`)
  if (isNaN(d.getTime())) return ymd
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "short" })
}

function fmtClicks(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(Math.round(n))
}

export function seoLines(seo: WeeklyDigestSnapshot["seo"] | undefined): string[] {
  if (!seo) return []
  if (!seo.available) {
    return ["No numbers received from the SEO engine yet, so nothing to show here this week."]
  }
  const lines: string[] = []
  const sc = seo.searchConsole
  if (sc) {
    const trend =
      sc.previous && sc.changePct != null
        ? `, ${sc.changePct >= 0 ? "up" : "down"} ${Math.abs(sc.changePct).toFixed(0)}% on the ${shortDate(sc.previous.windowEnd)} reading (${fmtClicks(sc.previous.clicks3mo)})`
        : ""
    lines.push(
      `Search Console: ${fmtClicks(sc.clicks3mo)} clicks in the 3 months to ${shortDate(sc.windowEnd)}${trend}. ${sc.pagesIndexed} pages indexed, ${sc.pagesNotIndexed} not. Read by hand on ${shortDate(sc.readOn)}, refreshed at the monthly check.`
    )
  }
  if (seo.ratings.length) {
    lines.push(
      `Google rating: ${seo.ratings
        .map(
          (r) =>
            `${r.label} ${r.exact.toFixed(4)}, shows ${r.displayed.toFixed(1)} (${r.oneStarsToDrop} one-star${r.oneStarsToDrop === 1 ? "" : "s"} from ${(r.displayed - 0.1).toFixed(1)}${r.fiveStarsToRise != null ? `, ${r.fiveStarsToRise} straight five-stars to ${(r.displayed + 0.1).toFixed(1)}` : ""})`
        )
        .join(". ")}.`
    )
  }
  if (seo.posts) {
    const total = seo.posts.published.reduce((t, p) => t + p.count, 0)
    const split = seo.posts.published.map((p) => `${p.label} ${p.count}`).join(", ")
    lines.push(
      `Google posts published in the last ${seo.posts.windowDays} days: ${total}${split ? ` (${split})` : ""}.` +
        (seo.posts.draftsWaiting > 0
          ? ` ${seo.posts.draftsWaiting} draft${seo.posts.draftsWaiting === 1 ? " is" : "s are"} waiting for your Approve tap in the Monday email.`
          : "")
    )
  }
  if (seo.pushAgeDays != null && seo.pushAgeDays > 3 && seo.pushedOn) {
    lines.push(
      `Heads up: the SEO engine last sent ratings and posts on ${shortDate(seo.pushedOn)}, ${seo.pushAgeDays} days ago, so those two lines may be out of date.`
    )
  }
  return lines
}

function seoSection(snapshot: WeeklyDigestSnapshot) {
  // Digests stored before this section existed have no seo block.
  const lines = seoLines(snapshot.seo)
  if (!lines.length) return ""
  return `
    ${sectionHeader("Search and Google")}
    ${lines
      .map(
        (l) =>
          `<div style="padding:8px 28px 0;font-size:13px;color:${C.inkSoft};line-height:1.55;">${escapeHtml(l)}</div>`
      )
      .join("")}`
}

function actionList(narrative: DigestNarrative) {
  if (!narrative.actionItems.length) return ""
  return `
    <div style="margin:24px 18px 0;padding:16px 18px;background:${C.accentSoft};border-radius:14px;border:1px solid ${C.accent}33;">
      <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:${C.accent};font-weight:700;">This week's actions</div>
      <ol style="margin:10px 0 0 18px;padding:0;color:${C.ink};font-size:14px;line-height:1.6;">
        ${narrative.actionItems.map((a) => `<li style="margin-bottom:4px;">${escapeHtml(a)}</li>`).join("")}
      </ol>
    </div>`
}

function footer(snapshot: WeeklyDigestSnapshot) {
  const provisional = snapshot.labour.source === "payrun" || snapshot.cogs.source === "invoices"
  const labourRange =
    snapshot.labourWeekStart && snapshot.labourWeekEnd
      ? `Labour & COGS reflect Wed ${snapshot.labourWeekStart} → Tue ${snapshot.labourWeekEnd}.${provisional ? " Some figures are provisional, as marked in their sections." : ""}`
      : "Labour & COGS not yet uploaded for this week."
  return `
    <tr>
      <td style="padding:24px 28px 28px;border-top:1px solid ${C.border};">
        <div style="font-size:11px;color:${C.inkMute};line-height:1.6;">
          Generated for Chloe: Tarte Kitchen owner inbox only.<br/>
          Sales · wastage · reviews cover ${escapeHtml(formatDateRange(snapshot.weekStart, snapshot.weekEnd))}. ${escapeHtml(labourRange)}<br/>
          <a href="https://kitchen.tarte.com.au/dashboard" style="color:${C.accent};text-decoration:none;">Open dashboard</a>
        </div>
      </td>
    </tr>`
}

// ─── Top-level assembly ────────────────────────────────────────────

export function renderDigestHtml(
  snapshot: WeeklyDigestSnapshot,
  narrative: DigestNarrative
): string {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><meta name="color-scheme" content="light"/><title>Tarte weekly digest</title></head>
<body style="margin:0;padding:0;background:${C.bg};font-family:${FONT_BODY};color:${C.ink};-webkit-text-size-adjust:100%;">
<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background:${C.bg};">
  <tr>
    <td align="center" style="padding:24px 12px;">
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="600" style="max-width:600px;background:${C.bg};border-radius:12px;">
        ${header(snapshot, narrative)}
        ${snapshotTiles(snapshot)}
        <tr><td>${salesSection(snapshot, narrative)}</td></tr>
        <tr><td style="padding-top:18px;">${wagesSection(snapshot, narrative)}</td></tr>
        <tr><td style="padding-top:18px;">${cogsSection(snapshot, narrative)}</td></tr>
        <tr><td style="padding-top:18px;">${spendPacingSection(snapshot, narrative)}</td></tr>
        <tr><td style="padding-top:18px;">${wastageSection(snapshot, narrative)}</td></tr>
        <tr><td style="padding-top:18px;">${operationsSection(snapshot, narrative)}</td></tr>
        <tr><td style="padding-top:18px;">${commitmentsSection(snapshot, narrative)}</td></tr>
        ${snapshot.maintenance ? `<tr><td style="padding-top:18px;">${maintenanceSection(snapshot, narrative)}</td></tr>` : ""}
        <tr><td style="padding-top:18px;">${priceSpikesSection(snapshot, narrative)}</td></tr>
        <tr><td style="padding-top:18px;">${topSellersSection(snapshot, narrative)}</td></tr>
        <tr><td style="padding-top:18px;">${reviewsSection(snapshot, narrative)}</td></tr>
        ${snapshot.seo ? `<tr><td style="padding-top:18px;">${seoSection(snapshot)}</td></tr>` : ""}
        <tr><td>${actionList(narrative)}</td></tr>
        ${footer(snapshot)}
      </table>
    </td>
  </tr>
</table>
</body></html>`
}

// ─── Plain-text fallback ───────────────────────────────────────────

export function renderDigestText(
  snapshot: WeeklyDigestSnapshot,
  narrative: DigestNarrative
): string {
  const lines: string[] = []
  lines.push(`TARTE KITCHEN: WEEKLY DIGEST`)
  lines.push(formatDateRange(snapshot.weekStart, snapshot.weekEnd))
  lines.push(``)
  lines.push(narrative.headline)
  lines.push(``)
  lines.push(`SALES`)
  for (const v of snapshot.sales.perVenue) {
    lines.push(
      `  ${v.venue.padEnd(14)} ${fmtMoney(v.thisWeek).padStart(10)}   (${v.wowPct != null ? fmtPct(v.wowPct, { signed: true }) : "—"})`
    )
  }
  lines.push(``)
  lines.push(`WAGES vs TARGET`)
  for (const v of snapshot.labour.perVenue) {
    if (!v.departmentGroups.length && !v.provisional) continue
    const louise =
      v.reportedPct != null && v.overallPct != null && Math.abs(v.reportedPct - v.overallPct) >= 0.005
        ? ` (Louise's report ${fmtPct(v.reportedPct)})`
        : ""
    if (snapshot.labour.source === "payweek") {
      const parts = [
        v.exAdminPct != null ? `ex admin ${fmtPct(v.exAdminPct)}` : null,
        v.exAdminLeavePct != null ? `ex admin and leave ${fmtPct(v.exAdminLeavePct)}` : null,
      ].filter(Boolean)
      lines.push(
        `  ${v.venue}, total ${v.overallPct != null ? fmtPct(v.overallPct) : "n/a"}${parts.length ? ` (${parts.join(", ")})` : ""}${v.fromDraft ? ", from the draft pay run" : ""}`
      )
    } else {
      lines.push(
        `  ${v.venue}, ${v.provisional ? "provisional (posted pay run) " : "overall "}${v.overallPct != null ? fmtPct(v.overallPct) : "n/a"}${v.exAdminPct != null ? ` (ex admin ${fmtPct(v.exAdminPct)})` : ""}${louise}`
      )
    }
    for (const g of v.departmentGroups) {
      const target = g.target ? `${g.target.min}-${g.target.max}%` : "no target"
      lines.push(
        `    ${g.label.padEnd(22)} ${fmtMoney(g.dollars).padStart(8)}  ${g.pct != null ? fmtPct(g.pct).padStart(6) : "n/a".padStart(6)}  (${target}) ${g.status}`
      )
    }
  }
  for (const n of snapshot.labour.notes ?? []) lines.push(`  ${n}`)
  lines.push(``)
  lines.push(`COGS`)
  for (const v of snapshot.cogs.perVenue) {
    lines.push(
      `  ${v.venue.padEnd(14)} ${v.cogsPct != null ? fmtPct(v.cogsPct) : "—"}   target ${v.targetPct != null ? fmtPct(v.targetPct) : "—"}   non-food ${v.nonFoodFoh != null ? fmtMoney(v.nonFoodFoh) : "—"}`
    )
  }
  lines.push(``)
  lines.push(
    `WASTAGE  ${fmtMoney(snapshot.wastage.totalDollarsThisWeek)} this week (${snapshot.wastage.wowChangePct != null ? fmtPct(snapshot.wastage.wowChangePct, { signed: true }) : "no comparison"})`
  )
  for (const w of snapshot.wastage.topItems.slice(0, 6)) {
    lines.push(`  ${w.name}: ${fmtMoneyFine(w.totalDollars)} (${w.occurrences}× · ${w.venue})`)
  }
  lines.push(``)
  lines.push(`FOOD SAFETY & OPS`)
  for (const v of snapshot.operations.perVenue) {
    lines.push(
      `  ${v.venue.padEnd(14)} ${v.runsCompleted} runs · ${v.overdueAlerts} overdue · ${v.tempReadings} temps · ${v.tempBreaches.length} breach${v.tempBreaches.length === 1 ? "" : "es"}`
    )
  }
  const allBreaches = snapshot.operations.perVenue.flatMap((v) =>
    v.tempBreaches.map((b) => ({ ...b, venue: v.venue }))
  )
  for (const b of allBreaches.slice(0, 6)) {
    lines.push(
      `  ! ${b.venue}: ${b.label}: ${b.tempCelsius.toFixed(1)}°C (${b.hotCheck ? "≥60°C reqd" : "≤5°C reqd"}) ${b.runDate}`
    )
  }
  if (snapshot.operations.cooling.breaches.length > 0) {
    lines.push(`  Cooling breaches: ${snapshot.operations.cooling.breaches.length} of ${snapshot.operations.cooling.total} logs`)
  }
  const commitments = snapshot.commitments
  if (
    commitments.overdueOneOffs.length > 0 ||
    commitments.standingConcerns.length > 0 ||
    commitments.overdueMeetingActions.length > 0
  ) {
    lines.push(``)
    lines.push(`COMMITMENTS (SAID + DONE)`)
    for (const o of commitments.overdueOneOffs) {
      lines.push(
        `  ! ${o.promise} (${o.saidBy}), due ${o.effectiveDueOn}, ${o.daysOverdue}d overdue${o.wasRescheduled ? " (already moved once)" : ""}`
      )
    }
    for (const a of commitments.overdueMeetingActions) {
      lines.push(
        `  ! ${a.action} (${a.owner}, ${a.sourceTag}), due ${a.dueOn}, ${a.daysOverdue}d overdue`
      )
    }
    for (const s of commitments.standingConcerns) {
      lines.push(
        `  ! ${s.title}, missed ${s.consecutiveMissedWeeks} weeks running${s.lastNote ? ` (${s.lastNote})` : ""}`
      )
    }
  }
  const maintenance = snapshot.maintenance
  if (maintenance && (maintenance.openCount > 0 || maintenance.warrantiesEnding.length > 0)) {
    lines.push(``)
    lines.push(`EQUIPMENT  ${maintenance.openCount} open fault${maintenance.openCount === 1 ? "" : "s"}, ${maintenance.unbookedCount} with no trade booked`)
    for (const i of maintenance.openIssues.slice(0, 10)) {
      lines.push(
        `  ! ${i.venue}: ${i.isSafety ? "[SAFETY] " : ""}${i.title}${i.machine ? ` (${i.machine})` : ""}, ${i.daysOpen}d open, ${i.bookedFor ? `trade booked ${i.bookedFor}` : "nobody called yet"}${i.underWarranty ? ", under warranty" : ""}`
      )
    }
    for (const w of maintenance.warrantiesEnding) {
      lines.push(
        `  Warranty ending: ${w.machine} (${w.slug}, ${w.venue}) on ${w.endsOn}, ${w.daysLeft}d left${w.hasOpenIssue ? ", has an open fault" : ""}`
      )
    }
  }
  if (snapshot.priceSpikes.count > 0) {
    lines.push(``)
    lines.push(`SUPPLIER PRICE CHANGES`)
    const alertLine = (p: PriceAlertRow) =>
      `    ${p.ingredient} (${p.supplier ?? "—"}): ${fmtUnitPrice(p.oldPrice, p.unit)} → ${fmtUnitPrice(p.newPrice, p.unit)} (${fmtPct(p.changePct, { signed: true })}${p.weeklyImpactDollars != null ? `, ~${fmtImpact(p.weeklyImpactDollars)}` : ""})`
    if (snapshot.priceSpikes.stable.length > 0) {
      lines.push(`  Staples:`)
      for (const p of snapshot.priceSpikes.stable.slice(0, 6)) lines.push(alertLine(p))
    }
    if (snapshot.priceSpikes.produce.length > 0) {
      lines.push(`  Produce (confirmed vs 4-week median):`)
      for (const p of snapshot.priceSpikes.produce.slice(0, 4)) lines.push(alertLine(p))
    }
  }
  const aq = snapshot.priceSpikes.aboveQuote ?? []
  const held = snapshot.priceSpikes.heldCards ?? []
  if (aq.length > 0 || held.length > 0) {
    if (snapshot.priceSpikes.count === 0) {
      lines.push(``)
      lines.push(`SUPPLIER PRICE CHANGES`)
    }
    if (aq.length > 0) {
      lines.push(`  Charged above quote (cost cards held at the quote):`)
      for (const a of aq.slice(0, 6)) {
        lines.push(
          `    ${a.ingredient} (${a.supplier ?? "—"}): quoted ${fmtUnitPrice(a.quoted, a.unit)}, charged ${fmtUnitPrice(a.charged, a.unit)} (${fmtPct(a.pct, { signed: true })}${a.weeklyGapDollars != null ? `, ~${fmtImpact(a.weeklyGapDollars)}` : ""})`
        )
      }
    }
    if (held.length > 0) {
      lines.push(`  Cost cards not moved on their own (over 50%, check mapping or pack): ${held.slice(0, 5).map((h) => h.ingredient).join(", ")}`)
    }
  }
  const dearer = snapshot.priceSpikes.dearer
  if (dearer && (dearer.weekTotal > 0 || dearer.windowTotal > 0)) {
    if (snapshot.priceSpikes.count === 0 && aq.length === 0 && held.length === 0) {
      lines.push(``)
      lines.push(`SUPPLIER PRICE CHANGES`)
    }
    const venues = dearer.byVenueWeek
      .filter((v) => v.dollars >= 1)
      .map((v) => `${v.venue} ${fmtDollars(v.dollars)}`)
      .join(", ")
    lines.push(
      `  Bought from the dearer supplier: ${fmtDollars(dearer.weekTotal)} extra this week${venues ? ` (${venues})` : ""}; ${fmtDollars(dearer.windowTotal)} over 8 weeks, about ${fmtDollars(dearer.yearRate)} a year`
    )
    for (const r of dearer.rows.slice(0, 6)) {
      lines.push(
        `    ${r.item} (${r.venue}): ${r.boughtFrom} ${fmtUnitPrice(r.paid, r.unit)}, ${r.cheaperFrom} ${fmtUnitPrice(r.cheaper, r.unit)}${r.formSaysElsewhere ? " (order form)" : ""}, +${fmtDollars(r.extraWeek)}`
      )
    }
  }
  lines.push(``)
  lines.push(`REVIEWS`)
  for (const v of snapshot.reviews.perVenue) {
    lines.push(
      `  ${v.venue.padEnd(14)} ${v.aggregateRating != null ? v.aggregateRating.toFixed(1) + "★" : "—"}  ${v.count} new`
    )
  }
  const watch = snapshot.reviews.responseWatch
  if (watch.negativesTotal > 0) {
    lines.push(
      `  Reply watch: ${watch.negativesAnswered}/${watch.negativesTotal} negatives answered (last ${watch.windowDays}d)` +
        (watch.medianResponseDays != null
          ? `, median ${watch.medianResponseDays}d`
          : "")
    )
    for (const r of watch.unanswered) {
      lines.push(
        `    Still waiting: ${r.venue} ${r.rating}★ ${r.author ?? "Anonymous"} (${r.daysWaiting}d)`
      )
    }
  }
  const seoText = seoLines(snapshot.seo)
  if (seoText.length > 0) {
    lines.push(``)
    lines.push(`SEARCH AND GOOGLE`)
    for (const l of seoText) lines.push(`  ${l}`)
  }
  if (narrative.actionItems.length > 0) {
    lines.push(``)
    lines.push(`ACTIONS`)
    narrative.actionItems.forEach((a, i) => lines.push(`  ${i + 1}. ${a}`))
  }
  lines.push(``)
  lines.push(`Open dashboard: https://kitchen.tarte.com.au/dashboard`)
  return lines.join("\n")
}

// ─── Helpers ───────────────────────────────────────────────────────

function formatDateRange(start: string, end: string): string {
  const s = new Date(`${start}T00:00:00`)
  const e = new Date(`${end}T00:00:00`)
  const sameMonth = s.getMonth() === e.getMonth()
  const sameYear = s.getFullYear() === e.getFullYear()
  const monthFmt: Intl.DateTimeFormatOptions = { month: "long" }
  const sMonth = s.toLocaleDateString("en-AU", monthFmt)
  const eMonth = e.toLocaleDateString("en-AU", monthFmt)
  if (sameMonth && sameYear) {
    return `${s.getDate()}–${e.getDate()} ${sMonth} ${e.getFullYear()}`
  }
  return `${s.getDate()} ${sMonth} – ${e.getDate()} ${eMonth} ${e.getFullYear()}`
}

function avgLabourPct(snapshot: WeeklyDigestSnapshot): number | null {
  const vals = snapshot.labour.perVenue
    .map((v) => v.overallPct)
    .filter((x): x is number => x != null)
  if (!vals.length) return null
  return vals.reduce((s, n) => s + n, 0) / vals.length
}

function avgCogsPct(snapshot: WeeklyDigestSnapshot): number | null {
  // Average across operational venues only: Burleigh + the combined
  // BH+TG row. The "(BH only, as-reported)" reference row is excluded
  // so it doesn't double-count Beach House.
  const vals = snapshot.cogs.perVenue
    .filter((v) => !/BH only|as-reported/i.test(v.venue))
    .map((v) => v.cogsPct)
    .filter((x): x is number => x != null)
  if (!vals.length) return null
  return vals.reduce((s, n) => s + n, 0) / vals.length
}
