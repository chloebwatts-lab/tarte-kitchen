"use client"

/**
 * Ask Claude + changes (Shawna, 3 Dec 2026), copied from Tarte Shifts'
 * Improve Shifts page. Chloe or Shawna asks Claude a question and gets a
 * live answer from the app's code and data (streamed from
 * /kitchen/managers/improve/ask), or asks for a change in plain words.
 * Claude's run every 15 minutes builds most changes and holds the few that
 * are Chloe's call; she says yes or no here. Everything stays on this page.
 */
import * as React from "react"
import { useRouter } from "next/navigation"
import {
  addNoteToKitchenRequest,
  askForKitchenChange,
  decideKitchenRequest,
  followUpKitchenRequest,
  reopenKitchenRequest,
  withdrawKitchenRequest,
  type KitchenRequestDto,
  type KitchenRequestFileDto,
  type RequestFileInput,
} from "@/lib/actions/kitchen-requests"
import { getClaudeThread, listClaudeThreads, type AskThreadSummary } from "@/lib/actions/claude-ask"
import { MAX_IMAGES, QUESTION_MAX, type AskDraft, type AskTurn } from "@/lib/claude-ask/rules"
import { IMPROVE_HREF, MAX_FILES_PER_REQUEST, MAX_FILE_BYTES, NOTE_MAX, SCREENS, TEXT_MAX, canAddNote, canDecide, canFollowUp, canWithdraw, statusLine } from "@/lib/kitchen-requests"

// ----------------------------------------------------------------------
// Small pieces
// ----------------------------------------------------------------------

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ")
const CARD = "rounded-[16px] border-[1.5px] border-[var(--tk-line)] bg-[var(--tk-card)] p-4 md:p-5"
const INPUT = "w-full rounded-[10px] border border-[var(--tk-line)] bg-[var(--tk-card)] px-3 py-2.5 text-[16px] leading-snug text-[var(--tk-charcoal)] outline-none focus:border-[var(--tk-sage)] focus:ring-[3px] focus:ring-[var(--tk-sage-soft)] disabled:opacity-60"
const EYEBROW = "mb-2 mt-8 text-[13px] font-semibold uppercase tracking-[0.08em] text-[var(--tk-ink-soft)]"

function Btn({ kind = "primary", className, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: "primary" | "secondary" | "text" }) {
  const base =
    kind === "primary"
      ? "min-h-[44px] rounded-[10px] bg-[var(--tk-charcoal)] px-4 text-[15px] font-semibold text-white"
      : kind === "secondary"
        ? "min-h-[40px] rounded-[10px] border border-[var(--tk-line)] bg-[var(--tk-card)] px-3 text-[14px] font-semibold text-[var(--tk-charcoal)]"
        : "min-h-[36px] px-1 text-[14px] font-semibold text-[var(--tk-ink-soft)] hover:text-[var(--tk-charcoal)]"
  return <button type="button" {...rest} className={cx(base, "transition active:scale-[0.99] disabled:opacity-50", className)} />
}

type Toast = { text: string; undo?: () => Promise<void> } | null

function useToast() {
  const [toast, setToast] = React.useState<Toast>(null)
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const show = React.useCallback((text: string, undo?: () => Promise<void>) => {
    if (timer.current) clearTimeout(timer.current)
    setToast({ text, undo })
    timer.current = setTimeout(() => setToast(null), undo ? 7000 : 3500)
  }, [])
  const node = toast ? (
    <div className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-[12px] bg-[var(--tk-charcoal)] px-4 py-2.5 text-[15px] text-white shadow-lg">
      <span>{toast.text}</span>
      {toast.undo && (
        <button
          type="button"
          className="font-semibold underline"
          onClick={async () => {
            const u = toast.undo
            setToast(null)
            try {
              await u?.()
            } catch {
              /* shown on refresh */
            }
          }}
        >
          Undo
        </button>
      )}
    </div>
  ) : null
  return { show, node }
}

function unwrap<T>(r: T | { __error: string }): T {
  if (r && typeof r === "object" && "__error" in r) throw new Error((r as { __error: string }).__error)
  return r as T
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name
const WHEN = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "Australia/Brisbane" })
const WHEN_TIME = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Australia/Brisbane" })
const when = (iso: string) => WHEN.format(new Date(iso))

// ----------------------------------------------------------------------
// A tiny, safe renderer: paragraphs, "- " bullets, numbered steps, **bold**.
// ----------------------------------------------------------------------

function inline(text: string, key: string): React.ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <strong key={`${key}-${i}`} className="font-semibold">{part.slice(2, -2)}</strong>
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) return <span key={`${key}-${i}`} className="rounded bg-[var(--tk-bg)] px-1 font-mono text-[13px]">{part.slice(1, -1)}</span>
    return part
  })
}

const BULLET = /^\s*[-*•]\s+/
const STEP = /^\s*\d+[.)]\s+/

function runsOf(lines: string[]): { kind: "p" | "ul" | "ol"; lines: string[] }[] {
  const runs: { kind: "p" | "ul" | "ol"; lines: string[] }[] = []
  for (const l of lines) {
    const kind = BULLET.test(l) ? "ul" : STEP.test(l) ? "ol" : "p"
    const last = runs[runs.length - 1]
    if (last && last.kind === kind) last.lines.push(l)
    else runs.push({ kind, lines: [l] })
  }
  return runs
}

function AnswerText({ text }: { text: string }) {
  const blocks = text.replace(/\r/g, "").split(/\n{2,}/).filter((b) => b.trim())
  return (
    <div className="space-y-2.5">
      {blocks.map((b, bi) => (
        <div key={bi} className="space-y-1.5">
          {runsOf(b.split("\n").filter((l) => l.trim())).map((run, ri) => {
            const key = `${bi}-${ri}`
            if (run.kind === "p")
              return (
                <p key={key} className="whitespace-pre-wrap">
                  {run.lines.map((l, li) => (
                    <React.Fragment key={li}>
                      {li > 0 && <br />}
                      {inline(l.replace(/^#+\s+/, ""), `${key}-${li}`)}
                    </React.Fragment>
                  ))}
                </p>
              )
            const Tag = run.kind
            return (
              <Tag key={key} className={cx("space-y-1 pl-5", run.kind === "ol" ? "list-decimal" : "list-disc")}>
                {run.lines.map((l, li) => <li key={li}>{inline(l.replace(BULLET, "").replace(STEP, ""), `${key}-${li}`)}</li>)}
              </Tag>
            )
          })}
        </div>
      ))}
    </div>
  )
}

// ----------------------------------------------------------------------
// Files: photos shrunk to a 1600px JPEG in the browser, PDFs as they are.
// ----------------------------------------------------------------------

const readAsDataUrl = (f: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(String(r.result))
    r.onerror = () => rej(new Error("Couldn't read that file"))
    r.readAsDataURL(f)
  })

async function shrinkImage(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement("canvas")
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL("image/jpeg", 0.85)
}

type Picked = RequestFileInput & { preview: string | null; bytes: number }

async function pickFile(file: File): Promise<Picked> {
  if (file.type === "application/pdf") {
    if (file.size > MAX_FILE_BYTES) throw new Error("That PDF is over 5 MB")
    return { dataUrl: await readAsDataUrl(file), name: file.name, preview: null, bytes: file.size }
  }
  if (!file.type.startsWith("image/")) throw new Error("Screenshots (PNG, JPG) or a PDF only")
  const dataUrl = await shrinkImage(file)
  return { dataUrl, name: file.name.replace(/\.[A-Za-z0-9]+$/, "") + ".jpg", preview: dataUrl, bytes: Math.floor((dataUrl.length * 3) / 4) }
}

const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

function AttachFiles({ picked, setPicked, already = 0, disabled, onError }: { picked: Picked[]; setPicked: (p: Picked[]) => void; already?: number; disabled?: boolean; onError: (m: string) => void }) {
  const inputRef = React.useRef<HTMLInputElement>(null)
  const room = MAX_FILES_PER_REQUEST - already - picked.length
  const add = async (list: FileList | null) => {
    if (!list) return
    const files = Array.from(list).slice(0, Math.max(0, room))
    if (files.length < list.length) onError(`Up to ${MAX_FILES_PER_REQUEST} on one request`)
    const next = [...picked]
    for (const f of files) {
      try {
        next.push(await pickFile(f))
      } catch (e) {
        onError(e instanceof Error ? e.message : "Couldn't add that file")
      }
    }
    setPicked(next)
  }
  return (
    <div>
      <input ref={inputRef} type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={(e) => { void add(e.target.files); e.target.value = "" }} />
      {picked.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {picked.map((f, i) => (
            <div key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-[10px] border border-[var(--tk-line)] bg-[var(--tk-bg)] py-1 pl-1 pr-2 text-[13px]">
              {f.preview ? <img src={f.preview} alt="" className="h-10 w-10 rounded-md object-cover" /> : <span className="flex h-10 w-10 items-center justify-center rounded-md bg-[var(--tk-card)] text-[11px] font-semibold text-[var(--tk-ink-soft)]">PDF</span>}
              <span className="max-w-[160px] truncate">{f.name}</span>
              <span className="text-[var(--tk-ink-mute)]">{kb(f.bytes)}</span>
              <button type="button" onClick={() => setPicked(picked.filter((_, j) => j !== i))} className="font-semibold text-[var(--tk-ink-soft)] hover:text-[var(--tk-charcoal)]">Remove</button>
            </div>
          ))}
        </div>
      )}
      <Btn kind="secondary" disabled={disabled || room <= 0} onClick={() => inputRef.current?.click()} className="mt-2">
        {picked.length ? "Attach another" : "Attach a screenshot or PDF"}
      </Btn>
    </div>
  )
}

function FileStrip({ files }: { files: KitchenRequestFileDto[] }) {
  if (!files.length) return null
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {files.map((f) => (
        <a key={f.id} href={f.url} target="_blank" rel="noreferrer" title={f.name} className="block w-24 overflow-hidden rounded-[10px] border border-[var(--tk-line)] bg-[var(--tk-bg)] text-center text-[11px] text-[var(--tk-ink-soft)]">
          {f.mimeType.startsWith("image/") ? <img src={f.url} alt={f.name} className="h-16 w-full object-cover" /> : <div className="flex h-16 items-center justify-center font-semibold">PDF</div>}
          <div className="truncate px-1 py-0.5">{f.name}</div>
        </a>
      ))}
    </div>
  )
}

// ----------------------------------------------------------------------
// Ask Claude
// ----------------------------------------------------------------------

type DraftState = AskDraft & { open: boolean; sending: boolean; sent: boolean }

function ScreenSelect({ value, onChange, placeholder }: { value: string | null; onChange: (v: string | null) => void; placeholder: string }) {
  return (
    <select value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} className={cx(INPUT, "self-start")}>
      <option value="">{placeholder}</option>
      {SCREENS.map((s) => (
        <option key={s} value={s}>{s}</option>
      ))}
    </select>
  )
}

function DraftCard({ draft, onChange, onSend, onClose, fromClaude }: { draft: DraftState; onChange: (d: DraftState) => void; onSend: () => void; onClose: () => void; fromClaude: boolean }) {
  if (draft.sent) return <div className="mt-3 rounded-[10px] px-3 py-2 text-[14px] font-semibold" style={{ background: "var(--tk-done-soft)", color: "var(--tk-done)" }}>Sent as a change. It is under In progress below.</div>
  if (!draft.open) return null
  return (
    <div className="mt-3 rounded-[12px] border border-l-4 border-[var(--tk-line)] bg-[var(--tk-bg)] p-3" style={{ borderLeftColor: "var(--tk-sage)" }}>
      <div className="text-[15px] font-semibold">{fromClaude ? "This needs a change to the app" : "Turn this into a change"}</div>
      <p className="mt-0.5 text-[13px] leading-snug text-[var(--tk-ink-soft)]">Check the words, then send. It goes to In progress below like any other change, and the builder reads this conversation with it.</p>
      <div className="mt-2.5 grid gap-2 md:grid-cols-[200px_1fr]">
        <ScreenSelect value={draft.screen} onChange={(screen) => onChange({ ...draft, screen })} placeholder="Which part (optional)" />
        <textarea value={draft.text} onChange={(e) => onChange({ ...draft, text: e.target.value })} maxLength={TEXT_MAX} rows={5} className={INPUT} />
      </div>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Btn kind="text" onClick={onClose}>Not now</Btn>
        <Btn disabled={draft.sending || draft.text.trim().length < 8} onClick={onSend}>{draft.sending ? "Sending..." : "Send to Claude as a change"}</Btn>
      </div>
    </div>
  )
}

interface LiveTurn {
  question: string
  images: number
  status: string
  answer: string
  draft: AskDraft | null
}

function AskClaude({ initialThreads, toast }: { initialThreads: AskThreadSummary[]; toast: (t: string) => void }) {
  const router = useRouter()
  const [threads, setThreads] = React.useState(initialThreads)
  const [threadId, setThreadId] = React.useState<string | null>(null)
  const [turns, setTurns] = React.useState<AskTurn[]>([])
  const [drafts, setDrafts] = React.useState<Record<number, DraftState>>({})
  const [live, setLive] = React.useState<LiveTurn | null>(null)
  const [question, setQuestion] = React.useState("")
  const [images, setImages] = React.useState<string[]>([])
  const [error, setError] = React.useState<string | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [showPast, setShowPast] = React.useState(false)
  const fileRef = React.useRef<HTMLInputElement>(null)
  const busy = !!live

  const refreshThreads = async () => {
    try {
      setThreads(await listClaudeThreads())
    } catch {
      /* the list is a convenience */
    }
  }

  const openThread = async (id: string) => {
    setLoading(true)
    setError(null)
    try {
      const t = unwrap(await getClaudeThread(id))
      setThreadId(t.id)
      setTurns(t.turns)
      const ds: Record<number, DraftState> = {}
      t.turns.forEach((turn, i) => {
        if (turn.draft) ds[i] = { ...turn.draft, open: false, sending: false, sent: false }
      })
      setDrafts(ds)
      setShowPast(false)
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't open that one")
    } finally {
      setLoading(false)
    }
  }

  const newQuestion = () => {
    setThreadId(null)
    setTurns([])
    setDrafts({})
    setLive(null)
    setError(null)
    setQuestion("")
    setImages([])
  }

  const addImages = async (list: FileList | null) => {
    if (!list) return
    const next = [...images]
    for (const f of Array.from(list).slice(0, MAX_IMAGES - images.length)) {
      try {
        if (!f.type.startsWith("image/")) throw new Error("Screenshots (PNG or JPG) only on a question")
        next.push(await shrinkImage(f))
      } catch (e) {
        toast(e instanceof Error ? e.message : "Couldn't add that screenshot")
      }
    }
    setImages(next)
  }

  // The conversation as it stands, for the stream handler (state updaters stay pure).
  const turnsRef = React.useRef<AskTurn[]>([])
  React.useEffect(() => {
    turnsRef.current = turns
  }, [turns])

  const ask = async () => {
    const q = question.trim()
    if (q.length < 3 || busy) return
    setError(null)
    const sentImages = images
    const cur: LiveTurn = { question: q, images: sentImages.length, status: "Thinking about it", answer: "", draft: null }
    const show = () => setLive({ ...cur })
    show()
    setQuestion("")
    setImages([])
    let finished = false
    const restore = (message: string) => {
      setError(message)
      setQuestion(q)
      setImages(sentImages)
      setLive(null)
    }
    try {
      const res = await fetch(`${IMPROVE_HREF}/ask`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ threadId, question: q, images: sentImages }) })
      if (!res.ok || !res.body || !(res.headers.get("content-type") ?? "").includes("text/event-stream")) {
        const j = (await res.json().catch(() => null)) as { error?: string } | null
        restore(j?.error ?? "Claude couldn't take that question. Reload the page and try again")
        return
      }
      const reader = res.body.getReader()
      const dec = new TextDecoder()
      let buf = ""
      const handle = (event: string, data: Record<string, unknown>) => {
        if (event === "thread" && typeof data.id === "string") setThreadId(data.id)
        else if (event === "status" && typeof data.text === "string") {
          cur.status = data.text
          show()
        } else if (event === "text" && typeof data.d === "string") {
          cur.answer += data.d
          show()
        } else if (event === "reset") {
          cur.answer = ""
          show()
        } else if (event === "draft" && data.draft && typeof data.draft === "object") {
          cur.draft = data.draft as AskDraft
          show()
        } else if (event === "done") {
          finished = true
          const turn: AskTurn = { question: cur.question, images: cur.images, answer: typeof data.answer === "string" ? data.answer : cur.answer, draft: cur.draft }
          const index = turnsRef.current.length
          const next = [...turnsRef.current, turn]
          turnsRef.current = next
          setTurns(next)
          if (turn.draft) setDrafts((d) => ({ ...d, [index]: { ...turn.draft!, open: true, sending: false, sent: false } }))
          setLive(null)
          void refreshThreads()
        } else if (event === "error") {
          finished = true
          restore(typeof data.message === "string" ? data.message : "Something went wrong. Try again")
        }
      }
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        let cut: number
        while ((cut = buf.indexOf("\n\n")) >= 0) {
          const chunk = buf.slice(0, cut)
          buf = buf.slice(cut + 2)
          const event = /^event: (.+)$/m.exec(chunk)?.[1] ?? "message"
          const raw = /^data: (.*)$/m.exec(chunk)?.[1]
          if (!raw) continue
          try {
            handle(event, JSON.parse(raw))
          } catch {
            /* a broken line is skipped */
          }
        }
      }
      if (!finished) restore("The connection dropped. If Claude finished, the answer is under Past questions in a minute")
    } catch {
      if (!finished) restore("The connection dropped. If Claude finished, the answer is under Past questions in a minute")
    }
  }

  const sendDraft = async (i: number) => {
    const d = drafts[i]
    if (!d) return
    setDrafts((all) => ({ ...all, [i]: { ...d, sending: true } }))
    try {
      unwrap(await askForKitchenChange({ screen: d.screen, text: d.text, questionId: threadId }))
      setDrafts((all) => ({ ...all, [i]: { ...d, sending: false, sent: true } }))
      router.refresh()
      void refreshThreads()
      toast("Sent. Claude checks every 15 minutes, 7am to 7pm")
    } catch (e) {
      setDrafts((all) => ({ ...all, [i]: { ...d, sending: false } }))
      toast(e instanceof Error ? e.message : "That didn't send")
    }
  }

  const startDraft = (i: number, turn: AskTurn) => {
    const existing = drafts[i]
    setDrafts((all) => ({ ...all, [i]: existing ? { ...existing, open: true } : { screen: null, text: turn.question, open: true, sending: false, sent: false } }))
  }

  const conversation = turns.length > 0 || live
  const questionBox = "rounded-[10px] bg-[var(--tk-bg)] px-3 py-2 text-[16px] leading-snug"

  return (
    <section className={CARD}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="max-w-[560px]">
          <h2 className="tk-display text-[22px] font-bold leading-tight" style={{ letterSpacing: "-0.02em" }}>Ask Claude</h2>
          <p className="mt-1 text-[14px] leading-snug text-[var(--tk-ink-soft)]">How something works, why a screen shows what it shows, what came in, what changed. Claude reads the live app and its data and answers now. It can&apos;t change anything itself.</p>
        </div>
        {conversation && <Btn kind="secondary" disabled={busy} onClick={newQuestion}>New question</Btn>}
      </div>

      {turns.map((t, i) => (
        <div key={i} className="mt-4 border-t border-[var(--tk-line)] pt-4">
          <div className={questionBox}>
            <span className="whitespace-pre-wrap">{t.question}</span>
            {t.images > 0 && <span className="text-[var(--tk-ink-soft)]"> · {t.images === 1 ? "1 screenshot" : `${t.images} screenshots`}</span>}
          </div>
          <div className="mt-3 text-[16px] leading-relaxed"><AnswerText text={t.answer || "(no answer)"} /></div>
          {drafts[i] ? (
            <>
              <DraftCard draft={drafts[i]} fromClaude={!!t.draft} onChange={(d) => setDrafts((all) => ({ ...all, [i]: d }))} onClose={() => setDrafts((all) => ({ ...all, [i]: { ...all[i], open: false } }))} onSend={() => sendDraft(i)} />
              {!drafts[i].open && !drafts[i].sent && (
                <Btn kind="text" onClick={() => startDraft(i, t)} className="mt-2">{t.draft ? "Show the drafted change" : "Turn this into a change"}</Btn>
              )}
            </>
          ) : (
            <Btn kind="text" onClick={() => startDraft(i, t)} className="mt-2">Turn this into a change</Btn>
          )}
        </div>
      ))}

      {live && (
        <div className="mt-4 border-t border-[var(--tk-line)] pt-4">
          <div className={questionBox}>
            <span className="whitespace-pre-wrap">{live.question}</span>
            {live.images > 0 && <span className="text-[var(--tk-ink-soft)]"> · {live.images === 1 ? "1 screenshot" : `${live.images} screenshots`}</span>}
          </div>
          {live.answer ? <div className="mt-3 text-[16px] leading-relaxed"><AnswerText text={live.answer} /></div> : null}
          <div className="mt-3 flex items-center gap-2 text-[14px] text-[var(--tk-ink-soft)]">
            <span className="inline-block h-2 w-2 animate-pulse rounded-full" style={{ background: "var(--tk-sage)" }} />
            <span>{live.status}</span>
          </div>
        </div>
      )}

      {error && <div className="mt-4 rounded-[10px] px-3 py-2 text-[14px]" style={{ background: "var(--tk-warn-soft)", color: "var(--tk-warn)" }}>{error}</div>}

      <div className={conversation ? "mt-4 border-t border-[var(--tk-line)] pt-4" : "mt-3"}>
        <textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void ask()
          }}
          maxLength={QUESTION_MAX}
          rows={turns.length ? 2 : 3}
          disabled={busy}
          placeholder={turns.length ? "Ask a follow-up" : "For example: why is croissant butter on Burleigh's prep list twice? Or: which invoices came in yesterday?"}
          className={INPUT}
        />
        <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { void addImages(e.target.files); e.target.value = "" }} />
        {images.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {images.map((src, i) => (
              <div key={i} className="flex items-center gap-2 rounded-[10px] border border-[var(--tk-line)] bg-[var(--tk-bg)] py-1 pl-1 pr-2 text-[13px]">
                <img src={src} alt="" className="h-10 w-10 rounded-md object-cover" />
                <button type="button" onClick={() => setImages(images.filter((_, j) => j !== i))} className="font-semibold text-[var(--tk-ink-soft)] hover:text-[var(--tk-charcoal)]">Remove</button>
              </div>
            ))}
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <Btn kind="secondary" disabled={busy || images.length >= MAX_IMAGES} onClick={() => fileRef.current?.click()}>
              {images.length ? "Add another screenshot" : "Add a screenshot"}
            </Btn>
            {threads.length > 0 && (
              <Btn kind="text" disabled={busy} onClick={() => setShowPast(!showPast)}>
                {showPast ? "Hide past questions" : `Past questions (${threads.length})`}
              </Btn>
            )}
          </div>
          <Btn disabled={busy || question.trim().length < 3} onClick={() => void ask()}>
            {busy ? "Claude is answering..." : turns.length ? "Ask" : "Ask Claude"}
          </Btn>
        </div>
      </div>

      {showPast && (
        <div className="mt-3 divide-y divide-[var(--tk-line)] rounded-[12px] border border-[var(--tk-line)]">
          {threads.map((t) => (
            <button key={t.id} type="button" disabled={loading} onClick={() => void openThread(t.id)} className="block w-full px-3 py-2.5 text-left hover:bg-[var(--tk-bg)]" style={t.id === threadId ? { background: "var(--tk-sage-soft)" } : undefined}>
              <div className="truncate text-[15px]">{t.title}</div>
              <div className="text-[12px] text-[var(--tk-ink-soft)]">
                {WHEN_TIME.format(new Date(t.updatedIso))} · {t.turns === 1 ? "1 question" : `${t.turns} questions`}
                {t.changes > 0 && ` · ${t.changes === 1 ? "1 change sent" : `${t.changes} changes sent`}`}
              </div>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

// ----------------------------------------------------------------------
// Ask for a change, and where each one is
// ----------------------------------------------------------------------

const STATUS_PILL: Record<KitchenRequestDto["status"], { label: string; bg: string; fg: string }> = {
  ASKED: { label: "Waiting for Claude", bg: "var(--tk-charcoal-soft)", fg: "var(--tk-ink-soft)" },
  HELD: { label: "Needs Chloe's yes or no", bg: "var(--tk-gold-soft)", fg: "var(--tk-charcoal)" },
  APPROVED: { label: "Approved, building", bg: "var(--tk-sage-soft)", fg: "var(--tk-charcoal)" },
  DONE: { label: "Live", bg: "var(--tk-done-soft)", fg: "var(--tk-done)" },
  DECLINED: { label: "Not going ahead", bg: "var(--tk-charcoal-soft)", fg: "var(--tk-ink-soft)" },
  WITHDRAWN: { label: "Withdrawn", bg: "var(--tk-charcoal-soft)", fg: "var(--tk-ink-soft)" },
}

export function ImproveKitchen({ data, viewer, askThreads }: { data: { open: KitchenRequestDto[]; closed: KitchenRequestDto[] }; viewer: { id: string; isChloe: boolean }; askThreads: AskThreadSummary[] }) {
  const router = useRouter()
  const { show: toast, node: toastNode } = useToast()
  const [screen, setScreen] = React.useState<string | null>(null)
  const [text, setText] = React.useState("")
  const [picked, setPicked] = React.useState<Picked[]>([])
  const [busy, setBusy] = React.useState(false)
  const [noting, setNoting] = React.useState<{ id: string; note: string; files: Picked[]; reply?: boolean } | null>(null)
  const [declining, setDeclining] = React.useState<{ id: string; note: string } | null>(null)
  const [hidden, setHidden] = React.useState<Set<string>>(new Set())
  const me = viewer.id
  const refresh = () => router.refresh()
  const unhide = (id: string) => setHidden((h) => { const n = new Set(h); n.delete(id); return n })

  const send = async () => {
    setBusy(true)
    try {
      unwrap(await askForKitchenChange({ screen, text, files: picked.map(({ dataUrl, name }) => ({ dataUrl, name })) }))
      setText("")
      setScreen(null)
      setPicked([])
      refresh()
      toast("Sent. Claude checks every 15 minutes, 7am to 7pm")
    } catch (e) {
      toast(e instanceof Error ? e.message : "That didn't send")
    } finally {
      setBusy(false)
    }
  }

  const decide = async (r: KitchenRequestDto, approve: boolean, note?: string) => {
    setHidden((h) => new Set(h).add(r.id))
    setDeclining(null)
    try {
      unwrap(await decideKitchenRequest(r.id, approve, note))
      refresh()
      toast(`${approve ? "Yes to" : "No to"} ${r.requestedById === me ? "your" : `${firstName(r.requestedByName)}'s`} request`, async () => {
        unwrap(await reopenKitchenRequest(r.id))
        unhide(r.id)
        refresh()
      })
    } catch (e) {
      unhide(r.id)
      toast(e instanceof Error ? e.message : "That didn't save")
    }
  }

  const withdraw = async (r: KitchenRequestDto) => {
    try {
      unwrap(await withdrawKitchenRequest(r.id))
      refresh()
      toast("Taken back")
    } catch (e) {
      toast(e instanceof Error ? e.message : "That didn't save")
    }
  }

  const addNote = async () => {
    if (!noting) return
    try {
      const files = noting.files.map(({ dataUrl, name }) => ({ dataUrl, name }))
      unwrap(noting.reply ? await followUpKitchenRequest(noting.id, noting.note, files) : await addNoteToKitchenRequest(noting.id, noting.note, files))
      setNoting(null)
      refresh()
      toast(noting.reply ? "Sent to Claude. It is under In progress" : "Added")
    } catch (e) {
      toast(e instanceof Error ? e.message : "That didn't save")
    }
  }

  const open = data.open.filter((r) => !hidden.has(r.id))
  const forMe = viewer.isChloe ? open.filter((r) => r.status === "HELD") : []
  const rest = open.filter((r) => !forMe.includes(r))

  const card = (r: KitchenRequestDto, highlight = false) => {
    const pill = STATUS_PILL[r.status]
    const mine = r.requestedById === me
    return (
      <article key={r.id} className={CARD} style={highlight ? { borderLeftWidth: 5, borderLeftColor: "var(--tk-gold)" } : undefined}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-[var(--tk-ink-soft)]">
          <span className="font-semibold text-[var(--tk-charcoal)]">{mine ? "You" : firstName(r.requestedByName)}</span>
          <span>asked {when(r.askedIso)}</span>
          {r.screen && <span>· {r.screen}</span>}
          <span className="ml-auto rounded-full px-2.5 py-0.5 text-[12px] font-semibold" style={{ background: pill.bg, color: pill.fg }}>{pill.label}</span>
        </div>
        <p className="mt-2 whitespace-pre-wrap text-[16px] leading-snug">{r.text}</p>
        <FileStrip files={r.files} />
        <div className={cx("mt-3 border-t border-[var(--tk-line)] pt-3 text-[14px] leading-snug", highlight ? "font-semibold text-[var(--tk-charcoal)]" : "text-[var(--tk-ink-soft)]")}>
          {statusLine(r, viewer.isChloe)}
          {r.status === "DONE" && r.doneIso && <span className="font-normal text-[var(--tk-ink-soft)]"> Since {when(r.doneIso)}.</span>}
        </div>
        {declining?.id === r.id ? (
          <div className="mt-3.5 rounded-[12px] border border-[var(--tk-line)] bg-[var(--tk-bg)] p-3">
            <div className="text-[13px] font-semibold text-[var(--tk-ink-soft)]">Why, so {mine ? "you remember" : `${firstName(r.requestedByName)} knows`} (optional)</div>
            <input value={declining.note} onChange={(e) => setDeclining({ ...declining, note: e.target.value })} placeholder="Short and plain, they see this" maxLength={300} className={cx(INPUT, "mt-1.5")} />
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Btn kind="secondary" onClick={() => setDeclining(null)}>Back</Btn>
              <Btn onClick={() => decide(r, false, declining.note)}>No, don&apos;t do this</Btn>
            </div>
          </div>
        ) : noting?.id === r.id ? (
          <div className="mt-3.5 rounded-[12px] border border-[var(--tk-line)] bg-[var(--tk-bg)] p-3">
            <div className="text-[13px] font-semibold text-[var(--tk-ink-soft)]">{noting.reply ? "Reply to this change" : "Add to this request"}</div>
            {noting.reply && <p className="mt-1 text-[12px] leading-snug text-[var(--tk-ink-soft)]">Goes to Claude as a new request with this one quoted, so you can keep working on the same point.</p>}
            <textarea value={noting.note} onChange={(e) => setNoting({ ...noting, note: e.target.value })} placeholder={noting.reply ? "What still needs changing" : r.claudeNote && r.status === "ASKED" ? "Your answer" : "More detail, or a change of mind"} maxLength={noting.reply ? TEXT_MAX : NOTE_MAX} rows={3} className={cx(INPUT, "mt-1.5")} />
            <AttachFiles picked={noting.files} setPicked={(files) => setNoting({ ...noting, files })} already={noting.reply ? 0 : r.files.length} onError={toast} />
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Btn kind="secondary" onClick={() => setNoting(null)}>Back</Btn>
              <Btn disabled={noting.reply ? noting.note.trim().length < 8 : !noting.note.trim() && !noting.files.length} onClick={addNote}>{noting.reply ? "Send to Claude" : "Add"}</Btn>
            </div>
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            {canDecide(r, viewer.isChloe) && (
              <>
                <Btn kind="secondary" onClick={() => setDeclining({ id: r.id, note: "" })} className={cx(highlight && "flex-1")}>No</Btn>
                <Btn onClick={() => decide(r, true)} className={cx(highlight && "flex-1")}>Yes, do it</Btn>
              </>
            )}
            {canAddNote(r, me) && <Btn kind="text" onClick={() => setNoting({ id: r.id, note: "", files: [] })}>{r.claudeNote && r.status === "ASKED" ? "Answer" : "Add a note"}</Btn>}
            {canFollowUp(r) && <Btn kind="text" onClick={() => setNoting({ id: r.id, note: "", files: [], reply: true })}>Reply</Btn>}
            {canWithdraw(r, me) && <Btn kind="text" onClick={() => withdraw(r)}>Take it back</Btn>}
          </div>
        )}
      </article>
    )
  }

  return (
    <div className="mx-auto max-w-[760px]">
      <AskClaude initialThreads={askThreads} toast={toast} />

      <div className={EYEBROW}>Ask for a change</div>
      <section className={CARD}>
        <div className="grid gap-3 md:grid-cols-[210px_1fr]">
          <div>
            <div className="text-[13px] font-semibold text-[var(--tk-ink-soft)]">Which part of the app</div>
            <div className="mt-1.5"><ScreenSelect value={screen} onChange={setScreen} placeholder="Pick one (optional)" /></div>
          </div>
          <div>
            <div className="text-[13px] font-semibold text-[var(--tk-ink-soft)]">What should change</div>
            <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={TEXT_MAX} rows={4} placeholder="Say it the way you'd say it to Chloe. What is annoying, what you'd like instead, and where." className={cx(INPUT, "mt-1.5")} />
            <AttachFiles picked={picked} setPicked={setPicked} disabled={busy} onError={toast} />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-[480px] text-[12px] leading-snug text-[var(--tk-ink-soft)]">Claude checks for these every 15 minutes, 7am to 7pm, and builds most of them straight away. Anything about pay, who sees wages or COGS, money, Xero, ordering spend rules, legal text or access is held for Chloe&apos;s yes first.</p>
          <Btn disabled={busy || text.trim().length < 8} onClick={send}>Send to Claude</Btn>
        </div>
      </section>

      {forMe.length > 0 && (
        <>
          <div className={EYEBROW}>Needs your yes or no</div>
          <div className="flex flex-col gap-3">{forMe.map((r) => card(r, true))}</div>
        </>
      )}

      <div className={EYEBROW}>In progress</div>
      {rest.length === 0 ? (
        <div className={cx(CARD, "text-center text-[15px] text-[var(--tk-ink-soft)]")}>Nothing in progress. Anything you send shows here until it is live.</div>
      ) : (
        <div className="flex flex-col gap-3">{rest.map((r) => card(r))}</div>
      )}

      {data.closed.length > 0 && (
        <>
          <div className={EYEBROW}>Done and declined, last 90 days</div>
          <div className="flex flex-col gap-3">{data.closed.map((r) => card(r))}</div>
        </>
      )}
      {toastNode}
    </div>
  )
}
