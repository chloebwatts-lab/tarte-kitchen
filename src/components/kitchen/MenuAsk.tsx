"use client"

import { useMemo, useState } from "react"
import { MessageCircleQuestion } from "lucide-react"
import type { AskItem } from "@/lib/ask/kb"
import { FACT_CARDS, type MenuKey } from "@/lib/menu-guide/data"
import { askMenu, menuIndexes, type MenuAnswer } from "@/lib/menu-guide/ask"

const CHARCOAL = "#3C3E3F"
const GOLD = "#C6AB7C"

const ALLERGY_STEPS = FACT_CARDS.find((c) => c.key === "allergy")
const COELIAC = FACT_CARDS.find((c) => c.key === "coeliac")

function Answer({ it, from }: { it: AskItem; from: string }) {
  return (
    <li className="rounded-2xl border border-[var(--tk-line)] bg-[var(--tk-card)] p-4">
      <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--tk-ink-mute)]">{from}</div>
      <div className="mt-1 text-[19px] font-bold leading-snug text-[var(--tk-charcoal)]">{it.q}</div>
      <div className="mt-1.5 whitespace-pre-line text-[17px] leading-snug text-[var(--tk-charcoal)]">{it.a}</div>
      {it.who && <div className="mt-2 text-[15px] font-semibold text-[var(--tk-ink-soft)]">Who to ask: {it.who}</div>}
    </li>
  )
}

/**
 * Ask a question (Chloe, 26 Dec 2026): one box, the menu guide's own answer
 * first, then Ask me anything's. `kb` is the staff-safe Ask me anything
 * answers for the Beach House, read by the page when it opens. `onAsked`
 * counts the question as reading for the tracker.
 */
export function MenuAsk({ menu, kb, onAsked }: { menu: MenuKey; kb: AskItem[]; onAsked: () => void }) {
  const [q, setQ] = useState("")
  const [res, setRes] = useState<MenuAnswer | null>(null)
  const [asked, setAsked] = useState("")
  const idx = useMemo(() => menuIndexes(menu, kb), [menu, kb])

  function go(e: React.FormEvent) {
    e.preventDefault()
    const text = q.trim()
    if (!text) return
    setRes(askMenu(idx, text))
    setAsked(text)
    onAsked()
  }

  return (
    <section className="rounded-2xl p-4" style={{ background: `${GOLD}33` }}>
      <h2 className="flex items-center gap-2 text-[20px] font-bold text-[var(--tk-charcoal)]">
        <MessageCircleQuestion className="h-6 w-6" /> Ask a question
      </h2>
      <form onSubmit={go} className="mt-3 flex gap-2">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Is the burrata gluten free?"
          aria-label="Ask a question about the menu"
          enterKeyHint="search"
          className="min-w-0 flex-1 rounded-2xl border border-[var(--tk-line)] bg-white px-4 py-3.5 text-[17px] text-[var(--tk-charcoal)]"
        />
        <button type="submit" className="shrink-0 rounded-2xl px-5 py-3.5 text-[17px] font-bold text-white" style={{ background: CHARCOAL }}>
          Ask
        </button>
      </form>

      {asked && (
        <div className="mt-4 space-y-3">
          {res?.allergy && (
            <div className="space-y-2 rounded-2xl bg-[var(--tk-warn-soft)] p-4">
              {ALLERGY_STEPS && <div className="text-[17px] font-semibold leading-snug text-[var(--tk-charcoal)]"><b className="text-[var(--tk-warn)]">{ALLERGY_STEPS.front}</b> {ALLERGY_STEPS.back}</div>}
              {COELIAC && <div className="text-[17px] font-semibold leading-snug text-[var(--tk-charcoal)]"><b className="text-[var(--tk-warn)]">{COELIAC.front}:</b> {COELIAC.back}</div>}
            </div>
          )}
          {res?.none && <p className="px-1 text-[17px] font-semibold text-[var(--tk-charcoal)]">No clear answer. The closest are below. If it is not there, ask the manager on duty.</p>}
          {!res || (res.menu.length === 0 && res.more.length === 0) ? (
            !res?.allergy && <p className="px-1 text-[17px] font-semibold text-[var(--tk-charcoal)]">Nothing on that. Ask the manager on duty.</p>
          ) : (
            <ul className="space-y-3">
              {res.menu.map((it) => <Answer key={it.id} it={it} from={`Menu guide: ${it.cat}`} />)}
              {res.more.map((it) => <Answer key={it.id} it={it} from="Ask me anything" />)}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
