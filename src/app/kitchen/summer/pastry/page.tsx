export const dynamic = "force-dynamic"

import { requireSummerPage } from "@/lib/summer/summer-auth"
import { SummerVenueView } from "../SummerVenueView"

/** Pastry at both venues, for Jess and owners. Quantities only. */
export default async function PastrySummerPage() {
  const access = await requireSummerPage("PASTRY")
  return <SummerVenueView page="PASTRY" access={access} />
}
