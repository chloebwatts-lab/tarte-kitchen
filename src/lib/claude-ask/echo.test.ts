import { test } from "node:test"
import assert from "node:assert/strict"
import type { BetaContentBlock } from "anthropic-sdk-v1/resources/beta/messages/messages"
import { echoContent } from "./echo"

const b = (x: Record<string, unknown>) => x as unknown as BetaContentBlock

test("an assistant turn goes back unchanged when no fallback happened", () => {
  const content = [b({ type: "thinking", thinking: "", signature: "s" }), b({ type: "text", text: "hi" }), b({ type: "tool_use", id: "t", name: "x", input: {} })]
  assert.equal(echoContent(content), content as unknown)
})

test("after a mid-answer fallback, thinking and tool calls before it are dropped, the rest kept in place", () => {
  const content = [
    b({ type: "thinking", thinking: "", signature: "s1" }),
    b({ type: "text", text: "partial" }),
    b({ type: "tool_use", id: "t1", name: "x", input: {} }),
    b({ type: "fallback", from: { model: "a" }, to: { model: "b" } }),
    b({ type: "thinking", thinking: "", signature: "s2" }),
    b({ type: "tool_use", id: "t2", name: "x", input: {} }),
  ]
  assert.deepEqual(echoContent(content).map((x) => (x as { type: string }).type), ["text", "fallback", "thinking", "tool_use"])
})
