import { redirect } from "next/navigation"
import { getPerson } from "@/lib/person-session"
import { isManagerAuthed, requireManager } from "@/lib/manager-auth"
import { QUIET_LANDING } from "@/lib/manager-quiet"
import { isChloe, mayUseImprove } from "@/lib/kitchen-requests"

/**
 * Who is on Ask Claude + changes (/kitchen/managers/improve): Chloe or
 * Shawna on her own sign in, with the Managers area open on this device
 * (password, or a trusted phone). Pure rules in src/lib/kitchen-requests.ts.
 * The office login on its own is not enough: a question and a change belong
 * to a named person.
 */
export interface ImproveViewer {
  id: string
  name: string
  isChloe: boolean
}

export async function getImproveViewer(): Promise<ImproveViewer | null> {
  const person = await getPerson()
  if (!person || !mayUseImprove(person)) return null
  if (!(await isManagerAuthed())) return null
  return { id: person.id, name: person.name, isChloe: isChloe(person) }
}

/** Top of the page: the managers password first, then the person; anyone else lands on the Managers hub. */
export async function requireImproveViewer(next: string): Promise<ImproveViewer> {
  await requireManager(next)
  const v = await getImproveViewer()
  if (!v) redirect(QUIET_LANDING)
  return v
}

/** Top of every action: throws in plain words rather than redirecting. */
export async function assertImproveViewer(): Promise<ImproveViewer> {
  const v = await getImproveViewer()
  if (!v) throw new Error("This is for Chloe and Shawna, signed in as themselves")
  return v
}
