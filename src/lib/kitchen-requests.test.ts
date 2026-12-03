import { test } from "node:test"
import assert from "node:assert/strict"
import {
  SCREENS,
  appendNote,
  bearerMatches,
  canAddNote,
  canDecide,
  canFollowUp,
  canWithdraw,
  checkClaudeUpdate,
  checkRequestFile,
  claudeMayMove,
  followUpText,
  heldBadge,
  isChloe,
  mayUseImprove,
  requestFileName,
  statusLine,
  type KitchenRequestLike,
  type KitchenRequestStatus,
} from "./kitchen-requests"
import { mayTrustDevice } from "./person-auth"

const chloe = { role: "OWNER", last: "Watts" }
const shawna = { role: "OWNER", last: "Pate" }

test("only Chloe and Shawna, on their own sign in, may use it", () => {
  assert.equal(mayUseImprove(chloe), true)
  assert.equal(mayUseImprove(shawna), true)
  assert.equal(mayUseImprove({ role: "OWNER", last: " pate " }), true)
  for (const p of [null, undefined, { role: "MANAGER", last: "Pate" }, { role: "OWNER", last: "Warren" }, { role: "OWNER" }, { role: "SUPERVISOR", last: "Watts" }, { role: "OWNER", last: "Pateman" }]) {
    assert.equal(mayUseImprove(p), false, JSON.stringify(p))
  }
})

test("the same two people as the trusted-phone owners, so the two gates never drift apart", () => {
  for (const p of [chloe, shawna, { role: "OWNER", last: "Warren" }, { role: "MANAGER", last: "Watts" }]) {
    assert.equal(mayUseImprove(p), mayTrustDevice(p as { role: "OWNER" | "MANAGER"; last: string }), JSON.stringify(p))
  }
})

test("only Chloe decides held changes", () => {
  assert.equal(isChloe(chloe), true)
  assert.equal(isChloe(shawna), false)
  assert.equal(isChloe({ role: "MANAGER", last: "Watts" }), false)
  const held = req("HELD", "stf_pate")
  assert.equal(canDecide(held, true), true)
  assert.equal(canDecide(held, false), false)
  assert.equal(canDecide(req("ASKED", "stf_pate"), true), true)
  for (const s of ["APPROVED", "DONE", "DECLINED", "WITHDRAWN"] as KitchenRequestStatus[]) assert.equal(canDecide(req(s, "stf_pate"), true), false, s)
})

function req(status: KitchenRequestStatus, by: string, extra: Partial<KitchenRequestLike> = {}): KitchenRequestLike {
  return { id: "r1", requestedById: by, requestedByName: by === "stf_pate" ? "Shawna Pate" : "Chloe Watts", status, claudeNote: null, decidedByName: null, decisionNote: null, ...extra }
}

test("Claude's run builds, holds or asks; it never approves, declines or withdraws", () => {
  assert.equal(claudeMayMove("ASKED", "DONE"), true)
  assert.equal(claudeMayMove("APPROVED", "DONE"), true)
  assert.equal(claudeMayMove("ASKED", "HELD"), true)
  assert.equal(claudeMayMove("ASKED", "ASKED"), true)
  assert.equal(claudeMayMove("HELD", "DONE"), false)
  for (const to of ["APPROVED", "DECLINED", "WITHDRAWN"] as KitchenRequestStatus[]) for (const from of ["ASKED", "HELD", "APPROVED"] as KitchenRequestStatus[]) assert.equal(claudeMayMove(from, to), false, `${from} -> ${to}`)
  assert.equal(claudeMayMove("DONE", "HELD"), false)
  assert.equal(claudeMayMove("WITHDRAWN", "DONE"), false)
})

test("the builder's update is checked: a held one needs a reason, no dashes, no owner moves", () => {
  const asked = { status: "ASKED" as KitchenRequestStatus, claudeNote: null }
  assert.deepEqual(checkClaudeUpdate(asked, { status: "DONE", claudeNote: " The order list now sorts by supplier. " }), { ok: true, to: "DONE", note: "The order list now sorts by supplier." })
  assert.equal(checkClaudeUpdate(asked, { status: "HELD" }).ok, false)
  assert.equal(checkClaudeUpdate(asked, { status: "HELD", claudeNote: "   " }).ok, false)
  assert.equal(checkClaudeUpdate(asked, { status: "HELD", claudeNote: "Touches Xero — Chloe's call" }).ok, false)
  assert.equal(checkClaudeUpdate(asked, { status: "APPROVED" }).ok, false)
  assert.equal(checkClaudeUpdate(asked, { status: "NOPE" }).ok, false)
  assert.equal(checkClaudeUpdate({ status: "HELD", claudeNote: "x" }, { status: "DONE" }).ok, false)
  // A question back: stays ASKED with the note.
  assert.deepEqual(checkClaudeUpdate(asked, { claudeNote: "Which venue?" }), { ok: true, to: "ASKED", note: "Which venue?" })
})

test("only the asker withdraws or adds to it, while it is open; only a live one gets a reply", () => {
  assert.equal(canWithdraw(req("ASKED", "stf_pate"), "stf_pate"), true)
  assert.equal(canWithdraw(req("APPROVED", "stf_pate"), "stf_pate"), true)
  assert.equal(canWithdraw(req("ASKED", "stf_pate"), "stf_watts"), false)
  assert.equal(canWithdraw(req("DONE", "stf_pate"), "stf_pate"), false)
  assert.equal(canAddNote(req("HELD", "stf_pate"), "stf_pate"), true)
  assert.equal(canAddNote(req("APPROVED", "stf_pate"), "stf_pate"), false)
  assert.equal(canFollowUp(req("DONE", "stf_pate")), true)
  assert.equal(canFollowUp(req("ASKED", "stf_pate")), false)
})

test("status lines say who it waits on, with no dashes", () => {
  const held = req("HELD", "stf_pate", { claudeNote: "It changes who sees COGS." })
  assert.equal(statusLine(held, true), "Needs your yes or no. It changes who sees COGS.")
  assert.equal(statusLine(held, false), "Waiting for Chloe's yes or no. It changes who sees COGS.")
  assert.equal(statusLine(req("ASKED", "stf_pate"), false), "Waiting for Claude. It checks every 15 minutes, 7am to 7pm.")
  assert.equal(statusLine(req("ASKED", "stf_pate", { claudeNote: "Which venue?" }), false), "Claude asked: Which venue?")
  assert.equal(statusLine(req("DECLINED", "stf_pate", { decidedByName: "Chloe Watts", decisionNote: "Not now" }), false), 'Not going ahead, Chloe. "Not now"')
  assert.equal(statusLine(req("WITHDRAWN", "stf_pate"), false), "Withdrawn by Shawna.")
  for (const s of ["ASKED", "HELD", "APPROVED", "DONE", "DECLINED", "WITHDRAWN"] as KitchenRequestStatus[]) assert.doesNotMatch(statusLine(req(s, "stf_pate"), true), /[–—]/)
})

test("notes and follow-ups keep the whole ask in one place", () => {
  assert.equal(appendNote("Sort by supplier  ", " at both venues ", "Thu 3 Dec"), "Sort by supplier\n\nAdded Thu 3 Dec: at both venues")
  const f = followUpText({ text: "Sort by supplier", claudeNote: "Done at both venues." }, " Also by day ", "Thu 3 Dec")
  assert.equal(f, 'Follow-up to Thu 3 Dec: "Sort by supplier" Claude said: Done at both venues.\n\nAlso by day')
  assert.ok(followUpText({ text: "x".repeat(500), claudeNote: null }, "more", "d").includes("..."))
})

test("attachments: screenshots and PDFs only, not empty, not too big", () => {
  assert.deepEqual(checkRequestFile("data:image/png;base64,AAAA"), { ok: true, mimeType: "image/png", bytes: 3 })
  assert.equal(checkRequestFile("data:application/pdf;base64,JVBERi0x").ok, true)
  assert.equal(checkRequestFile("data:application/pdf;base64,AAAA").ok, false)
  assert.equal(checkRequestFile("data:text/html;base64,AAAA").ok, false)
  assert.equal(checkRequestFile("data:image/png;base64,").ok, false)
  assert.equal(checkRequestFile("data:image/png;base64," + "A".repeat(8_000_000)).ok, false)
  assert.equal(requestFileName("My <shot>.PNG", "image/png", 0), "My shot.png")
  assert.equal(requestFileName("", "image/jpeg", 1), "Screenshot 2.jpg")
  assert.equal(requestFileName("menu.pdf", "application/pdf", 0), "menu.pdf")
})

test("the builder's bearer must match exactly, and no secret lets nobody in", () => {
  assert.equal(bearerMatches("Bearer s3cret", "s3cret"), true)
  assert.equal(bearerMatches("Bearer s3cre", "s3cret"), false)
  assert.equal(bearerMatches("bearer s3cret", "s3cret"), false)
  assert.equal(bearerMatches("Bearer ", ""), false)
  assert.equal(bearerMatches(null, "s3cret"), false)
  assert.equal(bearerMatches("Bearer undefined", undefined), false)
})

test("the tile badge and the list of parts read plainly", () => {
  assert.equal(heldBadge(0), "")
  assert.equal(heldBadge(1), "1 needs your yes or no")
  assert.equal(heldBadge(3), "3 need your yes or no")
  assert.ok(SCREENS.includes("Something else"))
  for (const s of SCREENS) assert.doesNotMatch(s, /[–—]/)
})
