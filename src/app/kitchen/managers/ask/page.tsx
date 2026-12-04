export const dynamic = "force-dynamic"

import type { Metadata } from "next"
import { requireManager } from "@/lib/manager-auth"
import { hasTier } from "@/lib/tier-auth"
import { getAskKb } from "@/lib/actions/ask"
import { AskAnything } from "@/components/kitchen/AskAnything"
import { KitchenBreadcrumb } from "@/components/kitchen/KitchenBreadcrumb"

// Internal procedures, staff names and supplier details: never indexed.
export const metadata: Metadata = {
  title: "Ask me anything",
  robots: { index: false, follow: false, nocache: true },
}

export default async function AskPage() {
  await requireManager("/kitchen/managers/ask")
  const [kb, owner] = await Promise.all([getAskKb(), hasTier("OWNER")])
  return (
    <div className="space-y-5">
      <KitchenBreadcrumb crumbs={[{ label: "Managers", href: "/kitchen/managers" }, { label: "Ask me anything" }]} />
      <div className="px-1">
        <div className="tk-display leading-none text-[var(--tk-charcoal)]" style={{ fontSize: "clamp(32px, 7vw, 44px)", fontWeight: 700, letterSpacing: "-0.025em" }}>
          Ask me anything
        </div>
        <p className="mt-2 text-[16px] text-[var(--tk-ink-soft)]">
          Type a question from a customer, an email or the team. The best answer, and who to ask. Staff only.
        </p>
      </div>
      <AskAnything
        kb={kb.data}
        owner={owner}
        editable={kb.editable}
        uploadedBy={kb.uploadedBy}
        uploadedAt={kb.uploadedAt}
        previousBuilt={kb.previousBuilt}
      />
    </div>
  )
}
