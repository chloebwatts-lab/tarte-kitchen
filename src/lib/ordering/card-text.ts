/**
 * The words on the order pages for where each supplier's order stands.
 * Pure, so every state is tested. One rule runs through all of it: green
 * ("ok") only when the order has really gone, red ("bad") whenever stock
 * will not come as expected unless a person does something.
 */
import { CHANNEL_LABEL, isOrderChannel } from "./channels"
import { aestParts, fmtClock, fmtDay, fmtDayRel, fmtDeadline, nextDelivery, soonestDelivery, type Delivery, type SupplierSchedule } from "./schedule"

export type CardTone = "ok" | "wait" | "bad" | "plain"

export interface CardWords {
  headline: string
  /** What to do about it, when there is something to do. */
  detail: string | null
  tone: CardTone
}

/** "3:42pm" today, "3:42pm Thu 10 Dec" any other day. */
export function whenText(at: Date, now: Date): string {
  const { date } = aestParts(at)
  return date === aestParts(now).date ? fmtClock(at) : `${fmtClock(at)} ${fmtDay(date)}`
}

const another = (fallback: string | null) => (fallback?.trim() ? `order it another way now (${fallback.trim().replace(/\.$/, "")})` : "order it another way now")

/** Lines the app will not send until a person decides. */
export function heldWords(p: { supplier: string; why: "late" | "missed"; wanted: string; next: string; fallback: string | null; now: Date }): CardWords {
  const wanted = fmtDayRel(p.wanted, p.now)
  const headline =
    p.why === "late"
      ? `NOT sent. It was approved after ${p.supplier}'s email cut-off for ${wanted}.`
      : `NOT sent. This should have been emailed for ${wanted} and was not.`
  return { headline, detail: `Choose one: email it for ${fmtDayRel(p.next, p.now)} instead, or ${another(p.fallback)}.`, tone: "bad" }
}

/** A batch supplier's lines, on track, before the batch time. */
export function waitingWords(p: { supplier: string; delivery: Delivery; now: Date }): CardWords {
  const at = p.delivery.sendAt
  return {
    headline: `Goes to ${p.supplier} ${at ? `at ${fmtDeadline(at, p.now)}` : "on the next run"} for delivery ${fmtDayRel(p.delivery.date, p.now)}.`,
    detail: null,
    tone: "plain",
  }
}

/** Approved and due, but not picked up yet (the send on approve fell over, or the run has not come round). */
export function readyWords(p: { supplier: string; delivery: Delivery; now: Date; cronStale: boolean; /** Minutes it has been due and not gone. */ overdueMin?: number }): CardWords {
  // Due for 20 minutes and still here: a run has come and gone without sending it. That is a failure, not a wait.
  if ((p.overdueMin ?? 0) >= OVERDUE_MIN) {
    return {
      headline: `NOT sent. ${p.supplier}'s order for ${fmtDayRel(p.delivery.date, p.now)} has not gone.`,
      detail: `It has been waiting ${Math.round(p.overdueMin ?? 0)} minutes. Tap Send now, or order it another way and tap "I ordered it another way".`,
      tone: "bad",
    }
  }
  return {
    headline: `Not sent yet. It is due to go to ${p.supplier} for delivery ${fmtDayRel(p.delivery.date, p.now)}.`,
    detail: p.cronStale ? "The automatic sender is not running. Tap Send now." : "It goes on the next run, within 15 minutes. Tap Send now to send it straight away.",
    tone: "wait",
  }
}

/** A due order that has sat this long without going is shown as not sent. */
export const OVERDUE_MIN = 20

/** The order is raised and its email has not gone. */
export function unsentWords(p: { supplier: string; attempts: number; closes: Date | null; sendingOn: boolean; /** Raised before supplier emails were last switched on: the app does not send it again by itself. */ stale?: boolean; fallback: string | null; now: Date }): CardWords {
  const tries = p.attempts > 1 ? ` after ${p.attempts} tries` : ""
  return {
    headline: `NOT sent. The email to ${p.supplier} has not gone${tries}.`,
    detail: !p.sendingOn
      ? `Supplier emails are switched off, so it will not go. ${another(p.fallback).replace(/^o/, "O")} and tap "I ordered it another way".`
      : p.stale
        ? `The app is not trying this one again by itself. Tap Send again, or ${another(p.fallback)} and tap "I ordered it another way".`
        : `The app keeps trying${p.closes ? ` until ${fmtDeadline(p.closes, p.now)}` : ""}. Tap Send again, or ${another(p.fallback)} and tap "I ordered it another way".`,
    tone: "bad",
  }
}

export function bouncedWords(p: { supplier: string; fallback: string | null }): CardWords {
  return {
    headline: `${p.supplier} did NOT get this order. The email bounced back.`,
    detail: `${another(p.fallback).replace(/^o/, "O")}, then tap "I ordered it another way".`,
    tone: "bad",
  }
}

export function sentWords(p: { supplier: string; at: Date; deliveryDate: string | null; now: Date; reply: boolean }): CardWords {
  return {
    headline: `Emailed to ${p.supplier} at ${whenText(p.at, p.now)}${p.deliveryDate ? ` for delivery ${fmtDayRel(p.deliveryDate, p.now)}` : ""}.`,
    detail: null,
    tone: p.reply ? "wait" : "ok",
  }
}

export function trialWords(p: { supplier: string; at: Date | null; now: Date }): CardWords {
  return {
    headline: `TRIAL. ${p.supplier} has NOT got this order.`,
    detail: p.at ? `The email went to our own inbox at ${whenText(p.at, p.now)} as a test. Place this order the usual way.` : "Place this order the usual way, then tap Placed.",
    tone: "wait",
  }
}

/** In a trial, lines the app would email once it is on: nothing goes to the supplier, so the card must never read as "it goes at 3:30pm". */
export function trialPendingWords(p: { supplier: string }): CardWords {
  return {
    headline: `TRIAL. ${p.supplier} will NOT get this from the app.`,
    detail: "Place this order the usual way, then tap Placed.",
    tone: "wait",
  }
}

export function placedWords(p: { by: string | null; at: Date; via: string | null; now: Date }): CardWords {
  const how = p.via && isOrderChannel(p.via) && p.via !== "EMAIL" ? ` (${CHANNEL_LABEL[p.via]})` : ""
  return { headline: `Placed${p.by ? ` by ${p.by}` : ""} at ${whenText(p.at, p.now)}${how}.`, detail: null, tone: "ok" }
}

export function manualWords(p: { placeHow: string }): CardWords {
  return { headline: `${p.placeHow.replace(/\.$/, "")}, then tap Placed.`, detail: null, tone: "plain" }
}

/**
 * The line over a supplier's items on a section's order: when it has to be
 * approved by for the next delivery, or that the email for it has closed.
 */
export function deadlineWords(p: { supplier: string; schedule: SupplierSchedule; now: Date; fallback: string | null }): { text: string; tone: "plain" | "bad" } {
  const d = nextDelivery(p.schedule, p.now)
  const soonest = soonestDelivery(p.schedule, p.now)
  if (d.date > soonest) {
    return {
      text: `Too late to email ${p.supplier} for ${fmtDayRel(soonest, p.now)}. By email it now lands ${fmtDayRel(d.date, p.now)}.${p.fallback?.trim() ? ` Sooner: ${p.fallback.trim().replace(/\.$/, "")}.` : ""}`,
      tone: "bad",
    }
  }
  const land = `for delivery ${fmtDayRel(d.date, p.now)}`
  if (d.sendAt && p.now.getTime() < d.sendAt.getTime()) return { text: `Approve by ${fmtDeadline(d.sendAt, p.now)} ${land}.`, tone: "plain" }
  if (d.cutoffAt) return { text: `Approve by ${fmtDeadline(d.cutoffAt, p.now)} ${land}. Emailed as soon as you approve.`, tone: "plain" }
  return { text: `Emailed as soon as you approve, ${land}.`, tone: "plain" }
}
