import { test } from "node:test"
import assert from "node:assert/strict"
import {
  SUGGEST_TO,
  WHAT_MAX,
  REPLY_MAX,
  cleanReply,
  cleanSuggestion,
  exportOpenText,
  isOpenSuggestion,
  mayUseSuggestions,
  maySeeSuggestion,
  screenLabel,
  sortSuggestions,
  suggestionBadge,
  suggestionSubject,
  whenLabel,
  type SuggestionLike,
} from "./suggest"
import { renderSuggestionEmail } from "./suggest-email"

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

test("cleanSuggestion: what to change is required, urgency must be one of the three", () => {
  assert.deepEqual(cleanSuggestion({ what: "   ", why: "", urgency: "NICE", screen: "x" }), { ok: false, error: "Say what you would like changed." })
  assert.equal(cleanSuggestion({ what: "Bigger font", urgency: "WHENEVER", screen: "x" }).ok, false)
  assert.equal(cleanSuggestion({ what: "Bigger font", screen: "x" }).ok, false)
  assert.equal(cleanSuggestion(null).ok, false)
  const r = cleanSuggestion({ what: "  Bigger   font \r\n\r\n\r\n\r\non the print ", why: " so it reads ", urgency: "URGENT", screen: "" })
  assert.ok(r.ok)
  assert.deepEqual(r.value, { what: "Bigger font\n\non the print", why: "so it reads", urgency: "URGENT", screen: "Pastry Orders" })
})

test("cleanSuggestion: long text is refused, the screen is one short line", () => {
  assert.equal(cleanSuggestion({ what: "x".repeat(WHAT_MAX + 1), urgency: "SOON", screen: "" }).ok, false)
  assert.equal(cleanSuggestion({ what: "ok", why: "y".repeat(WHAT_MAX + 1), urgency: "SOON", screen: "" }).ok, false)
  const r = cleanSuggestion({ what: "ok", urgency: "SOON", screen: `a\nb${"c".repeat(400)}` })
  assert.ok(r.ok)
  assert.ok(!r.value.screen.includes("\n"))
  assert.equal(r.value.screen.length, 160)
})

test("cleanReply: tidy, blank allowed, too long is null", () => {
  assert.equal(cleanReply("  On the list for next week  "), "On the list for next week")
  assert.equal(cleanReply(""), "")
  assert.equal(cleanReply(undefined), "")
  assert.equal(cleanReply("z".repeat(REPLY_MAX + 1)), null)
})

test("only Shawna and Chloe have Suggest a change (Shawna, 11 Dec 2026)", () => {
  assert.equal(mayUseSuggestions({ role: "OWNER", last: "Pate" }), true)
  assert.equal(mayUseSuggestions({ role: "OWNER", last: "Watts" }), true)
  assert.equal(mayUseSuggestions({ role: "MANAGER", last: "Smith" }), false)
  assert.equal(mayUseSuggestions({ role: "OWNER", last: "Smith" }), false)
  assert.equal(mayUseSuggestions({ role: "STAFF", last: "Pate" }), false)
  assert.equal(mayUseSuggestions(null), false)
})

test("one suggestion is seen by owners and managers, or by the person who sent it", () => {
  assert.equal(maySeeSuggestion({ id: "staff-1", manage: false }, "staff-1"), true)
  assert.equal(maySeeSuggestion({ id: "staff-2", manage: false }, "staff-1"), false)
  assert.equal(maySeeSuggestion({ id: "boss", manage: true }, "staff-1"), true)
  assert.equal(maySeeSuggestion({ id: "", manage: false }, ""), false)
  assert.equal(maySeeSuggestion(null, "staff-1"), false)
})

test("open is New and Planned; closed ones are history", () => {
  assert.equal(isOpenSuggestion("NEW"), true)
  assert.equal(isOpenSuggestion("PLANNED"), true)
  assert.equal(isOpenSuggestion("DONE"), false)
  assert.equal(isOpenSuggestion("NOT_DOING"), false)
})

test("screenLabel says the view and the venue, or the search", () => {
  assert.equal(screenLabel("Today", "Both"), "Pastry Orders: Today, both venues")
  assert.equal(screenLabel("Celebration cakes", "Burleigh"), "Pastry Orders: Celebration cakes, Burleigh")
  assert.equal(screenLabel("Today", "Currumbin", "  a customer name "), "Pastry Orders: a search, Currumbin", "search words never leave the screen")
  assert.equal(screenLabel("", "Both"), "Pastry Orders: Today, both venues")
})

test("sortSuggestions: open first, urgent first, New before Planned, then oldest; closed newest first", () => {
  const list = [
    s({ id: "done-old", status: "DONE", createdIso: "2026-12-01T00:00:00Z" }),
    s({ id: "nice", urgency: "NICE", createdIso: "2026-12-02T00:00:00Z" }),
    s({ id: "urgent-planned", urgency: "URGENT", status: "PLANNED", createdIso: "2026-12-01T00:00:00Z" }),
    s({ id: "urgent-new", urgency: "URGENT", createdIso: "2026-12-05T00:00:00Z" }),
    s({ id: "soon-b", urgency: "SOON", createdIso: "2026-12-04T00:00:00Z" }),
    s({ id: "soon-a", urgency: "SOON", createdIso: "2026-12-03T00:00:00Z" }),
    s({ id: "notdoing-new", status: "NOT_DOING", createdIso: "2026-12-08T00:00:00Z" }),
  ]
  assert.deepEqual(
    sortSuggestions(list).map((x) => x.id),
    ["urgent-new", "urgent-planned", "soon-a", "soon-b", "nice", "notdoing-new", "done-old"]
  )
  assert.equal(list[0].id, "done-old", "the input is not reordered")
})

test("subject: Urgent leads when urgent, first name only, long asks cut", () => {
  assert.equal(suggestionSubject({ urgency: "URGENT", byName: "Test Person", what: "Fix the print" }), "Urgent: Pastry Orders suggestion from Test: Fix the print")
  assert.equal(suggestionSubject({ urgency: "SOON", byName: "Test Person", what: "Fix the print" }), "Pastry Orders suggestion from Test: Fix the print")
  const long = suggestionSubject({ urgency: "NICE", byName: "Test", what: "word ".repeat(40) })
  assert.ok(long.endsWith("..."))
  assert.ok(long.length < 110)
})

test("badge: only when something is new", () => {
  assert.equal(suggestionBadge(0, 0), "")
  assert.equal(suggestionBadge(1, 0), "1 new suggestion")
  assert.equal(suggestionBadge(3, 1), "3 new suggestions, 1 urgent")
})

test("whenLabel is Brisbane time", () => {
  assert.match(whenLabel("2026-12-09T05:00:00.000Z"), /Wed,? 9 Dec,? 3:00\s?pm/i)
  assert.equal(whenLabel("not a date"), "")
})

test("export: every New and Planned one, most urgent first, closed left out", () => {
  const text = exportOpenText(
    [
      s({ id: "1", what: "Nice one", urgency: "NICE" }),
      s({ id: "2", what: "Urgent one", why: "Bakers miss it", urgency: "URGENT", status: "PLANNED", reply: "Doing it Friday", replyBy: "Manager Person", hasPhoto: true }),
      s({ id: "3", what: "Finished one", status: "DONE" }),
      s({ id: "4", what: "Declined one", status: "NOT_DOING" }),
    ],
    new Date("2026-12-10T04:00:00Z")
  )
  assert.match(text, /open change requests from staff \(2\)/)
  assert.match(text, /1 urgent, 1 nice to have\./)
  assert.ok(text.indexOf("Urgent one") < text.indexOf("Nice one"))
  assert.ok(!text.includes("Finished one"))
  assert.ok(!text.includes("Declined one"))
  assert.match(text, /1\. Urgent, Planned\nWhat to change: Urgent one\nWhy: Bakers miss it\nFrom: Test Person, .*on Pastry Orders: Today, both venues/)
  assert.match(text, /Photo: yes/)
  assert.match(text, /Reply so far \(Manager Person\): Doing it Friday/)
  assert.match(text, /2\. Nice to have, New/)
  assert.ok(!/[\u2013\u2014]/.test(text), "no dashes")
  assert.match(exportOpenText([s({ status: "DONE" })], new Date()), /\(0\)[\s\S]*Nothing open\./)
})

test("email: urgent is flagged, text is escaped, no dashes, Shawna only", () => {
  const m = renderSuggestionEmail({ ...base, what: "<b>Bigger</b> & bolder", why: "Hard to read", urgency: "URGENT", hasPhoto: true })
  assert.ok(m.subject.startsWith("Urgent: "))
  assert.ok(m.html.includes("&lt;b&gt;Bigger&lt;/b&gt; &amp; bolder"))
  assert.ok(!m.html.includes("<b>Bigger</b>"))
  assert.match(m.html, /Urgent suggestion/)
  assert.match(m.text, /URGENT suggestion/)
  assert.match(m.text, /A photo is attached\./)
  assert.match(m.text, /kitchen\.tarte\.com\.au\/kitchen\/pastry\/orders\?panel=requests/)
  assert.ok(!/[\u2013\u2014]/.test(m.text + m.subject), "no dashes")
  const plain = renderSuggestionEmail({ ...base, urgency: "NICE" })
  assert.ok(!plain.subject.includes("Urgent"))
  assert.ok(!plain.html.includes("Urgent suggestion"))
  assert.ok(!plain.text.includes("Why:"))
  assert.deepEqual(SUGGEST_TO, ["shawna@tarte.com.au"])
  assert.ok(!SUGGEST_TO.some((a) => a.toLowerCase().startsWith("chloe@")))
})
