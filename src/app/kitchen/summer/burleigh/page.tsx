export const dynamic = "force-dynamic"

import { requireSummerPage } from "@/lib/summer/summer-auth"
import { SummerVenueView } from "../SummerVenueView"

/** Burleigh kitchen page, for Vini (Burleigh sales grant) and owners. */
export default async function BurleighSummerPage() {
  const access = await requireSummerPage("BURLEIGH")
  return <SummerVenueView page="BURLEIGH" access={access} />
}
