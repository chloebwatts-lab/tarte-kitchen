"use client"

import { useState } from "react"
import { useSignaturePad } from "@/components/kitchen/use-signature-pad"
import { signByLink } from "@/lib/actions/council-link"
import { FIELD_LIMITS, LINK_FIELDS, linkSignProblem } from "@/lib/council/sign-on"

type LinkField = (typeof LINK_FIELDS)[number]

type Question = { key: Exclude<LinkField, "owner">; label: string; placeholder?: string; inputMode?: "decimal" | "email" }

/** Always showing (Chloe, 30 Nov 2026), still optional. */
const TRADE: Question[] = [
  { key: "worksPct", label: "During the tram works", placeholder: "e.g. down 15%" },
  { key: "openedPct", label: "Just after the tram opened", placeholder: "e.g. up 10%" },
  { key: "nowPct", label: "Now", placeholder: "e.g. flat" },
]

const EXTRAS: Question[] = [
  { key: "setupHours", label: "Staff hours a day to set up and pack away", placeholder: "e.g. 3", inputMode: "decimal" },
  { key: "permit", label: "Roadside dining permit number" },
  { key: "email", label: "Email for a copy of the letter", inputMode: "email" },
]

const INPUT =
  "mt-1.5 block h-12 w-full rounded-md border border-input bg-card px-3 text-base text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring"

/** Name and signature are all that is needed. Everything else is optional. */
export function CouncilLinkSign({ initialBusiness }: { initialBusiness: string }) {
  const [business, setBusiness] = useState(initialBusiness)
  const [fields, setFields] = useState<Record<LinkField, string>>(
    () => Object.fromEntries(LINK_FIELDS.map((f) => [f, ""])) as Record<LinkField, string>,
  )
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState("")
  const pad = useSignaturePad(!done)

  const set = (k: LinkField, v: string) => setFields((prev) => ({ ...prev, [k]: v }))

  const question = (x: Question) => (
    <label key={x.key} className="block text-base text-foreground">
      {x.label}
      <input
        className={INPUT}
        value={fields[x.key]}
        onChange={(e) => set(x.key, e.target.value)}
        placeholder={x.placeholder}
        inputMode={x.inputMode}
        maxLength={FIELD_LIMITS[x.key]}
        autoComplete={x.key === "email" ? "email" : "off"}
        autoCapitalize={x.key === "email" ? "off" : undefined}
      />
    </label>
  )

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    setError("")
    const problem = linkSignProblem({ business, owner: fields.owner, hasSignature: pad.inked() })
    if (problem) return setError(problem)
    setBusy(true)
    try {
      const r = await signByLink({ business, fields, signature: pad.image() })
      if (r.ok) setDone(true)
      else setError(r.error)
    } catch {
      setError("That did not send. Check your connection and try again.")
    }
    setBusy(false)
  }

  if (done) {
    return (
      <section role="status" className="rounded-lg border border-border bg-sage-soft p-5">
        <h2 className="font-serif text-2xl font-semibold text-foreground">Thank you</h2>
        <p className="mt-1 text-base text-foreground">Your signature has been received. You can close this page.</p>
      </section>
    )
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4 rounded-lg border border-border bg-card p-4">
      <label className="block text-base font-semibold text-foreground">
        Business
        <input className={INPUT} value={business} onChange={(e) => setBusiness(e.target.value)} maxLength={100} autoComplete="organization" autoCapitalize="words" />
      </label>
      <label className="block text-base font-semibold text-foreground">
        Your name
        <input className={INPUT} value={fields.owner} onChange={(e) => set("owner", e.target.value)} maxLength={FIELD_LIMITS.owner} autoComplete="name" autoCapitalize="words" />
      </label>

      <div>
        <div className="flex items-center justify-between">
          <span className="text-base font-semibold text-foreground">Signature</span>
          <button type="button" onClick={pad.clear} className="min-h-11 px-2 text-base text-foreground underline underline-offset-4">Clear</button>
        </div>
        <div className="overflow-hidden rounded-md border border-input bg-white">
          <canvas ref={pad.ref} className="block h-[200px] w-full touch-none" aria-label="Signature box. Sign with your finger." />
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          By signing I support the letter to Council above. Your business, name and signature go to Council with the letter.
        </p>
      </div>

      <fieldset className="space-y-4 border-t border-border pt-4">
        <legend className="sr-only">How much is your trade down? Optional.</legend>
        <div>
          <p aria-hidden className="text-base font-semibold text-foreground">
            How much is your trade down? <span className="font-normal text-muted-foreground">(optional)</span>
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            A rough % against a year earlier is fine. If it is up or flat, say that. No dollar figures. Anything you add here may go to Council with the letter.
          </p>
        </div>
        {TRADE.map(question)}
      </fieldset>

      <details className="rounded-md border border-border px-3">
        <summary className="cursor-pointer py-3 text-base font-semibold text-foreground">Add more detail (optional)</summary>
        <div className="space-y-4 pb-4">
          <p className="text-sm text-muted-foreground">Leave any of these blank. Your staff hours and permit number may go to Council with the letter.</p>
          {EXTRAS.map(question)}
        </div>
      </details>

      {error ? <p role="alert" className="text-base font-medium text-red-text">{error}</p> : null}

      <button
        type="submit"
        disabled={busy}
        className="block h-14 w-full rounded-md bg-primary text-lg font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
      >
        {busy ? "Sending..." : "Sign the letter"}
      </button>
    </form>
  )
}
