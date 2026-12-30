export const dynamic = "force-dynamic"

import Link from "next/link"
import { FnPage, Legend, Tag, VenueBar, metaLine, Dot } from "@/components/fn/ui"
import { MissingCheck } from "@/components/fn/MissingCheck"
import { getHome } from "@/lib/fn/data"
import { FN_PATH, addDays, clock, longDay, shortDay, validDay } from "@/lib/fn/shared"

/** Functions home (Shawna's mockup "Functions home"): needs a manager, next up, the month, the next 30 days. */
export default async function FunctionsHome({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const sp = await searchParams
  const m = typeof sp.m === "string" && /^\d{4}-\d{2}$/.test(sp.m) ? `${sp.m}-01` : undefined
  const h = await getHome(m)
  const monthStart = (m ?? h.today.slice(0, 7) + "-01").slice(0, 10)
  const monthName = new Date(`${monthStart}T12:00:00Z`).toLocaleDateString("en-AU", { month: "long", year: monthStart.slice(0, 4) === h.today.slice(0, 4) ? undefined : "numeric", timeZone: "UTC" })
  const prevM = addDays(monthStart, -1).slice(0, 7)
  const nextM = addDays(monthStart, 32).slice(0, 7)

  // Month grid, Monday first.
  const first = new Date(`${monthStart}T12:00:00Z`)
  const lead = (first.getUTCDay() + 6) % 7
  const daysInMonth = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  const cells: { day: string; n: number; inMonth: boolean }[] = []
  for (let i = 0; i < Math.ceil((lead + daysInMonth) / 7) * 7; i++) {
    const day = addDays(monthStart, i - lead)
    cells.push({ day, n: Number(day.slice(8, 10)), inMonth: day.slice(0, 7) === monthStart.slice(0, 7) })
  }
  const dotsFor = (day: string) => [
    ...h.month.filter((f) => f.date === day).map((f) => ({ key: f.id, venue: f.venue, dashed: f.status === "tbc" })),
    ...h.nbi.filter((g) => g.date === day).map((g) => ({ key: g.ref, venue: "nbi", dashed: false })),
    ...h.enquiries.filter((e) => e.date === day).map((e) => ({ key: e.id, venue: "", dashed: true })),
  ]

  // Coming up: functions, Now Book It groups and dated enquiries, next 30 days.
  type Row = { key: string; date: string; time: string; href?: string; name: string; meta: string; venue: string; dashed?: boolean; tag?: string; set?: string }
  const in30 = addDays(h.today, 30)
  const rows: Row[] = [
    ...h.upcoming.map((f) => ({
      key: f.id,
      date: f.date,
      time: f.start,
      href: `${FN_PATH}/${f.id}`,
      name: f.name,
      meta: metaLine([f.start ? clock(f.start) : "Time TBC", f.space || f.venue, f.style, f.pax ? `${f.pax}${f.kidsPax ? ` + ${f.kidsPax} kids` : ""}` : "pax TBC"]),
      venue: f.venue,
      dashed: f.status === "tbc",
      tag: f.status === "tbc" ? "TBC" : f.tag === "Booked" ? "" : f.tag,
    })),
    ...h.nbi.filter((g) => g.date >= h.today && g.date <= in30).map((g) => ({ key: g.ref, date: g.date, time: g.time, name: "Now Book It group", meta: metaLine([clock(g.time), g.service, g.pax]), venue: "nbi", tag: "" })),
    ...h.enquiries.filter((e) => e.date >= h.today && e.date <= in30).map((e) => ({ key: e.id, date: e.date, time: "", href: `${FN_PATH}/enquiries#${e.id}`, name: e.name, meta: metaLine(["Time TBC", e.space, e.pax ? `~${e.pax}` : "pax TBC"]), venue: "", dashed: true, tag: "Enquiry" })),
    ...h.setMenus.map((s) => ({ key: s.id, date: s.date, time: s.time, name: s.name, meta: metaLine([s.time ? clock(s.time) : "Time TBC", s.space, s.guests ? s.guests : "pax TBC"]), venue: /tea garden/i.test(s.space) ? "Tea Garden" : /burleigh/i.test(s.space) ? "Burleigh" : "Beach House", dashed: /PENDING/.test(s.label), set: s.label })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))

  const needs = h.needs
  const needCount = needs.flags + needs.overdue + needs.noReply + needs.todos
  const next = h.next

  return (
    <FnPage
      title="Functions"
      sub={`${longDay(h.today)} · ${h.upcoming.filter((f) => f.status === "confirmed").length} functions and ${h.enquiries.filter((e) => e.date >= h.today && e.date <= in30).length} enquiries in the next 30 days`}
      actions={
        <>
          <Link href={`${FN_PATH}/search`} className="fx-btn" aria-label="Search" style={{ width: 40, padding: 0 }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#3B3B3B" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
          </Link>
          <Link href="/staffaccess" className="fx-btn">Staff tools</Link>
        </>
      }
    >
      <div style={{ display: "flex", gap: 6, justifyContent: "center", alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ fontSize: 12, color: "#fff" }}>View:</span>
        <Link href={FN_PATH} className="fx-pill on">All</Link>
        <Link href={`${FN_PATH}/foh`} className="fx-pill">FOH</Link>
        <Link href={`${FN_PATH}/boh`} className="fx-pill">BOH</Link>
        <Link href={`${FN_PATH}/pastry`} className="fx-pill">Pastry</Link>
      </div>

      <div className="fx-card" style={{ background: "#FFF8EC", border: "1px solid #E9D9B8" }}>
        <b>Owners only for now.</b> This is the new Functions, filled from hello@ and accounts@ by itself. Staff do not see it, and it sends no alerts, until Shawna says yes to the first import. Georgia&apos;s app stays on beside it.
      </div>

      {h.me.manager && needCount > 0 && (
        <div className="fx-card" style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <span className="fx-caps amber">Needs a manager ({needCount})</span>
          {needs.flags > 0 && <NeedRow href={`${FN_PATH}/review`} text={`${needs.flags} function${needs.flags === 1 ? "" : "s"} to check`} />}
          {needs.overdue > 0 && <NeedRow href={`${FN_PATH}/invoices`} text={`${needs.overdue} invoice${needs.overdue === 1 ? "" : "s"} overdue`} />}
          {needs.noReply > 0 && <NeedRow href={`${FN_PATH}/review#enquiries`} text={`${needs.noReply} new enquir${needs.noReply === 1 ? "y" : "ies"}, no reply`} />}
          {needs.todos > 0 && <NeedRow href={`${FN_PATH}/todos`} text={`${needs.todos} to do${needs.todos === 1 ? "" : "s"}`} />}
        </div>
      )}

      {h.me.manager && h.missing && <MissingCheck items={h.missing.items ?? []} label={h.missing.label} calendarOk={h.missing.calendarOk !== false} />}

      {next && (
        <div className="fx-card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span className="fx-caps gold">Next up · {shortDay(next.date)}{next.start ? `, ${clock(next.start)}` : ""}</span>
          <h2 className="fx-serif" style={{ margin: 0, fontSize: 20 }}>{next.name}</h2>
          <div className="fx-serif" style={{ fontSize: 16 }}>{metaLine([next.space || next.venue, next.style, next.pax ? `${next.pax} guests` : "guests TBC", next.tag === "Booked" ? "" : next.tag.toLowerCase()])}</div>
          <Link href={`${FN_PATH}/${next.id}`} className="fx-btn gold" style={{ alignSelf: "flex-start" }}>Open function</Link>
        </div>
      )}

      <div className="fx-card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <Link href={`${FN_PATH}?m=${prevM}`} aria-label="Previous month" className="fx-btn" style={{ minHeight: 32, padding: "2px 10px" }}>‹</Link>
            <h3 className="fx-serif" style={{ margin: 0, fontSize: 18 }}>{monthName}</h3>
            <Link href={`${FN_PATH}?m=${nextM}`} aria-label="Next month" className="fx-btn" style={{ minHeight: 32, padding: "2px 10px" }}>›</Link>
          </span>
          <Link href={`${FN_PATH}/calendar?m=${monthStart.slice(0, 7)}`} style={{ fontSize: 13 }}>Full calendar</Link>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7,minmax(0,1fr))", gap: 3, fontSize: 10, letterSpacing: ".08em", color: "#6E6E6A", fontWeight: 700, textAlign: "center" }}>
          {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i}>{d}</span>)}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7,minmax(0,1fr))", gap: 3 }}>
          {cells.map((c) => {
            const dots = c.inMonth ? dotsFor(c.day) : []
            const isToday = c.day === h.today
            return (
              <Link
                key={c.day}
                href={`${FN_PATH}/calendar?m=${c.day.slice(0, 7)}&d=${c.day}`}
                style={{ borderRadius: 8, padding: "4px 0", display: "flex", flexDirection: "column", alignItems: "center", gap: 2, minHeight: 34, textDecoration: "none", background: isToday ? "#F1E9DC" : undefined, opacity: c.inMonth ? 1 : 0.35 }}
              >
                <span style={{ fontSize: 13, fontWeight: isToday ? 700 : 400, color: isToday ? "#9A6B12" : undefined }}>{c.n}</span>
                <span style={{ display: "flex", gap: 2, justifyContent: "center", height: 6 }}>
                  {dots.slice(0, 4).map((d) => <Dot key={d.key} venue={d.venue} dashed={d.dashed} />)}
                </span>
              </Link>
            )
          })}
        </div>
        <Legend />
      </div>

      <h3 className="fx-serif" style={{ margin: "4px 0 0", fontSize: 18, color: "#fff" }}>Coming up · next 30 days</h3>
      <div className="fx-card" style={{ padding: "4px 14px" }}>
        {rows.length === 0 ? (
          <p className="fx-mute">Nothing booked in the next 30 days.</p>
        ) : (
          rows.map((r) => {
            const body = (
              <>
                <div style={{ width: 46, flexShrink: 0, textAlign: "center" }}>
                  <div style={{ fontSize: 10, letterSpacing: ".08em", color: "#6E6E6A", fontWeight: 700 }}>{validDay(r.date) ? new Date(`${r.date}T12:00:00Z`).toLocaleDateString("en-AU", { weekday: "short", timeZone: "UTC" }).toUpperCase() : ""}</div>
                  <div className="fx-serif" style={{ fontWeight: 700, fontSize: 18 }}>{validDay(r.date) ? Number(r.date.slice(8, 10)) : "?"}</div>
                </div>
                <VenueBar venue={r.venue} dashed={r.dashed} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="fx-serif" style={{ fontWeight: 700, fontSize: 14 }}>{r.name}</div>
                  <div className="fx-small fx-mute">{r.meta}</div>
                </div>
                {r.set ? <span className={`fx-tag ${r.dashed ? "check" : "booked"}`} style={{ fontWeight: 700 }}>{r.set}</span> : r.tag ? <Tag tag={r.tag} /> : r.venue === "nbi" ? <span className="fx-tag nbi">NBI 10+</span> : null}
              </>
            )
            return r.href ? (
              <Link key={r.key} href={r.href} className="fx-row" style={{ textDecoration: "none" }}>{body}</Link>
            ) : (
              <div key={r.key} className="fx-row">{body}</div>
            )
          })
        )}
      </div>
      <Link href={`${FN_PATH}/calendar?m=${addDays(h.today, 31).slice(0, 7)}`} style={{ fontSize: 14, color: "#fff", textAlign: "center", textDecoration: "none" }}>
        See everything after {shortDay(in30)}
      </Link>

      <div className="fx-grid3">
        <Link href={`${FN_PATH}/numbers`} className="fx-tile">Order numbers</Link>
        <Link href={`${FN_PATH}/week`} className="fx-tile">Week print</Link>
        <Link href={`${FN_PATH}/packages`} className="fx-tile">Packages</Link>
        <Link href={`${FN_PATH}/dietary`} className="fx-tile">Dietary guide</Link>
        <Link href={`${FN_PATH}/setup`} className="fx-tile">Setup photos</Link>
        <Link href={`${FN_PATH}/past`} className="fx-tile">Past functions</Link>
        {h.me.manager && <Link href={`${FN_PATH}/review`} className="fx-tile">Manager review</Link>}
        {h.me.manager && <Link href={`${FN_PATH}/invoices`} className="fx-tile">Invoices</Link>}
        {h.me.manager && <Link href={`${FN_PATH}/enquiries`} className="fx-tile">Enquiries</Link>}
        {h.me.manager && <Link href={`${FN_PATH}/todos`} className="fx-tile">To dos</Link>}
        {h.me.manager && <Link href={`${FN_PATH}/new`} className="fx-tile">Add a function</Link>}
        <Link href={`${FN_PATH}/calendar`} className="fx-tile">Calendar</Link>
      </div>
      <p style={{ margin: 0, fontSize: 11, color: "#fff", textAlign: "center" }}>
        Filled automatically from hello@ and accounts@.{h.scanLabel ? ` Last checked ${h.scanLabel}.` : " Not checked yet."}
      </p>
    </FnPage>
  )
}

function NeedRow({ href, text }: { href: string; text: string }) {
  return (
    <Link href={href} style={{ textDecoration: "none", display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 15, minHeight: 36, borderTop: "1px solid #E8E6E0", paddingTop: 6 }}>
      <span>{text}</span>
      <span className="fx-mute">›</span>
    </Link>
  )
}
