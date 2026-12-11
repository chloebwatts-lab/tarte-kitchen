import { test } from "node:test"
import assert from "node:assert/strict"
import {
  REPLY_MAX,
  SUGGESTIONS_HREF,
  WHAT_MAX,
  WHY_MAX,
  cleanReply,
  cleanSuggestion,
  exportOpenText,
  mayUseSuggestions,
  sortSuggestions,
  suggestionBadge,
  suggestionSubject,
  whenLabel,
  type SuggestionLike,
} from "./suggest"
import { renderSuggestionEmail } from "./suggest-email"
import { isManagerRole, type PersonRole } from "@/lib/person-auth"
import { tierForHref } from "@/lib/access/tiers"

/**
 * Edge cases for Suggest a change (test-guard, 10 Dec 2026): who may manage,
 * what a hostile form post can and cannot carry into the row, Brisbane time
 * around midnight, and the email header. Pure, no database.
 */

const base: SuggestionLike = {
  id: "a",
  byName: "Test Person",
  screen: "Pastry Orders: Today, both venues",
  what: "Show the cake message bigger",
  why: "",
  urgency: "NICE",
  status: "NEW",
  reply: "",
  replyBy: "",
  createdIso: "2026-12-09T05:00:00.000Z",
  hasPhoto: false,
}
const s = (over: Partial<SuggestionLike>): SuggestionLike => ({ ...base, ...over })

test("use: exact OWNER role and Shawna's or Chloe's last name, no loose matches", () => {
  for (const role of ["owner", "Owner", " OWNER", "OWNER ", "", "ADMIN", "MANAGER", undefined, null]) {
    assert.equal(mayUseSuggestions({ role, last: "Pate" }), false, `role ${JSON.stringify(role)} must not have it`)
  }
  for (const last of ["Paterson", "pat", "", "Watt", "Pate Smith", undefined, null]) {
    assert.equal(mayUseSuggestions({ role: "OWNER", last }), false, `last ${JSON.stringify(last)} must not have it`)
  }
  assert.equal(mayUseSuggestions({ role: "OWNER", last: "  PATE " }), true)
})

test("use: no other manager, supervisor or staff member has it (Shawna, 11 Dec 2026)", () => {
  const roles: PersonRole[] = ["OWNER", "MANAGER", "SUPERVISOR", "STAFF"]
  assert.deepEqual(roles.filter((r) => mayUseSuggestions({ role: r, last: "Pate" })), ["OWNER"])
  assert.deepEqual(roles.filter((r) => mayUseSuggestions({ role: r, last: "Nguyen" })), [])
  // Pastry Orders' own manager actions let a supervisor in; this check must
  // not be "simplified" to isManagerRole.
  assert.equal(isManagerRole("SUPERVISOR"), true)
})

test("cleanSuggestion: a hostile post cannot set who sent it, the status or the reply", () => {
  const post = {
    what: "Bigger font on the print",
    why: "",
    urgency: "SOON",
    screen: "Pastry Orders: Today, Burleigh",
    byId: "someone-else",
    byName: "Manager Person",
    status: "DONE",
    reply: "Already done",
    replyBy: "Owner Person",
    photoType: "image/svg+xml",
  } as unknown as Parameters<typeof cleanSuggestion>[0]
  const r = cleanSuggestion(post)
  assert.ok(r.ok)
  assert.deepEqual(Object.keys(r.value).sort(), ["screen", "urgency", "what", "why"])
})

test("cleanSuggestion: non-text values and blank-only text are refused", () => {
  const bad = (v: unknown) => v as Parameters<typeof cleanSuggestion>[0]
  assert.equal(cleanSuggestion(bad({ what: 42, urgency: "NICE" })).ok, false)
  assert.equal(cleanSuggestion(bad({ what: { toString: () => "x" }, urgency: "NICE" })).ok, false)
  assert.equal(cleanSuggestion(bad({ what: "\n\n\n \t ", urgency: "NICE" })).ok, false)
  assert.equal(cleanSuggestion(bad({ what: "Bigger", urgency: "urgent" })).ok, false, "urgency is case sensitive")
  const r = cleanSuggestion(bad({ what: "Bigger", why: ["x"], urgency: "NICE", screen: { evil: true } }))
  assert.ok(r.ok)
  assert.equal(r.value.why, "")
  assert.equal(r.value.screen, "Pastry Orders")
})

test("cleanSuggestion: limits are inclusive and counted after tidying", () => {
  assert.equal(cleanSuggestion({ what: "w".repeat(WHAT_MAX), urgency: "NICE", screen: "" }).ok, true)
  assert.equal(cleanSuggestion({ what: "ok", why: "y".repeat(WHY_MAX), urgency: "NICE", screen: "" }).ok, true)
  assert.equal(cleanSuggestion({ what: "ok", why: "y".repeat(WHY_MAX + 1), urgency: "NICE", screen: "" }).ok, false)
  // 2,000 spaces between two words tidy down to one: well under the limit.
  const r = cleanSuggestion({ what: `Croissant${" ".repeat(2000)}count`, urgency: "NICE", screen: "" })
  assert.ok(r.ok)
  assert.equal(r.value.what, "Croissant count")
})

test("cleanReply: exactly the limit is kept, Windows line breaks tidied, non-text is blank", () => {
  assert.equal(cleanReply("r".repeat(REPLY_MAX)), "r".repeat(REPLY_MAX))
  assert.equal(cleanReply("On the list\r\n\r\n\r\nfor Friday"), "On the list\n\nfor Friday")
  assert.equal(cleanReply(12), "")
  assert.equal(cleanReply(null), "")
})

test("whenLabel: Brisbane, no daylight saving, around midnight", () => {
  // 13:30 UTC is 11:30 pm in Brisbane (Sydney would already be the next day).
  assert.match(whenLabel("2026-12-09T13:30:00Z"), /^Wed,? 9 Dec,? 11:30\s?pm$/i)
  assert.match(whenLabel("2026-12-09T14:30:00Z"), /^Thu,? 10 Dec,? 12:30\s?am$/i)
  assert.equal(whenLabel(""), "")
})

test("export: the copied date is the Brisbane day, the input is not reordered", () => {
  const list = [s({ id: "nice", urgency: "NICE" }), s({ id: "urgent", urgency: "URGENT", what: "Urgent one" })]
  const text = exportOpenText(list, new Date("2026-12-09T14:30:00Z"))
  assert.match(text, /copied Thu,? 10 Dec,? 2026\./)
  assert.deepEqual(
    list.map((x) => x.id),
    ["nice", "urgent"]
  )
  assert.ok(!/[\u2013\u2014]/.test(text), "no dashes")
})

test("export: unknown urgency or status words fall back to the raw value", () => {
  const text = exportOpenText([s({ urgency: "WHENEVER", status: "NEW" })], new Date("2026-12-10T00:00:00Z"))
  assert.match(text, /1\. WHENEVER, New/)
})

test("sortSuggestions: odd urgency after nice to have; closed urgent stays below open nice", () => {
  const list = [
    s({ id: "closed-urgent", urgency: "URGENT", status: "DONE", createdIso: "2026-12-09T00:00:00Z" }),
    s({ id: "odd", urgency: "WHENEVER", createdIso: "2026-12-01T00:00:00Z" }),
    s({ id: "nice", urgency: "NICE", createdIso: "2026-12-08T00:00:00Z" }),
    s({ id: "notdoing-old", status: "NOT_DOING", createdIso: "2026-11-01T00:00:00Z" }),
  ]
  assert.deepEqual(
    sortSuggestions(list).map((x) => x.id),
    ["nice", "odd", "closed-urgent", "notdoing-old"]
  )
  assert.deepEqual(sortSuggestions([]), [])
})

test("subject: always one header line, a blank name reads Someone", () => {
  const subj = suggestionSubject({ urgency: "SOON", byName: "   ", what: "Fix it\r\nBcc: someone@example.com" })
  assert.ok(!/[\r\n]/.test(subj), "no line breaks in the subject")
  assert.equal(subj, "Pastry Orders suggestion from Someone: Fix it Bcc: someone@example.com")
})

test("badge: zero or a negative count shows nothing", () => {
  assert.equal(suggestionBadge(-1, 0), "")
  assert.equal(suggestionBadge(0, 3), "")
  assert.equal(suggestionBadge(2, 0), "2 new suggestions")
})

test("email: the name and the screen are escaped too, not only the text", () => {
  const m = renderSuggestionEmail({
    byName: "<i>Test</i> Person",
    screen: 'Pastry Orders: search "<script>x</script>", Burleigh',
    what: "Line one\nLine two",
    why: "",
    urgency: "SOON",
    createdIso: "2026-12-09T13:30:00Z",
    hasPhoto: false,
  })
  assert.ok(!m.html.includes("<script>"))
  assert.ok(!m.html.includes("<i>Test</i>"))
  assert.ok(m.html.includes("&lt;script&gt;"))
  assert.ok(!m.html.includes("Urgent suggestion"))
  assert.ok(!/[\u2013\u2014]|&mdash;|&ndash;/.test(m.html), "no dashes in the html")
  assert.match(m.text, /How urgent: Soon/)
  assert.match(m.text, /Wed,? 9 Dec,? 11:30\s?pm/)
})

test("the email link opens Change requests on a page every signed-in tier may open", () => {
  assert.equal(SUGGESTIONS_HREF, "/kitchen/pastry/orders?panel=requests")
  // Pastry Orders and the photo route are STAFF tier: the list and the photo
  // must be filtered in the action and the route, which they are.
  assert.equal(tierForHref("/kitchen/pastry/orders"), "STAFF")
  assert.equal(tierForHref("/kitchen/pastry/orders/suggest/photo/abc"), "STAFF")
})
