export const dynamic = "force-dynamic"

import { requireSummerPage } from "@/lib/summer/summer-auth"
import { SummerVenueView } from "../SummerVenueView"

/** Currumbin front of house, for its front of house leads and owners. Quantities only. */
export default async function FohCurrumbinSummerPage() {
  const access = await requireSummerPage("FOH_CURRUMBIN")
  return <SummerVenueView page="FOH_CURRUMBIN" access={access} />
}
