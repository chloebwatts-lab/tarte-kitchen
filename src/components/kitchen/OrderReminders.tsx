"use client"

import { useState } from "react"
import { BellRing } from "lucide-react"
import type { Venue } from "@/generated/prisma/client"
import { saveOrderPush } from "@/lib/actions/dept-orders"

function keyBytes(base64: string): Uint8Array {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}
const b64 = (buf: ArrayBuffer | null) => (buf ? btoa(String.fromCharCode(...new Uint8Array(buf))) : "")

/**
 * Order alerts on this device (one-stop ordering): told at once when a
 * supplier order does not send or bounces, when a supplier replies, and an
 * hour before an order closes with a section not approved. Same push set-up
 * as the cake alerts: home screen app on iPhone and iPad.
 */
export function OrderReminders({ venue, pushKey }: { venue: Venue; pushKey: string | null }) {
  const [msg, setMsg] = useState("")
  const [working, setWorking] = useState(false)
  if (!pushKey) return null

  async function turnOn() {
    setMsg("")
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      setMsg("On an iPhone or iPad, alerts only work from the home screen app. In Safari tap Share, then Add to Home Screen. Open Tarte from the home screen, come back here and tap this again.")
      return
    }
    setWorking(true)
    try {
      const perm = await Notification.requestPermission()
      if (perm !== "granted") {
        setMsg("Notifications are blocked for this app. Allow them for Tarte in the device settings, then tap this again.")
        return
      }
      const reg = await navigator.serviceWorker.register("/gm-sw.js")
      await navigator.serviceWorker.ready
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(pushKey as string) as BufferSource }))
      const label = /iPad/.test(navigator.userAgent) ? "iPad" : /iPhone/.test(navigator.userAgent) ? "iPhone" : /Android/.test(navigator.userAgent) ? "Android" : "Computer"
      let person = ""
      try {
        person = localStorage.getItem("tk-order-name") ?? ""
      } catch {}
      const r = await saveOrderPush({ venue, endpoint: sub.endpoint, p256dh: b64(sub.getKey("p256dh")), auth: b64(sub.getKey("auth")), label, person })
      setMsg(r.ok ? "Done. A test alert is on its way to this device." : (r.error ?? "That did not work."))
    } catch {
      setMsg("That did not work on this device.")
    } finally {
      setWorking(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-[16px] border border-[var(--tk-line)] bg-white px-5 py-4">
      <BellRing className="h-5 w-5 shrink-0 text-[var(--tk-ink-soft)]" strokeWidth={1.8} />
      <div className="min-w-0 flex-1 text-[14px] leading-snug text-[var(--tk-charcoal)]">
        <span className="font-semibold">Order alerts on this device.</span> Told straight away if an order does not send, and before an order closes with a section not approved.
        {msg ? <div className="mt-1 text-[13px] text-[var(--tk-ink-soft)]">{msg}</div> : null}
      </div>
      <button
        onClick={turnOn}
        disabled={working}
        className="rounded-full border border-[var(--tk-line)] bg-white px-4 py-2 text-[14px] font-medium text-[var(--tk-charcoal)] disabled:opacity-50"
      >
        {working ? "Turning on…" : "Turn on alerts"}
      </button>
    </div>
  )
}
