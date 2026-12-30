export const dynamic = "force-dynamic"

import { randomInt } from "node:crypto"
import { db } from "@/lib/db"
import { requirePage } from "@/lib/tier-auth"
import { getPerson } from "@/lib/person-session"
import { KitchenBreadcrumb } from "@/components/kitchen/KitchenBreadcrumb"
import { MenuQuiz } from "@/components/kitchen/MenuQuiz"
import { LEVELS, TOP_LEVEL, levelOf, levelReached, mayOpenLevel, nextLevel, publicQuiz } from "@/lib/menu-guide/quiz"

/** A new quiz every time the page opens. */
function newSeed(): number {
  return randomInt(0, 0xffffffff)
}

/**
 * Menu quiz, in four levels (Chloe, 30 Dec 2026). It opens on the level the
 * person is up to; ?level= picks one they have already opened. A new set of
 * questions every time. The office login with nobody signed in underneath
 * can try any level; nothing is kept for it.
 */
export default async function MenuQuizPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  await requirePage("/kitchen/menu/quiz")
  const sp = await searchParams
  const seed = newSeed()
  const person = await getPerson()
  const past = person ? await db.menuQuizAttempt.findMany({ where: { personId: person.id }, select: { level: true, score: true, total: true } }) : []
  const reached = person ? levelReached(past) : TOP_LEVEL
  const asked = levelOf(typeof sp.level === "string" ? sp.level : undefined)
  const level = asked && mayOpenLevel(reached, asked.n) ? asked : LEVELS[nextLevel(person ? reached : 0) - 1]
  const mine = past.filter((a) => a.level === level.n).sort((a, b) => b.score - a.score)[0]
  const best = mine ? { score: mine.score, total: mine.total } : null

  return (
    <div className="space-y-5">
      <KitchenBreadcrumb crumbs={[{ label: "Menu guide", href: "/kitchen/menu" }, { label: "Quiz" }]} />
      <MenuQuiz key={seed} seed={seed} questions={publicQuiz(seed, level.n)} best={best} level={level.n} reached={person ? reached : 0} open={person ? nextLevel(reached) : TOP_LEVEL} />
    </div>
  )
}
