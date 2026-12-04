"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMemo, useOptimistic, useState, useTransition } from "react"
import type { NumbersData } from "@/lib/fn/data"
import {
  addOrderExtra,
  generateNumbers,
  removeDietary,
  removeOrderExtra,
  renameOrderItem,
  saveDietary,
  setCourseDue,
  setItemAllergens,
  setOrderIncluded,
  setOrderOverride,
} from "@/lib/actions/fn"
import { ALLERGENS, GUEST_OPTIONS, allergenLabel, freeLabel, freeList, qtyOf, type GuestDiet, type OrderLine } from "@/lib/fn/plan"
import { FN_PATH, cleanTime, clock, shortDay } from "@/lib/fn/shared"

/**
 * Order numbers for one function (Shawna's mockup "Order numbers
 * calculator", Georgia's numbers screen): every line is guests x amount per
 * guest, rounded up. Managers tick what is served, set "Ready by" per course,
 * override a number, add extras and dietaries; everyone else reads.
 */

type Result = { ok: true; id?: string } | { ok: false; error: string }
type DietInput = { count: number; guest: string; requirement: string; allergens: string[]; note: string }

const CSS = `
.on-top{display:flex;gap:8px;flex-wrap:wrap;align-items:stretch}
.on-stat{background:var(--fx-card);border-radius:14px;padding:8px 12px;text-align:center;flex:1;min-width:84px}
.on-stat b{display:block;font-family:Georgia,serif;font-size:24px;line-height:1.15}
.on-stat span{font-size:11px;color:var(--fx-mute)}
.on-stat.gold{background:var(--fx-goldfill)}
.on-stat.gold span{color:var(--fx-goldink)}
.on-stat.amber b{color:var(--fx-amber)}
.on-note{margin:0;font-size:12px;color:#fff}
.on-note a{color:#fff}
.on-printrow{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}
.on-grid{display:grid;gap:14px;align-items:start}
@media(min-width:768px){.on-grid{grid-template-columns:minmax(0,3fr) minmax(0,2fr)}}
.on-col{display:flex;flex-direction:column;gap:14px;min-width:0}
.on-head{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding-bottom:2px}
.on-line{display:flex;gap:10px;align-items:flex-start;padding:9px 0;border-bottom:1px solid var(--fx-line)}
.on-line:last-child{border-bottom:0}
.on-line.off{opacity:.5}
.on-line.off .on-name{text-decoration:line-through}
.on-line.plate{background:var(--fx-goldfill);margin:2px -8px;padding:9px 8px;border-radius:10px;border-bottom:0}
.on-line.nosafe{background:var(--fx-redfill);margin:2px -8px;padding:9px 8px;border-radius:10px;border-bottom:0}
.on-line input[type=checkbox]{width:22px;height:22px;margin:2px 0 0;flex-shrink:0}
.on-main{flex:1;min-width:0}
.on-name{font-family:Georgia,serif;font-size:16px;line-height:1.25}
.on-sub{font-size:12px;color:var(--fx-mute);margin-top:1px}
.on-nosafe{font-size:13px;color:var(--fx-red);font-weight:700;margin-top:2px}
.on-qtycol{display:flex;flex-direction:column;align-items:flex-end;gap:2px;flex-shrink:0}
.on-qty{font-family:Georgia,serif;font-weight:700;font-size:20px;min-width:48px;min-height:38px;text-align:right;background:none;border:0;padding:4px 6px;color:var(--fx-ink);line-height:1.2}
button.on-qty{border:1px dashed #CFCBC2;border-radius:8px;cursor:pointer;background:#fff}
.on-qty.changed{color:var(--fx-goldink)}
.on-was{font-size:11px;color:var(--fx-mute);text-align:right}
.on-chips{display:flex;flex-wrap:wrap;gap:4px;margin-top:5px;align-items:center;background:none;border:0;padding:0;text-align:left;font:inherit;color:inherit}
button.on-chips{cursor:pointer}
.on-chip{font-size:11px;padding:2px 8px;border-radius:999px;background:#EFEDE7;color:var(--fx-ink);border:1px solid transparent}
.on-chip.unconf{background:var(--fx-amberfill);color:var(--fx-amber);border:1px dashed var(--fx-amber)}
.on-chip.free{background:var(--fx-redfill);color:var(--fx-red)}
.on-unconf{font-size:11px;color:var(--fx-amber)}
.on-edit{background:#F4F3EF;border-radius:12px;padding:10px;margin:2px 0 8px;display:flex;flex-direction:column;gap:8px}
.on-toggles{display:flex;flex-wrap:wrap;gap:6px}
.on-toggle{font-size:13px;padding:6px 12px;border-radius:999px;border:1px solid var(--fx-line);background:#fff;color:var(--fx-ink);cursor:pointer;min-height:34px}
.on-toggle.on{background:var(--fx-ink);border-color:var(--fx-ink);color:#fff}
.on-toggle.go{background:var(--fx-green);border-color:var(--fx-green);color:#fff}
.on-toggle:disabled{opacity:.5;cursor:default}
.on-due{font-size:12px;color:var(--fx-mute);background:none;border:0;padding:6px 0;cursor:pointer;min-height:32px}
.on-due b{color:var(--fx-goldink)}
.on-link{background:none;border:0;padding:4px 0;color:var(--fx-goldink);text-decoration:underline;font-size:12px;cursor:pointer}
.on-link.red{color:var(--fx-red)}
.on-err{background:var(--fx-redfill);color:var(--fx-red);border-radius:12px;padding:10px 12px;font-size:14px}
.on-diet{padding:10px 0;border-bottom:1px solid var(--fx-line);display:flex;flex-direction:column;gap:4px;font-size:14px}
.on-diet:last-child{border-bottom:0}
.on-form{display:flex;flex-direction:column;gap:2px}
.on-two{display:grid;grid-template-columns:90px minmax(0,1fr);gap:8px}
.on-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
.on-guide{font-size:13px}
.on-guide summary{cursor:pointer;color:var(--fx-mute);font-size:12px;padding:4px 0}
`

const dueText = (due: string) => clock(due) || due
const ratioText = (r: number) => String(Number(Number(r).toFixed(2)))
const isExtra = (l: OrderLine) => l.ratio == null && !l.allergyPlate
const isNoSafe = (l: OrderLine) => l.allergyPlate && l.allergyNote.startsWith("NO SAFE")
const tidy = (s: string) => s.replace(/\s*[\u2013\u2014]\s*/g, ", ")
const ROLE_WORD: Record<string, string> = { pastry: "Pastry", kitchen: "Kitchen", foh: "FOH", admin: "Office" }

/** "1 x Gluten free", "2 x Coeliac (gluten free)". */
function dietLabel(d: Pick<GuestDiet, "requirement" | "allergens">): string {
  const free = freeList(d.allergens)
  const req = d.requirement.trim()
  if (!req) return free || "Dietary"
  return free && !req.toLowerCase().includes(free) ? `${req} (${free})` : req
}

/** Guide entries that fit a guest's requirement (a loose match, shown as "from the guide"). */
const GUIDE_KEYS: { re: RegExp; tags: string[] }[] = [
  { re: /gluten|coeliac|celiac/, tags: ["gluten"] },
  { re: /vegan/, tags: [] },
  { re: /vegetarian/, tags: ["vegetarian"] },
  { re: /dairy|lactose/, tags: ["dairy"] },
  { re: /seafood|pescatarian|shellfish|\bfish\b/, tags: ["fish", "shellfish"] },
  { re: /pregnan/, tags: [] },
  { re: /\bnuts?\b|peanut/, tags: ["nuts", "peanuts"] },
]
function guideFor(d: GuestDiet, guide: NumbersData["guide"]): NumbersData["guide"] {
  const text = `${d.requirement} ${d.note}`.toLowerCase()
  return guide.filter((g) => {
    const req = g.requirement.toLowerCase()
    const key = GUIDE_KEYS.find((k) => k.re.test(req))
    if (!key) return req.length > 2 && text.includes(req)
    return key.re.test(text) || key.tags.some((t) => d.allergens.includes(t))
  })
}

export function OrderNumbers({ data }: { data: NumbersData }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState("")
  const [lines, patchLine] = useOptimistic(data.lines, (state: OrderLine[], p: { id: string; patch: Partial<OrderLine> }) =>
    state.map((l) => (l.id === p.id ? { ...l, ...p.patch } : l)),
  )
  const [editQty, setEditQty] = useState<string | null>(null)
  const [qtyDraft, setQtyDraft] = useState("")
  const [editTags, setEditTags] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [nameDraft, setNameDraft] = useState("")
  const [dietForm, setDietForm] = useState<string | null>(null) // "new" or a dietary id
  const [extraOpen, setExtraOpen] = useState(false)

  const fn = data.fn
  const manager = data.me.manager

  function run(action: () => Promise<Result>, opt?: { id: string; patch: Partial<OrderLine> }, after?: () => void) {
    setError("")
    start(async () => {
      if (opt) patchLine(opt)
      const r = await action()
      if (!r.ok) {
        setError(r.error)
        return
      }
      after?.()
      router.refresh()
    })
  }

  const courses = useMemo(() => {
    const out: { category: string; lines: OrderLine[]; due: string }[] = []
    for (const l of lines) {
      if (isExtra(l)) continue
      let c = out.find((x) => x.category === l.category)
      if (!c) out.push((c = { category: l.category, lines: [], due: "" }))
      c.lines.push(l)
      if (!c.due && l.due) c.due = l.due
    }
    return out
  }, [lines])
  const extras = lines.filter(isExtra)
  const extrasDue = extras.find((l) => l.category === "Extras" && l.due)?.due ?? ""
  const pieces = lines.filter((l) => l.included).reduce((s, l) => s + qtyOf(l), 0)
  const dietCount = data.dietary.reduce((s, d) => s + d.count, 0)
  const allergyCount = data.dietary.filter((d) => d.allergens.length).reduce((s, d) => s + d.count, 0)
  const unconfirmed = lines.some((l) => l.included && !l.allergensConfirmed && !isNoSafe(l))
  const roles = new Set(lines.filter((l) => l.included).map((l) => l.role))
  const twoRoles = roles.size > 1
  const base = `${FN_PATH}/${encodeURIComponent(fn.id)}`
  const categories = [...new Set([...courses.map((c) => c.category), "Extras"])]

  // Allergy check, from NumbersData.clashes: what each allergy guest cannot
  // have, and whether an allergy line already swaps it.
  const clashGroups = useMemo(() => {
    const groups: { guest: string; diet: GuestDiet | null; items: { item: string; because: string[] }[] }[] = []
    for (const c of data.clashes) {
      let g = groups.find((x) => x.guest === c.guest)
      if (!g) {
        const diet = data.dietary.find((d) => (d.guest.trim() || d.requirement || "Allergy guest") === c.guest) ?? null
        groups.push((g = { guest: c.guest, diet, items: [] }))
      }
      g.items.push({ item: c.item, because: c.because })
    }
    return groups.map((g) => {
      const mine = g.diet ? data.allocations.filter((a) => a.guestId === g.diet!.id) : []
      // A "no safe option" line also handles its items (it is flagged on its own), so only items no allergy line names are uncovered.
      const covered = new Set(mine.flatMap((a) => a.replaces.map((r) => r.toLowerCase())))
      return {
        ...g,
        makes: mine.flatMap((a) => a.makes),
        noSafe: mine.filter((a) => a.noSafeOption).map((a) => a.category),
        uncovered: g.items.filter((i) => !covered.has(i.item.toLowerCase())).map((i) => i.item),
      }
    })
  }, [data.clashes, data.dietary, data.allocations])

  function saveQty(line: OrderLine) {
    const t = qtyDraft.trim()
    const v = t === "" ? null : Number(t)
    setEditQty(null)
    if (v !== null && (!Number.isFinite(v) || v < 0)) {
      setError("Type a whole number, or leave it empty to use the worked out number.")
      return
    }
    const value = v === null ? null : Math.round(v)
    if (value === line.override) return
    run(() => setOrderOverride(line.id, value), { id: line.id, patch: { override: value } })
  }

  function qtyCell(line: OrderLine) {
    if (isNoSafe(line)) return <span className="on-sub" style={{ color: "var(--fx-red)", fontWeight: 700 }}>Ask the chef</span>
    const q = qtyOf(line)
    const changed = line.override != null && line.override !== line.computed
    return (
      <div className="on-qtycol">
        {editQty === line.id ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              saveQty(line)
            }}
            style={{ display: "flex", gap: 6, alignItems: "center" }}
          >
            <input
              className="fx-input"
              type="number"
              inputMode="numeric"
              min={0}
              autoFocus
              aria-label={`Number of ${line.item}`}
              value={qtyDraft}
              placeholder={String(line.computed)}
              onChange={(e) => setQtyDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setEditQty(null)}
              style={{ width: 76, padding: "6px 8px", textAlign: "right" }}
            />
            <button type="submit" className="on-toggle on" disabled={pending}>Save</button>
          </form>
        ) : manager && line.included ? (
          <button
            type="button"
            className={`on-qty${changed ? " changed" : ""}`}
            aria-label={`${line.item}: ${q}. Tap to change`}
            onClick={() => {
              setEditQty(line.id)
              setQtyDraft(line.override != null ? String(line.override) : String(line.computed))
            }}
          >
            {q}
          </button>
        ) : (
          <span className={`on-qty${changed ? " changed" : ""}`}>{q}</span>
        )}
        {line.override != null && editQty !== line.id && (
          <span className="on-was">
            {changed ? `worked out ${line.computed}` : "set by hand"}
            {manager && (
              <>
                {" · "}
                <button type="button" className="on-link" disabled={pending} onClick={() => run(() => setOrderOverride(line.id, null), { id: line.id, patch: { override: null } })}>
                  use {line.computed}
                </button>
              </>
            )}
          </span>
        )}
      </div>
    )
  }

  function tagsRow(line: OrderLine) {
    const body = (
      <>
        {line.allergens.length ? (
          line.allergens.map((a) => (
            <span key={a} className={`on-chip${line.allergensConfirmed ? "" : " unconf"}`}>
              {allergenLabel(a).toLowerCase()}
            </span>
          ))
        ) : (
          <span className={`on-chip${line.allergensConfirmed ? "" : " unconf"}`}>no allergens tagged</span>
        )}
        {!line.allergensConfirmed && <span className="on-unconf">unconfirmed{manager ? ", tap to check" : ""}</span>}
      </>
    )
    return manager ? (
      <button type="button" className="on-chips" onClick={() => setEditTags(editTags === line.id ? null : line.id)} aria-expanded={editTags === line.id}>
        {body}
      </button>
    ) : (
      <div className="on-chips">{body}</div>
    )
  }

  function tagEditor(line: OrderLine) {
    if (editTags !== line.id) return null
    const save = (next: string[]) => run(() => setItemAllergens(line.id, next, true), { id: line.id, patch: { allergens: next, allergensConfirmed: true } })
    return (
      <div className="on-edit">
        <span className="fx-small fx-mute">Tick everything {line.item} contains. Saving marks it checked.</span>
        <div className="on-toggles">
          {ALLERGENS.map((a) => {
            const on = line.allergens.includes(a.key)
            return (
              <button key={a.key} type="button" className={`on-toggle${on ? " on" : ""}`} aria-pressed={on} disabled={pending} onClick={() => save(on ? line.allergens.filter((x) => x !== a.key) : [...line.allergens, a.key])}>
                {a.label}
              </button>
            )
          })}
        </div>
        <div className="on-toggles">
          {!line.allergensConfirmed && (
            <button type="button" className="on-toggle go" disabled={pending} onClick={() => save(line.allergens)}>
              Confirm as is
            </button>
          )}
          <button type="button" className="on-toggle" onClick={() => setEditTags(null)}>
            Done
          </button>
        </div>
      </div>
    )
  }

  function lineRow(line: OrderLine) {
    const noSafe = isNoSafe(line)
    return (
      <div key={line.id}>
        <div className={`on-line${line.included ? "" : " off"}${noSafe ? " nosafe" : line.allergyPlate ? " plate" : ""}`}>
          {manager && (
            <input
              type="checkbox"
              aria-label={`Serving ${line.item}`}
              title={line.included ? "Serving. Untick to leave it off." : "Not serving. Tick to serve it."}
              checked={line.included}
              disabled={pending}
              onChange={(e) => run(() => setOrderIncluded(line.id, e.target.checked), { id: line.id, patch: { included: e.target.checked } })}
            />
          )}
          <div className="on-main">
            {line.allergyPlate && <span className={`fx-caps ${noSafe ? "" : "amber"}`} style={noSafe ? { color: "var(--fx-red)" } : undefined}>{noSafe ? "No safe option" : "Allergy"}</span>}
            <div className="on-name">{line.item}</div>
            {noSafe ? (
              <div className="on-nosafe">{line.allergyNote}</div>
            ) : (
              <>
                <div className="on-sub">
                  {line.allergyPlate
                    ? line.allergyNote
                    : !line.included
                      ? "Not serving"
                      : line.ratio != null
                        ? `${ratioText(line.ratio)} per guest`
                        : "Number typed in"}
                  {twoRoles ? ` · ${ROLE_WORD[line.role] ?? line.role}` : ""}
                </div>
                {tagsRow(line)}
              </>
            )}
          </div>
          {qtyCell(line)}
        </div>
        {tagEditor(line)}
      </div>
    )
  }

  const noLines = lines.length === 0

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />

      <div className="on-top">
        <div className="on-stat gold">
          <b>{fn.pax ?? "?"}</b>
          <span>Guests{fn.kidsPax ? ` + ${fn.kidsPax} kids` : ""}</span>
        </div>
        <div className="on-stat">
          <b>{pieces}</b>
          <span>Pieces</span>
        </div>
        <div className={`on-stat${allergyCount ? " amber" : ""}`}>
          <b>{dietCount}</b>
          <span>Dietary</span>
        </div>
      </div>
      <p className="on-note">
        Guests come from the function. {manager ? <Link href={base}>Change them there</Link> : "Change them there"} and these numbers follow.
        {fn.numbersAt ? ` Worked out ${shortDay(fn.numbersAt.slice(0, 10))}, ${clock(fn.numbersAt.slice(11, 16))}.` : ""}
      </p>

      {(roles.has("pastry") || roles.has("kitchen")) && (
        <div className="on-printrow fx-noprint">
          {roles.has("pastry") && <Link href={`${base}/print?role=pastry`} className="fx-btn gold">Print for pastry</Link>}
          {roles.has("kitchen") && <Link href={`${base}/print?role=kitchen`} className="fx-btn">Print for kitchen</Link>}
        </div>
      )}

      {error && <div className="on-err" role="alert">{error}</div>}

      {clashGroups.length > 0 && (
        <div className="fx-card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span className="fx-caps amber">Allergy check</span>
          {clashGroups.map((g) => {
            const bad = g.uncovered.length > 0 || g.noSafe.length > 0
            return (
              <div key={g.guest} className={bad ? "fx-allergy" : "fx-warn"} style={{ fontSize: 13 }}>
                <b>
                  {g.guest}
                  {g.diet && g.diet.count > 1 ? ` x${g.diet.count}` : ""}
                  {g.diet && g.diet.allergens.length ? `, ${freeList(g.diet.allergens)}` : ""}:
                </b>{" "}
                can&apos;t have {g.items.map((i) => `${i.item} (${i.because.map((b) => allergenLabel(b).toLowerCase()).join(", ")})`).join(", ")}.
                {g.makes.length > 0 && ` Swapped for ${g.makes.map((m) => `${m.qty} x ${m.item}`).join(", ")}.`}
                {g.noSafe.length > 0 && ` No safe option for ${g.noSafe.join(", ").toLowerCase()}. Ask the chef.`}
                {g.uncovered.length > 0 && ` No allergy line covers ${g.uncovered.join(", ")}. Add a safe swap in Extras${manager ? " or untick it" : ""}.`}
              </div>
            )
          })}
        </div>
      )}

      {unconfirmed && (
        <div className="fx-warn" style={{ fontSize: 13 }}>
          Some allergen tags are best guesses (dashed). {manager ? "Tap an item's allergens to check and confirm them before printing." : "A manager checks them before printing."}
        </div>
      )}

      <div className="on-grid">
        <div className="on-col">
          {noLines ? (
            <div className="fx-card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {!fn.style ? (
                <p style={{ margin: 0 }}>
                  This function has no package yet, so there is no item list.{" "}
                  {manager ? <Link href={base}>Set the package on the function</Link> : "A manager sets it on the function."}
                </p>
              ) : !data.hasRatios ? (
                <p style={{ margin: 0 }}>
                  The {fn.style} package has no item list yet, so nothing can be worked out. <Link href={`${FN_PATH}/packages`}>Packages</Link>
                </p>
              ) : fn.pax == null ? (
                <p style={{ margin: 0 }}>
                  Guests are not set yet, so there is nothing to work out. {manager ? <Link href={base}>Add guests on the function</Link> : "A manager adds them on the function."}
                </p>
              ) : manager ? (
                <>
                  <p style={{ margin: 0 }}>No numbers yet for this function.</p>
                  <button type="button" className="fx-btn dark" style={{ alignSelf: "flex-start" }} disabled={pending} onClick={() => run(() => generateNumbers(fn.id))}>
                    {pending ? "Working out..." : "Work out the numbers"}
                  </button>
                </>
              ) : (
                <p style={{ margin: 0 }}>No numbers yet. A manager works them out.</p>
              )}
            </div>
          ) : (
            courses.map((c) => (
              <div key={c.category} className="fx-card">
                <div className="on-head">
                  <span className="fx-caps gold">{c.category || "Items"}</span>
                  <DueControl due={c.due} manager={manager} busy={pending} onSave={(v) => run(() => setCourseDue(fn.id, c.category, v))} />
                </div>
                {c.lines.map(lineRow)}
              </div>
            ))
          )}
          {!noLines && manager && data.hasRatios && !fn.numbersAt && (
            <div className="fx-warn" style={{ fontSize: 13, display: "flex", flexDirection: "column", gap: 6 }}>
              These numbers are not following guests yet.
              <button type="button" className="fx-btn" style={{ alignSelf: "flex-start" }} disabled={pending} onClick={() => run(() => generateNumbers(fn.id))}>
                Work them out again
              </button>
            </div>
          )}
        </div>

        <div className="on-col">
          <div className="fx-card" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div className="on-head">
              <span className="fx-caps gold">Dietary swaps</span>
              {manager && dietForm !== "new" && (
                <button type="button" className="on-link" onClick={() => setDietForm("new")}>
                  + Add a dietary
                </button>
              )}
            </div>
            {fn.dietText && <div className="fx-small fx-mute">From the booking: {tidy(fn.dietText)}</div>}
            {dietForm === "new" && (
              <DietForm busy={pending} onCancel={() => setDietForm(null)} onSave={(d) => run(() => saveDietary(fn.id, null, d), undefined, () => setDietForm(null))} />
            )}
            {data.dietary.length === 0 && dietForm !== "new" && <p className="fx-mute" style={{ margin: "4px 0" }}>No dietaries on this function.</p>}
            {data.dietary.map((d) =>
              dietForm === d.id ? (
                <DietForm key={d.id} initial={d} busy={pending} onCancel={() => setDietForm(null)} onSave={(v) => run(() => saveDietary(fn.id, d.id, v), undefined, () => setDietForm(null))} />
              ) : (
                <div key={d.id} className="on-diet">
                  <div className={d.allergens.length ? "fx-allergy" : undefined} style={d.allergens.length ? { fontSize: 14 } : undefined}>
                    <b>
                      {d.count} x {dietLabel(d)}
                    </b>
                    {d.guest ? `, ${d.guest}` : ""}
                    {d.note ? `. ${tidy(d.note)}` : ""}
                  </div>
                  {d.allergens.length > 0 && (
                    <div className="on-chips">
                      {d.allergens.map((a) => (
                        <span key={a} className="on-chip free">{freeLabel(a)}</span>
                      ))}
                    </div>
                  )}
                  {guideFor(d, data.guide).map((g) => (
                    <div key={g.id} className="on-guide">
                      <span className="fx-mute">Guide, {g.requirement.toLowerCase()}:</span> {tidy(g.note)}
                    </div>
                  ))}
                  {manager && (
                    <span style={{ display: "flex", gap: 14 }}>
                      <button type="button" className="on-link" onClick={() => setDietForm(d.id)}>
                        Change
                      </button>
                      <button
                        type="button"
                        className="on-link red"
                        disabled={pending}
                        onClick={() => {
                          if (window.confirm(`Remove ${d.count} x ${dietLabel(d)}${d.guest ? ` (${d.guest})` : ""}?`)) run(() => removeDietary(d.id))
                        }}
                      >
                        Remove
                      </button>
                    </span>
                  )}
                </div>
              ),
            )}
            {data.guide.length > 0 && (
              <details className="on-guide">
                <summary>Full dietary guide for this package</summary>
                {data.guide.map((g) => (
                  <div key={g.id} style={{ padding: "4px 0" }}>
                    <b>{g.requirement}:</b> {tidy(g.note)}
                  </div>
                ))}
              </details>
            )}
          </div>

          <div className="fx-card" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div className="on-head">
              <span className="fx-caps gold">Extras</span>
              {extras.some((l) => l.category === "Extras") && (
                <DueControl due={extrasDue} manager={manager} busy={pending} onSave={(v) => run(() => setCourseDue(fn.id, "Extras", v))} />
              )}
            </div>
            {fn.extras && (
              <div className="fx-warn" style={{ fontSize: 13 }}>
                <b>On the invoice:</b> {tidy(fn.extras)}
                <div className="fx-small" style={{ marginTop: 4 }}>Cakes on the invoice: add them here or in Pastry Orders, not both.</div>
              </div>
            )}
            {extras.length === 0 && <p className="fx-mute" style={{ margin: "4px 0", fontSize: 14 }}>No extras.</p>}
            {extras.map((line) => (
              <div key={line.id} className={`on-line${line.included ? "" : " off"}`}>
                <div className="on-main">
                  {renaming === line.id ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        const n = nameDraft.trim()
                        setRenaming(null)
                        if (n && n !== line.item) run(() => renameOrderItem(line.id, n), { id: line.id, patch: { item: n } })
                      }}
                      style={{ display: "flex", gap: 6 }}
                    >
                      <input className="fx-input" autoFocus value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} aria-label="Extra name" style={{ padding: "6px 8px" }} />
                      <button type="submit" className="on-toggle on" disabled={pending}>Save</button>
                    </form>
                  ) : (
                    <div className="on-name">{line.item}</div>
                  )}
                  <div className="on-sub">
                    {ROLE_WORD[line.role] ?? line.role}
                    {line.category && line.category !== "Extras" ? ` · ${line.category}` : ""}
                    {!line.included ? " · not serving" : ""}
                  </div>
                  {manager && renaming !== line.id && (
                    <span style={{ display: "flex", gap: 14 }}>
                      <button
                        type="button"
                        className="on-link"
                        onClick={() => {
                          setRenaming(line.id)
                          setNameDraft(line.item)
                        }}
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        className="on-link red"
                        disabled={pending}
                        onClick={() => {
                          if (window.confirm(`Remove ${line.item}?`)) run(() => removeOrderExtra(line.id))
                        }}
                      >
                        Remove
                      </button>
                    </span>
                  )}
                </div>
                {qtyCell(line)}
              </div>
            ))}
            {manager &&
              (extraOpen ? (
                <ExtraForm categories={categories} busy={pending} onCancel={() => setExtraOpen(false)} onSave={(x) => run(() => addOrderExtra(fn.id, x), undefined, () => setExtraOpen(false))} />
              ) : (
                <button type="button" className="fx-btn" style={{ alignSelf: "flex-start", marginTop: 6 }} onClick={() => setExtraOpen(true)}>
                  + Add an extra
                </button>
              ))}
          </div>

          <p className="on-note">
            Item list and amounts per guest come from each package. Managers edit them in <Link href={`${FN_PATH}/packages`}>Packages</Link>.
          </p>
        </div>
      </div>
    </>
  )
}

function DueControl({ due, manager, busy, onSave }: { due: string; manager: boolean; busy: boolean; onSave: (v: string) => void }) {
  const [open, setOpen] = useState(false)
  const [v, setV] = useState("")
  if (!manager) return due ? <span className="fx-small fx-mute">Ready by <b style={{ color: "var(--fx-goldink)" }}>{dueText(due)}</b></span> : null
  if (!open)
    return (
      <button
        type="button"
        className="on-due"
        onClick={() => {
          setV(cleanTime(due))
          setOpen(true)
        }}
      >
        {due ? (
          <>
            Ready by <b>{dueText(due)}</b>
          </>
        ) : (
          "Set ready by"
        )}
      </button>
    )
  return (
    <span style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
      <input type="time" className="fx-input" aria-label="Ready by" value={v} onChange={(e) => setV(e.target.value)} style={{ width: 120, padding: "5px 8px" }} />
      <button
        type="button"
        className="on-toggle on"
        disabled={busy || !v}
        onClick={() => {
          onSave(v)
          setOpen(false)
        }}
      >
        Save
      </button>
      {due && (
        <button
          type="button"
          className="on-toggle"
          disabled={busy}
          onClick={() => {
            onSave("")
            setOpen(false)
          }}
        >
          Clear
        </button>
      )}
      <button type="button" className="on-link" onClick={() => setOpen(false)}>
        Cancel
      </button>
    </span>
  )
}

function DietForm({ initial, busy, onSave, onCancel }: { initial?: GuestDiet; busy: boolean; onSave: (d: DietInput) => void; onCancel: () => void }) {
  const [count, setCount] = useState(String(initial?.count ?? 1))
  const [guest, setGuest] = useState(initial?.guest ?? "")
  const [requirement, setRequirement] = useState(initial?.requirement ?? "")
  const [allergens, setAllergens] = useState<string[]>(initial?.allergens ?? [])
  const [note, setNote] = useState(initial?.note ?? "")
  return (
    <form
      className="on-edit on-form"
      onSubmit={(e) => {
        e.preventDefault()
        onSave({ count: Math.max(1, Math.round(Number(count) || 1)), guest, requirement, allergens, note })
      }}
    >
      <div className="on-two">
        <div>
          <label className="fx-label" htmlFor="on-d-count">Guests</label>
          <input id="on-d-count" className="fx-input" type="number" inputMode="numeric" min={1} value={count} onChange={(e) => setCount(e.target.value)} />
        </div>
        <div>
          <label className="fx-label" htmlFor="on-d-guest">Guest name or seat (optional)</label>
          <input id="on-d-guest" className="fx-input" value={guest} onChange={(e) => setGuest(e.target.value)} />
        </div>
      </div>
      <label className="fx-label" htmlFor="on-d-req">Requirement, as the customer wrote it</label>
      <input id="on-d-req" className="fx-input" value={requirement} placeholder="Coeliac" onChange={(e) => setRequirement(e.target.value)} />
      <span className="fx-label">Tick what they need</span>
      <div className="on-toggles">
        {GUEST_OPTIONS.map((o) => {
          const on = allergens.includes(o.key)
          return (
            <button key={o.key} type="button" className={`on-toggle${on ? " on" : ""}`} aria-pressed={on} onClick={() => setAllergens(on ? allergens.filter((a) => a !== o.key) : [...allergens, o.key])}>
              {o.free}
            </button>
          )
        })}
      </div>
      <label className="fx-label" htmlFor="on-d-note">Note for the kitchen (optional)</label>
      <input id="on-d-note" className="fx-input" value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="on-actions">
        <button type="submit" className="fx-btn dark" disabled={busy}>
          {initial ? "Save" : "Add dietary"}
        </button>
        <button type="button" className="fx-btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}

function ExtraForm({ categories, busy, onSave, onCancel }: { categories: string[]; busy: boolean; onSave: (x: { item: string; qty: number; role: string; category: string }) => void; onCancel: () => void }) {
  const [item, setItem] = useState("")
  const [qty, setQty] = useState("1")
  const [role, setRole] = useState("pastry")
  const [category, setCategory] = useState("Extras")
  return (
    <form
      className="on-edit on-form"
      onSubmit={(e) => {
        e.preventDefault()
        onSave({ item, qty: Math.max(0, Math.round(Number(qty) || 0)), role, category })
      }}
    >
      <label className="fx-label" htmlFor="on-x-item">What is it</label>
      <input id="on-x-item" className="fx-input" value={item} placeholder="Chocolate celebration cake" onChange={(e) => setItem(e.target.value)} />
      <div className="on-two">
        <div>
          <label className="fx-label" htmlFor="on-x-qty">How many</label>
          <input id="on-x-qty" className="fx-input" type="number" inputMode="numeric" min={0} value={qty} onChange={(e) => setQty(e.target.value)} />
        </div>
        <div>
          <label className="fx-label" htmlFor="on-x-role">Who makes it</label>
          <select id="on-x-role" className="fx-input" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="pastry">Pastry</option>
            <option value="kitchen">Kitchen</option>
            <option value="foh">FOH</option>
          </select>
        </div>
      </div>
      <label className="fx-label" htmlFor="on-x-cat">Course</label>
      <select id="on-x-cat" className="fx-input" value={category} onChange={(e) => setCategory(e.target.value)}>
        {categories.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
      <div className="on-actions">
        <button type="submit" className="fx-btn dark" disabled={busy || !item.trim()}>
          Add extra
        </button>
        <button type="button" className="fx-btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
