export const dynamic = "force-dynamic"

import { requireSummerVenue } from "@/lib/summer/summer-auth"
import { SummerVenueView } from "../SummerVenueView"

/** Currumbin's summer plan, for Jose and owners. Quantities only. */
export default async function CurrumbinSummerPage() {
  const access = await requireSummerVenue("BEACH_HOUSE")
  return <SummerVenueView venue="BEACH_HOUSE" access={access} />
}
