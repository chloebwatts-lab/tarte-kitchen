"use client"

/**
 * Functions: every enquiry, open first (Georgia's Enquiries and Log enquiry).
 * Managers add one by hand, edit it, open the hello@ email and make it a
 * function once it is locked in.
 */

import { useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { enquiryToFunction, saveEnquiry } from "@/lib/actions/fn"
import { ENQUIRY_STATUS_WORDS } from "@/lib/fn/match"
import { FN_PATH, brisbaneDay, daysBetween, helloThreadLink, shortDay, validDay } from "@/lib/fn/shared"
import { metaLine } from "@/components/fn/ui"

export interface EnquiryView {
  id: string
  name: string
  eventType: string
  pax: number | null
  date: string
  dateText: string
  time: string
  space: string
  status: string
  statusWords: string
  notes: string
  receivedAt: string
  threadId: string
  email: string
  functionId: string
}

type Draft = { name: string; eventType: string; pax: string; date: string; dateText: string; space: string; status: string; notes: string }

const CLOSED = ["booked", "declined"]
const STATUS_CLASS: Record<string, string> = {
  new: "check",
  replied: "booked",
  package_sent: "booked",
  quote_sent: "booked",
  deposit_paid: "paid",
  booked: "paid",
  declined: "cancelled",
}
const SPACES = ["Tea Garden", "The Hideout", "The Restaurant", "Burleigh"]

const ENQ_CSS = `
.fxe-item{display:flex;flex-direction:column;gap:6px;scroll-margin-top:16px}
.fxe-item:target{outline:3px solid var(--fx-gold);outline-offset:2px}
.fxe-top{display:flex;justify-content:space-between;gap:8px;align-items:flex-start}
.fxe-notes{font-size:14px;white-space:pre-wrap;overflow-wrap:anywhere;background:#F4F2EC;border-radius:10px;padding:8px 10px}
.fxe-actions{display:flex;gap:8px;flex-wrap:wrap}
.fxe-actions .fx-btn{min-height:36px;padding:6px 14px;font-size:13px}
.fxe-form{display:flex;flex-direction:column;gap:2px}
.fxe-two{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.fxe-err{background:var(--fx-redfill);color:var(--fx-red);border-radius:10px;padding:8px 10px;font-size:13px}
`

function toDraft(e?: EnquiryView): Draft {
  return { name: e?.name ?? "", eventType: e?.eventType ?? "", pax: e?.pax == null ? "" : String(e.pax), date: e?.date ?? "", dateText: e?.dateText ?? "", space: e?.space ?? "", status: e?.status ?? "new", notes: e?.notes ?? "" }
}

function whenText(e: EnquiryView): string {
  if (validDay(e.date)) return shortDay(e.date) + (e.date.slice(0, 4) !== brisbaneDay().slice(0, 4) ? ` ${e.date.slice(0, 4)}` : "")
  return e.dateText || "Date not set"
}

function received(e: EnquiryView, today: string): string {
  const day = validDay(e.receivedAt)
  if (!day) return ""
  const n = daysBetween(day, today)
  const ago = n <= 0 ? "today" : n === 1 ? "yesterday" : `${n} days ago`
  return `Came in ${shortDay(day)}, ${ago}`
}

export function EnquiryList({ enquiries, manager }: { enquiries: EnquiryView[]; manager: boolean }) {
  const router = useRouter()
  const [busy, start] = useTransition()
  const [error, setError] = useState<{ id: string; text: string } | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const today = brisbaneDay()
  const open = enquiries.filter((e) => !CLOSED.includes(e.status))
  const closed = enquiries.filter((e) => CLOSED.includes(e.status))

  /** Sends only what changed (plus the name), so the inbox scan keeps filling the fields nobody touched. */
  function save(id: string | null, d: Draft, before?: Draft) {
    const pax = d.pax.trim() === "" ? null : Number(d.pax)
    if (pax != null && (!Number.isFinite(pax) || pax < 0)) return setError({ id: id ?? "new", text: "Guests must be a number." })
    setError(null)
    const changed = (k: keyof Draft) => !before || before[k] !== d[k]
    const patch: Parameters<typeof saveEnquiry>[1] = { name: d.name }
    if (changed("eventType")) patch.eventType = d.eventType
    if (changed("pax")) patch.pax = pax
    if (changed("date")) patch.date = d.date
    if (changed("dateText")) patch.dateText = d.dateText
    if (changed("space")) patch.space = d.space
    if (changed("status")) patch.status = d.status
    if (changed("notes")) patch.notes = d.notes
    start(async () => {
      const r = await saveEnquiry(id, patch)
      if (!r.ok) {
        setError({ id: id ?? "new", text: r.error })
        return
      }
      setEditing(null)
      router.refresh()
    })
  }

  function makeFunction(e: EnquiryView) {
    if (!window.confirm(`Make "${e.name}" a function? The enquiry is marked booked.`)) return
    setError(null)
    start(async () => {
      const r = await enquiryToFunction(e.id)
      if (!r.ok) {
        setError({ id: e.id, text: r.error })
        return
      }
      if (r.id) router.push(`${FN_PATH}/${r.id}`)
      else router.refresh()
    })
  }

  const item = (e: EnquiryView) => {
    const mail = manager ? helloThreadLink(e.threadId) : ""
    const days = validDay(e.receivedAt) ? daysBetween(validDay(e.receivedAt), today) : 0
    return (
      <div key={e.id} id={e.id} className="fx-card fxe-item">
        {editing === e.id ? (
          <EnquiryForm initial={toDraft(e)} busy={busy} onCancel={() => setEditing(null)} onSave={(d) => save(e.id, d, toDraft(e))} />
        ) : (
          <>
            <div className="fxe-top">
              <b className="fx-serif" style={{ fontSize: 16 }}>{e.name}</b>
              <span className={`fx-tag ${e.status === "new" && days >= 2 ? "overdue" : STATUS_CLASS[e.status] ?? "booked"}`}>{e.statusWords || ENQUIRY_STATUS_WORDS[e.status] || e.status}</span>
            </div>
            <div className="fx-small">{metaLine([e.eventType, e.pax ? `~${e.pax} guests` : "guests not set", whenText(e), e.time, e.space])}</div>
            {e.receivedAt && <div className="fx-small fx-mute">{received(e, today)}</div>}
            {manager && e.email && <div className="fx-small fx-mute">{e.email}</div>}
            {e.notes ? <div className="fxe-notes">{e.notes}</div> : null}
            {manager && (
              <div className="fxe-actions">
                <button type="button" className="fx-btn" onClick={() => (setEditing(e.id), setError(null))}>Edit</button>
                {e.functionId ? (
                  <Link href={`${FN_PATH}/${e.functionId}`} className="fx-btn gold">Open function</Link>
                ) : e.status !== "declined" ? (
                  <button type="button" className="fx-btn gold" disabled={busy} onClick={() => makeFunction(e)}>Make it a function</button>
                ) : null}
                {mail && (
                  <a href={mail} target="_blank" rel="noopener noreferrer" className="fx-btn">Open email</a>
                )}
              </div>
            )}
          </>
        )}
        {error?.id === e.id && <div className="fxe-err">{error.text}</div>}
      </div>
    )
  }

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: ENQ_CSS }} />
      {manager &&
        (editing === "new" ? (
          <div className="fx-card fxe-item">
            <span className="fx-caps gold">New enquiry</span>
            <EnquiryForm initial={toDraft()} busy={busy} onCancel={() => setEditing(null)} onSave={(d) => save(null, d)} />
            {error?.id === "new" && <div className="fxe-err">{error.text}</div>}
          </div>
        ) : (
          <button type="button" className="fx-btn dark" style={{ alignSelf: "flex-start" }} onClick={() => (setEditing("new"), setError(null))}>
            + Add an enquiry
          </button>
        ))}
      <h3 className="fx-serif" style={{ margin: "4px 0 0", fontSize: 18, color: "#fff" }}>Open · {open.length}</h3>
      {open.length === 0 && <div className="fx-card fx-mute">No open enquiries.</div>}
      {open.map(item)}
      {closed.length > 0 && (
        <>
          <h3 className="fx-serif" style={{ margin: "8px 0 0", fontSize: 18, color: "#fff" }}>Booked or declined · {closed.length}</h3>
          {closed.map(item)}
        </>
      )}
    </>
  )
}

function EnquiryForm({ initial, busy, onSave, onCancel }: { initial: Draft; busy: boolean; onSave: (d: Draft) => void; onCancel: () => void }) {
  const [d, setD] = useState<Draft>(initial)
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setD((x) => ({ ...x, [k]: e.target.value }))
  return (
    <form
      className="fxe-form"
      onSubmit={(e) => {
        e.preventDefault()
        onSave(d)
      }}
    >
      <label className="fx-label">Name</label>
      <input className="fx-input" value={d.name} onChange={set("name")} placeholder="Ashfield Bridal Shower" autoFocus />
      <div className="fxe-two">
        <div>
          <label className="fx-label">Event type</label>
          <input className="fx-input" value={d.eventType} onChange={set("eventType")} placeholder="High Tea" />
        </div>
        <div>
          <label className="fx-label">Guests</label>
          <input className="fx-input" inputMode="numeric" value={d.pax} onChange={set("pax")} placeholder="30" />
        </div>
      </div>
      <div className="fxe-two">
        <div>
          <label className="fx-label">Date</label>
          <input className="fx-input" type="date" value={d.date} onChange={set("date")} />
        </div>
        <div>
          <label className="fx-label">Or in words</label>
          <input className="fx-input" value={d.dateText} onChange={set("dateText")} placeholder="Mid March" />
        </div>
      </div>
      <div className="fxe-two">
        <div>
          <label className="fx-label">Space</label>
          <input className="fx-input" list="fxe-spaces" value={d.space} onChange={set("space")} />
          <datalist id="fxe-spaces">
            {SPACES.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>
        <div>
          <label className="fx-label">Status</label>
          <select className="fx-input" value={d.status} onChange={set("status")}>
            {Object.entries(ENQUIRY_STATUS_WORDS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </div>
      </div>
      <label className="fx-label">Notes</label>
      <textarea className="fx-input" rows={4} value={d.notes} onChange={set("notes")} placeholder="What they asked for, when they need a quote by" />
      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        <button type="submit" className="fx-btn dark" disabled={busy}>Save</button>
        <button type="button" className="fx-btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}
