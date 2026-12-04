export const dynamic = "force-dynamic"

import { PrepList } from "@/components/fn/PrepList"
import { FnPage } from "@/components/fn/ui"
import { getPrepLists } from "@/lib/fn/data"
import { brisbaneDay } from "@/lib/fn/shared"

/** Pastry bake list (Shawna's mockup "Pastry view"): the next 7 days of function lines for pastry, plus function cakes. */
export default async function PastryListPage() {
  const today = brisbaneDay()
  const data = await getPrepLists("pastry", today, 7)
  const n = data.functions.length
  const cakes = data.functions.filter((f) => /cake/i.test(f.extras)).length
  const guests = data.functions.reduce((s, f) => s + (f.pax ?? 0) + f.kidsPax, 0)
  const tail = cakes ? `${cakes} function cake${cakes === 1 ? "" : "s"}` : `${guests} guests`
  return (
    <FnPage title="Functions" sub={`Next 7 days: ${n} function${n === 1 ? "" : "s"}, ${tail}`}>
      <PrepList role="pastry" data={data} today={today} />
    </FnPage>
  )
}
