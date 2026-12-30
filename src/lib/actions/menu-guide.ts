"use server"

import { revalidatePath } from "next/cache"
import { db } from "@/lib/db"
import { assertPage } from "@/lib/tier-auth"
import { getPerson, personIsManager } from "@/lib/person-session"
import { isOurCloudinaryUrl } from "@/lib/checklists/thank-you"
import { ITEMS } from "@/lib/menu-guide/data"
import { levelOf, levelReached, markQuiz, mayOpenLevel, type Marked } from "@/lib/menu-guide/quiz"
import { cleanGuideKeys } from "@/lib/menu-guide/tracker"

/**
 * Marks a finished menu quiz on the server (the answers never went to the
 * browser) and keeps the result for the managers page. The office login
 * with nobody signed in underneath can try the quiz; nothing is kept.
 */
export async function submitMenuQuiz(seed: number, answers: number[], levelNo: number = 1): Promise<Marked> {
  await assertPage("/kitchen/menu/quiz")
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error("That quiz has run out. Start a new one.")
  const level = levelOf(levelNo)
  if (!level) throw new Error("That quiz has run out. Start a new one.")
  const person = await getPerson()
  if (person) {
    // A level opens only once the one before is passed; the page never offers a locked one.
    const past = await db.menuQuizAttempt.findMany({ where: { personId: person.id }, select: { level: true, score: true } })
    if (!mayOpenLevel(levelReached(past), level.n)) throw new Error("That level is still locked.")
  }
  const marked = markQuiz(seed, answers, level.n)
  if (person) {
    await db.menuQuizAttempt.create({
      data: {
        personId: person.id,
        personName: person.name,
        score: marked.score,
        total: marked.total,
        level: level.n,
        missed: marked.rows.filter((r) => !r.ok).map((r) => r.prompt.slice(0, 200)),
      },
    })
    // No revalidatePath: in a server function it re-renders the page being
    // viewed, and the quiz page deals a new quiz on every render, so the
    // score and "The ones to learn" vanished the moment they appeared. The
    // tracker page is dynamic and always reads fresh.
  }
  return marked
}

/** A manager adds or replaces a dish photo. The upload itself went to Cloudinary. */
export async function saveMenuPhoto(slug: string, url: string, publicId: string) {
  await assertPage("/kitchen/menu")
  if (!(await personIsManager())) return { ok: false as const, error: "Managers add the photos." }
  if (!ITEMS.some((i) => i.slug === slug)) return { ok: false as const, error: "That dish is not on the guide." }
  if (!isOurCloudinaryUrl(url, process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME) || !publicId) {
    return { ok: false as const, error: "That photo did not upload properly. Try again." }
  }
  const person = await getPerson()
  const data = { url, publicId: publicId.slice(0, 300), uploadedBy: person?.name ?? "Office", uploadedAt: new Date() }
  await db.menuGuidePhoto.upsert({ where: { slug }, create: { slug, ...data }, update: data })
  revalidatePath("/kitchen/menu")
  return { ok: true as const }
}

/**
 * The guide says which parts a signed-in person has had on screen (Chloe,
 * 26 Dec 2026). One row per person: the parts are added to what was there,
 * in one statement so two calls never lose each other's. Opening the page
 * is already in AccessEvent (the staff shell's view beacon), so a call with
 * nothing new saves nothing. Nothing is kept for the office login with
 * nobody signed in underneath. No revalidatePath here: it would re-render
 * the guide under the reader, and the tracker page is dynamic anyway.
 */
export async function markMenuRead(keys: string[]): Promise<void> {
  await assertPage("/kitchen/menu")
  const person = await getPerson()
  if (!person) return
  const parts = cleanGuideKeys(keys)
  if (parts.length === 0) return
  await db.$executeRawUnsafe(
    `INSERT INTO "menu_guide_reads" ("personId", "personName", "seen", "firstAt", "lastAt")
     VALUES ($1, $2, ARRAY(SELECT jsonb_array_elements_text($3::jsonb)), now() AT TIME ZONE 'UTC', now() AT TIME ZONE 'UTC')
     ON CONFLICT ("personId") DO UPDATE SET
       "personName" = EXCLUDED."personName",
       "seen" = ARRAY(SELECT DISTINCT k FROM unnest("menu_guide_reads"."seen" || EXCLUDED."seen") AS k ORDER BY k),
       "lastAt" = EXCLUDED."lastAt"`,
    person.id,
    person.name.slice(0, 120),
    JSON.stringify(parts)
  )
}
