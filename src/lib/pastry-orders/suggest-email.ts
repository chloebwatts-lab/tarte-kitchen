import { APP_URL, button, callout, para, rows, section, shell } from "@/lib/email/brand"
import { SUGGESTIONS_HREF, URGENCY_LABEL, suggestionSubject, whenLabel, type Urgency } from "./suggest"

/**
 * The email Shawna gets for each new Pastry Orders suggestion. Urgent ones
 * say so in the subject and in a red box at the top. Pure, tested in
 * suggest.test.ts.
 */
export function renderSuggestionEmail(s: {
  byName: string
  screen: string
  what: string
  why: string
  urgency: Urgency
  createdIso: string
  hasPhoto: boolean
}): { subject: string; html: string; text: string } {
  const subject = suggestionSubject(s)
  const urgent = s.urgency === "URGENT"
  const when = whenLabel(s.createdIso)
  const url = `${APP_URL}${SUGGESTIONS_HREF}`
  const facts = [
    { label: "From", value: s.byName },
    { label: "When", value: when },
    { label: "How urgent", value: URGENCY_LABEL[s.urgency], tone: urgent ? ("red" as const) : undefined },
    { label: "Screen", value: s.screen },
  ]
  const html = shell({
    kicker: "Pastry Orders",
    title: urgent ? "Urgent suggestion" : "New suggestion",
    subtitle: `From ${s.byName}, ${when}`,
    preheader: s.what.slice(0, 120),
    sections: [
      ...(urgent ? [callout("Marked urgent by the person who sent it.", "red", { label: "Urgent" })] : []),
      section("What to change", para(s.what)),
      ...(s.why ? [section("Why, or what problem it solves", para(s.why))] : []),
      section("Details", rows(facts)),
      ...(s.hasPhoto ? [section(null, para("A photo came with it. It is attached, and in the app."))] : []),
      `<div style="padding:0 4px;">${button("Open Change requests", url)}</div>`,
    ],
    footer: "Sent by Tarte Kitchen for each new suggestion in Pastry Orders. Set its status and reply in the app.",
  })
  const text = [
    urgent ? "URGENT suggestion in Pastry Orders" : "New suggestion in Pastry Orders",
    "",
    `What to change: ${s.what}`,
    ...(s.why ? [`Why: ${s.why}`] : []),
    `How urgent: ${URGENCY_LABEL[s.urgency]}`,
    `From: ${s.byName}, ${when}`,
    `Screen: ${s.screen}`,
    ...(s.hasPhoto ? ["A photo is attached."] : []),
    "",
    `Set its status and reply: ${url}`,
  ].join("\n")
  return { subject, html, text }
}
