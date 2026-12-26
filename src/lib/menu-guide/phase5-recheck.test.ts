import { test, describe } from "node:test"
import assert from "node:assert/strict"
import { ITEMS, SIDES, SWAP_RULES, UPSELLS, WINES, upsellFor, wineByName } from "./data"
import { RULE_QUESTIONS, buildQuiz } from "./quiz"
import { menuAskItems } from "./ask"

/**
 * Test guard re-check of menu guide phase 5 fixes (26 Dec 2026). Pins the
 * exact words and prices the fixes settled, and the add-on confusions the
 * old add-on test listed by name, now that the wrong answers come from the
 * upsells. Made-up data only: this repo is public.
 */

const bySlug = new Map(ITEMS.map((i) => [i.slug, i]))
const dish = (slug: string) => {
  const i = bySlug.get(slug)
  assert.ok(i, slug)
  return i!
}
const offer = (u: { name: string; price: string }) => `${u.name} ${u.price}`
const SEEDS = 1500

describe("phase 5 re-check: the vegan Niçoise names the anchovy", () => {
  const ANCHOVY_SWAP = "the lemon dressing instead of the anchovy one"

  test("the vegan and vegetarian answers, the swap rule and the quiz all name the anchovy", () => {
    const n = dish("tuna-nicoise")
    assert.equal(n.can.VE.how, `Avo instead of the tuna, $3 less, and ${ANCHOVY_SWAP}.`)
    assert.ok(n.can.V.how!.startsWith(`Avo instead of the tuna, $3 less, and ${ANCHOVY_SWAP}.`))
    const rule = SWAP_RULES.find((r) => r.includes("Niçoise"))!
    assert.match(rule, /avo \$3 less \(vegan, with the lemon dressing, not the anchovy one\)/)
    const q = RULE_QUESTIONS.find((r) => r.id === "nicoise-vegan")!
    assert.ok(q.right.includes(ANCHOVY_SWAP), q.right)
    assert.ok(/anchovy/.test(q.why), q.why)
  })

  test("the old wording that left the anchovy unnamed is gone from the card and the swap rule", () => {
    const all = JSON.stringify({ ITEMS, SWAP_RULES })
    assert.equal(all.includes("$3 less, with the lemon dressing."), false)
    assert.equal(all.includes("$3 less, with the lemon dressing\""), false)
  })
})

describe("phase 5 re-check: upsell prices are each dish's own", () => {
  test("Prawn Roll offers Fries $10, Crab Linguine Fresh green salad $9, Milanese $5 side fries, steak $5 side salad", () => {
    assert.equal(offer(upsellFor(dish("prawn-roll"), null)!), "Fries $10")
    assert.equal(offer(upsellFor(dish("crab-linguine"), null)!), "Fresh green salad $9")
    assert.equal(offer(upsellFor(dish("chicken-milanese"), null)!), "Side fries $5")
    assert.equal(offer(upsellFor(dish("steak-frites"), null)!), "Side green salad $5")
    const withSide = (u: typeof UPSELLS.sideFries) => ITEMS.filter((i) => i.upsell === u).map((i) => i.slug)
    assert.deepEqual(withSide(UPSELLS.sideFries), ["chicken-milanese"])
    assert.deepEqual(withSide(UPSELLS.sideSalad), ["steak-frites"])
  })

  test("an upsell named like a side costs what the sides list says, with the same allergens and vegan mark", () => {
    // Avo on a sandwich is the sandwich's own $4.50 add-on, not the side.
    for (const u of Object.values(UPSELLS).filter((x) => x !== UPSELLS.avoSandwich)) {
      const side = SIDES.find((s) => s.name === u.name)
      if (!side) continue
      if (/^\$\d+(\.\d\d)?$/.test(side.price)) assert.equal(u.price, side.price, u.name)
      assert.deepEqual([...u.contains].sort(), [...side.contains].sort(), u.name)
      assert.equal(u.fits.includes("VE"), !!side.vegan, `${u.name}: vegan`)
    }
    // The two added by the fix are both on the sides list.
    for (const u of [UPSELLS.fries, UPSELLS.greenSalad]) assert.ok(SIDES.some((s) => s.name === u.name), u.name)
    // Fries share the fryer with the battered gurnard: never offered on vegan or gluten free.
    for (const u of [UPSELLS.fries, UPSELLS.sideFries]) assert.equal(u.fits.includes("VE") || u.fits.includes("GF"), false, u.name)
  })

  test("the Prawn Roll on gluten free falls back to avo, never fries", () => {
    assert.equal(upsellFor(dish("prawn-roll"), "GF"), UPSELLS.avo)
  })
})

describe("phase 5 re-check: the Ask box allergy line", () => {
  test("the Niçoise and the Brunch Edit answers carry the optional allergen as the chip reads", () => {
    const line = (slug: string) => menuAskItems("restaurant").find((d) => d.id === `dish:${slug}`)!.a.split("\n").find((l) => l.startsWith("Allergy:"))!
    assert.ok(line("tuna-nicoise").startsWith("Allergy: Sesame, Fish, Sulphites, Dairy with halloumi."), line("tuna-nicoise"))
    assert.ok(line("brunch-edit").includes("Fish with salmon"), line("brunch-edit"))
    // A dish with no optional allergens is unchanged.
    assert.ok(line("pressed-tuna").startsWith("Allergy: Fish."), line("pressed-tuna"))
  })
})

describe("phase 5 re-check: the quiz never marks a right answer wrong", () => {
  test("the wine question never offers a hand-picked wine as wrong, for each dish that has hand picks", () => {
    const picks = new Map<string, string[]>()
    for (const w of WINES) for (const slug of w.also ?? []) picks.set(slug, [...(picks.get(slug) ?? []), w.name])
    assert.ok(picks.size > 0)
    const asked = new Set<string>()
    for (let seed = 0; seed < SEEDS; seed++) {
      for (const q of buildQuiz(seed)) {
        if (!q.id.startsWith("wine:")) continue
        const slug = q.id.slice(5)
        asked.add(slug)
        const right = q.options[q.answer]
        assert.equal(right, dish(slug).drink.wine, q.id)
        assert.equal(new Set(q.options).size, 4, q.id)
        for (const o of q.options) {
          assert.ok(wineByName(o), o)
          if (o !== right) assert.equal((picks.get(slug) ?? []).includes(o), false, `${seed} ${q.id}: ${o} marked wrong`)
        }
      }
    }
    // Every hand-picked dish that has a wine came up, so the check above is not empty.
    for (const slug of picks.keys()) if (dish(slug).drink.wine) assert.ok(asked.has(slug), `${slug} never asked`)
  })

  test("the add-on question never shows the same food at another price or name as a wrong answer", () => {
    // The old add-on test listed these by name; the pool is now the upsells.
    const never: [string, string[]][] = [
      ["chicken-milanese", ["Fries $10", "Poached egg $4", "Miso scrambled eggs $5.50"]],
      ["steak-frites", ["Fresh green salad $9", "Poached egg $4", "Miso scrambled eggs $5.50"]],
      ["prawn-roll", ["Side fries $5", "Side green salad $5", "Fresh green salad $9"]],
      ["crab-linguine", ["Side green salad $5", "Fresh sourdough $5.50"]],
      ["blt", ["Avo $6.50", "Double-smoked bacon $7"]],
      ["crumpet-benny", ["Double-smoked bacon $7", "Hot smoked salmon +$3"]],
    ]
    const pool = new Set(ITEMS.flatMap((i) => (i.upsell ? [offer(i.upsell)] : [])))
    const shown = new Map<string, Set<string>>()
    for (let seed = 0; seed < SEEDS; seed++) {
      for (const q of buildQuiz(seed)) {
        if (!q.id.startsWith("add:")) continue
        const slug = q.id.slice(4)
        assert.equal(q.options[q.answer], offer(dish(slug).upsell!), q.id)
        if (!shown.has(slug)) shown.set(slug, new Set())
        q.options.forEach((o, n) => { if (n !== q.answer) shown.get(slug)!.add(o) })
      }
    }
    for (const [slug, offers] of never) {
      assert.ok(shown.has(slug), `${slug} came up`)
      for (const o of offers) {
        assert.ok(pool.has(o), `${o} is in the upsell pool, so the check is real`)
        assert.equal(shown.get(slug)!.has(o), false, `${slug}: ${o} shown as a wrong answer`)
      }
    }
  })
})
