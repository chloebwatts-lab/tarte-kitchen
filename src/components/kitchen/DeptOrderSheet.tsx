"use client"

import { useMemo, useState } from "react"
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCopy,
  FlaskConical,
  Loader2,
  Mail,
  Send,
  Smartphone,
  Truck,
} from "lucide-react"
import {
  sendSupplierOrder,
  type EodSheet,
  type EodSupplierOrder,
} from "@/lib/actions/dept-orders"
import { DEPT_COLOR, DEPT_LABEL } from "@/lib/departments"
import { useRememberedName } from "@/components/kitchen/use-remembered-name"
import { orderBudget, type OrderPart } from "@/lib/ordering/budget"
import { CHANNEL_LABEL, isOrderChannel } from "@/lib/ordering/channels"

const DAY_SHORT = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

function sentHow(sent: EodSupplierOrder["sent"]): string {
  if (!sent) return ""
  if (sent.emailed) return "emailed"
  const via = sent.placedVia
  if (via === "EMAIL") return "not emailed yet"
  if (via && isOrderChannel(via)) return `placed, ${CHANNEL_LABEL[via]}`
  if (via) return "placed"
  return "not emailed yet"
}

/**
 * The main orderer's end-of-day view. Departments enter and approve their
 * own lists; this regroups everything by supplier so each supplier gets one
 * order, and shows which section asked for what so a surprise line can be
 * chased to a person rather than argued about.
 */
export function DeptOrderSheet({ initialSheet, dryRun = false }: { initialSheet: EodSheet; dryRun?: boolean }) {
  const [sheet, setSheet] = useState(initialSheet)
  const [preview, setPreview] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  // Orders sent from this page since it loaded: still to land, so they still count.
  const [justSent, setJustSent] = useState<Record<string, number>>({})
  const [name, setName] = useRememberedName()
  const [sending, setSending] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [open, setOpen] = useState<Set<string>>(
    () => new Set(initialSheet.suppliers.filter((s) => !s.sent).map((s) => s.supplierId))
  )

  const waiting = sheet.waitingOn
  const pending = sheet.suppliers.filter((s) => !s.sent)
  const sent = sheet.suppliers.filter((s) => s.sent)

  function toggle(id: string) {
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // Left this week, as on the section pages (src/lib/ordering/budget.ts):
  // everything still to send plus what has gone and not been invoiced.
  const money = sheet.money
  const budget = useMemo(() => {
    if (!money) return null
    const parts: OrderPart[] = []
    const info = sheet.suppliersInfo
    for (const s of sheet.suppliers) {
      if (s.sent) continue
      const i = info[s.supplierId]
      parts.push({ supplier: i?.canonical ?? s.supplierName, amount: s.total, deliveryIdx: i?.delivery?.idx ?? null, nextWeek: i?.delivery?.nextWeek ?? false })
    }
    for (const [sid, amount] of Object.entries(justSent)) {
      const i = info[sid]
      parts.push({ supplier: i?.canonical ?? sid, amount, deliveryIdx: i?.delivery?.idx ?? null, nextWeek: i?.delivery?.nextWeek ?? false })
    }
    for (const [sid, i] of Object.entries(info)) for (const p of i.placed) parts.push({ supplier: i.canonical ?? sid, ...p })
    return orderBudget({ leftToSpend: money.leftToSpend, stillToCome: money.stillToCome, parts, todayIdx: money.todayIdx })
  }, [money, sheet.suppliers, sheet.suppliersInfo, justSent])

  async function copyOrder(supplier: EodSupplierOrder) {
    try {
      await navigator.clipboard.writeText(supplier.orderText)
      setCopied(supplier.supplierId)
      setTimeout(() => setCopied((c) => (c === supplier.supplierId ? null : c)), 2500)
    } catch {
      setPreview(supplier.orderText)
    }
  }

  async function handleSend(supplier: EodSupplierOrder, force: boolean, mode: "email" | "placed") {
    if (!name.trim()) {
      setError("Put your name in first")
      return
    }
    setSending(supplier.supplierId)
    setError(null)
    setNote(null)
    setPreview(null)
    const res = await sendSupplierOrder({
      venue: sheet.venue,
      supplierId: supplier.supplierId,
      by: name.trim(),
      force,
      mode,
      dryRun,
    })
    setSending(null)
    if (!res.ok) {
      setError(res.error ?? "Couldn't send")
      return
    }
    if (res.dryRun) {
      setNote(
        mode === "email"
          ? `Test only: this would email ${supplier.supplierName} at ${res.to}. Nothing was sent or saved.`
          : `Test only: this would record ${supplier.supplierName} as placed. Nothing was sent or saved.`
      )
      setPreview(res.preview ?? null)
      return
    }
    setNote(
      mode === "placed"
        ? `${supplier.supplierName} order recorded as placed`
        : res.emailed
          ? `${supplier.supplierName} order emailed to ${res.to}`
          : `${supplier.supplierName} order raised, but the email didn't go. Send it from Orders in admin.`
    )
    if (supplier.total > 0) setJustSent((j) => ({ ...j, [supplier.supplierId]: (j[supplier.supplierId] ?? 0) + supplier.total }))
    // Move the card to "sent" without a full reload, the page refetches on
    // next navigation anyway.
    setSheet((s) => ({
      ...s,
      suppliers: s.suppliers.map((x) =>
        x.supplierId === supplier.supplierId && !x.sent
          ? {
              ...x,
              lines: [],
              sent: {
                orderId: "",
                at: new Date().toISOString(),
                by: name.trim(),
                emailed: res.emailed ?? false,
                placedVia: res.placedVia ?? null,
              },
            }
          : x
      ),
      grandTotal:
        Math.round((s.grandTotal - supplier.total) * 100) / 100,
    }))
  }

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

      {!sheet.sending.live && sheet.suppliers.some((s) => s.auto && !s.sent) ? (
        <div className="rounded-[16px] bg-[var(--tk-bg)] px-5 py-3 text-[14px] leading-snug text-[var(--tk-charcoal)]">
          Supplier emails are in test mode. Nothing is emailed to a supplier yet: place
          orders the usual way and tap Placed. Send shows the email that would go.
        </div>
      ) : null}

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
              <div>To send ${sheet.grandTotal.toFixed(2)}</div>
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

      {error && (
        <div
          className="flex items-center gap-3 rounded-[16px] px-5 py-4 text-[14px] font-medium"
          style={{ background: "var(--tk-gold-soft)", color: "#8a6d1f" }}
        >
          <AlertTriangle className="h-5 w-5 shrink-0" />
          {error}
        </div>
      )}
      {note && (
        <div
          className="flex items-center gap-3 rounded-[16px] px-5 py-4 text-[14px] font-medium"
          style={{ background: "var(--tk-done-soft)", color: "var(--tk-done)" }}
        >
          <Check className="h-5 w-5 shrink-0" />
          {note}
        </div>
      )}
      {preview && (
        <pre className="whitespace-pre-wrap rounded-[16px] border border-[var(--tk-line)] bg-white px-5 py-4 text-[14px] leading-snug text-[var(--tk-charcoal)]">
          {preview}
        </pre>
      )}

      {waiting.length > 0 && (
        <div
          className="rounded-[16px] px-5 py-4"
          style={{ background: "var(--tk-gold-soft)", color: "#8a6d1f" }}
        >
          <div className="flex items-center gap-2.5 text-[15px] font-semibold">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            Waiting on{" "}
            {waiting
              .map(
                (w) =>
                  `${DEPT_LABEL[w.dept]}${w.ownerName ? ` (${w.ownerName})` : ""}`
              )
              .join(", ")}
          </div>
          <p className="mt-1.5 text-[14px]">
            Sending now means their items miss this order. If they&apos;ve gone
            home and a cutoff is coming, go ahead with &ldquo;Placed
            anyway&rdquo; (or &ldquo;Send anyway&rdquo;).
          </p>
        </div>
      )}

      {pending.length === 0 && sent.length === 0 && (
        <div className="rounded-[18px] border border-[var(--tk-line)] bg-white px-5 py-12 text-center">
          <div className="text-[17px] font-semibold text-[var(--tk-charcoal)]">
            Nothing to order yet
          </div>
          <p className="mt-1.5 text-[15px] text-[var(--tk-ink-soft)]">
            Sections&apos; lists show up here as they approve them.
          </p>
        </div>
      )}

      {pending.length > 0 && (
        <div className="flex items-baseline justify-between px-1">
          <div className="tk-caps" style={{ color: "var(--tk-ink-mute)" }}>
            To send
          </div>
          {sheet.showPrices ? (
            <div className="text-[15px] font-semibold text-[var(--tk-charcoal)] tabular-nums">
              ${sheet.grandTotal.toFixed(2)} ex GST
            </div>
          ) : null}
        </div>
      )}

      {pending.map((supplier) => {
        const isOpen = open.has(supplier.supplierId)
        return (
          <div
            key={supplier.supplierId}
            className="overflow-hidden rounded-[18px] border border-[var(--tk-line)] bg-white"
          >
            <button
              onClick={() => toggle(supplier.supplierId)}
              className="flex w-full items-center gap-4 px-5 py-4 text-left"
            >
              <div className="min-w-0 flex-1">
                <div
                  className="text-[19px] font-semibold leading-snug text-[var(--tk-charcoal)]"
                  style={{ letterSpacing: "-0.01em" }}
                >
                  {supplier.supplierName}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  {supplier.depts.map((d) => (
                    <span
                      key={d}
                      className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
                      style={{
                        background: DEPT_COLOR[d].bg,
                        color: DEPT_COLOR[d].fg,
                      }}
                    >
                      {DEPT_LABEL[d]}
                    </span>
                  ))}
                  {supplier.deliveryDays.length > 0 && (
                    <span className="inline-flex items-center gap-1 text-[12px] text-[var(--tk-ink-soft)]">
                      <Truck className="h-3.5 w-3.5" />
                      {supplier.deliveryDays.map((d) => DAY_SHORT[d]).join(" ")}
                      {supplier.orderCutoffHour != null
                        ? ` · cutoff ${supplier.orderCutoffHour}:00`
                        : ""}
                    </span>
                  )}
                  {supplier.auto ? (
                    <span
                      className="basis-full text-[13px] font-medium leading-snug"
                      style={{ color: supplier.auto.late ? "#8a6d1f" : "var(--tk-charcoal)" }}
                    >
                      {supplier.auto.status}
                      {supplier.auto.cutoff ? ` ${supplier.auto.cutoff}.` : ""}
                    </span>
                  ) : null}
                  {(() => {
                    const info = sheet.suppliersInfo[supplier.supplierId]
                    const bits = [
                      info?.delivery ? `Lands ${info.delivery.nextWeek && info.delivery.label !== "tomorrow" ? `next ${info.delivery.label}` : info.delivery.label}` : null,
                      sheet.showPrices && info?.weekToDate != null
                        ? `$${Math.round(info.weekToDate).toLocaleString("en-AU")} this week so far`
                        : null,
                    ].filter(Boolean)
                    return bits.length ? (
                      <span className="text-[12px] text-[var(--tk-ink-soft)] tabular-nums">{bits.join(" · ")}</span>
                    ) : null
                  })()}
                </div>
              </div>
              <div className="shrink-0 text-right">
                {sheet.showPrices ? (
                  <div className="text-[17px] font-semibold text-[var(--tk-charcoal)] tabular-nums">
                    ${supplier.total.toFixed(2)}
                  </div>
                ) : null}
                <div className="text-[13px] text-[var(--tk-ink-soft)]">
                  {supplier.lines.length} line
                  {supplier.lines.length === 1 ? "" : "s"}
                </div>
              </div>
              {isOpen ? (
                <ChevronDown className="h-5 w-5 shrink-0 text-[var(--tk-ink-soft)]" />
              ) : (
                <ChevronRight className="h-5 w-5 shrink-0 text-[var(--tk-ink-soft)]" />
              )}
            </button>

            {isOpen && (
              <div className="border-t border-[var(--tk-line)]">
                {supplier.lines.map((line) => {
                  const split = line.contributions.length > 1
                  return (
                    <div
                      key={line.approvedItemId}
                      className="flex items-start gap-3 border-b border-[var(--tk-line)] px-5 py-3 last:border-b-0"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[15px] font-medium leading-snug text-[var(--tk-charcoal)]">
                          {line.name}
                          {line.packSize ? (
                            <span className="ml-1.5 text-[13px] font-normal text-[var(--tk-ink-soft)]">
                              {line.packSize}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-[var(--tk-ink-soft)]">
                          {line.contributions.map((c, i) => (
                            <span key={`${c.dept}-${i}`}>
                              <span
                                className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                                style={{
                                  background: DEPT_COLOR[c.dept].bg,
                                  color: DEPT_COLOR[c.dept].fg,
                                }}
                              >
                                {DEPT_LABEL[c.dept]}
                              </span>
                              {split ? ` ${c.quantity}` : ""}
                              {c.by ? ` · ${c.by}` : ""}
                              {c.note ? ` · ${c.note}` : ""}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <div className="text-[16px] font-semibold text-[var(--tk-charcoal)]">
                          {line.quantity} ×
                        </div>
                        {sheet.showPrices ? (
                          <div className="text-[13px] text-[var(--tk-ink-soft)]">
                            ${line.lineTotal.toFixed(2)}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  )
                })}

                <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--tk-bg)] px-5 py-4">
                  <div className="min-w-0 text-[13px] text-[var(--tk-ink-soft)]">
                    {supplier.emailTo ? (
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        <Mail className="h-3.5 w-3.5" />
                        Emails to {supplier.emailTo}
                        {supplier.auto?.cc ? `, cc ${supplier.auto.cc}` : ""}
                        {supplier.auto?.account ? ` · account ${supplier.auto.account}` : ""}
                        {supplier.auto && supplier.auto.missingCodes > 0 ? (
                          <span className="basis-full font-medium" style={{ color: "#8a6d1f" }}>
                            {supplier.auto.missingCodes} item{supplier.auto.missingCodes === 1 ? " has" : "s have"} no {supplier.supplierName} code yet: it goes by name.
                          </span>
                        ) : null}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 font-medium text-[var(--tk-charcoal)]">
                        <Smartphone className="h-3.5 w-3.5" />
                        {supplier.placeHow}, then tap Placed
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {supplier.emailTo ? (
                      <button
                        onClick={() => handleSend(supplier, waiting.length > 0, "placed")}
                        disabled={sending === supplier.supplierId}
                        className="inline-flex items-center gap-2 rounded-full border border-[var(--tk-line)] bg-white px-4 py-3 text-[14px] font-medium text-[var(--tk-charcoal)] disabled:opacity-50"
                      >
                        <Check className="h-4 w-4" />
                        Placed another way
                      </button>
                    ) : null}
                    <button
                      onClick={() => copyOrder(supplier)}
                      className="inline-flex items-center gap-2 rounded-full border border-[var(--tk-line)] bg-white px-4 py-3 text-[14px] font-medium text-[var(--tk-charcoal)]"
                    >
                      <ClipboardCopy className="h-4 w-4" />
                      {copied === supplier.supplierId ? "Copied" : "Copy order"}
                    </button>
                    <button
                      onClick={() => handleSend(supplier, waiting.length > 0, supplier.emailTo ? "email" : "placed")}
                      disabled={sending === supplier.supplierId}
                      className="inline-flex items-center gap-2 rounded-full px-6 py-3 text-[15px] font-semibold text-white disabled:opacity-50"
                      style={{
                        background:
                          waiting.length > 0 ? "#8a6d1f" : "var(--tk-charcoal)",
                      }}
                    >
                      {sending === supplier.supplierId ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : supplier.emailTo ? (
                        <Send className="h-4 w-4" />
                      ) : (
                        <Check className="h-4 w-4" />
                      )}
                      {supplier.emailTo
                        ? waiting.length > 0
                          ? "Send now anyway"
                          : "Send now"
                        : waiting.length > 0
                          ? "Placed anyway"
                          : "Placed"}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )
      })}

      {sent.length > 0 && (
        <div className="space-y-3 pt-2">
          <div className="tk-caps px-1" style={{ color: "var(--tk-ink-mute)" }}>
            Sent today
          </div>
          {sent.map((s, i) => (
            <div
              key={`${s.supplierId}-${i}`}
              className="flex items-center gap-4 rounded-[16px] border border-[var(--tk-line)] bg-white px-5 py-4"
            >
              <div
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
                style={{
                  background: "var(--tk-done-soft)",
                  color: "var(--tk-done)",
                }}
              >
                <Check className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[16px] font-semibold text-[var(--tk-charcoal)]">
                  {s.supplierName}
                </div>
                <div className="text-[13px] text-[var(--tk-ink-soft)]">
                  {sheet.showPrices ? `$${s.total.toFixed(2)} · ` : ""}
                  {s.sent?.by ? `${s.sent.by} · ` : ""}
                  {sentHow(s.sent)}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
