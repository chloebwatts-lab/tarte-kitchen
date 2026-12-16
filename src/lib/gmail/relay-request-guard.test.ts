import { test } from "node:test"
import assert from "node:assert/strict"
import { parseInReplyTo, parseRelayAttachments, relayPrivateCopy, RELAY_MAX_FILE_BYTES, RELAY_MAX_TOTAL_BYTES } from "./relay-request"
import { buildHtmlMime } from "./send"
import { decideTrash, isPrivateSentSubject, matchPrivateSentSubject, sweepQuery, PRIVATE_SENT_PATTERNS, type SentMeta } from "./sent-tidy-rules"

/**
 * Pre-push guard, 16 Dec 2026: the relay's attachments + inReplyTo change.
 * Pure parts only; the route end to end is in relay-route.test.ts.
 */

const pdf = (extra = 0) => Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(extra)])
const file = (data: string, over: Record<string, unknown> = {}) => ({ filename: "Contract Example Person v1.pdf", mimeType: "application/pdf", data, ...over })
const one = (data: string, over: Record<string, unknown> = {}) => parseRelayAttachments([file(data, over)])

test("type names that live on Object.prototype are refused, not trusted and not thrown", () => {
  const anyBytes = Buffer.from("MZ\x90\x00 not a contract").toString("base64")
  for (const mimeType of ["constructor", "toString", "__proto__", "valueOf", "hasOwnProperty", "isPrototypeOf", "propertyIsEnumerable"]) {
    let r: ReturnType<typeof parseRelayAttachments> | undefined
    assert.doesNotThrow(() => { r = one(anyBytes, { mimeType }) }, mimeType)
    assert.equal(r!.ok, false, mimeType)
  }
})

test("base64: standard alphabet, canonical padding, whitespace allowed; nothing else", () => {
  const b = pdf().toString("base64")
  assert.ok(one(b).ok)
  assert.ok(one(b.replace(/(.{4})/g, "$1\n")).ok) // wrapped
  assert.ok(one(`  ${b}\t`).ok)
  // base64url, a data: URL, a missing pad, an extra pad, non-zero pad bits
  assert.equal(one(b.replace(/\+/g, "-").replace(/\//g, "_") + "-_").ok, false)
  assert.equal(one(`data:application/pdf;base64,${b}`).ok, false)
  assert.equal(one("JVBERi0").ok, false)
  assert.equal(one("JVBERi0==").ok, false)
  assert.equal(one("JVBERi1=").ok, false)
  assert.equal(one("====").ok, false)
  assert.equal(one("   ").ok, false)
  // data that is not a string at all
  for (const data of [null, 42, ["JVBERi0="], { b64: "JVBERi0=" }]) assert.equal(parseRelayAttachments([{ ...file(""), data }]).ok, false, String(data))
})

test("size caps hold exactly at the edge: 10 MB a file and 15 MB in all pass, one byte more does not", () => {
  const head = pdf().length
  const ten = pdf(RELAY_MAX_FILE_BYTES - head)
  assert.equal(ten.length, RELAY_MAX_FILE_BYTES)
  assert.ok(one(ten.toString("base64")).ok)
  assert.equal(one(pdf(RELAY_MAX_FILE_BYTES - head + 1).toString("base64")).ok, false)

  const a = pdf(RELAY_MAX_FILE_BYTES - head).toString("base64")
  const b = pdf(RELAY_MAX_TOTAL_BYTES - RELAY_MAX_FILE_BYTES - head)
  assert.ok(parseRelayAttachments([file(a), file(b.toString("base64"))]).ok)
  const over = parseRelayAttachments([file(a), file(pdf(RELAY_MAX_TOTAL_BYTES - RELAY_MAX_FILE_BYTES - head + 1).toString("base64"))])
  assert.equal(over.ok, false)
  if (!over.ok) assert.match(over.error, /15 MB in all/)
})

test("the parsed files round-trip through the MIME byte for byte, names trimmed", () => {
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9])
  const csv = Buffer.from("item,qty,unit\nAnchor butter 5kg,4,block\nBridor croissant x60,2,carton\n")
  const r = parseRelayAttachments([
    file(pdf(300).toString("base64"), { filename: "  Contract Example Person v1.pdf  " }),
    file(jpg.toString("base64"), { filename: "signature.jpg", mimeType: "image/jpeg" }),
    file(csv.toString("base64"), { filename: "order 16 Dec.csv", mimeType: "text/csv" }),
  ])
  assert.ok(r.ok)
  if (!r.ok) return
  assert.equal(r.value[0].filename, "Contract Example Person v1.pdf")
  const raw = buildHtmlMime({ to: "owner@example.test", from: "office@example.test", subject: "Signed copy", html: "<p>x</p>", text: "x", boundary: "b9", attachments: r.value })
  for (const [name, bytes] of [["Contract Example Person v1.pdf", pdf(300)], ["signature.jpg", jpg], ["order 16 Dec.csv", csv]] as const) {
    const body = raw.split(`filename="${name}"\r\nContent-Transfer-Encoding: base64\r\n\r\n`)[1]?.split("\r\n\r\n")[0]
    assert.ok(body, name)
    assert.ok(Buffer.from(body.replace(/\r\n/g, ""), "base64").equals(bytes), name)
  }
  // every header line before the first blank line is one of ours
  const head = raw.split("\r\n\r\n")[0].split("\r\n").map((l) => l.split(":")[0])
  assert.deepEqual(head, ["To", "From", "Subject", "MIME-Version", "Content-Type"])
})

test("inReplyTo: surrounding whitespace and a trailing newline are trimmed off, an inner one is refused", () => {
  assert.deepEqual(parseInReplyTo("<CAB0x1@mail.example.test>\r\n"), { ok: true, value: "<CAB0x1@mail.example.test>" })
  for (const bad of ["<a@b>\r\nBcc: x@example.test", "<a@b> Bcc: x@example.test", "<a\r\n@b>", "<a@b>,<c@d>", "<>", "<@b>", "<a@>", "a@b", ["<a@b>"], true]) {
    assert.equal(parseInReplyTo(bad).ok, false, JSON.stringify(bad))
  }
  assert.equal(parseInReplyTo(`<${"a".repeat(296)}@b>`).ok, true)
  assert.equal(parseInReplyTo(`<${"a".repeat(297)}@b>`).ok, false)
  // the MIME backstop still strips a newline even if a caller skips the parser
  const raw = buildHtmlMime({ to: "a@example.test", from: "b@example.test", subject: "s", html: "h", text: "t", boundary: "b3", inReplyTo: "<a@b>\r\nBcc: x@example.test" })
  assert.ok(!/\r\nBcc:/.test(raw))
})

test("relayPrivateCopy is never true for an address outside the domain, however it is dressed up", () => {
  for (const r of ["owner@tarte.com.au.example.test", "owner@example.test", "owner@sub.tarte.com.au", "owner@tarte.com.au ", "Owner <owner@tarte.com.au>", "owner@TARTE.COM.AU", "owner@tarte.com"]) {
    assert.equal(relayPrivateCopy(true, [r]), false, r)
  }
  assert.equal(relayPrivateCopy(true, ["owner@tarte.com.au", "owner@example.test"]), false)
  assert.equal(relayPrivateCopy(1, ["owner@tarte.com.au"]), false)
})

const ME = "mailbox@tarte.com.au"
const sent = (subject: string, over: Partial<SentMeta> = {}): SentMeta => ({
  id: "19b0000000000001",
  internalDate: Date.parse("2026-12-16T00:00:00Z"),
  labelIds: ["SENT"],
  subject,
  from: `Tarte <${ME}>`,
  to: "owner@tarte.com.au",
  cc: "",
  ...over,
})

test("APPROVE CONTRACT: only the app's exact subject; people's wording, replies and forwards stay", () => {
  assert.equal(matchPrivateSentSubject("APPROVE CONTRACT: Example Person, Cafe Cook, Tarte Beach House")?.key, "approve-contract")
  for (const s of [
    "Re: APPROVE CONTRACT: Example Person, Cafe Cook, Tarte Beach House",
    "Fwd: APPROVE CONTRACT: Example Person",
    "FW: APPROVE CONTRACT: Example Person",
    "Approve contract: Example Person",
    "Approve Contract: Example Person",
    "APPROVE CONTRACT Example Person",
    "APPROVE CONTRACT - Example Person",
    "APPROVED CONTRACT: Example Person",
    "Please APPROVE CONTRACT: Example Person",
    "Can you approve the contract for Example Person?",
    "Contract approved: Example Person",
    "Your signed copy: Employment Contract",
    "Your contract from Tarte Beach House",
  ]) assert.equal(isPrivateSentSubject(s), false, s)
})

test("APPROVE CONTRACT copies follow every decideTrash safety rule", () => {
  const s = "APPROVE CONTRACT: Example Person, Cafe Cook, Tarte Beach House"
  assert.equal(decideTrash(sent(s), ME).trash, true)
  // an old one is still the app's (app-only), so it goes too
  assert.equal(decideTrash(sent(s, { internalDate: Date.parse("2026-12-02T00:00:00Z") }), ME).trash, true)
  assert.deepEqual(decideTrash(sent(s, { labelIds: ["SENT", "INBOX"] }), ME), { trash: false, reason: "also in the Inbox" })
  assert.deepEqual(decideTrash(sent(s, { to: ME }), ME), { trash: false, reason: "this mailbox is a recipient" })
  assert.deepEqual(decideTrash(sent(s, { from: "Owner <owner@tarte.com.au>" }), ME), { trash: false, reason: "not sent from this mailbox" })
  assert.deepEqual(decideTrash(sent(s, { labelIds: ["INBOX"] }), ME), { trash: false, reason: "not a Sent message" })
  // its weekly sweep search stays inside Sent
  const p = PRIVATE_SENT_PATTERNS.find((x) => x.key === "approve-contract")!
  assert.equal(sweepQuery(p, 7, Date.parse("2026-12-16T00:00:00Z")).startsWith('in:sent -in:trash subject:"APPROVE CONTRACT"'), true)
})
