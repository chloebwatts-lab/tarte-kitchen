import { getPerson, isOwnerSession } from "@/lib/person-session"
import { mayManageSuggestions } from "./suggest"

/**
 * Who is looking at Pastry Orders suggestions: the person signed in (their
 * own name goes on what they send), or the office login, which counts as an
 * owner. `manage` = sees every suggestion and sets status and reply.
 */
export interface SuggestViewer {
  id: string
  name: string
  manage: boolean
}

export async function getSuggestViewer(): Promise<SuggestViewer | null> {
  const p = await getPerson()
  if (p) return { id: p.id, name: p.name, manage: mayManageSuggestions(p.role) }
  if (await isOwnerSession()) return { id: "office", name: "Office", manage: true }
  return null
}
