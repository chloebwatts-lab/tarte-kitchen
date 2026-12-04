"use client"

import { useEffect } from "react"
import Link from "next/link"

/**
 * The bar above a printout (never printed): Back and Print. Opens the print
 * box once when the page first loads, so a printout is one tap from the
 * menu. Save as PDF is in the same box.
 */
export function PrintNow({ backHref, title }: { backHref: string; title: string }) {
  useEffect(() => {
    const t = setTimeout(() => window.print(), 500)
    return () => clearTimeout(t)
  }, [])
  return (
    <div className="pp-bar">
      <Link href={backHref}>Back</Link>
      <span style={{ fontWeight: 600, fontSize: 14, textAlign: "center", flex: 1 }}>{title}</span>
      <button type="button" onClick={() => window.print()}>
        Print or save PDF
      </button>
    </div>
  )
}
