import { getActiveGmailConnection, getValidGmailAccessToken } from "@/lib/gmail/token"
import { tidyAfterSend } from "@/lib/gmail/sent-tidy"
import { VENUE_SHORT_LABEL } from "@/lib/venues"
import type { Venue } from "@/generated/prisma/client"
import { APP_URL, button, list, para, rows, section, shell, subhead, table, tiles, type ListItem, type Tone } from "@/lib/email/brand"

const GMAIL_API = "https://www.googleapis.com/gmail/v1/users/me"

/**
 * Defensive header sanitiser: strips CR/LF so a value interpolated into a
 * raw RFC 2822 header line can never inject additional headers. Callers
 * should validate upstream; this is the last line of defence.
 */
function stripHeaderNewlines(value: string): string {
  return value.replace(/[\r\n]+/g, " ")
}

export type SentRef = { id?: string; threadId?: string }

/**
 * Read the sent message id and, for profit or earnings mail, trash the
 * accounts@ Sent copy (rule 5). The tidy step never throws: the email has
 * already gone, so a failed tidy is only logged.
 */
async function afterSend(res: Response, subject: string, privateCopy?: boolean): Promise<SentRef> {
  let ref: SentRef = {}
  try {
    const j = (await res.json()) as { id?: string; threadId?: string }
    ref = { id: j.id, threadId: j.threadId }
  } catch {
    return ref
  }
  await tidyAfterSend({ id: ref.id, subject, via: "kitchen-send", privateCopy })
  return ref
}

/**
 * Send a plain-text email via the connected Gmail account.
 *
 * Delegates to getValidGmailAccessToken() so the refreshed access token
 * gets persisted back to the GmailConnection row, otherwise every send
 * would re-refresh unnecessarily and the connection's tokenExpiry would
 * never advance.
 *
 * Uses RFC 2822 encoded base64url per Gmail spec:
 *   https://developers.google.com/gmail/api/guides/sending
 */
export async function sendEmail(params: {
  to: string | string[]
  /** Copied in (supplier orders: Marrow Meats asked for a cc). */
  cc?: string | string[]
  subject: string
  body: string
  /** Profit or earnings content: trash the accounts@ Sent copy after
   *  sending. Subjects on the private list (sent-tidy-rules.ts) are
   *  trashed without this flag too. */
  privateCopy?: boolean
  /** Our own Message-ID header ("<...@kitchen.tarte.com.au>"), so a retry can find the email in Sent (supplier orders). */
  messageId?: string
}): Promise<SentRef> {
  const connection = await getActiveGmailConnection()
  if (!connection) {
    throw new Error("No Gmail connection, connect in Settings → Integrations")
  }

  const accessToken = await getValidGmailAccessToken()
  const toList = stripHeaderNewlines(
    Array.isArray(params.to) ? params.to.join(", ") : params.to
  )
  const ccList = params.cc
    ? stripHeaderNewlines(Array.isArray(params.cc) ? params.cc.join(", ") : params.cc).trim()
    : ""
  const raw = [
    `To: ${toList}`,
    ...(ccList ? [`Cc: ${ccList}`] : []),
    `From: ${connection.email}`,
    `Subject: ${stripHeaderNewlines(params.subject)}`,
    ...(params.messageId ? [`Message-ID: ${stripHeaderNewlines(params.messageId)}`] : []),
    `MIME-Version: 1.0`,
    `Content-Type: text/plain; charset="UTF-8"`,
    ``,
    params.body,
  ].join("\r\n")

  // Gmail expects base64url of the entire MIME message
  const base64 = Buffer.from(raw, "utf-8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")

  const res = await fetch(`${GMAIL_API}/messages/send`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ raw: base64 }),
    // A hung connection must fail (and be retried), not hold an order for minutes.
    signal: AbortSignal.timeout(45_000),
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Gmail send failed (${res.status}): ${text}`)
  }
  return afterSend(res, params.subject, params.privateCopy)
}

export interface EmailAttachment {
  /** Plain file name, e.g. "draft-bills-2026-11-13.csv" */
  filename: string
  mimeType: string
  content: string | Buffer
}

/**
 * The raw MIME for sendHtmlEmail. Without attachments it is the same
 * multipart/alternative message as always; with them, that message is the
 * first part of a multipart/mixed one and each file follows, base64.
 */
export function buildHtmlMime(p: {
  to: string
  from: string
  subject: string
  html: string
  text: string
  boundary: string
  attachments?: EmailAttachment[]
  /** A Message-ID (<id@host>) this one answers, so it threads with it. */
  inReplyTo?: string | null
}): string {
  const alt = (b: string) => [
    `--${b}`,
    `Content-Type: text/plain; charset="UTF-8"`,
    `Content-Transfer-Encoding: 7bit`,
    ``,
    p.text,
    ``,
    `--${b}`,
    `Content-Type: text/html; charset="UTF-8"`,
    `Content-Transfer-Encoding: 7bit`,
    ``,
    p.html,
    ``,
    `--${b}--`,
  ]
  const ref = p.inReplyTo ? stripHeaderNewlines(p.inReplyTo).trim() : ""
  const head = [
    `To: ${p.to}`,
    `From: ${p.from}`,
    `Subject: ${stripHeaderNewlines(p.subject)}`,
    ...(ref ? [`In-Reply-To: ${ref}`, `References: ${ref}`] : []),
    `MIME-Version: 1.0`,
  ]
  if (!p.attachments?.length)
    return [...head, `Content-Type: multipart/alternative; boundary="${p.boundary}"`, ``, ...alt(p.boundary), ``].join("\r\n")
  const mixed = `${p.boundary}_m`
  const files = p.attachments.flatMap((a) => {
    const name = stripHeaderNewlines(a.filename).replace(/["\\]/g, "")
    const b64 = (Buffer.isBuffer(a.content) ? a.content : Buffer.from(a.content, "utf-8")).toString("base64").replace(/(.{76})/g, "$1\r\n")
    return [
      `--${mixed}`,
      `Content-Type: ${stripHeaderNewlines(a.mimeType)}; name="${name}"`,
      `Content-Disposition: attachment; filename="${name}"`,
      `Content-Transfer-Encoding: base64`,
      ``,
      b64,
      ``,
    ]
  })
  return [
    ...head,
    `Content-Type: multipart/mixed; boundary="${mixed}"`,
    ``,
    `--${mixed}`,
    `Content-Type: multipart/alternative; boundary="${p.boundary}"`,
    ``,
    ...alt(p.boundary),
    ``,
    ...files,
    `--${mixed}--`,
    ``,
  ].join("\r\n")
}

/**
 * Send a multipart/alternative email with both an HTML body and a
 * plain-text fallback. Use for richly-formatted reports (weekly digest,
 * etc.), clients that can't render HTML get the text version.
 */
export async function sendHtmlEmail(params: {
  to: string | string[]
  subject: string
  html: string
  text: string
  /** See sendEmail. */
  privateCopy?: boolean
  /** Files to attach (e.g. a CSV of detail behind a short summary). */
  attachments?: EmailAttachment[]
  /** Thread it under this earlier Message-ID (<id@host>). */
  inReplyTo?: string | null
}): Promise<SentRef> {
  const connection = await getActiveGmailConnection()
  if (!connection) {
    throw new Error("No Gmail connection, connect in Settings → Integrations")
  }

  const accessToken = await getValidGmailAccessToken()
  const toList = stripHeaderNewlines(
    Array.isArray(params.to) ? params.to.join(", ") : params.to
  )
  const boundary = `tarte_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2)}`

  const raw = buildHtmlMime({
    to: toList,
    from: connection.email,
    subject: params.subject,
    html: params.html,
    text: params.text,
    boundary,
    attachments: params.attachments,
    inReplyTo: params.inReplyTo,
  })

  const base64 = Buffer.from(raw, "utf-8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")

  const res = await fetch(`${GMAIL_API}/messages/send`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ raw: base64 }),
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Gmail HTML send failed (${res.status}): ${text}`)
  }
  return afterSend(res, params.subject, params.privateCopy)
}

/** A call-to-action row, indented to line up with the card text. */
function cta(...buttons: string[]): string {
  return `<div style="padding:0 4px;">${buttons.join("")}</div>`
}

export async function sendFoodSafetyEmail(params: {
  venue: Venue
  templateName: string
  runDate: string
  completedAt: Date
  staffNames: string[]
  items: {
    label: string
    tempCelsius: number | null
    requireTemp: boolean
    passed: boolean | null
    note: string | null
    checkedBy: string | null
  }[]
}) {
  const venueLabel = VENUE_SHORT_LABEL[params.venue] ?? params.venue
  const timeStr = params.completedAt.toLocaleTimeString("en-AU", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Australia/Brisbane",
  })

  const tempItems = params.items.filter((i) => i.requireTemp)
  const breaches = tempItems.filter((i) => i.passed === false)

  const tableLines = tempItems.map((i) => {
    const name = i.label.replace(/(?: — |, )temperature check$/i, "").padEnd(32)
    const temp = i.tempCelsius !== null ? `${i.tempCelsius}°C`.padEnd(8) : "—".padEnd(8)
    const status = i.passed === true ? "PASS" : i.passed === false ? "FAIL ⚠" : "—"
    const note = i.note ? `  [${i.note}]` : ""
    return `  ${name} ${temp} ${status}${note}`
  })

  const result =
    breaches.length === 0
      ? "RESULT: All temperatures within safe limits ✓"
      : `RESULT: ${breaches.length} temperature breach${breaches.length !== 1 ? "es" : ""} recorded ⚠`

  const body = [
    `Tarte Kitchen: HACCP Temperature Record`,
    ``,
    `Date:       ${params.runDate}`,
    `Venue:      ${venueLabel}`,
    `Checklist:  ${params.templateName}`,
    params.staffNames.length > 0 ? `Staff:      ${params.staffNames.join(", ")}` : null,
    `Completed:  ${timeStr}`,
    ``,
    `PRODUCT                                  TEMP     STATUS`,
    `─────────────────────────────────────────────────────────`,
    ...tableLines,
    ``,
    result,
    `Cold storage must be kept at ≤5°C.`,
    ``,
    `─────────────────────────────────────────────────────────`,
    `Records: https://kitchen.tarte.com.au/checklists/food-safety`,
    `Tarte Kitchen`,
  ]
    .filter((l) => l !== null)
    .join("\n")

  const subject =
    breaches.length > 0
      ? `[Tarte] HACCP ${params.templateName} - ${venueLabel} - ${params.runDate} - ${breaches.length} BREACH`
      : `[Tarte] HACCP ${params.templateName} - ${venueLabel} - ${params.runDate} - All pass`

  const resultTile =
    breaches.length === 0
      ? { label: "Result", value: "All pass", sub: "Within safe limits", tone: "done" as const }
      : {
          label: "Result",
          value: `${breaches.length} breach${breaches.length !== 1 ? "es" : ""}`,
          sub: "Cold storage must be kept at 5°C or below",
          tone: "red" as const,
        }
  const tempTable = table(
    [{ header: "Product" }, { header: "Temp", align: "right" }, { header: "Status", align: "right" }],
    tempItems.map((i) => {
      const name = i.label.replace(/(?: — |, )temperature check$/i, "")
      const temp = i.tempCelsius !== null ? `${i.tempCelsius}°C` : "—"
      const status = i.passed === true ? "PASS" : i.passed === false ? "FAIL" : "—"
      const tone: Tone | undefined = i.passed === true ? "done" : i.passed === false ? "red" : undefined
      return [{ text: i.note ? `${name}\n${i.note}` : name }, temp, { text: status, tone, strong: i.passed === false }]
    })
  )
  const recordRows = rows(
    [
      params.staffNames.length > 0 ? { label: "Staff", value: params.staffNames.join(", ") } : null,
      { label: "Checklist", value: params.templateName },
      { label: "Venue", value: venueLabel },
      { label: "Date", value: params.runDate },
      { label: "Completed", value: timeStr },
    ].filter((r): r is { label: string; value: string } => r !== null)
  )
  const html = shell({
    kicker: "Food safety",
    title: "HACCP temperature record",
    subtitle: `${venueLabel} · ${params.templateName} · ${params.runDate}`,
    preheader:
      breaches.length === 0
        ? "All temperatures within safe limits."
        : `${breaches.length} temperature breach${breaches.length !== 1 ? "es" : ""} recorded.`,
    sections: [
      tiles([resultTile, { label: "Completed", value: timeStr, sub: params.runDate }]),
      section("Temperatures", tempTable, {
        tone: breaches.length ? "red" : "done",
        note: "Cold storage must be kept at 5°C or below.",
      }),
      section("Record", recordRows),
      cta(button("Open records", `${APP_URL}/checklists/food-safety`)),
    ],
  })

  return sendHtmlEmail({ to: "accounts@tarte.com.au", subject, text: body, html })
}

export async function sendChecklistAlertEmail(params: {
  to: string[]
  templateName: string
  venue: Venue
  runDate: string
  completedItems: number
  totalItems: number
  minutesOverdue: number
}) {
  const venueLabel = VENUE_SHORT_LABEL[params.venue] ?? params.venue
  const overdueHuman =
    params.minutesOverdue >= 60
      ? `${Math.floor(params.minutesOverdue / 60)}h ${params.minutesOverdue % 60}m`
      : `${params.minutesOverdue}m`
  const body = [
    `The ${params.templateName} checklist at ${venueLabel} is incomplete.`,
    ``,
    `  ${params.completedItems} of ${params.totalItems} items ticked`,
    `  Overdue by ${overdueHuman}`,
    `  Date: ${params.runDate}`,
    ``,
    `Open in Tarte Kitchen:`,
    `https://kitchen.tarte.com.au/checklists`,
    ``,
    `Tarte Kitchen alerts`,
  ].join("\n")
  const html = shell({
    kicker: "Checklist alert",
    title: `${params.templateName} is overdue`,
    subtitle: `${venueLabel} · ${params.runDate}`,
    preheader: `${params.completedItems} of ${params.totalItems} items ticked, overdue by ${overdueHuman}.`,
    sections: [
      tiles([
        { label: "Ticked", value: `${params.completedItems} of ${params.totalItems}`, sub: "items", tone: "warn" },
        { label: "Overdue by", value: overdueHuman, sub: params.runDate, tone: "red" },
      ]),
      section(null, para(`The ${params.templateName} checklist at ${venueLabel} is incomplete.`), { tone: "warn" }),
      cta(button("Open checklists", `${APP_URL}/checklists`)),
    ],
  })
  return sendHtmlEmail({
    to: params.to,
    subject: `[Tarte] ${params.templateName} - ${venueLabel} - overdue`,
    text: body,
    html,
  })
}

export async function sendChecklistCycleEmail(params: {
  rows: {
    templateName: string
    area: string | null
    venue: Venue
    cadence: "WEEKLY" | "MONTHLY"
    cycleLabel: string
    daysLeft: number
    totalItems: number
    openItems: { label: string; lastDone: string | null }[]
  }[]
}) {
  const VENUE_LABEL: Record<string, string> = {
    BURLEIGH: "Burleigh Bakery",
    BEACH_HOUSE: "Beach House",
    TEA_GARDEN: "Tea Garden",
  }
  const VENUE_ORDER = ["BURLEIGH", "BEACH_HOUSE", "TEA_GARDEN"]

  const fmtLastDone = (iso: string | null) => {
    if (!iso) return "never ticked"
    return (
      "last done " +
      new Date(iso).toLocaleDateString("en-AU", {
        day: "numeric",
        month: "short",
        timeZone: "Australia/Brisbane",
      })
    )
  }
  const plural = (n: number) => (n === 1 ? "" : "s")
  const closesText = (r: (typeof params.rows)[number]) =>
    r.cadence === "WEEKLY"
      ? r.daysLeft === 0
        ? "closes today (Sunday)"
        : `closes Sunday, ${r.daysLeft} day${plural(r.daysLeft)} left`
      : r.daysLeft === 0
      ? `last day of ${r.cycleLabel}`
      : `${r.daysLeft} day${plural(r.daysLeft)} left in ${r.cycleLabel}`

  const byVenue = new Map<string, typeof params.rows>()
  for (const r of params.rows) {
    if (!byVenue.has(r.venue)) byVenue.set(r.venue, [])
    byVenue.get(r.venue)!.push(r)
  }

  const blocks: string[] = []
  for (const v of VENUE_ORDER) {
    const rows = byVenue.get(v)
    if (!rows || rows.length === 0) continue
    blocks.push(VENUE_LABEL[v] ?? v)
    blocks.push("─".repeat(48))
    for (const r of rows) {
      const done = r.totalItems - r.openItems.length
      const closes = closesText(r)
      blocks.push(`  ${r.templateName}  (${done}/${r.totalItems} done, ${closes})`)
      for (const it of r.openItems) {
        blocks.push(`    ✗ ${it.label}  (${fmtLastDone(it.lastDone)})`)
      }
      blocks.push("")
    }
  }

  const totalOpen = params.rows.reduce((s, r) => s + r.openItems.length, 0)
  const nLists = params.rows.length

  const body = [
    `Tarte Kitchen: Checklists closing soon`,
    ``,
    `${totalOpen} item${plural(totalOpen)} still open across ${nLists} checklist${plural(nLists)} that roll over shortly.`,
    ``,
    ...blocks,
    `─────────────────────────────────────────────────`,
    `Tick them off: https://kitchen.tarte.com.au/checklists`,
    `Tarte Kitchen`,
  ].join("\n")

  const subject = `[Tarte] Checklists closing soon - ${totalOpen} item${plural(totalOpen)} still open`

  const soonest = params.rows.length ? Math.min(...params.rows.map((r) => r.daysLeft)) : null
  const venueSections: string[] = []
  for (const v of VENUE_ORDER) {
    const rows = byVenue.get(v)
    if (!rows || rows.length === 0) continue
    const inner = rows
      .map((r) => {
        const done = r.totalItems - r.openItems.length
        return (
          subhead(r.templateName, `${done}/${r.totalItems} done · ${closesText(r)}`, r.daysLeft === 0 ? "warn" : "gold") +
          list(r.openItems.map((it) => ({ text: it.label, detail: fmtLastDone(it.lastDone), tone: "warn" as const })))
        )
      })
      .join("")
    venueSections.push(section(VENUE_LABEL[v] ?? v, inner))
  }
  const html = shell({
    kicker: "Checklists",
    title: "Checklists closing soon",
    subtitle: `${totalOpen} item${plural(totalOpen)} still open across ${nLists} checklist${plural(nLists)}`,
    preheader: `${totalOpen} item${plural(totalOpen)} still open across ${nLists} checklist${plural(nLists)} that roll over shortly.`,
    sections: [
      tiles([
        { label: "Still open", value: String(totalOpen), sub: `across ${nLists} checklist${plural(nLists)}`, tone: totalOpen ? "warn" : "done" },
        {
          label: "Closing soonest",
          value: soonest === null ? "—" : soonest === 0 ? "Today" : `${soonest} day${plural(soonest)}`,
          sub: "roll over shortly",
          tone: soonest === 0 ? "warn" : "gold",
        },
      ]),
      ...venueSections,
      cta(button("Tick them off", `${APP_URL}/checklists`)),
    ],
  })

  return sendHtmlEmail({ to: "chloe@tarte.com.au", subject, text: body, html })
}

export async function sendDailySummaryEmail(params: {
  date: string
  venues: {
    venue: string
    rows: {
      name: string
      area: string | null
      status: "COMPLETED" | "PARTIAL" | "NOT_STARTED"
      completedItems: number
      totalItems: number
      completedAt: string | null
      staffNames: string[]
    }[]
  }[]
  totalTemplates: number
  totalIncomplete: number
}) {
  const VENUE_LABEL: Record<string, string> = {
    BURLEIGH: "Burleigh Bakery",
    BEACH_HOUSE: "Beach House",
    TEA_GARDEN: "Tea Garden",
  }

  const dateObj = new Date(params.date)
  const dateHuman = dateObj.toLocaleDateString("en-AU", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Australia/Brisbane",
  })

  const venueBlocks = params.venues.map((v) => {
    const label = VENUE_LABEL[v.venue] ?? v.venue
    const divider = "─".repeat(48)
    const rows = v.rows.map((r) => {
      const icon = r.status === "COMPLETED" ? "✓" : r.status === "PARTIAL" ? "~" : "✗"
      const name = r.name.padEnd(28)
      const detail =
        r.status === "COMPLETED"
          ? `${r.completedAt ?? ""}${r.staffNames.length ? "  " + r.staffNames.join(", ") : ""}`
          : r.status === "PARTIAL"
          ? `${r.completedItems}/${r.totalItems} items`
          : "NOT STARTED"
      return `  ${icon} ${name} ${detail}`
    })
    return [label, divider, ...rows].join("\n")
  })

  const result =
    params.totalIncomplete === 0
      ? "All checklists completed ✓"
      : `${params.totalIncomplete} of ${params.totalTemplates} checklists incomplete`

  const body = [
    `Tarte Kitchen: Daily Checklist Summary`,
    ``,
    dateHuman,
    ``,
    ...venueBlocks.flatMap((b) => [b, ""]),
    result,
    ``,
    `─────────────────────────────────────────────────`,
    `Full records: https://kitchen.tarte.com.au/checklists`,
    `Tarte Kitchen`,
  ].join("\n")

  const subject =
    params.totalIncomplete === 0
      ? `[Tarte] Daily checklists - ${dateHuman} - All done`
      : `[Tarte] Daily checklists - ${dateHuman} - ${params.totalIncomplete} incomplete`

  const completedCount = params.totalTemplates - params.totalIncomplete
  const allDone = params.totalIncomplete === 0
  const venueSections = params.venues.map((v) => {
    const label = VENUE_LABEL[v.venue] ?? v.venue
    const items: ListItem[] = v.rows.map((r) =>
      r.status === "COMPLETED"
        ? {
            text: r.name,
            tone: "done" as const,
            detail: [r.completedAt, r.staffNames.length ? r.staffNames.join(", ") : null].filter(Boolean).join(" · "),
          }
        : r.status === "PARTIAL"
          ? { text: r.name, tone: "gold" as const, detail: `${r.completedItems}/${r.totalItems} items` }
          : { text: r.name, tone: "warn" as const, detail: "Not started" }
    )
    return section(label, list(items))
  })
  const html = shell({
    kicker: "Daily checklists",
    title: "Daily checklists",
    subtitle: dateHuman,
    preheader: allDone ? "All checklists completed." : `${params.totalIncomplete} of ${params.totalTemplates} checklists incomplete.`,
    sections: [
      tiles([
        { label: "Completed", value: `${completedCount} of ${params.totalTemplates}`, tone: allDone ? "done" : "gold" },
        { label: "Incomplete", value: String(params.totalIncomplete), tone: allDone ? "done" : "warn" },
      ]),
      ...venueSections,
      cta(button("Full records", `${APP_URL}/checklists`)),
    ],
  })

  return sendHtmlEmail({ to: "chloe@tarte.com.au", subject, text: body, html })
}
