import { test } from "node:test"
import assert from "node:assert/strict"
import { toolsForTier, tierForHref } from "./tiers"
import { TOOL_GROUPS } from "../staff-tools"

// The rebuilt Functions is owners only until Shawna says yes to the
// first-import flag report (4 Dec 2026). Georgia's page stays where it was.
test("Functions (new): owners only, every page under it", () => {
  for (const h of ["/kitchen/fn", "/kitchen/fn/review", "/kitchen/fn/abc/numbers", "/kitchen/fn/invoice/TARTE-2026-00001", "/kitchen/fn?m=2026-12"]) {
    assert.equal(tierForHref(h), "OWNER", h)
  }
  // Not a prefix trap: the old page keeps its own tier.
  assert.equal(tierForHref("/kitchen/functions"), "SENIOR")
})

test("Functions (new): the tile shows to owners only", () => {
  const tiles = TOOL_GROUPS.map((g) => ({ title: g.title, href: g.href ?? `/staffaccess/${g.slug}` }))
  const seen = (tier: "STAFF" | "SENIOR" | "MANAGER" | "OWNER") => toolsForTier(tiles, tier).some((t) => t.href === "/kitchen/fn")
  assert.equal(seen("OWNER"), true)
  assert.equal(seen("MANAGER"), false)
  assert.equal(seen("SENIOR"), false)
  assert.equal(seen("STAFF"), false)
  // Georgia's Functions tile is unchanged for supervisors and up.
  assert.equal(toolsForTier(tiles, "SENIOR").some((t) => t.href === "/kitchen/functions"), true)
})
