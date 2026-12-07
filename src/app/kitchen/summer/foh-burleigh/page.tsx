export const dynamic = "force-dynamic"

import { requireSummerPage } from "@/lib/summer/summer-auth"
import { SummerVenueView } from "../SummerVenueView"

/** Burleigh front of house, for its front of house leads and owners. Quantities only. */
export default async function FohBurleighSummerPage() {
  const access = await requireSummerPage("FOH_BURLEIGH")
  return <SummerVenueView page="FOH_BURLEIGH" access={access} />
}
