"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import {
  AlertTriangle,
  Check,
  ChevronDown,
  FlaskConical,
  Loader2,
  Minus,
  Pencil,
  Plus,
  Search,
  Send,
  X,
} from "lucide-react"
import {
  approveDeptRequest,
  reopenDeptRequest,
  saveDeptLine,
  saveDeptNotes,
  saveItemPar,
  type CardActionResult,
  type DeptForm,
  type DeptFormRow,
} from "@/lib/actions/dept-orders"
import type { OrderCard } from "@/lib/ordering/cards"
import { OrderCards, ResultStrip } from "@/components/kitchen/OrderCards"
import { DEPT_LABEL } from "@/lib/departments"
import { useRememberedName } from "@/components/kitchen/use-remembered-name"
import { orderBudget, type OrderPart } from "@/lib/ordering/budget"
import { aboveUsual } from "@/lib/ordering/usual"
import { fmtQty } from "@/lib/ordering/channels"
import { groupForForm, NO_CATEGORY, searchTokens, startOpen } from "@/lib/ordering/form-groups"

/** Height of a supplier's name bar, which sticks under the search while its items scroll. */
const HEAD_H = 68

/**
 * One department's order form. Everything that department orders, across
 * every supplier, on one page. Anyone on the section can add to it during
 * the day; the department head approves it at close, which is what releases
 * it onto the end-of-day order sheet.
 */
export function DeptOrderForm({ initialForm }: { initialForm: DeptForm }) {
  const [rows, setRows] = useState<DeptFormRow[]>(initialForm.rows)
  const [status, setStatus] = useState(initialForm.status)
  const [approvedBy, setApprovedBy] = useState(initialForm.approvedBy)
  const [name, setName] = useRememberedName()
  const [query, setQuery] = useState("")
  const [onlyAdded, setOnlyAdded] = useState(false)
  const [savingCount, setSavingCount] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [noteOpen, setNoteOpen] = useState<string | null>(null)
  const [notes, setNotes] = useState(initialForm.notes ?? "")
  const [notesState, setNotesState] = useState<"idle" | "saving" | "saved">("idle")
  const [cards, setCards] = useState<OrderCard[]>(initialForm.cards)
  const [boardError, setBoardError] = useState(initialForm.boardError)
  const [deadlines, setDeadlines] = useState(initialForm.deadlines)
  const [result, setResult] = useState<CardActionResult | null>(null)
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  const notesRef = useRef(initialForm.notes ?? "")
  // Which suppliers are open. A long form starts closed: a chef picks the
  // supplier (or searches) instead of scrolling past 300 items.
  const [open, setOpen] = useState<Set<string>>(() => new Set(startOpen(initialForm.rows)))
  // On a long form one supplier is open at a time, so the page never grows back into one endless list.
  const oneAtATime = useMemo(() => startOpen(initialForm.rows).length === 0, [initialForm.rows])
  const searched = useRef(false)
  // The search bar stays on screen; an open supplier's name sticks just under it.
  const barRef = useRef<HTMLDivElement>(null)
  const [barH, setBarH] = useState(64)
  const listRef = useRef<HTMLDivElement>(null)

  const locked = status === "APPROVED"
  // Par levels: the department head's targets. Everyone sees them, only the
  // head (or the owner) changes them.
  const canEditPar = initialForm.canEditPar


  const added = rows.filter((r) => (r.quantity ?? 0) > 0)
  // Part of today's order has already gone: anything added now is an extra.
  const alreadyOrdered = rows.some((r) => r.ordered > 0)
  const total = added.reduce((s, r) => s + (r.quantity ?? 0) * r.packPrice, 0)
  // Managers only. Without the managers password the prices arrive as 0.
  const showPrices = initialForm.showPrices
  const suppliers = initialForm.suppliers

  // Left this week, live as quantities change: Live spend's figure, plus
  // the usual delivery each supplier's order stands in for, minus the order
  // (this section, other sections' lines today, and orders placed but not
  // invoiced yet). src/lib/ordering/budget.ts.
  const money = initialForm.money
  const budget = useMemo(() => {
    if (!money) return null
    const bySupplier = new Map<string, number>()
    for (const r of added) {
      bySupplier.set(r.supplierId, (bySupplier.get(r.supplierId) ?? 0) + (r.quantity ?? 0) * r.packPrice)
    }
    for (const [sid, amt] of Object.entries(money.otherSections)) bySupplier.set(sid, (bySupplier.get(sid) ?? 0) + amt)
    const parts: OrderPart[] = []
    for (const [sid, amount] of bySupplier) {
      const info = suppliers[sid]
      parts.push({
        supplier: info?.canonical ?? sid,
        amount,
        deliveryIdx: info?.delivery?.idx ?? null,
        nextWeek: info?.delivery?.nextWeek ?? false,
      })
    }
    for (const [sid, info] of Object.entries(suppliers)) {
      for (const p of info.placed) parts.push({ supplier: info.canonical ?? sid, ...p })
    }
    return orderBudget({ leftToSpend: money.leftToSpend, stillToCome: money.stillToCome, parts, todayIdx: money.todayIdx })
  }, [money, added, suppliers])

  // Supplier first: it's how the order actually goes out, and it stops the
  // same item from two suppliers sitting side by side looking like a dupe.
  // Inside a supplier: by kind (Dairy, Cleaning), then A to Z.
  const filtering = searchTokens(query).length > 0 || onlyAdded
  const groups = useMemo(() => groupForForm(rows, { query, onlyAdded }), [rows, query, onlyAdded])
  const shownCount = groups.reduce((n, g) => n + g.shown, 0)

  useEffect(() => {
    const el = barRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setBarH(el.offsetHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [locked])

  // A search typed half way down a long list: bring the results up under the
  // bar, so the first match is never hidden above the screen.
  useEffect(() => {
    // Not on first load: the browser puts the page back where it was.
    if (!searched.current) {
      searched.current = true
      return
    }
    const el = listRef.current
    if (!el) return
    if (el.getBoundingClientRect().top < (barRef.current?.offsetHeight ?? 0)) el.scrollIntoView({ block: "start" })
  }, [query, onlyAdded])

  function toggle(supplierId: string) {
    const wasOpen = open.has(supplierId)
    setOpen((prev) => {
      const next = new Set(oneAtATime ? [] : prev)
      if (wasOpen) next.delete(supplierId)
      else next.add(supplierId)
      return next
    })
    // Opening one shuts the one above it and closing a long list pulls the page up: either way,
    // put this supplier's name at the top of the screen instead of landing somewhere random.
    requestAnimationFrame(() => {
      const el = document.getElementById(`sup-${supplierId}`)
      if (!el) return
      const top = el.getBoundingClientRect().top
      const bar = barRef.current?.offsetHeight ?? 0
      if (wasOpen ? top < bar : oneAtATime) el.scrollIntoView({ block: "start" })
    })
  }

  function patch(itemId: string, p: Partial<DeptFormRow>) {
    setRows((prev) =>
      prev.map((r) => (r.approvedItemId === itemId ? { ...r, ...p } : r))
    )
  }

  function persist(
    row: DeptFormRow,
    p: { quantity?: number | null; note?: string | null },
    debounceKey?: string
  ) {
    const run = () => {
      setSavingCount((n) => n + 1)
      saveDeptLine({
        venue: initialForm.venue,
        dept: initialForm.dept,
        approvedItemId: row.approvedItemId,
        quantity: p.quantity !== undefined ? p.quantity : (row.quantity ?? 0),
        note: p.note,
        enteredBy: name.trim() || null,
      })
        .then((res) => {
          if (!res.ok) setError(res.error ?? "Couldn't save. Try again.")
          else setError(null)
        })
        .catch(() => setError("Couldn't save. Check the connection."))
        .finally(() => setSavingCount((n) => n - 1))
    }
    if (debounceKey) {
      const key = `${row.approvedItemId}|${debounceKey}`
      const existing = timers.current.get(key)
      if (existing) clearTimeout(existing)
      timers.current.set(key, setTimeout(run, 600))
    } else {
      run()
    }
  }

  function changeNotes(next: string) {
    setNotes(next)
    notesRef.current = next
    const existing = timers.current.get("notes")
    if (existing) clearTimeout(existing)
    timers.current.set(
      "notes",
      setTimeout(async () => {
        setNotesState("saving")
        const res = await saveDeptNotes({ venue: initialForm.venue, dept: initialForm.dept, notes: notesRef.current })
        if (!res.ok) setError(res.error ?? "Couldn't save the notes.")
        setNotesState("saved")
      }, 700)
    )
  }

  // Par is whole packs on the form (digits only), so what is typed is what shows.
  function changePar(row: DeptFormRow, raw: string) {
    const cleaned = raw.replace(/[^0-9]/g, "").slice(0, 5)
    const next = cleaned === "" ? null : Number(cleaned)
    patch(row.approvedItemId, { par: next })
    const key = `${row.approvedItemId}|par`
    const existing = timers.current.get(key)
    if (existing) clearTimeout(existing)
    timers.current.set(
      key,
      setTimeout(() => {
        setSavingCount((n) => n + 1)
        saveItemPar({
          venue: initialForm.venue,
          dept: initialForm.dept,
          approvedItemId: row.approvedItemId,
          par: next,
        })
          .then((res) => {
            if (!res.ok) setError(res.error ?? "Couldn't save the par level.")
            else {
              setError(null)
              patch(row.approvedItemId, { par: res.par })
            }
          })
          .catch(() => setError("Couldn't save. Check the connection."))
          .finally(() => setSavingCount((n) => n - 1))
      }, 600)
    )
  }

  function bump(row: DeptFormRow, delta: number) {
    if (locked) return
    const next = Math.max(0, (row.quantity ?? 0) + delta)
    patch(row.approvedItemId, {
      quantity: next || null,
      enteredBy: name.trim() || row.enteredBy,
    })
    persist(row, { quantity: next })
  }

  async function handleApprove(emptyDay: boolean) {
    if (!name.trim()) {
      setError("Put your name in first")
      return
    }
    setBusy(true)
    const res = await approveDeptRequest({
      venue: initialForm.venue,
      dept: initialForm.dept,
      approvedBy: name.trim(),
      notes: emptyDay && !notes.trim() ? "Nothing needed today" : notes.trim() || null,
    })
    setBusy(false)
    if (res.ok) {
      setStatus("APPROVED")
      setApprovedBy(name.trim())
      setError(null)
      setResult(null)
      // What really happened, read back from the server: what has gone, what
      // is waiting, and anything that needs a choice.
      if (res.form) syncFrom(res.form)
      if (typeof window !== "undefined") window.scrollTo({ top: 0 })
    } else {
      setError(res.error ?? "Couldn't approve")
    }
  }

  function syncFrom(form: DeptForm) {
    setBoardError(form.boardError)
    setRows(form.rows)
    setCards(form.cards)
    setDeadlines(form.deadlines)
  }

  function onCardResult(r: CardActionResult) {
    setResult(r)
    if (r.cards) setCards(r.cards)
  }

  async function handleReopen() {
    setBusy(true)
    const res = await reopenDeptRequest({
      venue: initialForm.venue,
      dept: initialForm.dept,
    })
    setBusy(false)
    if (res.ok) {
      setStatus("OPEN")
      setApprovedBy(null)
      setError(null)
      setResult(null)
      if (res.form) syncFrom(res.form)
    } else {
      setError(res.error ?? "Couldn't reopen")
    }
  }

  /** One item: its name, the par and the stepper. On a phone the name gets its own line. */
  function renderRow(row: DeptFormRow, last: boolean) {
    const qty = row.quantity ?? 0
    return (
                <div
                  key={row.approvedItemId}
                  // The scroll margins keep a box being typed in clear of the pinned bars above and the total below when the keyboard opens.
                  className={`[&_input]:scroll-mb-28 [&_input]:scroll-mt-44 ${last ? "rounded-b-[18px]" : "border-b border-[var(--tk-line)]"}`}
                  style={qty > 0 ? { background: "var(--tk-sage-soft)" } : undefined}
                >
                  <div className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-[16px] font-medium leading-snug text-[var(--tk-charcoal)]">
                        {row.name}
                        {row.packSize ? (
                          <span className="ml-1.5 text-[13px] font-normal text-[var(--tk-ink-soft)]">
                            {row.packSize}
                          </span>
                        ) : null}
                      </div>
                      {showPrices ? (
                        <div className="mt-0.5 text-[13px] text-[var(--tk-ink-soft)] tabular-nums">
                          <span className="font-semibold text-[var(--tk-charcoal)]">${row.packPrice.toFixed(2)}</span>{" "}
                          {row.priceSource === "INVOICE" ? perPack(row.packSize) : "a pack"}
                          {/* What we are being charged, with the quote it replaced in brackets (Chloe, 12 Dec 2026). */}
                          {row.quoted != null ? (
                            Math.abs(row.quoted - row.packPrice) < 0.005 ? (
                              <span> (as quoted)</span>
                            ) : (
                              <span> (quoted ${row.quoted.toFixed(2)})</span>
                            )
                          ) : null}
                          {row.chargedOn ? (
                            <span title="What our latest invoice charged"> · invoiced {shortDate(row.chargedOn)}</span>
                          ) : row.priceSource === "FORM" ? (
                            <span title="Not on an invoice lately: the supplier's quote"> · quote</span>
                          ) : null}
                          {qty > 0
                            ? ` · $${(qty * row.packPrice).toFixed(2)}`
                            : ""}
                          {row.enteredBy && qty > 0 ? ` · ${row.enteredBy}` : ""}
                        </div>
                      ) : row.enteredBy && qty > 0 ? (
                        <div className="mt-0.5 text-[13px] text-[var(--tk-ink-soft)]">
                          {row.enteredBy}
                        </div>
                      ) : null}
                      {showPrices && row.others.length > 0 ? <OtherPrices row={row} /> : null}
                      <UsualLine
                        row={row}
                        qty={qty}
                        dayLabel={suppliers[row.supplierId]?.delivery?.label ?? null}
                        canAdd={row.ordered === 0}
                        onAdd={(n) => {
                          patch(row.approvedItemId, { quantity: n, enteredBy: name.trim() || row.enteredBy })
                          persist(row, { quantity: n })
                        }}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-3 sm:justify-end">
                    <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--tk-ink-mute)] sm:hidden">Par</span>
                    {canEditPar ? (
                      <input
                        inputMode="numeric"
                        value={row.par == null ? "" : String(row.par)}
                        placeholder="–"
                        aria-label={`Par level for ${row.name}`}
                        onChange={(e) => changePar(row, e.target.value)}
                        className="h-11 w-16 shrink-0 rounded-[12px] border border-dashed border-[var(--tk-line)] bg-[var(--tk-bg)] text-center text-[15px] font-semibold text-[var(--tk-charcoal)] outline-none focus:border-solid focus:border-[var(--tk-charcoal)]"
                      />
                    ) : (
                      <div
                        className="flex h-11 w-16 shrink-0 items-center justify-center rounded-[12px] bg-[var(--tk-bg)] text-[15px] font-semibold tabular-nums text-[var(--tk-ink-soft)]"
                        aria-label={`Par level for ${row.name}: ${row.par ?? "not set"}`}
                        title="Par level, set by the department head"
                      >
                        {row.par ?? "–"}
                      </div>
                    )}
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => bump(row, -1)}
                          disabled={qty === 0}
                          className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--tk-line)] bg-white text-[var(--tk-charcoal)] disabled:opacity-30"
                          aria-label={`One less ${row.name}`}
                        >
                          <Minus className="h-4 w-4" />
                        </button>
                        <input
                          inputMode="decimal"
                          value={qty === 0 ? "" : String(qty)}
                          placeholder="0"
                          aria-label={`How many ${row.name}`}
                          onChange={(e) => {
                            const raw = e.target.value.replace(/[^0-9.]/g, "")
                            const next = raw === "" ? null : Number(raw)
                            if (next != null && Number.isNaN(next)) return
                            patch(row.approvedItemId, {
                              quantity: next,
                              enteredBy: name.trim() || row.enteredBy,
                            })
                            persist(row, { quantity: next }, "qty")
                          }}
                          className="h-11 w-14 rounded-[12px] border border-[var(--tk-line)] bg-white text-center text-[17px] font-semibold text-[var(--tk-charcoal)] outline-none focus:border-[var(--tk-charcoal)]"
                        />
                        <button
                          onClick={() => bump(row, 1)}
                          className="flex h-11 w-11 items-center justify-center rounded-full text-white"
                          style={{ background: "var(--tk-charcoal)" }}
                          aria-label={`One more ${row.name}`}
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>
                      {row.ordered > 0 ? (
                        <span className="rounded-full bg-[var(--tk-bg)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--tk-ink-soft)]">
                          {fmtQty(row.ordered)} already ordered{qty > 0 ? `, ${fmtQty(qty)} more` : ""}
                        </span>
                      ) : null}
                    </div>
                    </div>
                  </div>

                  {qty > 0 && (
                    <div className="px-4 pb-3">
                      {noteOpen === row.approvedItemId || row.note ? (
                        <input
                          autoFocus={noteOpen === row.approvedItemId}
                          value={row.note ?? ""}
                          placeholder="Note for the supplier or your head (optional)"
                          onChange={(e) => {
                            patch(row.approvedItemId, { note: e.target.value })
                            persist(row, { note: e.target.value }, "note")
                          }}
                          className="w-full rounded-[12px] border border-[var(--tk-line)] bg-white px-3.5 py-2 text-[14px] outline-none focus:border-[var(--tk-charcoal)]"
                        />
                      ) : (
                        <button
                          onClick={() => setNoteOpen(row.approvedItemId)}
                          className="text-[13px] font-medium text-[var(--tk-ink-soft)] underline underline-offset-2"
                        >
                          Add a note
                        </button>
                      )}
                    </div>
                  )}
                </div>
    )
  }

  const sendingMode = initialForm.sending.mode
  const bad = cards.filter((c) => c.tone === "bad")

  if (locked) {
    const byHand = cards.filter((c) => c.state === "manual" || c.state === "trial").length
    const stillGoing = cards.filter((c) => c.state === "waiting" || c.state === "ready").length
    // Something is on this order but its cards cannot be shown: never a green tick.
    const hasLines = rows.some((r) => (r.quantity ?? 0) > 0 || r.ordered > 0)
    const unknown = boardError || (cards.length === 0 && hasLines)
    const replies = cards.filter((c) => c.reply).length
    const head = unknown
      ? { title: "Cannot show this order", color: "#b3261e", sub: "Refresh the page. If it stays like this, check each order with the supplier." }
      : cards.length === 0
        ? { title: "Nothing needed ✓", color: "var(--tk-done)", sub: `${DEPT_LABEL[initialForm.dept]} has nothing to order today` }
        : bad.length > 0
          ? { title: `${bad.length} order${bad.length === 1 ? "" : "s"} NOT sent`, color: "#b3261e", sub: `Approved, but it has not all gone. Sort the red ${bad.length === 1 ? "one" : "ones"} below now.` }
          : byHand > 0
            ? { title: "Approved", color: "var(--tk-charcoal)", sub: `${byHand} order${byHand === 1 ? "" : "s"} still to place by hand. See below.` }
            : stillGoing > 0
              ? { title: "Approved", color: "var(--tk-charcoal)", sub: "It goes to the supplier at the time shown below." }
              : replies > 0
                ? { title: "Approved", color: "var(--tk-charcoal)", sub: `${replies === 1 ? "A supplier has" : `${replies} suppliers have`} replied about the order. Read it below.` }
                : { title: "Approved ✓ All ordered", color: "var(--tk-done)", sub: "Everything on this order has gone." }
    return (
      <div className="space-y-5">
        <div className="rounded-[24px] border bg-white p-8 text-center" style={{ borderColor: bad.length || unknown ? "#e9b3ad" : "var(--tk-line)", borderWidth: bad.length || unknown ? 2 : 1 }}>
          <div className="tk-display" style={{ fontSize: 40, fontWeight: 700, letterSpacing: "-0.03em", color: head.color }}>
            {head.title}
          </div>
          <p className="mt-2 text-[17px] font-medium" style={{ color: bad.length || unknown ? "#b3261e" : "var(--tk-charcoal)" }}>
            {head.sub}
          </p>
          <p className="mt-1 text-[14px] text-[var(--tk-ink-soft)]">
            {approvedBy ? `Approved by ${approvedBy}` : ""}
          </p>
          {notes.trim() && notes.trim() !== "Nothing needed today" ? (
            <p className="mx-auto mt-4 max-w-md whitespace-pre-line rounded-[14px] bg-[var(--tk-bg)] px-4 py-3 text-left text-[14px] leading-snug text-[var(--tk-charcoal)]">
              <span className="block text-[12px] font-semibold uppercase tracking-[0.08em] text-[var(--tk-ink-soft)]">Notes</span>
              {notes.trim()}
            </p>
          ) : null}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={handleReopen}
              disabled={busy}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[var(--tk-line)] bg-white px-5 py-2.5 text-[15px] font-medium text-[var(--tk-charcoal)] hover:bg-[var(--tk-bg)] disabled:opacity-50"
            >
              <Pencil className="h-4 w-4" />
              Add or change something
            </button>
            <a
              href={`/kitchen/order?venue=${initialForm.venue}`}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-full px-5 py-2.5 text-[15px] font-medium text-white"
              style={{ background: "var(--tk-charcoal)" }}
            >
              Back to Ordering
            </a>
          </div>
        </div>
        {sendingMode === "trial" ? <TrialStrip /> : null}
        {error && <ErrorStrip message={error} />}
        <ResultStrip result={result} />
        {cards.length > 0 ? (
          <>
            <div className="px-1">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
                className="w-full rounded-[12px] border border-[var(--tk-line)] bg-white px-4 py-2.5 text-[15px] text-[var(--tk-charcoal)] outline-none focus:border-[var(--tk-charcoal)] sm:max-w-[260px]"
              />
            </div>
            <OrderCards venue={initialForm.venue} dept={initialForm.dept} cards={cards} name={name} showPrices={showPrices} onResult={onCardResult} />
          </>
        ) : null}
      </div>
    )
  }

  return (
    <div className="space-y-5 pb-40">
      {/* Who's entering + save state */}
      <div className="rounded-[20px] border border-[var(--tk-line)] bg-white p-4">
        <div className="flex flex-wrap items-center gap-3">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your name"
            className="min-w-[140px] flex-1 rounded-[12px] border border-[var(--tk-line)] bg-[var(--tk-bg)] px-4 py-2.5 text-[15px] text-[var(--tk-charcoal)] outline-none focus:border-[var(--tk-charcoal)]"
          />
          <span className="flex items-center gap-2 text-[12px] font-medium uppercase tracking-widest text-[var(--tk-ink-soft)] tabular-nums">
            {savingCount > 0 ? (
              <span className="inline-flex items-center gap-1">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> saving
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[var(--tk-done)]">
                <Check className="h-3.5 w-3.5" /> saved
              </span>
            )}
          </span>
        </div>
      </div>

      {error && <ErrorStrip message={error} />}

      {sendingMode === "trial" ? <TrialStrip /> : null}

      {bad.length > 0 ? (
        <div className="space-y-3">
          <ResultStrip result={result} />
          <OrderCards venue={initialForm.venue} dept={initialForm.dept} cards={bad} name={name} showPrices={showPrices} onResult={onCardResult} />
        </div>
      ) : null}

      {initialForm.tradePct != null && Math.abs(initialForm.tradePct) >= 3 ? (
        <div className="rounded-[16px] bg-[var(--tk-bg)] px-4 py-3 text-[14px] leading-snug text-[var(--tk-charcoal)]">
          This week&apos;s forecast is {Math.abs(initialForm.tradePct)}%{" "}
          {initialForm.tradePct < 0 ? "below" : "above"} a usual week, so the
          suggested amounts are {initialForm.tradePct < 0 ? "lower" : "higher"} than usual.
        </div>
      ) : null}

      {/* Find things. The search and "on my order" stay on screen while the list scrolls. */}
      <div ref={barRef} className="sticky top-0 z-10 -mx-1 flex items-center gap-2 bg-[var(--tk-bg)] px-1 py-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--tk-ink-mute)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search all ${rows.length} items`}
            aria-label="Search this section's items"
            enterKeyHint="search"
            className="h-12 w-full rounded-full border border-[var(--tk-line)] bg-white pl-12 pr-11 text-[16px] text-[var(--tk-charcoal)] outline-none focus:border-[var(--tk-charcoal)]"
          />
          {query && (
            <button
              onClick={() => setQuery("")}
              className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center text-[var(--tk-ink-mute)]"
              aria-label="Clear search"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
        <button
          onClick={() => setOnlyAdded((v) => !v)}
          aria-pressed={onlyAdded}
          className="h-12 shrink-0 rounded-full border px-4 text-[15px] font-semibold"
          style={
            onlyAdded
              ? { background: "var(--tk-charcoal)", color: "white", borderColor: "var(--tk-charcoal)" }
              : { background: "white", color: "var(--tk-charcoal)", borderColor: "var(--tk-line)" }
          }
        >
          <span className="hidden sm:inline">On my order</span>
          <span className="sm:hidden">My order</span> ({added.length})
        </button>
      </div>

      <div ref={listRef} className="space-y-3" style={{ scrollMarginTop: barH }}>
      {groups.length > 0 ? (
        <div className="px-1 text-[15px] leading-snug text-[var(--tk-ink-soft)]">
          {query.trim()
            ? `${shownCount} item${shownCount === 1 ? "" : "s"} for "${query.trim()}"${onlyAdded ? " on your order" : ""}`
            : onlyAdded
              ? "What is on your order so far."
              : groups.length === 1
                ? "Put in how many packs you need."
                : `${groups.length} suppliers. Tap one to open it, or search for an item.`}
        </div>
      ) : (
        <div className="rounded-[18px] border border-[var(--tk-line)] bg-white px-5 py-10 text-center text-[16px] text-[var(--tk-ink-soft)]">
          {query.trim() ? `Nothing matches "${query.trim()}"${onlyAdded ? " on your order" : ""}.` : onlyAdded ? "Nothing on your order yet." : "No items are set up for this section yet."}
        </div>
      )}

      <div className="space-y-3">
        {groups.map((g) => {
          const info = suppliers[g.supplierId]
          // A supplier the app emails itself: its own cut-off is the one date on show.
          const deadline = deadlines[g.supplierId] ?? null
          const lands = !deadline && info?.delivery ? `Lands ${info.delivery.nextWeek && info.delivery.label !== "tomorrow" ? `next ${info.delivery.label}` : info.delivery.label}` : ""
          const isOpen = filtering || open.has(g.supplierId)
          const orderTotal = g.onOrder.reduce((sum, r) => sum + (r.quantity ?? 0) * r.packPrice, 0)
          const moneyLine = showPrices
            ? [info?.weekToDate != null ? `$${Math.round(info.weekToDate).toLocaleString("en-AU")} this week so far` : "", orderTotal > 0 ? `this order $${orderTotal.toFixed(2)}` : ""].filter(Boolean).join(" · ")
            : ""
          const kinds = g.sections.some((sec) => sec.category !== NO_CATEGORY) ? g.sections.map((sec) => sec.category).join(", ") : ""
          const head = (
            <>
              <span
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] text-[18px] font-semibold"
                style={g.onOrder.length > 0 ? { background: "var(--tk-charcoal)", color: "white" } : { background: "var(--tk-bg)", color: "var(--tk-ink-soft)" }}
                aria-hidden
              >
                {g.supplierName.slice(0, 1).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[19px] font-semibold leading-tight text-[var(--tk-charcoal)]" style={{ letterSpacing: "-0.01em" }}>
                  {g.supplierName}
                </span>
                <span className="mt-0.5 block truncate text-[13px] text-[var(--tk-ink-soft)]">
                  {filtering ? `${g.shown} of ${g.total} item${g.total === 1 ? "" : "s"}` : `${g.total} item${g.total === 1 ? "" : "s"}`}
                  {lands ? ` · ${lands}` : ""}
                  {/* What it sells, so a chef knows where to look before opening it. */}
                  {!filtering && kinds ? ` · ${kinds}` : ""}
                </span>
              </span>
              {g.onOrder.length > 0 ? (
                <span className="shrink-0 rounded-full px-3 py-1.5 text-[13px] font-semibold" style={{ background: "var(--tk-sage-soft)", color: "var(--tk-charcoal)" }}>
                  {g.onOrder.length} on order
                </span>
              ) : null}
              {!filtering ? <ChevronDown className={`h-5 w-5 shrink-0 text-[var(--tk-ink-mute)] transition-transform ${isOpen ? "rotate-180" : ""}`} /> : null}
            </>
          )
          const headClass = `sticky z-[5] flex w-full items-center gap-3 bg-white px-4 py-3 text-left ${isOpen || deadline ? "rounded-t-[18px] border-b border-[var(--tk-line)]" : "rounded-[18px]"}`
          const lastSection = g.sections.length - 1
          // A big supplier gets a row of jump buttons, one per kind.
          const jump = !filtering && g.sections.length >= 3 && g.total >= 15
          return (
            <section key={g.supplierId} id={`sup-${g.supplierId}`} className="rounded-[18px] border border-[var(--tk-line)] bg-white" style={{ scrollMarginTop: barH + 8 }}>
              {filtering ? (
                <div className={headClass} style={{ top: barH, height: HEAD_H }}>
                  {head}
                </div>
              ) : (
                <button type="button" onClick={() => toggle(g.supplierId)} aria-expanded={isOpen} className={headClass} style={{ top: barH, height: HEAD_H }}>
                  {head}
                </button>
              )}
              {/* The order-by time shows whether the supplier is open or not: it is the one thing a chef must not miss. */}
              {deadline ? (
                <div
                  className={`px-4 py-2 text-[14px] font-semibold leading-snug ${isOpen ? "border-b border-[var(--tk-line)]" : "rounded-b-[18px]"}`}
                  style={deadline.tone === "bad" ? { background: "#fbe9e7", color: "#b3261e" } : { background: "var(--tk-bg)", color: "var(--tk-charcoal)" }}
                >
                  {deadline.text}
                </div>
              ) : null}
              {isOpen ? (
                <div>
                  {moneyLine ? <div className="border-b border-[var(--tk-line)] px-4 py-2 text-[13px] text-[var(--tk-ink-soft)] tabular-nums">{moneyLine}</div> : null}
                  {jump ? (
                    <div className="flex gap-2 overflow-x-auto border-b border-[var(--tk-line)] px-4 py-2.5">
                      {g.sections.map((sec, si) => (
                        <button
                          key={sec.category}
                          type="button"
                          onClick={() => document.getElementById(`kind-${g.supplierId}-${si}`)?.scrollIntoView({ block: "start", behavior: "smooth" })}
                          className="h-10 shrink-0 rounded-full border border-[var(--tk-line)] bg-white px-4 text-[14px] font-medium text-[var(--tk-charcoal)]"
                        >
                          {sec.category}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {g.sections.map((sec, si) => (
                    <div key={sec.category} id={`kind-${g.supplierId}-${si}`} style={{ scrollMarginTop: barH + HEAD_H }}>
                      {/* The kind stays in view under the supplier's name while its items scroll. */}
                      <div
                        className="sticky z-[4] flex items-center gap-3 border-b border-[var(--tk-line)] bg-[var(--tk-bg)] px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--tk-ink-mute)]"
                        style={{ top: barH + HEAD_H }}
                      >
                        <div className="min-w-0 flex-1 text-[12px] text-[var(--tk-ink-soft)]">{sec.category}</div>
                        <div className="hidden w-16 shrink-0 text-center sm:block">Par</div>
                        <div className="hidden w-[152px] shrink-0 text-center sm:block">Order</div>
                      </div>
                      {sec.rows.map((row, ri) => renderRow(row, si === lastSection && ri === sec.rows.length - 1))}
                    </div>
                  ))}
                </div>
              ) : null}
            </section>
          )
        })}
      </div>
      </div>

      {/* Notes for the head and the order sheet */}
      <div className="rounded-[18px] border border-[var(--tk-line)] bg-white px-4 py-3.5">
        <div className="mb-1.5 flex items-center justify-between">
          <label htmlFor="dept-order-notes" className="text-[13px] font-semibold uppercase tracking-[0.08em] text-[var(--tk-ink-soft)]">
            Notes
          </label>
          <span className="text-[12px] text-[var(--tk-ink-mute)]">
            {notesState === "saving" ? (
              <span className="inline-flex items-center gap-1">
                <Loader2 className="h-3 w-3 animate-spin" /> saving
              </span>
            ) : notesState === "saved" ? (
              <span className="inline-flex items-center gap-1 text-[var(--tk-done)]">
                <Check className="h-3 w-3" /> saved
              </span>
            ) : null}
          </span>
        </div>
        <textarea
          id="dept-order-notes"
          value={notes}
          onChange={(e) => changeNotes(e.target.value)}
          maxLength={2000}
          rows={3}
          placeholder="Anything about today's order: what to chase, what to hold off on. Saves as you type."
          className="w-full resize-y rounded-[12px] border border-[var(--tk-line)] bg-[var(--tk-bg)] px-3.5 py-2.5 text-[15px] leading-snug text-[var(--tk-charcoal)] outline-none focus:border-[var(--tk-charcoal)]"
        />
      </div>

      {/* Sticky footer: running total + approve */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--tk-line)] bg-white/95 px-5 py-4 backdrop-blur">
        <div className="mx-auto flex max-w-[1194px] flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[13px] uppercase tracking-widest text-[var(--tk-ink-soft)]">
              {DEPT_LABEL[initialForm.dept]} today
            </div>
            <div className="text-[20px] font-semibold text-[var(--tk-charcoal)] tabular-nums">
              {added.length} item{added.length === 1 ? "" : "s"}
              {showPrices ? ` · $${total.toFixed(2)}` : ""}
            </div>
          </div>
          {budget && budget.leftAfter != null ? (
            <div
              className="min-w-[180px] rounded-[14px] px-4 py-2"
              style={budget.over ? { background: "#fbe9e7", color: "#b3261e" } : { background: "var(--tk-bg)", color: "var(--tk-charcoal)" }}
            >
              <div className="text-[12px] font-semibold uppercase tracking-widest" style={{ opacity: 0.75 }}>
                {budget.over ? "Over budget this week" : "Left this week"}
              </div>
              <div className="text-[20px] font-semibold tabular-nums">
                {budget.over ? "-" : ""}${Math.abs(Math.round(budget.leftAfter)).toLocaleString("en-AU")}
              </div>
              <div className="text-[11px] leading-tight" style={{ opacity: 0.75 }}>
                after today&apos;s orders and the usual deliveries still to come
                {budget.nextWeek > 0 ? `. $${Math.round(budget.nextWeek).toLocaleString("en-AU")} lands next week` : ""}
              </div>
            </div>
          ) : null}
          {added.length === 0 ? (
            <button
              onClick={() => handleApprove(!alreadyOrdered)}
              disabled={busy}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[var(--tk-line)] bg-white px-5 py-3 text-[15px] font-medium text-[var(--tk-charcoal)] disabled:opacity-50"
            >
              <Check className="h-4 w-4" />
              {alreadyOrdered ? "Done, nothing more to add" : "Nothing needed today"}
            </button>
          ) : (
            <button
              onClick={() => handleApprove(false)}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-full px-6 py-3 text-[15px] font-semibold text-white disabled:opacity-50"
              style={{ background: "var(--tk-charcoal)" }}
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              {alreadyOrdered ? "Approve the extra" : "Approve the order"}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

/** "$5.85 a bunch", "$26.00 a kg". */
function perPack(packSize: string | null): string {
  const p = (packSize ?? "").trim()
  if (!p) return "a pack"
  if (p === "each") return "each"
  return `a ${p}`
}

// Chloe, 12 Dec 2026: other suppliers "in red or green based on who is more or less".
const CHEAPER = "#1f7a4d"
const DEARER = "#b3261e"

function perWords(unit: string): string {
  const u = unit.trim().toLowerCase()
  if (u === "kg") return "a kg"
  if (u === "l" || u === "lt" || u === "litre") return "a litre"
  if (u === "ea" || u === "each") return "each"
  return `a ${u}`
}

function money(n: number): string {
  return n < 1 ? `$${n.toFixed(3)}` : `$${n.toFixed(2)}`
}

/**
 * The same product at other suppliers: green when cheaper than ours, red
 * when dearer, plain when the same or when the two cannot be compared (an
 * egg box whose size the invoice does not give).
 */
function OtherPrices({ row }: { row: DeptFormRow }) {
  const compared = row.others.some((o) => o.pct != null)
  return (
    <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[13px] leading-snug tabular-nums">
      {compared && row.perUnit ? (
        <span className="text-[var(--tk-ink-soft)]">
          Ours {money(row.perUnit.price)} {perWords(row.perUnit.unit)}
        </span>
      ) : null}
      {row.others.map((o) => {
        const color = o.pct == null ? "var(--tk-ink-soft)" : o.pct <= -0.5 ? CHEAPER : o.pct >= 0.5 ? DEARER : "var(--tk-charcoal)"
        return (
          <span
            key={o.supplier}
            className="font-semibold"
            style={{ color }}
            title={`${o.name}. ${o.invoiced ? "Their latest invoice to us" : "Their quote"}${o.pct != null && Math.abs(o.pct) >= 0.5 ? `, ${Math.abs(o.pct)}% ${o.pct < 0 ? "cheaper" : "dearer"} than ours` : ""}.`}
          >
            {o.supplier} {money(o.price)} {o.per}
          </span>
        )
      })}
    </div>
  )
}

function shortDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "UTC" })
}

/**
 * Under the item: the usual for the day this order lands and a one-tap
 * "add the suggestion", then any flags. Amounts only, never dollars.
 */
function UsualLine({
  row,
  qty,
  dayLabel,
  canAdd,
  onAdd,
}: {
  row: DeptFormRow
  qty: number
  dayLabel: string | null
  canAdd: boolean
  onAdd: (n: number) => void
}) {
  const unit = row.priceSource === "INVOICE" && /^(kg|L)$/i.test(row.packSize ?? "") ? ` ${row.packSize}` : ""
  const day = dayLabel
  const above = aboveUsual(qty, { usual: row.usual, suggested: row.suggested, weekly: row.weekly })
  const usualText =
    row.usual != null
      ? `Usual for ${day ?? "the next delivery"} is about ${fmtQty(Math.round(row.usual * 10) / 10)}${unit}`
      : row.weekly != null
        ? `Usually about ${fmtQty(Math.round(row.weekly * 10) / 10)}${unit} a week`
        : null
  if (!usualText && row.flags.length === 0) return null
  return (
    <div className="mt-1 space-y-1 text-[13px] leading-snug">
      {usualText ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[var(--tk-ink-soft)]">
          <span>{usualText}</span>
          {canAdd && qty === 0 && row.suggested != null ? (
            <button
              onClick={() => onAdd(row.suggested as number)}
              className="rounded-full border border-[var(--tk-line)] bg-white px-2.5 py-0.5 text-[12px] font-semibold text-[var(--tk-charcoal)]"
            >
              Add {fmtQty(row.suggested)}
            </button>
          ) : null}
        </div>
      ) : null}
      {above ? (
        <div className="font-medium" style={{ color: "#8a6d1f" }}>
          {fmtQty(qty)}{unit} is well above the usual {fmtQty(Math.round(above.base * 10) / 10)}
          {above.per === "week" ? " a week" : ""}. Check before it goes.
        </div>
      ) : null}
      {row.flags.map((f) => (
        <div key={f} className="font-medium" style={{ color: "#8a6d1f" }}>
          {f}
        </div>
      ))}
    </div>
  )
}

function TrialStrip() {
  return (
    <div className="flex items-start gap-3 rounded-[16px] px-5 py-4 text-[15px] font-semibold leading-snug" style={{ background: "var(--tk-gold-soft)", color: "#8a6d1f" }}>
      <FlaskConical className="mt-0.5 h-5 w-5 shrink-0" />
      <span>Trial run. No supplier is emailed. Place every order the usual way.</span>
    </div>
  )
}

function ErrorStrip({ message }: { message: string }) {
  return (
    <div
      className="flex items-center gap-3 rounded-[16px] px-5 py-4 text-[14px] font-medium"
      style={{ background: "var(--tk-gold-soft)", color: "#8a6d1f" }}
    >
      <AlertTriangle className="h-5 w-5 shrink-0" />
      {message}
    </div>
  )
}
