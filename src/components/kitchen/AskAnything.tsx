"use client"

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import {
  ANSWER_VENUES,
  checkAnswerInput,
  statusCounts,
  toCheck,
  type AnswerInput,
  type AskItem,
  type AskKbData,
  type AskStatus,
  type CheckFilter,
  type LeftOut,
} from "@/lib/ask/kb"
import { ALLERGY_REMINDER, SECRET_REMINDER, VENUES, ask, buildIndex, norm, reminders, stem, type VenueFilter } from "@/lib/ask/search"
import { confirmAskAnswer, restorePreviousAskAnswers, saveAskAnswer, uploadAskAnswers } from "@/lib/actions/ask"

/**
 * Ask me anything (Georgia, Nov 2026). Her standalone page, kept as it was:
 * search, venue filter, Browse topics, Who to ask, the three status labels,
 * the allergy and passwords reminders. The answers arrive as a prop from the
 * gated page; nothing here is fetched from a public URL.
 *
 * Owners (Chloe, Shawna, the office login) can edit, confirm and add
 * answers right here since 4 Dec 2026, and work through the To check list.
 */

const STOP = "#9b2c2c"
const STOP_SOFT = "#fbe4e2"
const HOLD = "#8a5a12"
const HOLD_SOFT = "#fbefd9"
const VENUE_KEY = "tarte-ama-venue"

type Tab = "ask" | "topics" | "who" | "check"

const CHECK_FILTERS: [CheckFilter, string][] = [
  ["Needs owner check", "Needs owner check"],
  ["Draft", "Draft"],
  ["Verified", "Confirmed"],
  ["Hidden", "Hidden from staff"],
]

const btnPrimary = "min-h-[44px] rounded-lg px-4 text-[15px] font-semibold text-white disabled:opacity-60"
const btnPlain = "min-h-[44px] rounded-lg border border-[var(--tk-line)] bg-[var(--tk-card)] px-4 text-[15px] text-[var(--tk-charcoal)] disabled:opacity-60"

interface Editing {
  /** null = a new question */
  id: string | null
  draft: AnswerInput
  /** Where to go back to after Save or Cancel. */
  from: Tab
}

const draftOf = (it: AskItem): AnswerInput => ({
  q: it.q, a: it.a, kw: it.kw, who: it.who, st: it.st, venue: it.venue, cat: it.cat, open: it.open ?? "", staff: it.staff === true,
})

const LINK = /\b((?:kitchen|shifts)\.tarte\.com\.au[^\s,;)]*|tarte\.com\.au\/[^\s,;)]*)|\b([a-z]+@tarte\.com\.au)\b|\b([QM]\d{3})\b/g

const linkCls = "underline decoration-[var(--tk-gold)] underline-offset-2"

function Marked({ text, terms }: { text: string; terms: string[] }) {
  if (!terms.length) return <>{text}</>
  const out: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(/[A-Za-z][A-Za-z']+/g)) {
    const t = stem(norm(m[0]).trim())
    if (t.length > 2 && terms.includes(t)) {
      if (m.index > last) out.push(text.slice(last, m.index))
      out.push(
        <mark key={m.index} className="rounded-[3px] px-[1px]" style={{ background: "var(--tk-gold-soft)", color: "inherit" }}>
          {m[0]}
        </mark>
      )
      last = m.index + m[0].length
    }
  }
  out.push(text.slice(last))
  return <>{out}</>
}

function Rich({ text, terms, has, open }: { text: string; terms: string[]; has: (id: string) => boolean; open: (id: string) => void }) {
  const out: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(LINK)) {
    const [whole, url, email, id] = m
    if (id && !has(id)) continue
    if (m.index > last) out.push(<Marked key={`t${last}`} text={text.slice(last, m.index)} terms={terms} />)
    if (url) {
      const clean = url.replace(/[.]$/, "")
      out.push(
        <a key={m.index} href={`https://${clean}`} target="_blank" rel="noopener" className={linkCls}>{clean}</a>
      )
      if (clean.length < url.length) out.push(url.slice(clean.length))
    } else if (email) {
      out.push(<a key={m.index} href={`mailto:${email}`} className={linkCls}>{email}</a>)
    } else if (id) {
      out.push(
        <a key={m.index} href={`#${id}`} className={linkCls} onClick={(e) => { e.preventDefault(); open(id) }}>{id}</a>
      )
    }
    last = m.index + whole.length
  }
  out.push(<Marked key={`t${last}`} text={text.slice(last)} terms={terms} />)
  return <>{out}</>
}

export function AskAnything({
  kb: served,
  owner,
  editable = false,
  staffView = false,
  uploadedBy,
  uploadedAt,
  previousBuilt,
}: {
  kb: AskKbData | null
  owner: boolean
  /** The answers are the in-app rows, so owners can change them here. */
  editable?: boolean
  /**
   * The all-staff page (/kitchen/ask): read only, no Who to ask list, no
   * owner tools. The server has already left out anything staff may not see.
   */
  staffView?: boolean
  uploadedBy: string
  uploadedAt: string | null
  previousBuilt: string | null
}) {
  const canEdit = owner && editable && !staffView
  // Saved answers show at once, before the page has reloaded the list. A new
  // list from the server replaces them (they are keyed to the list they
  // were made on).
  const [saved, setSaved] = useState<{ on: AskKbData | null; items: Record<string, AskItem> }>({ on: served, items: {} })
  const kb = useMemo(() => {
    const patch = saved.on === served ? saved.items : {}
    if (!served || !Object.keys(patch).length) return served
    const known = new Set(served.items.map((it) => it.id))
    return {
      ...served,
      items: [...served.items.map((it) => patch[it.id] ?? it), ...Object.values(patch).filter((it) => !known.has(it.id))],
    }
  }, [served, saved])
  const keep = (it: AskItem) =>
    setSaved((p) => ({ on: served, items: { ...(p.on === served ? p.items : {}), [it.id]: it } }))
  const index = useMemo(() => (kb ? buildIndex(kb) : null), [kb])
  const [tab, setTab] = useState<Tab>("ask")
  const [raw, setRaw] = useState("")
  const [query, setQuery] = useState("")
  const [venue, setVenue] = useState<VenueFilter>("All")
  const [openId, setOpenId] = useState<string | null>(null)
  const [cat, setCat] = useState<string | null>(null)
  const [toast, setToast] = useState("")
  const [editing, setEditing] = useState<Editing | null>(null)
  const [checkSt, setCheckSt] = useState<CheckFilter>("Needs owner check")
  const [checkId, setCheckId] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const catRef = useRef<HTMLDivElement>(null)

  const has = useCallback((id: string) => !!index?.byId.has(id), [index])

  const setHash = (h: string) => {
    try {
      history.replaceState(null, "", h ? `#${h}` : location.pathname + location.search)
    } catch {}
  }

  const openItem = useCallback(
    (id: string, push = true) => {
      if (!index?.byId.has(id)) return
      setEditing(null)
      setTab("ask")
      setOpenId(id)
      if (push) setHash(id)
      window.scrollTo({ top: 0, behavior: "smooth" })
    },
    [index]
  )

  // Saved venue, and a link straight to one answer (#M088).
  useEffect(() => {
    try {
      const v = localStorage.getItem(VENUE_KEY) as VenueFilter | null
      if (v && (VENUES as readonly string[]).includes(v)) setVenue(v)
    } catch {}
    const fromHash = () => {
      const h = location.hash.slice(1)
      if (h) openItem(h, false)
    }
    fromHash()
    window.addEventListener("hashchange", fromHash)
    return () => window.removeEventListener("hashchange", fromHash)
  }, [openItem])

  // Same short pause as the original before a search runs.
  useEffect(() => {
    const t = setTimeout(() => setQuery(raw), 120)
    return () => clearTimeout(t)
  }, [raw])

  const result = useMemo(() => (index ? ask(index, query, venue) : null), [index, query, venue])
  const flags = reminders(openId ? "" : query)

  const cats = useMemo(() => {
    const m = new Map<string, AskItem[]>()
    for (const it of kb?.items ?? []) m.set(it.cat, [...(m.get(it.cat) ?? []), it])
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [kb])

  const say = (msg: string, ms = 1400) => {
    setToast(msg)
    setTimeout(() => setToast(""), ms)
  }

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      say("Answer copied")
    } catch {
      const ta = document.createElement("textarea")
      ta.value = text
      document.body.appendChild(ta)
      ta.select()
      try {
        document.execCommand("copy")
        say("Answer copied")
      } catch {
        say("Couldn't copy")
      }
      ta.remove()
    }
  }

  const person = (who: string): string | undefined => (kb && Object.hasOwn(kb.people, who) ? kb.people[who] : undefined)
  const nameOf = (who: string) => person(who) || who

  const checkList = useMemo(() => toCheck(kb?.items ?? [], checkSt), [kb, checkSt])

  const startEdit = (it: AskItem | null, from: Tab, fresh?: Partial<AnswerInput>) => {
    setEditing({
      id: it?.id ?? null,
      from,
      // New answers start managers only (Chloe, 4 Dec 2026).
      draft: it ? draftOf(it) : { q: "", a: "", kw: "", who: "", st: "Verified", venue: "Both", cat: "", open: "", staff: false, ...fresh },
    })
    window.scrollTo({ top: 0, behavior: "smooth" })
  }

  const afterSave = (it: AskItem, from: Tab) => {
    keep(it)
    setEditing(null)
    say("Saved")
    if (from === "check") {
      setTab("check")
      setCheckId(it.id)
    } else {
      setTab("ask")
      setOpenId(it.id)
      setHash(it.id)
    }
    window.scrollTo({ top: 0, behavior: "smooth" })
  }

  const markConfirmed = async (it: AskItem, from: Tab) => {
    if (confirming) return
    // The next one on the list, worked out before this one drops off it.
    const at = checkList.findIndex((x) => x.id === it.id)
    const next = from === "check" && at >= 0 ? (checkList[at + 1] ?? null) : null
    setConfirming(it.id)
    try {
      const res = await confirmAskAnswer(it.id)
      if (!res.ok) {
        say(res.error, 5000)
        return
      }
      keep(res.item)
      say("Confirmed")
      if (from === "check" && checkSt !== "Verified") {
        setCheckId(next?.id ?? null)
        window.scrollTo({ top: 0, behavior: "smooth" })
      }
    } catch {
      say("That didn't go through. Try again.", 4000)
    } finally {
      setConfirming(null)
    }
  }

  function OwnerButtons({ it, from }: { it: AskItem; from: Tab }) {
    if (!canEdit) return null
    return (
      <div className="mt-3 border-t border-[var(--tk-line)] pt-3">
        {it.open && it.st === "Needs owner check" ? (
          <p className="mb-3 rounded-[10px] border px-3 py-2 text-[14px]" style={{ background: HOLD_SOFT, color: HOLD, borderColor: HOLD }}>
            Still open (owners see this): {it.open}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {it.st !== "Verified" && (
            <button type="button" disabled={!!confirming} onClick={() => markConfirmed(it, from)} className={btnPrimary} style={{ background: "var(--tk-done)" }}>
              {confirming === it.id ? "Confirming…" : "Mark confirmed"}
            </button>
          )}
          <button type="button" onClick={() => startEdit(it, from)} className={btnPlain}>
            Edit
          </button>
        </div>
      </div>
    )
  }

  function StatusBox({ it }: { it: AskItem }) {
    if (it.st === "Verified") {
      return (
        <div className="mb-3 rounded-[10px] px-3 py-2 text-[14px]" style={{ background: "var(--tk-done-soft)", color: "var(--tk-done)" }}>
          ✓ Confirmed by {it.by || "management"}{it.rev ? ` · checked ${it.rev}` : ""}
        </div>
      )
    }
    if (it.open && it.st !== "Needs owner check" && !staffView) {
      return (
        <div className="mb-3 rounded-[10px] border px-3 py-2 text-[14px]" style={{ background: HOLD_SOFT, color: HOLD, borderColor: HOLD }}>
          ⚠ Known clash, waiting on Chloe or Shawna: {it.open} Check with {nameOf(it.who)} before quoting this to a customer.
        </div>
      )
    }
    if (it.st === "Needs owner check") {
      return (
        <div className="mb-3 rounded-[10px] border px-3 py-2 text-[14px]" style={{ background: HOLD_SOFT, color: HOLD, borderColor: HOLD }}>
          ⚠ This answer is incomplete or waiting on Chloe or Shawna. Use it as background only, and check with {nameOf(it.who)} before telling a customer.
        </div>
      )
    }
    return (
      <div className="mb-3 rounded-[10px] px-3 py-2 text-[14px]" style={{ background: "var(--tk-gold-soft)", color: HOLD }}>
        {staffView
          ? "Not yet confirmed by management. Fine to use, but double-check anything about money or rules with the manager on duty."
          : "Not yet confirmed by Chloe or Shawna. Fine to use, but double-check anything about money or rules."}
      </div>
    )
  }

  function Card({ it, terms, from = "ask" }: { it: AskItem; terms: string[]; from?: Tab }) {
    const name = person(it.who)
    const showRole = !!name && name.toLowerCase() !== it.who.toLowerCase()
    return (
      <article className="mb-3 rounded-[14px] border bg-[var(--tk-card)] p-[18px] shadow-sm" style={{ borderColor: "var(--tk-sage)" }}>
        <div className="mb-1.5 text-[11px] uppercase tracking-[0.08em] text-[var(--tk-ink-mute)]">Best answer</div>
        <h2 className="mb-2.5 text-[18px] font-semibold leading-snug text-[var(--tk-charcoal)]">
          <Marked text={it.q} terms={terms} />
        </h2>
        <StatusBox it={it} />
        <p className="mb-3.5 whitespace-pre-wrap text-[17px] leading-relaxed text-[var(--tk-ink)]">
          <Rich text={it.a} terms={terms} has={has} open={openItem} />
        </p>
        <div className="flex flex-wrap items-baseline gap-x-2 border-t border-[var(--tk-line)] pt-3 text-[15px] text-[var(--tk-ink-soft)]">
          <span>Still unsure? Ask</span>
          <span>
            <strong className="text-[var(--tk-charcoal)]">
              <Rich text={showRole ? (name as string) : it.who} terms={[]} has={has} open={openItem} />
            </strong>
            {showRole ? <span> ({it.who})</span> : null}
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {[it.cat, it.venue === "Both" ? "All venues" : it.venue, it.id].map((t) => (
            <span key={t} className="rounded-md bg-[var(--tk-bg)] px-2 py-0.5 text-[12px] text-[var(--tk-ink-mute)]">{t}</span>
          ))}
          {canEdit && it.staff !== true ? (
            <span className="rounded-md border px-2 py-0.5 text-[12px]" style={{ borderColor: HOLD, color: HOLD }}>Managers only</span>
          ) : null}
          <span className="flex-1" />
          <button type="button" onClick={() => copy(it.a)} className="min-h-[36px] rounded-lg border border-[var(--tk-line)] bg-[var(--tk-card)] px-3 text-[14px] text-[var(--tk-charcoal)]">
            Copy answer
          </button>
        </div>
        <OwnerButtons it={it} from={from} />
      </article>
    )
  }

  const Row = ({ it, onOpen }: { it: AskItem; onOpen?: () => void }) => (
    <button
      type="button"
      onClick={onOpen ?? (() => openItem(it.id))}
      className="mb-1.5 block w-full rounded-[10px] border border-[var(--tk-line)] bg-[var(--tk-card)] px-3.5 py-2.5 text-left text-[16px] text-[var(--tk-charcoal)]"
    >
      {it.q}
      <small className="mt-0.5 block text-[12px] text-[var(--tk-ink-mute)]">
        {it.cat} · {it.id}
        {it.st === "Needs owner check" ? " · waiting on owner" : ""}
        {canEdit && it.st === "Draft" ? " · draft" : ""}
      </small>
    </button>
  )

  const Banner = ({ title, children }: { title: string; children: ReactNode }) => (
    <div className="mt-4 rounded-xl border px-3.5 py-3 text-[15px] text-[var(--tk-ink)]" style={{ background: STOP_SOFT, borderColor: STOP }}>
      <b style={{ color: STOP }}>{title}</b> {children}
    </div>
  )

  const counts = statusCounts(kb?.items ?? [])
  const opened = openId && index ? index.byId.get(openId) : null

  return (
    <div className="mx-auto max-w-[760px] pb-10">
      {!kb ? (
        <div className="rounded-[14px] border border-[var(--tk-line)] bg-[var(--tk-card)] p-6 text-center text-[16px] text-[var(--tk-ink-soft)]">
          {staffView
            ? "Nothing here yet. Ask the manager on duty."
            : `No answers are loaded yet. ${owner ? "Use Update answers below to load data.js." : "Chloe or Shawna needs to load them on this page."}`}
        </div>
      ) : (
        <>
          <div className="mb-4 flex gap-1 overflow-x-auto border-b border-[var(--tk-line)] [scrollbar-width:none]" role="tablist">
            {([["ask", "Ask"], ["topics", "Browse topics"], ...(staffView ? [] : [["who", "Who to ask"]]), ...(canEdit ? [["check", `To check (${counts.draft + counts.hold})`]] : [])] as [Tab, string][]).map(([t, label]) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t && !editing}
                onClick={() => { setEditing(null); setTab(t); if (t === "check") setCheckId(null); if (t === "ask") setTimeout(() => inputRef.current?.focus(), 0) }}
                className="min-h-[44px] shrink-0 whitespace-nowrap border-b-2 px-3 text-[15px]"
                style={{
                  borderBottomColor: tab === t && !editing ? "var(--tk-gold)" : "transparent",
                  color: tab === t && !editing ? "var(--tk-charcoal)" : "var(--tk-ink-soft)",
                  fontWeight: tab === t && !editing ? 600 : 400,
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {editing && (
            <AnswerEditor
              key={editing.id ?? "new"}
              editing={editing}
              whoOptions={[...new Set([...kb.items.map((it) => it.who), ...Object.keys(kb.people)])].filter(Boolean).sort()}
              catOptions={cats.map(([c]) => c)}
              onCancel={() => { setTab(editing.from); setEditing(null) }}
              onSaved={(it) => afterSave(it, editing.from)}
            />
          )}

          {!editing && tab === "ask" && (
            <section>
              <div className="relative">
                <input
                  ref={inputRef}
                  type="search"
                  autoComplete="off"
                  autoFocus
                  value={raw}
                  onChange={(e) => { setRaw(e.target.value); setOpenId(null); setHash("") }}
                  placeholder="Type a question, e.g. can people bring their dog?"
                  aria-label="Ask a question"
                  className="w-full rounded-xl border border-[var(--tk-line)] bg-[var(--tk-card)] py-[15px] pl-4 pr-11 text-[18px] text-[var(--tk-charcoal)] shadow-sm outline-none focus:border-[var(--tk-sage)] focus:ring-[3px] focus:ring-[var(--tk-sage-soft)]"
                />
                {raw ? (
                  <button
                    type="button"
                    aria-label="Clear"
                    onClick={() => { setRaw(""); setQuery(""); setOpenId(null); setHash(""); inputRef.current?.focus() }}
                    className="absolute right-1 top-1/2 -translate-y-1/2 px-3 py-1 text-[22px] text-[var(--tk-ink-mute)]"
                  >
                    ×
                  </button>
                ) : null}
              </div>
              <p className="mx-0.5 mt-2 text-[13px] text-[var(--tk-ink-mute)]">Paste a line from an email, or type it how the customer asked it.</p>
              <div className="mb-1 mt-3.5 flex flex-wrap gap-1.5" aria-label="Venue">
                {VENUES.map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={v === venue}
                    onClick={() => {
                      setVenue(v)
                      try { localStorage.setItem(VENUE_KEY, v) } catch {}
                    }}
                    className="min-h-[36px] rounded-full border px-3 text-[14px]"
                    style={
                      v === venue
                        ? { background: "var(--tk-sage-soft)", borderColor: "var(--tk-sage)", color: "var(--tk-charcoal)", fontWeight: 600 }
                        : { background: "var(--tk-card)", borderColor: "var(--tk-line)", color: "var(--tk-ink-soft)" }
                    }
                  >
                    {v === "All" ? "All venues" : v}
                  </button>
                ))}
              </div>

              {flags.allergy && <Banner title="Allergies:">{ALLERGY_REMINDER}</Banner>}
              {flags.secret && <Banner title="Passwords and codes">{SECRET_REMINDER}</Banner>}

              <div className="mt-[18px]">
                {opened ? (
                  <Card it={opened} terms={[]} />
                ) : !result || result.kind === "empty" ? (
                  <div className="px-2 py-7 text-center text-[16px] text-[var(--tk-ink-soft)]">
                    Ask about hours, bookings, functions, allergies, the till, rosters, pay, repairs… or{" "}
                    <button type="button" className={linkCls} onClick={() => setTab("topics")}>browse by topic</button>.
                  </div>
                ) : result.kind === "none" ? (
                  <>
                    <article className="mb-3 rounded-[14px] border bg-[var(--tk-card)] p-[18px] shadow-sm" style={{ borderColor: "var(--tk-sage)" }}>
                      <div className="mb-1.5 text-[11px] uppercase tracking-[0.08em] text-[var(--tk-ink-mute)]">No clear answer</div>
                      <h2 className="mb-2.5 text-[18px] font-semibold leading-snug text-[var(--tk-charcoal)]">I couldn&apos;t find a definite answer to that.</h2>
                      {staffView ? (
                        <p className="text-[17px] leading-relaxed text-[var(--tk-ink)]">
                          Ask the <strong>manager on duty</strong>. If it&apos;s a customer asking, tell them you&apos;re checking and will get back to them today.
                        </p>
                      ) : (
                        <p className="text-[17px] leading-relaxed text-[var(--tk-ink)]">
                          Ask <strong>{nameOf(result.who)}</strong>
                          {nameOf(result.who).toLowerCase() !== result.who.toLowerCase() ? ` (${result.who})` : ""}. If it&apos;s a customer email, reply that you&apos;re checking and will get back to them today. Then let Shawna know the question so it can be added here.
                        </p>
                      )}
                      {canEdit && (
                        <div className="mt-3 border-t border-[var(--tk-line)] pt-3">
                          <button
                            type="button"
                            onClick={() =>
                              startEdit(null, "ask", {
                                q: raw.trim().slice(0, 600),
                                who: result.who,
                                venue: (ANSWER_VENUES as readonly string[]).includes(venue) ? venue : "Both",
                              })
                            }
                            className={btnPrimary}
                            style={{ background: "var(--tk-charcoal)" }}
                          >
                            Add a question
                          </button>
                        </div>
                      )}
                    </article>
                    {result.maybe.length > 0 && (
                      <div>
                        <h3 className="mx-0.5 mb-2 mt-5 text-[13px] font-semibold text-[var(--tk-ink-soft)]">These might help</h3>
                        {result.maybe.map((it) => <Row key={it.id} it={it} />)}
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <Card it={result.best} terms={result.terms} />
                    {result.related.length > 0 && (
                      <div>
                        <h3 className="mx-0.5 mb-2 mt-5 text-[13px] font-semibold text-[var(--tk-ink-soft)]">Related answers</h3>
                        {result.related.map((it) => <Row key={it.id} it={it} />)}
                      </div>
                    )}
                  </>
                )}
              </div>
            </section>
          )}

          {!editing && tab === "topics" && (
            <section>
              <div className="mt-2 grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))" }}>
                {cats.map(([c, items]) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => { setCat(c); setTimeout(() => catRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0) }}
                    className="min-h-[44px] rounded-[10px] border bg-[var(--tk-card)] px-3 py-2.5 text-left text-[15px] text-[var(--tk-charcoal)]"
                    style={{ borderColor: cat === c ? "var(--tk-sage)" : "var(--tk-line)" }}
                  >
                    {c}
                    <small className="ml-1 text-[var(--tk-ink-mute)]">{items.length}</small>
                  </button>
                ))}
              </div>
              <div ref={catRef}>
                {cat && (
                  <>
                    <div className="mx-0.5 mb-1.5 mt-6 text-[13px] font-semibold text-[var(--tk-ink-soft)]">{cat}</div>
                    {(cats.find(([c]) => c === cat)?.[1] ?? []).map((it) => <Row key={it.id} it={it} />)}
                  </>
                )}
              </div>
            </section>
          )}

          {!editing && tab === "check" && canEdit && (
            <section>
              <div className="mb-3 flex flex-wrap gap-1.5" aria-label="Status">
                {CHECK_FILTERS.map(([st, label]) => {
                  const n =
                    st === "Verified" ? counts.verified : st === "Draft" ? counts.draft : st === "Hidden" ? toCheck(kb.items, "Hidden").length : counts.hold
                  return (
                    <button
                      key={st}
                      type="button"
                      aria-pressed={st === checkSt}
                      onClick={() => { setCheckSt(st); setCheckId(null) }}
                      className="min-h-[40px] rounded-full border px-3 text-[14px]"
                      style={
                        st === checkSt
                          ? { background: "var(--tk-sage-soft)", borderColor: "var(--tk-sage)", color: "var(--tk-charcoal)", fontWeight: 600 }
                          : { background: "var(--tk-card)", borderColor: "var(--tk-line)", color: "var(--tk-ink-soft)" }
                      }
                    >
                      {label} ({n})
                    </button>
                  )
                })}
              </div>
              {(() => {
                const cur = checkId ? kb.items.find((x) => x.id === checkId) : undefined
                if (cur) {
                  const at = checkList.findIndex((x) => x.id === cur.id)
                  const next = at >= 0 ? checkList[at + 1] : checkList[0]
                  return (
                    <>
                      <div className="mb-2 flex flex-wrap items-center gap-2 text-[14px] text-[var(--tk-ink-soft)]">
                        <button type="button" onClick={() => setCheckId(null)} className={linkCls}>Back to the list</button>
                        <span className="flex-1" />
                        {at >= 0 ? <span>{at + 1} of {checkList.length}</span> : null}
                        {next && next.id !== cur.id ? (
                          <button type="button" onClick={() => { setCheckId(next.id); window.scrollTo({ top: 0, behavior: "smooth" }) }} className={btnPlain}>
                            Skip to next
                          </button>
                        ) : null}
                      </div>
                      <Card it={cur} terms={[]} from="check" />
                    </>
                  )
                }
                if (!checkList.length) {
                  return <p className="px-2 py-7 text-center text-[16px] text-[var(--tk-ink-soft)]">Nothing left here.</p>
                }
                return (
                  <>
                    <p className="mx-0.5 mb-3 text-[14px] text-[var(--tk-ink-soft)]">
                      {checkSt === "Hidden"
                        ? "Managers only: staff never see these on their Ask me anything. Tap one, then Edit and switch on Staff can see this if everyone may know it."
                        : checkSt === "Verified"
                        ? "Answers already confirmed. Tap one to read or change it."
                        : "Tap one to read it, then Mark confirmed if it is right, or Edit to fix it first. The next one opens by itself."}
                    </p>
                    {checkList.map((it) => (
                      <Row key={it.id} it={it} onOpen={() => { setCheckId(it.id); window.scrollTo({ top: 0, behavior: "smooth" }) }} />
                    ))}
                  </>
                )
              })()}
            </section>
          )}

          {!editing && tab === "who" && !staffView && (
            <section>
              <div className="mx-0.5 mb-1.5 mt-2 text-[13px] font-semibold text-[var(--tk-ink-soft)]">People and inboxes</div>
              {kb.contacts.map((c, i) => (
                <div key={i} className="mb-2 rounded-[10px] border border-[var(--tk-line)] bg-[var(--tk-card)] px-3.5 py-3">
                  <div className="text-[12px] uppercase tracking-[0.06em] text-[var(--tk-ink-mute)]">{c.role}</div>
                  <b className="block text-[16px] text-[var(--tk-charcoal)]"><Rich text={c.name} terms={[]} has={has} open={openItem} /></b>
                  {c.reach ? <p className="mt-1 text-[15px] text-[var(--tk-ink-soft)]"><Rich text={c.reach} terms={[]} has={has} open={openItem} /></p> : null}
                  {c.when ? <p className="mt-1 text-[15px] text-[var(--tk-ink-soft)]">{c.when}</p> : null}
                </div>
              ))}
            </section>
          )}

          <div className="mt-9 border-t border-[var(--tk-line)] pt-3.5 text-[13px] text-[var(--tk-ink-mute)]">
            {staffView
              ? `${kb.items.length} answers, updated ${kb.built}. ${counts.verified} confirmed by management, ${counts.draft} not yet confirmed. Never put passwords, codes, bank details or customer details in here.`
              : `${kb.items.length} answers from the Functions and Manager knowledge bases, updated ${kb.built}. ${counts.verified} confirmed by management, ${counts.draft} not yet confirmed, ${counts.hold} waiting on Chloe or Shawna. Never put passwords, codes, bank details or customer details in here.`}
          </div>
        </>
      )}

      {owner && (
        <OwnerUpdate
          hasData={!!kb}
          editable={canEdit}
          onAdd={() => { setTab("ask"); startEdit(null, "ask") }}
          uploadedBy={uploadedBy}
          uploadedAt={uploadedAt}
          previousBuilt={previousBuilt}
        />
      )}

      <div
        className="pointer-events-none fixed bottom-6 left-1/2 w-max max-w-[90vw] -translate-x-1/2 rounded-lg px-3.5 py-2 text-center text-[14px] transition-opacity"
        style={{ background: "var(--tk-charcoal)", color: "#fff", opacity: toast ? 1 : 0 }}
        aria-live="polite"
      >
        {toast}
      </div>
    </div>
  )
}

function OwnerUpdate({
  hasData,
  editable,
  onAdd,
  uploadedBy,
  uploadedAt,
  previousBuilt,
}: {
  hasData: boolean
  editable: boolean
  onAdd: () => void
  uploadedBy: string
  uploadedAt: string | null
  previousBuilt: string | null
}) {
  const router = useRouter()
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [leftOut, setLeftOut] = useState<LeftOut[]>([])

  const onFile = async (file: File | undefined) => {
    if (!file) return
    if (editable && !window.confirm("Replace every answer with this file? Changes made on this page are saved as a copy first, and Go back puts them back.")) {
      if (fileRef.current) fileRef.current.value = ""
      return
    }
    setBusy(true)
    setMsg(null)
    setLeftOut([])
    try {
      const res = await uploadAskAnswers(await file.text())
      if (res.ok) {
        setMsg({ ok: true, text: `Loaded ${res.count} answers.` })
        setLeftOut(res.leftOut)
        router.refresh()
      } else {
        setMsg({ ok: false, text: `${res.error} Nothing was changed.` })
      }
    } catch {
      setMsg({ ok: false, text: "That didn't go through. Nothing was changed." })
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  const goBack = async () => {
    const lose = editable ? " Changes made on this page since then are saved as a copy first, so this can be undone." : ""
    if (!window.confirm(`Go back to the answers as they were before the last upload or go back (${previousBuilt})?${lose}`)) return
    setBusy(true)
    setMsg(null)
    setLeftOut([])
    try {
      const res = await restorePreviousAskAnswers()
      setMsg(res.ok ? { ok: true, text: "Back on the earlier copy." } : { ok: false, text: res.error ?? "That didn't go through." })
      if (res.ok) router.refresh()
    } catch {
      setMsg({ ok: false, text: "That didn't go through. Nothing was changed." })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-6 rounded-[14px] border border-[var(--tk-line)] bg-[var(--tk-card)] p-4">
      {editable && (
        <div className="mb-4 border-b border-[var(--tk-line)] pb-4">
          <div className="text-[15px] font-semibold text-[var(--tk-charcoal)]">Answers (owners only)</div>
          <p className="mt-1 text-[14px] text-[var(--tk-ink-soft)]">
            Fix or confirm an answer from its card, or work through the To check tab. Every save is checked for passwords, codes, bank details, pay rates and mobile numbers, and the old wording is kept.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={onAdd} className={btnPrimary} style={{ background: "var(--tk-charcoal)" }}>
              Add a question
            </button>
            <a href="/kitchen/managers/ask/export" download className={`${btnPlain} inline-flex items-center`}>
              Export to Excel
            </a>
          </div>
        </div>
      )}
      <div className="text-[15px] font-semibold text-[var(--tk-charcoal)]">{editable ? "Backup: load a data.js file" : "Update answers (owners only)"}</div>
      <p className="mt-1 text-[14px] text-[var(--tk-ink-soft)]">
        {editable
          ? "Only if the page ever needs a whole set put back. A data.js replaces every answer, including changes made here; the answers as they were are saved as a copy first."
          : "Choose the data.js that build.py made from the two spreadsheets. It is checked first, and the copy before it is kept."}
        {hasData && uploadedAt
          ? ` Last loaded ${new Date(uploadedAt).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })}${uploadedBy ? ` by ${uploadedBy}` : ""}.`
          : ""}
      </p>
      <input ref={fileRef} type="file" accept=".js,.json,.txt,text/javascript,application/json" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => fileRef.current?.click()}
          className="min-h-[44px] rounded-lg px-4 text-[15px] font-semibold text-white disabled:opacity-60"
          style={{ background: "var(--tk-charcoal)" }}
        >
          {busy ? "Working…" : "Update answers"}
        </button>
        {previousBuilt && (
          <button type="button" disabled={busy} onClick={goBack} className="min-h-[44px] rounded-lg border border-[var(--tk-line)] px-4 text-[15px] text-[var(--tk-charcoal)] disabled:opacity-60">
            Go back to the earlier copy
          </button>
        )}
      </div>
      {msg && (
        <p className="mt-3 text-[15px]" style={{ color: msg.ok ? "var(--tk-done)" : STOP }}>{msg.text}</p>
      )}
      {leftOut.length > 0 && (
        <div className="mt-2 rounded-[10px] border px-3 py-2 text-[14px]" style={{ background: HOLD_SOFT, color: HOLD, borderColor: HOLD }}>
          Left out, because passwords, codes, bank details, pay rates and personal numbers are never kept here:
          <ul className="mt-1 list-disc pl-5">
            {leftOut.map((l) => <li key={l.where}>{l.where}: {l.why}</li>)}
          </ul>
          Fix those rows in the spreadsheet, run build.py and upload again.
        </div>
      )}
    </div>
  )
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="mb-3.5 block">
      <span className="block text-[14px] font-semibold text-[var(--tk-charcoal)]">{label}</span>
      {hint ? <span className="block text-[13px] text-[var(--tk-ink-mute)]">{hint}</span> : null}
      <span className="mt-1 block">{children}</span>
    </label>
  )
}

// 16px and up so a phone does not zoom in when a box is tapped.
const inputCls =
  "w-full rounded-lg border border-[var(--tk-line)] bg-[var(--tk-card)] px-3 py-2.5 text-[16px] text-[var(--tk-charcoal)] outline-none focus:border-[var(--tk-sage)] focus:ring-[3px] focus:ring-[var(--tk-sage-soft)]"

const STATUS_CHOICES: [AskStatus, string][] = [["Verified", "Confirmed"], ["Draft", "Draft"], ["Needs owner check", "Needs owner check"]]

function AnswerEditor({
  editing,
  whoOptions,
  catOptions,
  onCancel,
  onSaved,
}: {
  editing: Editing
  whoOptions: string[]
  catOptions: string[]
  onCancel: () => void
  onSaved: (it: AskItem) => void
}) {
  const [d, setD] = useState<AnswerInput>(editing.draft)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState("")
  const set = (k: keyof AnswerInput) => (e: { target: { value: string } }) => setD((p) => ({ ...p, [k]: e.target.value }))

  const save = async () => {
    setErr("")
    const pre = checkAnswerInput(d)
    if (!pre.ok) {
      setErr(pre.error)
      return
    }
    setBusy(true)
    try {
      const res = await saveAskAnswer(editing.id, pre.value)
      if (res.ok) onSaved(res.item)
      else setErr(res.error)
    } catch {
      setErr("That didn't go through. Nothing was saved.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="rounded-[14px] border bg-[var(--tk-card)] p-[18px] shadow-sm" style={{ borderColor: "var(--tk-sage)" }}>
      <div className="mb-3 text-[11px] uppercase tracking-[0.08em] text-[var(--tk-ink-mute)]">
        {editing.id ? `Edit ${editing.id}` : "Add a question"}
      </div>
      <Field label="Question" hint="How a customer or the team would ask it.">
        <textarea value={d.q} onChange={set("q")} rows={2} maxLength={600} className={inputCls} />
      </Field>
      <Field label="Answer" hint={editing.id ? undefined : "Not sure yet? Write what to tell people for now and set it to Needs owner check."}>
        <textarea value={d.a} onChange={set("a")} rows={8} maxLength={6000} className={`${inputCls} resize-y leading-relaxed`} />
      </Field>
      <Field label="Who to ask">
        <input value={d.who} onChange={set("who")} list="ask-who" maxLength={120} className={inputCls} autoComplete="off" />
        <datalist id="ask-who">{whoOptions.map((w) => <option key={w} value={w} />)}</datalist>
      </Field>
      <div className="mb-3.5">
        <span className="block text-[14px] font-semibold text-[var(--tk-charcoal)]">Status</span>
        <span className="block text-[13px] text-[var(--tk-ink-mute)]">Confirmed puts your name and today&apos;s date on it.</span>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {STATUS_CHOICES.map(([st, label]) => (
            <button
              key={st}
              type="button"
              aria-pressed={d.st === st}
              onClick={() => setD((p) => ({ ...p, st }))}
              className="min-h-[40px] rounded-full border px-3 text-[15px]"
              style={
                d.st === st
                  ? { background: "var(--tk-sage-soft)", borderColor: "var(--tk-sage)", color: "var(--tk-charcoal)", fontWeight: 600 }
                  : { background: "var(--tk-card)", borderColor: "var(--tk-line)", color: "var(--tk-ink-soft)" }
              }
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <label className="mb-3.5 flex min-h-[44px] cursor-pointer items-start gap-3 rounded-[10px] border border-[var(--tk-line)] px-3 py-2.5">
        <input
          type="checkbox"
          checked={d.staff}
          onChange={(e) => setD((p) => ({ ...p, staff: e.target.checked }))}
          className="mt-1 h-5 w-5 shrink-0 accent-[var(--tk-charcoal)]"
        />
        <span>
          <span className="block text-[15px] font-semibold text-[var(--tk-charcoal)]">Staff can see this</span>
          <span className="block text-[13px] text-[var(--tk-ink-mute)]">
            Off: managers only. On: everyone on Staff tools can find it, except while it needs an owner check or has a still open note.
          </span>
        </span>
      </label>
      <div className="grid gap-x-3 sm:grid-cols-2">
        <Field label="Venue">
          <select value={d.venue} onChange={set("venue")} className={inputCls}>
            {!(ANSWER_VENUES as readonly string[]).includes(d.venue) && <option value={d.venue}>{d.venue || "Pick a venue"}</option>}
            {ANSWER_VENUES.map((v) => <option key={v} value={v}>{v === "Both" ? "Both venues" : v}</option>)}
          </select>
        </Field>
        <Field label="Topic">
          <input value={d.cat} onChange={set("cat")} list="ask-cat" maxLength={120} placeholder="General" className={inputCls} autoComplete="off" />
          <datalist id="ask-cat">{catOptions.map((c) => <option key={c} value={c} />)}</datalist>
        </Field>
      </div>
      <Field label="Still open (optional)" hint="A clash or question waiting on Chloe or Shawna. Shows in amber above the answer.">
        <textarea value={d.open} onChange={set("open")} rows={2} maxLength={2000} className={inputCls} />
      </Field>
      <Field label="Search words (optional)" hint="Other words people might type, so it is found.">
        <input value={d.kw} onChange={set("kw")} maxLength={2000} className={inputCls} autoComplete="off" />
      </Field>
      {err && (
        <p className="mb-3 rounded-[10px] border px-3 py-2 text-[15px]" style={{ background: STOP_SOFT, borderColor: STOP, color: STOP }}>{err}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={save} className={btnPrimary} style={{ background: "var(--tk-charcoal)" }}>
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" disabled={busy} onClick={onCancel} className={btnPlain}>
          Cancel
        </button>
      </div>
    </section>
  )
}
