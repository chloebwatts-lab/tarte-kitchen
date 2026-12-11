import { getPerson, isOwnerSession } from "@/lib/person-session"
import { mayUseSuggestions } from "./suggest"

/**
 * Who is looking at Pastry Orders suggestions: Shawna or Chloe on their own
 * sign in (their name goes on what they send), or the office login (Chloe).
 * Anyone else signed in gets null: no form, no list, no photos (Shawna,
 * 11 Dec 2026). `manage` = sees every suggestion and sets status and reply.
 */
export interface SuggestViewer {
  id: string
  name: string
  manage: boolean
}

export async function getSuggestViewer(): Promise<SuggestViewer | null> {
  const p = await getPerson()
  if (p) return mayUseSuggestions(p) ? { id: p.id, name: p.name, manage: true } : null
  if (await isOwnerSession()) return { id: "office", name: "Office", manage: true }
  return null
}
