export const dynamic = "force-dynamic"

import { requireSummerVenue } from "@/lib/summer/summer-auth"
import { SummerVenueView } from "../SummerVenueView"

/** Burleigh's summer plan, for Vini (Burleigh sales grant) and owners. */
export default async function BurleighSummerPage() {
  const access = await requireSummerVenue("BURLEIGH")
  return <SummerVenueView venue="BURLEIGH" access={access} />
}
