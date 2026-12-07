export const dynamic = "force-dynamic"

import { redirect } from "next/navigation"
import { requireSummer } from "@/lib/summer/summer-auth"
import { summerTiles } from "@/lib/summer/plan"

/** The old one-page address: each venue has its own page now, so go to the first one this person may open. */
export default async function SummerPlanPage() {
  const access = await requireSummer()
  const first = summerTiles(access)[0]
  redirect(first ? first.href : "/staffaccess")
}
