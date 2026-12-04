export const dynamic = "force-dynamic"

import { notFound } from "next/navigation"
import { OrderNumbers } from "@/components/fn/OrderNumbers"
import { FnPage } from "@/components/fn/ui"
import { getNumbers } from "@/lib/fn/data"
import { FN_PATH } from "@/lib/fn/shared"

/**
 * Order numbers for one function (Shawna's mockup "Order numbers
 * calculator", Georgia's numbers screen). Kept in step with guests and
 * allergy guests on every load (syncNumbers in getNumbers).
 */
export default async function OrderNumbersPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const d = await getNumbers(decodeURIComponent(id))
  if (!d) notFound()
  const sub = `${d.fn.style || "No package yet"} · worked out from guests × amount per guest.${d.me.manager ? " Tap a number to change it for this function." : ""}`
  return (
    <FnPage title="Order numbers" sub={sub} back={`${FN_PATH}/${encodeURIComponent(d.fn.id)}`} backLabel={d.fn.name}>
      <OrderNumbers data={d} />
    </FnPage>
  )
}
