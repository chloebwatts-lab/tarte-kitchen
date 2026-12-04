/**
 * Ask me anything: the Export to Excel backup (4 Dec 2026). Pure part, so
 * the columns can be tested. The route builds the workbook from these.
 */

import type { AskContact, AskItem } from "@/lib/ask/kb"

export interface Sheet {
  name: string
  columns: { header: string; width: number }[]
  rows: string[][]
}

export interface ExportAnswer extends AskItem {
  updatedBy: string
  updatedAt: string
}

const STATUS_WORD: Record<string, string> = { Verified: "Confirmed", Draft: "Not yet confirmed", "Needs owner check": "Waiting on Chloe or Shawna" }

export function answerSheet(items: ExportAnswer[]): Sheet {
  return {
    name: "Answers",
    columns: [
      { header: "ID", width: 8 },
      { header: "Topic", width: 26 },
      { header: "Venue", width: 13 },
      { header: "Question", width: 48 },
      { header: "Answer", width: 80 },
      { header: "Who to ask", width: 20 },
      { header: "Status", width: 13 },
      { header: "Status in words", width: 24 },
      { header: "Checked", width: 11 },
      { header: "Confirmed by", width: 16 },
      { header: "Open note", width: 40 },
      // The owner's switch. Staff still never see an answer while it needs an
      // owner check or has an open note.
      { header: "Staff switch", width: 11 },
      { header: "Search words", width: 40 },
      { header: "From", width: 10 },
      { header: "Last changed by", width: 18 },
      { header: "Last changed", width: 12 },
    ],
    rows: items.map((it) => [
      it.id, it.cat, it.venue, it.q, it.a, it.who, it.st, STATUS_WORD[it.st] ?? it.st, it.rev, it.by ?? "", it.open ?? "", it.staff === true ? "Yes" : "No", it.kw, it.src,
      it.updatedBy, it.updatedAt,
    ]),
  }
}

export function contactSheet(contacts: AskContact[], people: Record<string, string>): Sheet[] {
  return [
    {
      name: "Who to ask",
      columns: [{ header: "Role", width: 30 }, { header: "Name", width: 30 }, { header: "How to reach", width: 40 }, { header: "When", width: 60 }],
      rows: contacts.map((c) => [c.role, c.name, c.reach, c.when]),
    },
    {
      name: "People",
      columns: [{ header: "Who to ask (as in the answers)", width: 30 }, { header: "Name shown", width: 30 }],
      rows: Object.entries(people),
    },
  ]
}

export function exportFileName(d: Date): string {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane", year: "numeric", month: "2-digit", day: "2-digit" }).format(d)
  return `Ask me anything ${day}.xlsx`
}
