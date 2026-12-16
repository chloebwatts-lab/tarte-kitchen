/**
 * What the internal email relay (/api/internal/send-email) accepts beyond
 * the message itself: files and a reply-to reference (16 Dec 2026, Tarte
 * Shifts: its own Gmail sign-in can fail, and its APPROVE CONTRACT emails and
 * signed copies must still carry their PDFs). Pure, so every rule is tested.
 *
 * Files come as base64 and are checked strictly: a short list of types, the
 * bytes must really be that type, and the sizes are capped well under
 * Gmail's 25 MB message limit (base64 grows a file by a third).
 */
import type { EmailAttachment } from "./send"

export const RELAY_MAX_FILES = 5
export const RELAY_MAX_FILE_BYTES = 10 * 1024 * 1024
export const RELAY_MAX_TOTAL_BYTES = 15 * 1024 * 1024
export const RELAY_FILENAME_MAX = 120

/** The types a caller may attach, each with how its first bytes must look. */
const TYPES: Record<string, ((b: Buffer) => boolean) | null> = {
  "application/pdf": (b) => b.subarray(0, 5).toString("latin1") === "%PDF-",
  "image/jpeg": (b) => b[0] === 0xff && b[1] === 0xd8,
  "image/png": (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  "text/csv": null,
}

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }

/** The `attachments` field: absent or empty means none. */
export function parseRelayAttachments(raw: unknown): Parsed<EmailAttachment[]> {
  if (raw == null) return { ok: true, value: [] }
  if (!Array.isArray(raw)) return { ok: false, error: "attachments must be a list" }
  if (raw.length > RELAY_MAX_FILES) return { ok: false, error: `At most ${RELAY_MAX_FILES} attachments` }
  const out: EmailAttachment[] = []
  let total = 0
  for (const [i, a] of raw.entries()) {
    const n = `Attachment ${i + 1}`
    if (!a || typeof a !== "object") return { ok: false, error: `${n} is not an object` }
    const { filename, mimeType, data } = a as Record<string, unknown>
    if (typeof filename !== "string" || !filename.trim() || filename.length > RELAY_FILENAME_MAX || /[\r\n\\/"]/.test(filename))
      return { ok: false, error: `${n}: filename must be a plain name under ${RELAY_FILENAME_MAX} characters` }
    // Own keys only: `in` also accepts "constructor", "toString", "__proto__".
    if (typeof mimeType !== "string" || !Object.hasOwn(TYPES, mimeType)) return { ok: false, error: `${n}: type must be one of ${Object.keys(TYPES).join(", ")}` }
    if (typeof data !== "string" || !data) return { ok: false, error: `${n}: data must be base64` }
    const b64 = data.replace(/\s+/g, "")
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4 !== 0) return { ok: false, error: `${n}: data must be base64` }
    const bytes = Buffer.from(b64, "base64")
    if (bytes.toString("base64") !== b64) return { ok: false, error: `${n}: data must be base64` }
    if (!bytes.length) return { ok: false, error: `${n} is empty` }
    if (bytes.length > RELAY_MAX_FILE_BYTES) return { ok: false, error: `${n} is over ${RELAY_MAX_FILE_BYTES / 1024 / 1024} MB` }
    const looks = TYPES[mimeType]
    if (looks && !looks(bytes)) return { ok: false, error: `${n} is not really ${mimeType}` }
    total += bytes.length
    if (total > RELAY_MAX_TOTAL_BYTES) return { ok: false, error: `Attachments are over ${RELAY_MAX_TOTAL_BYTES / 1024 / 1024} MB in all` }
    out.push({ filename: filename.trim(), mimeType, content: bytes })
  }
  return { ok: true, value: out }
}

/** `inReplyTo`: the Message-ID of an earlier email, so a resend sits in the
 *  same thread. One angle-bracketed id, nothing that could add a header. */
export function parseInReplyTo(raw: unknown): Parsed<string | null> {
  if (raw == null || raw === "") return { ok: true, value: null }
  if (typeof raw !== "string" || raw.length > 300 || !/^<[^<>\s@]+@[^<>\s@]+>$/.test(raw.trim())) return { ok: false, error: "inReplyTo must be one Message-ID like <id@host>" }
  return { ok: true, value: raw.trim() }
}

/** The accounts@ Sent copy is trashed on request only for mail to our own
 *  addresses; `external` widens who may receive, never what is kept. */
export const RELAY_TARTE_RE = /^[A-Za-z0-9._%+-]+@tarte\.com\.au$/
export const relayPrivateCopy = (privateCopy: unknown, recipients: string[]) =>
  privateCopy === true && recipients.length > 0 && recipients.every((r) => RELAY_TARTE_RE.test(r))
