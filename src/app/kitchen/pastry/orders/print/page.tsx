export const dynamic = "force-dynamic"

import { PrintNow } from "@/components/kitchen/PrintNow"
import { PRINT_CSS, PastryPrintBody, printTitle } from "@/components/kitchen/PastryPrintBody"
import { getPastryPrintLines } from "@/lib/actions/pastry-orders"
import { parsePrintRequest, printDays } from "@/lib/pastry-orders/print"
import { brisbaneDay } from "@/lib/pastry-orders/shared"
import { loadItemMerges } from "@/lib/pastry-orders/item-names-store"

/**
 * Pastry Orders printouts (Shawna, 2 Dec 2026): a clean A4 page with only
 * the list, no buttons or menus, that opens the print box by itself (Save as
 * PDF lives there too). Picked from Print in the Pastry Orders menu. The bar
 * with Back and Print never prints. Rules: src/lib/pastry-orders/print.ts;
 * the page itself: src/components/kitchen/PastryPrintBody.tsx.
 */
export default async function PastryPrintPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const req = parsePrintRequest(await searchParams, brisbaneDay())
  const { from, to } = printDays(req)
  const [data, merges] = await Promise.all([getPastryPrintLines(from, to), loadItemMerges()])
  return (
    <div className="pp">
      <style dangerouslySetInnerHTML={{ __html: PRINT_CSS }} />
      <PrintNow backHref="/kitchen/pastry/orders" title={printTitle(req)} />
      <PastryPrintBody req={req} lines={data.lines} now={new Date()} merges={merges} />
    </div>
  )
}
