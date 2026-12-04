export const dynamic = "force-dynamic"

import Link from "next/link"
import { FnPage } from "@/components/fn/ui"
import { Review, type ReviewEnquiry, type ReviewGroup } from "@/components/fn/Review"
import { getReview, whoAmI } from "@/lib/fn/data"
import { FN_PATH, clock, shortDay } from "@/lib/fn/shared"

/** Manager review (Shawna's mockup): open flags by function, then enquiries. Managers only. */

/** "Tue 1 Dec 9:14pm" in Brisbane, from an ISO time; "" when it is not one. */
function receivedLabel(at: string): string {
  if (!at) return ""
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/.test(at)
  const t = Date.parse(hasZone ? at : `${at.slice(0, 19)}+10:00`)
  if (Number.isNaN(t)) return ""
  const b = new Date(t + 10 * 3_600_000).toISOString()
  return `${shortDay(b.slice(0, 10))} ${clock(b.slice(11, 16))}`
}

export default async function ManagerReview() {
  const me = await whoAmI()
  if (!me?.manager) {
    return (
      <FnPage title="Manager review" back={FN_PATH} backLabel="Functions" narrow>
        <div className="fx-card">Managers only. Ask a manager, supervisor or owner to open this page.</div>
      </FnPage>
    )
  }
  const r = await getReview()
  const strip = (gs: typeof r.upcoming): ReviewGroup[] =>
    gs.map((g) => ({ fn: g.fn, flags: g.flags.map((f) => ({ id: f.id, functionId: f.functionId, kind: f.kind, reason: f.reason, detail: f.detail, fixes: f.fixes, link: f.link ?? "" })) }))
  const enquiries: ReviewEnquiry[] = r.enquiries.map((e) => ({
    id: e.id,
    name: e.name,
    eventType: e.eventType,
    pax: e.pax,
    date: e.date,
    dateText: e.dateText,
    space: e.space,
    status: e.status,
    statusWords: e.statusWords,
    notes: e.notes,
    receivedLabel: receivedLabel(e.receivedAt),
    threadId: e.threadId,
  }))
  return (
    <FnPage
      title="Manager review"
      sub="Managers only. Every action records the manager's name."
      back={FN_PATH}
      backLabel="Functions"
      actions={
        <>
          <Link href={`${FN_PATH}/calendar`} className="fx-pill">Calendar</Link>
          <Link href={`${FN_PATH}/invoices`} className="fx-pill">Invoices</Link>
        </>
      }
    >
      <Review upcoming={strip(r.upcoming)} past={strip(r.past)} enquiries={enquiries} />
    </FnPage>
  )
}
