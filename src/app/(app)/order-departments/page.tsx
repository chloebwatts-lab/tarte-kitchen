export const dynamic = "force-dynamic"

import {
  listDeptAssignments,
  listDeptOwners,
  listSupplierChannels,
  getSupplierSending,
} from "@/lib/actions/dept-orders"
import { OrderDepartmentsAdmin } from "@/components/order-departments-admin"
import { SupplierChannelsAdmin } from "@/components/supplier-channels-admin"

export default async function OrderDepartmentsPage() {
  const [owners, items, channels, sending] = await Promise.all([
    listDeptOwners(),
    listDeptAssignments(),
    listSupplierChannels(),
    getSupplierSending(),
  ])

  return (
    <div className="space-y-10">
      <OrderDepartmentsAdmin owners={owners} items={items} />
      <SupplierChannelsAdmin rows={channels} sending={sending} />
    </div>
  )
}
