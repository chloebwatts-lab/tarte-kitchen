"use client"
/* eslint-disable @next/next/no-img-element */

import { useState } from "react"
import { Check, ChevronLeft, ChevronRight } from "lucide-react"
import { FACT_CARDS, factKey } from "@/lib/menu-guide/data"

/** Brand colours (Chloe): charcoal, duck egg, gold. */
const CHARCOAL = "#3C3E3F"
const DUCK_EGG = "#B4C5C1"
const GOLD = "#C6AB7C"

/** The cards behind a tap. Allergy and coeliac are never behind one. */
const DECK = FACT_CARDS.filter((c) => !c.open)
const ALWAYS_OPEN = FACT_CARDS.filter((c) => c.open)

/**
 * Know these first, as flash cards (Chloe, 26 Dec 2026): the food on the
 * front, tap for the answer, Next for the next one. "x of y seen" counts the
 * ones tapped open, on this visit and before (`seenBefore`, card keys).
 * Allergy and coeliac sit under the deck, always open. `onSeen` tells the
 * reading tracker; `photos` is the dish photo for each card key, if any.
 */
export function KnowFirst({
  photos,
  seenBefore,
  onSeen,
}: {
  photos: Record<string, string | null>
  seenBefore: readonly string[]
  onSeen: (key: string) => void
}) {
  const [at, setAt] = useState(0)
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState<Set<string>>(() => new Set(seenBefore.filter((k) => DECK.some((c) => c.key === k))))
  const card = DECK[at]
  const photo = card.dish ? photos[card.key] : null

  function show(n: number) {
    setAt((n + DECK.length) % DECK.length)
    setOpen(false)
  }
  function flip() {
    if (!open && !seen.has(card.key)) {
      setSeen(new Set(seen).add(card.key))
      onSeen(card.key)
    }
    setOpen(!open)
  }

  return (
    <section className="space-y-3">
      <div className="rounded-2xl p-4" style={{ background: `${DUCK_EGG}66` }}>
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-[20px] font-bold" style={{ color: CHARCOAL }}>Know these first</h2>
          <span className="text-[15px] font-semibold" style={{ color: CHARCOAL }}>
            {seen.size} of {DECK.length} seen
          </span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/70">
          <div className="h-full rounded-full transition-all" style={{ width: `${(seen.size / DECK.length) * 100}%`, background: GOLD }} />
        </div>

        <button
          type="button"
          onClick={flip}
          aria-label={open ? `${card.front}: ${card.back}` : `${card.front}. Tap to see.`}
          className="mt-3 block w-full overflow-hidden rounded-2xl text-left shadow-sm"
          style={{ background: open ? CHARCOAL : "#fff", minHeight: 176 }}
        >
          {open ? (
            <div className="flex min-h-[176px] flex-col justify-center p-5">
              <div className="text-[13px] font-bold uppercase tracking-[0.14em]" style={{ color: GOLD }}>{card.front}</div>
              <div className="mt-2 text-[26px] font-bold leading-tight text-white">{card.back}</div>
            </div>
          ) : (
            <div className="flex min-h-[176px] items-stretch">
              {photo && <img src={photo} alt="" className="w-[42%] shrink-0 object-cover" />}
              <div className="flex flex-1 flex-col justify-center p-5">
                <div className="text-[13px] font-bold uppercase tracking-[0.14em]" style={{ color: GOLD }}>
                  {card.kind === "from" ? "Where is it from?" : "Know it"}
                </div>
                <div className="mt-1 text-[30px] font-bold leading-tight" style={{ color: CHARCOAL }}>{card.front}</div>
                <div className="mt-2 text-[15px] font-semibold text-[var(--tk-ink-soft)]">Tap to see</div>
              </div>
            </div>
          )}
        </button>

        <div className="mt-3 grid grid-cols-[auto_1fr] gap-2">
          <button
            type="button"
            onClick={() => show(at - 1)}
            aria-label="Back"
            className="flex items-center justify-center rounded-2xl bg-white px-4 py-3.5"
            style={{ color: CHARCOAL }}
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
          <button
            type="button"
            onClick={() => show(at + 1)}
            className="flex items-center justify-center gap-1.5 rounded-2xl py-3.5 text-[18px] font-semibold text-white"
            style={{ background: CHARCOAL }}
          >
            Next <span className="font-normal opacity-80">{at + 1} of {DECK.length}</span> <ChevronRight className="h-5 w-5" />
          </button>
        </div>

        <div className="-mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1">
          {DECK.map((c, n) => {
            const done = seen.has(c.key)
            return (
              <button
                key={c.key}
                type="button"
                onClick={() => show(n)}
                className="flex shrink-0 items-center gap-1 rounded-full px-3 py-2 text-[14px] font-semibold"
                style={{
                  background: done ? DUCK_EGG : "#fff",
                  color: CHARCOAL,
                  outline: n === at ? `2px solid ${CHARCOAL}` : "none",
                }}
              >
                {done && <Check className="h-4 w-4" />}
                {c.front}
              </button>
            )
          })}
        </div>
      </div>

      {ALWAYS_OPEN.map((c) => (
        <div key={c.key} data-guide={factKey(c.key)} className="rounded-2xl bg-[var(--tk-warn-soft)] p-4">
          <div className="text-[17px] font-bold text-[var(--tk-warn)]">{c.front}</div>
          <div className="mt-1 text-[16px] font-semibold leading-snug text-[var(--tk-charcoal)]">{c.back}</div>
        </div>
      ))}
    </section>
  )
}
