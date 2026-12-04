"use client"

/** Functions: the managers' to do list (Georgia's TodoList). Open first, then done, with who and when. */

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { addTodo, tickTodo } from "@/lib/actions/fn"
import { brisbaneDay, brisbaneIso, clock, shortDay } from "@/lib/fn/shared"

export interface TodoView {
  id: string
  text: string
  done: boolean
  doneBy: string
  doneAt: string
  createdBy: string
  createdAt: string
}

/** "at 3:15pm on Fri 4 Dec" from a Brisbane ISO stamp. */
function stamp(raw: string, today: string): string {
  if (!raw) return ""
  const iso = Number.isNaN(Date.parse(raw)) ? raw : brisbaneIso(new Date(raw))
  const day = iso.slice(0, 10)
  const t = clock(iso.slice(11, 16))
  return `${t ? ` at ${t}` : ""}${day && day !== today ? ` on ${shortDay(day)}` : " today"}`
}

export function TodoList({ todos }: { todos: TodoView[] }) {
  const router = useRouter()
  const [busy, start] = useTransition()
  const [error, setError] = useState("")
  const [text, setText] = useState("")
  const [local, setLocal] = useState<Record<string, boolean>>({})
  const [seen, setSeen] = useState(todos)
  if (seen !== todos) {
    setSeen(todos)
    setLocal({})
  }
  const today = brisbaneDay()
  const view = todos.map((t) => (t.id in local ? { ...t, done: local[t.id] } : t))
  const open = view.filter((t) => !t.done)
  const done = view.filter((t) => t.done).sort((a, b) => (b.doneAt || "").localeCompare(a.doneAt || ""))

  function add() {
    if (!text.trim()) return setError("Write the to do first.")
    setError("")
    start(async () => {
      const r = await addTodo(text)
      if (!r.ok) {
        setError(r.error)
        return
      }
      setText("")
      router.refresh()
    })
  }

  function tick(id: string, d: boolean) {
    setError("")
    setLocal((l) => ({ ...l, [id]: d }))
    start(async () => {
      const r = await tickTodo(id, d)
      if (!r.ok) {
        setError(r.error)
        setLocal((l) => {
          const c = { ...l }
          delete c[id]
          return c
        })
        return
      }
      router.refresh()
    })
  }

  const row = (t: TodoView) => (
    <label key={t.id} className={`fx-check${t.done ? " done" : ""}`}>
      <input type="checkbox" checked={t.done} onChange={(e) => tick(t.id, e.target.checked)} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <span className="fx-check-text" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{t.text}</span>
        <span className="fx-small fx-mute" style={{ display: "block", marginTop: 2 }}>
          {t.done
            ? t.doneBy
              ? `Done by ${t.doneBy}${stamp(t.doneAt, today)}`
              : "Done"
            : `Added${t.createdBy ? ` by ${t.createdBy}` : ""}${t.createdAt ? ` on ${shortDay(brisbaneDay(new Date(t.createdAt)))}` : ""}`}
        </span>
      </span>
    </label>
  )

  return (
    <>
      <form
        className="fx-card"
        style={{ display: "flex", gap: 8, alignItems: "center" }}
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <input className="fx-input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Send the balance invoice to the Turner party" aria-label="New to do" />
        <button type="submit" className="fx-btn dark" disabled={busy}>Add</button>
      </form>
      {error && <div className="fx-allergy" style={{ fontSize: 13 }}>{error}</div>}
      <div className="fx-card" style={{ padding: "6px 16px" }}>
        <span className="fx-caps amber">To do ({open.length})</span>
        {open.length === 0 ? <p className="fx-mute" style={{ margin: "8px 0" }}>Nothing open.</p> : open.map(row)}
      </div>
      {done.length > 0 && (
        <div className="fx-card" style={{ padding: "6px 16px" }}>
          <span className="fx-caps">Done ({done.length})</span>
          {done.map(row)}
        </div>
      )}
    </>
  )
}
