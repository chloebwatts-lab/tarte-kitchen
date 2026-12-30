"use client"

/**
 * The daily check on the Functions page (Shawna, 16 Dec 2026): what is on the
 * hello@ calendar or invoiced and not in Functions. Bookings, invoices and
 * whatever a person has to say something about come first; enquiries, options,
 * regular high teas and what is off sit folded below, since they are not meant
 * to be functions.
 */

import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { addFromCheck, dismissFromCheck, sameFromCheck } from "@/lib/actions/fn"
import type { MissingItem } from "@/lib/fn/calendar-intake"
import { FN_PATH, clock, shortDay } from "@/lib/fn/shared"

const REST_WORDS: Record<string, string> = { enquiry: "enquiries and options", high_tea: "regular high teas", other: "other calendar entries", off: "cancelled, turned down or hidden", twice: "on the calendar twice" }

export function MissingCheck({ items, label, calendarOk }: { items: MissingItem[]; label: string; calendarOk: boolean }) {
  const real = items.filter((i) => i.kind === "booking" || i.kind === "invoice" || i.kind === "check")
  const rest = items.filter((i) => !real.includes(i))
  return (
    <div className="fx-card" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <span className={`fx-caps${items.length ? " amber" : ""}`}>Not in Functions ({items.length})</span>
      {!calendarOk && <p className="fx-warn" style={{ margin: "4px 0" }}>The hello@ calendar could not be read on the last check, so this list may be short.</p>}
      {real.map((i) => <Row key={i.key} item={i} />)}
      {real.length === 0 && calendarOk && <p style={{ margin: "4px 0" }}>Nothing to sort. Every booking, hold and sent invoice is in Functions.</p>}
      {rest.length > 0 && (
        <details>
          <summary style={{ cursor: "pointer", minHeight: 36, display: "list-item", paddingTop: 6 }}>
            {`Not meant to be functions: ${Object.keys(REST_WORDS).map((k) => [rest.filter((i) => i.kind === k).length, REST_WORDS[k]] as const).filter(([n]) => n > 0).map(([n, w]) => `${n} ${w}`).join(", ")}`}
          </summary>
          {rest.map((i) => <Row key={i.key} item={i} />)}
        </details>
      )}
      <p className="fx-small fx-mute" style={{ margin: 0 }}>{`The hello@ calendar and invoices against Functions, checked every hour from 6am to 8pm.${label ? ` Last checked ${shortDay(label.slice(0, 10))}, ${clock(label.slice(11, 16))}.` : ""}`}</p>
    </div>
  )
}

function Row({ item }: { item: MissingItem }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState("")
  // Only a "might be" has another function to be the same as; the rest of the checks are just to be seen.
  const same = item.kind === "check" && !!item.fnId
  const go = (what: "add" | "dismiss" | "same") =>
    start(async () => {
      const r = await (what === "add" ? addFromCheck(item.key) : what === "same" ? sameFromCheck(item.key) : dismissFromCheck(item.key)).catch(() => ({ ok: false as const, error: "That did not save. Refresh the page and try again." }))
      if (!r.ok) return setError(r.error)
      if (what === "add" && "id" in r && r.id) router.push(`${FN_PATH}/${r.id}`)
      else router.refresh()
    })
  return (
    <div className="fx-row" style={{ flexWrap: "wrap" }}>
      <span style={{ flex: 1, minWidth: 200, fontSize: 14 }}>{`${item.date ? shortDay(item.date) : "No date"}: ${item.text}`}</span>
      <span style={{ display: "flex", gap: 6 }}>
        {item.canAdd && <button className="fx-btn amber" style={{ minHeight: 34, padding: "4px 12px" }} disabled={pending} onClick={() => go("add")}>{same ? "Different, add it" : "Add it"}</button>}
        <button className="fx-btn" style={{ minHeight: 34, padding: "4px 12px" }} disabled={pending} onClick={() => go(same ? "same" : "dismiss")}>{same ? "Same booking" : item.kind === "check" && !item.canAdd ? "OK, seen" : "Not a function"}</button>
      </span>
      {error && <span className="fx-allergy" role="alert" style={{ flexBasis: "100%" }}>{error}</span>}
    </div>
  )
}
