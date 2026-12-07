export const dynamic = "force-dynamic"

import { requireSummerPage } from "@/lib/summer/summer-auth"
import { SummerVenueView } from "../SummerVenueView"

/** Currumbin kitchen page, for Jose and owners. Quantities only. */
export default async function CurrumbinSummerPage() {
  const access = await requireSummerPage("BEACH_HOUSE")
  return <SummerVenueView page="BEACH_HOUSE" access={access} />
}
