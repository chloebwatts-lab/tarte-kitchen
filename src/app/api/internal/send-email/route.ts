import { NextRequest } from "next/server"
import { sendHtmlEmail } from "@/lib/gmail/send"
import { parseInReplyTo, parseRelayAttachments, relayPrivateCopy } from "@/lib/gmail/relay-request"

export const dynamic = "force-dynamic"
export const maxDuration = 60

// Internal email relay for sibling services on this droplet (currently the
// SEO engine's approval digest). Sends through the connected Gmail account
// so no third-party sender or DNS verification is needed.
//
// Locked down two ways: the CRON_SECRET bearer token, and recipients must be
// @tarte.com.au unless the caller passes `external: true` (Tarte Shifts'
// onboarding emails go to new hires' personal addresses). The secret only
// lives in the droplet .env files, so this never becomes an open relay.
//
// Optional (16 Dec 2026, for Tarte Shifts when its own Gmail fails):
// `attachments` [{ filename, mimeType, data: base64 }] (PDF, JPEG, PNG or
// CSV; 5 files, 10 MB each, 15 MB in all; src/lib/gmail/relay-request.ts)
// and `inReplyTo` (a Message-ID, to thread a resend). The reply says how
// many files went, so a caller can tell an old relay that dropped them.
export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization")
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response("Unauthorized", { status: 401 })
  }

  let body: { to?: unknown; subject?: unknown; html?: unknown; text?: unknown; external?: unknown; privateCopy?: unknown; attachments?: unknown; inReplyTo?: unknown }
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const { to, subject, html, text, external, privateCopy } = body
  const files = parseRelayAttachments(body.attachments)
  if (!files.ok) return Response.json({ error: files.error }, { status: 400 })
  const replyTo = parseInReplyTo(body.inReplyTo)
  if (!replyTo.ok) return Response.json({ error: replyTo.error }, { status: 400 })
  if (typeof to !== "string" || typeof subject !== "string" || typeof html !== "string") {
    return Response.json(
      { error: "Required fields: to (string), subject (string), html (string)" },
      { status: 400 }
    )
  }

  // Header-injection guard: CR/LF in to/subject would let a caller smuggle
  // extra SMTP headers (Bcc, additional recipients) into the raw message.
  if (/[\r\n]/.test(to) || /[\r\n]/.test(subject)) {
    return Response.json(
      { error: "to and subject must not contain newline characters" },
      { status: 400 }
    )
  }

  // Each recipient must be a full, well-formed @tarte.com.au address, not
  // just a string that happens to end with the domain. `external: true`
  // relaxes that to any single well-formed address (one recipient, so a
  // caller can't fan a message out).
  const RECIPIENT_RE = /^[A-Za-z0-9._%+-]+@tarte\.com\.au$/
  const ANY_EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/
  const recipients = to.split(",").map((r) => r.trim()).filter(Boolean)
  const allowExternal = external === true && recipients.length === 1
  if (
    recipients.length === 0 ||
    recipients.some((r) => !(allowExternal ? ANY_EMAIL_RE : RECIPIENT_RE).test(r))
  ) {
    return Response.json(
      { error: allowExternal ? "Recipient must be a well-formed email address" : "Recipients must all be @tarte.com.au addresses" },
      { status: 400 }
    )
  }

  try {
    // Profit or earnings mail (flagged, or a subject on the private list)
    // has its accounts@ Sent copy trashed inside sendHtmlEmail.
    const sent = await sendHtmlEmail({
      to: recipients,
      subject,
      html,
      text: typeof text === "string" && text.length > 0 ? text : subject,
      // Mail to our own addresses only: `external` (Shifts sets it on every
      // send) must not stop an APPROVE CONTRACT copy to chloe@ being trashed.
      privateCopy: relayPrivateCopy(privateCopy, recipients),
      attachments: files.value,
      inReplyTo: replyTo.value,
    })
    return Response.json({ ok: true, to: recipients, subject, id: sent.id, attachments: files.value.length })
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 500 }
    )
  }
}
