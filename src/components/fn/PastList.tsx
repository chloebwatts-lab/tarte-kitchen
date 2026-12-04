"use client"

/**
 * Functions: a list of functions grouped by month, newest first, in the same
 * rows as the home screen's "Coming up". Used by Past functions (with a
 * filter box) and by Search.
 */

import { useState } from "react"
import Link from "next/link"
import { Tag, VenueBar, metaLine } from "@/components/fn/ui"
import type { FnCard } from "@/lib/fn/data"
import { FN_PATH, clock, dmy, validDay } from "@/lib/fn/shared"

function monthLabel(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return "Date TBC"
  return new Date(`${ym}-01T12:00:00Z`).toLocaleDateString("en-AU", { month: "long", year: "numeric", timeZone: "UTC" })
}

export function FnCardRow({ card: f }: { card: FnCard }) {
  const meta = metaLine([f.start ? clock(f.start) : "Time TBC", f.space || f.venue, f.style, f.pax ? `${f.pax}${f.kidsPax ? ` + ${f.kidsPax} kids` : ""}` : "pax TBC"])
  const tag = f.status === "tbc" ? "TBC" : f.tag === "Booked" ? "" : f.tag
  const ok = validDay(f.date)
  return (
    <Link href={`${FN_PATH}/${f.id}`} className="fx-row" style={{ textDecoration: "none" }}>
      <div style={{ width: 46, flexShrink: 0, textAlign: "center" }}>
        <div style={{ fontSize: 10, letterSpacing: ".08em", color: "#6E6E6A", fontWeight: 700 }}>{ok ? new Date(`${f.date}T12:00:00Z`).toLocaleDateString("en-AU", { weekday: "short", timeZone: "UTC" }).toUpperCase() : ""}</div>
        <div className="fx-serif" style={{ fontWeight: 700, fontSize: 18 }}>{ok ? Number(f.date.slice(8, 10)) : "?"}</div>
      </div>
      <VenueBar venue={f.venue} dashed={f.status === "tbc"} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="fx-serif" style={{ fontWeight: 700, fontSize: 14 }}>{f.name}</div>
        <div className="fx-small fx-mute">{meta}</div>
        {f.refs.length > 0 && <div className="fx-small fx-mute">{f.refs.join(", ")}</div>}
      </div>
      {tag ? <Tag tag={tag} /> : null}
    </Link>
  )
}

export function PastList({ cards, filter = true, empty = "Nothing here yet." }: { cards: FnCard[]; filter?: boolean; empty?: string }) {
  const [q, setQ] = useState("")
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = words.length
    ? cards.filter((f) => {
        const hay = [f.name, f.space, f.venue, f.style, f.refs.join(" "), dmy(f.date), monthLabel(f.date.slice(0, 7))].join(" ").toLowerCase()
        return words.every((w) => hay.includes(w))
      })
    : cards
  const months: { key: string; cards: FnCard[] }[] = []
  for (const f of shown) {
    const key = validDay(f.date) ? f.date.slice(0, 7) : ""
    const last = months[months.length - 1]
    if (last && last.key === key) last.cards.push(f)
    else months.push({ key, cards: [f] })
  }
  return (
    <>
      {filter && (
        <input className="fx-input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find by name, space, style or month" aria-label="Find a past function" style={{ borderRadius: 999, padding: "10px 16px" }} />
      )}
      {shown.length === 0 && <div className="fx-card fx-mute">{words.length ? "No match." : empty}</div>}
      {months.map((m, i) => (
        <section key={`${m.key}-${i}`} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <h3 className="fx-serif" style={{ margin: "4px 0 0", fontSize: 18, color: "#fff" }}>
            {monthLabel(m.key)} <span style={{ fontSize: 13, fontFamily: "inherit" }}>· {m.cards.length}</span>
          </h3>
          <div className="fx-card" style={{ padding: "4px 14px" }}>
            {m.cards.map((f) => (
              <FnCardRow key={f.id} card={f} />
            ))}
          </div>
        </section>
      ))}
    </>
  )
}
