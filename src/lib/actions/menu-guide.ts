"use server"

import { revalidatePath } from "next/cache"
import { db } from "@/lib/db"
import { assertPage } from "@/lib/tier-auth"
import { getPerson, personIsManager } from "@/lib/person-session"
import { isOurCloudinaryUrl } from "@/lib/checklists/thank-you"
import { ITEMS } from "@/lib/menu-guide/data"
import { markQuiz, type Marked } from "@/lib/menu-guide/quiz"

/**
 * Marks a finished menu quiz on the server (the answers never went to the
 * browser) and keeps the result for the managers page. The office login
 * with nobody signed in underneath can try the quiz; nothing is kept.
 */
export async function submitMenuQuiz(seed: number, answers: number[]): Promise<Marked> {
  await assertPage("/kitchen/menu/quiz")
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error("That quiz has run out. Start a new one.")
  const marked = markQuiz(seed, answers)
  const person = await getPerson()
  if (person) {
    await db.menuQuizAttempt.create({
      data: {
        personId: person.id,
        personName: person.name,
        score: marked.score,
        total: marked.total,
        missed: marked.rows.filter((r) => !r.ok).map((r) => r.prompt.slice(0, 200)),
      },
    })
    revalidatePath("/kitchen/managers/menu-quiz")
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
