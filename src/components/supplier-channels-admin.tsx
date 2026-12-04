"use client"

import { useState, useTransition } from "react"
import { setSupplierChannel, setSupplierSending, type SupplierChannelRow } from "@/lib/actions/dept-orders"
import { CHANNEL_LABEL, ORDER_CHANNELS } from "@/lib/ordering/channels"

/**
 * How each supplier takes orders, for the order sheet, and the one switch
 * that lets the app email supplier orders at all. Email is the only channel
 * the app sends on, and only to the order address here (cc too), never to
 * the address the invoices come from (shown so nobody mixes them up).
 * Everything else, the chef places in their app or by phone and taps Placed.
 */
export function SupplierChannelsAdmin({
  rows: initial,
  sending: initialSending,
}: {
  rows: SupplierChannelRow[]
  sending: { live: boolean; since: string | null; forcedOff: boolean }
}) {
  const [rows, setRows] = useState(initial)
  const [sending, setSending] = useState(initialSending)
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
        orderCc: row.orderCc,
        orderCutoff: row.orderCutoff,
        cutoffSameDay: row.cutoffSameDay,
        orderSendMode: row.orderSendMode,
        orderBatchAt: row.orderBatchAt,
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

  function toggleSending() {
    const goLive = !sending.live
    if (goLive && !window.confirm("Switch supplier emails on? From now, every section that approves sends its email suppliers their order for real.")) return
    startTransition(async () => {
      const r = await setSupplierSending({ live: goLive })
      if (!r.ok) {
        window.alert(r.error ?? "Couldn't change it")
        return
      }
      setSending({ live: goLive, since: goLive ? new Date().toISOString() : null, forcedOff: sending.forcedOff })
    })
  }

  return (
    <div className="space-y-3">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        How each supplier takes orders
      </h2>

      <div className="flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3">
        <div className="min-w-0 flex-1 text-sm">
          <div className="font-semibold">
            Supplier emails: {sending.live ? "ON" : "test mode"}
            {sending.forcedOff ? " (held off on the server)" : ""}
          </div>
          <div className="text-muted-foreground">
            {sending.live
              ? `Approved sections are emailed to their suppliers automatically${sending.since ? ` (on since ${new Date(sending.since).toLocaleString("en-AU", { timeZone: "Australia/Brisbane", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })})` : ""}.`
              : "Nothing is emailed to any supplier. Chefs place orders the usual way and tap Placed; Send shows the email that would go."}
          </div>
        </div>
        <button onClick={toggleSending} className="rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted">
          {sending.live ? "Switch to test mode" : "Switch on"}
        </button>
      </div>

      <p className="text-sm text-muted-foreground">
        Email suppliers get their order as soon as a section approves, or once a day at their send time (Bidfood 15:30,
        for its 16:00 cut-off). Everyone else, the chef places in their app or by phone and taps Placed. Times are 24-hour, Brisbane.
      </p>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50">
            <tr>
              <th className="px-4 py-2.5 text-left font-medium">Supplier</th>
              <th className="px-4 py-2.5 text-left font-medium">Orders by</th>
              <th className="px-4 py-2.5 text-left font-medium">Order email and cc</th>
              <th className="px-4 py-2.5 text-left font-medium">Cut-off and send</th>
              <th className="px-4 py-2.5 text-left font-medium">Note for the chef</th>
              <th className="px-4 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t align-top">
                <td className="px-4 py-2.5">
                  <div className="font-medium">{r.name}</div>
                  {r.venuesText ? <div className="text-xs text-muted-foreground">{r.venuesText}</div> : null}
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
                <td className="space-y-1.5 px-4 py-2.5">
                  <input
                    value={r.orderEmail ?? ""}
                    onChange={(e) => update(r.id, { orderEmail: e.target.value })}
                    placeholder={r.orderChannel === "EMAIL" ? "orders@..." : "Only for email"}
                    className="block w-56 rounded-md border bg-background px-2 py-1.5"
                  />
                  <input
                    value={r.orderCc ?? ""}
                    onChange={(e) => update(r.id, { orderCc: e.target.value })}
                    placeholder="cc (optional)"
                    className="block w-56 rounded-md border bg-background px-2 py-1.5"
                  />
                </td>
                <td className="space-y-1.5 px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <input
                      value={r.orderCutoff ?? ""}
                      onChange={(e) => update(r.id, { orderCutoff: e.target.value })}
                      placeholder="16:00"
                      className="w-20 rounded-md border bg-background px-2 py-1.5"
                      aria-label="Cut-off"
                    />
                    <label className="flex items-center gap-1 text-xs text-muted-foreground">
                      <input type="checkbox" checked={r.cutoffSameDay} onChange={(e) => update(r.id, { cutoffSameDay: e.target.checked })} />
                      same day
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={r.orderSendMode ?? "ON_APPROVE"}
                      onChange={(e) => update(r.id, { orderSendMode: e.target.value })}
                      className="rounded-md border bg-background px-2 py-1.5"
                    >
                      <option value="ON_APPROVE">On approve</option>
                      <option value="BATCH">Once a day at</option>
                    </select>
                    {r.orderSendMode === "BATCH" ? (
                      <input
                        value={r.orderBatchAt ?? ""}
                        onChange={(e) => update(r.id, { orderBatchAt: e.target.value })}
                        placeholder="15:30"
                        className="w-20 rounded-md border bg-background px-2 py-1.5"
                        aria-label="Send time"
                      />
                    ) : null}
                  </div>
                </td>
                <td className="px-4 py-2.5">
                  <input
                    value={r.orderNote ?? ""}
                    onChange={(e) => update(r.id, { orderNote: e.target.value })}
                    placeholder="Order in the Fresho app"
                    className="w-64 rounded-md border bg-background px-2 py-1.5"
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
