"use client"

import { useState } from "react"
import Link from "next/link"
import { ChevronLeft, ChevronRight, GraduationCap, X } from "lucide-react"
import { winePrice, type Wine } from "@/lib/menu-guide/data"

const CHARCOAL = "#3C3E3F"
const DUCK_EGG = "#B4C5C1"
const GOLD = "#C6AB7C"

/**
 * Quiz me on the wines (Chloe, 26 Dec 2026): the wine on the front, tap to
 * see what it tastes of and what it is great with. Practice only, like the
 * dish decks: nothing is marked or saved.
 */
export function WinePractice({ wines, great, onClose }: { wines: Wine[]; great: (w: Wine) => string[]; onClose: () => void }) {
  const [at, setAt] = useState(0)
  const [open, setOpen] = useState(false)
  const done = at >= wines.length
  const w = done ? null : wines[at]

  function go(n: number) {
    setAt(Math.max(0, Math.min(wines.length, n)))
    setOpen(false)
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[var(--tk-bg)]" role="dialog" aria-modal="true" aria-label="Quiz me on the wines">
      <div className="mx-auto max-w-[560px] space-y-4 px-4 pb-10 pt-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-[12px] font-bold uppercase tracking-[0.14em] text-[var(--tk-ink-mute)]">Quiz me</div>
            <div className="tk-display text-[26px] font-bold leading-tight" style={{ color: CHARCOAL }}>Wine</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-12 w-12 items-center justify-center rounded-full bg-white" style={{ color: CHARCOAL }}>
            <X className="h-6 w-6" />
          </button>
        </div>

        <div className="h-1.5 overflow-hidden rounded-full bg-[var(--tk-charcoal-soft)]">
          <div className="h-full rounded-full transition-all" style={{ width: `${(Math.min(at, wines.length) / wines.length) * 100}%`, background: GOLD }} />
        </div>

        {w ? (
          <>
            <button
              type="button"
              onClick={() => setOpen(!open)}
              aria-label={open ? w.taste : `${w.name}. Tap to see.`}
              className="block w-full rounded-2xl p-5 text-left shadow-sm"
              style={{ background: open ? CHARCOAL : "#fff" }}
            >
              <div className="text-[13px] font-bold uppercase tracking-[0.14em]" style={{ color: GOLD }}>{w.group}</div>
              <div className={`tk-display mt-1 text-[28px] font-bold leading-tight ${open ? "text-white" : ""}`} style={open ? undefined : { color: CHARCOAL }}>{w.name}</div>
              <div className={`mt-1 text-[16px] font-semibold ${open ? "text-white/80" : "text-[var(--tk-ink-soft)]"}`}>{w.region}</div>
              {open ? (
                <>
                  <div className="mt-4 text-[12px] font-bold uppercase tracking-[0.14em]" style={{ color: GOLD }}>Tastes of</div>
                  <div className="mt-1 text-[22px] font-bold leading-snug text-white">{w.taste}</div>
                  <div className="mt-2 text-[15px] text-white/80">{w.grape}. {winePrice(w)}.</div>
                  {great(w).length > 0 && (
                    <>
                      <div className="mt-4 text-[12px] font-bold uppercase tracking-[0.14em]" style={{ color: GOLD }}>Great with</div>
                      <div className="mt-1 text-[18px] font-semibold leading-snug text-white">{great(w).join(", ")}</div>
                    </>
                  )}
                </>
              ) : (
                <div className="mt-4 text-[17px] font-semibold leading-snug" style={{ color: CHARCOAL }}>
                  What does it taste of, and what is it great with? <span className="text-[var(--tk-ink-soft)]">Tap to see</span>
                </div>
              )}
            </button>

            <div className="grid grid-cols-[auto_1fr] gap-2">
              <button type="button" onClick={() => go(at - 1)} disabled={at === 0} aria-label="Back" className="flex items-center justify-center rounded-2xl bg-white px-4 py-3.5 disabled:opacity-40" style={{ color: CHARCOAL }}>
                <ChevronLeft className="h-6 w-6" />
              </button>
              <button type="button" onClick={() => go(at + 1)} className="flex items-center justify-center gap-1.5 rounded-2xl py-3.5 text-[18px] font-semibold text-white" style={{ background: CHARCOAL }}>
                Next <span className="font-normal opacity-80">{at + 1} of {wines.length}</span> <ChevronRight className="h-5 w-5" />
              </button>
            </div>
          </>
        ) : (
          <div className="rounded-2xl p-6 text-center" style={{ background: `${DUCK_EGG}66` }}>
            <div className="tk-display text-[28px] font-bold leading-tight" style={{ color: CHARCOAL }}>Wine: all {wines.length} seen</div>
            <div className="mt-4 grid gap-2">
              <Link href="/kitchen/menu/quiz" className="flex items-center justify-center gap-2 rounded-2xl py-4 text-[18px] font-bold" style={{ background: CHARCOAL, color: "#fff" }}>
                <GraduationCap className="h-5 w-5" /> Take the quiz
              </Link>
              <button type="button" onClick={() => go(0)} className="rounded-2xl bg-white py-4 text-[17px] font-semibold" style={{ color: CHARCOAL }}>Go again</button>
              <button type="button" onClick={onClose} className="rounded-2xl py-3 text-[16px] font-semibold text-[var(--tk-ink-soft)]">Back to the guide</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
