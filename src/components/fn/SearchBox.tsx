"use client"

/** Functions: the search box. Typing updates ?q= (after a short pause), so the server does the search. */

import { useEffect, useRef, useState } from "react"
import { usePathname, useRouter } from "next/navigation"

export function SearchBox({ initial }: { initial: string }) {
  const router = useRouter()
  const path = usePathname()
  const [q, setQ] = useState(initial)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])

  function go(v: string, now = false) {
    if (timer.current) clearTimeout(timer.current)
    const run = () => router.replace(v.trim() ? `${path}?q=${encodeURIComponent(v.trim())}` : path, { scroll: false })
    if (now) run()
    else timer.current = setTimeout(run, 350)
  }

  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault()
        go(q, true)
      }}
    >
      <input
        className="fx-input"
        type="search"
        name="q"
        value={q}
        onChange={(e) => {
          setQ(e.target.value)
          go(e.target.value)
        }}
        placeholder="Name, customer or TARTE-2026-00123"
        aria-label="Search functions"
        autoFocus
        style={{ borderRadius: 999, padding: "11px 16px" }}
      />
    </form>
  )
}
