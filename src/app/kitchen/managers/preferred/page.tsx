export const dynamic = "force-dynamic"

import type { Metadata } from "next"
import Link from "next/link"
import { KitchenBreadcrumb } from "@/components/kitchen/KitchenBreadcrumb"
import { PreferredSupplier } from "@/components/kitchen/PreferredSupplier"
import { requireFullManager } from "@/lib/manager-auth"
import { requirePage } from "@/lib/tier-auth"
import { SHEET_DATE, sheetRows } from "@/lib/where-to-order/sheet"

export const metadata: Metadata = { title: "Where to order it · Tarte" }

export default async function PreferredSupplierPage() {
  await requireFullManager("/kitchen/managers/preferred")
  // Senior tier and the copy-quiet list (src/lib/access/tiers.ts).
  await requirePage("/kitchen/managers/preferred")
  return (
    <div className="space-y-6">
      <KitchenBreadcrumb crumbs={[{ label: "Managers", href: "/kitchen/managers" }, { label: "Where to order it" }]} />
      <div className="px-1">
        <div className="tk-display leading-none text-[var(--tk-charcoal)]" style={{ fontSize: 40, fontWeight: 700, letterSpacing: "-0.025em" }}>
          Where to order it
        </div>
        <p className="mt-2 max-w-2xl text-[16px] leading-snug text-[var(--tk-ink-soft)]">
          Type a product. You get the supplier and pack we agreed to buy it from, and the
          dearer options we chose not to, with the difference per kilo or litre. Prices are the
          approved order-form prices ex GST; suppliers with no form (eggs, produce, meat, bread)
          show our latest invoice. What we were actually charged at each venue is on{" "}
          <Link href="/kitchen/prices" className="font-semibold underline">Price check</Link>.
          Our list of the biggest buys is below; the invoices are checked against it every Wednesday.
        </p>
      </div>
      <PreferredSupplier sheet={sheetRows()} sheetDate={SHEET_DATE} />
    </div>
  )
}
