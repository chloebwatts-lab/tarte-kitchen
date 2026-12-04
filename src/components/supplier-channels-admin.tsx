"use client"

import { useState, useTransition } from "react"
import { setSupplierChannel, type SupplierChannelRow } from "@/lib/actions/dept-orders"
import { CHANNEL_LABEL, ORDER_CHANNELS } from "@/lib/ordering/channels"

/**
 * How each supplier takes our orders, for the order sheet. Email is the
 * only channel the app sends on, and only to the order address here, never
 * to the address the invoices come from (shown so nobody mixes them up).
 * Everything else the chef places himself and taps Placed.
 */
export function SupplierChannelsAdmin({ rows: initial }: { rows: SupplierChannelRow[] }) {
  const [rows, setRows] = useState(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saved, setSaved] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  function update(id: string, patch: Partial<SupplierChannelRow>) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  }

  function save(row: SupplierChannelRow) {
    startTransition(async () => {
      const res = await setSupplierChannel({
        supplierId: row.id,
        orderChannel: row.orderChannel,
        orderEmail: row.orderEmail,
        orderNote: row.orderNote,
      })
      setErrors((e) => {
        const next = { ...e }
        if (res.ok) delete next[row.id]
        else next[row.id] = res.error ?? "Couldn't save"
        return next
      })
      if (res.ok) setSaved(row.id)
    })
  }

  return (
    <div className="space-y-3">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        How each supplier takes orders
      </h2>
      <p className="text-sm text-muted-foreground">
        The order sheet emails a supplier only when it is set to email with an order address. Everyone
        else, the chef places in their app or by phone and taps Placed.
      </p>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50">
            <tr>
              <th className="px-4 py-2.5 text-left font-medium">Supplier</th>
              <th className="px-4 py-2.5 text-left font-medium">Orders by</th>
              <th className="px-4 py-2.5 text-left font-medium">Order email</th>
              <th className="px-4 py-2.5 text-left font-medium">Note for the chef</th>
              <th className="px-4 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t align-top">
                <td className="px-4 py-2.5">
                  <div className="font-medium">{r.name}</div>
                  {r.invoiceEmail ? (
                    <div className="text-xs text-muted-foreground">Invoices from {r.invoiceEmail}</div>
                  ) : null}
                </td>
                <td className="px-4 py-2.5">
                  <select
                    value={r.orderChannel ?? ""}
                    onChange={(e) => update(r.id, { orderChannel: e.target.value || null })}
                    className="rounded-md border bg-background px-2 py-1.5"
                  >
                    <option value="">Not confirmed</option>
                    {ORDER_CHANNELS.map((c) => (
                      <option key={c} value={c}>
                        {CHANNEL_LABEL[c]}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-4 py-2.5">
                  <input
                    value={r.orderEmail ?? ""}
                    onChange={(e) => update(r.id, { orderEmail: e.target.value })}
                    placeholder={r.orderChannel === "EMAIL" ? "orders@..." : "Only for email"}
                    className="w-56 rounded-md border bg-background px-2 py-1.5"
                  />
                </td>
                <td className="px-4 py-2.5">
                  <input
                    value={r.orderNote ?? ""}
                    onChange={(e) => update(r.id, { orderNote: e.target.value })}
                    placeholder="Order in the Fresho app"
                    className="w-72 rounded-md border bg-background px-2 py-1.5"
                  />
                  {errors[r.id] ? <div className="mt-1 text-xs text-red-600">{errors[r.id]}</div> : null}
                </td>
                <td className="px-4 py-2.5 text-right">
                  <button onClick={() => save(r)} className="rounded-md border px-3 py-1.5 font-medium hover:bg-muted">
                    {saved === r.id && !errors[r.id] ? "Saved" : "Save"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
