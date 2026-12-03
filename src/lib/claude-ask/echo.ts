import type { BetaContentBlock, BetaContentBlockParam } from "anthropic-sdk-v1/resources/beta/messages/messages"

/**
 * What goes back to the API for an assistant turn. Unchanged (thinking
 * blocks included, so a follow-up replays the conversation exactly), except
 * after a mid-answer refusal fallback: thinking and tool calls from before
 * the last `fallback` block are left out, as the API requires; text and the
 * fallback block itself stay where they were.
 */
export function echoContent(content: BetaContentBlock[]): BetaContentBlockParam[] {
  const cut = content.map((b) => b.type).lastIndexOf("fallback")
  if (cut < 0) return content as unknown as BetaContentBlockParam[]
  return content.filter((b, i) => i >= cut || b.type === "text") as unknown as BetaContentBlockParam[]
}
