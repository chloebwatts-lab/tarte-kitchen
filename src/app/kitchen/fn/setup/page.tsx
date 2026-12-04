export const dynamic = "force-dynamic"

import { FnPage } from "@/components/fn/ui"
import { SetupUploader } from "@/components/fn/SetupUploader"
import { db } from "@/lib/db"
import { requireMe } from "@/lib/fn/data"
import { FN_PATH, FUNCTION_STYLES } from "@/lib/fn/shared"

const STYLE_ORDER = ["High Tea", "Family Lunch", "Brunch"]

function rank(s: string): number {
  const i = STYLE_ORDER.indexOf(s)
  return i === -1 ? STYLE_ORDER.length : i
}

/** Setup photos by style: how the tables and stands should look. Managers add photos from their phone. */
export default async function SetupPhotosPage() {
  const me = await requireMe()
  const rows = await db.fnSetup.findMany({ orderBy: { createdAt: "asc" } })
  const styles = [...new Set(rows.map((r) => r.style))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  const pickStyles = [...new Set([...STYLE_ORDER, ...FUNCTION_STYLES.map((s) => s.guide).filter(Boolean), ...styles])]
  return (
    <FnPage title="Setup photos" sub="How each style is set up. Match the photo for the function's style." back={FN_PATH} backLabel="Functions" narrow>
      {me.manager && <SetupUploader styles={pickStyles} />}
      {rows.length === 0 && <div className="fx-card fx-mute">No setup photos yet.</div>}
      {styles.map((s) => (
        <section key={s} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span style={{ fontSize: 11, letterSpacing: ".16em", fontWeight: 700, color: "#fff", textTransform: "uppercase" }}>{s}</span>
          {rows
            .filter((r) => r.style === s)
            .map((r) => (
              <figure key={r.id} className="fx-card" style={{ margin: 0, display: "flex", flexDirection: "column", gap: 8 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={r.image} alt={r.caption || `${s} setup`} loading="lazy" style={{ width: "100%", maxHeight: 420, objectFit: "cover", borderRadius: 12, display: "block", background: "#E8E6E0" }} />
                {(r.caption || r.addedBy) && (
                  <figcaption>
                    {r.caption ? <div style={{ fontSize: 14 }}>{r.caption}</div> : null}
                    {r.addedBy ? <div className="fx-small fx-mute">Added by {r.addedBy}</div> : null}
                  </figcaption>
                )}
              </figure>
            ))}
        </section>
      ))}
    </FnPage>
  )
}
