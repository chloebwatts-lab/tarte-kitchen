import type { Metadata } from "next"
import { CouncilLinkSign } from "@/components/council/link-sign"
import { ASKS, cleanBusinessName } from "@/lib/council/sign-on"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Roadside dining fees: letter to Council",
  description: "Burleigh businesses signing a joint letter to City of Gold Coast.",
  robots: { index: false, follow: false },
}

/** Public: a Burleigh owner signs the letter from their own phone. ?b= fills in the business name. */
export default async function CouncilSignPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const { b } = await searchParams

  return (
    <main className="min-h-screen bg-background px-4 pb-16 pt-8">
      <div className="mx-auto max-w-xl space-y-5">
        <header>
          <p className="text-sm text-muted-foreground">Burleigh businesses, organised by Tarte</p>
          <h1 className="mt-1 font-serif text-3xl font-semibold leading-tight tracking-tight text-foreground">
            Roadside dining fees: joint letter to Council
          </h1>
        </header>

        <section className="rounded-lg border border-border bg-card p-4">
          <p className="text-base font-semibold text-foreground">We are asking Council to:</p>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-base leading-snug text-foreground">
            {ASKS.map((a) => <li key={a}>{a}</li>)}
          </ol>
        </section>

        <CouncilLinkSign initialBusiness={cleanBusinessName(b)} />
      </div>
    </main>
  )
}
