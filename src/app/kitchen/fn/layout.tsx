import type { Metadata } from "next"
import { requirePage } from "@/lib/tier-auth"

export const metadata: Metadata = { title: "Functions" }

/**
 * Functions, rebuilt from Georgia Rodney's app (Shawna, 2 Dec 2026). Side by
 * side with her app for a week: supervisors, managers and owners only
 * (SENIOR in src/lib/access/tiers.ts) until Shawna says the numbers match.
 */
export default async function FunctionsLayout({ children }: { children: React.ReactNode }) {
  await requirePage("/kitchen/fn")
  return children
}
