export const dynamic = "force-dynamic"

import { FnPage } from "@/components/fn/ui"
import { PastList } from "@/components/fn/PastList"
import { getPast } from "@/lib/fn/data"
import { FN_PATH } from "@/lib/fn/shared"

const LIMIT = 200

/** Past functions, newest first, by month. */
export default async function PastFunctionsPage() {
  const d = await getPast(LIMIT)
  const sub = d.functions.length >= LIMIT ? `The last ${LIMIT} functions. Use Search for older ones.` : `${d.functions.length} past function${d.functions.length === 1 ? "" : "s"}`
  return (
    <FnPage title="Past functions" sub={sub} back={FN_PATH} backLabel="Functions" narrow>
      <PastList cards={d.functions} empty="No past functions yet." />
    </FnPage>
  )
}
