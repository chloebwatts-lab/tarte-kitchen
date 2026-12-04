"use client"

/**
 * Functions: the dietary guide (Shawna's mockup "Dietary guide"): what each
 * requirement gets instead, by function style. Managers edit and add entries.
 */

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { saveGuide } from "@/lib/actions/fn"

export interface GuideView {
  id: string
  style: string
  requirement: string
  note: string
  sort: number
  updatedBy: string
}

const STYLE_ORDER = ["High Tea", "Family Lunch"]

const GUIDE_CSS = `
.fxg-tabs{display:flex;gap:6px;flex-wrap:wrap}
.fxg-tab{flex:1;min-width:110px;text-align:center;font-size:13px;padding:9px;border-radius:999px;background:#fff;border:0;color:var(--fx-ink);cursor:pointer}
.fxg-tab.on{background:var(--fx-ink);color:#fff}
.fxg-card{background:var(--fx-card);border-radius:16px;padding:13px 14px;display:flex;flex-direction:column;gap:4px}
.fxg-req{font-family:Georgia,serif;font-size:16px;font-weight:700}
.fxg-note{font-family:Georgia,serif;font-size:15px;line-height:1.35;white-space:pre-wrap}
.fxg-form{display:flex;flex-direction:column;gap:2px}
.fxg-err{background:var(--fx-redfill);color:var(--fx-red);border-radius:10px;padding:8px 10px;font-size:13px}
@media print{.fxg-tabs{display:none}}
`

function styleRank(s: string): number {
  const i = STYLE_ORDER.indexOf(s)
  return i === -1 ? STYLE_ORDER.length : i
}

export function DietaryGuide({ entries, manager }: { entries: GuideView[]; manager: boolean }) {
  const router = useRouter()
  const [busy, start] = useTransition()
  const [error, setError] = useState("")
  const styles = [...new Set([...STYLE_ORDER, ...entries.map((e) => e.style)])].sort((a, b) => styleRank(a) - styleRank(b) || a.localeCompare(b))
  const [style, setStyle] = useState(styles[0] ?? "High Tea")
  const [editing, setEditing] = useState<string | null>(null)
  const [editMode, setEditMode] = useState(false)
  const rows = entries.filter((e) => e.style === style).sort((a, b) => a.sort - b.sort || a.requirement.localeCompare(b.requirement))
  const canEdit = manager && editMode

  function save(id: string | null, v: { style: string; requirement: string; note: string; sort: number }) {
    setError("")
    start(async () => {
      const r = await saveGuide(id, v)
      if (!r.ok) {
        setError(r.error)
        return
      }
      setEditing(null)
      if (v.style !== style) setStyle(v.style)
      router.refresh()
    })
  }

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: GUIDE_CSS }} />
      <div className="fxg-tabs" role="tablist">
        {styles.map((s) => (
          <button key={s} type="button" role="tab" aria-selected={s === style} className={`fxg-tab${s === style ? " on" : ""}`} onClick={() => (setStyle(s), setEditing(null))}>
            {s}
          </button>
        ))}
      </div>
      {error && <div className="fxg-err">{error}</div>}
      {rows.length === 0 && <div className="fxg-card fx-mute">Nothing in the guide for {style} yet.</div>}
      {rows.map((e) => (
        <div key={e.id} className="fxg-card">
          {editing === e.id ? (
            <GuideForm initial={e} styles={styles} busy={busy} onCancel={() => setEditing(null)} onSave={(v) => save(e.id, v)} />
          ) : (
            <>
              <span className="fxg-req">{e.requirement}</span>
              {e.note ? <div className="fxg-note">{e.note}</div> : null}
              {canEdit && (
                <button type="button" className="fx-btn" style={{ alignSelf: "flex-start", minHeight: 32, padding: "4px 12px", fontSize: 13, marginTop: 4 }} onClick={() => setEditing(e.id)}>
                  Edit
                </button>
              )}
            </>
          )}
        </div>
      ))}
      {canEdit && (
        <div className="fxg-card">
          {editing === "new" ? (
            <GuideForm
              initial={{ style, requirement: "", note: "", sort: rows.length ? Math.max(...rows.map((r) => r.sort)) + 1 : 0 }}
              styles={styles}
              busy={busy}
              onCancel={() => setEditing(null)}
              onSave={(v) => save(null, v)}
            />
          ) : (
            <button type="button" className="fx-btn" style={{ alignSelf: "flex-start" }} onClick={() => setEditing("new")}>
              + Add an entry
            </button>
          )}
        </div>
      )}
      <div style={{ background: "#F1E9DC", borderRadius: 12, padding: "10px 12px", fontSize: 13 }}>Anything not listed: confirm the swap with the kitchen before promising it to the client.</div>
      {manager && (
        <button type="button" className={`fx-btn fx-noprint${editMode ? "" : " dark"}`} style={{ alignSelf: "flex-start" }} onClick={() => (setEditMode(!editMode), setEditing(null))}>
          {editMode ? "Done editing" : "Edit the guide"}
        </button>
      )}
    </>
  )
}

function GuideForm({
  initial,
  styles,
  busy,
  onSave,
  onCancel,
}: {
  initial: { style: string; requirement: string; note: string; sort: number }
  styles: string[]
  busy: boolean
  onSave: (v: { style: string; requirement: string; note: string; sort: number }) => void
  onCancel: () => void
}) {
  const [style, setStyle] = useState(initial.style)
  const [requirement, setRequirement] = useState(initial.requirement)
  const [note, setNote] = useState(initial.note)
  const [sort, setSort] = useState(String(initial.sort))
  return (
    <form
      className="fxg-form"
      onSubmit={(e) => {
        e.preventDefault()
        onSave({ style: style.trim(), requirement, note, sort: Math.round(Number(sort) || 0) })
      }}
    >
      <label className="fx-label">Requirement</label>
      <input className="fx-input" value={requirement} onChange={(e) => setRequirement(e.target.value)} placeholder="Gluten free" autoFocus />
      <label className="fx-label">What they get instead</label>
      <textarea className="fx-input" rows={4} value={note} onChange={(e) => setNote(e.target.value)} />
      <div style={{ display: "grid", gridTemplateColumns: "1fr 110px", gap: 8 }}>
        <div>
          <label className="fx-label">Style</label>
          <input className="fx-input" list="fxg-styles" value={style} onChange={(e) => setStyle(e.target.value)} />
          <datalist id="fxg-styles">
            {styles.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>
        <div>
          <label className="fx-label">Order</label>
          <input className="fx-input" inputMode="numeric" value={sort} onChange={(e) => setSort(e.target.value)} />
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        <button type="submit" className="fx-btn dark" disabled={busy}>Save</button>
        <button type="button" className="fx-btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}
