"use client"

import { useEffect, useRef } from "react"

/** Finger or stylus signature pad on a canvas. */
export function useSignaturePad(active: boolean) {
  const ref = useRef<HTMLCanvasElement>(null)
  const inkedRef = useRef(false)
  /** How far right and down the ink goes, so it is only shrunk when it would not fit. */
  const reachRef = useRef({ x: 0, y: 0 })

  useEffect(() => {
    const canvas = ref.current
    if (!active || !canvas) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    let drawing = false
    let last = { x: 0, y: 0 }
    let size = ""
    let dpr = 1
    // Sizes the drawing area to the box, again whenever the box changes size
    // (the phone or iPad is turned). Otherwise new ink lands in the wrong
    // place or not at all, and saves as a blank. Ink already there is kept.
    const fit = () => {
      const rect = canvas.getBoundingClientRect()
      const next = `${Math.round(rect.width)}x${Math.round(rect.height)}`
      if (!rect.width || !rect.height || next === size) return
      size = next
      const oldDpr = dpr
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      let kept: HTMLCanvasElement | null = null
      if (inkedRef.current) {
        kept = document.createElement("canvas")
        kept.width = canvas.width
        kept.height = canvas.height
        kept.getContext("2d")?.drawImage(canvas, 0, 0)
      }
      canvas.width = Math.round(rect.width * dpr)
      canvas.height = Math.round(rect.height * dpr)
      if (kept) {
        const reach = reachRef.current
        const shrink = Math.min(1, rect.width / reach.x, rect.height / reach.y)
        const scale = (shrink * dpr) / oldDpr
        reachRef.current = { x: reach.x * shrink, y: reach.y * shrink }
        ctx.drawImage(kept, 0, 0, kept.width * scale, kept.height * scale)
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.lineCap = "round"
      ctx.lineJoin = "round"
      ctx.lineWidth = 2.6
      ctx.strokeStyle = "#1d1f20"
      ctx.fillStyle = "#1d1f20"
      drawing = false
    }
    inkedRef.current = false
    reachRef.current = { x: 0, y: 0 }
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(canvas)
    const pt = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top }
    }
    const extend = (p: { x: number; y: number }) => {
      const r = reachRef.current
      reachRef.current = {
        x: Math.max(r.x, Math.min(p.x + 2, canvas.width / dpr)),
        y: Math.max(r.y, Math.min(p.y + 2, canvas.height / dpr)),
      }
    }
    const down = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return
      e.preventDefault()
      fit()
      canvas.setPointerCapture(e.pointerId)
      drawing = true
      last = pt(e)
      extend(last)
      ctx.beginPath()
      ctx.arc(last.x, last.y, 1.3, 0, Math.PI * 2)
      ctx.fill()
      inkedRef.current = true
    }
    const move = (e: PointerEvent) => {
      if (!drawing) return
      e.preventDefault()
      const evs = typeof e.getCoalescedEvents === "function" && e.getCoalescedEvents().length ? e.getCoalescedEvents() : [e]
      for (const ev of evs) {
        const p = pt(ev)
        ctx.beginPath()
        ctx.moveTo(last.x, last.y)
        ctx.lineTo(p.x, p.y)
        ctx.stroke()
        last = p
        extend(p)
      }
    }
    const up = () => {
      drawing = false
    }
    canvas.addEventListener("pointerdown", down)
    canvas.addEventListener("pointermove", move)
    canvas.addEventListener("pointerup", up)
    canvas.addEventListener("pointercancel", up)
    return () => {
      watch.disconnect()
      canvas.removeEventListener("pointerdown", down)
      canvas.removeEventListener("pointermove", move)
      canvas.removeEventListener("pointerup", up)
      canvas.removeEventListener("pointercancel", up)
    }
  }, [active])

  return {
    ref,
    inked: () => inkedRef.current,
    clear: () => {
      const c = ref.current
      const ctx = c?.getContext("2d")
      if (c && ctx) {
        ctx.save()
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.clearRect(0, 0, c.width, c.height)
        ctx.restore()
      }
      inkedRef.current = false
      reachRef.current = { x: 0, y: 0 }
    },
    image: () => {
      const c = ref.current!
      const w = 600
      const h = Math.max(1, Math.round((600 * c.height) / c.width))
      const out = document.createElement("canvas")
      out.width = w
      out.height = h
      const o = out.getContext("2d")!
      o.fillStyle = "#ffffff"
      o.fillRect(0, 0, w, h)
      o.drawImage(c, 0, 0, w, h)
      return out.toDataURL("image/png")
    },
  }
}
