export const dynamic = "force-dynamic"

import type { Metadata } from "next"
import { requireImproveViewer } from "@/lib/improve-auth"
import { IMPROVE_HREF } from "@/lib/kitchen-requests"
import { listKitchenRequests } from "@/lib/actions/kitchen-requests"
import { listClaudeThreads } from "@/lib/actions/claude-ask"
import { ImproveKitchen } from "@/components/kitchen/ImproveKitchen"
import { KitchenBreadcrumb } from "@/components/kitchen/KitchenBreadcrumb"

export const metadata: Metadata = {
  title: "Ask Claude",
  robots: { index: false, follow: false, nocache: true },
}

/**
 * Ask Claude + changes (Shawna, 3 Dec 2026). Chloe and Shawna only, on
 * their own sign in, with the Managers area open (src/lib/improve-auth.ts).
 * Ask Claude a question (answered live, read only), ask for a change to the
 * app, and see where each one is. Chloe says yes or no to held ones here.
 */
export default async function ImprovePage() {
  const viewer = await requireImproveViewer(IMPROVE_HREF)
  const [data, askThreads] = await Promise.all([listKitchenRequests(), listClaudeThreads()])
  return (
    <div className="space-y-5">
      <KitchenBreadcrumb crumbs={[{ label: "Managers", href: "/kitchen/managers" }, { label: "Ask Claude" }]} />
      <div className="mx-auto max-w-[760px] px-1">
        <div className="tk-display leading-none text-[var(--tk-charcoal)]" style={{ fontSize: "clamp(32px, 7vw, 44px)", fontWeight: 700, letterSpacing: "-0.025em" }}>
          Ask Claude, or ask for a change
        </div>
        <p className="mt-2 text-[16px] text-[var(--tk-ink-soft)]">
          Questions about the app and its numbers, and changes you want made. Only you and {viewer.isChloe ? "Shawna" : "Chloe"} can open this.
        </p>
      </div>
      <ImproveKitchen data={data} viewer={{ id: viewer.id, isChloe: viewer.isChloe }} askThreads={askThreads} />
    </div>
  )
}
