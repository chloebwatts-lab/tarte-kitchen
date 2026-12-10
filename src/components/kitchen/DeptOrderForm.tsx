"use client"

import { useMemo, useRef, useState } from "react"
import {
  AlertTriangle,
  Check,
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
  const supplierIdByName = useMemo(() => {
    const m = new Map<string, string>()
    for (const r of initialForm.rows) m.set(r.supplierName, r.supplierId)
    return m
  }, [initialForm.rows])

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

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows.filter((r) => {
      if (onlyAdded && !(r.quantity ?? 0)) return false
      if (!q) return true
      return (
        r.name.toLowerCase().includes(q) ||
        r.supplierName.toLowerCase().includes(q) ||
        (r.category ?? "").toLowerCase().includes(q)
      )
    })
  }, [rows, query, onlyAdded])

  // Supplier first: it's how the order actually goes out, and it stops the
  // same item from two suppliers sitting side by side looking like a dupe.
  const groups = useMemo(() => {
    const map = new Map<string, DeptFormRow[]>()
    for (const r of visible) {
      const arr = map.get(r.supplierName) ?? []
      arr.push(r)
      map.set(r.supplierName, arr)
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [visible])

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

      {/* Search + filter */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--tk-ink-mute)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search this section's items"
            className="w-full rounded-full border border-[var(--tk-line)] bg-white py-2.5 pl-10 pr-9 text-[15px] outline-none focus:border-[var(--tk-charcoal)]"
          />
          {query && (
            <button
              onClick={() => setQuery("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--tk-ink-mute)]"
              aria-label="Clear search"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <button
          onClick={() => setOnlyAdded((v) => !v)}
          className="shrink-0 rounded-full border px-4 py-2.5 text-[14px] font-medium"
          style={
            onlyAdded
              ? { background: "var(--tk-charcoal)", color: "white", borderColor: "var(--tk-charcoal)" }
              : { background: "white", color: "var(--tk-charcoal)", borderColor: "var(--tk-line)" }
          }
        >
          On my order ({added.length})
        </button>
      </div>

      {groups.length === 0 && (
        <div className="rounded-[18px] border border-[var(--tk-line)] bg-white px-5 py-10 text-center text-[15px] text-[var(--tk-ink-soft)]">
          {onlyAdded
            ? "Nothing on your order yet."
            : "Nothing matches that search."}
        </div>
      )}

      {groups.map(([supplierName, supplierRows]) => {
        const supplierId = supplierIdByName.get(supplierName) ?? ""
        const info = suppliers[supplierId]
        // A supplier the app emails itself: its own cut-off is the one date on show.
        const deadline = deadlines[supplierId] ?? null
        const lands = !deadline && info?.delivery ? `Lands ${info.delivery.nextWeek && info.delivery.label !== "tomorrow" ? `next ${info.delivery.label}` : info.delivery.label}` : ""
        const groupTotal = supplierRows.reduce((s, r) => s + (r.quantity ?? 0) * r.packPrice, 0)
        return (
        <div key={supplierName} className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-1">
            <div className="tk-caps" style={{ color: "var(--tk-ink-mute)" }}>
              {supplierName}
            </div>
            <div className="text-[12px] text-[var(--tk-ink-soft)] tabular-nums">
              {lands}
              {showPrices && info?.weekToDate != null
                ? `${lands ? " · " : ""}$${Math.round(info.weekToDate).toLocaleString("en-AU")} this week so far`
                : ""}
              {showPrices && groupTotal > 0 ? ` · this order $${groupTotal.toFixed(2)}` : ""}
            </div>
            {deadline ? (
              <div
                className="basis-full rounded-[10px] px-3 py-1.5 text-[14px] font-semibold leading-snug"
                style={deadline.tone === "bad" ? { background: "#fbe9e7", color: "#b3261e" } : { background: "var(--tk-bg)", color: "var(--tk-charcoal)" }}
              >
                {deadline.text}
              </div>
            ) : null}
          </div>
          <div className="overflow-hidden rounded-[18px] border border-[var(--tk-line)] bg-white">
            <div className="flex items-center gap-3 border-b border-[var(--tk-line)] bg-[var(--tk-bg)] px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--tk-ink-mute)]">
              <div className="min-w-0 flex-1">Item</div>
              <div className="w-16 shrink-0 text-center">Par</div>
              <div className="w-[152px] shrink-0 text-center">Order</div>
            </div>
            {supplierRows.map((row) => {
              const qty = row.quantity ?? 0
              return (
                <div
                  key={row.approvedItemId}
                  className="border-b border-[var(--tk-line)] last:border-b-0"
                  style={qty > 0 ? { background: "var(--tk-sage-soft)" } : undefined}
                >
                  <div className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-[15px] font-medium leading-snug text-[var(--tk-charcoal)]">
                        {row.name}
                        {row.packSize ? (
                          <span className="ml-1.5 text-[13px] font-normal text-[var(--tk-ink-soft)]">
                            {row.packSize}
                          </span>
                        ) : null}
                      </div>
                      {showPrices ? (
                        <div className="mt-0.5 text-[13px] text-[var(--tk-ink-soft)] tabular-nums">
                          ${row.packPrice.toFixed(2)} {row.priceSource === "INVOICE" ? perPack(row.packSize) : "a pack"}
                          {row.priceSource === "INVOICE" && row.priceDate ? (
                            <span title="The last price we were charged, not a quote"> · invoice price {shortDate(row.priceDate)}</span>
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
            })}
          </div>
        </div>
        )
      })}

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
