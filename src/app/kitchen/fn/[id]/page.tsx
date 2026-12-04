export const dynamic = "force-dynamic"

import { notFound } from "next/navigation"
import { FunctionDetailView } from "@/components/fn/FunctionDetail"
import { FnPage } from "@/components/fn/ui"
import { getFunction } from "@/lib/fn/data"
import { FN_PATH, clock, longDay } from "@/lib/fn/shared"

/** One function (Shawna's mockup "Function detail"). */
export default async function FunctionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const d = await getFunction(decodeURIComponent(id))
  if (!d) notFound()
  const f = d.fn
  const when = [longDay(f.date, d.today), f.start ? `${clock(f.start)}${f.finish ? ` to ${clock(f.finish)}` : ""}` : "time TBC"].join(", ")
  return (
    <FnPage title={f.name} sub={when} back={FN_PATH} backLabel="All functions">
      <FunctionDetailView d={d} />
    </FnPage>
  )
}
