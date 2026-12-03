import Anthropic from "anthropic-sdk-v1"
import type { BetaContentBlock, BetaContentBlockParam, BetaMessageParam, BetaToolResultBlockParam, BetaToolUnion } from "anthropic-sdk-v1/resources/beta/messages/messages"
import { echoContent } from "@/lib/claude-ask/echo"
import { SCREENS } from "@/lib/kitchen-requests"
import { ASK_MODEL, MAX_TOOL_ROUNDS, draftFrom, toolStatus, type AskDraft } from "@/lib/claude-ask/rules"
import { TOOLS, TOOL_INPUTS, systemPrompt, type ToolName } from "@/lib/claude-ask/prompt"
import { knowledgeRoot, listFiles, readFileSlice, searchCode } from "@/lib/claude-ask/knowledge"
import { runReadOnlyQuery } from "@/lib/claude-ask/sql-run"

/**
 * Ask Claude's tool loop (copied from Tarte Shifts, src/lib/ask/agent.ts there). One question in, a stream of events out, and the
 * whole Claude conversation back for the route to save. Every assistant
 * turn is kept exactly as the API sent it (thinking blocks included), so a
 * follow-up replays it unchanged.
 *
 * Refusal fallbacks are on (server-side-fallback "default"): a question a
 * safety check declines is re-run on a fallback model in the same call.
 */

export type AskEvent =
  | { t: "status"; text: string }
  | { t: "text"; d: string }
  /** The text so far was a note between tool calls, not the answer. */
  | { t: "reset" }
  | { t: "draft"; draft: AskDraft }

export class AskError extends Error {}

const BETAS = ["server-side-fallback-2026-07-01", "thinking-display-updates-2026-08-18"]
const MAX_JSON_RETRIES = 2

async function runTool(name: string, input: unknown, emit: (e: AskEvent) => void): Promise<{ text: string; error?: boolean; draft?: AskDraft }> {
  if (!(name in TOOL_INPUTS)) return { text: `Unknown tool ${name}`, error: true }
  const parsed = TOOL_INPUTS[name as ToolName].safeParse(input)
  if (!parsed.success) return { text: JSON.stringify({ INVALID_JSON: JSON.stringify(input ?? null).slice(0, 2000), problem: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") }), error: true }
  const root = knowledgeRoot()
  const v = parsed.data as Record<string, unknown>
  emit({ t: "status", text: toolStatus(name, v) })
  switch (name as ToolName) {
    case "search_code":
      return { text: await searchCode(root, v.pattern, v.under) }
    case "read_file":
      return { text: await readFileSlice(root, v.path, v.start, v.end) }
    case "list_files":
      return { text: await listFiles(root, v.path ?? "") }
    case "query_database": {
      const r = await runReadOnlyQuery(v.sql)
      return { text: r.text, error: !r.ok }
    }
    case "draft_change_request": {
      const draft = draftFrom(v, SCREENS)
      if (!draft) return { text: "The draft needs a few more words", error: true }
      emit({ t: "draft", draft })
      return { text: "The draft is on her screen now; she can edit it and send it with one tap. Now write your final answer: answer every part of what she asked in full (your earlier notes were not shown to her), then end with one line on what the draft asks for and whether it waits for Chloe's yes. Do not repeat the draft itself.", draft }
    }
  }
}

const textOf = (content: BetaContentBlock[]) => content.filter((b): b is Extract<BetaContentBlock, { type: "text" }> => b.type === "text").map((b) => b.text).join("").trim()

/**
 * Runs one question. `messages` is the conversation so far with the new
 * question already appended as the last user message. Returns the
 * conversation with Claude's turns added, the answer, and any draft.
 */
export async function runAsk(input: { messages: BetaMessageParam[]; emit: (e: AskEvent) => void }): Promise<{ messages: BetaMessageParam[]; answer: string; draft: AskDraft | null }> {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) throw new AskError("Ask Claude is not set up on this copy of Tarte Kitchen yet (no Claude key)")
  const client = new Anthropic({ apiKey, maxRetries: 2, timeout: 180_000 })
  const system = await systemPrompt(knowledgeRoot())
  const messages = [...input.messages]
  const emit = input.emit
  let draft: AskDraft | null = null
  let jsonRetries = 0

  for (let round = 0; ; round++) {
    const answerNow = round > MAX_TOOL_ROUNDS
    let turnText = ""
    const stream = client.beta.messages.stream({
      model: ASK_MODEL,
      max_tokens: 16000,
      betas: BETAS,
      fallbacks: "default",
      thinking: { type: "adaptive", display: "updates" },
      output_config: { effort: "medium" },
      cache_control: { type: "ephemeral" },
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      tools: TOOLS as unknown as BetaToolUnion[],
      ...(answerNow && { tool_choice: { type: "none" as const } }),
      messages,
    })
    stream.on("text", (d) => {
      turnText += d
      emit({ t: "text", d })
    })
    // Progress notes between tool calls ("display: updates") read as status lines.
    // Throttled: a note streams in word by word and only the latest matters.
    let lastNote = 0
    stream.on("thinking", (_d, snapshot) => {
      const line = snapshot.trim()
      if (!line || Date.now() - lastNote < 400) return
      lastNote = Date.now()
      emit({ t: "status", text: line.length > 160 ? `${line.slice(0, 157)}...` : line })
    })

    let msg
    try {
      msg = await stream.finalMessage()
    } catch (e) {
      if (e instanceof Anthropic.APIError) {
        console.error("[claude-ask] Claude API", e.status, e.message.slice(0, 300))
        if (e instanceof Anthropic.RateLimitError || e.status === 529) throw new AskError("Claude is busy right now. Try again in a minute")
        if (e instanceof Anthropic.AuthenticationError) throw new AskError("Ask Claude is not set up properly (the Claude key was refused). Tell Chloe")
        throw new AskError("Claude did not answer. Try again")
      }
      // A tool call Claude wrote that could not be read at all: ask again, a couple of times.
      if (jsonRetries < MAX_JSON_RETRIES && e instanceof Anthropic.AnthropicError) {
        jsonRetries++
        if (turnText) emit({ t: "reset" })
        round--
        continue
      }
      throw e
    }

    if (msg.stop_reason === "refusal") throw new AskError("Claude would not answer that one. Try asking it another way")
    const content = msg.content
    const echoed = echoContent(content)
    messages.push({ role: "assistant", content: echoed })
    const uses = (echoed as BetaContentBlock[]).filter((b): b is Extract<BetaContentBlock, { type: "tool_use" }> => b.type === "tool_use")

    if (!uses.length) {
      const answer = textOf(content)
      if (!answer) throw new AskError("Claude came back without an answer. Try again")
      return { messages, answer: msg.stop_reason === "max_tokens" ? `${answer}\n\n(The answer was cut off. Ask for the rest.)` : answer, draft }
    }

    if (turnText) emit({ t: "reset" })
    const cutOff = msg.stop_reason === "max_tokens"
    const results: BetaToolResultBlockParam[] = await Promise.all(
      uses.map(async (u): Promise<BetaToolResultBlockParam> => {
        if (cutOff) return { type: "tool_result", tool_use_id: u.id, is_error: true, content: "That call was cut off before it finished. Make it again, shorter." }
        try {
          const r = await runTool(u.name, u.input, emit)
          if (r.draft) draft = r.draft
          return { type: "tool_result", tool_use_id: u.id, content: r.text, ...(r.error && { is_error: true }) }
        } catch (e) {
          console.error("[claude-ask] tool", u.name, e)
          return { type: "tool_result", tool_use_id: u.id, is_error: true, content: `That did not work: ${e instanceof Error ? e.message : String(e)}` }
        }
      }),
    )
    const next: BetaContentBlockParam[] = [...results]
    // Out of rounds: one last call with tools off, told to answer with what it has.
    if (round + 1 > MAX_TOOL_ROUNDS) next.push({ type: "text", text: "That is enough looking. Answer now with what you have found, and say plainly what you could not check." })
    messages.push({ role: "user", content: next })
  }
}
