"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { markMenuRead } from "@/lib/actions/menu-guide"
import { readPercent } from "@/lib/menu-guide/guide-keys"

/** A part counts as read once it has been on screen this long. */
const DWELL_MS = 1000
/** At most one save every few seconds while new parts come into view. */
const SAVE_EVERY_MS = 4000

/**
 * Notes which parts of the menu guide (elements with data-guide="<key>"
 * inside the returned ref) a signed-in person has had on screen for a
 * second, and saves them in small batches: only when something new comes
 * into view, at most every few seconds, and once more when the page is
 * hidden or left. Parts already saved on an earlier visit are never sent
 * again, so a reader who has seen it all sends nothing. Opening the page is
 * not saved here: the staff shell's view beacon already logs it
 * (AccessEvent). One row per person on the server (markMenuRead).
 *
 * `watch` changes whenever different cards are on the page (menu, tab or
 * diet), so the new ones are watched too. `note(key)` counts a part at once,
 * for the Know these first cards, which count when tapped open. `percent`
 * is how far through the guide this reader is, as the tracker counts it.
 */
export function useGuideReading(enabled: boolean, alreadySeen: readonly string[], watch: string) {
  const root = useRef<HTMLDivElement>(null)
  // What the server already had when the page opened. Read once, so a
  // re-render never resets what this visit has counted.
  const first = useRef(alreadySeen)
  const known = useRef<Set<string> | null>(null)
  const pending = useRef<Set<string>>(new Set())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastSave = useRef(0)
  const [percent, setPercent] = useState(() => readPercent(alreadySeen))

  const knownSet = useCallback(() => {
    if (!known.current) known.current = new Set(first.current)
    return known.current
  }, [])

  const save = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
    if (pending.current.size === 0) return
    const keys = [...pending.current]
    pending.current.clear()
    lastSave.current = Date.now()
    markMenuRead(keys).catch(() => {
      // Not saved: let these count again next time they come into view.
      for (const k of keys) knownSet().delete(k)
      setPercent(readPercent([...knownSet()]))
    })
  }, [knownSet])

  const later = useCallback(() => {
    if (timer.current) return
    timer.current = setTimeout(() => save(), Math.max(0, SAVE_EVERY_MS - (Date.now() - lastSave.current)))
  }, [save])

  const note = useCallback(
    (key: string) => {
      if (!enabled) return
      const seen = knownSet()
      if (seen.has(key)) return
      seen.add(key)
      pending.current.add(key)
      setPercent(readPercent([...seen]))
      later()
    },
    [enabled, knownSet, later]
  )

  // The first parts batch up for a few seconds; whatever is new goes when the page does.
  useEffect(() => {
    if (!enabled) return
    lastSave.current = Date.now()
    const onHide = () => {
      if (document.visibilityState === "hidden") save()
    }
    const onLeave = () => save()
    document.addEventListener("visibilitychange", onHide)
    window.addEventListener("pagehide", onLeave)
    return () => {
      document.removeEventListener("visibilitychange", onHide)
      window.removeEventListener("pagehide", onLeave)
      save()
    }
  }, [enabled, save])

  // Watch every part on the page that has not been read yet.
  useEffect(() => {
    const el = root.current
    if (!enabled || !el || typeof IntersectionObserver === "undefined") return
    const seen = knownSet()
    const waiting = new Map<Element, ReturnType<typeof setTimeout>>()
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const key = (e.target as HTMLElement).dataset.guide
          if (!key || seen.has(key)) continue
          // Half the part, or a good share of the screen for a tall card.
          const need = Math.min(e.boundingClientRect.height * 0.5, (window.innerHeight || 800) * 0.4)
          const showing = e.isIntersecting && e.intersectionRect.height >= need
          if (showing && !waiting.has(e.target)) {
            waiting.set(
              e.target,
              setTimeout(() => {
                waiting.delete(e.target)
                // Still watched: if the save fails the part is let go of
                // (save), and counts again the next time it is on screen.
                note(key)
              }, DWELL_MS)
            )
          } else if (!showing && waiting.has(e.target)) {
            clearTimeout(waiting.get(e.target))
            waiting.delete(e.target)
          }
        }
      },
      { threshold: [0, 0.2, 0.4, 0.5, 0.6, 0.8, 1] }
    )
    el.querySelectorAll<HTMLElement>("[data-guide]").forEach((part) => {
      if (!seen.has(part.dataset.guide ?? "")) io.observe(part)
    })
    return () => {
      io.disconnect()
      waiting.forEach((t) => clearTimeout(t))
    }
  }, [enabled, watch, knownSet, note])

  return { root, note, percent }
}
