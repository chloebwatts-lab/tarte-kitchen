"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { enquiryToFunction, resolveFlag, saveEnquiry } from "@/lib/actions/fn"
import type { FlagFix } from "@/lib/fn/flags"
import { ENQUIRY_STATUS_WORDS } from "@/lib/fn/match"
import { FN_PATH, clock, helloThreadLink, shortDay, validDay } from "@/lib/fn/shared"
import { metaLine } from "./ui"

/**
 * Manager review (Shawna's mockup "Manager review"): every open flag with its
 * reason and one button per fix, then the open enquiries. The actions check
 * the person is a manager and record their name; this only shows the result.
 */

export interface ReviewFlag {
  id: string
  functionId: string
  kind: string
  reason: string
  detail: string
  fixes: FlagFix[]
  link?: string
}

export interface ReviewGroup {
  fn: { id: string; name: string; date: string; status: string; start: string; pax: number | null; venue: string } | null
  flags: ReviewFlag[]
}

export interface ReviewEnquiry {
  id: string
  name: string
  eventType: string
  pax: number | null
  date: string
  dateText: string
  space: string
  status: string
  statusWords: string
  notes: string
  receivedLabel: string
  threadId: string
}

/** Statuses a manager can move an enquiry to by hand ("booked" is Make it a function). */
const STATUS_BUTTONS = ["new", "replied", "package_sent", "quote_sent", "deposit_paid", "declined"] as const

const CSS = `
.rv-cols{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;align-items:start}
@media (min-width:900px){.rv-cols{grid-template-columns:repeat(2,minmax(0,1fr))}}
.rv-col{display:flex;flex-direction:column;gap:10px}
.rv-h2{margin:0;font-family:Georgia,serif;font-size:19px;color:#fff}
.rv-card{display:flex;flex-direction:column;gap:8px}
.rv-head{display:flex;justify-content:space-between;gap:8px;align-items:baseline}
.rv-flag{display:flex;flex-direction:column;gap:7px;padding-top:8px;border-top:1px solid #E8E6E0}
.rv-flag:first-of-type{border-top:0;padding-top:0}
.rv-reason{background:#F1E9DC;border-radius:10px;padding:8px 10px;font-size:14px}
.rv-btns{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.rv-btns .fx-btn{min-height:36px;padding:6px 13px;font-size:13px}
.rv-btn-amber{background:#B45309!important;border-color:#B45309!important;color:#fff!important}
.rv-err{color:#B42318;font-size:13px}
.rv-status{font-size:11px;padding:3px 9px;border-radius:999px;background:#F1E9DC;white-space:nowrap}
.rv-status.new{background:#B45309;color:#fff}
.rv-status.deposit_paid{background:#E3EBDD;color:#3D5A2A}
.rv-past summary{cursor:pointer;color:#fff;font-family:Georgia,serif;font-size:17px;list-style:none;padding:4px 0}
.rv-past summary::-webkit-details-marker{display:none}
.rv-past[open] summary{margin-bottom:10px}
`

function useAction() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [busy, setBusy] = useState("")
  const [errors, setErrors] = useState<Record<string, string>>({})
  const run = (key: string, fn: () => Promise<{ ok: true; id?: string } | { ok: false; error: string }>, after?: (id?: string) => void) => {
    setBusy(key)
    setErrors((e) => ({ ...e, [key]: "" }))
    start(async () => {
      try {
        const r = await fn()
        if (!r.ok) setErrors((e) => ({ ...e, [key]: r.error }))
        else if (after) after(r.id)
        else router.refresh()
      } catch {
        setErrors((e) => ({ ...e, [key]: "That did not save. Check the connection and try again." }))
      } finally {
        setBusy("")
      }
    })
  }
  return { run, pending, busy, errors, router }
}

export function Review({ upcoming, past, enquiries }: { upcoming: ReviewGroup[]; past: ReviewGroup[]; enquiries: ReviewEnquiry[] }) {
  const flagCount = (gs: ReviewGroup[]) => gs.reduce((n, g) => n + g.flags.length, 0)
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="rv-cols">
        <section className="rv-col" aria-labelledby="rv-needs">
          <h2 id="rv-needs" className="rv-h2">Needs review ({flagCount(upcoming)})</h2>
          {upcoming.length === 0 && <div className="fx-card fx-mute">Nothing to check. Every upcoming function lines up.</div>}
          {upcoming.map((g) => (
            <GroupCard key={g.fn?.id ?? g.flags[0]?.functionId ?? "general"} group={g} />
          ))}
          {past.length > 0 && (
            <details className="rv-past">
              <summary>Past functions ({flagCount(past)}) ›</summary>
              <div className="rv-col">
                {past.map((g) => (
                  <GroupCard key={g.fn?.id ?? g.flags[0]?.functionId ?? "past"} group={g} />
                ))}
              </div>
            </details>
          )}
        </section>
        <section className="rv-col" id="enquiries" aria-labelledby="rv-enq" style={{ scrollMarginTop: 16 }}>
          <h2 id="rv-enq" className="rv-h2">Enquiries ({enquiries.length})</h2>
          {enquiries.length === 0 && <div className="fx-card fx-mute">No open enquiries.</div>}
          {enquiries.map((e) => (
            <EnquiryCard key={e.id} e={e} />
          ))}
          <p style={{ margin: 0, fontSize: 12, color: "#fff" }}>Enquiries become functions by themselves when an invoice or deposit is found.</p>
        </section>
      </div>
    </>
  )
}

function GroupCard({ group }: { group: ReviewGroup }) {
  const f = group.fn
  const title = f ? f.name : group.flags.some((x) => x.functionId) ? "Function no longer listed" : "General: packages and settings"
  return (
    <div className="fx-card rv-card">
      <div className="rv-head">
        {f ? (
          <Link href={`${FN_PATH}/${f.id}`} className="fx-serif" style={{ fontWeight: 700, textDecoration: "none", fontSize: 16 }}>{title}</Link>
        ) : (
          <b className="fx-serif" style={{ fontSize: 16 }}>{title}</b>
        )}
        {f && <span className="fx-small fx-mute" style={{ whiteSpace: "nowrap" }}>{validDay(f.date) ? shortDay(f.date) : "Date TBC"}</span>}
      </div>
      {f && (
        <div className="fx-small fx-mute">
          {metaLine([f.start ? clock(f.start) : "Time TBC", f.venue, f.pax != null ? `${f.pax} guests` : "guests TBC", f.status === "tbc" ? "not confirmed" : f.status === "cancelled" ? "cancelled" : ""])}
        </div>
      )}
      {group.flags.map((fl) => (
        <FlagRow key={fl.id} flag={fl} fnName={f?.name ?? ""} />
      ))}
    </div>
  )
}

function confirmFix(fix: FlagFix, fnName: string): boolean {
  if (fix.kind === "hide") return window.confirm(`Hide ${fnName || "this function"}? It drops off every list.`)
  if (fix.kind === "set" && fix.field === "status" && fix.value === "cancelled") return window.confirm(`Cancel ${fnName || "this function"}?`)
  return true
}

function FlagRow({ flag, fnName }: { flag: ReviewFlag; fnName: string }) {
  const { run, pending, busy, errors } = useAction()
  const [noting, setNoting] = useState(false)
  const [note, setNote] = useState("")
  const working = pending && busy.startsWith(flag.id)
  return (
    <div className="rv-flag">
      <div className="rv-reason">{flag.reason}</div>
      {flag.detail && <div className="fx-small fx-mute">{flag.detail}</div>}
      {flag.link ? (
        <a href={flag.link} target="_blank" rel="noopener noreferrer" className="fx-small">
          Open email
        </a>
      ) : null}
      <div className="rv-btns">
        {flag.fixes.map((fix, i) => (
          <button
            key={`${i}:${fix.label}`}
            type="button"
            className={`fx-btn ${i === 0 ? "rv-btn-amber" : "dark"}`}
            disabled={working}
            onClick={() => {
              if (!confirmFix(fix, fnName)) return
              run(flag.id, () => resolveFlag(flag.id, i))
            }}
          >
            {fix.label}
          </button>
        ))}
        {!noting && (
          <button type="button" className="fx-btn" disabled={working} onClick={() => setNoting(true)}>
            Resolve with a note
          </button>
        )}
      </div>
      {noting && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <label className="fx-label" htmlFor={`note-${flag.id}`} style={{ margin: 0 }}>What was done or why it is fine</label>
          <textarea id={`note-${flag.id}`} className="fx-input" rows={2} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          <div className="rv-btns">
            <button
              type="button"
              className="fx-btn dark"
              disabled={working || !note.trim()}
              onClick={() => run(flag.id, () => resolveFlag(flag.id, null, note.trim()))}
            >
              {working ? "Saving" : "Resolve"}
            </button>
            <button type="button" className="fx-btn" disabled={working} onClick={() => { setNoting(false); setNote("") }}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {working && !noting && <span className="fx-small fx-mute">Saving</span>}
      {errors[flag.id] && <span className="rv-err">{errors[flag.id]}</span>}
    </div>
  )
}

function EnquiryCard({ e }: { e: ReviewEnquiry }) {
  const { run, pending, busy, errors, router } = useAction()
  const working = pending && busy !== ""
  const mail = e.threadId ? helloThreadLink(e.threadId) : ""
  const when = validDay(e.date) ? shortDay(e.date) : `Date TBC${e.dateText ? ` (${e.dateText})` : ""}`
  return (
    <div className="fx-card rv-card">
      <div className="rv-head" style={{ alignItems: "center" }}>
        <b className="fx-serif" style={{ fontSize: 16 }}>{e.name}</b>
        <span className={`rv-status ${e.status}`}>{e.statusWords}</span>
      </div>
      <div style={{ fontSize: 13 }}>
        {metaLine([when, e.pax ? `about ${e.pax}` : "pax TBC", e.eventType, e.space, e.receivedLabel ? `received ${e.receivedLabel}` : ""])}
      </div>
      {e.notes && <div className="fx-small fx-mute">{e.notes}</div>}
      <div className="rv-btns">
        {STATUS_BUTTONS.filter((s) => s !== e.status).map((s) => (
          <button
            key={s}
            type="button"
            className="fx-btn"
            disabled={working}
            onClick={() => {
              if (s === "declined" && !window.confirm(`Mark ${e.name} declined? It leaves this list.`)) return
              run(`status:${s}`, () => saveEnquiry(e.id, { name: e.name, status: s }))
            }}
          >
            {ENQUIRY_STATUS_WORDS[s] ?? s}
          </button>
        ))}
      </div>
      <div className="rv-btns">
        <button
          type="button"
          className="fx-btn gold"
          disabled={working}
          onClick={() => {
            if (!window.confirm(`Make ${e.name} a function?`)) return
            run("make", () => enquiryToFunction(e.id), (id) => (id ? router.push(`${FN_PATH}/${id}`) : router.refresh()))
          }}
        >
          Make it a function
        </button>
        {mail && (
          <a href={mail} target="_blank" rel="noreferrer" className="fx-btn">
            Open email
          </a>
        )}
        {working && <span className="fx-small fx-mute">Saving</span>}
      </div>
      {Object.values(errors).filter(Boolean).map((msg, i) => (
        <span key={i} className="rv-err">{msg}</span>
      ))}
    </div>
  )
}
