export const dynamic = "force-dynamic"

import { FnPage } from "@/components/fn/ui"
import { DietaryGuide } from "@/components/fn/DietaryGuide"
import { db } from "@/lib/db"
import { requireMe } from "@/lib/fn/data"
import { FN_PATH } from "@/lib/fn/shared"

/** Dietary guide (Shawna's mockup "Dietary guide"): what each requirement gets instead, by function style. */
export default async function DietaryGuidePage() {
  const me = await requireMe()
  const rows = await db.fnGuide.findMany({ orderBy: [{ style: "asc" }, { sort: "asc" }] })
  return (
    <FnPage title="Dietary guide" sub="What each requirement gets instead, by function style. Order numbers use this automatically." back={FN_PATH} backLabel="Functions" narrow>
      <DietaryGuide manager={me.manager} entries={rows.map((g) => ({ id: g.id, style: g.style, requirement: g.requirement, note: g.note, sort: g.sort, updatedBy: g.updatedBy }))} />
    </FnPage>
  )
}
