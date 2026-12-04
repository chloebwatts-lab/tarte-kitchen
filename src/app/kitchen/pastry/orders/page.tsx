export const dynamic = "force-dynamic"

import { PastryOrders } from "@/components/kitchen/PastryOrders"
import { getPastryBoard } from "@/lib/actions/pastry-orders"

/**
 * Pastry Orders (Shawna, 28 Nov 2026): her Claude tracker rebuilt here so
 * staff open it with their own sign in. Took over from Cake orders on 4 Dec
 * 2026 (Shawna, 2 Dec): the one list for cakes and pastry orders.
 */
export default async function PastryOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const sp = await searchParams
  const q = typeof sp.q === "string" ? sp.q.slice(0, 80) : ""
  const board = await getPastryBoard()
  return <PastryOrders board={board} initialQuery={q} />
}
