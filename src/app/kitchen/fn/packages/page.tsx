export const dynamic = "force-dynamic"

import { FnPage } from "@/components/fn/ui"
import { PackagesEditor } from "@/components/fn/PackagesEditor"
import { db } from "@/lib/db"
import { requireMe } from "@/lib/fn/data"
import { FN_PATH } from "@/lib/fn/shared"

/** Function packages (Shawna's mockup "Packages"): menus and prices to show clients; managers edit them and their order lists. */
export default async function PackagesPage() {
  const me = await requireMe()
  const [packages, ratios] = await Promise.all([
    db.fnPackage.findMany({ where: me.manager ? {} : { hidden: false }, orderBy: [{ sort: "asc" }, { name: "asc" }] }),
    me.manager ? db.fnRatio.findMany({ orderBy: [{ style: "asc" }, { sort: "asc" }] }) : Promise.resolve([]),
  ])
  return (
    <FnPage title="Packages" sub="Menus and prices to show clients. Each package also sets the order numbers." back={FN_PATH} backLabel="Functions" narrow>
      <PackagesEditor
        manager={me.manager}
        packages={packages.map((p) => ({ id: p.id, name: p.name, description: p.description, price: p.price, unit: p.unit, category: p.category, sort: p.sort, hidden: p.hidden, updatedBy: p.updatedBy }))}
        ratios={ratios.map((r) => ({ id: r.id, style: r.style, category: r.category, item: r.item, ratio: r.ratio, role: r.role, allergens: r.allergens, allergensConfirmed: r.allergensConfirmed, optional: r.optional, sort: r.sort, updatedBy: r.updatedBy }))}
      />
    </FnPage>
  )
}
