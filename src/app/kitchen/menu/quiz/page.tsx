export const dynamic = "force-dynamic"

import { randomInt } from "node:crypto"
import { db } from "@/lib/db"
import { requirePage } from "@/lib/tier-auth"
import { getPerson } from "@/lib/person-session"
import { KitchenBreadcrumb } from "@/components/kitchen/KitchenBreadcrumb"
import { MenuQuiz } from "@/components/kitchen/MenuQuiz"
import { publicQuiz } from "@/lib/menu-guide/quiz"

/** A new quiz every time the page opens. */
function newSeed(): number {
  return randomInt(0, 0xffffffff)
}

/** Menu quiz: 12 questions from the menu guide. A new set every time. */
export default async function MenuQuizPage() {
  await requirePage("/kitchen/menu/quiz")
  const seed = newSeed()
  const person = await getPerson()
  const best = person
    ? await db.menuQuizAttempt.findFirst({
        where: { personId: person.id },
        orderBy: [{ score: "desc" }, { createdAt: "desc" }],
        select: { score: true, total: true },
      })
    : null

  return (
    <div className="space-y-5">
      <KitchenBreadcrumb crumbs={[{ label: "Menu guide", href: "/kitchen/menu" }, { label: "Quiz" }]} />
      <MenuQuiz key={seed} seed={seed} questions={publicQuiz(seed)} best={best} />
    </div>
  )
}
