import { test } from "node:test"
import assert from "node:assert/strict"
import { freshAdsHeadline, parseAdsScoreboardPayload } from "./scoreboard"

const ok = { generatedAt: "2026-12-07T21:00:00.000Z", headline: "Gingerbread: 3 Christmas orders from 412 clicks; soup ad stays paused.", url: "https://claude.ai/code/artifact/abc" }

test("ads scoreboard accepts a plain headline and link", () => {
  assert.deepEqual(parseAdsScoreboardPayload(ok), ok)
  assert.deepEqual(parseAdsScoreboardPayload({ ...ok, url: null }), { ...ok, url: null })
})

test("ads scoreboard refuses an em dash, an empty or long headline, a bad date and a non https link", () => {
  assert.equal(typeof parseAdsScoreboardPayload({ ...ok, headline: "a — b" }), "string")
  assert.equal(typeof parseAdsScoreboardPayload({ ...ok, headline: " " }), "string")
  assert.equal(typeof parseAdsScoreboardPayload({ ...ok, headline: "x".repeat(241) }), "string")
  assert.equal(typeof parseAdsScoreboardPayload({ ...ok, url: "http://x" }), "string")
  assert.equal(typeof parseAdsScoreboardPayload({ ...ok, generatedAt: "nope" }), "string")
})

test("ads headline shows for 30 hours, never when stale, future dated or unreadable", () => {
  const stored = JSON.stringify(ok)
  assert.equal(freshAdsHeadline(stored, new Date("2026-12-08T07:00:00.000Z"))?.headline, ok.headline)
  assert.equal(freshAdsHeadline(stored, new Date("2026-12-09T07:00:00.000Z")), null)
  assert.equal(freshAdsHeadline(stored, new Date("2026-12-07T20:00:00.000Z")), null)
  assert.equal(freshAdsHeadline("{", new Date()), null)
  assert.equal(freshAdsHeadline(null), null)
})
