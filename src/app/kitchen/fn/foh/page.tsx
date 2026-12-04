export const dynamic = "force-dynamic"

import Link from "next/link"
import { FnPage } from "@/components/fn/ui"
import { DietaryAtTable, FunctionHead, PrintButton, RunSheet, RunSheetStyle, SetupExample } from "@/components/fn/RunSheet"
import { db } from "@/lib/db"
import { requireMe } from "@/lib/fn/data"
import { FN_PATH, addDays, brisbaneDay, guideStyleOf, longDay, shortDay } from "@/lib/fn/shared"

type When = "today" | "tomorrow" | "week"

/** The style whose setup photos a function shows: its guide style, Brunch for a brunch, else High Tea. */
function setupStyles(style: string): string[] {
  return [guideStyleOf(style), /brunch/i.test(style) ? "Brunch" : "", "High Tea"].filter(Boolean)
}

/** FOH view (Shawna's mockup "FOH view"): today's, tomorrow's or this week's functions, ready to run and print. */
export default async function FohPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const sp = await searchParams
  const when: When = sp.when === "tomorrow" ? "tomorrow" : sp.when === "week" ? "week" : "today"
  const me = await requireMe()
  const today = brisbaneDay()
  const from = when === "tomorrow" ? addDays(today, 1) : today
  const to = when === "week" ? addDays(today, 6) : from

  const fns = await db.fnFunction.findMany({ where: { date: { gte: from, lte: to }, status: "confirmed" }, orderBy: [{ date: "asc" }, { start: "asc" }] })
  const ids = fns.map((f) => f.id)
  const styles = [...new Set(fns.flatMap((f) => setupStyles(f.style)))]
  const [runItems, diets, setups] = ids.length
    ? await Promise.all([
        db.fnRunItem.findMany({ where: { functionId: { in: ids } }, orderBy: [{ sort: "asc" }, { createdAt: "asc" }] }),
        db.fnDietary.findMany({ where: { functionId: { in: ids } }, orderBy: { createdAt: "asc" } }),
        db.fnSetup.findMany({ where: { style: { in: styles } }, orderBy: { createdAt: "asc" }, select: { style: true, image: true, caption: true } }),
      ])
    : [[], [], []]

  const guests = fns.reduce((s, f) => s + (f.pax ?? 0), 0)
  const count = fns.length ? `${fns.length} function${fns.length === 1 ? "" : "s"}, ${guests} guest${guests === 1 ? "" : "s"}` : "nothing booked"
  const sub = when === "week" ? `${shortDay(from)} to ${shortDay(to)}: ${count}` : `${longDay(from, today)}: ${count}`

  const photoFor = (style: string) => {
    for (const s of setupStyles(style)) {
      const p = setups.find((x) => x.style === s)
      if (p) return { style: s, photo: { image: p.image, caption: p.caption } }
    }
    return { style: setupStyles(style)[0], photo: null }
  }

  const tab = (w: When, label: string) => (
    <Link
      href={w === "today" ? `${FN_PATH}/foh` : `${FN_PATH}/foh?when=${w}`}
      className={`fx-btn${when === w ? " dark" : ""}`}
      style={{ flex: 1, minHeight: 38, fontSize: 13, padding: "8px 6px" }}
      aria-current={when === w ? "page" : undefined}
    >
      {label}
    </Link>
  )

  return (
    <FnPage title="Functions" sub={sub} back={FN_PATH} backLabel="Functions">
      <RunSheetStyle />
      <div className="fx-noprint" style={{ display: "flex", gap: 6, justifyContent: "center", alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ fontSize: 12, color: "#fff" }}>View:</span>
        <Link href={FN_PATH} className="fx-pill">All</Link>
        <Link href={`${FN_PATH}/foh`} className="fx-pill on">FOH</Link>
        <Link href={`${FN_PATH}/boh`} className="fx-pill">BOH</Link>
        <Link href={`${FN_PATH}/pastry`} className="fx-pill">Pastry</Link>
      </div>
      <div className="fx-noprint" style={{ display: "flex", gap: 6 }}>
        {tab("today", "Today")}
        {tab("tomorrow", "Tomorrow")}
        {tab("week", "This week")}
      </div>

      {fns.length === 0 && (
        <div className="fx-card">
          <p className="fx-mute" style={{ margin: 0 }}>
            {when === "today" ? "No functions today." : when === "tomorrow" ? "No functions tomorrow." : "No functions in the next 7 days."}
            {when !== "week" ? " Try This week." : ""}
          </p>
        </div>
      )}

      {fns.map((f) => {
        const ex = photoFor(f.style)
        const own = /^\/fn\/|^data:image\//.test(f.setupImage) ? { image: f.setupImage, caption: "" } : null
        return (
          <section key={f.id} id={`fn-${f.id}`} className="fxr-fn" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <FunctionHead
              f={{ name: f.name, date: f.date, venue: f.venue, space: f.space, style: f.style, pax: f.pax, kidsPax: f.kidsPax, arrive: f.arrive, start: f.start, finish: f.finish, setupNotes: f.setupNotes }}
              showDate={when === "week"}
            />
            <RunSheet
              functionId={f.id}
              items={runItems.filter((r) => r.functionId === f.id).map((r) => ({ id: r.id, time: r.time, title: r.title, detail: r.detail, done: r.done, doneBy: r.doneBy, doneAt: r.doneAt, sort: r.sort }))}
              me={{ name: me.name, manager: me.manager }}
            />
            <DietaryAtTable
              diets={diets.filter((d) => d.functionId === f.id).map((d) => ({ id: d.id, count: d.count, guest: d.guest, requirement: d.requirement, allergens: d.allergens, note: d.note }))}
              dietText={f.dietText}
            />
            <SetupExample photo={own ?? ex.photo} style={ex.style} />
            <div className="fx-noprint" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <PrintButton target={fns.length > 1 ? `fn-${f.id}` : undefined} />
              <Link href={`${FN_PATH}/${f.id}`} className="fx-btn">Full details</Link>
              {me.manager && <Link href={`${FN_PATH}/${f.id}/run`} className="fx-btn">Edit run sheet</Link>}
            </div>
          </section>
        )
      })}

      {!me.manager && <p className="fx-noprint" style={{ margin: 0, fontSize: 11, color: "#fff" }}>View and print only. Changes go through a manager.</p>}
    </FnPage>
  )
}
