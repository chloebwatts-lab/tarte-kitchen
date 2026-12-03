import { test } from "node:test"
import assert from "node:assert/strict"
import {
  canAddNote,
  canDecide,
  canWithdraw,
  checkClaudeUpdate,
  isChloe,
  mayUseImprove,
  type KitchenRequestLike,
  type KitchenRequestStatus,
} from "./kitchen-requests"

/**
 * Access and status rules for Ask Claude + changes, checked exhaustively
 * (test-guard, 3 Dec 2026): who gets in, who decides, and every move the
 * builder's PATCH could try.
 */

const ALL: KitchenRequestStatus[] = ["ASKED", "HELD", "APPROVED", "DECLINED", "DONE", "WITHDRAWN"]

test("access: only an OWNER named Watts or Pate, whatever the spacing or case of the surname", () => {
  for (const last of ["Watts", "WATTS", " watts ", "Pate", "PATE"]) assert.equal(mayUseImprove({ role: "OWNER", last }), true, last)
  for (const p of [
    { role: "owner", last: "Watts" },
    { role: "ADMIN", last: "Watts" },
    { role: "OWNER", last: "Watts-Smith" },
    { role: "OWNER", last: "Pater" },
    { role: "OWNER", last: "" },
    { role: "", last: "Pate" },
  ]) {
    assert.equal(mayUseImprove(p), false, JSON.stringify(p))
  }
  assert.equal(isChloe({ role: "OWNER", last: "Pate" }), false)
  assert.equal(isChloe({ role: "OWNER", last: " WATTS" }), true)
  assert.equal(isChloe({ role: "MANAGER", last: "Watts" }), false)
})

const row = (status: KitchenRequestStatus, by = "stf_pate"): KitchenRequestLike => ({
  id: "r1",
  requestedById: by,
  requestedByName: by === "stf_pate" ? "Shawna Pate" : "Chloe Watts",
  status,
  claudeNote: status === "HELD" ? "Touches Xero draft bills" : null,
  decidedByName: null,
  decisionNote: null,
})

test("deciding: Shawna never decides anything, Chloe only open undecided ones", () => {
  for (const s of ALL) {
    assert.equal(canDecide(row(s), false), false, `Shawna on ${s}`)
    assert.equal(canDecide(row(s, "stf_watts"), false), false, `Shawna on Chloe's ${s}`)
    assert.equal(canDecide(row(s), true), s === "ASKED" || s === "HELD", `Chloe on ${s}`)
  }
})

test("withdraw and notes: only the asker, never someone else's", () => {
  for (const s of ALL) {
    assert.equal(canWithdraw(row(s), "stf_watts"), false, `Chloe withdrawing Shawna's ${s}`)
    assert.equal(canAddNote(row(s), "stf_watts"), false, `Chloe adding to Shawna's ${s}`)
    assert.equal(canWithdraw(row(s), "stf_pate"), s === "ASKED" || s === "HELD" || s === "APPROVED", `Shawna withdrawing her ${s}`)
  }
})

test("builder PATCH: every from/to pair, only build, hold or ask back ever goes through", () => {
  const allowed = new Set(["ASKED>ASKED", "ASKED>HELD", "ASKED>DONE", "HELD>HELD", "APPROVED>DONE"])
  for (const from of ALL) {
    for (const to of ALL) {
      const r = checkClaudeUpdate({ status: from, claudeNote: null }, { status: to, claudeNote: "Sorted by supplier at both venues" })
      assert.equal(r.ok, allowed.has(`${from}>${to}`), `${from} -> ${to}`)
      if (r.ok) assert.ok(!["APPROVED", "DECLINED", "WITHDRAWN"].includes(r.to), `${from} -> ${to} landed on ${r.to}`)
    }
  }
})

test("builder PATCH: a held one never goes straight to DONE, note or not", () => {
  const held = { status: "HELD" as KitchenRequestStatus, claudeNote: "Changes who sees COGS" }
  assert.equal(checkClaudeUpdate(held, { status: "DONE" }).ok, false)
  assert.equal(checkClaudeUpdate(held, { status: "DONE", claudeNote: "Built it anyway" }).ok, false)
  // No status means stay put: HELD stays HELD, APPROVED and the closed ones cannot be touched.
  assert.deepEqual(checkClaudeUpdate(held, { claudeNote: "Also touches Xero" }), { ok: true, to: "HELD", note: "Also touches Xero" })
  for (const s of ["APPROVED", "DECLINED", "DONE", "WITHDRAWN"] as KitchenRequestStatus[]) assert.equal(checkClaudeUpdate({ status: s, claudeNote: null }, { claudeNote: "x" }).ok, false, s)
})

test("builder PATCH: odd status values are refused, never coerced into a move", () => {
  const asked = { status: "ASKED" as KitchenRequestStatus, claudeNote: null }
  for (const status of ["done", " DONE", "DONE ", "approved", 3, true, {}, ["DONE"], "HELD\n"]) {
    const r = checkClaudeUpdate(asked, { status, claudeNote: "Built" })
    assert.equal(r.ok, false, JSON.stringify(status))
  }
  // null and undefined fall back to where it is now.
  assert.deepEqual(checkClaudeUpdate(asked, { status: null, claudeNote: "Which venue?" }), { ok: true, to: "ASKED", note: "Which venue?" })
  // A held reason must be words, not a number or an empty string.
  assert.equal(checkClaudeUpdate(asked, { status: "HELD", claudeNote: 42 }).ok, false)
  assert.equal(checkClaudeUpdate(asked, { status: "HELD", claudeNote: "" }).ok, false)
})
