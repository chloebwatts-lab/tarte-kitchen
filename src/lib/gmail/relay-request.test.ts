import { test } from "node:test"
import assert from "node:assert/strict"
import { parseInReplyTo, parseRelayAttachments, relayPrivateCopy, RELAY_MAX_FILE_BYTES, RELAY_MAX_FILES } from "./relay-request"
import { buildHtmlMime } from "./send"
import { isPrivateSentSubject, matchPrivateSentSubject } from "./sent-tidy-rules"

const pdf = Buffer.from("%PDF-1.4\n1 0 obj\n<< >>\nendobj\n%%EOF\n")
const b64 = (b: Buffer) => b.toString("base64")
const file = (over: Record<string, unknown> = {}) => ({ filename: "Contract Example Person v1.pdf", mimeType: "application/pdf", data: b64(pdf), ...over })

test("no attachments field, null or an empty list: nothing attached", () => {
  for (const raw of [undefined, null, []]) assert.deepEqual(parseRelayAttachments(raw), { ok: true, value: [] })
})

test("a real PDF comes back as bytes with its name and type", () => {
  const r = parseRelayAttachments([file()])
  assert.ok(r.ok)
  if (!r.ok) return
  assert.equal(r.value.length, 1)
  assert.equal(r.value[0].filename, "Contract Example Person v1.pdf")
  assert.equal(r.value[0].mimeType, "application/pdf")
  assert.ok(Buffer.isBuffer(r.value[0].content) && (r.value[0].content as Buffer).equals(pdf))
  // Line-wrapped base64 is fine.
  assert.ok(parseRelayAttachments([file({ data: b64(pdf).replace(/(.{8})/g, "$1\r\n") })]).ok)
})

test("files that are not what they say, or not base64, are refused", () => {
  const bad = (over: Record<string, unknown>) => {
    const r = parseRelayAttachments([file(over)])
    assert.equal(r.ok, false, JSON.stringify(over).slice(0, 80))
    return r.ok ? "" : r.error
  }
  assert.match(bad({ data: b64(Buffer.from("<html>not a pdf</html>")) }), /not really application\/pdf/)
  assert.match(bad({ mimeType: "application/x-msdownload" }), /type must be one of/)
  assert.match(bad({ mimeType: "image/jpeg" }), /not really image\/jpeg/)
  assert.match(bad({ data: "%%%not base64%%%" }), /base64/)
  assert.match(bad({ data: "QUJD=" }), /base64/)
  assert.match(bad({ data: "" }), /base64/)
  assert.match(bad({ filename: "a\r\nBcc: x@example.test" }), /filename/)
  assert.match(bad({ filename: "../../etc/passwd" }), /filename/)
  assert.match(bad({ filename: 'say "hi".pdf' }), /filename/)
  assert.match(bad({ filename: "x".repeat(121) }), /filename/)
  assert.equal(parseRelayAttachments("nope").ok, false)
  assert.equal(parseRelayAttachments([null]).ok, false)
  // JPEG, PNG and CSV pass on their own bytes.
  assert.ok(parseRelayAttachments([file({ filename: "p.jpg", mimeType: "image/jpeg", data: b64(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2])) })]).ok)
  assert.ok(parseRelayAttachments([file({ filename: "p.png", mimeType: "image/png", data: b64(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])) })]).ok)
  assert.ok(parseRelayAttachments([file({ filename: "x.csv", mimeType: "text/csv", data: b64(Buffer.from("a,b\n1,2\n")) })]).ok)
})

test("caps: file count, one file's size, and the total", () => {
  assert.match(String((parseRelayAttachments(Array.from({ length: RELAY_MAX_FILES + 1 }, () => file())) as { error: string }).error), /At most 5/)
  const big = Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(RELAY_MAX_FILE_BYTES)])
  assert.match(String((parseRelayAttachments([file({ data: b64(big) })]) as { error: string }).error), /over 10 MB/)
  const eight = b64(Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(8 * 1024 * 1024)]))
  assert.match(String((parseRelayAttachments([file({ data: eight }), file({ data: eight })]) as { error: string }).error), /over 15 MB in all/)
})

test("inReplyTo: one Message-ID or nothing; never a header smuggled in", () => {
  assert.deepEqual(parseInReplyTo(undefined), { ok: true, value: null })
  assert.deepEqual(parseInReplyTo(""), { ok: true, value: null })
  assert.deepEqual(parseInReplyTo(" <CAB123.abc@mail.gmail.com> "), { ok: true, value: "<CAB123.abc@mail.gmail.com>" })
  for (const bad of ["CAB123@mail.gmail.com", "<a@b>\r\nBcc: x@example.test", "<a b@c>", "<a@b> <c@d>", 42]) assert.equal(parseInReplyTo(bad).ok, false, String(bad))
})

test("the Sent copy is trashed on request only when every recipient is ours, external or not", () => {
  assert.equal(relayPrivateCopy(true, ["chloe@tarte.com.au"]), true)
  assert.equal(relayPrivateCopy(true, ["new.hire@example.test"]), false)
  assert.equal(relayPrivateCopy(true, ["chloe@tarte.com.au", "x@example.test"]), false)
  assert.equal(relayPrivateCopy(false, ["chloe@tarte.com.au"]), false)
  assert.equal(relayPrivateCopy("yes", ["chloe@tarte.com.au"]), false)
  assert.equal(relayPrivateCopy(true, []), false)
})

test("a reply threads: In-Reply-To and References carry the earlier Message-ID", () => {
  const raw = buildHtmlMime({ to: "owner@example.test", from: "office@example.test", subject: "APPROVE CONTRACT: Example", html: "<p>x</p>", text: "x", boundary: "b1", inReplyTo: "<abc@mail.example>" })
  assert.match(raw, /\r\nIn-Reply-To: <abc@mail\.example>\r\nReferences: <abc@mail\.example>\r\nMIME-Version: 1\.0\r\n/)
  assert.doesNotMatch(buildHtmlMime({ to: "a@example.test", from: "b@example.test", subject: "s", html: "h", text: "t", boundary: "b2" }), /In-Reply-To|References/)
})

test("APPROVE CONTRACT emails (a contract with pay) are on the private Sent list", () => {
  assert.equal(matchPrivateSentSubject("APPROVE CONTRACT: Example Person, FOH Supervisor, Tarte Bakery & Cafe")?.key, "approve-contract")
  assert.equal(isPrivateSentSubject("Re: APPROVE CONTRACT: Example Person"), false)
  assert.equal(isPrivateSentSubject("Please approve the contract"), false)
})
