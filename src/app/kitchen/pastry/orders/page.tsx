export const dynamic = "force-dynamic"

import { PastryOrders } from "@/components/kitchen/PastryOrders"
import { getPastryBoard } from "@/lib/actions/pastry-orders"
import { countNewSuggestions } from "@/lib/actions/pastry-suggestions"

/**
 * Pastry Orders (Shawna, 28 Nov 2026): her Claude tracker rebuilt here so
 * staff open it with their own sign in. Took over from Cake orders on 4 Dec
 * 2026 (Shawna, 2 Dec): the one list for cakes and pastry orders.
 * ?panel=requests opens Change requests (Shawna, 9 Dec 2026: the link in the
 * suggestion email); ?panel=suggest opens the Suggest a change form.
 */
export default async function PastryOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const sp = await searchParams
  const q = typeof sp.q === "string" ? sp.q.slice(0, 80) : ""
  const panel = sp.panel === "requests" || sp.panel === "suggest" ? sp.panel : null
  const [board, suggestions] = await Promise.all([getPastryBoard(), countNewSuggestions().catch(() => null)])
  return <PastryOrders board={board} initialQuery={q} initialPanel={panel} newSuggestions={suggestions} />
}
