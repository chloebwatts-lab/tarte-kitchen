"use client"

/**
 * Functions: the run sheet with big tick-offs (Shawna's FOH mockup), plus the
 * small pieces the FOH view and the run sheet page share: dietaries at the
 * table, the setup example photo and the print button. Anyone signed in can
 * tick a step off (their name goes on it); managers add, edit and remove steps
 * when `editable` is on.
 */

import { useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { removeRunItem, saveRunItem, tickRunItem } from "@/lib/actions/fn"
import { allergenLabel, freeLabel } from "@/lib/fn/plan"
import { FN_PATH, VENUE_COLOURS, brisbaneDay, brisbaneIso, clock, shortDay } from "@/lib/fn/shared"

export interface RunItemView {
  id: string
  time: string
  title: string
  detail: string
  done: boolean
  doneBy: string
  doneAt: string
  sort: number
}

export interface DietView {
  id: string
  count: number
  guest: string
  requirement: string
  allergens: string[]
  note: string
}

const RUN_CSS = `
.fxr-item{display:flex;gap:8px;align-items:flex-start;border-bottom:1px solid var(--fx-line,#E8E6E0);padding:12px 0}
.fxr-item:last-child{border-bottom:0}
.fxr-tick{display:flex;gap:12px;align-items:flex-start;flex:1;min-width:0;cursor:pointer;font-size:15px}
.fxr-tick input{width:28px;height:28px;flex-shrink:0;margin:0;accent-color:#3D5A2A;cursor:pointer}
.fxr-time{width:58px;flex-shrink:0;font-weight:700;padding-top:3px}
.fxr-text{flex:1;min-width:0;padding-top:3px;white-space:pre-wrap;overflow-wrap:anywhere}
.fxr-item.done .fxr-title{text-decoration:line-through;color:var(--fx-mute,#6E6E6A)}
.fxr-who{display:block;font-size:12px;color:var(--fx-green,#3D5A2A);margin-top:3px}
.fxr-detail{display:block;font-size:13px;color:var(--fx-mute,#6E6E6A);margin-top:2px}
.fxr-edit{min-height:34px;padding:4px 12px;font-size:13px}
.fxr-form{display:flex;flex-direction:column;gap:6px;background:#F4F2EC;border-radius:12px;padding:10px;margin:8px 0}
.fxr-err{background:var(--fx-redfill,#FCE9E7);color:var(--fx-red,#B42318);border-radius:10px;padding:8px 10px;font-size:13px}
.fxr-chip{font-size:11px;padding:3px 9px;border-radius:999px;background:#F1E9DC;display:inline-block}
.fxr-chip.venue{color:#fff}
.fxr-setup{white-space:pre-wrap;background:#F1E9DC;border-radius:10px;padding:9px 11px;font-size:14px}
.fxr-photo{width:100%;max-height:320px;object-fit:cover;border-radius:12px;display:block;background:#E8E6E0}
.fxr-nophoto{height:110px;border-radius:12px;border:1px dashed #C9C6BD;display:flex;align-items:center;justify-content:center;font-size:13px;color:#6E6E6A;text-align:center;padding:0 12px}
@media print{
  body.fxr-print-one .fxr-fn:not(.fxr-print-this){display:none!important}
  .fxr-tick input{width:16px;height:16px}
  .fxr-photo{max-height:200px}
}
`

export function RunSheetStyle() {
  return <style dangerouslySetInnerHTML={{ __html: RUN_CSS }} />
}

type Result = { ok: true; id?: string } | { ok: false; error: string }

/** "9:30", "09:30", "9:30am", "1:30pm", "1:30" (a function at 1:30 is the afternoon) -> minutes. */
function timeMin(s: string): number | null {
  const m = s.trim().toLowerCase().match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?/)
  if (!m) return null
  let h = Number(m[1])
  const min = Number(m[2] ?? 0)
  if (h > 23 || min > 59) return null
  if (m[3] === "pm" && h < 12) h += 12
  else if (m[3] === "am" && h === 12) h = 0
  else if (!m[3] && h >= 1 && h <= 6) h += 12
  return h * 60 + min
}

/** Where a new step goes so it lands in time order (same sort as the last earlier step; it was made later, so it sits after it). */
function sortFor(time: string, items: RunItemView[]): number | undefined {
  const t = timeMin(time)
  if (t == null || !items.length) return undefined
  let before: RunItemView | null = null
  for (const i of items) {
    const m = timeMin(i.time)
    if (m != null && m <= t) before = i
  }
  if (before) return before.sort
  return items[0].sort - 1
}

/** "13:30" -> "1:30", "09:30" -> "9:30" (as Shawna's run sheet reads); free text as typed. */
function showTime(t: string): string {
  const m = t.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/)
  if (!m) return t
  const h = Number(m[1])
  return `${h > 12 ? h - 12 : h === 0 ? 12 : h}:${m[2]}`
}

/** "at 10:52am", "at 10:52am on Fri 4 Dec" (Brisbane time, whatever zone the stamp was written in). */
function stamp(raw: string): string {
  if (!raw) return ""
  const iso = Number.isNaN(Date.parse(raw)) ? raw : brisbaneIso(new Date(raw))
  const day = iso.slice(0, 10)
  const t = clock(iso.slice(11, 16))
  return `${t ? ` at ${t}` : ""}${day && day !== brisbaneDay() ? ` on ${shortDay(day)}` : ""}`
}

/** Georgia's app kept a login id, not a name. */
function whoTicked(by: string): string {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(by) ? "Ticked off in Georgia's app" : `Ticked off by ${by}`
}

export function RunSheet({ functionId, items, me, editable = false }: { functionId: string; items: RunItemView[]; me: { name: string; manager: boolean }; editable?: boolean }) {
  const router = useRouter()
  const [, start] = useTransition()
  const [error, setError] = useState("")
  const [local, setLocal] = useState<Record<string, { done: boolean; by: string; at: string }>>({})
  const [seen, setSeen] = useState(items)
  const [editing, setEditing] = useState<string | null>(null)
  if (seen !== items) {
    setSeen(items)
    setLocal({})
  }
  const canEdit = editable && me.manager
  const view = items.map((i) => (local[i.id] ? { ...i, done: local[i.id].done, doneBy: local[i.id].by, doneAt: local[i.id].at } : i))
  const doneN = view.filter((i) => i.done).length

  function tick(i: RunItemView, done: boolean) {
    setError("")
    setLocal((l) => ({ ...l, [i.id]: { done, by: done ? me.name : "", at: done ? brisbaneIso() : "" } }))
    start(async () => {
      const r = await tickRunItem(i.id, done)
      if (!r.ok) {
        setError(r.error)
        setLocal((l) => {
          const c = { ...l }
          delete c[i.id]
          return c
        })
        return
      }
      router.refresh()
    })
  }

  function run(fn: () => Promise<Result>, after?: () => void) {
    setError("")
    start(async () => {
      const r = await fn()
      if (!r.ok) {
        setError(r.error)
        return
      }
      after?.()
      router.refresh()
    })
  }

  return (
    <div className="fx-card" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <RunSheetStyle />
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <span className="fx-caps gold">Run sheet</span>
        <span className="fx-small fx-mute">{items.length ? `${doneN} / ${items.length} done` : ""}</span>
      </div>
      {error && <div className="fxr-err">{error}</div>}
      {view.length === 0 && <p className="fx-mute" style={{ margin: "6px 0" }}>No run sheet yet.{canEdit ? " Add the first step below." : " A manager adds the steps."}</p>}
      {view.map((i) =>
        editing === i.id ? (
          <StepForm
            key={i.id}
            initial={i}
            onCancel={() => setEditing(null)}
            onSave={(v) => run(() => saveRunItem(functionId, i.id, v), () => setEditing(null))}
            onRemove={() => {
              if (window.confirm(`Remove "${i.title}" from the run sheet?`)) run(() => removeRunItem(i.id), () => setEditing(null))
            }}
          />
        ) : (
          <div key={i.id} className={`fxr-item${i.done ? " done" : ""}`}>
            <label className="fxr-tick">
              <input type="checkbox" checked={i.done} onChange={(e) => tick(i, e.target.checked)} aria-label={`${i.time} ${i.title}`.trim()} />
              <span className="fxr-time">{showTime(i.time)}</span>
              <span className="fxr-text">
                <span className="fxr-title">{i.title}</span>
                {i.detail ? <span className="fxr-detail">{i.detail}</span> : null}
                {i.done && i.doneBy ? <span className="fxr-who">{whoTicked(i.doneBy)}{stamp(i.doneAt)}</span> : null}
              </span>
            </label>
            {canEdit && (
              <button type="button" className="fx-btn fxr-edit fx-noprint" onClick={() => setEditing(i.id)}>
                Edit
              </button>
            )}
          </div>
        ),
      )}
      {canEdit &&
        (editing === "new" ? (
          <StepForm
            initial={{ time: "", title: "", detail: "" }}
            onCancel={() => setEditing(null)}
            onSave={(v) => run(() => saveRunItem(functionId, null, { ...v, sort: sortFor(v.time, items) }), () => setEditing(null))}
          />
        ) : (
          <button type="button" className="fx-btn fx-noprint" style={{ alignSelf: "flex-start", marginTop: 6 }} onClick={() => setEditing("new")}>
            + Add a step
          </button>
        ))}
    </div>
  )
}

function StepForm({ initial, onSave, onCancel, onRemove }: { initial: { time: string; title: string; detail: string }; onSave: (v: { time: string; title: string; detail: string }) => void; onCancel: () => void; onRemove?: () => void }) {
  const [time, setTime] = useState(initial.time)
  const [title, setTitle] = useState(initial.title)
  const [detail, setDetail] = useState(initial.detail)
  return (
    <form
      className="fxr-form fx-noprint"
      onSubmit={(e) => {
        e.preventDefault()
        onSave({ time, title, detail })
      }}
    >
      <div style={{ display: "flex", gap: 8 }}>
        <div style={{ width: 90 }}>
          <label className="fx-label">Time</label>
          <input className="fx-input" value={time} onChange={(e) => setTime(e.target.value)} placeholder="10:45" />
        </div>
        <div style={{ flex: 1 }}>
          <label className="fx-label">Step</label>
          <input className="fx-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Guests arrive. Sparkling on arrival" autoFocus />
        </div>
      </div>
      <label className="fx-label">More detail (optional)</label>
      <textarea className="fx-input" rows={2} value={detail} onChange={(e) => setDetail(e.target.value)} />
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 4 }}>
        <button type="submit" className="fx-btn dark">Save</button>
        <button type="button" className="fx-btn" onClick={onCancel}>Cancel</button>
        {onRemove && (
          <button type="button" className="fx-btn amber" style={{ marginLeft: "auto" }} onClick={onRemove}>
            Remove
          </button>
        )}
      </div>
    </form>
  )
}

/** Prints the page; with `target`, only that function's block (FOH view with several functions). */
export function PrintButton({ target, label = "Print run sheet", className = "fx-btn gold" }: { target?: string; label?: string; className?: string }) {
  return (
    <button
      type="button"
      className={`${className} fx-noprint`}
      onClick={() => {
        const el = target ? document.getElementById(target) : null
        if (el) {
          document.body.classList.add("fxr-print-one")
          el.classList.add("fxr-print-this")
        }
        const clean = () => {
          document.body.classList.remove("fxr-print-one")
          el?.classList.remove("fxr-print-this")
        }
        window.addEventListener("afterprint", clean, { once: true })
        window.print()
        setTimeout(clean, 60_000)
      }}
    >
      {label}
    </button>
  )
}

function dietLabel(d: DietView): string {
  return d.requirement || d.allergens.map(freeLabel).join(", ") || "Dietary"
}

/** An allergy, not a preference: any allergen ticked (vegetarian is a diet), or the words say so. */
function isAllergy(d: DietView): boolean {
  return d.allergens.some((a) => a !== "vegetarian") || /allerg|anaphyla|coeliac|celiac|epipen/i.test(`${d.requirement} ${d.note}`)
}

export function DietaryAtTable({ diets, dietText }: { diets: DietView[]; dietText: string }) {
  const totals = new Map<string, number>()
  for (const d of diets) totals.set(dietLabel(d), (totals.get(dietLabel(d)) ?? 0) + d.count)
  const summary = [...totals.entries()].map(([label, n]) => `${n} ${label}`).join(" · ")
  const allergies = diets.filter(isAllergy)
  const others = diets.filter((d) => !isAllergy(d) && (d.guest || d.note))
  return (
    <div className="fx-card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <span className="fx-caps gold">Dietaries at the table</span>
      {diets.length === 0 && !dietText && <span className="fx-mute">No dietaries given.</span>}
      {diets.length === 0 && dietText && (
        <div className="fx-warn" style={{ whiteSpace: "pre-wrap" }}>
          <b>From the booking:</b> {dietText}
        </div>
      )}
      {summary && <div className="fx-serif" style={{ fontSize: 16 }}>{summary}</div>}
      {allergies.map((d) => {
        const more = [d.guest, d.note].filter(Boolean).join(". ")
        return (
          <div key={d.id} className="fx-allergy" style={{ fontSize: 14 }}>
            <b>
              {d.count > 1 ? `${d.count} x ` : ""}
              {dietLabel(d)}:
            </b>{" "}
            {more || (d.allergens.length ? `no ${d.allergens.map(allergenLabel).join(", ").toLowerCase()}` : "check with the kitchen")}
          </div>
        )
      })}
      {others.map((d) => (
        <div key={d.id} className="fx-small">
          <b>{dietLabel(d)}:</b> {[d.guest, d.note].filter(Boolean).join(". ")}
        </div>
      ))}
    </div>
  )
}

export function SetupExample({ photo, style }: { photo: { image: string; caption: string } | null; style: string }) {
  return (
    <div className="fx-card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <span className="fx-caps gold">Setup example</span>
      {photo ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="fxr-photo" src={photo.image} alt={photo.caption || `${style} setup`} loading="lazy" />
          {photo.caption ? <div style={{ fontSize: 14 }}>{photo.caption}</div> : null}
        </>
      ) : (
        <div className="fxr-nophoto">No setup photo for {style || "this style"} yet.</div>
      )}
      <Link href={`${FN_PATH}/setup`} className="fx-small fx-mute fx-noprint">
        All setup photos
      </Link>
    </div>
  )
}

export interface FunctionHeadView {
  name: string
  date: string
  venue: string
  space: string
  style: string
  pax: number | null
  kidsPax: number
  arrive: string
  start: string
  finish: string
  setupNotes: string
}

/** Name, where, guests, times and the setup notes, highlighted (FOH mockup). */
export function FunctionHead({ f, showDate, href }: { f: FunctionHeadView; showDate?: boolean; href?: string }) {
  const where = [f.venue, f.space && f.space !== f.venue ? f.space : ""].filter(Boolean).join(" · ")
  const times = f.start ? `${clock(f.start)}${f.finish ? ` to ${clock(f.finish)}` : ""}` : "Time TBC"
  return (
    <div className="fx-card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {showDate && <span className="fx-caps gold">{shortDay(f.date)}</span>}
      <h2 className="fx-serif" style={{ margin: 0, fontSize: 20 }}>
        {href ? (
          <Link href={href} style={{ textDecoration: "none" }}>
            {f.name}
          </Link>
        ) : (
          f.name
        )}
      </h2>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {where && (
          <span className="fxr-chip venue" style={{ background: VENUE_COLOURS[f.venue] ?? "#8E8A80" }}>
            {where}
          </span>
        )}
        <span className="fxr-chip">{f.pax ? `${f.pax} guests${f.kidsPax ? ` + ${f.kidsPax} kids` : ""}` : "Guests TBC"}</span>
        <span className="fxr-chip">{times}</span>
        {f.arrive && <span className="fxr-chip">Guests arrive {clock(f.arrive)}</span>}
        {f.style && <span className="fxr-chip">{f.style}</span>}
      </div>
      {f.setupNotes ? (
        <div className="fxr-setup">
          <b>Setup.</b> {f.setupNotes}
        </div>
      ) : (
        <span className="fx-small fx-mute">No setup notes.</span>
      )}
    </div>
  )
}
