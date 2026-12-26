"use client"
/* eslint-disable @next/next/no-img-element */

import { useState } from "react"
import Link from "next/link"
import { ChevronLeft, ChevronRight, GraduationCap, X } from "lucide-react"
import { ALLERGEN_LABEL, allergenTags, type MenuItem } from "@/lib/menu-guide/data"

const CHARCOAL = "#3C3E3F"
const DUCK_EGG = "#B4C5C1"
const GOLD = "#C6AB7C"

/**
 * Quiz me on this section (26 Dec 2026): the section's dishes one at a
 * time, the photo first (or what it is, when there is no photo), tap to see
 * the dish, its Sell line and its allergens. Practice only: nothing is
 * marked or saved, and the end points to the real quiz.
 */
export function MenuPractice({
  title,
  items,
  photo,
  onClose,
}: {
  title: string
  items: MenuItem[]
  photo: (item: MenuItem) => string | null
  onClose: () => void
}) {
  const [at, setAt] = useState(0)
  const [open, setOpen] = useState(false)
  const done = at >= items.length
  const item = done ? null : items[at]
  const src = item ? photo(item) : null

  function go(n: number) {
    setAt(Math.max(0, Math.min(items.length, n)))
    setOpen(false)
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[var(--tk-bg)]" role="dialog" aria-modal="true" aria-label={`Quiz me on ${title}`}>
      <div className="mx-auto max-w-[560px] space-y-4 px-4 pb-10 pt-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-[12px] font-bold uppercase tracking-[0.14em] text-[var(--tk-ink-mute)]">Quiz me</div>
            <div className="tk-display text-[26px] font-bold leading-tight" style={{ color: CHARCOAL }}>{title}</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-12 w-12 items-center justify-center rounded-full bg-white" style={{ color: CHARCOAL }}>
            <X className="h-6 w-6" />
          </button>
        </div>

        <div className="h-1.5 overflow-hidden rounded-full bg-[var(--tk-charcoal-soft)]">
          <div className="h-full rounded-full transition-all" style={{ width: `${(Math.min(at, items.length) / items.length) * 100}%`, background: GOLD }} />
        </div>

        {item ? (
          <>
            <button
              type="button"
              onClick={() => setOpen(!open)}
              aria-label={open ? item.name : "Which dish is this? Tap to see."}
              className="block w-full overflow-hidden rounded-2xl text-left shadow-sm"
              style={{ background: open ? CHARCOAL : "#fff" }}
            >
              {src && <img src={src} alt="" className="aspect-[4/3] w-full object-cover" />}
              <div className="p-5">
                {open ? (
                  <>
                    <div className="flex items-baseline justify-between gap-3">
                      <div className="tk-display text-[28px] font-bold leading-tight text-white">{item.name}</div>
                      <div className="shrink-0 text-[17px] font-semibold text-white/80">{item.price}</div>
                    </div>
                    <div className="mt-3 text-[12px] font-bold uppercase tracking-[0.14em]" style={{ color: GOLD }}>Sell</div>
                    <div className="mt-1 text-[20px] font-bold leading-snug text-white">{item.sell}</div>
                    <div className="mt-3 text-[12px] font-bold uppercase tracking-[0.14em]" style={{ color: GOLD }}>Allergy</div>
                    {/* The same allergy detail as the dish card: what it contains, what only comes with an option, and where. */}
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {allergenTags(item.contains).length === 0 && <span className="text-[15px] text-white/80">None on the recipe card.</span>}
                      {allergenTags(item.contains).map((t) => (
                        <span key={t} className="rounded-full bg-[var(--tk-warn-soft)] px-2.5 py-1 text-[14px] font-bold leading-none text-[var(--tk-warn)]">{t}</span>
                      ))}
                      {item.optional?.map((o) => (
                        <span key={o.allergen} className="rounded-full border border-white/50 px-2.5 py-1 text-[14px] font-semibold leading-none text-white">{ALLERGEN_LABEL[o.allergen]} {o.when}</span>
                      ))}
                    </div>
                    {item.where && <div className="mt-2 text-[15px] leading-snug text-white/80">{item.where}</div>}
                  </>
                ) : (
                  <>
                    <div className="text-[13px] font-bold uppercase tracking-[0.14em]" style={{ color: GOLD }}>Which dish is this?</div>
                    {!src && <div className="mt-2 text-[20px] font-semibold leading-snug" style={{ color: CHARCOAL }}>{item.say}</div>}
                    <div className="mt-2 text-[15px] font-semibold text-[var(--tk-ink-soft)]">Tap to see</div>
                  </>
                )}
              </div>
            </button>

            <div className="grid grid-cols-[auto_1fr] gap-2">
              <button type="button" onClick={() => go(at - 1)} disabled={at === 0} aria-label="Back" className="flex items-center justify-center rounded-2xl bg-white px-4 py-3.5 disabled:opacity-40" style={{ color: CHARCOAL }}>
                <ChevronLeft className="h-6 w-6" />
              </button>
              <button type="button" onClick={() => go(at + 1)} className="flex items-center justify-center gap-1.5 rounded-2xl py-3.5 text-[18px] font-semibold text-white" style={{ background: CHARCOAL }}>
                Next <span className="font-normal opacity-80">{at + 1} of {items.length}</span> <ChevronRight className="h-5 w-5" />
              </button>
            </div>
          </>
        ) : (
          <div className="rounded-2xl p-6 text-center" style={{ background: `${DUCK_EGG}66` }}>
            <div className="tk-display text-[28px] font-bold leading-tight" style={{ color: CHARCOAL }}>{title}: all {items.length} seen</div>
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
