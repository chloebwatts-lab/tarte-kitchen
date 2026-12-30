"use client"
/* eslint-disable @next/next/no-img-element */

import { useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Check, Lock, X } from "lucide-react"
import { submitMenuQuiz } from "@/lib/actions/menu-guide"
import { LEVELS, type Marked, type PublicQuestion } from "@/lib/menu-guide/quiz"

const quizHref = (n: number) => `/kitchen/menu/quiz?level=${n}`

/**
 * The four levels across the top: a tick on the ones passed, a lock on the
 * ones still shut. `reached` is the highest passed, `open` the highest they
 * may do.
 */
function LevelStrip({ level, reached, open }: { level: number; reached: number; open: number }) {
  return (
    <div className="grid grid-cols-4 gap-1.5">
      {LEVELS.map((l) => {
        const on = l.n === level
        const done = l.n <= reached
        const locked = l.n > open
        const box = `flex min-h-[64px] flex-col items-center justify-center rounded-2xl border-2 px-1 py-2 text-center leading-tight ${on ? "border-[var(--tk-charcoal)] bg-[var(--tk-sage-soft)]" : "border-[var(--tk-line)] bg-[var(--tk-card)]"} ${locked ? "opacity-50" : ""}`
        const inner = (
          <>
            <span className="flex items-center gap-1 text-[12px] font-bold uppercase tracking-wider text-[var(--tk-ink-mute)]">
              Level {l.n}
              {done && <Check className="h-3.5 w-3.5 text-[var(--tk-done)]" />}
              {locked && <Lock className="h-3 w-3" />}
            </span>
            <span className="mt-0.5 text-[14px] font-bold text-[var(--tk-charcoal)]">{l.name}</span>
          </>
        )
        return locked || on ? (
          <div key={l.n} className={box} aria-current={on ? "step" : undefined}>{inner}</div>
        ) : (
          <Link key={l.n} href={quizHref(l.n)} className={box}>{inner}</Link>
        )
      })}
    </div>
  )
}

export function MenuQuiz({ seed, questions, best, level = 1, reached = 0, open = 1 }: {
  seed: number
  questions: PublicQuestion[]
  best: { score: number; total: number } | null
  /** The level these questions are. */
  level?: number
  /** The highest level already passed, 0 for none. */
  reached?: number
  /** The highest level they may do. */
  open?: number
}) {
  const router = useRouter()
  const lvl = LEVELS.find((l) => l.n === level) ?? LEVELS[0]
  const after = LEVELS.find((l) => l.n === lvl.n + 1)
  const [at, setAt] = useState(0)
  const [answers, setAnswers] = useState<number[]>([])
  const [result, setResult] = useState<Marked | null>(null)
  const [error, setError] = useState("")
  const [pending, start] = useTransition()

  const q = questions[at]
  const picked = answers[at]
  const last = at === questions.length - 1

  function pick(n: number) {
    setAnswers((a) => {
      const next = [...a]
      next[at] = n
      return next
    })
  }

  function next() {
    if (picked === undefined) return
    if (!last) return setAt(at + 1)
    setError("")
    start(async () => {
      try {
        setResult(await submitMenuQuiz(seed, answers, lvl.n))
      } catch {
        setError("That did not save. Tap Finish again.")
      }
    })
  }

  /** A fresh set at this level. The page deals a new quiz on every render. */
  function again() {
    if (window.location.search === `?level=${lvl.n}`) router.refresh()
    else router.push(quizHref(lvl.n))
  }

  if (result) {
    const wrong = result.rows.filter((r) => !r.ok)
    return (
      <div className="space-y-5">
        <LevelStrip level={lvl.n} reached={result.passed ? Math.max(reached, lvl.n) : reached} open={result.passed ? Math.max(open, Math.min(LEVELS.length, lvl.n + 1)) : open} />
        <div className={`rounded-2xl p-6 text-center ${result.passed ? "bg-[var(--tk-done-soft)]" : "bg-[var(--tk-warn-soft)]"}`}>
          <div className="tk-display leading-none text-[var(--tk-charcoal)]" style={{ fontSize: 72, fontWeight: 700 }}>
            {result.score} / {result.total}
          </div>
          <div className={`mt-3 text-[20px] font-bold ${result.passed ? "text-[var(--tk-done)]" : "text-[var(--tk-warn)]"}`}>
            {result.passed ? `Passed. You are ${/^[AEIOU]/.test(lvl.name) ? "an" : "a"} ${lvl.name}.` : `Not yet. ${lvl.pass} is a pass. Have another go.`}
          </div>
        </div>

        {result.passed && after && (
          <Link href={quizHref(after.n)} className="block rounded-2xl bg-[var(--tk-charcoal)] px-4 py-5 text-center text-[19px] font-bold text-white">
            Next: Level {after.n}, {after.name}
            <span className="mt-1 block text-[15px] font-semibold opacity-80">{after.about}</span>
          </Link>
        )}

        {wrong.length > 0 && (
          <div className="space-y-3">
            <div className="px-1 text-[12px] font-bold uppercase tracking-[0.12em] text-[var(--tk-ink-mute)]">The ones to learn</div>
            {wrong.map((r) => (
              <div key={r.prompt} className="rounded-2xl border border-[var(--tk-line)] bg-[var(--tk-card)] p-4">
                <div className="text-[17px] font-bold leading-snug text-[var(--tk-charcoal)]">{r.prompt}</div>
                {r.chosen && (
                  <div className="mt-2 flex items-start gap-2 text-[16px] text-[var(--tk-warn)]">
                    <X className="mt-0.5 h-4 w-4 shrink-0" /> {r.chosen}
                  </div>
                )}
                <div className="mt-1 flex items-start gap-2 text-[16px] font-semibold text-[var(--tk-done)]">
                  <Check className="mt-0.5 h-4 w-4 shrink-0" /> {r.right}
                </div>
                <div className="mt-2 text-[15px] text-[var(--tk-ink-soft)]">{r.why}</div>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={again} className={`rounded-2xl px-4 py-4 text-[17px] font-semibold ${result.passed && after ? "border border-[var(--tk-line)] bg-[var(--tk-card)] text-[var(--tk-charcoal)]" : "bg-[var(--tk-charcoal)] text-white"}`}>
            {result.passed ? "Do it again" : "Try again"}
          </button>
          <Link href="/kitchen/menu" className="rounded-2xl border border-[var(--tk-line)] bg-[var(--tk-card)] px-4 py-4 text-center text-[17px] font-semibold text-[var(--tk-charcoal)]">
            Menu guide
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <LevelStrip level={lvl.n} reached={reached} open={open} />
      <div className="px-1 text-[16px] font-semibold text-[var(--tk-ink-soft)]">
        {lvl.about} {lvl.pass} out of {questions.length} is a pass.
      </div>
      <div className="px-1">
        <div className="flex items-baseline justify-between text-[15px] font-semibold text-[var(--tk-ink-soft)]">
          <span>Question {at + 1} of {questions.length}</span>
          {best && <span>Your best: {best.score} / {best.total}</span>}
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--tk-charcoal-soft)]">
          <div className="h-full rounded-full bg-[var(--tk-sage)]" style={{ width: `${((at + 1) / questions.length) * 100}%` }} />
        </div>
      </div>

      {q.photo && <img src={`/kitchen/menu-guide/${q.photo}.jpg`} alt="" className="mx-auto aspect-[16/10] w-full max-w-[420px] rounded-2xl object-cover" />}

      <div className="tk-display px-1 text-[28px] font-bold leading-tight text-[var(--tk-charcoal)]">{q.prompt}</div>

      <div className="space-y-2.5">
        {q.options.map((o, n) => (
          <button
            key={o}
            type="button"
            onClick={() => pick(n)}
            className={`block w-full rounded-2xl border-2 px-4 py-4 text-left text-[18px] font-semibold leading-snug ${picked === n ? "border-[var(--tk-charcoal)] bg-[var(--tk-sage-soft)] text-[var(--tk-charcoal)]" : "border-[var(--tk-line)] bg-[var(--tk-card)] text-[var(--tk-charcoal)]"}`}
          >
            {o}
          </button>
        ))}
      </div>

      {error && <div className="text-[16px] font-semibold text-[var(--tk-warn)]">{error}</div>}

      <div className="flex gap-2">
        {at > 0 && (
          <button type="button" onClick={() => setAt(at - 1)} className="rounded-2xl border border-[var(--tk-line)] bg-[var(--tk-card)] px-5 py-4 text-[17px] font-semibold text-[var(--tk-charcoal)]">
            Back
          </button>
        )}
        <button
          type="button"
          onClick={next}
          disabled={picked === undefined || pending}
          className="flex-1 rounded-2xl bg-[var(--tk-charcoal)] px-4 py-4 text-[17px] font-semibold text-white disabled:opacity-40"
        >
          {pending ? "Marking" : last ? "Finish" : "Next"}
        </button>
      </div>
    </div>
  )
}
