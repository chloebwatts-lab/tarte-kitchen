"use client"

import { useState } from "react"
import { AlertTriangle, Loader2 } from "lucide-react"
import type { OrderDept, Venue } from "@/generated/prisma/client"
import { bringForwardUnapproved, dismissUnapproved } from "@/lib/actions/dept-orders"
import { DEPT_LABEL } from "@/lib/departments"

/**
 * A section put items on an earlier day's order and never approved it, so
 * nothing on it was ordered. Said plainly on the Ordering page, with the two
 * ways out: bring those items into today's order, or say they were ordered
 * another way.
 */
export function UnapprovedStrip({ venue, items }: { venue: Venue; items: Array<{ dept: OrderDept; day: string; lines: number }> }) {
  const [left, setLeft] = useState(items)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  if (left.length === 0 && !msg) return null

  async function act(dept: OrderDept, what: "bring" | "dismiss") {
    setBusy(`${dept}|${what}`)
    setMsg(null)
    try {
      if (what === "bring") {
        const r = await bringForwardUnapproved({ venue, dept })
        if (!r.ok) {
          setMsg(r.error ?? "That did not work.")
          return
        }
        setMsg(`${DEPT_LABEL[dept]}: ${r.moved ?? 0} item${r.moved === 1 ? " is" : "s are"} now on today's order. Open ${DEPT_LABEL[dept]} and approve it.`)
      } else {
        await dismissUnapproved({ venue, dept })
      }
      setLeft((prev) => prev.filter((x) => x.dept !== dept))
    } catch {
      setMsg("That did not go through. Check the connection and try again.")
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-3">
      {left.map((x) => (
        <div key={x.dept} className="rounded-[16px] border-2 px-5 py-4" style={{ background: "#fbe9e7", borderColor: "#e9b3ad", color: "#b3261e" }}>
          <div className="flex items-start gap-3 text-[16px] font-semibold leading-snug">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
            <span>
              {DEPT_LABEL[x.dept]}: {x.lines} item{x.lines === 1 ? "" : "s"} put on the order {x.day === "yesterday" ? "yesterday" : `on ${x.day}`} {x.lines === 1 ? "was" : "were"} never approved, so {x.lines === 1 ? "it was" : "they were"} NOT ordered.
            </span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              onClick={() => act(x.dept, "bring")}
              disabled={busy != null}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-full px-5 py-2.5 text-[15px] font-semibold text-white disabled:opacity-50"
              style={{ background: "#b3261e" }}
            >
              {busy === `${x.dept}|bring` ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Put them on today&apos;s order
            </button>
            <button
              onClick={() => act(x.dept, "dismiss")}
              disabled={busy != null}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[#e9b3ad] bg-white px-5 py-2.5 text-[15px] font-medium text-[var(--tk-charcoal)] disabled:opacity-50"
            >
              {busy === `${x.dept}|dismiss` ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              They were ordered another way
            </button>
          </div>
        </div>
      ))}
      {msg ? <div className="rounded-[16px] bg-[var(--tk-bg)] px-5 py-3 text-[15px] font-medium text-[var(--tk-charcoal)]">{msg}</div> : null}
    </div>
  )
}
