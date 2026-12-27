export const dynamic = "force-dynamic"
export const maxDuration = 300

import { importWebsiteCakeOrders, sendCakeMorning, sendCakeReminders } from "@/lib/cakes/import"
import { CAKE_ORDERS_RETIRED } from "@/lib/cakes/shared"
import { crossCheckCakeOrders } from "@/lib/pastry-orders/cross-check-run"
import { syncSetMenuPastry } from "@/lib/pastry-orders/set-menus-run"
import { scanSetMenuMail } from "@/lib/set-menus/mail-run"

/**
 * Cake orders (Shawna, 26 Nov 2026), see src/lib/cakes/import.ts.
 *   ?kind=import (default, every 10 min): website orders in, then the Pastry
 *     Orders cross-check (any upcoming cake missing there, or on a different
 *     day, venue or time, lands there flagged), then hello@'s set menu
 *     bookings (src/lib/set-menus/mail-run.ts) and the set lunch and brunch
 *     desserts (src/lib/pastry-orders/set-menus-run.ts),
 *     then reminders
 *   ?kind=morning (6am AEST): today's list to pastry
 * Once CAKE_ORDERS_RETIRED is true the import and cross-check carry on
 * quietly; the pushes, reminders and morning list stop. Keep it that way:
 * returning early when retired would end the cross-check.
 * ?dryRun=1 on import lists what it would add and writes nothing;
 * ?days=N looks further back than the usual 3 days (catch-up, max 60).
 */
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization")
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response("Unauthorized", { status: 401 })
  }
  const url = new URL(request.url)
  const kind = url.searchParams.get("kind") ?? "import"
  const dryRun = ["1", "true", "yes"].includes((url.searchParams.get("dryRun") ?? "").toLowerCase())
  try {
    if (kind === "morning") {
      if (CAKE_ORDERS_RETIRED) return Response.json({ ok: true, retired: true, sent: 0 })
      const r = await sendCakeMorning()
      console.log(`[cake-orders] morning: ${r.title ?? "nothing coming up"}, ${r.sent} sent`)
      return Response.json({ ok: true, ...r })
    }
    const days = Number(url.searchParams.get("days") ?? "3") || 3
    const imp = await importWebsiteCakeOrders({ days, dryRun, quiet: CAKE_ORDERS_RETIRED })
    // Its own try: a cross-check problem never stops the import or the reminders.
    const cross = await crossCheckCakeOrders({ dryRun }).catch((e: unknown) => {
      console.error("[cake-orders] cross-check", e)
      return { checked: 0, added: 0, flagged: 0, details: [`failed: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`] }
    })
    // Their own tries too: hello@ and Now Book It never stop the rest.
    const setMail = await scanSetMenuMail({ dryRun }).catch((e: unknown) => {
      console.error("[cake-orders] set menu mail", e)
      return { ok: false, reason: e instanceof Error ? e.message.slice(0, 120) : String(e), found: 0, fetched: 0, booked: 0, cancelled: 0, held: 0 }
    })
    const sets = await syncSetMenuPastry({ dryRun }).catch((e: unknown) => {
      console.error("[cake-orders] set menus", e)
      return { bookings: 0, added: 0, updated: 0, cancelled: 0, details: [`failed: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`] }
    })
    const rem = dryRun || CAKE_ORDERS_RETIRED ? { due: 0, sent: 0 } : await sendCakeReminders()
    console.log(
      `[cake-orders] import${dryRun ? " DRY RUN" : ""}: found ${imp.found}, fetched ${imp.fetched}, added ${imp.created}, skipped ${imp.skipped}, alerts ${imp.alerts}${imp.reason ? `, ${imp.reason}` : ""}; pastry cross-check ${cross.added} added, ${cross.flagged} flagged; set menu mail ${setMail.fetched} read, ${setMail.held} held; set menus ${sets.added} added, ${sets.updated} updated, ${sets.cancelled} cancelled; reminders ${rem.due}`
    )
    return Response.json({ ...imp, crossCheck: cross, setMenuMail: setMail, setMenus: sets, reminders: rem }, { status: imp.ok ? 200 : 500 })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error("[cake-orders]", err)
    return Response.json({ error: msg }, { status: 500 })
  }
}
