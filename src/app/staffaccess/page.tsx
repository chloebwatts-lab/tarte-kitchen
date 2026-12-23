import { KitchenLogo } from "@/components/kitchen/KitchenLogo"
import { ToolGrid } from "@/components/kitchen/ToolGrid"
import { TOOL_GROUPS } from "@/lib/staff-tools"
import { mayTrustDevice } from "@/lib/person-auth"
import { getPerson, isOwnerDevice } from "@/lib/person-session"
import { getTier, isCopyQuiet } from "@/lib/tier-auth"
import { toolsForTier } from "@/lib/access/tiers"
import { copyVisibleTools } from "@/lib/manager-quiet"
import { forgetThisDevice, trustThisDevice } from "@/app/staff-login/actions"
import { headers } from "next/headers"
import { BarChart3, Sun, Wallet } from "lucide-react"
import { summerAccess } from "@/lib/summer/summer-auth"
import { summerTiles } from "@/lib/summer/plan"
import { capSectionsFor, COGS_TILE_HREF, COGS_TILE_SUB, COGS_TILE_TITLE } from "@/lib/summer/spend-caps"
import { mayOpenBurleighSales } from "@/lib/sales/burleigh-sales-auth"
import { BURLEIGH_SALES_HREF } from "@/lib/sales/burleigh-sales-access"
import { countNewSuggestions } from "@/lib/actions/pastry-suggestions"
import { suggestionBadge } from "@/lib/pastry-orders/suggest"
import type { GridTile } from "@/components/kitchen/ToolGrid"

export default async function StaffAccessPage() {
  const person = await getPerson()
  const owner = mayTrustDevice(person)
  const trusted = owner && (await isOwnerDevice())
  // The button is offered on an iPhone only: a venue iPad or computer never
  // stays signed in (Chloe, 24 Dec 2026). "Forget" still shows wherever it is on.
  const onPhone = /iPhone/i.test((await headers()).get("user-agent") ?? "")
  const canTrust = owner && (onPhone || trusted)
  // Tiles above the person's tier are not offered (src/lib/access/tiers.ts).
  const tier = await getTier()
  // Owners and managers: new Pastry Orders suggestions as a badge on its tile
  // (Shawna, 9 Dec 2026). Chloe gets no email per suggestion; this is where she sees them.
  const fresh = await countNewSuggestions().catch(() => null)
  const pastryBadge = fresh ? suggestionBadge(fresh.fresh, fresh.urgent) : ""
  const tiles = copyVisibleTools(
    toolsForTier(
      TOOL_GROUPS.map((g): GridTile => ({
        title: g.title,
        sub: g.sub,
        href: g.href ?? `/staffaccess/${g.slug}`,
        icon: g.icon,
        locked: g.locked,
        badge: g.slug === "pastry-orders" ? pastryBadge : undefined,
      })),
      tier
    ),
    await isCopyQuiet()
  )
  // Named grant, not a tier: Burleigh's basic daily sales (Chloe, 23 Nov 2026).
  if (await mayOpenBurleighSales()) {
    tiles.push({ title: "Burleigh sales", sub: "Today so far and the last two weeks, from Square", href: BURLEIGH_SALES_HREF, icon: BarChart3, locked: false })
  }
  // Named grant: the Christmas to mid January plan, per venue (Chloe, 7 Dec 2026).
  // Burleigh and Currumbin each get their own tile (Chloe, 7 Dec 2026).
  const summer = await summerAccess()
  for (const t of summerTiles(summer)) {
    tiles.push({ title: t.title, sub: t.sub, href: t.href, icon: Sun, locked: false })
  }
  // Named grant: Currumbin's spend caps and live count, for Jose and Jess (Chloe, 21 Dec 2026).
  if (capSectionsFor(summer).length > 0) {
    tiles.push({ title: COGS_TILE_TITLE, sub: COGS_TILE_SUB, href: COGS_TILE_HREF, icon: Wallet, locked: false })
  }
  return (
    <div className="relative min-h-screen overflow-hidden" style={{ background: "var(--tk-sage)" }}>
      <div className="flex items-center justify-between px-8 pt-8 md:px-12">
        <KitchenLogo onDark />
      </div>
      <div className="px-8 pt-10 pb-6 text-center md:px-12 md:pt-14">
        <h1 className="tk-display mx-auto leading-none text-white" style={{ fontSize: "clamp(48px, 8vw, 80px)", fontWeight: 600, letterSpacing: "-0.035em" }}>
          Staff tools
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-[19px] leading-snug" style={{ color: "rgba(255,255,255,0.85)" }}>
          Pick what you&apos;re here to do. Bookmark this page.
        </p>
      </div>
      <div className="mx-auto max-w-[1100px] px-6 pb-12 md:px-12">
        <ToolGrid tiles={tiles} big />
        {canTrust && (
          <form action={trusted ? forgetThisDevice : trustThisDevice} className="mt-6 text-center">
            <button
              type="submit"
              className="rounded-full px-5 py-2.5 text-[14px] font-semibold text-white"
              style={{ background: "rgba(255,255,255,0.22)" }}
            >
              {trusted ? "This phone stays signed in. Tap to forget this phone" : "Keep me signed in on this phone"}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
