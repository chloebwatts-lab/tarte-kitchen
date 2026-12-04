export const dynamic = "force-dynamic"

import { redirect } from "next/navigation"
import { KitchenBreadcrumb } from "@/components/kitchen/KitchenBreadcrumb"
import { CakeOrders } from "@/components/kitchen/CakeOrders"
import { getCakeBoard } from "@/lib/actions/cake-orders"
import { isManagerRole } from "@/lib/person-auth"
import { getPerson, isOwnerSession } from "@/lib/person-session"
import { CAKE_ORDERS_RETIRED, isCakeVenue } from "@/lib/cakes/shared"

/**
 * Cake orders (Shawna, 26 Nov 2026). Every venue by default: one list for
 * pastry and the counter. Retired 4 Dec 2026 (Pastry Orders took over): a
 * read-only archive that only managers, supervisors and owners can open;
 * anyone else, and any old link or alert, lands on Pastry Orders.
 */
export default async function CakeOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  if (CAKE_ORDERS_RETIRED) {
    const person = await getPerson()
    const manager = person ? isManagerRole(person.role) : await isOwnerSession()
    if (!manager) redirect("/kitchen/pastry/orders")
  }
  const sp = await searchParams
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : null)
  const view = one("view") === "past" ? "past" : "upcoming"
  const atRaw = one("at")
  const at = isCakeVenue(atRaw) ? atRaw : null
  const board = await getCakeBoard(view)

  return (
    <div className="space-y-6">
      <KitchenBreadcrumb
        crumbs={[
          { label: "Staff tools", href: "/staffaccess" },
          { label: "Pastry", href: "/kitchen/pastry" },
          { label: CAKE_ORDERS_RETIRED ? "Cake orders archive" : "Cake orders" },
        ]}
      />
      <div className="px-1">
        <div className="tk-display leading-none text-[var(--tk-charcoal)]" style={{ fontSize: 44, fontWeight: 700, letterSpacing: "-0.025em" }}>
          {CAKE_ORDERS_RETIRED ? "Cake orders archive" : "Cake orders"}
        </div>
        <p className="mt-2 text-[16px] leading-snug text-[var(--tk-ink-soft)]">
          {CAKE_ORDERS_RETIRED
            ? "The old list, read only. Managers can look back at it here."
            : "Cakes, pies, tarts and pre-orders being picked up, by day. Website orders come in by themselves; add counter, phone and function orders here."}
        </p>
      </div>
      <CakeOrders board={board} view={view} at={at} openId={one("open")} orderRef={one("order")} readOnly={CAKE_ORDERS_RETIRED} />
    </div>
  )
}
