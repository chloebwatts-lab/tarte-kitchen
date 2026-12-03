import { test } from "node:test"
import assert from "node:assert/strict"
import { MAX_TURNS_PER_THREAD, QUESTION_MAX, brisbaneDay, canContinue, checkImage, checkQuestion, draftFrom, questionFrom, questionText, threadTitle, toolStatus, transcriptFor, turnsFrom } from "./rules"
import { SCREENS } from "../kitchen-requests"

test("a question carries who asked and when, in Brisbane time, and comes back out", () => {
  const q = questionText("Shawna Pate", new Date("2026-12-03T00:42:00.000Z"), "  Why is butter on the prep list twice?  ")
  assert.equal(q, "[Shawna Pate asked on Thu 3 Dec 2026, 10:42am, Brisbane time]\n\nWhy is butter on the prep list twice?")
  assert.equal(questionFrom(q), "Why is butter on the prep list twice?")
  assert.equal(questionFrom("tool output"), null)
  // 1am Brisbane is still the previous day in UTC: the daily cap follows Brisbane.
  assert.equal(brisbaneDay(new Date("2026-12-03T15:00:00.000Z")), "2026-12-04")
})

test("questions and screenshots are checked in plain words", () => {
  assert.deepEqual(checkQuestion("  hi there "), { ok: true, question: "hi there" })
  assert.equal(checkQuestion("").ok, false)
  assert.equal(checkQuestion(42).ok, false)
  assert.equal(checkQuestion("x".repeat(QUESTION_MAX + 1)).ok, false)
  assert.deepEqual(checkImage("data:image/png;base64,AAAA"), { ok: true, mediaType: "image/png", data: "AAAA" })
  assert.equal(checkImage("data:application/pdf;base64,AAAA").ok, false)
  assert.equal(checkImage("data:image/png;base64," + "A".repeat(3_000_000)).ok, false)
  assert.equal(checkImage(null).ok, false)
})

test("titles are one line and short", () => {
  assert.equal(threadTitle("Why\n  is   this"), "Why is this")
  const long = threadTitle("a ".repeat(100))
  assert.ok(long.length <= 90)
  assert.ok(long.endsWith("..."))
})

test("a conversation stops taking questions when it is full", () => {
  assert.equal(canContinue(0, 1000).ok, true)
  assert.equal(canContinue(MAX_TURNS_PER_THREAD, 1000).ok, false)
  assert.equal(canContinue(1, 3_000_000).ok, false)
})

test("status lines say what Claude is doing in the owners' words, with no dashes", () => {
  assert.equal(toolStatus("search_code", { pattern: "par" }), 'Searching the app for "par"')
  assert.equal(toolStatus("read_file", { path: "src/app/kitchen/restock/page.tsx" }), "Reading how prep and stock works")
  assert.equal(toolStatus("read_file", { path: "src/lib/invoices/parser.ts" }), "Reading how invoices and prices works")
  assert.equal(toolStatus("read_file", { path: "src/lib/claude-ask/sql.ts" }), "Reading how Ask Claude works")
  assert.equal(toolStatus("read_file", { path: "src/lib/zzz.ts" }), "Reading how the app works")
  assert.equal(toolStatus("query_database", { sql: "select 1" }), "Checking the live data")
  assert.equal(toolStatus("draft_change_request", {}), "Writing up the change")
  assert.equal(toolStatus("nope", null), "Working on it")
  assert.doesNotMatch(toolStatus("search_code", { pattern: "x".repeat(80) }), /[–—]/)
})

test("a draft needs real words and a known part of the app", () => {
  assert.deepEqual(draftFrom({ screen: "Stock and ordering", text: "  Sort the order list by supplier  " }, SCREENS), { screen: "Stock and ordering", text: "Sort the order list by supplier" })
  assert.deepEqual(draftFrom({ screen: "Moon", text: "Sort the order list by supplier" }, SCREENS), { screen: null, text: "Sort the order list by supplier" })
  assert.equal(draftFrom({ text: "short" }, SCREENS), null)
  assert.equal(draftFrom(null, SCREENS), null)
})

test("turns read back out of a stored Claude conversation, tool calls and thinking skipped", () => {
  const q1 = questionText("Shawna Pate", new Date("2026-12-03T00:00:00Z"), "Why is butter on twice?")
  const q2 = questionText("Shawna Pate", new Date("2026-12-03T00:05:00Z"), "Can you fix it?")
  const messages = [
    { role: "user", content: [{ type: "text", text: q1 }, { type: "image", source: {} }] },
    { role: "assistant", content: [{ type: "thinking", thinking: "", signature: "x" }, { type: "tool_use", id: "t1", name: "query_database", input: { sql: "select 1" } }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "rows" }] },
    { role: "assistant", content: [{ type: "text", text: "It is on the pastry list and the kitchen list." }] },
    { role: "user", content: [{ type: "text", text: q2 }] },
    { role: "assistant", content: [{ type: "tool_use", id: "t2", name: "draft_change_request", input: { screen: "Stock and ordering", text: "Show butter once, under pastry" } }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "t2", content: "ok" }] },
    { role: "assistant", content: [{ type: "text", text: "I have drafted it." }] },
  ]
  const turns = turnsFrom(messages, SCREENS)
  assert.deepEqual(turns, [
    { question: "Why is butter on twice?", images: 1, answer: "It is on the pastry list and the kitchen list.", draft: null },
    { question: "Can you fix it?", images: 0, answer: "I have drafted it.", draft: { screen: "Stock and ordering", text: "Show butter once, under pastry" } },
  ])
  assert.deepEqual(turnsFrom("nope", SCREENS), [])
  assert.equal(
    transcriptFor(turns, "Shawna Pate"),
    "Shawna: Why is butter on twice? (1 screenshot)\nClaude: It is on the pastry list and the kitchen list.\n\nShawna: Can you fix it?\nClaude: I have drafted it.",
  )
})
