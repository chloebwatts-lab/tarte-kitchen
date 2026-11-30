"use server"

import { db } from "@/lib/db"
import {
  CAMPAIGN,
  LINK_HOURLY_MAX,
  cleanBusinessName,
  cleanFields,
  isSignaturePng,
  linkAnswers,
  linkSignProblem,
  matchKey,
  sortKey,
  type SignOnFields,
} from "@/lib/council/sign-on"

/**
 * The public side of the council sign-ons (/council/sign). No login, so it can
 * only ever add a signature: it reads nothing back, never changes a business
 * that has already signed (a second one is kept in the history only), and
 * gives the same answer either way so it does not show who has signed.
 */

export interface LinkSignInput {
  business: string
  fields: Record<string, unknown>
  /** PNG data URL. */
  signature: string
}

type LinkSignResult = { ok: true } | { ok: false; error: string }

/**
 * Link signatures save one at a time, so the hourly cap is counted and used in
 * one step and cannot be beaten by sending many at once. The app runs as a
 * single process, so a queue in memory is enough.
 */
let lastSave: Promise<unknown> = Promise.resolve()
function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  const run = lastSave.then(() => withLimit(work()))
  lastSave = run.catch(() => undefined)
  return run
}

/** A save that gets stuck gives up its place, so it cannot block the owners behind it. The clock starts when its turn does. */
function withLimit<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("save took too long")), 15_000)
  })
  return Promise.race([work, limit]).finally(() => clearTimeout(timer))
}

export async function signByLink(input: LinkSignInput): Promise<LinkSignResult> {
  const business = cleanBusinessName(input?.business)
  const fields = cleanFields(input?.fields)
  fields.note = ""
  const signature = input?.signature
  const problem = linkSignProblem({ business, owner: fields.owner, hasSignature: !!signature })
  if (problem) return { ok: false, error: problem }
  if (!isSignaturePng(signature)) return { ok: false, error: "The signature did not come through. Please sign again." }

  try {
    return await oneAtATime(() => save(business, fields, signature))
  } catch (e) {
    console.error("[council-link] save failed", e)
    return { ok: false, error: "That did not save. Please try again." }
  }
}

async function save(business: string, fields: SignOnFields, signature: string): Promise<LinkSignResult> {
  const recent = await db.councilSignOnEvent.count({
    where: { action: { startsWith: "link:" }, createdAt: { gte: new Date(Date.now() - 60 * 60_000) } },
  })
  if (recent >= LINK_HOURLY_MAX) return { ok: false, error: "We could not save that just now. Please try again in an hour." }

  const signed = { status: "signed", signature, signatureUrl: null, signedAt: new Date() }
  const key = matchKey(business)
  const names = await db.councilSignOn.findMany({ where: { campaign: CAMPAIGN }, select: { id: true, name: true } })
  const match = names.find((r) => matchKey(r.name) === key)

  await db.$transaction(async (tx) => {
    if (!match) {
      const row = await tx.councilSignOn.create({
        data: { campaign: CAMPAIGN, name: business, sortName: sortKey(business), source: "link", ...linkAnswers(fields), ...signed },
      })
      await tx.councilSignOnEvent.create({ data: { signOnId: row.id, action: "link:add", snapshot: JSON.parse(JSON.stringify(row)) } })
      return
    }
    // The "no signature yet" test is part of the write, so it can never land on
    // top of one taken on the iPad. Only the owner's own answers are written.
    const claimed = await tx.councilSignOn.updateMany({
      where: { id: match.id, signature: null },
      data: { ...linkAnswers(fields), ...signed },
    })
    const snapshot = claimed.count
      ? await tx.councilSignOn.findUniqueOrThrow({ where: { id: match.id } })
      : { business, ...fields, ...signed }
    await tx.councilSignOnEvent.create({
      data: { signOnId: match.id, action: claimed.count ? "link:sign" : "link:repeat", snapshot: JSON.parse(JSON.stringify(snapshot)) },
    })
  })
  return { ok: true }
}
