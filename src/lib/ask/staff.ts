/**
 * Ask me anything for all staff (Chloe, 4 Dec 2026): what /kitchen/ask may
 * show. Plain server code, never a server action, so nothing here can be
 * called from a browser. The database query already leaves hidden answers
 * out; staffKb filters again so a slip in either one still hides them.
 */

import { revDate, rowToItem, staffKb, type AnswerRow, type AskKbData } from "@/lib/ask/kb"

export interface StaffSource {
  /** Answer rows, already narrowed by the database to staff ones. */
  rows: () => Promise<(AnswerRow & { updatedAt: Date })[]>
  /** The role to name list from the newest ask_kb copy. */
  people: () => Promise<Record<string, string>>
}

/** The staff page's answers, or null when there are none to show. */
export async function loadStaffKb(src: StaffSource): Promise<AskKbData | null> {
  const rows = await src.rows()
  if (!rows.length) return null
  const latest = rows.reduce((m, r) => (r.updatedAt > m ? r.updatedAt : m), rows[0].updatedAt)
  const kb = staffKb(rows.map(rowToItem), await src.people(), revDate(latest))
  return kb.items.length ? kb : null
}
