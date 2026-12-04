/**
 * Ads scoreboard: one short headline about Tarte's Instagram boosts, written
 * by the twice-weekly ads audit (a scheduled Claude task) and shown in the
 * 17:00 "Tarte today" email to Chloe on the days it is fresh.
 *
 * Chloe, 4 Dec 2026: "make sure you do a heavy audit on what works through
 * clicks bookings orders sales etc and update me every few days". Her email
 * rule (12 Nov 2026) is one daily email, so the update rides in that one
 * instead of arriving as a new email.
 */

export const ADS_SCOREBOARD_KEY = "ads.scoreboard"

/** How long a headline stays in the 5pm email after the audit wrote it. */
export const ADS_HEADLINE_FRESH_HOURS = 30

export interface AdsScoreboard {
  /** ISO timestamp the audit wrote this. */
  generatedAt: string
  /** One plain line, at most 240 characters, no em dashes. */
  headline: string
  /** Full report (claude.ai artifact or a Kitchen page). */
  url: string | null
}

const EM_DASH = /—/

export function parseAdsScoreboardPayload(raw: unknown): AdsScoreboard | string {
  if (!raw || typeof raw !== "object") return "body must be a JSON object"
  const o = raw as Record<string, unknown>
  if (typeof o.generatedAt !== "string" || isNaN(Date.parse(o.generatedAt))) return "generatedAt must be an ISO timestamp"
  if (typeof o.headline !== "string" || !o.headline.trim()) return "headline is required"
  const headline = o.headline.trim().replace(/\s+/g, " ")
  if (headline.length > 240) return "headline must be 240 characters or fewer"
  if (EM_DASH.test(headline)) return "headline must not contain an em dash"
  let url: string | null = null
  if (o.url != null && o.url !== "") {
    if (typeof o.url !== "string" || !/^https:\/\/[^\s]+$/.test(o.url)) return "url must be an https link"
    url = o.url
  }
  return { generatedAt: new Date(o.generatedAt).toISOString(), headline, url }
}

/** The stored scoreboard, or null when missing, unreadable or stale. */
export function freshAdsHeadline(stored: string | null | undefined, now: Date = new Date()): AdsScoreboard | null {
  if (!stored) return null
  let parsed: AdsScoreboard | string
  try {
    parsed = parseAdsScoreboardPayload(JSON.parse(stored))
  } catch {
    return null
  }
  if (typeof parsed === "string") return null
  const ageMs = now.getTime() - Date.parse(parsed.generatedAt)
  if (ageMs < 0 || ageMs > ADS_HEADLINE_FRESH_HOURS * 3600_000) return null
  return parsed
}
