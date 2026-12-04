export const dynamic = "force-dynamic"

import Link from "next/link"
import { FnPage } from "@/components/fn/ui"
import { getWeek } from "@/lib/fn/data"
import { FN_PATH, addDays, brisbaneDay, clock, longDay, validDay, venueOf } from "@/lib/fn/shared"
import { PrintButton } from "./PrintButton"

/**
 * Week overview (Shawna's mockup "Week overview"): seven days from ?from=
 * (default today), functions and Now Book It groups of 10+, one row each,
 * "Nothing booked" for an empty day. Prints on one A4 landscape page.
 */

const CSS = `
.fw-table{table-layout:fixed;min-width:860px}
.fw-table td{font-size:14px}
.fw-day{font-family:Georgia,serif;font-weight:700;white-space:nowrap}
.fw-empty td{color:#6E6E6A}
.fw-nav{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
.fw-notes{font-size:13px}
.fw-tbc{color:#B45309}
@media print{
  @page{size:A4 landscape;margin:9mm}
  html,body{background:#fff!important}
  .tk-root{background:#fff!important;min-height:0!important}
  .tk-root>*:not(.mx-auto){display:none!important}
  .tk-root>.mx-auto{max-width:none!important;padding:0!important;margin:0!important}
  .fx{font-size:9pt!important;min-height:0!important}
  .fx-wrap{max-width:none!important;gap:6px!important}
  .fx-h1{font-size:16pt!important;text-align:left!important}
  .fx-sub{text-align:left!important;font-size:9pt!important}
  .fx-card{border:0!important;padding:0!important;border-radius:0!important}
  .fx-scroll{overflow:visible!important}
  .fw-table{min-width:0!important}
  .fw-table th{font-size:7pt!important;padding:3px 4px!important}
  .fw-table td{font-size:8.5pt!important;padding:3px 4px!important;line-height:1.2}
  .fw-notes{font-size:8pt!important}
  .fw-table tr{break-inside:avoid}
}
`

interface Row {
  key: string
  day: string
  time: string
  name: string
  venue: string
  pax: string
  notes: string
  href?: string
  tbc?: boolean
  empty?: boolean
}

function clip(t: string, max: number): string {
  const s = t.replace(/\s+/g, " ").trim()
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s
}

export default async function WeekOverview({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const sp = await searchParams
  const from = (typeof sp.from === "string" && validDay(sp.from)) || brisbaneDay()
  const w = await getWeek(from)
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i))

  const rows: Row[] = []
  let fnCount = 0
  let nbiCount = 0
  let guestCount = 0
  for (const day of days) {
    const dayRows: (Row & { sort: string })[] = []
    for (const f of w.functions.filter((x) => x.date === day)) {
      fnCount++
      guestCount += (f.pax ?? 0) + (f.kidsPax ?? 0)
      const diet = f.diets
        .map((d) => `${d.count} ${d.requirement || d.allergens.join(", ")}`.trim())
        .filter((t) => !/^\d+$/.test(t))
        .join(", ")
      const notes = [
        diet || (f.dietText ? `Dietaries: ${f.dietText}` : ""),
        f.arrive && f.arrive !== f.start ? `Guests arrive ${clock(f.arrive)}` : "",
        f.style,
        f.extras ?? "",
        f.setupNotes ?? "",
        f.status === "tbc" ? "Not confirmed yet" : "",
        f.openFlags > 0 ? "Needs review" : "",
      ]
        .map((t) => t.trim().replace(/[.\s]+$/, ""))
        .filter(Boolean)
        .join(". ")
      dayRows.push({
        key: f.id,
        href: `${FN_PATH}/${f.id}`,
        sort: f.start || "99",
        day,
        time: f.start ? clock(f.start) : "TBC",
        name: f.name,
        venue: f.space || f.venue,
        pax: f.pax == null ? "TBC" : `${f.pax}${f.kidsPax ? ` + ${f.kidsPax}` : ""}${f.openFlags > 0 || f.status === "tbc" ? "?" : ""}`,
        notes: clip(notes ? `${notes}.` : "", 220),
        tbc: f.status === "tbc" || f.openFlags > 0,
      })
    }
    for (const g of w.nbi.filter((x) => x.date === day)) {
      nbiCount++
      guestCount += g.pax
      const v = venueOf(g.service)
      dayRows.push({
        key: g.ref,
        sort: g.time || "99",
        day,
        time: clock(g.time),
        name: "Now Book It group",
        venue: v.space || v.venue,
        pax: String(g.pax),
        notes: clip(g.service, 120),
      })
    }
    dayRows.sort((a, b) => a.sort.localeCompare(b.sort))
    if (dayRows.length) rows.push(...dayRows)
    else rows.push({ key: `empty:${day}`, day, time: "", name: "Nothing booked", venue: "", pax: "", notes: "", empty: true })
  }

  const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", timeZone: "UTC" }).replace(",", "")
  // "Wednesday 2 to Tuesday 8 December"; the month on both ends when it changes.
  const fromLabel = from.slice(0, 7) === w.to.slice(0, 7) ? longDay(from).replace(/ [A-Za-z]+$/, "") : longDay(from)
  const range = `${fromLabel} to ${longDay(w.to)}`
  const counts = [
    `${fnCount} function${fnCount === 1 ? "" : "s"}`,
    `${nbiCount} Now Book It group${nbiCount === 1 ? "" : "s"}`,
    `${guestCount} guests`,
  ].join(", ")

  return (
    <FnPage title="Week overview" sub={`${range} · ${counts}`} back={FN_PATH} backLabel="Functions" actions={<PrintButton />}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="fw-nav fx-noprint">
        <Link href={`${FN_PATH}/week?from=${addDays(from, -7)}`} className="fx-btn">‹ Previous week</Link>
        {from !== brisbaneDay() && <Link href={`${FN_PATH}/week`} className="fx-btn">From today</Link>}
        <Link href={`${FN_PATH}/week?from=${addDays(from, 7)}`} className="fx-btn">Next week ›</Link>
      </div>
      <div className="fx-card fx-scroll" style={{ padding: "6px 14px" }}>
        <table className="fx-table fw-table">
          <colgroup>
            <col style={{ width: "9%" }} />
            <col style={{ width: "8%" }} />
            <col style={{ width: "24%" }} />
            <col style={{ width: "13%" }} />
            <col style={{ width: "7%" }} />
            <col style={{ width: "39%" }} />
          </colgroup>
          <thead>
            <tr>
              <th>Day</th>
              <th>Time</th>
              <th>Function</th>
              <th>Venue</th>
              <th>Pax</th>
              <th>Dietaries and notes</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const firstOfDay = i === 0 || rows[i - 1].day !== r.day
              return (
                <tr key={r.key} className={r.empty ? "fw-empty" : undefined}>
                  <td className="fw-day">{firstOfDay ? dayLabel(r.day) : ""}</td>
                  <td>{r.time}</td>
                  <td>
                    {r.href ? (
                      <Link href={r.href} style={{ textDecoration: "none", fontWeight: 600 }}>{r.name}</Link>
                    ) : (
                      r.name
                    )}
                  </td>
                  <td>{r.venue}</td>
                  <td className={r.tbc ? "fw-tbc" : undefined} style={{ fontWeight: 700 }}>{r.pax}</td>
                  <td className="fw-notes">{r.notes}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p style={{ margin: 0, fontSize: 11, color: "#fff" }}>Prints on one A4 landscape page. Cancelled functions are left off.</p>
    </FnPage>
  )
}
