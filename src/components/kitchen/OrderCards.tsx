"use client"

import { useState } from "react"
import { AlertTriangle, Check, ChevronDown, ChevronRight, ClipboardCopy, Clock, FlaskConical, Loader2, Mail, MessageSquare, Send, Smartphone } from "lucide-react"
import type { OrderDept, Venue } from "@/generated/prisma/client"
import {
  emailHeldOrder,
  markOrderPlacedByHand,
  placeOrderByHand,
  previewOrderEmail,
  resendOrderEmail,
  sendOrderNow,
  type CardActionResult,
} from "@/lib/actions/dept-orders"
import type { OrderCard } from "@/lib/ordering/cards"
import { DEPT_COLOR, DEPT_LABEL } from "@/lib/departments"
import { fmtDay } from "@/lib/ordering/schedule"

const TONE = {
  bad: { bg: "#fbe9e7", fg: "#b3261e", border: "#e9b3ad" },
  wait: { bg: "var(--tk-gold-soft)", fg: "#8a6d1f", border: "var(--tk-line)" },
  ok: { bg: "var(--tk-done-soft)", fg: "var(--tk-done)", border: "var(--tk-line)" },
  plain: { bg: "var(--tk-bg)", fg: "var(--tk-charcoal)", border: "var(--tk-line)" },
} as const

function ToneIcon({ card }: { card: OrderCard }) {
  const cls = "h-5 w-5"
  if (card.state === "trial") return <FlaskConical className={cls} />
  if (card.tone === "bad") return <AlertTriangle className={cls} />
  if (card.tone === "ok") return <Check className={cls} />
  if (card.state === "manual") return <Smartphone className={cls} />
  if (card.state === "sent") return <MessageSquare className={cls} />
  return <Clock className={cls} />
}

/**
 * Every supplier's order and where it stands, one card each. The same cards
 * on the order sheet (all sections) and on a section's own page (its lines
 * only). Green only when the order has really gone; red, with the buttons
 * that fix it, whenever stock will not come unless somebody acts.
 */
export function OrderCards({
  venue,
  dept,
  cards,
  name,
  showPrices,
  sectionsOpen = false,
  dryRun = false,
  onResult,
}: {
  venue: Venue
  /** A section page: actions come back with that section's cards. */
  dept?: OrderDept
  cards: OrderCard[]
  name: string
  showPrices: boolean
  /** Order sheet: some sections have not approved yet, so "Placed" asks first. */
  sectionsOpen?: boolean
  dryRun?: boolean
  onResult: (r: CardActionResult) => void
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [open, setOpen] = useState<Set<string>>(() => new Set(cards.filter((c) => !c.orderId || c.tone === "bad" || c.state === "trial").map((c) => c.key)))

  async function run(card: OrderCard, what: string, fn: () => Promise<CardActionResult>) {
    if (busy) return
    setBusy(`${card.key}|${what}`)
    try {
      onResult(await fn())
    } catch {
      onResult({ ok: false, error: "That did not go through. Check the connection and try again." })
    } finally {
      setBusy(null)
    }
  }
  const needName = (): boolean => {
    if (name.trim()) return false
    onResult({ ok: false, error: "Put your name in first" })
    return true
  }

  function placed(card: OrderCard) {
    if (needName()) return
    if (card.orderId) {
      run(card, "placed", () => markOrderPlacedByHand({ venue, orderId: card.orderId as string, by: name.trim(), dept }))
    } else {
      run(card, "placed", () => placeOrderByHand({ venue, supplierId: card.supplierId, lineIds: card.pending.map((p) => p.id), by: name.trim(), dept, force: sectionsOpen, dryRun }))
    }
  }
  function emailLater(card: OrderCard) {
    if (needName()) return
    run(card, "email", () => emailHeldOrder({ venue, supplierId: card.supplierId, lineIds: card.pending.map((p) => p.id), by: name.trim(), dept }))
  }
  function sendNow(card: OrderCard) {
    if (needName()) return
    run(card, "send", () => sendOrderNow({ venue, supplierId: card.supplierId, lineIds: card.pending.map((p) => p.id), by: name.trim(), dept }))
  }
  async function copy(card: OrderCard) {
    try {
      await navigator.clipboard.writeText(card.orderText)
      setCopied(card.key)
      setTimeout(() => setCopied((c) => (c === card.key ? null : c)), 2500)
    } catch {
      onResult({ ok: true, tone: "wait", note: "Copy it from here:", preview: card.orderText })
    }
  }

  const spinner = (card: OrderCard, what: string) => busy === `${card.key}|${what}`
  // Full width on a phone: a thumb cannot miss them.
  const primary = "inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full px-6 py-3 text-[16px] font-semibold text-white disabled:opacity-50 sm:min-h-[48px] sm:w-auto sm:text-[15px]"
  const outline = "inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full border border-[var(--tk-line)] bg-white px-5 py-3 text-[16px] font-medium text-[var(--tk-charcoal)] disabled:opacity-50 sm:min-h-[48px] sm:w-auto sm:text-[15px]"

  return (
    <div className="space-y-3">
      {cards.map((card) => {
        const tone = TONE[card.tone]
        const isOpen = open.has(card.key)
        // A trial's order is placed by hand like any other: one plain "Placed".
        const byHand = card.state === "manual" || card.state === "trial"
        const anotherWay = card.state === "manual" ? (sectionsOpen ? "Placed anyway" : "Placed") : card.state === "trial" ? "Placed" : "I ordered it another way"
        return (
          <div key={card.key} className="overflow-hidden rounded-[18px] border bg-white" style={{ borderColor: tone.border, borderWidth: card.tone === "bad" ? 2 : 1 }}>
            <div style={card.tone === "bad" ? { background: tone.bg } : undefined}>
            <div className="flex items-center gap-4 px-5 pt-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full" style={{ background: card.tone === "bad" ? "white" : tone.bg, color: tone.fg }}>
                <ToneIcon card={card} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className="text-[19px] font-semibold leading-snug text-[var(--tk-charcoal)]" style={{ letterSpacing: "-0.01em" }}>
                    {card.supplierName}
                  </span>
                  {card.outlet ? <span className="text-[14px] font-medium text-[var(--tk-ink-soft)]">{card.outlet}</span> : null}
                  {card.depts.map((d) => (
                    <span key={d} className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold" style={{ background: DEPT_COLOR[d].bg, color: DEPT_COLOR[d].fg }}>
                      {DEPT_LABEL[d]}
                    </span>
                  ))}
                </div>
              </div>
              <button onClick={() => setOpen((prev) => { const n = new Set(prev); if (n.has(card.key)) n.delete(card.key); else n.add(card.key); return n })} className="flex shrink-0 items-center gap-1.5 rounded-full px-2 py-2 text-right text-[13px] text-[var(--tk-ink-soft)]" aria-label={isOpen ? "Hide the items" : "Show the items"}>
                <span className="tabular-nums">
                  {showPrices && card.total > 0 ? <span className="block text-[16px] font-semibold text-[var(--tk-charcoal)]">${card.total.toFixed(2)}</span> : null}
                  {card.lines.length} item{card.lines.length === 1 ? "" : "s"}
                </span>
                {isOpen ? <ChevronDown className="h-5 w-5" /> : <ChevronRight className="h-5 w-5" />}
              </button>
            </div>
            {/* The message gets the card's full width, so it reads in two lines on a phone, not eight. */}
            <div className="px-5 pb-4 pt-2 sm:pl-[76px]">
              <div className="text-[17px] font-semibold leading-snug" style={{ color: card.tone === "plain" ? "var(--tk-charcoal)" : tone.fg }}>
                {card.headline}
              </div>
              {card.detail ? <div className="mt-1 text-[15px] leading-snug text-[var(--tk-charcoal)]">{card.detail}</div> : null}
              {card.carried && !card.orderId ? <div className="mt-1 text-[13px] font-medium text-[var(--tk-ink-soft)]">Includes lines approved on an earlier day.</div> : null}
              {card.reply ? (
                <div className="mt-2 rounded-[12px] px-3.5 py-2.5 text-[15px] leading-snug" style={{ background: TONE.wait.bg, color: "var(--tk-charcoal)" }}>
                  <span className="font-semibold">{card.supplierName} replied: </span>
                  {card.reply.snippet}
                </div>
              ) : null}
            </div>
            </div>

            {isOpen ? (
              <div className="border-t border-[var(--tk-line)]">
                {card.lines.map((line) => {
                  const split = line.contributions.length > 1
                  return (
                    <div key={line.approvedItemId} className="flex items-start gap-3 border-b border-[var(--tk-line)] px-5 py-3 last:border-b-0">
                      <div className="min-w-0 flex-1">
                        <div className="text-[15px] font-medium leading-snug text-[var(--tk-charcoal)]">
                          {line.name}
                          {line.packSize ? <span className="ml-1.5 text-[13px] font-normal text-[var(--tk-ink-soft)]">{line.packSize}</span> : null}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-[var(--tk-ink-soft)]">
                          {line.contributions.map((c, i) => (
                            <span key={`${c.dept}-${i}`}>
                              {dept ? null : (
                                <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: DEPT_COLOR[c.dept].bg, color: DEPT_COLOR[c.dept].fg }}>
                                  {DEPT_LABEL[c.dept]}
                                </span>
                              )}
                              {split ? ` ${c.quantity}` : ""}
                              {c.by ? `${dept ? "" : " · "}${c.by}` : ""}
                              {c.note ? ` · ${c.note}` : ""}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <div className="text-[16px] font-semibold text-[var(--tk-charcoal)]">{line.quantity} ×</div>
                        {showPrices ? <div className="text-[13px] text-[var(--tk-ink-soft)]">${line.lineTotal.toFixed(2)}</div> : null}
                      </div>
                    </div>
                  )
                })}
                {card.emailTo && card.state !== "manual" ? (
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--tk-line)] bg-[var(--tk-bg)] px-5 py-2.5 text-[13px] text-[var(--tk-ink-soft)]">
                    <Mail className="h-3.5 w-3.5" />
                    {card.state === "sent" ? "Emailed to" : card.state === "trial" ? "Would go to" : card.state === "unsent" || card.state === "bounced" ? "Not yet with" : "Emails to"} {card.emailTo}
                    {card.cc ? `, cc ${card.cc}` : ""}
                    {card.account ? ` · account ${card.account}` : ""}
                    {card.deliveryDate ? ` · delivery ${fmtDay(card.deliveryDate)}` : ""}
                    {card.missingCodes > 0 ? (
                      <span className="basis-full font-medium" style={{ color: "#8a6d1f" }}>
                        {card.missingCodes} item{card.missingCodes === 1 ? " has" : "s have"} no {card.supplierName} code yet: {card.missingCodes === 1 ? "it goes" : "they go"} by name.
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            {card.can.placed || card.can.emailFor || card.can.sendNow || card.can.resend || card.can.preview || card.state === "trial" ? (
              <div className="flex flex-col-reverse gap-2 border-t border-[var(--tk-line)] px-5 py-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
                {card.state === "manual" || card.state === "trial" || card.tone === "bad" ? (
                  <button onClick={() => copy(card)} className={outline}>
                    <ClipboardCopy className="h-4 w-4" />
                    {copied === card.key ? "Copied" : "Copy order"}
                  </button>
                ) : null}
                {card.can.preview ? (
                  <button onClick={() => run(card, "preview", () => previewOrderEmail({ venue, supplierId: card.supplierId }))} disabled={busy != null} className={outline}>
                    {spinner(card, "preview") ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                    See the email
                  </button>
                ) : null}
                {card.can.placed && !byHand ? (
                  <button onClick={() => placed(card)} disabled={busy != null} className={outline}>
                    {spinner(card, "placed") ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                    {anotherWay}
                  </button>
                ) : null}
                {card.can.sendNow && (card.state === "ready" || !dept) ? (
                  <button onClick={() => sendNow(card)} disabled={busy != null} className={card.state === "ready" ? primary : outline} style={card.state === "ready" ? { background: "var(--tk-charcoal)" } : undefined}>
                    {spinner(card, "send") ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    Send now
                  </button>
                ) : null}
                {card.can.resend ? (
                  <button onClick={() => run(card, "resend", () => resendOrderEmail({ venue, orderId: card.orderId as string, dept }))} disabled={busy != null} className={primary} style={{ background: "#b3261e" }}>
                    {spinner(card, "resend") ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    Send again
                  </button>
                ) : null}
                {card.can.emailFor ? (
                  <button onClick={() => emailLater(card)} disabled={busy != null} className={primary} style={{ background: "#b3261e" }}>
                    {spinner(card, "email") ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    Email it for {fmtDay(card.can.emailFor)}
                  </button>
                ) : null}
                {card.can.placed && byHand ? (
                  <button onClick={() => placed(card)} disabled={busy != null} className={primary} style={{ background: sectionsOpen && card.state === "manual" ? "#8a6d1f" : "var(--tk-charcoal)" }}>
                    {spinner(card, "placed") ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                    {anotherWay}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

/** The strip a button's result shows in: green when it went, red when it did not. */
export function ResultStrip({ result }: { result: CardActionResult | null }) {
  if (!result) return null
  const text = result.ok ? result.note : (result.error ?? "That did not work.")
  if (!text && !result.preview) return null
  const tone = !result.ok ? TONE.bad : TONE[result.tone ?? "ok"]
  return (
    <div className="space-y-3">
      {text ? (
        <div className="flex items-center gap-3 rounded-[16px] px-5 py-4 text-[15px] font-semibold" style={{ background: tone.bg, color: tone.fg }}>
          {!result.ok || result.tone === "bad" ? <AlertTriangle className="h-5 w-5 shrink-0" /> : result.tone === "wait" ? <Clock className="h-5 w-5 shrink-0" /> : <Check className="h-5 w-5 shrink-0" />}
          {text}
        </div>
      ) : null}
      {result.preview ? <pre className="whitespace-pre-wrap rounded-[16px] border border-[var(--tk-line)] bg-white px-5 py-4 text-[14px] leading-snug text-[var(--tk-charcoal)]">{result.preview}</pre> : null}
    </div>
  )
}
