export const dynamic = "force-dynamic"

import Link from "next/link"
import { FnPage, VenueBar, metaLine } from "@/components/fn/ui"
import { getHome } from "@/lib/fn/data"
import { FN_PATH, clock, validDay } from "@/lib/fn/shared"

/** Order numbers: pick a confirmed function in the next 30 days. */
export default async function OrderNumbersPicker() {
  const h = await getHome()
  const list = h.upcoming.filter((f) => f.status === "confirmed")
  return (
    <FnPage title="Order numbers" sub="Pick a function. Confirmed functions in the next 30 days." back={FN_PATH} backLabel="Functions">
      <div className="fx-card" style={{ padding: "4px 14px" }}>
        {list.length === 0 ? (
          <p className="fx-mute">Nothing confirmed in the next 30 days.</p>
        ) : (
          list.map((f) => (
            <Link key={f.id} href={`${FN_PATH}/${encodeURIComponent(f.id)}/numbers`} className="fx-row" style={{ textDecoration: "none" }}>
              <div style={{ width: 46, flexShrink: 0, textAlign: "center" }}>
                <div style={{ fontSize: 10, letterSpacing: ".08em", color: "#6E6E6A", fontWeight: 700 }}>
                  {validDay(f.date) ? new Date(`${f.date}T12:00:00Z`).toLocaleDateString("en-AU", { weekday: "short", timeZone: "UTC" }).toUpperCase() : ""}
                </div>
                <div className="fx-serif" style={{ fontWeight: 700, fontSize: 18 }}>{validDay(f.date) ? Number(f.date.slice(8, 10)) : "?"}</div>
              </div>
              <VenueBar venue={f.venue} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="fx-serif" style={{ fontWeight: 700, fontSize: 14 }}>{f.name}</div>
                <div className="fx-small fx-mute">
                  {metaLine([f.start ? clock(f.start) : "Time TBC", f.style || "No package yet", f.pax ? `${f.pax}${f.kidsPax ? ` + ${f.kidsPax} kids` : ""} guests` : "guests TBC"])}
                </div>
              </div>
              {f.allergies > 0 && <span className="fx-tag overdue">{f.allergies} allerg{f.allergies === 1 ? "y" : "ies"}</span>}
              <span className="fx-mute" aria-hidden="true">›</span>
            </Link>
          ))
        )}
      </div>
    </FnPage>
  )
}
