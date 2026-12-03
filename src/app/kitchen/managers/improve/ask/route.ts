import { NextRequest } from "next/server"
import type { BetaContentBlockParam, BetaMessageParam } from "anthropic-sdk-v1/resources/beta/messages/messages"
import { db } from "@/lib/db"
import { getImproveViewer } from "@/lib/improve-auth"
import { AskError, runAsk, type AskEvent } from "@/lib/claude-ask/agent"
import { DAILY_QUESTION_CAP, MAX_IMAGES, brisbaneDay, canContinue, checkImage, checkQuestion, questionText, threadTitle } from "@/lib/claude-ask/rules"

export const dynamic = "force-dynamic"

/**
 * Ask Claude (Managers area, Chloe and Shawna only). It sits under /kitchen
 * so the staff sign in covers it and Caddy's office password does not.
 * POST { threadId?, question, images?: dataUrl[] } and read back
 * Server-Sent Events:
 *
 *   thread {id}            the conversation this question belongs to
 *   status {text}          what Claude is doing ("Checking the live data")
 *   text {d}               a piece of the answer
 *   reset                  the text so far was a note between tool calls
 *   draft {draft}          a change Claude wrote up for her to send
 *   done {answer}          finished and saved
 *   error {message}        plain words; nothing saved
 *
 * The conversation is stored server-side and only ever replayed from the
 * database, never from the browser. It keeps running if the browser goes
 * away, and the answer is waiting under Past questions. Read only: nothing
 * here writes anything but the conversation itself.
 */

const g = globalThis as unknown as { claudeAskBusy?: Set<string>; claudeAskCount?: Map<string, number> }
const busy = (g.claudeAskBusy ??= new Set())
const counts = (g.claudeAskCount ??= new Map())

const sameOrigin = (req: NextRequest) => {
  const origin = req.headers.get("origin")
  if (!origin) return true
  try {
    return new URL(origin).host === (req.headers.get("x-forwarded-host") ?? req.headers.get("host"))
  } catch {
    return false
  }
}

const fail = (status: number, message: string) => Response.json({ ok: false, error: message }, { status })

export async function POST(req: NextRequest) {
  const viewer = await getImproveViewer()
  if (!viewer) return fail(401, "This is for Chloe and Shawna, signed in as themselves, with the Managers area open")
  if (!sameOrigin(req)) return fail(403, "Not from this app")

  let body: { threadId?: unknown; question?: unknown; images?: unknown }
  try {
    body = await req.json()
  } catch {
    return fail(400, "Send the question as JSON")
  }
  const q = checkQuestion(body.question)
  if (!q.ok) return fail(400, q.error)
  const rawImages = Array.isArray(body.images) ? body.images : []
  if (rawImages.length > MAX_IMAGES) return fail(400, `Up to ${MAX_IMAGES} screenshots on a question`)
  const images: BetaContentBlockParam[] = []
  for (const im of rawImages) {
    const c = checkImage(im)
    if (!c.ok) return fail(400, c.error)
    images.push({ type: "image", source: { type: "base64", media_type: c.mediaType, data: c.data } })
  }

  const dayKey = `${viewer.id}:${brisbaneDay(new Date())}`
  if ((counts.get(dayKey) ?? 0) >= DAILY_QUESTION_CAP) return fail(429, `That is ${DAILY_QUESTION_CAP} questions today. Ask Chloe to lift the limit if you need more`)

  let history: BetaMessageParam[] = []
  let threadId: string | null = null
  let turns = 0
  if (typeof body.threadId === "string" && body.threadId) {
    const t = await db.kitchenAskThread.findUnique({ where: { id: body.threadId }, select: { id: true, askedById: true, messages: true, turns: true } })
    if (!t || t.askedById !== viewer.id) return fail(404, "That conversation is not yours, or has gone. Start a new question")
    const room = canContinue(t.turns, JSON.stringify(t.messages).length)
    if (!room.ok) return fail(400, room.error)
    history = t.messages as unknown as BetaMessageParam[]
    threadId = t.id
    turns = t.turns
  }
  const lockKey = threadId ?? `new:${viewer.id}`
  if (busy.has(lockKey)) return fail(409, "Claude is still answering your last question")
  busy.add(lockKey)
  counts.set(dayKey, (counts.get(dayKey) ?? 0) + 1)

  const question: BetaMessageParam = { role: "user", content: [{ type: "text", text: questionText(viewer.name, new Date(), q.question) }, ...images] }
  const enc = new TextEncoder()
  let open = true

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        if (!open) return
        try {
          controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
        } catch {
          open = false
        }
      }
      const emit = (e: AskEvent) => {
        if (e.t === "status") send("status", { text: e.text })
        else if (e.t === "text") send("text", { d: e.d })
        else if (e.t === "reset") send("reset", {})
        else if (e.t === "draft") send("draft", { draft: e.draft })
      }
      // Keeps proxies from closing a quiet connection while Claude reads code.
      const ping = setInterval(() => send("ping", {}), 15_000)
      try {
        if (threadId) send("thread", { id: threadId })
        send("status", { text: "Thinking about it" })
        const out = await runAsk({ messages: [...history, question], emit })
        const saved = threadId
          ? await db.kitchenAskThread.update({ where: { id: threadId }, data: { messages: out.messages as never, turns: turns + 1, lastAnswer: out.answer }, select: { id: true } })
          : await db.kitchenAskThread.create({ data: { askedById: viewer.id, askedByName: viewer.name, title: threadTitle(q.question), messages: out.messages as never, turns: 1, lastAnswer: out.answer }, select: { id: true } })
        if (!threadId) send("thread", { id: saved.id })
        send("done", { answer: out.answer, threadId: saved.id })
      } catch (e) {
        if (!(e instanceof AskError)) console.error("[claude-ask] failed", e)
        // A question that never got an answer does not count against the day.
        counts.set(dayKey, Math.max(0, (counts.get(dayKey) ?? 1) - 1))
        send("error", { message: e instanceof AskError ? e.message : "Something went wrong answering that. Try again" })
      } finally {
        clearInterval(ping)
        busy.delete(lockKey)
        if (open) {
          try {
            controller.close()
          } catch {
            /* already closed */
          }
        }
      }
    },
    cancel() {
      open = false
    },
  })

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
      Connection: "keep-alive",
    },
  })
}
