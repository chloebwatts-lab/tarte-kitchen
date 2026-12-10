"use client"

import { useState, useTransition } from "react"
import { setSupplierChannel, setSupplierSending, type SupplierChannelRow, type SupplierSending } from "@/lib/actions/dept-orders"
import { CHANNEL_LABEL, ORDER_CHANNELS } from "@/lib/ordering/channels"

type Mode = SupplierSending["mode"]
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
const MODE_LABEL: Record<Mode, string> = { off: "OFF", trial: "TRIAL", live: "ON" }

/**
 * How each supplier takes orders, for the order sheet, and the one switch
 * that lets the app email supplier orders at all. Email is the only channel
 * the app sends on, only to the order address here (cc too), never to the
 * address the invoices come from (shown so nobody mixes them up), and only
 * to a supplier ticked as confirmed: its email cut-off and delivery days are
 * known, so the app can tell a chef when an order is too late. Everything
 * else, the chef places in their app or by phone and taps Placed.
 */
export function SupplierChannelsAdmin({
  rows: initial,
  sending: initialSending,
}: {
  rows: SupplierChannelRow[]
  sending: SupplierSending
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
        confirmed: row.confirmed,
        orderDeskDays: row.orderDeskDays,
        orderClosedDates: row.orderClosedDates,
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

  function setMode(mode: Mode) {
    if (mode === sending.mode) return
    const ask =
      mode === "live"
        ? "Switch supplier emails ON? From now, every section that approves sends its confirmed email suppliers their order for real."
        : mode === "trial"
          ? "Start a trial? Everything runs for real, but every email goes to our own inbox, never to a supplier. Chefs still place every order the usual way."
          : "Switch supplier emails off? Nothing will be emailed. Chefs place every order the usual way."
    if (!window.confirm(ask)) return
    startTransition(async () => {
      const r = await setSupplierSending({ mode })
      if (!r.ok) {
        window.alert(r.error ?? "Couldn't change it")
        return
      }
      setSending({ ...sending, mode, live: mode === "live", since: mode === "off" ? null : new Date().toISOString() })
    })
  }

  const ready = sending.ready
  const tick = (ok: boolean) => (ok ? "✓" : "✗")
  const since = sending.since ? new Date(sending.since).toLocaleString("en-AU", { timeZone: "Australia/Brisbane", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : null

  return (
    <div className="space-y-3">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        How each supplier takes orders
      </h2>

      <div className="space-y-3 rounded-lg border px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1 text-sm">
            <div className="font-semibold">
              Supplier emails: {MODE_LABEL[sending.mode]}
              {sending.forcedOff ? " (held off on the server)" : ""}
            </div>
            <div className="text-muted-foreground">
              {sending.mode === "live"
                ? `Approved sections are emailed to their confirmed suppliers automatically${since ? ` (on since ${since})` : ""}.`
                : sending.mode === "trial"
                  ? `Trial${since ? ` since ${since}` : ""}: everything runs, but every email goes to our own inbox. No supplier is emailed. Chefs place orders the usual way.`
                  : "Nothing is emailed to any supplier. Chefs place orders the usual way and tap Placed."}
            </div>
          </div>
          <div className="flex overflow-hidden rounded-md border text-sm font-medium">
            {(["off", "trial", "live"] as Mode[]).map((m) => (
              <button key={m} onClick={() => setMode(m)} className={`px-3 py-1.5 ${sending.mode === m ? "bg-foreground text-background" : "hover:bg-muted"}`}>
                {m === "off" ? "Off" : m === "trial" ? "Trial" : "On"}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <div>{tick(ready.gmail)} The accounts mailbox is connected</div>
          <div>
            {tick(ready.sender)} The automatic sender is running
            {ready.senderLastAt ? <span className="text-muted-foreground"> (last ran {new Date(ready.senderLastAt).toLocaleString("en-AU", { timeZone: "Australia/Brisbane", hour: "numeric", minute: "2-digit", day: "numeric", month: "short" })})</span> : null}
          </div>
          {ready.alertDevices.map((d) => (
            <div key={d.venue}>
              {tick(d.devices > 0)} {d.label}: {d.devices} device{d.devices === 1 ? "" : "s"} with order alerts on
            </div>
          ))}
          <div className="sm:col-span-2">
            {tick(ready.confirmed.length > 0)} Emailed by the app: {ready.confirmed.length ? ready.confirmed.join(", ") : "nobody yet"}
            {ready.unconfirmed.length ? <span className="text-muted-foreground">. Still placed by hand until confirmed: {ready.unconfirmed.join(", ")}</span> : null}
          </div>
        </div>
        <div className="text-xs text-muted-foreground">
          It cannot go On until every line above has a tick: an order that fails with nobody told is the one thing it must never do. Alerts are turned on from the Ordering page on each kitchen iPad.
        </div>
      </div>

      <p className="text-sm text-muted-foreground">
        A confirmed email supplier gets its order as soon as a section approves, or once a day at its send time (Bidfood 15:30,
        for its 16:00 cut-off). Tick Confirmed only once the supplier has given its email cut-off in writing. Desk days are the days
        somebody reads its order inbox; an order for a day after a closed desk has to be in by the last desk day. Everyone else, the
        chef places in their app or by phone and taps Placed. Times are 24-hour, Brisbane.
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
                  {r.orderChannel === "EMAIL" ? (
                    <>
                      <label className="flex items-center gap-1.5 text-xs font-medium">
                        <input type="checkbox" checked={r.confirmed} onChange={(e) => update(r.id, { confirmed: e.target.checked })} />
                        Confirmed: the app emails it
                      </label>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                        <span>Desk days</span>
                        {DAYS.map((d, i) => (
                          <label key={d} className="flex items-center gap-0.5">
                            <input
                              type="checkbox"
                              checked={r.orderDeskDays.length === 0 || r.orderDeskDays.includes(i + 1)}
                              onChange={(e) => {
                                const all = r.orderDeskDays.length === 0 ? [1, 2, 3, 4, 5, 6, 7] : r.orderDeskDays
                                const next = e.target.checked ? [...new Set([...all, i + 1])] : all.filter((x) => x !== i + 1)
                                update(r.id, { orderDeskDays: next.length === 7 ? [] : next.sort() })
                              }}
                            />
                            {d}
                          </label>
                        ))}
                      </div>
                      <input
                        value={r.orderClosedDates.join(", ")}
                        onChange={(e) => update(r.id, { orderClosedDates: e.target.value.split(/[\s,]+/).filter(Boolean) })}
                        placeholder="Closed days: 2026-12-27, ..."
                        className="block w-56 rounded-md border bg-background px-2 py-1.5 text-xs"
                        aria-label="Closed days"
                      />
                    </>
                  ) : null}
                </td>
                <td className="px-4 py-2.5">
                  <input
                    value={r.orderNote ?? ""}
                    onChange={(e) => update(r.id, { orderNote: e.target.value })}
                    placeholder={r.orderChannel === "EMAIL" ? "If email is too late: their website, phone..." : "Order in the Fresho app"}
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
