"use client"

/** "Print week": the browser's print dialog. Hidden on the printed page. */
export function PrintButton({ label = "Print week" }: { label?: string }) {
  return (
    <button type="button" className="fx-btn gold fx-noprint" onClick={() => window.print()}>
      {label}
    </button>
  )
}
