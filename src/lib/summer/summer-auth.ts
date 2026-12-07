import { redirect } from "next/navigation"
import { mayTrustDevice } from "@/lib/person-auth"
import { getPerson, isOwnerDevice, isOwnerSession } from "@/lib/person-session"
import { mayOpenBurleighSales } from "@/lib/sales/burleigh-sales-auth"
import { TIER_LANDING } from "@/lib/access/tiers"
import { isSummerCurrumbinPerson, isSummerFohBurleighPerson, isSummerFohCurrumbinPerson, isSummerPastryPerson, mayOpenSummer, mayOpenSummerPage, type SummerAccess, type SummerPage } from "@/lib/summer/plan"

/** What the signed-in person may see of the summer plan (see plan.ts). */
export async function summerAccess(): Promise<SummerAccess> {
  const person = await getPerson()
  const owner = (await isOwnerSession()) || (await isOwnerDevice()) || mayTrustDevice(person)
  if (owner) return { owner: true, burleigh: true, currumbin: true, pastry: true, fohBurleigh: true, fohCurrumbin: true }
  const who = person ? { id: person.id, name: person.name } : null
  return {
    owner: false,
    burleigh: await mayOpenBurleighSales(),
    currumbin: isSummerCurrumbinPerson(who),
    pastry: isSummerPastryPerson(who),
    fohBurleigh: isSummerFohBurleighPerson(who),
    fohCurrumbin: isSummerFohCurrumbinPerson(who),
  }
}

/** Top of the page: anyone else lands back on Staff tools with nothing said. */
export async function requireSummer(): Promise<SummerAccess> {
  const a = await summerAccess()
  if (!mayOpenSummer(a)) redirect(TIER_LANDING)
  return a
}

/** One page: owners or that page's grant; anyone else lands back on Staff tools. */
export async function requireSummerPage(page: SummerPage): Promise<SummerAccess> {
  const a = await summerAccess()
  if (!mayOpenSummerPage(a, page)) redirect(TIER_LANDING)
  return a
}
