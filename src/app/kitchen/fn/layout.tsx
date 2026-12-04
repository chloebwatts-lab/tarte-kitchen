import type { Metadata } from "next"
import { requirePage } from "@/lib/tier-auth"

export const metadata: Metadata = { title: "Functions" }

/**
 * Functions, rebuilt from Georgia Rodney's app (Shawna, 2 Dec 2026). Owners
 * only (OWNER_PREFIXES in src/lib/access/tiers.ts: Chloe, Shawna, the office
 * login) until Shawna says yes to the first-import flag report. No alerts and
 * no Shifts feed come from it until then.
 */
export default async function FunctionsLayout({ children }: { children: React.ReactNode }) {
  await requirePage("/kitchen/fn")
  return children
}
