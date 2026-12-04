"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { saveInvoice } from "@/lib/actions/fn"

/** Mark one invoice paid or unpaid. The action checks the person is a manager and records their name. */
export function PaidToggle({ functionId, invoiceId, paid, label }: { functionId: string; invoiceId: string; paid: boolean; label: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState("")
  return (
    <span style={{ display: "inline-flex", flexDirection: "column", gap: 4 }}>
      <button
        type="button"
        className={`fx-btn${paid ? "" : " dark"}`}
        style={{ minHeight: 34, padding: "4px 12px", fontSize: 13, whiteSpace: "nowrap" }}
        disabled={pending}
        onClick={() => {
          if (!window.confirm(`Mark ${label} ${paid ? "unpaid" : "paid"}?`)) return
          setError("")
          start(async () => {
            try {
              const r = await saveInvoice(functionId, invoiceId, { status: paid ? "outstanding" : "paid" })
              if (!r.ok) setError(r.error)
              else router.refresh()
            } catch {
              setError("That did not save. Try again.")
            }
          })
        }}
      >
        {pending ? "Saving" : paid ? "Mark unpaid" : "Mark paid"}
      </button>
      {error && <span style={{ color: "#B42318", fontSize: 12 }}>{error}</span>}
    </span>
  )
}
