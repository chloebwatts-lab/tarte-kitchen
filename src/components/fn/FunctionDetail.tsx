"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import {
  removeDietary,
  removeRole,
  resolveFlag,
  saveDietary,
  saveInvoice,
  saveRole,
  updateFunction,
  type FunctionPatch,
} from "@/lib/actions/fn"
import type { FunctionDetail } from "@/lib/fn/data"
import { GUEST_OPTIONS, allergenLabel } from "@/lib/fn/plan"
import { FN_PATH, FUNCTION_STYLES, clock, dmy, money } from "@/lib/fn/shared"
import { Tag, metaLine } from "./ui"

type Res = { ok: true } | { ok: false; error: string }

const NOT_SAVED = "That did not save. Refresh the page and try again."

const STATE_WORDS: Record<string, string> = { paid: "Paid", overdue: "Overdue", due_soon: "Due soon", outstanding: "Not paid yet", says_paid: "Customer says paid", nothing: "Nothing owing" }

export function FunctionDetailView({ d }: { d: FunctionDetail }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState("")
  const [editing, setEditing] = useState(false)
  const [showLog, setShowLog] = useState(false)
  const f = d.fn
  const m = d.me.manager

  const run = (p: Promise<Res>) =>
    start(async () => {
      // A page left open over an update cannot save: say so, or the press looks like it did nothing.
      const r = await p.catch((): Res => ({ ok: false, error: NOT_SAVED }))
      if (!r.ok) setError(r.error)
      else {
        setError("")
        router.refresh()
      }
    })

  const openFlags = d.flags.filter((x) => x.status === "open")
  const done = d.runItems.filter((r) => r.done).length
  const allergyGuests = d.dietary.filter((x) => x.allergens.length)

  return (
    <>
      <div style={{ display: "flex", gap: 6, justifyContent: "center", flexWrap: "wrap" }}>
        {f.venue && <span className="fx-pill">{f.venue}</span>}
        {f.style && <span className="fx-pill">{f.style}</span>}
        {d.card && <Tag tag={f.status === "tbc" ? "TBC" : d.card.tag === "Booked" ? "Confirmed" : d.card.tag} />}
      </div>

      {error && <div className="fx-card fx-allergy">{error}</div>}

      {openFlags.length > 0 && (
        <div className="fx-card" style={{ border: "2px solid #B45309" }}>
          <span className="fx-caps amber">Needs review ({openFlags.length})</span>
          {openFlags.map((fl) => (
            <div key={fl.id} style={{ padding: "8px 0", borderBottom: "1px solid #E8E6E0" }}>
              <div>{fl.reason}</div>
              {fl.detail && <div className="fx-small fx-mute">{fl.detail}</div>}
              {m && (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                  {fl.fixes.map((fx, i) => (
                    <button key={i} className="fx-btn amber" disabled={pending} onClick={() => run(resolveFlag(fl.id, i))}>
                      {fx.label}
                    </button>
                  ))}
                  {fl.fixes.length === 0 && (
                    <button className="fx-btn amber" disabled={pending} onClick={() => run(resolveFlag(fl.id, null))}>
                      Resolve
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {editing && m ? (
        <EditForm f={f} pending={pending} onCancel={() => setEditing(false)} onSave={(p) => run(updateFunction(f.id, p).then((r) => (r.ok && setEditing(false), r)))} />
      ) : (
        <div className="fx-card">
          <span className="fx-caps">Booking</span>
          <dl className="fx-kv" style={{ marginTop: 8 }}>
            <dt>Guests</dt>
            <dd><b>{f.pax ?? "TBC"}{f.kidsPax ? ` + ${f.kidsPax} kids` : ""}</b></dd>
            <dt>Arrive / start / finish</dt>
            <dd><b>{[f.arrive, f.start, f.finish].map((t) => (t ? clock(t) : "TBC")).join(" / ")}</b></dd>
            <dt>Area</dt>
            <dd><b>{metaLine([f.space, f.venue]) || "TBC"}</b></dd>
            <dt>Event</dt>
            <dd>{f.eventType || "Function"}</dd>
            <dt>Contact</dt>
            <dd><b>{f.customerName || "Not given"}</b></dd>
            {m && (
              <>
                <dt>Phone / email</dt>
                <dd>{[f.customerPhone, f.customerEmail].filter(Boolean).join(" · ") || "Not given"}</dd>
              </>
            )}
            {f.refs.length > 0 && (
              <>
                <dt>Booking ref</dt>
                <dd>{f.refs.join(", ")}</dd>
              </>
            )}
          </dl>
          {f.setupNotes && <p className="fx-warn" style={{ marginTop: 10 }}><b>Setup:</b> {f.setupNotes}</p>}
        </div>
      )}

      {m && <Money d={d} pending={pending} run={run} />}

      <div className="fx-card">
        <span className="fx-caps">Menu and dietaries</span>
        <p style={{ margin: "8px 0" }}>{f.style ? `${f.style} package.` : "No package set yet."}</p>
        {f.dietText && <p className="fx-small"><b>On the invoice:</b> {f.dietText}</p>}
        {d.dietary.length === 0 ? (
          <p className="fx-small fx-mute">No dietaries itemised yet.</p>
        ) : (
          d.dietary.map((x) => (
            <div key={x.id} className={x.allergens.length ? "fx-allergy" : ""} style={{ margin: "6px 0", padding: x.allergens.length ? undefined : "4px 0", display: "flex", gap: 8, justifyContent: "space-between" }}>
              <span>
                <b>{x.count} x {x.requirement || x.allergens.map(allergenLabel).join(", ")}</b>
                {x.guest ? ` (${x.guest})` : ""}
                {x.allergens.length ? ` · ${x.allergens.map(allergenLabel).join(", ")}` : ""}
                {x.note ? `. ${x.note}` : ""}
              </span>
              {m && (
                <button className="fx-btn" style={{ minHeight: 28, padding: "2px 10px" }} disabled={pending} onClick={() => run(removeDietary(x.id))}>
                  Remove
                </button>
              )}
            </div>
          ))
        )}
        {m && <AddDietary pending={pending} onAdd={(x) => run(saveDietary(f.id, null, x))} />}
        {f.extras && <p className="fx-small" style={{ marginTop: 8 }}><b>Extras:</b> {f.extras}. Cakes here are counted once: if it is also in Pastry Orders, it is the same cake.</p>}
        {allergyGuests.length > 0 && <p className="fx-small fx-mute">Allergy guests change the order numbers automatically.</p>}
      </div>

      {(f.notes || m) && <Notes f={f} manager={m} pending={pending} onSave={(notes) => run(updateFunction(f.id, { notes }))} />}

      {d.emails.length > 0 && (
        <div className="fx-card">
          <span className="fx-caps">From hello@ (newest first)</span>
          {d.emails.map((e) => (
            <div key={e.id} className="fx-row" style={{ alignItems: "flex-start" }}>
              <span className="fx-small fx-mute" style={{ width: 52, flexShrink: 0 }}>{dmy(e.at.slice(0, 10)).slice(0, 5)}</span>
              <span style={{ flex: 1, fontSize: 14 }}>{e.summary}</span>
              {e.link && (
                <a href={e.link} target="_blank" rel="noopener noreferrer" className="fx-small" style={{ whiteSpace: "nowrap" }}>
                  Open email
                </a>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="fx-grid3" style={{ gridTemplateColumns: "repeat(2,minmax(0,1fr))" }}>
        <Link href={`${FN_PATH}/${f.id}/numbers`} className="fx-tile" style={{ flexDirection: "column" }}>
          <b>Order numbers</b>
          <span className="fx-small fx-mute">{d.numbers.lines ? `${d.numbers.lines} items · ${d.numbers.pieces} pieces` : "Not worked out yet"}</span>
        </Link>
        <Link href={`${FN_PATH}/${f.id}/run`} className="fx-tile" style={{ flexDirection: "column" }}>
          <b>Run sheet</b>
          <span className="fx-small fx-mute">{d.runItems.length ? `${done} of ${d.runItems.length} ticked off` : "No steps yet"}</span>
        </Link>
      </div>

      <Staff d={d} pending={pending} run={run} />

      {d.setups.length > 0 && (
        <div className="fx-card">
          <span className="fx-caps">Setup example</span>
          <div style={{ display: "flex", gap: 8, overflowX: "auto", marginTop: 8 }}>
            {d.setups.map((s) => (
              <figure key={s.id} style={{ margin: 0, minWidth: 200 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.image} alt={s.caption || s.style} style={{ width: 200, height: 140, objectFit: "cover", borderRadius: 10 }} />
                <figcaption className="fx-small fx-mute">{s.caption}</figcaption>
              </figure>
            ))}
          </div>
        </div>
      )}

      <div className="fx-noprint" style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
        {m && !editing && <button className="fx-btn dark" onClick={() => setEditing(true)}>Edit</button>}
        <Link href={`${FN_PATH}/${f.id}/run`} className="fx-btn">Print run sheet</Link>
        <button className="fx-btn" onClick={() => setShowLog((v) => !v)}>{showLog ? "Hide history" : "History"}</button>
        {m && f.status !== "cancelled" && (
          <button className="fx-btn amber" disabled={pending} onClick={() => confirm("Mark this function cancelled? Invoices and Xero are not touched.") && run(updateFunction(f.id, { status: "cancelled" }))}>
            Cancelled
          </button>
        )}
      </div>

      {showLog && (
        <div className="fx-card">
          <span className="fx-caps">History</span>
          {d.logs.map((l) => (
            <div key={l.id} className="fx-row" style={{ alignItems: "flex-start", fontSize: 13 }}>
              <span className="fx-mute" style={{ width: 92, flexShrink: 0 }}>{dmy(l.at.slice(0, 10))} {l.at.slice(11, 16)}</span>
              <span style={{ flex: 1 }}>
                <b>{l.action}</b>
                {l.detail ? `: ${l.detail}` : ""}
                <span className="fx-mute"> · {l.by}</span>
              </span>
            </div>
          ))}
          {d.flags.filter((x) => x.status !== "open").map((x) => (
            <div key={x.id} className="fx-row fx-small fx-mute">Flag resolved by {x.resolvedBy}: {x.reason} {x.resolvedNote ? `(${x.resolvedNote})` : ""}</div>
          ))}
        </div>
      )}

      <p style={{ margin: 0, fontSize: 11, color: "#fff", textAlign: "center" }}>
        {f.updatedBy ? `Last updated ${f.updatedAt ? dmy(f.updatedAt.slice(0, 10)) : ""} by ${f.updatedBy}. ` : ""}Manager edits are never overwritten by the inbox scan.
      </p>
    </>
  )
}

function Money({ d, pending, run }: { d: FunctionDetail; pending: boolean; run: (p: Promise<Res>) => void }) {
  const [adding, setAdding] = useState(false)
  const [kind, setKind] = useState("deposit")
  const [amount, setAmount] = useState("")
  const [due, setDue] = useState("")
  const [number, setNumber] = useState("")
  const [problem, setProblem] = useState<{ text: string; canMove: boolean } | null>(null)
  const add = (move: boolean) =>
    run(
      saveInvoice(d.fn.id, null, { kind, number, amount: Number(amount.replace(/[$,\s]/g, "")) || 0, due, move }).catch(() => ({ ok: false as const, error: NOT_SAVED, on: undefined })).then((r): Res => {
        if (!r.ok) {
          // Said beside the button that was pressed, not at the top of a long page.
          setProblem({ text: r.error, canMove: !!r.on })
          return { ok: true }
        }
        setProblem(null)
        setAdding(false)
        setNumber("")
        setAmount("")
        setDue("")
        return r
      })
    )
  return (
    <div className="fx-card">
      <span className="fx-caps">Money (managers)</span>
      {d.invoices.length === 0 && <p className="fx-small fx-mute">No invoice found for this function yet.</p>}
      {d.invoices.map((i) => (
        <div key={i.id} className="fx-row" style={{ flexWrap: "wrap" }}>
          <span style={{ flex: 1, minWidth: 180 }}>
            <b>{i.kind === "deposit" ? "Deposit" : i.kind === "balance" ? "Balance" : i.label || "Invoice"}</b>
            {i.number ? ` · ${i.number}` : ""}
            <div className="fx-small fx-mute">
              {metaLine([i.state === "nothing" ? "" : money(i.amount), i.paidAmount > 0 && i.status !== "paid" ? `${money(i.paidAmount)} seen` : "", i.due ? `due ${dmy(i.due)}` : "", i.status === "paid" ? `paid${i.paidAt ? ` ${dmy(i.paidAt.slice(0, 10))}` : ""}${i.paidHow ? `, ${i.paidHow}` : ""}` : "", i.label && i.kind !== "other" ? i.label : ""])}
            </div>
          </span>
          <span className={`fx-tag ${i.state === "paid" ? "paid" : i.state === "overdue" ? "overdue" : i.state === "due_soon" || i.state === "says_paid" ? "check" : "booked"}`}>{STATE_WORDS[i.state] ?? i.state}</span>
          {i.hasPdf && (
            <a href={`${FN_PATH}/invoice/${i.number}`} target="_blank" rel="noopener noreferrer" className="fx-small">PDF</a>
          )}
          {i.state !== "nothing" && (
            <button className="fx-btn" style={{ minHeight: 30, padding: "2px 12px" }} disabled={pending} onClick={() => run(saveInvoice(d.fn.id, i.id, { status: i.status === "paid" ? "outstanding" : "paid" }))}>
              {i.status === "paid" ? "Mark unpaid" : "Mark paid"}
            </button>
          )}
        </div>
      ))}
      {adding ? (
        <div style={{ display: "grid", gap: 6, gridTemplateColumns: "repeat(2,minmax(0,1fr))", marginTop: 8 }}>
          <select className="fx-input" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type">
            <option value="deposit">Deposit</option>
            <option value="balance">Balance</option>
            <option value="other">Other</option>
          </select>
          <input className="fx-input" placeholder="Invoice number, e.g. TARTE-2026-00000" value={number} onChange={(e) => setNumber(e.target.value)} aria-label="Booking reference" />
          <input className="fx-input" inputMode="decimal" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount" />
          <input className="fx-input" type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Due date" />
          <button className="fx-btn dark" disabled={pending} onClick={() => add(false)}>{pending ? "Saving" : "Add invoice"}</button>
          <button className="fx-btn" onClick={() => (setAdding(false), setProblem(null))}>Cancel</button>
          {problem && (
            <div className="fx-allergy" style={{ gridColumn: "1 / -1", padding: "8px 10px" }} role="alert">
              {problem.text}
              {problem.canMove && (
                <button className="fx-btn dark" style={{ display: "block", marginTop: 8 }} disabled={pending} onClick={() => add(true)}>Move it to this function</button>
              )}
            </div>
          )}
        </div>
      ) : (
        <button className="fx-btn" style={{ marginTop: 8 }} onClick={() => setAdding(true)}>+ Add an invoice by hand</button>
      )}
    </div>
  )
}

function Staff({ d, pending, run }: { d: FunctionDetail; pending: boolean; run: (p: Promise<Res>) => void }) {
  const [role, setRole] = useState("FOH")
  const [name, setName] = useState("")
  const m = d.me.manager
  const taken = new Set(d.roles.map((r) => r.name.toLowerCase()))
  return (
    <div className="fx-card">
      <span className="fx-caps">Staff on this function</span>
      {d.roles.length === 0 && <p className="fx-small fx-mute">Nobody set yet.</p>}
      {d.roles.map((r) => (
        <div key={r.id} className="fx-row">
          <span style={{ flex: 1 }}>{r.role} <b>{r.name || "TBC"}</b></span>
          {m && <button className="fx-btn" style={{ minHeight: 28, padding: "2px 10px" }} disabled={pending} onClick={() => run(removeRole(r.id))}>Remove</button>}
        </div>
      ))}
      {m && d.roster.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <div className="fx-small fx-mute">Suggested from the Tarte Shifts roster for that day:</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
            {d.roster.filter((s) => !taken.has(s.name.toLowerCase())).map((s) => (
              <button key={s.name} className="fx-btn" style={{ minHeight: 32, padding: "2px 12px" }} disabled={pending} onClick={() => run(saveRole(d.fn.id, null, { role: s.area || "FOH", name: s.name }))}>
                + {s.name} <span className="fx-mute fx-small">{s.area} {clock(s.start)} to {clock(s.end)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {m && (
        <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
          <input className="fx-input" style={{ width: 110 }} value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role" />
          <input className="fx-input" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Name" />
          <button className="fx-btn dark" disabled={pending || !name.trim()} onClick={() => (run(saveRole(d.fn.id, null, { role, name })), setName(""))}>Add</button>
        </div>
      )}
      {m && <p className="fx-small fx-mute" style={{ marginBottom: 0 }}>Suggestions come from the Shifts roster. A manager can change them.</p>}
    </div>
  )
}

function AddDietary({ pending, onAdd }: { pending: boolean; onAdd: (x: { count: number; guest: string; requirement: string; allergens: string[]; note: string }) => void }) {
  const [open, setOpen] = useState(false)
  const [count, setCount] = useState("1")
  const [guest, setGuest] = useState("")
  const [requirement, setRequirement] = useState("")
  const [allergens, setAllergens] = useState<string[]>([])
  const [note, setNote] = useState("")
  if (!open) return <button className="fx-btn" style={{ marginTop: 8 }} onClick={() => setOpen(true)}>+ Add a dietary</button>
  return (
    <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", gap: 6 }}>
        <input className="fx-input" style={{ width: 70 }} inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} aria-label="How many guests" />
        <input className="fx-input" placeholder="Requirement, e.g. Coeliac" value={requirement} onChange={(e) => setRequirement(e.target.value)} aria-label="Requirement" />
      </div>
      <input className="fx-input" placeholder="Guest name or seat (optional)" value={guest} onChange={(e) => setGuest(e.target.value)} aria-label="Guest" />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {GUEST_OPTIONS.map((o) => (
          <label key={o.key} className="fx-pill" style={{ display: "flex", gap: 4, alignItems: "center", background: allergens.includes(o.key) ? "#FCE9E7" : "#fff", border: "1px solid #E8E6E0" }}>
            <input type="checkbox" checked={allergens.includes(o.key)} onChange={(e) => setAllergens((a) => (e.target.checked ? [...a, o.key] : a.filter((k) => k !== o.key)))} />
            {o.free}
          </label>
        ))}
      </div>
      <input className="fx-input" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
      <div style={{ display: "flex", gap: 6 }}>
        <button className="fx-btn dark" disabled={pending} onClick={() => (onAdd({ count: Number(count) || 1, guest, requirement, allergens, note }), setOpen(false), setGuest(""), setRequirement(""), setAllergens([]), setNote(""))}>Save dietary</button>
        <button className="fx-btn" onClick={() => setOpen(false)}>Cancel</button>
      </div>
      <p className="fx-small fx-mute" style={{ margin: 0 }}>Tick what they cannot have. Ticked allergies change the order numbers and show on every list.</p>
    </div>
  )
}

function Notes({ f, manager, pending, onSave }: { f: FunctionDetail["fn"]; manager: boolean; pending: boolean; onSave: (notes: string) => void }) {
  const [text, setText] = useState(f.notes)
  const [edit, setEdit] = useState(false)
  return (
    <div className="fx-card">
      <span className="fx-caps">Email notes</span>
      {edit ? (
        <>
          <textarea className="fx-input" rows={4} value={text} onChange={(e) => setText(e.target.value)} aria-label="Email notes" style={{ marginTop: 8 }} />
          <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
            <button className="fx-btn dark" disabled={pending} onClick={() => (onSave(text), setEdit(false))}>Save</button>
            <button className="fx-btn" onClick={() => setEdit(false)}>Cancel</button>
          </div>
        </>
      ) : (
        <>
          <p style={{ margin: "8px 0", whiteSpace: "pre-wrap" }}>{f.notes || "Nothing noted yet. What the customer asked for goes here."}</p>
          {manager && <button className="fx-btn" onClick={() => setEdit(true)}>Edit notes</button>}
        </>
      )}
    </div>
  )
}

function EditForm({ f, pending, onSave, onCancel }: { f: FunctionDetail["fn"]; pending: boolean; onSave: (p: FunctionPatch) => void; onCancel: () => void }) {
  const [v, setV] = useState({
    name: f.name,
    customerName: f.customerName,
    customerEmail: f.customerEmail,
    customerPhone: f.customerPhone,
    eventType: f.eventType,
    style: f.style,
    venue: f.venue,
    space: f.space,
    date: f.date,
    arrive: f.arrive,
    start: f.start,
    finish: f.finish,
    pax: f.pax == null ? "" : String(f.pax),
    kidsPax: String(f.kidsPax || ""),
    setupNotes: f.setupNotes,
    status: f.status,
  })
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }))
  const field = (k: keyof typeof v, label: string, type = "text") => (
    <label>
      <span className="fx-label">{label}</span>
      <input className="fx-input" type={type} value={v[k]} onChange={set(k)} />
    </label>
  )
  return (
    <div className="fx-card">
      <span className="fx-caps">Edit function</span>
      <p className="fx-small fx-mute">Anything you change here is yours: the inbox scan will never overwrite it, it flags a different email instead.</p>
      <div style={{ display: "grid", gap: "0 10px", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))" }}>
        {field("name", "Name")}
        {field("date", "Date", "date")}
        {field("arrive", "Arrive", "time")}
        {field("start", "Start", "time")}
        {field("finish", "Finish", "time")}
        {field("pax", "Guests", "number")}
        {field("kidsPax", "Kids", "number")}
        <label>
          <span className="fx-label">Package</span>
          <input className="fx-input" list="fn-styles" value={v.style} onChange={set("style")} />
          <datalist id="fn-styles">{FUNCTION_STYLES.map((s) => <option key={s.style} value={s.style} />)}</datalist>
        </label>
        <label>
          <span className="fx-label">Venue</span>
          <select className="fx-input" value={v.venue} onChange={set("venue")}>
            <option value="">Not set</option>
            <option>Tea Garden</option>
            <option>Beach House</option>
            <option>Burleigh</option>
          </select>
        </label>
        {field("space", "Area")}
        {field("eventType", "Event")}
        {field("customerName", "Contact")}
        {field("customerEmail", "Email", "email")}
        {field("customerPhone", "Phone", "tel")}
        <label>
          <span className="fx-label">Status</span>
          <select className="fx-input" value={v.status} onChange={set("status")}>
            <option value="confirmed">Confirmed</option>
            <option value="tbc">TBC</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </label>
      </div>
      <label>
        <span className="fx-label">Setup notes</span>
        <textarea className="fx-input" rows={3} value={v.setupNotes} onChange={set("setupNotes")} />
      </label>
      <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
        <button
          className="fx-btn dark"
          disabled={pending}
          onClick={() => onSave({ ...v, pax: v.pax === "" ? null : Number(v.pax), kidsPax: Number(v.kidsPax) || 0 })}
        >
          Save
        </button>
        <button className="fx-btn" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}
