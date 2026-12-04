export const dynamic = "force-dynamic"

import { FnPage } from "@/components/fn/ui"
import { PastList } from "@/components/fn/PastList"
import { SearchBox } from "@/components/fn/SearchBox"
import { searchFunctions } from "@/lib/fn/data"
import { FN_PATH } from "@/lib/fn/shared"

/** Search functions by name, customer or booking reference (?q=). */
export default async function SearchPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const sp = await searchParams
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 80) : ""
  const results = q ? await searchFunctions(q) : []
  const sub = q ? `${results.length} found for "${q}"` : "By name, customer or booking reference."
  return (
    <FnPage title="Search" sub={sub} back={FN_PATH} backLabel="Functions" narrow>
      <SearchBox initial={q} />
      {q ? <PastList cards={results} filter={false} empty="Nothing found. Try part of the name or the customer's surname." /> : null}
    </FnPage>
  )
}
