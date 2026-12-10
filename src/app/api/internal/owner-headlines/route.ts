import { NextRequest } from "next/server"
import { db } from "@/lib/db"
import { accountabilityHeadline, getDailyAccountability } from "@/lib/accountability/daily"
import { reviewHeadline } from "@/lib/reviews/negative"
import { APP_URL } from "@/lib/email/brand"
import { IMPROVE_HREF } from "@/lib/kitchen-requests"
import { ADS_SCOREBOARD_KEY, freshAdsHeadline } from "@/lib/ads/scoreboard"
import { SUGGESTIONS_HREF } from "@/lib/pastry-orders/suggest"

export const dynamic = "force-dynamic"

/**
 * Headline numbers for Tarte Shifts' 17:00 "Tarte today" email to Chloe.
 * Chloe, 12 Nov 2026: only vital emails; folded into the 17:00 Tarte today
 * email. Replaces chloe@'s copy of the end-of-day email (open items) and the
 * positive-only 08:00 review emails.
 *
 * openItems / unowned: the same two numbers the end-of-day email puts in its
 * subject, from the same builder (Uber pull skipped, it is slow and writes).
 * reviewsToReply / negativeReviews: the pending-reply list on /reviews
 * (DRAFTED, a draft, no live reply), negative = 1 to 3 stars.
 * changesHeld / changesDoneToday (3 Dec 2026): Ask Claude + changes in the
 * Managers area. Held changes wait on Chloe's yes or no (only she decides);
 * done today lists the first names of whoever asked, for the TODAY lines.
 * adsHeadline / adsUrl (4 Dec 2026): the ads audit's latest headline while
 * fresh (30 hours), else null. Written by POST /api/internal/ads-scoreboard.
 * pastrySuggestionsNew / pastrySuggestionsUrgent / pastrySuggestionsUrl
 * (Shawna, 9 Dec 2026): Pastry Orders suggestions nobody has looked at yet.
 * Shawna is emailed each one; Chloe only ever sees the count, here.
 * Read only. Bearer = CRON_SECRET like /api/internal/live-cogs.
 */
export async function GET(req: NextRequest) {
  const auth = req.headers.get("authorization")
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) return new Response("Unauthorized", { status: 401 })
  const startOfToday = new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane" }).format(new Date())}T00:00:00+10:00`)
  const [eod, pending, changesHeld, doneToday, adsRow, suggestions] = await Promise.all([
    getDailyAccountability(new Date(), { uber: false }),
    db.googleReview.findMany({
      where: { replyStatus: "DRAFTED", draftReply: { not: null }, replyText: null },
      select: { rating: true },
    }),
    db.kitchenChangeRequest.count({ where: { status: "HELD" } }),
    db.kitchenChangeRequest.findMany({ where: { status: "DONE", doneAt: { gte: startOfToday } }, select: { requestedByName: true } }),
    db.appSetting.findUnique({ where: { key: ADS_SCOREBOARD_KEY } }),
    db.pastrySuggestion.findMany({ where: { status: "NEW" }, select: { urgency: true } }),
  ])
  const ads = freshAdsHeadline(adsRow?.value)
  const { open, unowned } = accountabilityHeadline(eod.totals)
  const { reviewsToReply, negativeReviews } = reviewHeadline(pending)
  return Response.json({
    ok: true,
    openItems: open,
    unowned,
    reviewsToReply,
    negativeReviews,
    eodUrl: `${APP_URL}/api/cron/daily-accountability?preview=1`,
    reviewsUrl: `${APP_URL}/reviews`,
    changesHeld,
    changesDoneToday: doneToday.map((d) => d.requestedByName.trim().split(/\s+/)[0]),
    changesUrl: `${APP_URL}${IMPROVE_HREF}`,
    adsHeadline: ads?.headline ?? null,
    adsUrl: ads?.url ?? null,
    pastrySuggestionsNew: suggestions.length,
    pastrySuggestionsUrgent: suggestions.filter((s) => s.urgency === "URGENT").length,
    pastrySuggestionsUrl: `${APP_URL}${SUGGESTIONS_HREF}`,
  })
}
