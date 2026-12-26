export const dynamic = "force-dynamic"

import { db } from "@/lib/db"
import { mayOpen, requirePage } from "@/lib/tier-auth"
import { getStaffAskKb } from "@/lib/ask/staff-db"
import { menuKbItems } from "@/lib/menu-guide/ask"
import { getPerson, personIsManager } from "@/lib/person-session"
import { KitchenBreadcrumb } from "@/components/kitchen/KitchenBreadcrumb"
import { MenuGuide } from "@/components/kitchen/MenuGuide"
import { PASS_SCORE, QUIZ_LENGTH } from "@/lib/menu-guide/quiz"

/**
 * Menu guide (Chloe, 14 Dec 2026): one card per dish for Currumbin front of
 * house. What to say, where it is from, what can swap, what to offer with
 * it, what to drink, and the allergens. Dishes are in src/lib/menu-guide.
 * How far each signed-in person reads is kept for the Menu guide tracker
 * (/kitchen/managers/menu-quiz, 26 Dec 2026). The Ask box at the bottom
 * also searches Ask me anything's staff-safe answers that front of house
 * gets asked at the Beach House, read here like /kitchen/ask does, and only
 * for a sign in that may open /kitchen/ask (26 Dec 2026).
 */
export default async function MenuGuidePage() {
  await requirePage("/kitchen/menu")
  const person = await getPerson()
  const [uploaded, manager, read, kb] = await Promise.all([
    db.menuGuidePhoto.findMany({ select: { slug: true, url: true } }),
    personIsManager(),
    // How far they had read before, so only new parts are saved (the tracker).
    person ? db.menuGuideRead.findUnique({ where: { personId: person.id }, select: { seen: true } }) : null,
    mayOpen("/kitchen/ask").then((ok) => (ok ? getStaffAskKb().then(menuKbItems) : [])).catch(() => []),
  ])
  const photos: Record<string, string> = {}
  for (const p of uploaded) photos[p.slug] = p.url

  return (
    <div className="space-y-5">
      <KitchenBreadcrumb crumbs={[{ label: "Menu guide" }]} />
      <div className="px-1">
        <div className="tk-display leading-none text-[var(--tk-charcoal)]" style={{ fontSize: 44, fontWeight: 700, letterSpacing: "-0.025em" }}>
          Menu guide
        </div>
        <p className="mt-2 text-[17px] text-[var(--tk-ink-soft)]">Currumbin. Every dish on one card.</p>
      </div>
      <MenuGuide uploaded={photos} canAddPhoto={manager} reading={person ? { seen: read?.seen ?? [] } : null} quiz={{ pass: PASS_SCORE, total: QUIZ_LENGTH }} kb={kb} />
    </div>
  )
}
