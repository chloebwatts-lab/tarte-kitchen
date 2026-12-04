"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useOptimistic, useState, useTransition } from "react"
import type { getPrepLists } from "@/lib/fn/data"
import { tickOrderItem } from "@/lib/actions/fn"
import { freeList, qtyOf, type OrderLine } from "@/lib/fn/plan"
import { FN_PATH, addDays, brisbaneIso, clock, shortDay } from "@/lib/fn/shared"
import { metaLine } from "@/components/fn/ui"

/**
 * Shawna's "BOH kitchen list" and "Pastry bake list" mockups: every
 * confirmed function in the next 7 days with its lines for one station.
 * Anyone signed in ticks a line off (their name goes on it). Allergies from
 * the function's dietaries sit under each list. Print prints just the lists.
 */

export type PrepData = Awaited<ReturnType<typeof getPrepLists>>
type PrepFn = PrepData["functions"][number]
type Diet = PrepFn["dietary"][number]
type Tick = { id: string; done: boolean; doneBy: string; doneAt: string }

const CSS = `
.pl-tabs{display:flex;gap:6px}
.pl-tab{flex:1;text-align:center;text-decoration:none;font-size:13px;padding:9px;border-radius:999px;background:#fff;color:var(--fx-ink)}
.pl-tab.on{background:var(--fx-ink);color:#fff}
.pl-card{display:flex;flex-direction:column;gap:8px}
.pl-top{display:flex;justify-content:space-between;gap:8px;align-items:baseline}
.pl-h2{margin:0;font-size:19px;line-height:1.2}
.pl-ready{display:flex;flex-wrap:wrap;gap:6px}
.pl-due{font-size:12px;padding:3px 10px;border-radius:999px;background:var(--fx-goldfill);color:var(--fx-goldink);font-weight:600}
.pl-cat{margin-top:6px;display:flex;justify-content:space-between;gap:8px}
.pl-list{display:flex;flex-direction:column}
.pl-tick{display:flex;gap:12px;align-items:center;padding:8px 0;border-bottom:1px solid var(--fx-line);cursor:pointer;min-height:50px}
.pl-tick:last-child{border-bottom:0}
.pl-tick input{width:28px;height:28px;margin:0;flex-shrink:0;accent-color:#3D5A2A;cursor:pointer}
.pl-qty{min-width:36px;font-family:Georgia,serif;font-size:21px;text-align:right;flex-shrink:0}
.pl-text{flex:1;min-width:0;display:flex;flex-direction:column}
.pl-name{font-family:Georgia,serif;font-size:17px;line-height:1.25}
.pl-note{font-size:12px;margin-top:2px;color:#7A3A06}
.pl-by{font-size:11px;color:var(--fx-mute);margin-top:2px}
.pl-tick.done .pl-name,.pl-tick.done .pl-qty{text-decoration:line-through;color:var(--fx-mute)}
.pl-tick.plate{background:var(--fx-amberfill);border-radius:10px;padding:8px;margin:2px -8px;border-bottom:0}
.pl-tick.nosafe{background:var(--fx-redfill);border-radius:10px;padding:8px;margin:2px -8px;border-bottom:0}
.pl-tick.nosafe .pl-note,.pl-tick.nosafe .pl-qty{color:var(--fx-red);font-weight:700}
.pl-allergy{border:1px solid var(--fx-red);font-size:13px}
.pl-tot{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;text-align:center}
.pl-tot b{display:block;font-family:Georgia,serif;font-size:22px}
.pl-tot span{font-size:11px;color:var(--fx-mute)}
.pl-err{background:var(--fx-redfill);color:var(--fx-red);border-radius:12px;padding:10px 12px;font-size:14px}
.pl-printonly{display:none}
@media print{
  .pl-printonly{display:block;margin:0;font-size:12pt}
  .tk-root{background:#fff!important}
  .tk-root>.mx-auto{max-width:none!important;padding:0!important;margin:0!important}
  .pl-card{break-inside:avoid}
  .pl-tick{min-height:0;padding:5px 0;cursor:default}
  .pl-tick input{width:18px;height:18px}
}
`

const dueText = (due: string) => clock(due) || due
const isNoSafe = (l: OrderLine) => l.allergyPlate && l.allergyNote.startsWith("NO SAFE")
const tidy = (s: string) => s.replace(/\s*[\u2013\u2014]\s*/g, ", ")
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const hasCake = (extras: string) => /cake/i.test(extras)

/** "2 gluten free", "1 coeliac (gluten free) for Sam, own toaster". */
function dietWords(d: Diet): string {
  const free = freeList(d.allergens)
  const req = tidy(d.requirement.trim())
  const label = !req ? free || "dietary" : free && !req.toLowerCase().includes(free) ? `${req} (${free})` : req
  return `${d.count} ${label}${d.guest.trim() ? ` for ${d.guest.trim()}` : ""}${d.note.trim() ? `, ${tidy(d.note.trim())}` : ""}`
}

function placeOf(f: PrepFn): string {
  if (f.space && f.space !== f.venue) return f.venue ? `${f.venue}, ${f.space}` : f.space
  return f.venue
}

function groupsOf(lines: OrderLine[]) {
  const out: { category: string; lines: OrderLine[]; due: string }[] = []
  for (const l of lines) {
    let g = out.find((x) => x.category === l.category)
    if (!g) out.push((g = { category: l.category, lines: [], due: "" }))
    g.lines.push(l)
    if (!g.due && l.due) g.due = l.due
  }
  return out
}

export function PrepList({ role, data, today }: { role: "kitchen" | "pastry"; data: PrepData; today: string }) {
  const router = useRouter()
  const [, start] = useTransition()
  const [error, setError] = useState("")
  const [ticks, setTick] = useOptimistic<Record<string, Tick>, Tick>({}, (state, t) => ({ ...state, [t.id]: t }))

  const kitchen = role === "kitchen"
  const listWord = kitchen ? "Cook list" : "Bake list"
  const station = kitchen ? "the kitchen" : "pastry"

  function tick(l: OrderLine, done: boolean) {
    setError("")
    start(async () => {
      setTick({ id: l.id, done, doneBy: done ? data.me.name : "", doneAt: done ? brisbaneIso() : "" })
      const r = await tickOrderItem(l.id, done)
      if (!r.ok) {
        setError(r.error)
        return
      }
      router.refresh()
    })
  }

  const live = (l: OrderLine): OrderLine => (ticks[l.id] ? { ...l, ...ticks[l.id] } : l)
  const dayLabel = (day: string) => (day === today ? `Today, ${shortDay(day)}` : day === addDays(today, 1) ? `Tomorrow, ${shortDay(day)}` : shortDay(day))
  const doneWhen = (at: string) => {
    if (!at) return ""
    const t = clock(at.slice(11, 16))
    return at.slice(0, 10) === today ? t : `${shortDay(at.slice(0, 10))} ${t}`
  }

  const withLines = data.functions.filter((f) => f.lines.length > 0 || (!kitchen && hasCake(f.extras)))
  const without = data.functions.filter((f) => !withLines.includes(f))
  const guests = data.functions.reduce((s, f) => s + (f.pax ?? 0) + f.kidsPax, 0)
  const allergyGuests = data.functions.reduce((s, f) => s + f.dietary.filter((d) => d.allergens.length).reduce((n, d) => n + d.count, 0), 0)

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />

      <div className="fx-noprint" style={{ display: "flex", gap: 6, justifyContent: "center", alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ fontSize: 12, color: "#fff" }}>View:</span>
        <Link href={FN_PATH} className="fx-pill">All</Link>
        <Link href={`${FN_PATH}/foh`} className="fx-pill">FOH</Link>
        <Link href={`${FN_PATH}/boh`} className={`fx-pill${kitchen ? " on" : ""}`} aria-current={kitchen ? "page" : undefined}>BOH</Link>
        <Link href={`${FN_PATH}/pastry`} className={`fx-pill${kitchen ? "" : " on"}`} aria-current={kitchen ? undefined : "page"}>Pastry</Link>
      </div>

      <div className="pl-tabs fx-noprint">
        <Link href={`${FN_PATH}/pastry`} className={`pl-tab${kitchen ? "" : " on"}`}>Pastry bake list</Link>
        <Link href={`${FN_PATH}/boh`} className={`pl-tab${kitchen ? " on" : ""}`}>Kitchen cook list</Link>
      </div>

      <p className="pl-printonly" suppressHydrationWarning>
        <b>{kitchen ? "Kitchen cook list" : "Pastry bake list"}</b>, {shortDay(data.from)} to {shortDay(data.to)}. Printed {doneWhen(brisbaneIso())}.
      </p>

      {error && <div className="pl-err" role="alert">{error}</div>}

      {data.functions.length === 0 && (
        <div className="fx-card">
          <p className="fx-mute" style={{ margin: 0 }}>No confirmed functions in the next 7 days.</p>
        </div>
      )}

      {withLines.map((f) => {
        const lines = f.lines.map(live)
        const done = lines.filter((l) => l.done).length
        const groups = groupsOf(lines)
        const ready = groups.filter((g) => g.due)
        const allergy = f.dietary.filter((d) => d.allergens.length > 0)
        const other = f.dietary.filter((d) => d.allergens.length === 0)
        return (
          <div key={f.id} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div className="fx-card pl-card">
              <div className="pl-top">
                <span className="fx-caps gold">
                  {listWord} · {dayLabel(f.date)}
                </span>
                {lines.length > 0 && (
                  <span className="fx-small fx-mute">
                    {done} / {lines.length} done
                  </span>
                )}
              </div>
              <h2 className="fx-serif pl-h2">
                {f.name} · {f.pax ?? "?"} guests{f.kidsPax ? ` + ${f.kidsPax} kids` : ""}
              </h2>
              <div className="fx-small fx-mute" style={{ fontSize: 13 }}>
                {metaLine([placeOf(f), f.style, f.start ? `starts ${clock(f.start)}` : "time TBC"])}
              </div>
              {ready.length > 0 && (
                <div className="pl-ready">
                  {ready.map((g) => (
                    <span key={g.category} className="pl-due">
                      {g.category || "Items"} ready by {dueText(g.due)}
                    </span>
                  ))}
                </div>
              )}

              {lines.length === 0 ? (
                <p className="fx-mute" style={{ margin: 0, fontSize: 14 }}>No lines for {station} on this function.</p>
              ) : (
                groups.map((g) => (
                  <div key={g.category} className="pl-list">
                    {groups.length > 1 && (
                      <div className="pl-cat">
                        <span className="fx-caps">{g.category || "Items"}</span>
                      </div>
                    )}
                    {g.lines.map((l) => {
                      const noSafe = isNoSafe(l)
                      return (
                        <label key={l.id} className={`pl-tick${l.done ? " done" : ""}${noSafe ? " nosafe" : l.allergyPlate ? " plate" : ""}`}>
                          <input type="checkbox" checked={l.done} onChange={(e) => tick(l, e.target.checked)} aria-label={`${l.item} done`} />
                          <b className="pl-qty">{noSafe ? "!" : qtyOf(l)}</b>
                          <span className="pl-text">
                            <span className="pl-name">{l.item}</span>
                            {l.allergyPlate && l.allergyNote && <span className="pl-note">{l.allergyNote}</span>}
                            {l.done && l.doneBy && (
                              <span className="pl-by">
                                Done by {l.doneBy}
                                {l.doneAt ? `, ${doneWhen(l.doneAt)}` : ""}
                              </span>
                            )}
                          </span>
                        </label>
                      )
                    })}
                  </div>
                ))
              )}

              {allergy.length > 0 && (
                <div className="fx-allergy pl-allergy">
                  <b>Allergies:</b> {allergy.map(dietWords).join("; ")}. Label each plate.
                </div>
              )}
              {other.length > 0 && (
                <div className="fx-warn" style={{ fontSize: 13 }}>
                  <b>Dietary:</b> {other.map(dietWords).join("; ")}.
                </div>
              )}
              {data.me.manager && (
                <Link href={`${FN_PATH}/${encodeURIComponent(f.id)}/numbers`} className="fx-small fx-noprint" style={{ color: "var(--fx-goldink)" }}>
                  Order numbers for this function
                </Link>
              )}
            </div>

            {!kitchen && hasCake(f.extras) && (
              <div className="fx-card pl-card">
                <span className="fx-caps gold">Function cake · {dayLabel(f.date)}</span>
                <div className="fx-serif" style={{ fontWeight: 700, fontSize: 16 }}>{f.name}</div>
                <div className="fx-serif" style={{ fontSize: 16 }}>{tidy(f.extras)}</div>
                <div className="fx-small fx-mute">If this cake is also in Pastry Orders, count it once.</div>
              </div>
            )}
          </div>
        )
      })}

      {without.length > 0 && (
        <div className="fx-card pl-card">
          <span className="fx-caps">Nothing for {station} yet</span>
          {without.map((f) => (
            <div key={f.id} style={{ fontSize: 14 }}>
              {shortDay(f.date)} · <b>{f.name}</b> · {f.pax ?? "?"} guests{f.style ? ` · ${f.style}` : " · no package yet"}
              {data.me.manager && (
                <>
                  {" "}
                  <Link href={`${FN_PATH}/${encodeURIComponent(f.id)}/numbers`} className="fx-noprint" style={{ color: "var(--fx-goldink)", fontSize: 12 }}>
                    Order numbers
                  </Link>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {data.functions.length > 0 && (
        <div className="fx-card pl-card">
          <span className="fx-caps gold">This week totals</span>
          <div className="pl-tot">
            <div>
              <b>{guests}</b>
              <span>Guests</span>
            </div>
            <div>
              <b>{data.functions.length}</b>
              <span>{data.functions.length === 1 ? "Function" : "Functions"}</span>
            </div>
            <div>
              <b style={allergyGuests ? { color: "var(--fx-amber)" } : undefined}>{allergyGuests}</b>
              <span>{allergyGuests === 1 ? "Allergy guest" : "Allergy guests"}</span>
            </div>
          </div>
        </div>
      )}

      <div className="fx-noprint" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <button type="button" className="fx-btn gold" style={{ alignSelf: "flex-start" }} onClick={() => window.print()}>
          {kitchen ? "Print prep list" : "Print pastry sheet"}
        </button>
        <p style={{ margin: 0, fontSize: 11, color: "#fff" }}>
          {plural(withLines.length, "function")} with a {kitchen ? "cook" : "bake"} list in the next 7 days. Tick a line when it is made.
        </p>
      </div>
    </>
  )
}
