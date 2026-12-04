export const dynamic = "force-dynamic"

import { FnPage } from "@/components/fn/ui"
import { EnquiryList } from "@/components/fn/EnquiryList"
import { db } from "@/lib/db"
import { readEnquiries, requireMe } from "@/lib/fn/data"
import { FN_PATH } from "@/lib/fn/shared"

const CLOSED = ["booked", "declined"]

/** Every enquiry, open first. Managers add, edit and turn one into a function. */
export default async function EnquiriesPage() {
  const me = await requireMe()
  const list = await readEnquiries(false)
  const extra = list.length ? await db.fnEnquiry.findMany({ where: { id: { in: list.map((e) => e.id) } }, select: { id: true, functionId: true, time: true } }) : []
  const byId = new Map(extra.map((x) => [x.id, x]))
  const enquiries = list
    .map((e) => ({ ...e, functionId: byId.get(e.id)?.functionId ?? "", time: byId.get(e.id)?.time ?? "" }))
    .sort((a, b) => Number(CLOSED.includes(a.status)) - Number(CLOSED.includes(b.status)) || (b.receivedAt || "").localeCompare(a.receivedAt || ""))
  const open = enquiries.filter((e) => !CLOSED.includes(e.status)).length
  return (
    <FnPage title="Enquiries" sub={`${open} open. Filled from hello@. Add one by hand when it came some other way.`} back={FN_PATH} backLabel="Functions" narrow>
      <EnquiryList enquiries={enquiries} manager={me.manager} />
    </FnPage>
  )
}
