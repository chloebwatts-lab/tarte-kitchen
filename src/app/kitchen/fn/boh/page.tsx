export const dynamic = "force-dynamic"

import { PrepList } from "@/components/fn/PrepList"
import { FnPage } from "@/components/fn/ui"
import { getPrepLists } from "@/lib/fn/data"
import { brisbaneDay } from "@/lib/fn/shared"

/** BOH kitchen cook list (Shawna's mockup "BOH view"): the next 7 days of function lines for the kitchen. */
export default async function BohListPage() {
  const today = brisbaneDay()
  const data = await getPrepLists("kitchen", today, 7)
  const n = data.functions.length
  const guests = data.functions.reduce((s, f) => s + (f.pax ?? 0) + f.kidsPax, 0)
  return (
    <FnPage title="Functions" sub={`Next 7 days: ${n} function${n === 1 ? "" : "s"}, ${guests} guests`}>
      <PrepList role="kitchen" data={data} today={today} />
    </FnPage>
  )
}
