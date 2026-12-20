export const dynamic = "force-dynamic"

import { redirect } from "next/navigation"
import { KitchenBreadcrumb } from "@/components/kitchen/KitchenBreadcrumb"
import { TIER_LANDING } from "@/lib/access/tiers"
import { summerAccess } from "@/lib/summer/summer-auth"
import { capSectionsFor, COGS_TILE_TITLE } from "@/lib/summer/spend-caps"
import { SpendCapPanel } from "../SpendCapPanel"

/**
 * Currumbin COGS: the most each section may order in each big week and what
 * has been invoiced so far (Chloe, 21 Dec 2026). Jose sees the kitchen, Jess
 * pastry, owners both; anyone else lands back on Staff tools. Supplier
 * dollars only.
 */
export default async function CurrumbinCogsPage() {
  const sections = capSectionsFor(await summerAccess())
  if (sections.length === 0) redirect(TIER_LANDING)
  const both = sections.length > 1
  return (
    <div className="mx-auto max-w-[960px] space-y-6 pb-16">
      <KitchenBreadcrumb crumbs={[{ label: "Staff tools", href: "/staffaccess" }, { label: COGS_TILE_TITLE }]} />
      <div className="px-1">
        <h1 className="tk-display leading-none text-[var(--tk-charcoal)]" style={{ fontSize: "clamp(36px, 6vw, 52px)", fontWeight: 700, letterSpacing: "-0.025em" }}>
          {COGS_TILE_TITLE}
        </h1>
      </div>
      {sections.map((s) => (
        <SpendCapPanel key={s} section={s} title={both ? (s === "PASTRY" ? "Pastry: what we can spend" : "Kitchen: what we can spend") : undefined} />
      ))}
    </div>
  )
}
