import { test, before, after, beforeEach } from "node:test"
import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { NextRequest } from "next/server"
import { db } from "@/lib/db"
import { encrypt } from "@/lib/encryption"
import { POST as relay } from "@/app/api/internal/send-email/route"

/**
 * The internal relay (/api/internal/send-email) end to end against a fake
 * Gmail mailbox, added by the pre-push guard on 16 Dec 2026 for the
 * attachments + inReplyTo change. No network, no database: global fetch and
 * gmailConnection.findFirst are swapped for this file only (same harness as
 * sent-tidy.test.ts). Placeholder addresses only; the domain is what counts.
 */

const ME = "relay-test-mailbox@tarte.com.au"
const OWNER = "relay-test-owner@tarte.com.au"
const HIRE = "new.hire@example.test"
const SECRET = "test-cron-secret"
const BASE = "/gmail/v1/users/me/messages"

type Msg = { id: string; labelIds: string[]; raw: string; headers: Record<string, string> }
type Call = { method: string; path: string }

const realFetch = globalThis.fetch
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const dbAny = db as any
const realFindFirst = dbAny.gmailConnection.findFirst
const realKey = process.env.TOKEN_ENCRYPTION_KEY
const realDry = process.env.SENT_TIDY_DRY_RUN
const realSecret = process.env.CRON_SECRET
const realLog = console.log
const realWarn = console.warn

let box = new Map<string, Msg>()
let calls: Call[] = []
let seq = 0

function headersOf(raw: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of raw.split("\r\n\r\n")[0].split("\r\n")) {
    const i = line.indexOf(": ")
    if (i > 0) out[line.slice(0, i)] = line.slice(i + 2)
  }
  return out
}

before(() => {
  process.env.TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("base64")
  process.env.CRON_SECRET = SECRET
  delete process.env.SENT_TIDY_DRY_RUN
  const conn = {
    id: "gc-test",
    email: ME,
    accessToken: encrypt("ya29.kitchen-test"),
    refreshToken: encrypt("1//refresh-test"),
    tokenExpiry: new Date(Date.now() + 3_600_000),
    lastScanAt: null,
    scanFrequency: 60,
    createdAt: new Date("2026-11-05T00:00:00Z"),
    updatedAt: new Date("2026-11-05T00:00:00Z"),
  }
  dbAny.gmailConnection.findFirst = async () => conn
  console.log = () => {}
  console.warn = () => {}
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url)
    if (url.hostname !== "www.googleapis.com") throw new Error(`test blocked network call to ${url.hostname}`)
    const method = init?.method ?? "GET"
    calls.push({ method, path: url.pathname })
    if (method === "POST" && url.pathname === `${BASE}/send`) {
      const raw = Buffer.from((JSON.parse(String(init?.body)) as { raw: string }).raw, "base64url").toString("utf-8")
      const h = headersOf(raw)
      const id = `19b${(++seq).toString(16).padStart(13, "0")}`
      const self = (h.To ?? "").toLowerCase().includes(ME)
      box.set(id, { id, raw, headers: h, labelIds: self ? ["SENT", "INBOX", "UNREAD"] : ["SENT"] })
      return Response.json({ id, threadId: id })
    }
    const get = new RegExp(`^${BASE}/([^/]+)$`).exec(url.pathname)
    if (method === "GET" && get) {
      const m = box.get(decodeURIComponent(get[1]))
      if (!m) return new Response("not found", { status: 404 })
      return Response.json({
        id: m.id,
        internalDate: String(Date.now()),
        labelIds: m.labelIds,
        payload: { headers: ["Subject", "From", "To", "Cc"].filter((n) => m.headers[n] !== undefined).map((name) => ({ name, value: m.headers[name] })) },
      })
    }
    const trash = new RegExp(`^${BASE}/([^/]+)/trash$`).exec(url.pathname)
    if (method === "POST" && trash) {
      const m = box.get(decodeURIComponent(trash[1]))
      if (!m) return new Response("not found", { status: 404 })
      m.labelIds = [...m.labelIds.filter((l) => l !== "INBOX"), "TRASH"]
      return Response.json({ id: m.id, labelIds: m.labelIds })
    }
    return new Response("unexpected call in test", { status: 500 })
  }) as typeof fetch
})

after(() => {
  globalThis.fetch = realFetch
  dbAny.gmailConnection.findFirst = realFindFirst
  console.log = realLog
  console.warn = realWarn
  for (const [k, v] of [["TOKEN_ENCRYPTION_KEY", realKey], ["SENT_TIDY_DRY_RUN", realDry], ["CRON_SECRET", realSecret]] as const) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})

beforeEach(() => {
  box = new Map()
  calls = []
})

const post = (body: unknown, auth = `Bearer ${SECRET}`) =>
  relay(new Request("http://kitchen-app:3000/api/internal/send-email", { method: "POST", headers: { authorization: auth, "content-type": "application/json" }, body: JSON.stringify(body) }) as unknown as NextRequest)

const trashed = (id: string) => box.get(id)!.labelIds.includes("TRASH")
const pdf = Buffer.from("%PDF-1.7\n% Tarte contract\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n")
const contract = { filename: "Contract Example Person, Cafe Cook v1.pdf", mimeType: "application/pdf", data: pdf.toString("base64") }

test("no attachments and no inReplyTo: the same reply as before plus attachments: 0, and the same plain message", async () => {
  const res = await post({ to: OWNER, subject: "Set your Tarte Shifts PIN", html: "<p>Your PIN</p>", text: "Your PIN" })
  assert.equal(res.status, 200)
  const j = await res.json()
  assert.deepEqual(Object.keys(j).sort(), ["attachments", "id", "ok", "subject", "to"])
  assert.deepEqual({ ...j, id: "x" }, { ok: true, to: [OWNER], subject: "Set your Tarte Shifts PIN", id: "x", attachments: 0 })
  const m = box.get(j.id)!
  assert.match(m.headers["Content-Type"], /^multipart\/alternative; boundary="tarte_/)
  assert.ok(!/In-Reply-To|References|multipart\/mixed|Content-Disposition/.test(m.raw))
  // operational mail: never looked up, never trashed
  assert.deepEqual(calls.map((c) => c.method + " " + c.path), [`POST ${BASE}/send`])
  // null and [] mean none too
  const again = await (await post({ to: OWNER, subject: "s", html: "h", attachments: [], inReplyTo: null })).json()
  assert.equal(again.attachments, 0)
})

test("a contract PDF and a reply reference arrive intact, threaded, and counted", async () => {
  const res = await post({ to: OWNER, subject: "Signed: Example Person, Cafe Cook", html: "<p>Signed copy attached</p>", external: true, attachments: [contract], inReplyTo: "<CAB0x1.contract@mail.example.test>" })
  assert.equal(res.status, 200)
  const j = await res.json()
  assert.equal(j.attachments, 1)
  const m = box.get(j.id)!
  assert.equal(m.headers["In-Reply-To"], "<CAB0x1.contract@mail.example.test>")
  assert.equal(m.headers["References"], "<CAB0x1.contract@mail.example.test>")
  assert.equal(m.raw.split("\r\n\r\n")[0].match(/^In-Reply-To: /gm)?.length, 1)
  assert.match(m.headers["Content-Type"], /^multipart\/mixed; boundary="/)
  assert.ok(m.raw.includes('Content-Type: application/pdf; name="Contract Example Person, Cafe Cook v1.pdf"'))
  const part = m.raw.split('filename="Contract Example Person, Cafe Cook v1.pdf"\r\nContent-Transfer-Encoding: base64\r\n\r\n')[1].split("\r\n\r\n")[0]
  assert.ok(Buffer.from(part.replace(/\r\n/g, ""), "base64").equals(pdf))
})

test("header injection through filename, mimeType or inReplyTo is refused before anything is sent", async () => {
  const base = { to: OWNER, subject: "APPROVE CONTRACT: Example Person, Cafe Cook, Tarte Beach House", html: "<p>x</p>" }
  for (const bad of [
    { attachments: [{ ...contract, filename: "c.pdf\r\nBcc: someone@example.test" }] },
    { attachments: [{ ...contract, filename: 'c.pdf"; x="y' }] },
    { attachments: [{ ...contract, mimeType: "application/pdf\r\nBcc: someone@example.test" }] },
    { attachments: [{ ...contract, mimeType: "application/pdf; name=x.exe" }] },
    { inReplyTo: "<a@b>\r\nBcc: someone@example.test" },
    { inReplyTo: "<a@b>\nBcc: someone@example.test" },
    { inReplyTo: "<a@b> <c@d>" },
    { inReplyTo: { id: "<a@b>" } },
    { attachments: { 0: contract } },
  ]) {
    const res = await post({ ...base, ...bad })
    assert.equal(res.status, 400, JSON.stringify(bad).slice(0, 80))
  }
  assert.equal(calls.length, 0)
})

test("a type name borrowed from Object.prototype is refused with a 400, never sent and never a crash", async () => {
  const exe = Buffer.from("MZ\x90\x00 not a contract").toString("base64")
  for (const mimeType of ["constructor", "toString", "__proto__", "valueOf", "hasOwnProperty"]) {
    const res = await post({ to: OWNER, subject: "Signed: Example Person", html: "<p>x</p>", attachments: [{ filename: "contract.pdf", mimeType, data: exe }] })
    assert.equal(res.status, 400, mimeType)
    assert.match((await res.json()).error, /type must be one of/, mimeType)
  }
  assert.equal(calls.length, 0)
})

test("wrong secret: 401 before the body is even read", async () => {
  const res = await post({ to: OWNER, subject: "s", html: "h", attachments: [contract] }, "Bearer nope")
  assert.equal(res.status, 401)
  assert.equal(calls.length, 0)
})

test("private copy: trashed for our own address even with external: true; never for a new hire's address", async () => {
  // Shifts sets external: true on every send; to our own address the flag now holds.
  const toOwner = await (await post({ to: OWNER, subject: "Tarte Shifts super check, w/e 15 Dec", html: "<p>x</p>", external: true, privateCopy: true })).json()
  assert.equal(trashed(toOwner.id), true)

  // A new hire's personal address: the Sent copy stays, and Gmail is not even asked.
  calls = []
  const toHire = await (await post({ to: HIRE, subject: "Your signed copy: Employment Contract", html: "<p>x</p>", external: true, privateCopy: true, attachments: [contract] })).json()
  assert.equal(toHire.ok, true)
  assert.equal(trashed(toHire.id), false)
  assert.deepEqual(calls.map((c) => c.path), [`${BASE}/send`])

  // Mixed list without external is refused outright (unchanged).
  assert.equal((await post({ to: `${OWNER}, ${HIRE}`, subject: "s", html: "h", privateCopy: true })).status, 400)
  // external: true with two addresses is refused too (one recipient only).
  assert.equal((await post({ to: `${OWNER}, ${HIRE}`, subject: "s", html: "h", external: true, privateCopy: true })).status, 400)

  // Look-alike domains are external: kept.
  const lookalike = await (await post({ to: "owner@tarte.com.au.example.test", subject: "Tarte Shifts super check", html: "<p>x</p>", external: true, privateCopy: true })).json()
  assert.equal(trashed(lookalike.id), false)

  // privateCopy must be the boolean true.
  const truthy = await (await post({ to: OWNER, subject: "Tarte Shifts super check", html: "<p>x</p>", privateCopy: "true" })).json()
  assert.equal(trashed(truthy.id), false)
})

test("private copy to the connected mailbox itself keeps the inbox copy", async () => {
  const j = await (await post({ to: `${OWNER}, ${ME}`, subject: "Tarte Shifts payroll check, week ending 15 Dec", html: "<p>x</p>", privateCopy: true })).json()
  assert.equal(trashed(j.id), false)
  assert.ok(box.get(j.id)!.labelIds.includes("INBOX"))
})

test("APPROVE CONTRACT to the owner through the relay: Sent copy trashed with or without the flag; a reply is kept", async () => {
  const subject = "APPROVE CONTRACT: Example Person, Cafe Cook, Tarte Beach House"
  const flagged = await (await post({ to: OWNER, subject, html: "<p>Pay: $62,000 + super</p>", external: true, privateCopy: true, attachments: [contract] })).json()
  assert.equal(trashed(flagged.id), true)
  const plain = await (await post({ to: OWNER, subject, html: "<p>Pay: $62,000 + super</p>", external: true, attachments: [contract] })).json()
  assert.equal(trashed(plain.id), true)
  const reply = await (await post({ to: OWNER, subject: `Re: ${subject}`, html: "<p>ok</p>", inReplyTo: "<CAB0x1.contract@mail.example.test>" })).json()
  assert.equal(trashed(reply.id), false)
})
