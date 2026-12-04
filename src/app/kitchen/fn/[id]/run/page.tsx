export const dynamic = "force-dynamic"

import Link from "next/link"
import { notFound } from "next/navigation"
import { FnPage } from "@/components/fn/ui"
import { DietaryAtTable, FunctionHead, PrintButton, RunSheet, SetupExample } from "@/components/fn/RunSheet"
import { getFunction } from "@/lib/fn/data"
import { FN_PATH, clock, guideStyleOf, longDay } from "@/lib/fn/shared"

/** One function's run sheet: everyone ticks steps off and prints; managers add, edit and remove steps. */
export default async function RunSheetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const d = await getFunction(decodeURIComponent(id))
  if (!d) notFound()
  const f = d.fn
  const when = [longDay(f.date, d.today), f.start ? `${clock(f.start)}${f.finish ? ` to ${clock(f.finish)}` : ""}` : "time TBC"].join(", ")
  const photo = /^\/fn\/|^data:image\//.test(f.setupImage) ? { image: f.setupImage, caption: "" } : d.setups[0] ? { image: d.setups[0].image, caption: d.setups[0].caption } : null
  const staff = d.roles.filter((r) => r.name || r.role)

  return (
    <FnPage title="Run sheet" sub={`${f.name} · ${when}`} back={`${FN_PATH}/${f.id}`} backLabel={f.name}>
      <FunctionHead f={{ name: f.name, date: f.date, venue: f.venue, space: f.space, style: f.style, pax: f.pax, kidsPax: f.kidsPax, arrive: f.arrive, start: f.start, finish: f.finish, setupNotes: f.setupNotes }} />
      {f.status === "cancelled" && <div className="fx-warn">This function is cancelled.</div>}
      {f.status === "tbc" && <div className="fx-warn">Not confirmed yet. Times and numbers may change.</div>}
      <RunSheet
        functionId={f.id}
        items={d.runItems.map((r) => ({ id: r.id, time: r.time, title: r.title, detail: r.detail, done: r.done, doneBy: r.doneBy, doneAt: r.doneAt, sort: r.sort }))}
        me={{ name: d.me.name, manager: d.me.manager }}
        editable
      />
      {staff.length > 0 && (
        <div className="fx-card" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="fx-caps gold">On the floor</span>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {staff.map((r) => (
              <span key={r.id} className="fxr-chip" style={{ fontSize: 13, padding: "5px 11px" }}>
                {r.name || "Not named yet"}
                {r.role ? `, ${r.role.toLowerCase()}` : ""}
              </span>
            ))}
          </div>
        </div>
      )}
      <DietaryAtTable diets={d.dietary.map((x) => ({ id: x.id, count: x.count, guest: x.guest, requirement: x.requirement, allergens: x.allergens, note: x.note }))} dietText={f.dietText} />
      <SetupExample photo={photo} style={guideStyleOf(f.style) || "High Tea"} />
      <div className="fx-noprint" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <PrintButton />
        <Link href={`${FN_PATH}/${f.id}`} className="fx-btn">Full details</Link>
        <Link href={`${FN_PATH}/foh`} className="fx-btn">FOH view</Link>
      </div>
      {!d.me.manager && <p className="fx-noprint" style={{ margin: 0, fontSize: 11, color: "#fff" }}>View and print only. Changes go through a manager.</p>}
    </FnPage>
  )
}
