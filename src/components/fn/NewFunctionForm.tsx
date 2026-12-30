"use client"

/** Functions: a manager adds a function by hand (Georgia's New function), then lands on it. */

import { useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { createFunction } from "@/lib/actions/fn"
import { FN_PATH, FUNCTION_STYLES, venueOf } from "@/lib/fn/shared"

const VENUES = ["Tea Garden", "Beach House", "Burleigh"]
const SPACES = ["Tea Garden", "The Hideout", "The Restaurant"]
const OTHER = "__other"

const NEW_CSS = `
.fxn-two{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.fxn-three{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px}
.fxn-err{background:var(--fx-redfill);color:var(--fx-red);border-radius:10px;padding:8px 10px;font-size:14px;margin-top:8px}
`

export function NewFunctionForm() {
  const router = useRouter()
  const [busy, start] = useTransition()
  const [error, setError] = useState("")
  const [f, setF] = useState({
    name: "",
    customerName: "",
    customerEmail: "",
    customerPhone: "",
    eventType: "",
    style: "",
    venue: "",
    space: "",
    date: "",
    arrive: "",
    start: "",
    finish: "",
    pax: "",
    kids: "",
    setupNotes: "",
  })
  const [pick, setPick] = useState("")
  const [hold, setHold] = useState(false)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }))

  function chooseStyle(v: string) {
    setPick(v)
    if (v === OTHER) {
      setF((x) => ({ ...x, style: "" }))
      return
    }
    const s = FUNCTION_STYLES.find((x) => x.style === v)
    setF((x) => {
      const space = x.space || s?.space || ""
      return { ...x, style: v, eventType: x.eventType || s?.eventType || "", space, venue: x.venue || venueOf(space, v).venue }
    })
  }

  function save() {
    if (!f.name.trim()) return setError("Give the function a name.")
    const pax = f.pax.trim() === "" ? null : Number(f.pax)
    const kids = f.kids.trim() === "" ? 0 : Number(f.kids)
    if (pax != null && (!Number.isFinite(pax) || pax < 0)) return setError("Guests must be a number.")
    if (!Number.isFinite(kids) || kids < 0) return setError("Kids must be a number.")
    if (f.customerEmail.trim() && !/^\S+@\S+\.\S+$/.test(f.customerEmail.trim())) return setError("The customer email does not look right.")
    setError("")
    // Only what was filled in: a blank field stays open for the inbox scan to fill later.
    const patch: Parameters<typeof createFunction>[0] = {}
    const text = ["name", "customerName", "customerEmail", "customerPhone", "eventType", "style", "venue", "space", "date", "arrive", "start", "finish", "setupNotes"] as const
    for (const k of text) if (f[k].trim()) patch[k] = f[k].trim()
    if (pax != null) patch.pax = pax
    if (kids) patch.kidsPax = kids
    if (hold) patch.status = "tbc"
    start(async () => {
      const r = await createFunction(patch)
      if (!r.ok) {
        setError(r.error)
        return
      }
      router.push(r.id ? `${FN_PATH}/${r.id}` : FN_PATH)
    })
  }

  return (
    <form
      className="fx-card"
      style={{ display: "flex", flexDirection: "column", gap: 2 }}
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <style dangerouslySetInnerHTML={{ __html: NEW_CSS }} />
      <label className="fx-label">Function name</label>
      <input className="fx-input" value={f.name} onChange={set("name")} placeholder="Smith Baby Shower" autoFocus />

      <span className="fx-caps" style={{ marginTop: 14 }}>Customer</span>
      <label className="fx-label">Name</label>
      <input className="fx-input" value={f.customerName} onChange={set("customerName")} autoComplete="off" />
      <div className="fxn-two">
        <div>
          <label className="fx-label">Email</label>
          <input className="fx-input" type="email" value={f.customerEmail} onChange={set("customerEmail")} autoComplete="off" />
        </div>
        <div>
          <label className="fx-label">Phone</label>
          <input className="fx-input" type="tel" value={f.customerPhone} onChange={set("customerPhone")} autoComplete="off" />
        </div>
      </div>

      <span className="fx-caps" style={{ marginTop: 14 }}>The function</span>
      <label className="fx-label">Style</label>
      <select className="fx-input" value={pick} onChange={(e) => chooseStyle(e.target.value)}>
        <option value="">Choose a style</option>
        {FUNCTION_STYLES.map((s) => (
          <option key={s.style} value={s.style}>{s.style}</option>
        ))}
        <option value={OTHER}>Something else (type it)</option>
      </select>
      {pick === OTHER && <input className="fx-input" style={{ marginTop: 6 }} value={f.style} onChange={set("style")} placeholder="Style, exactly as the package" />}
      <label className="fx-label">Event type</label>
      <input className="fx-input" value={f.eventType} onChange={set("eventType")} placeholder="Baby shower" />
      <div className="fxn-two">
        <div>
          <label className="fx-label">Venue</label>
          <select className="fx-input" value={f.venue} onChange={set("venue")}>
            <option value="">Not set</option>
            {VENUES.map((v) => (
              <option key={v} value={v}>{v}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="fx-label">Space</label>
          <input className="fx-input" list="fxn-spaces" value={f.space} onChange={set("space")} />
          <datalist id="fxn-spaces">
            {SPACES.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>
      </div>
      <label className="fx-label">Date</label>
      <input className="fx-input" type="date" value={f.date} onChange={set("date")} />
      <label style={{ display: "flex", gap: 8, alignItems: "center", minHeight: 40, fontSize: 15 }}>
        <input type="checkbox" checked={hold} onChange={(e) => setHold(e.target.checked)} style={{ width: 20, height: 20 }} />
        Hold only, not confirmed yet (shows as TBC)
      </label>
      <div className="fxn-three">
        <div>
          <label className="fx-label">Arrive</label>
          <input className="fx-input" type="time" value={f.arrive} onChange={set("arrive")} />
        </div>
        <div>
          <label className="fx-label">Start</label>
          <input className="fx-input" type="time" value={f.start} onChange={set("start")} />
        </div>
        <div>
          <label className="fx-label">Finish</label>
          <input className="fx-input" type="time" value={f.finish} onChange={set("finish")} />
        </div>
      </div>
      <div className="fxn-two">
        <div>
          <label className="fx-label">Guests</label>
          <input className="fx-input" inputMode="numeric" value={f.pax} onChange={set("pax")} placeholder="25" />
        </div>
        <div>
          <label className="fx-label">Kids</label>
          <input className="fx-input" inputMode="numeric" value={f.kids} onChange={set("kids")} placeholder="0" />
        </div>
      </div>
      <label className="fx-label">Setup notes</label>
      <textarea className="fx-input" rows={4} value={f.setupNotes} onChange={set("setupNotes")} placeholder="Long table under the fig tree, photo board at the entry" />

      {error && <div className="fxn-err">{error}</div>}
      <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
        <button type="submit" className="fx-btn dark" disabled={busy}>{busy ? "Adding..." : "Add function"}</button>
        <Link href={FN_PATH} className="fx-btn">Cancel</Link>
      </div>
    </form>
  )
}
