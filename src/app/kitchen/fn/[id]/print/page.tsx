export const dynamic = "force-dynamic"

import { notFound } from "next/navigation"
import { PrintNow } from "@/components/kitchen/PrintNow"
import { metaLine } from "@/components/fn/ui"
import { getNumbers } from "@/lib/fn/data"
import { allergyMenu, freeList, qtyOf, type GuestDiet, type OrderLine } from "@/lib/fn/plan"
import { FN_PATH, brisbaneIso, clock, dmy } from "@/lib/fn/shared"

/**
 * Printed kitchen or pastry sheet for one function (?role=kitchen|pastry),
 * Georgia's prepSheet.ts as a normal A4 page: allergy strip, timing strip,
 * each course with its numbers (override, else worked out), a bagel total,
 * then one Allergy menu box per allergy guest. The bar with Back and Print
 * never prints; the print box opens by itself (Save as PDF lives there).
 */

const CSS = `
.fs{position:fixed;inset:0;z-index:50;overflow:auto;background:#fff;color:#2E2E2C;font-family:Georgia,"Iowan Old Style",Palatino,serif;line-height:1.35;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.fs *{box-sizing:border-box}
.fs .pp-bar{position:sticky;top:0;z-index:2;display:flex;gap:10px;align-items:center;justify-content:space-between;background:#fff;border-bottom:1px solid #ddd;padding:10px 18px;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",Helvetica,Arial,sans-serif}
.fs .pp-bar a,.fs .pp-bar button{font:inherit;font-size:15px;font-weight:600;border-radius:999px;padding:9px 16px;border:1px solid #000;background:#fff;color:#000;text-decoration:none;cursor:pointer}
.fs .pp-bar button{background:#000;color:#fff}
.fs-sans{font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",Helvetica,Arial,sans-serif}
.fs-page{max-width:210mm;margin:0 auto;padding:28px 32px 48px}
.fs-letter{display:flex;align-items:baseline;gap:14px;border-bottom:2px solid #3B3B3B;padding-bottom:14px;margin-bottom:22px}
.fs-brand{font-weight:700;font-size:28px;line-height:1}
.fs-brandsub{font-size:11px;letter-spacing:.24em;text-transform:uppercase;color:#6E6E6A}
.fs-title{font-weight:700;font-size:28px;margin:0 0 4px}
.fs-meta{font-size:14px;color:#6E6E6A;margin-bottom:20px}
.fs-meta b{color:#2E2E2C}
.fs-allergy{border:1.5px solid #B45309;background:#FDF3E7;border-radius:12px;padding:12px 16px;margin-bottom:20px;break-inside:avoid}
.fs-caps{font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;color:#9A6B12;font-weight:700;margin-bottom:6px}
.fs-aline{font-size:14px;margin-bottom:3px}
.fs-asub{font-size:12px;color:#55524C;margin-top:6px}
.fs-awarn{font-size:12px;color:#B42318;margin-top:4px;font-weight:700}
.fs-timing{display:flex;gap:12px 28px;flex-wrap:wrap;background:#F4F3EF;border-radius:12px;padding:14px 18px;margin-bottom:26px;break-inside:avoid}
.fs-time{font-weight:700;font-size:22px;line-height:1}
.fs-tcat{font-size:10.5px;letter-spacing:.12em;text-transform:uppercase;color:#6E6E6A;margin-top:4px}
.fs-cat{margin-bottom:24px;break-inside:avoid}
.fs-cathead{display:flex;justify-content:space-between;align-items:baseline;border-bottom:1.5px solid #2E2E2C;padding-bottom:7px;margin-bottom:4px}
.fs-catname{font-weight:600;font-size:14.5px;letter-spacing:.12em;text-transform:uppercase}
.fs-due{background:#F1E9DC;color:#9A6B12;font-size:12px;font-weight:700;padding:4px 11px;border-radius:999px}
.fs-row{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:9px 0;border-bottom:1px dashed #DDDAD2}
.fs-row.plate{background:#FDF3E7;padding-left:8px;padding-right:8px}
.fs-row.nosafe{background:#FCE9E7;color:#B42318;padding-left:8px;padding-right:8px}
.fs-row.total{background:#F4F3EF;border-top:1.5px solid #2E2E2C;border-bottom:0;font-weight:700;padding-left:8px;padding-right:8px}
.fs-name{font-size:16.5px}
.fs-note{display:block;font-size:11.5px;color:#55524C;font-weight:400;margin-top:2px}
.fs-row.nosafe .fs-note{color:#B42318;font-weight:700}
.fs-qty{font-weight:700;font-size:24px;min-width:44px;text-align:right}
.fs-menu{border:1.5px solid #B45309;border-radius:12px;padding:16px 20px;margin-top:28px;break-inside:avoid}
.fs-mtitle{font-weight:700;font-size:18px}
.fs-msub{font-size:12px;color:#9A6B12;margin:3px 0 12px}
.fs-mcat{margin-bottom:10px}
.fs-mcatname{font-size:10.5px;letter-spacing:.12em;text-transform:uppercase;color:#6E6E6A;margin-bottom:3px}
.fs-mline{font-size:14px;padding:2px 0}
.fs-tick{color:#3D5A2A;margin-right:4px}
.fs-make .fs-tick{color:#9A6B12}
.fs-msmall{font-size:11.5px;color:#6E6E6A;margin-left:4px}
.fs-nosafe{color:#B42318;font-weight:700}
.fs-unconf{font-size:11.5px;color:#B45309;font-weight:700}
.fs-empty{color:#6E6E6A;font-size:15px}
.fs-foot{margin-top:36px;padding-top:12px;border-top:1px solid #E8E6E0;font-size:11px;color:#6E6E6A;display:flex;justify-content:space-between}
@page{size:A4 portrait;margin:12mm}
@media print{
  html,body{background:#fff!important}
  .fs{position:static;overflow:visible}
  .fs .pp-bar{display:none!important}
  .fs-page{max-width:none;padding:0}
  .tk-root{background:#fff!important}
  .tk-root>.mx-auto{max-width:none!important;padding:0!important;margin:0!important}
}
`

const dueText = (due: string) => clock(due) || due
const isNoSafe = (l: OrderLine) => l.allergyPlate && l.allergyNote.startsWith("NO SAFE")
const tidy = (s: string) => s.replace(/\s*[\u2013\u2014]\s*/g, ", ")
const whoOf = (g: Pick<GuestDiet, "guest">) => g.guest.trim() || "Allergy guest"
const times = (n: number) => (n > 1 ? ` ×${n}` : "")
const reqOf = (g: Pick<GuestDiet, "requirement" | "allergens">) => tidy(g.requirement.trim()) || freeList(g.allergens) || "Dietary"

export default async function FunctionPrintSheet({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const { id } = await params
  const sp = await searchParams
  const role = sp.role === "pastry" ? "pastry" : "kitchen"
  const label = role === "pastry" ? "Pastry" : "Kitchen"
  const d = await getNumbers(decodeURIComponent(id))
  if (!d) notFound()
  const fn = d.fn

  const items = d.lines.filter((l) => l.role === role && l.included)
  const allergyGuests = d.dietary.filter((g) => g.allergens.length > 0)
  const otherDiets = d.dietary.filter((g) => g.allergens.length === 0)
  const unconfirmed = items.some((i) => !i.allergensConfirmed && !isNoSafe(i))
  const allocations = d.allocations.filter((a) => a.role === role)

  const groups: { category: string; lines: OrderLine[]; due: string }[] = []
  for (const l of items) {
    let g = groups.find((x) => x.category === l.category)
    if (!g) groups.push((g = { category: l.category, lines: [], due: "" }))
    g.lines.push(l)
    if (!g.due && l.due) g.due = l.due
  }
  const timings = groups.filter((g) => g.due)

  const regular = items.filter((i) => !i.allergyPlate)
  const menus = allergyGuests
    .map((g) => {
      const mine = allocations.filter((a) => a.guestId === g.id)
      const cats = allergyMenu(regular, g.allergens)
      const names = [...new Set([...cats.map((c) => c.category), ...mine.map((a) => a.category)])]
      const parts = names
        .map((category) => ({ category, safe: cats.find((c) => c.category === category)?.safe ?? [], alloc: mine.find((a) => a.category === category) }))
        .filter((p) => p.safe.length > 0 || p.alloc)
      return { g, parts }
    })
    .filter((m) => m.parts.length > 0)

  const printed = brisbaneIso()
  const pax = fn.pax != null ? `${fn.pax} pax${fn.kidsPax ? ` + ${fn.kidsPax} kids` : ""}` : "pax TBC"
  const backHref = `${FN_PATH}/${encodeURIComponent(fn.id)}/numbers`

  return (
    <div className="fs">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <PrintNow backHref={backHref} title={`${label} sheet, ${fn.name}`} />
      <div className="fs-page">
        <div className="fs-letter">
          <span className="fs-brand">Tarte.</span>
          <span className="fs-brandsub fs-sans">Functions</span>
        </div>
        <h1 className="fs-title">{label} sheet</h1>
        <div className="fs-meta">
          <b>{fn.name}</b> · {metaLine([fn.style || "No package", pax, dmy(fn.date) || "Date TBC", fn.start ? clock(fn.start) : ""])}
        </div>

        {(allergyGuests.length > 0 || otherDiets.length > 0) && (
          <div className="fs-allergy">
            <div className="fs-caps fs-sans">{allergyGuests.length ? "Allergies on this function" : "Dietaries on this function"}</div>
            {allergyGuests.map((g) => (
              <div key={g.id} className="fs-aline">
                <b>
                  {whoOf(g)}
                  {times(g.count)}
                </b>
                : {reqOf(g)}
                {g.note ? ` (${tidy(g.note)})` : ""}
              </div>
            ))}
            {otherDiets.map((g) => (
              <div key={g.id} className="fs-aline">
                <b>
                  {g.guest.trim() || "Guest"}
                  {times(g.count)}
                </b>
                : {reqOf(g)}
                {g.note ? ` (${tidy(g.note)})` : ""}
              </div>
            ))}
            {allergyGuests.length > 0 && <div className="fs-asub fs-sans">Allergy lines below are already in the totals. Do not make them twice.</div>}
            {allergyGuests.length > 0 && unconfirmed && <div className="fs-awarn fs-sans">Some allergen tags are unconfirmed. Check ingredients before service.</div>}
          </div>
        )}

        {timings.length > 0 && (
          <div className="fs-timing">
            {timings.map((t) => (
              <div key={t.category}>
                <div className="fs-time">{dueText(t.due)}</div>
                <div className="fs-tcat fs-sans">{t.category}</div>
              </div>
            ))}
          </div>
        )}

        {groups.length === 0 ? (
          <p className="fs-empty">No {label.toLowerCase()} lines for this function yet.</p>
        ) : (
          groups.map((g) => {
            const bagels = g.lines.filter((r) => /bagel/i.test(r.item))
            return (
              <section key={g.category} className="fs-cat">
                <div className="fs-cathead">
                  <span className="fs-catname">{g.category || "Items"}</span>
                  {g.due && <span className="fs-due fs-sans">Due {dueText(g.due)}</span>}
                </div>
                {g.lines.map((l) => {
                  const noSafe = isNoSafe(l)
                  return (
                    <div key={l.id} className={`fs-row${noSafe ? " nosafe" : l.allergyPlate ? " plate" : ""}`}>
                      <span className="fs-name">
                        {l.item}
                        {l.allergyPlate && l.allergyNote && <span className="fs-note fs-sans">{l.allergyNote}</span>}
                      </span>
                      <span className="fs-qty">{noSafe ? "?" : qtyOf(l)}</span>
                    </div>
                  )
                })}
                {bagels.length > 0 && (
                  <div className="fs-row total">
                    <span className="fs-name">Total bagels to bake</span>
                    <span className="fs-qty">{bagels.reduce((s, r) => s + qtyOf(r), 0)}</span>
                  </div>
                )}
              </section>
            )
          })
        )}

        {menus.map(({ g, parts }) => {
          const who = whoOf(g)
          return (
            <div key={g.id} className="fs-menu">
              <div className="fs-mtitle">
                Allergy menu: {who}
                {times(g.count)}
              </div>
              <div className="fs-msub fs-sans">{reqOf(g)}. This is everything they get from {label.toLowerCase()}.</div>
              {parts.map(({ category, safe, alloc }) => (
                <div key={category} className="fs-mcat">
                  <div className="fs-mcatname fs-sans">{category}</div>
                  {safe.map((i) => (
                    <div key={i.id} className="fs-mline">
                      <span className="fs-tick">&#10003;</span> {i.item}
                      {!i.allergensConfirmed && <span className="fs-unconf fs-sans"> (allergens unconfirmed)</span>}
                      <span className="fs-msmall fs-sans">from the normal batch</span>
                    </div>
                  ))}
                  {alloc &&
                    (alloc.noSafeOption ? (
                      <div className="fs-mline fs-nosafe">
                        &#9888; NO SAFE OPTION: ask the chef<span className="fs-msmall fs-sans">replaces {alloc.replaces.join(", ")}</span>
                      </div>
                    ) : (
                      alloc.makes.map((m) => (
                        <div key={m.item} className="fs-mline fs-make">
                          <span className="fs-tick">&#9733;</span>{" "}
                          <b>
                            Make {m.qty} × {m.item}
                          </b>
                          {!m.confirmed && <span className="fs-unconf fs-sans"> (allergens unconfirmed)</span>}
                          <span className="fs-msmall fs-sans">
                            for {who}, instead of {alloc.replaces.join(", ")}
                          </span>
                        </div>
                      ))
                    ))}
                </div>
              ))}
            </div>
          )
        })}

        <div className="fs-foot fs-sans">
          <span>
            Printed {dmy(printed.slice(0, 10))}, {clock(printed.slice(11, 16))}
          </span>
          <span>tarte.com.au</span>
        </div>
      </div>
    </div>
  )
}
