"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { AlertTriangle, FlaskConical } from "lucide-react"
import { runOrderSender, type CardActionResult, type EodSheet } from "@/lib/actions/dept-orders"
import type { OrderCard } from "@/lib/ordering/cards"
import { DEPT_LABEL } from "@/lib/departments"
import { useRememberedName } from "@/components/kitchen/use-remembered-name"
import { OrderCards, ResultStrip } from "@/components/kitchen/OrderCards"
import { orderBudget, type OrderPart } from "@/lib/ordering/budget"

/**
 * The order sheet: every supplier's order for the venue and where it
 * stands. Sections enter and approve their own lists; approving is what
 * emails the suppliers the app sends itself. Everything else is here for
 * the chef to place and tap Placed. Anything that has not gone, or will
 * not arrive when it was wanted, sits at the top in red with the buttons
 * that fix it.
 */
export function DeptOrderSheet({ initialSheet, dryRun = false }: { initialSheet: EodSheet; dryRun?: boolean }) {
  const [cards, setCards] = useState<OrderCard[]>(initialSheet.cards)
  const [result, setResult] = useState<CardActionResult | null>(null)
  const [senderDown, setSenderDown] = useState(initialSheet.senderDown)
  const [name, setName] = useRememberedName()
  const sheet = initialSheet
  const kicked = useRef(false)

  // Sending is on and the automatic sender has gone quiet: do its run from
  // here, so an open order sheet keeps orders moving, and say so if it can't.
  useEffect(() => {
    if (!initialSheet.senderDown || kicked.current) return
    kicked.current = true
    runOrderSender({ venue: initialSheet.venue })
      .then((r) => {
        if (r.cards) setCards(r.cards)
        setSenderDown(!r.ok)
      })
      .catch(() => setSenderDown(true))
  }, [initialSheet.senderDown, initialSheet.venue])

  function onResult(r: CardActionResult) {
    setResult(r)
    if (r.cards) setCards(r.cards)
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" })
  }

  const waiting = sheet.waitingOn
  const needsYou = cards.filter((c) => c.tone === "bad")
  const toGo = cards.filter((c) => c.tone !== "bad" && !c.orderId)
  const done = cards.filter((c) => c.tone !== "bad" && c.orderId)
  const toGoTotal = Math.round(cards.filter((c) => !c.orderId).reduce((s, c) => s + c.total, 0) * 100) / 100

  // Left this week, as on the section pages (src/lib/ordering/budget.ts):
  // everything still to go plus what has gone and not been invoiced.
  const money = sheet.money
  const budget = useMemo(() => {
    if (!money) return null
    const parts: OrderPart[] = []
    const info = sheet.suppliersInfo
    const atLoad = new Set(initialSheet.cards.map((x) => x.key))
    for (const c of cards) {
      const i = info[c.supplierId]
      // Orders raised before the page loaded are already in the "placed"
      // figures below; one raised since is not, so it is counted here.
      if (c.orderId && atLoad.has(c.key)) continue
      parts.push({ supplier: i?.canonical ?? c.supplierName, amount: c.total, deliveryIdx: i?.delivery?.idx ?? null, nextWeek: i?.delivery?.nextWeek ?? false })
    }
    for (const [sid, i] of Object.entries(info)) for (const p of i.placed) parts.push({ supplier: i.canonical ?? sid, ...p })
    return orderBudget({ leftToSpend: money.leftToSpend, stillToCome: money.stillToCome, parts, todayIdx: money.todayIdx })
  }, [money, cards, sheet.suppliersInfo, initialSheet.cards])

  const mode = sheet.sending.mode
  const cardProps = { venue: sheet.venue, name, showPrices: sheet.showPrices, sectionsOpen: waiting.length > 0, dryRun, onResult }

  return (
    <div className="space-y-5 pb-16">
      <div className="rounded-[20px] border border-[var(--tk-line)] bg-white p-4">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Your name"
          className="w-full rounded-[12px] border border-[var(--tk-line)] bg-[var(--tk-bg)] px-4 py-2.5 text-[15px] text-[var(--tk-charcoal)] outline-none focus:border-[var(--tk-charcoal)] sm:max-w-[260px]"
        />
      </div>

      {dryRun ? (
        <div className="flex items-center gap-3 rounded-[16px] border border-dashed border-[var(--tk-line)] bg-white px-5 py-3 text-[14px] font-medium text-[var(--tk-charcoal)]">
          <FlaskConical className="h-5 w-5 shrink-0" />
          Test mode. Nothing goes to any supplier and nothing is saved.
        </div>
      ) : null}

      {mode === "trial" ? (
        <div className="flex items-start gap-3 rounded-[16px] px-5 py-4 text-[15px] font-semibold leading-snug" style={{ background: "var(--tk-gold-soft)", color: "#8a6d1f" }}>
          <FlaskConical className="mt-0.5 h-5 w-5 shrink-0" />
          <span>Trial run. No supplier is emailed. Place every order the usual way.</span>
        </div>
      ) : null}

      {mode === "off" && cards.some((c) => c.can.preview) ? (
        <div className="rounded-[16px] bg-[var(--tk-bg)] px-5 py-3 text-[15px] leading-snug text-[var(--tk-charcoal)]">
          The app is not emailing suppliers yet. Place every order the usual way, then tap Placed.
        </div>
      ) : null}

      {senderDown ? (
        <div className="flex items-start gap-3 rounded-[16px] px-5 py-4 text-[15px] font-semibold leading-snug" style={{ background: "#fbe9e7", color: "#b3261e" }}>
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <span>The automatic sender is not running. Anything still to go will NOT be emailed on its own: tap Send now on it, or order it another way. Tell Chloe.</span>
        </div>
      ) : null}

      <ResultStrip result={result} />

      {budget && budget.leftAfter != null ? (
        <div
          className="rounded-[18px] px-5 py-4"
          style={budget.over ? { background: "#fbe9e7", color: "#b3261e" } : { background: "white", color: "var(--tk-charcoal)", border: "1px solid var(--tk-line)" }}
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <div className="text-[12px] font-semibold uppercase tracking-widest" style={{ opacity: 0.75 }}>
                {budget.over ? "Over budget this week" : "Left this week"}
              </div>
              <div className="text-[28px] font-semibold leading-tight tabular-nums">
                {budget.over ? "-" : ""}${Math.abs(Math.round(budget.leftAfter)).toLocaleString("en-AU")}
              </div>
            </div>
            <div className="text-right text-[14px] tabular-nums">
              <div>Still to go ${toGoTotal.toFixed(2)}</div>
              {budget.nextWeek > 0 ? (
                <div style={{ opacity: 0.75 }}>${Math.round(budget.nextWeek).toLocaleString("en-AU")} of it lands next week</div>
              ) : null}
            </div>
          </div>
          <p className="mt-1.5 text-[13px] leading-snug" style={{ opacity: 0.8 }}>
            {budget.over
              ? "These orders take the venue over this week's budget, after the usual deliveries still to come. Trim before they go."
              : "What is left after these orders and the usual deliveries still to come this week."}
          </p>
        </div>
      ) : null}

      {waiting.length > 0 && (
        <div className="rounded-[16px] px-5 py-4" style={{ background: "var(--tk-gold-soft)", color: "#8a6d1f" }}>
          <div className="flex items-center gap-2.5 text-[15px] font-semibold">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            Not approved yet: {waiting.map((w) => `${DEPT_LABEL[w.dept]}${w.ownerName ? ` (${w.ownerName})` : ""}`).join(", ")}
          </div>
          <p className="mt-1.5 text-[14px]">Nothing from a section is ordered until it is approved. Placing an order now means their items miss it.</p>
        </div>
      )}

      {cards.length === 0 && (
        <div className="rounded-[18px] border border-[var(--tk-line)] bg-white px-5 py-12 text-center">
          <div className="text-[17px] font-semibold text-[var(--tk-charcoal)]">Nothing to order yet</div>
          <p className="mt-1.5 text-[15px] text-[var(--tk-ink-soft)]">Sections&apos; lists show up here as they approve them.</p>
        </div>
      )}

      {needsYou.length > 0 ? (
        <div className="space-y-3">
          <div className="tk-caps px-1" style={{ color: "#b3261e" }}>
            Needs you now
          </div>
          <OrderCards {...cardProps} cards={needsYou} />
        </div>
      ) : null}

      {toGo.length > 0 ? (
        <div className="space-y-3">
          <div className="flex items-baseline justify-between px-1">
            <div className="tk-caps" style={{ color: "var(--tk-ink-mute)" }}>
              Still to go
            </div>
            {sheet.showPrices ? <div className="text-[15px] font-semibold text-[var(--tk-charcoal)] tabular-nums">${toGoTotal.toFixed(2)} ex GST</div> : null}
          </div>
          <OrderCards {...cardProps} cards={toGo} />
        </div>
      ) : null}

      {done.length > 0 ? (
        <div className="space-y-3 pt-2">
          <div className="tk-caps px-1" style={{ color: "var(--tk-ink-mute)" }}>
            Ordered
          </div>
          <OrderCards {...cardProps} cards={done} />
        </div>
      ) : null}
    </div>
  )
}
