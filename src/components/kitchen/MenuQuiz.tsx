"use client"
/* eslint-disable @next/next/no-img-element */

import { useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Check, X } from "lucide-react"
import { submitMenuQuiz } from "@/lib/actions/menu-guide"
import { PASS_SCORE, type Marked, type PublicQuestion } from "@/lib/menu-guide/quiz"

export function MenuQuiz({ seed, questions, best }: { seed: number; questions: PublicQuestion[]; best: { score: number; total: number } | null }) {
  const router = useRouter()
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
        setResult(await submitMenuQuiz(seed, answers))
      } catch {
        setError("That did not save. Tap Finish again.")
      }
    })
  }

  if (result) {
    const wrong = result.rows.filter((r) => !r.ok)
    return (
      <div className="space-y-5">
        <div className={`rounded-2xl p-6 text-center ${result.passed ? "bg-[var(--tk-done-soft)]" : "bg-[var(--tk-warn-soft)]"}`}>
          <div className="tk-display leading-none text-[var(--tk-charcoal)]" style={{ fontSize: 72, fontWeight: 700 }}>
            {result.score} / {result.total}
          </div>
          <div className={`mt-3 text-[20px] font-bold ${result.passed ? "text-[var(--tk-done)]" : "text-[var(--tk-warn)]"}`}>
            {result.passed ? "Passed. Nice work." : `Not yet. ${PASS_SCORE} is a pass. Have another go.`}
          </div>
        </div>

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
          <button type="button" onClick={() => router.refresh()} className="rounded-2xl bg-[var(--tk-charcoal)] px-4 py-4 text-[17px] font-semibold text-white">
            New quiz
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
