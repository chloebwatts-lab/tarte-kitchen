/**
 * Reading back the supplier order emails the app sent (one-stop ordering):
 * is a given order's email already in Sent, and has anything come back on
 * its thread (a bounce, or the supplier replying "out of stock").
 * Read-only on the mailbox.
 */
import { getValidGmailAccessToken } from "@/lib/gmail/token"
import { searchMessages } from "@/lib/gmail/client"

const GMAIL_API = "https://www.googleapis.com/gmail/v1/users/me"

/** The sent email carrying this Message-ID header, if Gmail has it. */
export async function findSentByMessageId(messageId: string): Promise<{ id: string; threadId: string } | null> {
  const token = await getValidGmailAccessToken()
  const bare = messageId.replace(/^<|>$/g, "")
  const hits = await searchMessages(token, `rfc822msgid:${bare}`, 1, 15_000)
  return hits[0] ?? null
}

export interface ThreadMessage {
  id: string
  from: string
  subject: string
  snippet: string
  at: Date
  sent: boolean
}

/** Every message on a thread, oldest first, headers and snippet only. */
export async function threadMessages(threadId: string): Promise<ThreadMessage[]> {
  const token = await getValidGmailAccessToken()
  const url = `${GMAIL_API}/threads/${encodeURIComponent(threadId)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) })
  if (res.status === 404) return []
  if (!res.ok) throw new Error(`Gmail thread read failed: ${res.status} ${await res.text()}`)
  const data = (await res.json()) as {
    messages?: Array<{ id: string; snippet?: string; internalDate?: string; labelIds?: string[]; payload?: { headers?: Array<{ name: string; value: string }> } }>
  }
  const header = (m: NonNullable<typeof data.messages>[number], name: string) =>
    m.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? ""
  return (data.messages ?? [])
    .map((m) => ({
      id: m.id,
      from: header(m, "From"),
      subject: header(m, "Subject"),
      snippet: (m.snippet ?? "").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"),
      at: new Date(Number(m.internalDate ?? 0)),
      sent: (m.labelIds ?? []).includes("SENT"),
    }))
    .sort((a, b) => a.at.getTime() - b.at.getTime())
}
