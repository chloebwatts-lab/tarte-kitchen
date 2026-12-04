"use client"

/**
 * Functions: packages to show clients, grouped by area (Shawna's mockup
 * "Packages"). Managers edit a package and, under it, the order list for that
 * package style: amount per guest, prep role, allergens, confirmed, optional.
 * An order list belongs to a package when its style is exactly the package
 * name ("Hideout High Tea"); any other styles sit at the bottom.
 */

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { savePackage, saveRatio } from "@/lib/actions/fn"
import { ALLERGENS, allergenLabel } from "@/lib/fn/plan"
import { FUNCTION_STYLES, money } from "@/lib/fn/shared"

export interface PackageView {
  id: string
  name: string
  description: string
  price: number | null
  unit: string
  category: string
  sort: number
  hidden: boolean
  updatedBy: string
}

export interface RatioView {
  id: string
  style: string
  category: string
  item: string
  ratio: number
  role: string
  allergens: string[]
  allergensConfirmed: boolean
  optional: boolean
  sort: number
  updatedBy: string
}

type Result = { ok: true; id?: string } | { ok: false; error: string }
type Run = (fn: () => Promise<Result>, after?: () => void) => void

const CATEGORY_ORDER = ["Tea Garden", "The Hideout", "The Restaurant", "Pastry & Cakes"]
const ROLES = [
  { key: "pastry", label: "Pastry" },
  { key: "kitchen", label: "Kitchen" },
  { key: "foh", label: "FOH" },
]

const PKG_CSS = `
.fxp-group{display:flex;flex-direction:column;gap:8px}
.fxp-head{font-size:11px;letter-spacing:.16em;font-weight:700;color:#fff;text-transform:uppercase}
.fxp-card{background:var(--fx-card);border-radius:16px;padding:13px 14px;display:flex;flex-direction:column;gap:4px}
.fxp-top{display:flex;justify-content:space-between;gap:8px;align-items:baseline}
.fxp-name{font-family:Georgia,serif;font-size:16px;font-weight:700}
.fxp-price{font-family:Georgia,serif;font-size:15px;font-weight:700;color:var(--fx-goldink);white-space:nowrap}
.fxp-desc{font-family:Georgia,serif;font-size:15px;line-height:1.35;white-space:pre-wrap}
.fxp-form{display:flex;flex-direction:column;gap:2px;background:#F4F2EC;border-radius:12px;padding:10px;margin-top:6px}
.fxp-two{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.fxp-err{background:var(--fx-redfill);color:var(--fx-red);border-radius:10px;padding:8px 10px;font-size:13px}
.fxp-ratios{border-top:1px solid var(--fx-line);margin-top:8px;padding-top:8px;display:flex;flex-direction:column}
.fxp-ratio{display:flex;gap:8px;align-items:flex-start;padding:8px 0;border-bottom:1px solid var(--fx-line)}
.fxp-ratio:last-child{border-bottom:0}
.fxp-chips{display:flex;gap:5px;flex-wrap:wrap}
.fxp-chip{font-size:12px;padding:5px 10px;border-radius:999px;border:1px solid var(--fx-line);background:#fff;color:var(--fx-ink);cursor:pointer}
.fxp-chip.on{background:var(--fx-redfill);border-color:var(--fx-red);color:var(--fx-red)}
.fxp-mini{font-size:11px;padding:2px 7px;border-radius:999px;background:#F1E9DC;display:inline-block;margin:2px 4px 0 0}
.fxp-mini.allergen{background:var(--fx-redfill);color:var(--fx-red)}
.fxp-mini.warn{background:var(--fx-amberfill);color:#7A3A06}
.fxp-small-btn{min-height:32px;padding:4px 12px;font-size:13px}
.fxp-tick{display:flex;gap:8px;align-items:center;font-size:14px;margin-top:8px}
.fxp-tick input{width:20px;height:20px}
`

export function priceLabel(p: { price: number | null; unit: string; category: string }): string {
  if (p.price == null) return ""
  const m = money(p.price)
  if (p.unit === "each") return /cake|pastry/i.test(p.category) ? m : `${m} each`
  return `${m}pp`
}

function categoryRank(c: string): number {
  const i = CATEGORY_ORDER.indexOf(c)
  return i === -1 ? CATEGORY_ORDER.length + (c ? 0 : 1) : i
}

export function PackagesEditor({ packages, ratios, manager }: { packages: PackageView[]; ratios: RatioView[]; manager: boolean }) {
  const router = useRouter()
  const [busy, start] = useTransition()
  const [error, setError] = useState("")
  const [editMode, setEditMode] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)

  const run: Run = (fn, after) => {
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

  const cats = [...new Set(packages.map((p) => p.category))].sort((a, b) => categoryRank(a) - categoryRank(b) || a.localeCompare(b))
  const knownCats = [...new Set([...CATEGORY_ORDER, ...cats.filter(Boolean)])]
  const names = new Set(packages.map((p) => p.name))
  const otherStyles = [...new Set(ratios.map((r) => r.style))].filter((s) => !names.has(s)).sort()
  const ratiosFor = (style: string) => ratios.filter((r) => r.style === style).sort((a, b) => a.sort - b.sort || a.item.localeCompare(b.item))
  const editing_ = manager && editMode

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: PKG_CSS }} />
      {error && <div className="fxp-err">{error}</div>}
      {packages.length === 0 && <div className="fx-card fx-mute">No packages yet.</div>}
      {cats.map((c) => (
        <div key={c || "other"} className="fxp-group">
          <span className="fxp-head">{c || "Other"}</span>
          {packages
            .filter((p) => p.category === c)
            .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name))
            .map((p) => (
              <div key={p.id} className="fxp-card" style={p.hidden ? { opacity: 0.75 } : undefined}>
                {editing === p.id ? (
                  <PackageForm initial={p} cats={knownCats} busy={busy} onCancel={() => setEditing(null)} onSave={(v) => run(() => savePackage(p.id, v), () => setEditing(null))} />
                ) : (
                  <>
                    <div className="fxp-top">
                      <span className="fxp-name">{p.name}</span>
                      <span className="fxp-price">{priceLabel(p)}</span>
                    </div>
                    {p.hidden && <span className="fx-small fx-mute">Hidden from staff. Managers only.</span>}
                    {p.description ? <div className="fxp-desc">{p.description}</div> : null}
                    {editing_ && (
                      <button type="button" className="fx-btn fxp-small-btn" style={{ alignSelf: "flex-start", marginTop: 6 }} onClick={() => setEditing(p.id)}>
                        Edit package
                      </button>
                    )}
                  </>
                )}
                {editing_ && <RatioList style={p.name} ratios={ratiosFor(p.name)} run={run} busy={busy} />}
              </div>
            ))}
        </div>
      ))}

      {editing_ && (
        <div className="fxp-card">
          {editing === "new" ? (
            <PackageForm
              initial={{ name: "", description: "", price: null, unit: "pp", category: CATEGORY_ORDER[0], sort: packages.length, hidden: false }}
              cats={knownCats}
              busy={busy}
              onCancel={() => setEditing(null)}
              onSave={(v) => run(() => savePackage(null, v), () => setEditing(null))}
            />
          ) : (
            <button type="button" className="fx-btn" style={{ alignSelf: "flex-start" }} onClick={() => setEditing("new")}>
              + Add a package
            </button>
          )}
        </div>
      )}

      {editing_ && (
        <div className="fxp-group">
          <span className="fxp-head">Other order lists</span>
          <span style={{ fontSize: 12, color: "#fff" }}>Order lists whose style is not a package name above. A function uses the list whose style matches its style exactly.</span>
          {otherStyles.map((s) => (
            <div key={s} className="fxp-card">
              <span className="fxp-name">{s}</span>
              <RatioList style={s} ratios={ratiosFor(s)} run={run} busy={busy} />
            </div>
          ))}
          <NewStyle styles={[...names, ...otherStyles]} run={run} busy={busy} />
        </div>
      )}

      {manager && (
        <button type="button" className={`fx-btn ${editMode ? "" : "dark"}`} style={{ alignSelf: "flex-start" }} onClick={() => (setEditMode(!editMode), setEditing(null))}>
          {editMode ? "Done editing" : "Edit packages"}
        </button>
      )}
    </>
  )
}

function PackageForm({
  initial,
  cats,
  busy,
  onSave,
  onCancel,
}: {
  initial: { name: string; description: string; price: number | null; unit: string; category: string; sort: number; hidden: boolean }
  cats: string[]
  busy: boolean
  onSave: (v: { name: string; description: string; price: number | null; unit: string; category: string; sort: number; hidden: boolean }) => void
  onCancel: () => void
}) {
  const [name, setName] = useState(initial.name)
  const [category, setCategory] = useState(initial.category)
  const [price, setPrice] = useState(initial.price == null ? "" : String(initial.price))
  const [unit, setUnit] = useState(initial.unit === "each" ? "each" : "pp")
  const [description, setDescription] = useState(initial.description)
  const [sort, setSort] = useState(String(initial.sort))
  const [hidden, setHidden] = useState(initial.hidden)
  const [err, setErr] = useState("")
  return (
    <form
      className="fxp-form"
      onSubmit={(e) => {
        e.preventDefault()
        const p = price.trim() === "" ? null : Number(price.replace(/[$,\s]/g, ""))
        if (p != null && !Number.isFinite(p)) return setErr("Price must be a number, like 55 or 89.50.")
        setErr("")
        onSave({ name, description, price: p, unit, category, sort: Math.round(Number(sort) || 0), hidden })
      }}
    >
      <label className="fx-label">Package name</label>
      <input className="fx-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Hideout High Tea" />
      <label className="fx-label">Area</label>
      <input className="fx-input" list="fxp-cats" value={category} onChange={(e) => setCategory(e.target.value)} />
      <datalist id="fxp-cats">
        {cats.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <div className="fxp-two">
        <div>
          <label className="fx-label">Price ($)</label>
          <input className="fx-input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="55" />
        </div>
        <div>
          <label className="fx-label">Priced</label>
          <select className="fx-input" value={unit} onChange={(e) => setUnit(e.target.value)}>
            <option value="pp">Per person</option>
            <option value="each">Each</option>
          </select>
        </div>
      </div>
      <label className="fx-label">What is in it</label>
      <textarea className="fx-input" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} />
      <div className="fxp-two">
        <div>
          <label className="fx-label">Order on the page</label>
          <input className="fx-input" inputMode="numeric" value={sort} onChange={(e) => setSort(e.target.value)} />
        </div>
        <label className="fxp-tick" style={{ marginTop: 26 }}>
          <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
          Hide from staff
        </label>
      </div>
      {err && <div className="fxp-err" style={{ marginTop: 6 }}>{err}</div>}
      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        <button type="submit" className="fx-btn dark" disabled={busy}>Save</button>
        <button type="button" className="fx-btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}

function RatioList({ style, ratios, run, busy }: { style: string; ratios: RatioView[]; run: Run; busy: boolean }) {
  const [editing, setEditing] = useState<string | null>(null)
  const nextSort = ratios.length ? Math.max(...ratios.map((r) => r.sort)) + 1 : 0
  return (
    <div className="fxp-ratios">
      <span className="fx-caps gold">Order list · per guest</span>
      {ratios.length === 0 && <span className="fx-small fx-mute" style={{ padding: "6px 0" }}>No order list for this style yet. Order numbers stay empty until there is one.</span>}
      {ratios.map((r) =>
        editing === r.id ? (
          <RatioForm key={r.id} initial={r} busy={busy} onCancel={() => setEditing(null)} onSave={(v) => run(() => saveRatio(r.id, { ...v, style }), () => setEditing(null))} />
        ) : (
          <div key={r.id} className="fxp-ratio">
            <div style={{ flex: 1, minWidth: 0 }}>
              <div>
                <b>{r.item}</b>
                <span className="fx-mute"> · {r.ratio} per guest</span>
              </div>
              <div className="fx-small fx-mute">{[r.category, ROLES.find((x) => x.key === r.role)?.label ?? r.role].filter(Boolean).join(" · ")}</div>
              <div>
                {r.optional && <span className="fxp-mini">Optional, allergy guests only</span>}
                {r.allergens.map((a) => (
                  <span key={a} className="fxp-mini allergen">{allergenLabel(a)}</span>
                ))}
                {r.allergensConfirmed ? <span className="fxp-mini">Allergens confirmed</span> : <span className="fxp-mini warn">Allergens not confirmed</span>}
              </div>
            </div>
            <button type="button" className="fx-btn fxp-small-btn" onClick={() => setEditing(r.id)}>
              Edit
            </button>
          </div>
        ),
      )}
      {editing === "new" ? (
        <RatioForm
          initial={{ category: ratios[ratios.length - 1]?.category ?? "", item: "", ratio: 1, role: "pastry", allergens: [], allergensConfirmed: false, optional: false, sort: nextSort }}
          busy={busy}
          onCancel={() => setEditing(null)}
          onSave={(v) => run(() => saveRatio(null, { ...v, style }), () => setEditing(null))}
        />
      ) : (
        <button type="button" className="fx-btn fxp-small-btn" style={{ alignSelf: "flex-start", marginTop: 6 }} onClick={() => setEditing("new")}>
          + Add an item
        </button>
      )}
    </div>
  )
}

type RatioInput = { category: string; item: string; ratio: number; role: string; allergens: string[]; allergensConfirmed: boolean; optional: boolean; sort: number }

function RatioForm({ initial, busy, onSave, onCancel }: { initial: RatioInput; busy: boolean; onSave: (v: RatioInput) => void; onCancel: () => void }) {
  const [category, setCategory] = useState(initial.category)
  const [item, setItem] = useState(initial.item)
  const [ratio, setRatio] = useState(String(initial.ratio))
  const [role, setRole] = useState(initial.role)
  const [allergens, setAllergens] = useState<string[]>(initial.allergens)
  const [confirmed, setConfirmed] = useState(initial.allergensConfirmed)
  const [optional, setOptional] = useState(initial.optional)
  const [sort, setSort] = useState(String(initial.sort))
  const [err, setErr] = useState("")
  const toggle = (k: string) => setAllergens((a) => (a.includes(k) ? a.filter((x) => x !== k) : [...a, k]))
  return (
    <form
      className="fxp-form"
      onSubmit={(e) => {
        e.preventDefault()
        const n = Number(ratio.replace(",", "."))
        if (!Number.isFinite(n) || n < 0) return setErr("Amount per guest must be a number, like 1 or 0.5.")
        setErr("")
        onSave({ category, item, ratio: n, role, allergens, allergensConfirmed: confirmed, optional, sort: Math.round(Number(sort) || 0) })
      }}
    >
      <label className="fx-label">Item</label>
      <input className="fx-input" value={item} onChange={(e) => setItem(e.target.value)} placeholder="Scone with jam and cream" />
      <div className="fxp-two">
        <div>
          <label className="fx-label">Course</label>
          <input className="fx-input" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Sweet tier" />
        </div>
        <div>
          <label className="fx-label">Amount per guest</label>
          <input className="fx-input" inputMode="decimal" value={ratio} onChange={(e) => setRatio(e.target.value)} />
        </div>
      </div>
      <div className="fxp-two">
        <div>
          <label className="fx-label">Made by</label>
          <select className="fx-input" value={role} onChange={(e) => setRole(e.target.value)}>
            {ROLES.map((r) => (
              <option key={r.key} value={r.key}>{r.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="fx-label">Order in the list</label>
          <input className="fx-input" inputMode="numeric" value={sort} onChange={(e) => setSort(e.target.value)} />
        </div>
      </div>
      <label className="fx-label">Contains</label>
      <div className="fxp-chips">
        {ALLERGENS.map((a) => (
          <button key={a.key} type="button" className={`fxp-chip${allergens.includes(a.key) ? " on" : ""}`} aria-pressed={allergens.includes(a.key)} onClick={() => toggle(a.key)}>
            {a.label}
          </button>
        ))}
      </div>
      <label className="fxp-tick">
        <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
        Allergens confirmed with the kitchen
      </label>
      <label className="fxp-tick">
        <input type="checkbox" checked={optional} onChange={(e) => setOptional(e.target.checked)} />
        Optional: only made for allergy guests
      </label>
      {err && <div className="fxp-err" style={{ marginTop: 6 }}>{err}</div>}
      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        <button type="submit" className="fx-btn dark" disabled={busy}>Save</button>
        <button type="button" className="fx-btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}

/** Start an order list for a style that is not a package name yet (it must match the function's style exactly). */
function NewStyle({ styles, run, busy }: { styles: string[]; run: Run; busy: boolean }) {
  const [open, setOpen] = useState(false)
  const [style, setStyle] = useState("")
  const missing = FUNCTION_STYLES.map((s) => s.style).filter((s) => !styles.includes(s))
  if (!open)
    return (
      <button type="button" className="fx-btn" style={{ alignSelf: "flex-start" }} onClick={() => setOpen(true)}>
        + Start an order list for another style
      </button>
    )
  return (
    <div className="fxp-card">
      <label className="fx-label">Style (exactly as on the function)</label>
      <input className="fx-input" list="fxp-styles" value={style} onChange={(e) => setStyle(e.target.value)} placeholder="Set Brunch" />
      <datalist id="fxp-styles">
        {missing.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      {style.trim() ? (
        <RatioForm
          initial={{ category: "", item: "", ratio: 1, role: "pastry", allergens: [], allergensConfirmed: false, optional: false, sort: 0 }}
          busy={busy}
          onCancel={() => setOpen(false)}
          onSave={(v) => run(() => saveRatio(null, { ...v, style: style.trim() }), () => (setOpen(false), setStyle("")))}
        />
      ) : (
        <button type="button" className="fx-btn" style={{ alignSelf: "flex-start", marginTop: 8 }} onClick={() => setOpen(false)}>
          Cancel
        </button>
      )}
    </div>
  )
}
