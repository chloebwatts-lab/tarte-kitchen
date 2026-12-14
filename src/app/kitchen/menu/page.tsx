export const dynamic = "force-dynamic"

import { db } from "@/lib/db"
import { requirePage } from "@/lib/tier-auth"
import { personIsManager } from "@/lib/person-session"
import { KitchenBreadcrumb } from "@/components/kitchen/KitchenBreadcrumb"
import { MenuGuide } from "@/components/kitchen/MenuGuide"

/**
 * Menu guide (Chloe, 14 Dec 2026): one card per dish for Currumbin front of
 * house. What to say, where it is from, what can swap, what to offer with
 * it, what to drink, and the allergens. Dishes are in src/lib/menu-guide.
 */
export default async function MenuGuidePage() {
  await requirePage("/kitchen/menu")
  const [uploaded, manager] = await Promise.all([
    db.menuGuidePhoto.findMany({ select: { slug: true, url: true } }),
    personIsManager(),
  ])
  const photos: Record<string, string> = {}
  for (const p of uploaded) photos[p.slug] = p.url

  return (
    <div className="space-y-5">
      <KitchenBreadcrumb crumbs={[{ label: "Menu guide" }]} />
      <div className="px-1">
        <div className="tk-display leading-none text-[var(--tk-charcoal)]" style={{ fontSize: 44, fontWeight: 700, letterSpacing: "-0.025em" }}>
          Menu guide
        </div>
        <p className="mt-2 text-[17px] text-[var(--tk-ink-soft)]">Currumbin. Every dish on one card.</p>
      </div>
      <MenuGuide uploaded={photos} canAddPhoto={manager} />
    </div>
  )
}
