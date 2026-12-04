export const dynamic = "force-dynamic"

import type { Metadata } from "next"
import { requirePage } from "@/lib/tier-auth"
import { getStaffAskKb } from "@/lib/ask/staff-db"
import { AskAnything } from "@/components/kitchen/AskAnything"
import { KitchenBreadcrumb } from "@/components/kitchen/KitchenBreadcrumb"

// Staff procedures and names: never indexed.
export const metadata: Metadata = {
  title: "Ask me anything",
  robots: { index: false, follow: false, nocache: true },
}

/**
 * Ask me anything for everyone on Staff tools (Chloe, 4 Dec 2026). Read
 * only. Only answers an owner has let staff see, that are not waiting on an
 * owner and have no open note, ever leave the server (src/lib/ask/staff.ts).
 * The managers' copy, with editing, is /kitchen/managers/ask.
 */
export default async function StaffAskPage() {
  await requirePage("/kitchen/ask")
  const kb = await getStaffAskKb()
  return (
    <div className="space-y-5">
      <KitchenBreadcrumb crumbs={[{ label: "Staff tools", href: "/staffaccess" }, { label: "Ask me anything" }]} />
      <div className="px-1">
        <div className="tk-display leading-none text-[var(--tk-charcoal)]" style={{ fontSize: "clamp(32px, 7vw, 44px)", fontWeight: 700, letterSpacing: "-0.025em" }}>
          Ask me anything
        </div>
        <p className="mt-2 text-[16px] text-[var(--tk-ink-soft)]">
          Type a question about Tarte, from a customer or the team. The answer, or who to ask. Staff only.
        </p>
      </div>
      <AskAnything kb={kb} owner={false} staffView uploadedBy="" uploadedAt={null} previousBuilt={null} />
    </div>
  )
}
