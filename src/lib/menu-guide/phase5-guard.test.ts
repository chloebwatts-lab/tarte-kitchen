import { test, describe } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import {
  ALLERGEN_LABEL, CAN_WORD, DIET_KEYS, DIET_NAME, ITEMS, SIDES, UPSELLS, WINES, allergenTags, greatWith, upsellAdds, upsellFor, wineByName,
  type Allergen, type DietKey, type MenuItem,
} from "./data"
import { HOUSE_QUESTIONS, RULE_QUESTIONS, buildQuiz } from "./quiz"
import { askMenu, menuAskItems, menuIndexes, menuKbItems, MENU_KB_CATS } from "./ask"
import { GUIDE_KEYS, cleanGuideKeys, readPercent, trackerRows } from "./tracker"
import type { AskItem } from "@/lib/ask/kb"

/**
 * Test guard for menu guide phase 5 (26 Dec 2026): the one upsell, our
 * wines, the Ask box and the "ask" activity key. Made-up people only: this
 * repo is public, and no Ask me anything text is ever copied here.
 */

const bySlug = new Map(ITEMS.map((i) => [i.slug, i]))
const dish = (slug: string) => {
  const i = bySlug.get(slug)
  assert.ok(i, `dish ${slug}`)
  return i!
}
/** The food an add-on names, as the quiz reads it: "Double-smoked bacon $7" is bacon. */
const food = (offer: string) => offer.replace(/\s*\+?\$.*$/, "").trim().toLowerCase().split(" ").pop()!.replace(/s$/, "")
const priceOf = (offer: string) => (offer.match(/\+?\$\d+(\.\d\d)?/) ?? [""])[0]
const offerText = (u: { name: string; price: string }) => `${u.name} ${u.price}`
/** The dishes a diet view shows: Yes and Can be only. */
const shownOn = (k: DietKey) => ITEMS.filter((i) => i.can[k].is !== "no")
const SEEDS = 1500

describe("menu guide phase 5: the upsell never breaks the diet picked (test guard)", () => {
  test("with no diet picked the card offers the dish's own upsell, or nothing", () => {
    for (const i of ITEMS) assert.equal(upsellFor(i, null), i.upsell ?? null, i.slug)
  })

  test("vegan view: never dairy, egg, fish, shellfish, meat, or fries from the shared fryer", () => {
    for (const i of shownOn("VE")) {
      const u = upsellFor(i, "VE")
      if (!u) continue
      for (const a of ["MILK", "EGG", "FISH", "CRUSTACEAN"] as Allergen[]) assert.equal(u.contains.includes(a), false, `${i.slug}: ${u.name} has ${a}`)
      assert.equal(/bacon|prosciutto|chicken|salmon|egg|fries|halloumi|burrata|nutella|hash/i.test(u.name), false, `${i.slug}: ${u.name} offered to a vegan`)
    }
  })

  test("gluten free view: never gluten, wheat, sourdough, or fries from the fryer the battered fish goes in", () => {
    for (const i of shownOn("GF")) {
      const u = upsellFor(i, "GF")
      if (!u) continue
      assert.equal(u.contains.includes("GLUTEN") || u.contains.includes("WHEAT"), false, `${i.slug}: ${u.name}`)
      assert.equal(/sourdough|bread|fries/i.test(u.name), false, `${i.slug}: ${u.name} offered on gluten free`)
    }
  })

  test("dairy free and vegetarian views: no dairy on dairy free, no meat or fish on vegetarian", () => {
    for (const i of shownOn("DF")) {
      const u = upsellFor(i, "DF")
      if (u) assert.equal(u.contains.includes("MILK"), false, `${i.slug}: ${u.name}`)
    }
    for (const i of shownOn("V")) {
      const u = upsellFor(i, "V")
      if (u) assert.equal(/bacon|prosciutto|chicken|salmon|tuna|sirloin/i.test(u.name) || u.contains.includes("FISH"), false, `${i.slug}: ${u.name}`)
    }
  })

  test("the fallback: avo on a savoury dish, mushrooms where the dish already has avo, nothing on the sweet ones", () => {
    // Roti Canai's own upsell is bacon: a vegetarian gets avo instead.
    assert.equal(upsellFor(dish("roti-canai"), "V"), UPSELLS.avo)
    // The Brunch Edit already has avo on the board, so the swap is mushrooms.
    assert.equal(upsellFor(dish("brunch-edit"), "V"), UPSELLS.mushrooms)
    // The pancakes and the acai are sweet: no savoury add-on in place of bacon or Nutella.
    assert.equal(upsellFor(dish("creme-brulee-pancakes"), "VE"), null)
    assert.equal(upsellFor(dish("acai"), "VE"), null)
    // Made-up dishes for the edges: a kids board and a dessert get nothing, a sandwich at $4.50 avo keeps its own price.
    const fake = (over: Partial<MenuItem>): MenuItem => ({ ...dish("og-burrito"), slug: "test-dish", ...over })
    assert.equal(upsellFor(fake({ section: "Kids", upsell: UPSELLS.bacon }), "V"), null)
    assert.equal(upsellFor(fake({ section: "Dessert", upsell: UPSELLS.nutella }), "VE"), null)
    assert.equal(upsellFor(fake({ say: "A sandwich.", add: ["Avo $4.50"], upsell: UPSELLS.bacon }), "V"), UPSELLS.avoSandwich)
    assert.equal(upsellFor(fake({ upsell: undefined }), "VE"), null)
    // "Make it a double" fits no diet: with any diet picked it falls back.
    assert.equal(upsellFor(dish("bec-bagel"), "GF"), UPSELLS.avo)
  })

  test("what the upsell adds: only allergens the dish does not have, an optional one counts as added", () => {
    assert.deepEqual(upsellAdds(dish("fish-and-chips"), null), [])
    assert.deepEqual(upsellAdds(dish("brunch-edit"), UPSELLS.hotSalmon), ["FISH"])
    assert.deepEqual(upsellAdds(dish("cookie-skillet"), UPSELLS.pistachio), ["TREE_NUT"])
    assert.deepEqual(upsellAdds(dish("miso-scramble"), UPSELLS.hash), [])
    assert.deepEqual(upsellAdds({ contains: [] }, UPSELLS.nutella), ["MILK", "TREE_NUT", "SOY"])
  })

  test("every upsell's allergens agree with the sides list for the same food", () => {
    const sideFor: Partial<Record<keyof typeof UPSELLS, string>> = {
      bacon: "Double-smoked bacon", hash: "House potato hash", avo: "Avo", avoSandwich: "Avo", misoScramble: "Miso scrambled eggs",
      egg: "Poached or fried egg", greens: "Broccolini and asparagus", mushrooms: "Exotic mushrooms", sideFries: "Fries",
      sideSalad: "Fresh green salad", hotSalmon: "Smoked salmon",
    }
    for (const [key, name] of Object.entries(sideFor)) {
      const u = UPSELLS[key as keyof typeof UPSELLS]
      const side = SIDES.find((s) => s.name === name)
      assert.ok(side, name)
      assert.deepEqual([...u.contains].sort(), [...side!.contains].sort(), `${key}: ${u.name} vs side ${side!.name}`)
      // A side marked vegan is offered as fitting vegan, and the other way round.
      assert.equal(u.fits.includes("VE"), !!side!.vegan, `${key}: vegan`)
    }
  })

  test("the upsell price is the dish's own add-on price, and $5 side fries are only on the Milanese", () => {
    const wrong: string[] = []
    for (const i of ITEMS) {
      if (!i.upsell) continue
      const same = i.add.filter((a) => food(a) === food(offerText(i.upsell!)))
      if (same.length > 0 && !same.some((a) => priceOf(a) === i.upsell!.price)) wrong.push(`${i.slug}: card says "${offerText(i.upsell)}", its own add-ons say "${same.join(", ")}"`)
    }
    assert.deepEqual(wrong, [])
    // The house question: "Side fries are only $5 with one dish." The answer is the Chicken Milanese.
    const q = HOUSE_QUESTIONS.find((h) => h.id === "milanese-fries")!
    assert.equal(q.right, "Chicken Milanese")
    const fiveDollarFries = ITEMS.filter((i) => [...i.add, i.upsell ? offerText(i.upsell) : ""].some((a) => /^side fries \$5$/i.test(a)))
    assert.deepEqual(fiveDollarFries.map((i) => i.name), ["Chicken Milanese & Prosciutto Summer Salad"])
  })
})

describe("menu guide phase 5: our wines (test guard)", () => {
  test("every dish on the cafe menu, not only the cafe-only ones, pairs a wine on the printed cafe menu", () => {
    for (const i of ITEMS.filter((x) => x.menus.includes("cafe"))) {
      if (i.drink.wine) assert.equal(wineByName(i.drink.wine)?.cafe, true, `${i.slug}: ${i.drink.wine}`)
    }
  })

  test("no wine on the sweet plates", () => {
    for (const slug of ["creme-brulee-pancakes", "whipped-yoghurt-pear", "acai", "cookie-skillet", "creme-brulee-cheesecake"]) {
      assert.equal(dish(slug).drink.wine, undefined, slug)
    }
  })

  test("the wine question never marks wrong a wine the Wine tab says is great with that dish", () => {
    const clashes = new Set<string>()
    let asked = 0
    for (let seed = 0; seed < SEEDS; seed++) {
      for (const q of buildQuiz(seed)) {
        if (!q.id.startsWith("wine:")) continue
        asked++
        const i = dish(q.id.slice("wine:".length))
        assert.equal(q.options.length, 4, q.id)
        q.options.forEach((o, n) => {
          const w = wineByName(o)
          assert.ok(w, `${q.id}: ${o} is not one of our wines`)
          if (n !== q.answer && greatWith(w!, [i]).length > 0) clashes.add(`${i.slug}: "${o}" is marked wrong, the Wine tab says it is great with the ${i.name}`)
        })
      }
    }
    assert.ok(asked > 0)
    assert.deepEqual([...clashes], [])
  })

  test("every wine has a glass or bottle price, and no glass dearer than the bottle", () => {
    for (const w of WINES) {
      assert.ok(Number.isFinite(w.bottle) && w.bottle > 0, w.name)
      if (w.glass !== undefined) assert.ok(w.glass > 0 && w.glass < w.bottle, w.name)
    }
  })
})

describe("menu guide phase 5: the Niçoise vegan swap (test guard)", () => {
  const n = dish("tuna-nicoise")

  test("the lemon dressing takes the anchovy off only because the anchovy is only in the dressing", () => {
    assert.match(n.where!, /anchovy in the dressing/)
    // The dish's own words name anchovy once, in the dressing.
    assert.deepEqual(n.say.match(/\banchov\w*/gi), ["anchovy"])
    assert.match(n.say, /lemon anchovy dressing/)
    // No other dish leans on the lemon dressing to drop a fish.
    for (const i of ITEMS) if (i.slug !== n.slug) assert.equal(/\blemon dressing\b/i.test(i.can.VE.how ?? ""), false, i.slug)
  })

  test("the vegan change takes off the tuna and puts on nothing dairy; the quiz says the same", () => {
    assert.equal(n.can.VE.is, "can")
    assert.match(n.can.VE.how!, /instead of the tuna/)
    assert.equal(/halloumi|cheese|sirloin|chicken|egg/i.test(n.can.VE.how!), false)
    assert.equal(n.contains.includes("MILK") || n.contains.includes("EGG"), false)
    const rule = RULE_QUESTIONS.find((r) => r.id === "nicoise-vegan")!
    assert.equal(rule.right, `Yes: ${n.can.VE.how!.charAt(0).toLowerCase()}${n.can.VE.how!.slice(1).replace(/\.$/, "")}`)
    assert.ok(rule.wrong.some((w) => /halloumi/i.test(w)), "halloumi is a wrong answer for a vegan")
    // The swap the card and the house question offer match: sirloin, halloumi, avo.
    const swap = HOUSE_QUESTIONS.find((h) => h.id === "nicoise-swap")!.right
    for (const w of ["Sirloin", "halloumi", "avo"]) {
      assert.match(swap, new RegExp(w, "i"))
      assert.match(n.swap!, new RegExp(w, "i"))
    }
    const done = RULE_QUESTIONS.find((r) => r.id === "tuna-done")!
    assert.match(done.right, /well done/)
    assert.ok(n.know!.some((k) => /well done if they ask/.test(k)))
  })
})

describe("menu guide phase 5: the Ask box (test guard)", () => {
  const kbItem = (id: string, cat: string, venue: string, q: string): AskItem => ({ id, src: "Manager", cat, venue, q, kw: "", a: "Test answer.", who: "", st: "Verified", rev: "" })
  const docs = [...menuAskItems("restaurant"), ...menuAskItems("cafe")]
  const answerFor = (slug: string) => {
    const d = docs.find((x) => x.id === `dish:${slug}`)
    assert.ok(d, slug)
    return d!.a
  }

  test("only the allow-listed categories at the Beach House, Both or Restaurant come through; nothing for no data", () => {
    assert.deepEqual(menuKbItems(null), [])
    const kb = menuKbItems({
      built: "", contacts: [], people: { "Test Person": "test" }, items: [
        kbItem("A", "Bookings & walk-ins", "Beach House", "Test bookings question"),
        kbItem("B", "Surcharges", "Restaurant", "Test surcharge question"),
        kbItem("C", "Surcharges", "Tea Garden", "Tea Garden only"),
        kbItem("D", "Surcharges", "The Hideout", "Hideout only"),
        kbItem("E", "Surcharges", "Burleigh", "Burleigh only"),
        kbItem("F", "Payroll", "Both", "Not front of house"),
        kbItem("G", "surcharges", "Both", "Wrong case is not the same category"),
        kbItem("H", "", "Both", "No category"),
      ],
    })
    assert.deepEqual(kb.map((k) => k.id), ["A", "B"])
    assert.equal(MENU_KB_CATS.includes("Payroll"), false)
  })

  test("the guide's own answers are all the guide's: none comes from Ask me anything", () => {
    for (const d of docs) {
      assert.equal(d.src, "Menu guide", d.id)
      assert.match(d.id, /^(dish|wine|drink|side|swap|fact):/, d.id)
    }
    // The Ask box module is shared with the browser: it must never load the database or the staff loader.
    const src = fs.readFileSync(path.join(process.cwd(), "src", "lib", "menu-guide", "ask.ts"), "utf8")
    assert.equal(/from "@\/lib\/(db|ask\/staff-db|ask\/staff)"/.test(src), false)
    assert.match(src, /import type \{ AskItem, AskKbData \} from "@\/lib\/ask\/kb"/)
  })

  test("every dish answer names every allergen on the card, and the four diet answers as the card says them", () => {
    for (const i of ITEMS) {
      const a = answerFor(i.slug)
      const allergy = a.split("\n").find((l) => l.startsWith("Allergy:"))!
      for (const t of allergenTags(i.contains)) assert.ok(allergy.includes(t), `${i.slug}: ${t} is not on the Ask answer's allergy line`)
      for (const k of DIET_KEYS) assert.ok(a.includes(`${DIET_NAME[k]}: ${CAN_WORD[i.can[k].is]}.`), `${i.slug}: ${k}`)
      if (i.upsell) assert.ok(a.includes(`Add: ${offerText(i.upsell)}.`), i.slug)
    }
  })

  test("the allergy line also names the allergens that come with a choice, as the card's chips do", () => {
    const missing: string[] = []
    for (const i of ITEMS) {
      const allergy = answerFor(i.slug).split("\n").find((l) => l.startsWith("Allergy:"))!
      for (const o of i.optional ?? []) {
        if (!allergy.toLowerCase().includes(ALLERGEN_LABEL[o.allergen].toLowerCase())) missing.push(`${i.slug}: ${ALLERGEN_LABEL[o.allergen]} ${o.when}`)
      }
    }
    assert.deepEqual(missing, [])
  })

  test("the cafe box only offers the cafe's wines and dishes", () => {
    const cafe = menuAskItems("cafe")
    const cafeWines = new Set(WINES.filter((w) => w.cafe).map((w) => `wine:${w.name}`))
    for (const d of cafe.filter((x) => x.id.startsWith("wine:"))) assert.ok(cafeWines.has(d.id), d.id)
    for (const d of cafe.filter((x) => x.id.startsWith("dish:"))) assert.ok(dish(d.id.slice(5)).menus.includes("cafe"), d.id)
  })

  test("an allergy question shows the allergy steps and the allergy card first; nonsense and blanks show nothing", () => {
    const idx = menuIndexes("restaurant", [])
    const allergy = askMenu(idx, "allergy")!
    assert.equal(allergy.allergy, true)
    assert.equal(allergy.menu[0]?.id, "fact:allergy")
    assert.deepEqual(allergy.more, [])
    assert.equal(askMenu(idx, ""), null)
    assert.equal(askMenu(idx, "\n\t "), null)
    const odd = askMenu(idx, "zzqx qqzv")
    assert.ok(odd === null || (odd.menu.length === 0 && odd.more.length === 0), JSON.stringify(odd))
    // A bad kb from the page is treated as none.
    assert.doesNotThrow(() => menuIndexes("cafe", null as unknown as AskItem[]))
    // The menu's own answer comes first: a peanut question finds the Avo Toast.
    const nuts = askMenu(idx, "Does the avo toast have peanuts?")!
    assert.equal(nuts.allergy, true)
    assert.equal(nuts.menu[0]?.id, "dish:avo-toast")
  })
})

describe("menu guide phase 5: the ask key on the tracker (test guard)", () => {
  test("asking never moves how far someone has read, at any point", () => {
    const half = GUIDE_KEYS.slice(0, Math.floor(GUIDE_KEYS.length / 2))
    assert.equal(readPercent([...half, "ask"]), readPercent(half))
    assert.equal(readPercent(["ask", "ask", "ask"]), 0)
    assert.equal(readPercent([]), 0)
    assert.equal(readPercent(GUIDE_KEYS), 100)
  })

  test("only the exact ask key is kept, never a look-alike", () => {
    assert.deepEqual(cleanGuideKeys(["ASK", " ask", "ask ", "ask:x", "asked", "ask"]), ["ask"])
    assert.deepEqual(cleanGuideKeys([1, null, { k: "ask" }, ["ask"]]), [])
    assert.deepEqual(cleanGuideKeys("ask"), [])
  })

  test("someone who only asked shows 0% read and Asked a question", () => {
    const at = new Date("2026-12-26T01:00:00Z")
    const [r] = trackerRows([], [{ personId: "t1", personName: "Test Only", seen: ["ask"], firstAt: at, lastAt: at }])
    assert.equal(r.readPct, 0)
    assert.equal(r.asked, true)
  })
})
