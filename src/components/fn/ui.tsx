/**
 * Functions: the look shared by every screen, from Shawna's mockups (the
 * Pastry Orders palette: duck egg ground, off-white cards, charcoal ink,
 * amber for anything that needs a person, gold for what is next). No hooks
 * here, so server pages and client components both use it.
 */

import Link from "next/link"
import type { ReactNode } from "react"
import { VENUE_COLOURS, type StatusTag } from "@/lib/fn/shared"

export const FN_CSS = `
.fx{--fx-bg:#B4C5C1;--fx-card:#FBFBF9;--fx-ink:#3B3B3B;--fx-mute:#6E6E6A;--fx-line:#E8E6E0;--fx-amber:#B45309;--fx-amberfill:#FDF3E7;--fx-gold:#C9962E;--fx-goldink:#9A6B12;--fx-goldfill:#F1E9DC;--fx-green:#3D5A2A;--fx-greenfill:#E3EBDD;--fx-red:#B42318;--fx-redfill:#FCE9E7;
  background:var(--fx-bg);color:var(--fx-ink);margin:-20px -24px;padding:18px 16px 56px;min-height:100vh;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.4}
@media (min-width:768px){.fx{margin:-32px -40px;padding:24px 28px 64px}}
.fx a{color:inherit}
.fx-wrap{max-width:1100px;margin:0 auto;display:flex;flex-direction:column;gap:14px}
.fx-narrow{max-width:560px}
.fx-serif{font-family:Georgia,"Source Serif 4",serif}
.fx-h1{margin:0;font-family:Georgia,serif;font-size:32px;line-height:1.1;color:#fff;text-align:center}
.fx-sub{margin:4px 0 0;font-size:13px;color:#fff;text-align:center}
.fx-card{background:var(--fx-card);border-radius:18px;padding:14px 16px}
.fx-caps{font-size:10px;letter-spacing:.14em;font-weight:700;text-transform:uppercase;color:var(--fx-mute)}
.fx-caps.amber{color:var(--fx-amber)}.fx-caps.gold{color:var(--fx-goldink)}
.fx-row{display:flex;gap:10px;align-items:center;padding:10px 0;border-bottom:1px solid var(--fx-line)}
.fx-row:last-child{border-bottom:0}
.fx-mute{color:var(--fx-mute)}
.fx-small{font-size:12px}
.fx-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:40px;padding:8px 16px;border-radius:999px;border:1px solid var(--fx-line);background:#fff;color:var(--fx-ink);font-size:14px;text-decoration:none;cursor:pointer}
.fx-btn.dark{background:var(--fx-ink);border-color:var(--fx-ink);color:#fff}
.fx-btn.gold{background:var(--fx-gold);border-color:var(--fx-gold);color:#fff}
.fx-btn.amber{background:#fff;border-color:var(--fx-amber);color:var(--fx-amber)}
.fx-btn:disabled{opacity:.5;cursor:default}
.fx-pill{font-size:13px;padding:8px 14px;border-radius:999px;background:var(--fx-card);text-decoration:none;border:0}
.fx-pill.on{background:var(--fx-ink);color:#fff}
.fx-tag{font-size:10px;padding:3px 8px;border-radius:999px;white-space:nowrap;display:inline-block}
.fx-tag.paid{background:var(--fx-greenfill);color:var(--fx-green)}
.fx-tag.check{border:1px solid var(--fx-amber);color:var(--fx-amber)}
.fx-tag.enquiry,.fx-tag.tbc{border:1.5px dashed var(--fx-mute);color:var(--fx-ink)}
.fx-tag.cancelled{background:#E8E6E0;color:var(--fx-mute);text-decoration:line-through}
.fx-tag.booked{background:var(--fx-goldfill);color:var(--fx-goldink)}
.fx-tag.overdue{background:var(--fx-redfill);color:var(--fx-red)}
.fx-tag.nbi{background:#E7EEF0;color:#1F4555}
.fx-bar{width:4px;align-self:stretch;border-radius:4px;flex-shrink:0}
.fx-bar.dashed{border:1.5px dashed var(--fx-mute);box-sizing:border-box}
.fx-grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.fx-tile{background:var(--fx-card);border-radius:14px;padding:12px 8px;text-align:center;font-size:13px;min-height:44px;text-decoration:none;display:flex;align-items:center;justify-content:center}
.fx-input{width:100%;box-sizing:border-box;border:1px solid var(--fx-line);border-radius:10px;padding:9px 10px;font-size:15px;background:#fff;color:var(--fx-ink)}
.fx-label{display:block;font-size:12px;color:var(--fx-mute);margin:8px 0 3px}
.fx-kv{display:grid;grid-template-columns:130px 1fr;gap:6px 12px;font-size:14px}
.fx-kv dt{color:var(--fx-mute)}.fx-kv dd{margin:0}
.fx-allergy{background:var(--fx-redfill);color:var(--fx-red);border-radius:10px;padding:8px 10px}
.fx-warn{background:var(--fx-amberfill);color:#7A3A06;border-radius:10px;padding:8px 10px}
.fx-check{display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-bottom:1px solid var(--fx-line);cursor:pointer}
.fx-check input{width:22px;height:22px;flex-shrink:0;margin-top:1px}
.fx-check.done .fx-check-text{text-decoration:line-through;color:var(--fx-mute)}
.fx-table{width:100%;border-collapse:collapse;font-size:14px}
.fx-table th{text-align:left;font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:var(--fx-mute);padding:6px 8px;border-bottom:1px solid var(--fx-line)}
.fx-table td{padding:9px 8px;border-bottom:1px solid var(--fx-line);vertical-align:top}
.fx-scroll{overflow-x:auto}
@media print{
  .tk-root{background:#fff!important}
  .tk-root>.mx-auto{max-width:none!important;padding:0!important;margin:0!important}
  .fx{background:#fff!important;margin:0!important;padding:0!important;font-size:12pt}
  .fx-noprint,nav,header{display:none!important}
  .fx-card{border:1px solid #ccc;break-inside:avoid}
  .fx-h1,.fx-sub{color:#000!important}
}
`

export function FnStyle() {
  return <style dangerouslySetInnerHTML={{ __html: FN_CSS }} />
}

export function FnPage({ title, sub, back, backLabel, children, narrow, actions }: { title: string; sub?: ReactNode; back?: string; backLabel?: string; children: ReactNode; narrow?: boolean; actions?: ReactNode }) {
  return (
    <div className="fx">
      <FnStyle />
      <div className={`fx-wrap${narrow ? " fx-narrow" : ""}`}>
        <div className="fx-noprint" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          {back ? (
            <Link href={back} style={{ color: "#fff", textDecoration: "none", fontSize: 14 }}>
              ‹ {backLabel ?? "Functions"}
            </Link>
          ) : (
            <span style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
              <span style={{ fontFamily: "Georgia,serif", fontWeight: 700, fontSize: 22, color: "#fff" }}>Tarte.</span>
              <span style={{ fontSize: 10, letterSpacing: ".2em", color: "#fff" }}>KITCHEN</span>
            </span>
          )}
          <span style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>{actions}</span>
        </div>
        <div>
          <h1 className="fx-h1">{title}</h1>
          {sub ? <p className="fx-sub">{sub}</p> : null}
        </div>
        {children}
      </div>
    </div>
  )
}

const TAG_CLASS: Record<StatusTag, string> = {
  Paid: "paid",
  "Deposit paid": "paid",
  Check: "check",
  "No invoice": "check",
  Enquiry: "enquiry",
  TBC: "tbc",
  Cancelled: "cancelled",
  Booked: "booked",
}

export function Tag({ tag }: { tag: StatusTag | string }) {
  return <span className={`fx-tag ${TAG_CLASS[tag as StatusTag] ?? "booked"}`}>{tag}</span>
}

export function VenueBar({ venue, dashed }: { venue: string; dashed?: boolean }) {
  if (dashed) return <span className="fx-bar dashed" aria-hidden="true" />
  return <span className="fx-bar" aria-hidden="true" style={{ background: VENUE_COLOURS[venue] ?? "#8E8A80" }} />
}

export function Dot({ venue, dashed }: { venue: string; dashed?: boolean }) {
  return dashed ? (
    <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: 9, border: "1.5px dashed #3B3B3B", boxSizing: "border-box", display: "inline-block" }} />
  ) : (
    <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: 9, background: VENUE_COLOURS[venue] ?? "#8E8A80", display: "inline-block" }} />
  )
}

export function Legend() {
  const item = (label: string, el: ReactNode) => (
    <span style={{ display: "flex", gap: 4, alignItems: "center" }}>
      {el}
      {label}
    </span>
  )
  return (
    <div style={{ display: "flex", gap: 10, flexWrap: "wrap", fontSize: 11, color: "#6E6E6A" }}>
      {item("Tea Garden", <Dot venue="Tea Garden" />)}
      {item("Beach House", <Dot venue="Beach House" />)}
      {item("Now Book It group", <Dot venue="nbi" />)}
      {item("Enquiry", <Dot venue="" dashed />)}
    </div>
  )
}

/** "11am · Hideout High Tea · 42" */
export function metaLine(parts: (string | number | null | undefined | false)[]): string {
  return parts.filter((p) => p !== null && p !== undefined && p !== false && p !== "").join(" · ")
}
