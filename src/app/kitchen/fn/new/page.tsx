export const dynamic = "force-dynamic"

import { FnPage } from "@/components/fn/ui"
import { NewFunctionForm } from "@/components/fn/NewFunctionForm"
import { requireMe } from "@/lib/fn/data"
import { FN_PATH } from "@/lib/fn/shared"

/** A manager adds a function by hand (one that did not come through hello@ or accounts@). */
export default async function NewFunctionPage() {
  const me = await requireMe()
  return (
    <FnPage title="Add a function" sub="For a booking that did not come through hello@ or accounts@." back={FN_PATH} backLabel="Functions" narrow>
      {me.manager ? <NewFunctionForm /> : <div className="fx-card">Only a manager, supervisor or owner can add a function.</div>}
    </FnPage>
  )
}
