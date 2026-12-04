export const dynamic = "force-dynamic"

import Link from "next/link"
import { FnPage, Tag, metaLine } from "@/components/fn/ui"
import { db } from "@/lib/db"
import { calendarDiff, type CalendarDiff, type DiffFunction } from "@/lib/fn/calendar-diff"
import { getHome, type FnCard } from "@/lib/fn/data"
import { FN_PATH, addDays, clock, longDay, shortDay, validDay } from "@/lib/fn/shared"
import { getTeamCalendarEvents } from "@/lib/functions/calendar"

/**
 * Functions calendar (Shawna's iPad mockup "Calendar"): the month Monday
 * first, events coloured by venue, the chosen day, enquiries with no date,
 * what does not match the hello@ Google Calendar, and the month's totals.
 * Phone width: the panels stack under the grid and events shrink to dots.
 */

const CSS = `
.fc-top{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
.fc-nav{display:flex;gap:8px;align-items:center}
.fc-legend{display:flex;gap:10px;flex-wrap:wrap;font-size:12px;color:#fff;align-items:center}
.fc-legend span{display:flex;gap:5px;align-items:center}
.fc-key{width:10px;height:10px;border-radius:3px;display:inline-block;box-sizing:border-box}
.fc-main{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;align-items:start}
@media (min-width:900px){.fc-main{grid-template-columns:minmax(0,1fr) 300px}}
.fc-side{display:flex;flex-direction:column;gap:12px}
.fc-side .fx-card{display:flex;flex-direction:column;gap:7px}
.fc-head,.fc-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px}
.fc-head{font-size:11px;letter-spacing:.1em;color:#6E6E6A;font-weight:700;margin-bottom:5px}
.fc-cell{background:#fff;border-radius:10px;padding:5px;display:flex;flex-direction:column;gap:3px;min-height:104px;overflow:hidden;text-decoration:none;color:inherit;border:2px solid transparent;box-sizing:border-box}
.fc-cell.today{background:#F1E9DC}
.fc-cell.out{opacity:.4}
.fc-cell.sel{border-color:#3B3B3B}
.fc-n{font-family:Georgia,serif;font-weight:700;font-size:14px}
.fc-cell.today .fc-n{color:#9A6B12}
.fc-ev{font-size:11px;line-height:1.25;padding:3px 5px;border-radius:6px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word;box-sizing:border-box}
.fc-more{font-size:10px;color:#6E6E6A}
.fc-dots{display:none;gap:3px;flex-wrap:wrap;justify-content:center}
.fc-dot{width:7px;height:7px;border-radius:9px;display:inline-block;box-sizing:border-box}
.tg{background:#6F7F52;color:#fff}
.bh{background:#2E5C6E;color:#fff}
.bu{background:#7A5C3E;color:#fff}
.nv{background:#8E8A80;color:#fff}
.rv{background:#fff;color:#7A3A06;border:2px solid #B45309}
.cx{background:#E8E6E0;color:#6E6E6A;text-decoration:line-through}
.eq{background:#fff;color:#3B3B3B;border:1.5px dashed #6E6E6A}
.nb{background:#E7EEF0;color:#1F4555}
.fc-dot.nb{border:1px solid #7FA2AE}
.fc-dot.eq{border-color:#3B3B3B}
.fc-line{display:flex;justify-content:space-between;gap:8px;font-size:14px}
.fc-item{display:flex;flex-direction:column;gap:4px;padding-top:8px;border-top:1px solid #E8E6E0}
.fc-item:first-of-type{border-top:0;padding-top:0}
.fc-name{margin:0;font-family:Georgia,serif;font-size:18px}
@media (max-width:640px){
  .fc-cell{min-height:46px;padding:4px 2px;align-items:center;border-radius:8px}
  .fc-ev,.fc-more{display:none}
  .fc-dots{display:flex}
  .fc-head{font-size:9px;letter-spacing:.04em;text-align:center}
  .fc-grid,.fc-head{gap:3px}
}
`

type Style = "tg" | "bh" | "bu" | "nv" | "rv" | "cx" | "eq" | "nb"

interface CalItem {
  key: string
  date: string
  time: string
  label: string
  style: Style
}

const VENUE_STYLE: Record<string, Style> = { "Tea Garden": "tg", "Beach House": "bh", Burleigh: "bu" }

type MonthFn = Pick<FnCard, "id" | "name" | "date" | "arrive" | "start" | "finish" | "pax" | "kidsPax" | "venue" | "space" | "style" | "status" | "refs"> & {
  tag: FnCard["tag"] | "Cancelled"
  openFlags: number
  dietary: number
  allergies: number
}

function fnStyle(f: MonthFn): Style {
  if (f.status === "cancelled") return "cx"
  if (f.openFlags > 0) return "rv"
  if (f.status === "tbc") return "eq"
  return VENUE_STYLE[f.venue] ?? "nv"
}

function guests(f: { pax: number | null; kidsPax: number }): string {
  if (f.pax == null) return "guests TBC"
  return `${f.pax} guests${f.kidsPax ? ` + ${f.kidsPax} kids` : ""}`
}

export default async function FunctionsCalendar({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const sp = await searchParams
  const dParam = typeof sp.d === "string" ? validDay(sp.d) : ""
  const mParam = typeof sp.m === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.m) ? sp.m : dParam ? dParam.slice(0, 7) : ""
  const h = await getHome(mParam ? `${mParam}-01` : undefined)
  const today = h.today
  const monthStart = mParam ? `${mParam}-01` : `${today.slice(0, 7)}-01`
  const monthEnd = addDays(`${addDays(monthStart, 32).slice(0, 7)}-01`, -1)
  const inMonth = (day: string) => day >= monthStart && day <= monthEnd
  const monthName = new Date(`${monthStart}T12:00:00Z`).toLocaleDateString("en-AU", { month: "long", year: "numeric", timeZone: "UTC" })
  const monthOnly = new Date(`${monthStart}T12:00:00Z`).toLocaleDateString("en-AU", { month: "long", timeZone: "UTC" })
  const prevM = addDays(monthStart, -1).slice(0, 7)
  const nextM = addDays(monthStart, 32).slice(0, 7)

  // The home loader leaves cancelled functions out; the calendar shows them struck through.
  const cancelledRows = await db.fnFunction.findMany({
    where: { status: "cancelled", date: { gte: monthStart, lte: monthEnd } },
    select: { id: true, name: true, date: true, arrive: true, start: true, finish: true, pax: true, kidsPax: true, venue: true, space: true, style: true, status: true, refs: true },
  })
  const fns: MonthFn[] = [
    ...h.month,
    ...cancelledRows.map((f) => ({ ...f, tag: "Cancelled" as const, openFlags: 0, dietary: 0, allergies: 0 })),
  ].sort((a, b) => a.date.localeCompare(b.date) || (a.start || "99").localeCompare(b.start || "99"))
  const nbi = h.nbi.filter((g) => inMonth(g.date))
  const datedEnquiries = h.enquiries.filter((e) => validDay(e.date) && inMonth(e.date))
  const tbcEnquiries = h.enquiries.filter((e) => !validDay(e.date))

  const items: CalItem[] = [
    ...fns.map((f) => ({
      key: f.id,
      date: f.date,
      time: f.start,
      style: fnStyle(f),
      label:
        f.status === "tbc"
          ? `TBC: ${f.name}${f.pax ? ` · ${f.pax}` : ""}`
          : `${f.start ? clock(f.start) : "Time TBC"} ${f.name}${f.pax ? ` · ${f.pax}` : ""}`,
    })),
    ...nbi.map((g) => ({ key: g.ref, date: g.date, time: g.time, style: "nb" as const, label: `${clock(g.time)} NBI group · ${g.pax}` })),
    ...datedEnquiries.map((e) => ({
      key: e.id,
      date: e.date,
      time: "99",
      style: "eq" as const,
      label: `Enquiry: ${e.name} · ${e.pax ? `~${e.pax}` : "pax TBC"} · time TBC`,
    })),
  ]
  const itemsOn = (day: string) => items.filter((i) => i.date === day).sort((a, b) => (a.time || "99").localeCompare(b.time || "99"))

  // Month grid, Monday first.
  const first = new Date(`${monthStart}T12:00:00Z`)
  const lead = (first.getUTCDay() + 6) % 7
  const daysInMonth = Number(monthEnd.slice(8, 10))
  const cells: string[] = []
  for (let i = 0; i < Math.ceil((lead + daysInMonth) / 7) * 7; i++) cells.push(addDays(monthStart, i - lead))

  // The chosen day: ?d=, else today in this month, else the first day with something on.
  const selected =
    dParam && inMonth(dParam) ? dParam : inMonth(today) ? today : (items.map((i) => i.date).filter((d) => inMonth(d)).sort()[0] ?? "")
  const dayFns = selected ? fns.filter((f) => f.date === selected) : []
  const dayNbi = selected ? nbi.filter((g) => g.date === selected).sort((a, b) => a.time.localeCompare(b.time)) : []
  const dayEnq = selected ? datedEnquiries.filter((e) => e.date === selected) : []

  // Month totals.
  const confirmed = h.month.filter((f) => f.status === "confirmed")
  const totalGuests = confirmed.reduce((s, f) => s + (f.pax ?? 0) + (f.kidsPax ?? 0), 0)
  const awaiting = confirmed.filter((f) => f.tag === "Booked" || f.tag === "No invoice").length

  // Google Calendar cross-check, managers only, from today on (the past changes nothing).
  let diffs: CalendarDiff[] | null = null
  let diffNote = ""
  const diffFrom = monthStart > today ? monthStart : today
  if (h.me.manager) {
    if (monthEnd < today) diffNote = "This month has been and gone, so it is not compared."
    else {
      // A slow Google answer must not hold the page up: after 8 seconds it counts as not read.
      const events = await Promise.race([
        getTeamCalendarEvents(diffFrom, monthEnd).catch(() => null),
        new Promise<null>((done) => setTimeout(() => done(null), 8000)),
      ])
      if (events) {
        const asDiff = (f: MonthFn): DiffFunction => ({ id: f.id, name: f.name, date: f.date, start: f.start, arrive: f.arrive, pax: f.pax, kidsPax: f.kidsPax, venue: f.venue, space: f.space, status: f.status, refs: f.refs })
        diffs = calendarDiff({
          from: diffFrom,
          to: monthEnd,
          functions: fns.map(asDiff),
          events,
          others: [
            ...nbi.map((g) => ({ date: g.date, name: g.name, pax: g.pax, start: g.time })),
            ...datedEnquiries.map((e) => ({ date: e.date, name: e.name, pax: e.pax })),
          ],
        })
      }
      if (diffFrom > monthStart) diffNote = `Compared from ${shortDay(diffFrom)} on.`
    }
  }

  const pill = (href: string, text: string) => (
    <Link href={href} className="fx-pill">
      {text}
    </Link>
  )

  return (
    <FnPage
      title={monthName}
      back={FN_PATH}
      backLabel="Functions"
      actions={h.me.manager ? pill(`${FN_PATH}/review`, `Needs review${h.needs.flags ? ` (${h.needs.flags})` : ""}`) : undefined}
    >
      <style dangerouslySetInnerHTML={{ __html: CSS }} />

      <div className="fc-top">
        <span className="fc-nav">
          <Link href={`${FN_PATH}/calendar?m=${prevM}`} aria-label="Previous month" className="fx-btn" style={{ width: 40, padding: 0 }}>‹</Link>
          {monthStart.slice(0, 7) !== today.slice(0, 7) && <Link href={`${FN_PATH}/calendar`} className="fx-btn">This month</Link>}
          <Link href={`${FN_PATH}/calendar?m=${nextM}`} aria-label="Next month" className="fx-btn" style={{ width: 40, padding: 0 }}>›</Link>
        </span>
        <span className="fc-legend">
          <span><i className="fc-key tg" />Tea Garden</span>
          <span><i className="fc-key bh" />Beach House</span>
          <span><i className="fc-key rv" />Needs review</span>
          <span><i className="fc-key eq" />Enquiry or TBC</span>
          <span><i className="fc-key nb" />Now Book It group 10+</span>
          <span><i className="fc-key cx" />Cancelled</span>
        </span>
      </div>

      <div className="fc-main">
        <div className="fx-card" style={{ padding: 10 }}>
          <div className="fc-head" aria-hidden="true">
            {["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"].map((d) => <span key={d}>{d}</span>)}
          </div>
          <div className="fc-grid">
            {cells.map((day) => {
              const on = inMonth(day)
              const list = on ? itemsOn(day) : []
              const cls = ["fc-cell", day === today ? "today" : "", on ? "" : "out", day === selected ? "sel" : ""].filter(Boolean).join(" ")
              return (
                <Link
                  key={day}
                  href={`${FN_PATH}/calendar?m=${day.slice(0, 7)}&d=${day}`}
                  className={cls}
                  aria-label={`${longDay(day, today)}${list.length ? `, ${list.length} booked` : ""}`}
                  scroll={false}
                >
                  <span className="fc-n">{Number(day.slice(8, 10))}</span>
                  {list.slice(0, 4).map((i) => (
                    <span key={i.key} className={`fc-ev ${i.style}`}>{i.label}</span>
                  ))}
                  {list.length > 4 && <span className="fc-more">{list.length - 4} more</span>}
                  {list.length > 0 && (
                    <span className="fc-dots" aria-hidden="true">
                      {list.slice(0, 6).map((i) => <span key={i.key} className={`fc-dot ${i.style}`} />)}
                    </span>
                  )}
                </Link>
              )
            })}
          </div>
        </div>

        <div className="fc-side">
          <div className="fx-card">
            {selected ? (
              <>
                <span className="fx-caps gold">{longDay(selected, today)}</span>
                {dayFns.length + dayNbi.length + dayEnq.length === 0 && <span className="fx-mute">Nothing booked.</span>}
                {dayFns.map((f) => (
                  <div key={f.id} className="fc-item">
                    <h2 className="fc-name" style={f.status === "cancelled" ? { textDecoration: "line-through", color: "#6E6E6A" } : undefined}>{f.name}</h2>
                    <div className="fx-serif" style={{ fontSize: 16 }}>
                      {metaLine([f.start ? `${clock(f.start)}${f.finish ? ` to ${clock(f.finish)}` : ""}` : "Time TBC", guests(f)])}
                    </div>
                    <div className="fx-small">{metaLine([f.space || f.venue, f.style])}</div>
                    {f.dietary > 0 && (
                      <div className="fx-small">
                        {f.dietary} dietary{f.allergies ? `, ${f.allergies} with allergies` : ""}
                      </div>
                    )}
                    {h.me.manager && f.refs.length > 0 && <div className="fx-small fx-mute">{f.refs.join(", ")}</div>}
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <Tag tag={f.status === "cancelled" ? "Cancelled" : f.tag} />
                      {f.openFlags > 0 && <span className="fx-small" style={{ color: "#B45309" }}>Needs review</span>}
                    </div>
                    <Link href={`${FN_PATH}/${f.id}`} className="fx-btn gold" style={{ alignSelf: "flex-start" }}>Open function</Link>
                  </div>
                ))}
                {dayNbi.map((g) => (
                  <div key={g.ref} className="fc-item">
                    <b className="fx-serif">Now Book It group</b>
                    <div className="fx-small">{metaLine([clock(g.time), g.service, `${g.pax} guests`])}</div>
                  </div>
                ))}
                {dayEnq.map((e) => (
                  <div key={e.id} className="fc-item">
                    <b className="fx-serif">{e.name}</b>
                    <div className="fx-small">{metaLine(["Enquiry", "time TBC", e.pax ? `about ${e.pax}` : "pax TBC", e.space, e.statusWords])}</div>
                    {h.me.manager && <Link href={`${FN_PATH}/review#enquiries`} className="fx-small">See enquiries</Link>}
                  </div>
                ))}
              </>
            ) : (
              <span className="fx-mute">Tap a day to see what is on.</span>
            )}
          </div>

          {h.me.manager && (
            <div className="fx-card">
              <span className="fx-caps amber">Google Calendar differences</span>
              {diffNote && <span className="fx-small fx-mute">{diffNote}</span>}
              {monthEnd >= today &&
                (diffs === null ? (
                  <span style={{ fontSize: 13 }}>The hello@ calendar could not be read this time.</span>
                ) : diffs.length === 0 ? (
                  <span style={{ fontSize: 13 }}>Everything matches the hello@ calendar.</span>
                ) : (
                  diffs.map((d) =>
                    d.functionId ? (
                      <Link key={`${d.kind}:${d.functionId}:${d.calendarId}`} href={`${FN_PATH}/${d.functionId}`} style={{ fontSize: 13 }}>
                        {d.text}
                      </Link>
                    ) : (
                      <span key={`${d.kind}:${d.calendarId}`} style={{ fontSize: 13 }}>{d.text}</span>
                    )
                  )
                ))}
              <span className="fx-small fx-mute">Emails and invoices win. The calendar is a cross-check only.</span>
            </div>
          )}

          <div className="fx-card">
            <span className="fx-caps gold">Enquiries with date TBC ({tbcEnquiries.length})</span>
            {tbcEnquiries.length === 0 && <span className="fx-small fx-mute">None.</span>}
            {tbcEnquiries.slice(0, 15).map((e) => (
              <div key={e.id} style={{ fontSize: 13 }}>
                <b>{e.name}</b> · {e.dateText ? `"${e.dateText}"` : "date not set"} · {e.pax ? `~${e.pax}` : "pax TBC"}
              </div>
            ))}
            {tbcEnquiries.length > 15 && <span className="fx-small fx-mute">{tbcEnquiries.length - 15} more.</span>}
            <span className="fx-small fx-mute">Moves onto the calendar as soon as an email gives a date.</span>
            {h.me.manager && tbcEnquiries.length > 0 && <Link href={`${FN_PATH}/review#enquiries`} className="fx-small">See enquiries</Link>}
          </div>

          <div className="fx-card">
            <span className="fx-caps gold">{monthOnly}</span>
            <div className="fc-line"><span>Confirmed functions</span><b>{confirmed.length}</b></div>
            <div className="fc-line"><span>Guests</span><b>{totalGuests}</b></div>
            <div className="fc-line">
              <span>Awaiting deposit</span>
              <b style={{ color: awaiting ? "#B45309" : undefined }}>{awaiting}</b>
            </div>
          </div>
        </div>
      </div>

      <p style={{ margin: 0, fontSize: 11, color: "#fff" }}>
        Filled automatically from hello@ and accounts@.{h.scanLabel ? ` Last checked ${h.scanLabel}.` : " Not checked yet."}
      </p>
    </FnPage>
  )
}
