import { test, describe } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { AT_THE_TABLE, DIET_KEYS, DRINKS, FACT_CARDS, SOURCED, UPSELLS, WINES, WINE_GROUPS, greatWith, upsellAdds, upsellFor, wineByName, wineCardLine, GF_BREAD_RULE, HOUSE_FACTS, ITEMS, MENU_TAG_DISPUTED, SIDES, SWAP_RULES, VEGAN_TOAST_PLATE, V_AS_PRINTED, allergenTags, breadIsOnlyGluten, dietOf, factLine, fromText, itemsFor, type Allergen, type DietKey, type MenuItem } from "./data"
import { HOUSE_QUESTIONS, PASS_SCORE, QUIZ_LENGTH, RULE_QUESTIONS, buildQuiz, dietOptions, dietPairs, markQuiz, publicQuiz, type Question } from "./quiz"
import { askMenu, menuIndexes, menuKbItems } from "./ask"
import type { AskItem } from "@/lib/ask/kb"

const PHOTO_DIR = path.join(process.cwd(), "public", "kitchen", "menu-guide")

describe("menu guide data", () => {
  test("slugs are unique and every dish is on a menu", () => {
    const slugs = ITEMS.map((i) => i.slug)
    assert.equal(new Set(slugs).size, slugs.length)
    for (const i of ITEMS) assert.ok(i.menus.length > 0, i.slug)
    assert.ok(itemsFor("restaurant").length >= 25)
    assert.ok(itemsFor("cafe").length >= 15)
  })

  test("every photo named is a real file", () => {
    for (const p of [...ITEMS.map((i) => i.photo), ...SIDES.map((s) => s.photo)]) {
      if (p) assert.ok(fs.existsSync(path.join(PHOTO_DIR, `${p}.jpg`)), p)
    }
  })

  test("every drink a dish is paired with is on the drinks list", () => {
    const names = new Set(DRINKS.map((d) => d.name))
    for (const i of ITEMS) {
      if (i.drink.bar) assert.ok(names.has(i.drink.bar), `${i.slug}: ${i.drink.bar}`)
      assert.ok(names.has(i.drink.soft), `${i.slug}: ${i.drink.soft}`)
      const soft = DRINKS.find((d) => d.name === i.drink.soft)!
      assert.ok(soft.kind === "soft" || soft.kind === "coffee", `${i.slug}: the second pick has no alcohol`)
    }
  })

  test("a dish the menu calls gluten free or dairy free never lists it as contained", () => {
    for (const i of ITEMS) {
      if (i.diet.includes("GF")) {
        assert.equal(i.contains.includes("GLUTEN"), false, i.slug)
        assert.equal(i.contains.includes("WHEAT"), false, i.slug)
      }
      if (i.diet.includes("DF")) assert.equal(i.contains.includes("MILK"), false, i.slug)
    }
  })

  test("every dish has a line to sell it and says where its allergens are", () => {
    for (const i of ITEMS) {
      assert.ok(i.sell.length > 20, `${i.slug}: sell line`)
      if (i.contains.length > 0 && i.section !== "Kids") assert.ok(i.where, `${i.slug}: where the allergens are`)
    }
  })

  test("a dish whose menu tag is disputed is never shown as gluten free", () => {
    for (const slug of MENU_TAG_DISPUTED) {
      const item = ITEMS.find((i) => i.slug === slug)
      assert.ok(item, slug)
      assert.equal(item!.diet.includes("GF"), false, slug)
      assert.ok(item!.contains.includes("GLUTEN"), slug)
    }
  })

  test("gluten and wheat fold into one tag", () => {
    assert.deepEqual(allergenTags(["GLUTEN", "WHEAT", "MILK"]), ["Gluten", "Dairy"])
    assert.deepEqual(allergenTags(["WHEAT"]), ["Wheat"])
    assert.deepEqual(allergenTags([]), [])
  })

  test("no em dashes anywhere staff will read", () => {
    const all = JSON.stringify([ITEMS, SIDES, DRINKS, HOUSE_FACTS, SWAP_RULES, HOUSE_QUESTIONS, RULE_QUESTIONS, AT_THE_TABLE])
    assert.equal(all.includes("—"), false)
    assert.equal(all.includes("–"), false)
  })
})

describe("menu quiz", () => {
  test("the same seed always builds the same quiz", () => {
    assert.deepEqual(buildQuiz(42), buildQuiz(42))
    assert.notDeepEqual(buildQuiz(42).map((q) => q.id), buildQuiz(43).map((q) => q.id))
  })

  test("every quiz is the full length, with one clear right answer per question", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const quiz = buildQuiz(seed)
      assert.equal(quiz.length, QUIZ_LENGTH, `seed ${seed}`)
      assert.equal(new Set(quiz.map((q) => q.id)).size, quiz.length, `seed ${seed}`)
      for (const q of quiz) {
        assert.ok(q.options.length >= 3 && q.options.length <= 4, `${seed} ${q.id}`)
        assert.equal(new Set(q.options).size, q.options.length, `${seed} ${q.id}: repeated option`)
        assert.ok(q.answer >= 0 && q.answer < q.options.length, `${seed} ${q.id}`)
        assert.ok(q.why.length > 0, q.id)
      }
    }
  })

  test("an allergy question never offers a wrong answer that has the allergen", () => {
    for (let seed = 1; seed <= 300; seed++) {
      for (const q of buildQuiz(seed)) {
        if (!q.id.startsWith("allergen:")) continue
        const allergen = q.id.split(":")[1]
        q.options.forEach((name, n) => {
          const item = ITEMS.find((i) => i.name === name)!
          const has = (item.contains as string[]).includes(allergen)
          assert.equal(has, n === q.answer, `${seed} ${q.id}: ${name}`)
        })
      }
    }
  })

  test("the browser copy carries no answers", () => {
    for (const q of publicQuiz(7)) {
      assert.equal("answer" in q, false)
      assert.equal("why" in q, false)
    }
  })

  test("marking: all right passes, nothing answered scores zero, junk is wrong", () => {
    const quiz = buildQuiz(99)
    const perfect = markQuiz(99, quiz.map((q) => q.answer))
    assert.equal(perfect.score, QUIZ_LENGTH)
    assert.equal(perfect.passed, true)
    assert.equal(markQuiz(99, []).score, 0)
    assert.equal(markQuiz(99, "nope").score, 0)
    assert.equal(markQuiz(99, quiz.map(() => 99)).score, 0)
    const oneWrong = quiz.map((q, n) => (n === 0 ? (q.answer + 1) % q.options.length : q.answer))
    const marked = markQuiz(99, oneWrong)
    assert.equal(marked.score, QUIZ_LENGTH - 1)
    assert.equal(marked.passed, QUIZ_LENGTH - 1 >= PASS_SCORE)
    assert.equal(marked.rows[0].ok, false)
    assert.equal(marked.rows[0].right, quiz[0].options[quiz[0].answer])
  })
})

/**
 * Added by the pre-push test guard, 14 Dec 2026. The tests above sample the
 * quiz. These pin the rules a silent slip would break: a tag that contradicts
 * the allergens, a question with two right answers, an answer in the browser,
 * a write before the gate.
 */

const SEEDS = 600
const bySlug = new Map(ITEMS.map((i) => [i.slug, i]))
const byName = new Map(ITEMS.map((i) => [i.name, i]))
/** Always in the dish, or in it with a choice the guest makes. */
const lists = (i: MenuItem, a: Allergen) => i.contains.includes(a) || !!i.optional?.some((o) => o.allergen === a)

/** Every question of one kind over the seeds, with the rest of its id. */
function eachQuestion(kind: string, fn: (q: Question, rest: string[], seed: number) => void) {
  for (let seed = 1; seed <= SEEDS; seed++) {
    for (const q of buildQuiz(seed)) {
      const [k, ...rest] = q.id.split(":")
      if (k === kind) fn(q, rest, seed)
    }
  }
}

describe("menu guide data: tags and allergens agree", () => {
  test("a dish that can be made gluten free or dairy free lists that allergen as it comes", () => {
    const odd: string[] = []
    for (const i of ITEMS) {
      if (i.diet.includes("GFO") && !i.contains.includes("GLUTEN")) odd.push(`${i.slug}: gluten free option, but no gluten listed`)
      if (i.diet.includes("DFO") && !i.contains.includes("MILK")) odd.push(`${i.slug}: dairy free option, but no dairy listed`)
    }
    assert.deepEqual(odd, [])
  })

  test("tags never contradict each other, and names and photos are used once", () => {
    for (const i of ITEMS) {
      assert.equal(new Set(i.contains).size, i.contains.length, `${i.slug}: an allergen twice`)
      assert.equal(new Set(i.diet).size, i.diet.length, `${i.slug}: a tag twice`)
      if (i.contains.includes("WHEAT")) assert.ok(i.contains.includes("GLUTEN"), `${i.slug}: wheat without gluten`)
      assert.equal(i.diet.includes("GF") && i.diet.includes("GFO"), false, i.slug)
      assert.equal(i.diet.includes("DF") && i.diet.includes("DFO"), false, i.slug)
      assert.equal(i.diet.includes("V") && i.diet.includes("VO"), false, i.slug)
      // Roti Canai is the one exception, on Chloe's word (V_AS_PRINTED).
      if (i.diet.includes("V") && !V_AS_PRINTED.includes(i.slug)) assert.equal(i.contains.includes("FISH") || i.contains.includes("CRUSTACEAN"), false, `${i.slug}: vegetarian with fish or shellfish`)
      assert.equal(i.diet.includes("VE") && i.diet.includes("VEO"), false, i.slug)
      for (const o of i.optional ?? []) {
        assert.equal(i.contains.includes(o.allergen), false, `${i.slug}: ${o.allergen} is both always there and only with a choice`)
        assert.ok(o.when.trim().length > 0, i.slug)
      }
    }
    for (const s of SIDES) assert.equal(new Set(s.contains).size, s.contains.length, s.name)
    assert.equal(byName.size, ITEMS.length, "dish names are quiz answers, so each is used once")
    const photos = ITEMS.map((i) => i.photo).filter(Boolean)
    assert.equal(new Set(photos).size, photos.length, "one photo, one dish, or the photo question has two right answers")
    assert.equal(new Set(MENU_TAG_DISPUTED).size, MENU_TAG_DISPUTED.length)
  })
})

describe("menu quiz: one right answer", () => {
  test("every hand-written question has its own id and four different answers", () => {
    assert.equal(new Set(HOUSE_QUESTIONS.map((h) => h.id)).size, HOUSE_QUESTIONS.length)
    assert.equal(new Set(HOUSE_QUESTIONS.map((h) => h.prompt)).size, HOUSE_QUESTIONS.length)
    for (const h of HOUSE_QUESTIONS) {
      assert.equal(h.wrong.length, 3, h.id)
      const said = [h.right, ...h.wrong].map((s) => s.trim().toLowerCase())
      assert.ok(said.every((s) => s.length > 0), h.id)
      assert.equal(new Set(said).size, 4, `${h.id}: two answers read the same`)
      assert.ok(h.prompt.trim().length > 0 && h.why.trim().length > 0, h.id)
    }
  })

  test("hand-written questions that name a dish agree with its card", () => {
    const house = (id: string) => {
      const h = HOUSE_QUESTIONS.find((x) => x.id === id)
      assert.ok(h, `question ${id}`)
      return h!
    }
    const dish = (name: string) => {
      const i = byName.get(name)
      assert.ok(i, `dish ${name}`)
      return i!
    }
    const afternoon = house("afternoon")
    assert.equal(dish(afternoon.right).afternoon, true)
    for (const w of afternoon.wrong) assert.notEqual(dish(w).afternoon, true, w)
    const peanuts = house("peanuts")
    assert.ok(dish(peanuts.right).contains.includes("PEANUT"))
    for (const w of peanuts.wrong) assert.equal(lists(dish(w), "PEANUT"), false, w)
    house("roti-fish")
    const roti = dish("Roti Canai")
    assert.ok(roti.contains.includes("FISH"))
    assert.deepEqual(V_AS_PRINTED, ["roti-canai"], "V on the menu on Chloe's word, fish still on the allergy line")
    assert.ok(roti.diet.includes("V"))
    house("burrata-soy")
    assert.ok(dish("Crispy Chilli Burrata").contains.includes("SOY"))
  })

  test("four answers to every question, three to the gluten free one, and the seeds reach every question", () => {
    const house = new Set<string>()
    const rule = new Set<string>()
    const gf = new Set<string>()
    for (let seed = 1; seed <= SEEDS; seed++) {
      for (const q of buildQuiz(seed)) {
        const [kind, about] = q.id.split(":")
        assert.equal(q.options.length, kind === "gf" || kind === "diet" ? 3 : 4, `${seed} ${q.id}`)
        assert.equal(new Set(q.options.map((o) => o.trim().toLowerCase())).size, q.options.length, `${seed} ${q.id}`)
        assert.ok(Number.isInteger(q.answer), `${seed} ${q.id}`)
        if (kind === "house") house.add(about)
        if (kind === "rule") rule.add(about)
        if (kind === "gf") gf.add(about)
      }
    }
    assert.equal(house.size, HOUSE_QUESTIONS.length, "every hand-written question came up")
    assert.equal(rule.size, RULE_QUESTIONS.length, "every swap and diet question came up")
    assert.ok(gf.size >= 20, "the gluten free question got around the menu")
    for (const slug of gf) {
      assert.equal(MENU_TAG_DISPUTED.includes(slug), false, `${slug}: disputed tag, not for the quiz yet`)
      assert.notEqual(bySlug.get(slug)!.section, "Kids", slug)
    }
    for (const seed of [0, 1, 0xffffffff]) assert.equal(buildQuiz(seed).length, QUIZ_LENGTH, `seed ${seed}`)
  })

  test("the gluten free question never contradicts the dish card", () => {
    const odd = new Set<string>()
    eachQuestion("gf", (q, [slug]) => {
      const i = bySlug.get(slug)!
      const gluten = i.contains.includes("GLUTEN") || i.contains.includes("WHEAT")
      const right = q.options[q.answer]
      if (/already/i.test(right)) {
        if (gluten) odd.add(`${slug}: the quiz says it is already gluten free, the card lists gluten`)
      } else if (/^yes/i.test(right)) {
        if (!gluten || !i.diet.includes("GFO")) odd.add(`${slug}: the quiz says ask for the option, the card has no gluten free option`)
      } else {
        if (!gluten) odd.add(`${slug}: the quiz says it cannot be gluten free, the card lists no gluten`)
        if (i.can.GF.is !== "no") odd.add(`${slug}: the quiz says it cannot be gluten free, the card says "${i.can.GF.how}"`)
      }
    })
    assert.deepEqual([...odd].sort(), [])
  })

  test("an allergy question never calls a dish safe when a guest choice adds the allergen", () => {
    let asked = 0
    eachQuestion("allergen", (q, [a], seed) => {
      asked++
      q.options.forEach((name, n) => {
        const i = byName.get(name)!
        if (n === q.answer) assert.ok(i.contains.includes(a as Allergen), `${seed} ${q.id}: ${name}`)
        else assert.equal(lists(i, a as Allergen), false, `${seed} ${q.id}: ${name}`)
      })
    })
    assert.equal(asked, SEEDS, "one allergy question in every quiz")
  })

  test("an allergy question never calls a dish safe when its own card names the allergen", () => {
    // The words the cards use. A card that says to leave something off for a
    // sesame allergy is not a safe pick for sesame.
    const SAID: Record<string, RegExp> = {
      PEANUT: /peanut/i,
      CRUSTACEAN: /shellfish|prawn|crab/i,
      FISH: /\bfish\b|anchov|salmon|tuna/i,
      SESAME: /sesame/i,
      TREE_NUT: /\bnuts?\b|walnut|pistachio|praline|macadamia|almond|hazelnut/i,
    }
    const odd = new Set<string>()
    eachQuestion("allergen", (q, [a]) => {
      assert.ok(SAID[a], `add the card words for ${a} to this test`)
      q.options.forEach((name, n) => {
        if (n === q.answer) return
        const i = byName.get(name)!
        const card = [i.say, i.where ?? "", ...(i.know ?? [])].join(" ")
        if (SAID[a].test(card)) odd.add(`${a}: ${name} is offered as the safe pick, but its card names it`)
      })
    })
    assert.deepEqual([...odd].sort(), [])
  })

  test("the add-on question never marks wrong a food the dish's own card offers", () => {
    // "Double-smoked bacon $7" and "Double bacon $7" are the same food to a
    // guest: the last word before the price.
    const food = (offer: string) => offer.replace(/\s*\+?\$.*$/, "").trim().toLowerCase().split(" ").pop()!
    const odd = new Set<string>()
    eachQuestion("add", (q, [slug]) => {
      const i = bySlug.get(slug)!
      const mine = new Set(i.add.map(food))
      q.options.forEach((o, n) => {
        if (n !== q.answer && mine.has(food(o))) odd.add(`${i.name}: "${o}" is marked wrong, the card offers ${i.add.join(", ")}`)
      })
    })
    assert.deepEqual([...odd].sort(), [])
  })
})

describe("menu quiz: what the browser gets, and marking", () => {
  test("the browser copy is the same questions in the same order, without the answer or the reason", () => {
    for (let seed = 1; seed <= 100; seed++) {
      const full = buildQuiz(seed)
      const sent = publicQuiz(seed)
      assert.equal(sent.length, full.length)
      const wire = JSON.stringify(sent)
      sent.forEach((p, n) => {
        for (const k of Object.keys(p)) assert.ok(["id", "prompt", "photo", "options"].includes(k), `${seed}: ${k} went to the browser`)
        assert.equal(p.prompt, full[n].prompt)
        assert.deepEqual(p.options, full[n].options)
        assert.equal(wire.includes(JSON.stringify(full[n].why).slice(1, -1)), false, `${seed} ${p.id}: the reason went to the browser`)
      })
    }
  })

  test(
    "a question id never names the right answer",
    () => {
      for (let seed = 1; seed <= 50; seed++) {
        const full = buildQuiz(seed)
        publicQuiz(seed).forEach((p, n) => {
          if (p.photo) return // the photo's own file name is the dish either way
          const right = byName.get(full[n].options[full[n].answer])
          if (right) assert.equal(p.id.includes(right.slug), false, `${seed} ${p.id}`)
        })
      }
    }
  )

  test("marking: junk of every kind is wrong, and only what was answered counts", () => {
    const seed = 2026
    const quiz = buildQuiz(seed)
    const right = quiz.map((q) => q.answer)
    const junk: unknown[] = [
      null, undefined, 7, { 0: right[0], length: QUIZ_LENGTH }, right.join(""), right.map(String),
      right.map((n) => n + 0.5), right.map(() => -1), right.map(() => NaN), right.map(() => Infinity),
      right.map((n) => [n]), right.map(() => true), right.map(() => null),
    ]
    junk.forEach((answers, n) => {
      const m = markQuiz(seed, answers)
      assert.equal(m.score, 0, `junk ${n}`)
      assert.equal(m.total, QUIZ_LENGTH, `junk ${n}`)
      assert.equal(m.passed, false, `junk ${n}`)
      assert.ok(m.rows.every((r) => r.chosen === null && !r.ok), `junk ${n}`)
    })

    const half = markQuiz(seed, right.slice(0, 5))
    assert.equal(half.score, 5)
    assert.equal(half.passed, false)
    assert.equal(half.rows[5].chosen, null)
    assert.equal(markQuiz(seed, [...right, 0, 0, 0]).score, QUIZ_LENGTH, "extra answers are ignored")
    const gaps: number[] = []
    gaps[QUIZ_LENGTH - 1] = right[QUIZ_LENGTH - 1]
    assert.equal(markQuiz(seed, gaps).score, 1)

    const justPassed = markQuiz(seed, right.map((a, n) => (n < QUIZ_LENGTH - PASS_SCORE ? -1 : a)))
    assert.equal(justPassed.score, PASS_SCORE)
    assert.equal(justPassed.passed, true)
    const justMissed = markQuiz(seed, right.map((a, n) => (n <= QUIZ_LENGTH - PASS_SCORE ? -1 : a)))
    assert.equal(justMissed.score, PASS_SCORE - 1)
    assert.equal(justMissed.passed, false)

    // The mark lines up with what the browser was shown.
    const picks = publicQuiz(seed).map((p, n) => p.options.indexOf(quiz[n].options[quiz[n].answer]))
    assert.equal(markQuiz(seed, picks).score, QUIZ_LENGTH)
    const wrongPick = (right[0] + 1) % quiz[0].options.length
    const row = markQuiz(seed, [wrongPick, ...right.slice(1)]).rows[0]
    assert.equal(row.ok, false)
    assert.equal(row.chosen, quiz[0].options[wrongPick])
    assert.equal(row.right, quiz[0].options[right[0]])
  })
})

describe("menu guide: gates and migration (read from the source)", () => {
  const read = (...p: string[]) => fs.readFileSync(path.join(process.cwd(), ...p), "utf8")
  /** Where each step first shows in a function body, in the order given. */
  const inOrder = (body: string, steps: string[]) => {
    const at = steps.map((s) => body.indexOf(s))
    assert.ok(at.every((n) => n >= 0), `missing: ${steps.filter((_, n) => at[n] < 0).join(", ")}`)
    assert.deepEqual([...at].sort((a, b) => a - b), at, `out of order: ${steps.join(" > ")}`)
  }

  test("every server action checks the page gate first, and every check comes before the write", () => {
    const bodies = read("src", "lib", "actions", "menu-guide.ts").split(/\nexport async function /).slice(1)
    assert.deepEqual(bodies.map((b) => b.slice(0, b.indexOf("("))), ["submitMenuQuiz", "saveMenuPhoto", "markMenuRead"])
    for (const b of bodies) assert.match(b.split("\n")[1].trim(), /^await assertPage\("\/kitchen\/menu(\/quiz)?"\)$/)
    inOrder(bodies[0], ['assertPage("/kitchen/menu/quiz")', "Number.isInteger(seed)", "markQuiz(", "db.menuQuizAttempt.create("])
    inOrder(bodies[1], ['assertPage("/kitchen/menu")', "personIsManager()", "ITEMS.some(", "isOurCloudinaryUrl(", "db.menuGuidePhoto.upsert("])
    inOrder(bodies[2], ['assertPage("/kitchen/menu")', "getPerson()", "if (!person) return", "cleanGuideKeys(", "db.$executeRawUnsafe("])
    // Saving how far someone read must not re-render the guide under them.
    assert.equal(bodies[2].includes("revalidatePath("), false)
    // Nor marking a quiz: the re-render dealt a new quiz over the score and
    // the ones to learn (seen on a phone-sized run, 26 Dec 2026).
    assert.equal(bodies[0].includes("revalidatePath("), false)
  })

  test("the pages carry their gates, and the quiz page hands the browser the public copy only", () => {
    assert.ok(read("src", "app", "kitchen", "menu", "page.tsx").includes('await requirePage("/kitchen/menu")'))
    const quizPage = read("src", "app", "kitchen", "menu", "quiz", "page.tsx")
    assert.ok(quizPage.includes('await requirePage("/kitchen/menu/quiz")'))
    assert.ok(quizPage.includes("publicQuiz("))
    assert.equal(/buildQuiz|markQuiz|HOUSE_QUESTIONS/.test(quizPage), false)
    assert.equal(/buildQuiz|markQuiz|HOUSE_QUESTIONS/.test(read("src", "components", "kitchen", "MenuQuiz.tsx")), false)
    assert.ok(read("src", "app", "kitchen", "managers", "menu-quiz", "page.tsx").includes('await requireManager("/kitchen/managers/menu-quiz")'))
  })

  test("the migration only adds: two new tables and their indexes", () => {
    const sql = read("prisma", "migrations", "20261214090000_menu_guide", "migration.sql")
      .split("\n")
      .filter((l) => !l.trim().startsWith("--"))
      .join("\n")
    const statements = sql.split(";").map((s) => s.trim()).filter(Boolean)
    for (const s of statements) assert.match(s, /^CREATE (TABLE|INDEX) "menu_(quiz_attempts|guide_photos)/, s.slice(0, 60))
    assert.equal(statements.filter((s) => s.startsWith("CREATE TABLE")).length, 2)
    assert.equal(/\b(DROP|ALTER|DELETE|UPDATE|TRUNCATE|INSERT|RENAME)\b/i.test(sql), false)
  })
})

/**
 * Added by the pre-push test guard on the second pass, 14 Dec 2026. These pin
 * the rules the fix brought in, straight from the dish data where they can be,
 * so they do not depend on which seeds happen to come up.
 */

/** The food an add-on names: the last word before the price, plural or not. */
const foodOf = (offer: string) => offer.replace(/\s*\+?\$.*$/, "").trim().toLowerCase().split(" ").pop()!.replace(/s$/, "")
const hasGluten = (i: MenuItem) => i.contains.includes("GLUTEN") || i.contains.includes("WHEAT")
const GF_ALREADY = "It is already gluten free"
const GF_ASK = "Yes, ask for the gluten free option"
const GF_NO = "No"

describe("menu guide, second pass: the card's words, its tags and the quiz agree", () => {
  test("a dish that does not list a quiz allergen never names it on its own card", () => {
    // Togarashi is the sesame on the Miso Scramble, the everything bagel
    // seasoning is sesame, and Worcestershire is the fish in the BBQ sauce.
    const SAID: Partial<Record<Allergen, RegExp>> = {
      PEANUT: /peanut/i,
      CRUSTACEAN: /shellfish|prawn|crab|lobster/i,
      FISH: /\bfish\b|anchov|salmon|tuna|worcestershire/i,
      SESAME: /sesame|togarashi|everything bagel/i,
      TREE_NUT: /\bnuts?\b|walnut|pistachio|praline|macadamia|almond|hazelnut/i,
    }
    const odd: string[] = []
    for (const i of ITEMS) {
      const card = [i.say, i.sell, i.where ?? "", i.swap ?? "", i.noSwap ?? "", ...(i.know ?? []), ...DIET_KEYS.map((k) => i.can[k].how ?? "")].join(" ")
      for (const a of Object.keys(SAID) as Allergen[]) {
        if (!lists(i, a) && SAID[a]!.test(card)) odd.push(`${i.slug}: the card says "${card.match(SAID[a]!)![0]}" but ${a} is not listed`)
      }
    }
    assert.deepEqual(odd, [])
    assert.ok(bySlug.get("miso-scramble")!.contains.includes("SESAME"), "togarashi")
  })

  test("the four diet answers are the one place a diet change is offered, and the menu tags come from them", () => {
    const odd: string[] = []
    for (const i of ITEMS) {
      assert.deepEqual(i.diet, dietOf(i.can), `${i.slug}: tags are worked out from the four answers`)
      const swaps = `${i.swap ?? ""} ${i.noSwap ?? ""}`
      if (/gluten free|dairy free|vegan|vegetarian/i.test(swaps)) odd.push(`${i.slug}: "${swaps.trim()}" belongs in the diet answers`)
      for (const k of DIET_KEYS) {
        const c = i.can[k]
        if (c.is === "can" && !(c.how && c.how.trim().length > 3)) odd.push(`${i.slug} ${k}: "Can be" with nothing said about what changes`)
        if (c.how !== undefined && !/[.]$/.test(c.how)) odd.push(`${i.slug} ${k}: "${c.how}" should end with a full stop`)
      }
      // Vegan is always vegetarian too, and never lists dairy, egg, fish or shellfish as it comes.
      if (i.can.VE.is === "yes") {
        if (i.can.V.is !== "yes") odd.push(`${i.slug}: vegan but not vegetarian`)
        for (const a of ["MILK", "EGG", "FISH", "CRUSTACEAN"] as Allergen[]) if (i.contains.includes(a)) odd.push(`${i.slug}: vegan with ${a}`)
      }
      if (i.can.VE.is === "can" && i.can.V.is === "no") odd.push(`${i.slug}: can be vegan but never vegetarian`)
    }
    assert.deepEqual(odd, [])
    const avo = bySlug.get("avo-toast")!
    assert.ok(avo.diet.includes("VE") && avo.diet.includes("DF") && !avo.contains.includes("MILK"), "Avo Toast: vegan as it comes (Chloe, 16 Dec 2026)")
    assert.ok(bySlug.get("christmas-sandwich")!.diet.includes("GFO"))
  })

  test("Chloe's answers of 15 and 16 Dec 2026 are what the cards say", () => {
    const is = (slug: string, k: DietKey) => bySlug.get(slug)!.can[k].is
    // Dairy free: the three changes she said yes to, and the one she left.
    assert.equal(is("eggs-your-way", "DF"), "can")
    assert.equal(is("twice-salmon-bagel", "DF"), "can")
    assert.equal(is("lox-bagel", "DF"), "can")
    assert.equal(is("blt", "DF"), "can")
    assert.equal(is("brunch-edit", "DF"), "no")
    // Gluten free: the burger on gluten free bread, and the three she left.
    assert.equal(is("oklahoma-burger", "GF"), "can")
    assert.equal(is("whipped-yoghurt-pear", "GF"), "no")
    assert.equal(is("charcuterie", "GF"), "no")
    assert.equal(is("fish-and-chips", "GF"), "no")
    // Gluten free flour and tamari in the fritters, and the cheesecake.
    assert.equal(is("pea-fritters", "GF"), "yes")
    assert.equal(is("creme-brulee-cheesecake", "GF"), "yes")
    // Steak settled with Jose 23 Dec 2026: no BBQ sauce in the L'entrecôte, no flour in the mustard butter.
    assert.equal(is("steak-frites", "GF"), "yes")
    assert.ok(bySlug.get("steak-frites")!.contains.includes("TREE_NUT"), "walnuts in the L'entrecôte sauce")
    // Not settled, so only with the change: wonton off the salad.
    assert.equal(is("wombok-chicken-salad", "GF"), "can")
    assert.deepEqual([...MENU_TAG_DISPUTED].sort(), ["wombok-chicken-salad"])
    // Vegetarian and vegan.
    assert.equal(is("crumpet-benny", "V"), "can")
    assert.equal(is("chilli-benny", "V"), "can")
    assert.equal(is("og-burrito", "V"), "can")
    assert.equal(is("avo-toast", "VE"), "yes")
    assert.equal(is("acai", "VE"), "can")
    assert.equal(is("tuna-nicoise", "V"), "can")
    assert.match(bySlug.get("tuna-nicoise")!.can.V.how!, /anchovy/i)
    assert.match(bySlug.get("tuna-nicoise")!.can.V.how!, /lemon dressing/i)
    // Swaps: free on the steak, $2 on the burger, halloumi only on the wombok salad, nothing off menu.
    assert.match(bySlug.get("steak-frites")!.swap!, /salad instead of fries, no charge/i)
    assert.match(bySlug.get("oklahoma-burger")!.swap!, /salad instead of fries, \+\$2/i)
    assert.match(bySlug.get("wombok-chicken-salad")!.swap!, /halloumi instead of the chicken/i)
    const rules = SWAP_RULES.join(" ")
    assert.match(rules, /Steak & Frites: salad instead of fries, no charge/)
    assert.match(rules, /Oklahoma Burger: salad instead of fries, \+\$2/)
    assert.match(rules, /Every other plate comes as it is/)
    assert.match(rules, /Not on the menu/)
    assert.equal(/ask the (chef|kitchen)[^.]*\.$/i.test(rules) && !/No need to ask the kitchen/.test(rules), false)
  })

  test("the swap and diet questions agree with the dish cards", () => {
    const rule = (id: string) => {
      const r = RULE_QUESTIONS.find((x) => x.id === id)
      assert.ok(r, `question ${id}`)
      return r!
    }
    assert.equal(new Set(RULE_QUESTIONS.map((r) => r.id)).size, RULE_QUESTIONS.length)
    assert.equal(new Set([...RULE_QUESTIONS, ...HOUSE_QUESTIONS].map((r) => r.prompt)).size, RULE_QUESTIONS.length + HOUSE_QUESTIONS.length)
    for (const r of RULE_QUESTIONS) {
      assert.equal(r.wrong.length, 3, r.id)
      assert.equal(new Set([r.right, ...r.wrong].map((x) => x.trim().toLowerCase())).size, 4, `${r.id}: two answers read the same`)
      assert.ok(r.why.trim().length > 0, r.id)
      // Never the right answer: sending the guest's question to the kitchen.
      assert.equal(/ask the (chef|kitchen)/i.test(r.right), false, r.id)
    }
    const can = (name: string, k: DietKey) => byName.get(name)!.can[k]
    assert.match(rule("steak-salad").right, /no charge/i)
    assert.match(rule("burger-salad").right, /\$2/)
    assert.equal(byName.get("Old Bay Prawn Roll")!.noSwap !== undefined, true)
    assert.match(rule("wombok-swap").right, /halloumi/i)
    assert.equal(can("Crumpet Benny", "V").is, "can")
    assert.equal(rule("vegan-dish").right, "Avo Toast")
    assert.equal(can("Avo Toast", "VE").is, "yes")
    for (const w of rule("vegan-dish").wrong) assert.equal(can(w, "VE").is, "no", w)
    assert.equal(can("Acai", "VE").is, "can")
    assert.match(can("Acai", "VE").how!, /meringue/i)
    assert.equal(can("Lox Bagel", "DF").is, "can")
    assert.match(can("Lox Bagel", "DF").how!, /cream cheese/i)
    assert.equal(can("Eggs Your Way", "DF").is, "can")
    assert.match(can("Eggs Your Way", "DF").how!, /butter/i)
    assert.equal(can("Fish & Chips", "GF").is, "no")
    assert.equal(can("Grilled Barramundi", "GF").is, "can")
    assert.equal(can("Pea Fritters", "GF").is, "yes")
    assert.equal(can("Oklahoma Burger", "GF").is, "can")
    assert.equal(can("Aegean Tuna Niçoise", "V").is, "can")
  })

  test("the diet question follows the card, with three answers and a reason", () => {
    const pairs = new Set(dietPairs().map((p) => `${p.key}:${p.item.slug}`))
    assert.ok(pairs.size >= 30)
    const seen = new Set<string>()
    let questions = 0
    eachQuestion("diet", (q, [key, slug], seed) => {
      questions++
      const k = key as DietKey
      const i = bySlug.get(slug)!
      assert.ok(pairs.has(`${key}:${slug}`), `${seed} ${q.id}`)
      assert.notEqual(i.section, "Kids", slug)
      assert.notEqual(k, "GF", "gluten free has its own question")
      assert.equal(k === "V" && V_AS_PRINTED.includes(slug), false, slug)
      assert.deepEqual(q.options, dietOptions(k))
      assert.equal(q.answer, { yes: 0, can: 1, no: 2 }[i.can[k].is], `${seed} ${q.id}`)
      assert.ok(q.why.trim().length > 0, q.id)
      if (i.can[k].is === "can") assert.equal(q.why, i.can[k].how)
      seen.add(`${key}:${slug}`)
    })
    assert.equal(questions, SEEDS, "one diet question in every quiz")
    assert.ok(seen.size >= 25, "the diet question got around the menu")
  })

  test("the gluten free question follows the menu tag, and is asked of exactly the dishes where tag and card agree", () => {
    const expected = new Map<string, string>()
    for (const i of ITEMS) {
      if (MENU_TAG_DISPUTED.includes(i.slug) || i.section === "Kids") continue
      if (i.can.GF.is === "yes") {
        if (!hasGluten(i)) expected.set(i.slug, GF_ALREADY)
      } else if (hasGluten(i)) {
        expected.set(i.slug, i.can.GF.is === "can" ? GF_ASK : GF_NO)
      }
    }
    const asked = new Map<string, string>()
    let questions = 0
    eachQuestion("gf", (q, [slug]) => {
      questions++
      assert.deepEqual(q.options, [GF_ALREADY, GF_ASK, GF_NO])
      asked.set(slug, q.options[q.answer])
    })
    assert.equal(questions, SEEDS, "one gluten free question in every quiz")
    assert.deepEqual([...asked].sort(), [...expected].sort())
    // The ones a guest will ask about.
    assert.equal(asked.get("pressed-tuna"), GF_ALREADY)
    assert.equal(asked.get("christmas-sandwich"), GF_ASK)
    assert.equal(asked.get("chicken-sandwich"), GF_ASK)
    assert.equal(asked.get("fish-and-chips"), GF_NO)
    assert.equal(asked.get("crab-linguine"), GF_NO)
    assert.equal(asked.get("pea-fritters"), GF_ALREADY)
    assert.equal(asked.get("creme-brulee-cheesecake"), GF_ALREADY)
    assert.equal(asked.get("oklahoma-burger"), GF_ASK)
    assert.equal(asked.get("acai"), GF_NO)
    assert.equal(asked.get("whipped-yoghurt-pear"), GF_NO)
    // A disputed menu tag or a kids board is not asked.
    for (const slug of [...MENU_TAG_DISPUTED, "kids-lunch-board"]) {
      assert.ok(bySlug.has(slug), slug)
      assert.equal(asked.has(slug), false, slug)
    }
  })

  test("the gluten free question gives a reason about gluten", () => {
    const odd = new Set<string>()
    eachQuestion("gf", (q, [slug]) => {
      if (q.options[q.answer] === GF_NO && !/gluten/i.test(q.why)) odd.add(`${slug}: "${q.why}"`)
      if (/dairy free/i.test(q.why) && !/gluten/i.test(q.why)) odd.add(`${slug}: "${q.why}"`)
    })
    assert.deepEqual([...odd], [])
  })

  test("the add-on question never marks wrong a food that is already on the plate", () => {
    const odd = new Set<string>()
    let asked = 0
    eachQuestion("add", (q, [slug]) => {
      asked++
      const i = bySlug.get(slug)!
      const plate = `${i.say} ${i.swap ?? ""}`.toLowerCase()
      q.options.forEach((o, n) => {
        if (n !== q.answer && plate.includes(foodOf(o))) odd.add(`${i.name}: "${o}" is marked wrong, the dish has it`)
      })
      assert.equal(q.options.length, 4, `${slug}: four answers`)
    })
    assert.equal(asked, SEEDS * 2, "two add-on questions in every quiz")
    assert.deepEqual([...odd].sort(), [])
  })

  test("the add-on question: the dish's one upsell is the answer, four different foods, none of the wrong ones on its card", () => {
    const text = (i: MenuItem) => `${i.upsell!.name} ${i.upsell!.price}`
    const all = [...new Set(ITEMS.filter((i) => i.upsell).map(text).map(foodOf))]
    for (const i of ITEMS) {
      if (!i.upsell) continue
      const mine = new Set([text(i), ...i.add].map(foodOf))
      assert.ok(all.filter((f) => !mine.has(f)).length >= 3, `${i.slug}: fewer than three other foods, the question would come up short`)
    }
    let asked = 0
    eachQuestion("add", (q, [slug], seed) => {
      const i = bySlug.get(slug)!
      asked++
      assert.equal(q.prompt, `What do you offer to add to the ${i.name}?`)
      assert.equal(q.options[q.answer], text(i), `${seed} ${q.id}`)
      assert.equal(new Set(q.options.map(foodOf)).size, 4, `${seed} ${q.id}: the same food twice in ${q.options.join(" | ")}`)
      const mine = new Set([text(i), ...i.add].map(foodOf))
      q.options.forEach((o, n) => {
        if (n !== q.answer) assert.equal(mine.has(foodOf(o)), false, `${seed} ${i.name}: "${o}" is marked wrong, the card offers ${[text(i), ...i.add].join(", ")}`)
      })
    })
    assert.ok(asked > 0)
  })

  test("the browser gets q1 to q12 and no built id, the quiz screen never reads an id, and marking goes by position", () => {
    const plain = Array.from({ length: QUIZ_LENGTH }, (_, n) => `q${n + 1}`)
    for (let seed = 1; seed <= 200; seed++) {
      const full = buildQuiz(seed)
      const sent = publicQuiz(seed)
      assert.deepEqual(sent.map((p) => p.id), plain, `seed ${seed}`)
      const wire = JSON.stringify(sent)
      for (const q of full) assert.equal(wire.includes(JSON.stringify(q.id)), false, `${seed}: ${q.id} went to the browser`)
      assert.equal(/"(house|from|add|wine|gf|allergen|photo):/.test(wire), false, `seed ${seed}`)
      // Answer from what the browser was shown, in the order it was shown.
      const picks = sent.map((p, n) => p.options.indexOf(full[n].options[full[n].answer]))
      const marked = markQuiz(seed, picks)
      assert.equal(marked.score, QUIZ_LENGTH, `seed ${seed}`)
      assert.equal(marked.total, QUIZ_LENGTH)
      marked.rows.forEach((r, n) => assert.equal(r.prompt, sent[n].prompt))
    }
    const screen = fs.readFileSync(path.join(process.cwd(), "src", "components", "kitchen", "MenuQuiz.tsx"), "utf8")
    assert.equal(/\.id\b/.test(screen), false, "the quiz screen keys on the option and the prompt, not the id")
  })
})

/**
 * Added by the pre-push test guard on the third pass, 14 Dec 2026: the plate
 * rule for add-on answers, checked from the dish data for every add-on name,
 * and the plainer allergy wording.
 */
describe("menu guide, third pass: the plate rule and the allergy wording", () => {
  /** A food already in the dish or its swap line, by the start of a word. */
  const onThePlate = (i: MenuItem, offer: string) => new RegExp(`\\b${foodOf(offer)}`, "i").test([i.say, i.swap ?? "", ...DIET_KEYS.map((k) => i.can[k].how ?? "")].join(" "))

  test("every add-on names a plain food word, and every dish keeps three foods to offer as wrong answers", () => {
    const offers = [...new Set(ITEMS.flatMap((i) => i.add))]
    assert.ok(offers.length >= 20)
    // A blank or odd word would match every dish and take the add-on out of the quiz.
    for (const o of offers) assert.match(foodOf(o), /^[a-z]{3,}$/, `${o}: the quiz reads its food as "${foodOf(o)}"`)
    for (const i of ITEMS) {
      if (i.add.length === 0) continue
      const mine = new Set(i.add.map(foodOf))
      const left = new Set(offers.filter((o) => !mine.has(foodOf(o)) && !onThePlate(i, o)).map(foodOf))
      assert.ok(left.size >= 3, `${i.slug}: only ${left.size} foods left to offer as wrong answers`)
    }
    // The rule knows a plate when it sees one, and leaves the rest alone.
    const benny = bySlug.get("crumpet-benny")!
    assert.equal(onThePlate(benny, "Smoked salmon $9.50"), true)
    assert.equal(onThePlate(benny, "Double-smoked bacon $7"), true)
    assert.equal(onThePlate(benny, "Burrata $10"), false)
    assert.equal(onThePlate(bySlug.get("tuna-nicoise")!, "Grilled halloumi $8"), true, "the halloumi is in the swap line")
    assert.equal(onThePlate(bySlug.get("crab-linguine")!, "Fries $10"), false)
  })

  test("a choice that comes with the dish is never shown as a wrong add-on, and the allergy question asks which dish has it", () => {
    const shown = new Map<string, Set<string>>()
    eachQuestion("add", (q, [slug], seed) => {
      const i = bySlug.get(slug)!
      q.options.forEach((o, n) => {
        if (n !== q.answer) assert.equal(onThePlate(i, o), false, `${seed} ${i.name}: "${o}" is marked wrong, the dish has it`)
      })
      if (!shown.has(slug)) shown.set(slug, new Set())
      for (const o of q.options) shown.get(slug)!.add(o)
    })
    const never: [string, string[]][] = [
      ["crumpet-benny", ["Smoked salmon $9.50", "Hot smoked salmon +$3", "Double-smoked bacon $7", "Double bacon $7"]],
      ["chilli-benny", ["Smoked salmon $9.50", "Double-smoked bacon $7"]],
      ["brunch-edit", ["Prosciutto $9", "House potato hash $7.50"]],
      ["steak-frites", ["Fries $10", "Side fries $5"]],
    ]
    for (const [slug, offers] of never) {
      assert.ok(shown.has(slug), `${slug} came up`)
      assert.ok(shown.get(slug)!.size > 4, `${slug}: still has a spread of wrong answers`)
      for (const o of offers) {
        assert.ok(ITEMS.some((i) => i.add.includes(o)), `${o} is still an add-on somewhere`)
        assert.equal(shown.get(slug)!.has(o), false, `${slug}: ${o}`)
      }
    }
    eachQuestion("allergen", (q, _rest, seed) => {
      assert.match(q.prompt, /^A guest is allergic to [a-z ]+\. Which dish has it\?$/, `seed ${seed}`)
    })
    // The pear's only "cannot" line is about dairy, so the reason comes from where its gluten is.
    let pear = ""
    eachQuestion("gf", (q, [slug]) => {
      if (slug === "whipped-yoghurt-pear") pear = q.why
    })
    assert.match(pear, /gluten/i)
    assert.match(pear, /granola/i)
    assert.equal(/dairy/i.test(pear), false, pear)
  })
})

/**
 * Added by the pre-push test guard, 16 Dec 2026: the four diet answers. A
 * Yes never sits on a card whose own words name the thing, a Can be takes
 * out every part the card says carries it, and each hand-written question
 * gives the card's own answer. Read from the dish data, not from seeds.
 */
describe("menu guide, fourth pass: the diet answers and the card's own words agree", () => {
  const sentences = (s?: string) => (s ?? "").split(/(?<=\.)\s+/).filter(Boolean)
  /** Which of these words a line names, as whole words. */
  const named = (text: string, words: string[]) => words.filter((w) => new RegExp(`\\b${w}\\b`, "i").test(text))
  const says = (text: string, word: string) => named(text, [word]).length > 0
  /** The sentences of "where" that put a thing in the dish. "No gluten." is not one. */
  const carries = (i: MenuItem, what: RegExp) => sentences(i.where).filter((s) => what.test(s) && !/^No\b/.test(s))
  const MEAT = ["bacon", "prosciutto", "salami", "finocchiona", "chicken", "sirloin", "steak", "patty", "tuna", "salmon", "prawns?", "crab", "gurnard", "barramundi", "anchovy"]
  const DAIRY = ["cream cheese", "butter", "buttermilk", "cream", "cheese", "cheddar", "parmesan", "halloumi", "burrata", "yoghurt", "mascarpone", "hollandaise", "ricotta", "custard", "milk", "brioche", "crème fraîche"]
  const DAIRY_PARTS = [...DAIRY, "jam", "hash", "bun", "crumbing", "cookie", "curd", "filling", "pancakes"]
  const BREAD = ["sourdough", "bagel", "bun", "brioche", "crumpet", "bread", "toast"]
  const GLUTEN_PARTS = [...BREAD, "roti", "tortilla", "wonton", "tempura", "batter", "crumb", "crumbed", "pasta", "linguine", "granola", "biscuit", "cookie", "pancakes", "soy sauce", "BBQ sauce"]
  const EGG = ["eggs?", "meringue", "mayo", "hollandaise", "custard", "honey"]
  const EGG_PARTS = ["meringue", "mayo", "hollandaise", "custard", "pasta", "bun", "cookie", "filling", "fritter"]

  test("a Yes is never on a card whose own words name the thing", () => {
    const odd: string[] = []
    for (const i of ITEMS) {
      if (i.can.GF.is === "yes") {
        if (lists(i, "GLUTEN") || lists(i, "WHEAT")) odd.push(`${i.slug}: gluten free, with gluten on the allergy line`)
        for (const w of named(i.say, GLUTEN_PARTS)) odd.push(`${i.slug}: gluten free, the dish has ${w}`)
        for (const s of carries(i, /gluten|flour|every allergen/i)) odd.push(`${i.slug}: gluten free, but "${s}"`)
      }
      if (i.can.DF.is === "yes") {
        if (i.contains.includes("MILK")) odd.push(`${i.slug}: dairy free, with dairy on the allergy line`)
        for (const w of named(i.say, DAIRY)) odd.push(`${i.slug}: dairy free, the dish has ${w}`)
        for (const s of carries(i, /dairy|every allergen/i)) odd.push(`${i.slug}: dairy free, but "${s}"`)
        // Dairy that only comes with a choice (halloumi on the two salads): the answer says so.
        for (const o of i.optional ?? []) {
          if (o.allergen === "MILK" && !says(i.can.DF.how ?? "", o.when.split(" ").pop()!)) odd.push(`${i.slug}: dairy free, but not ${o.when}, and the answer does not say so`)
        }
      }
      if (i.can.V.is === "yes" && !V_AS_PRINTED.includes(i.slug)) {
        for (const a of ["FISH", "CRUSTACEAN"] as Allergen[]) if (i.contains.includes(a)) odd.push(`${i.slug}: vegetarian, with ${a} on the allergy line`)
        for (const w of named(i.say, [...MEAT, "fish"])) odd.push(`${i.slug}: vegetarian, the dish has ${w}`)
      }
      if (i.can.VE.is === "yes") {
        if (i.can.DF.is !== "yes") odd.push(`${i.slug}: vegan but not dairy free`)
        for (const w of named(i.say, [...MEAT, "fish", ...DAIRY, ...EGG])) odd.push(`${i.slug}: vegan, the dish has ${w}`)
        for (const s of carries(i, /dairy|egg|every allergen/i)) odd.push(`${i.slug}: vegan, but "${s}"`)
      }
    }
    assert.deepEqual(odd, [])
    // The rule sees a slip when there is one.
    assert.deepEqual(named("Smoked salmon on our own bagel with herbed cream cheese", DAIRY), ["cream cheese", "cream", "cheese"])
    assert.deepEqual(named("Avo on grain sourdough with spicy caramelised peanuts", [...MEAT, ...DAIRY, ...EGG]), [])
    assert.equal(carries(bySlug.get("pea-fritters")!, /gluten/i).length, 0, "No gluten. is not a carrier")
    assert.equal(carries(bySlug.get("blt")!, /dairy/i).length, 1)
  })

  test("a Can be takes out every part the card says carries it", () => {
    const odd: string[] = []
    for (const i of ITEMS) {
      const gf = i.can.GF
      if (gf.is === "can") {
        const said = carries(i, /gluten|flour|every allergen/i)
        if (said.length === 0) odd.push(`${i.slug}: can be gluten free, but the card does not say where the gluten is`)
        for (const s of said) {
          const parts = named(s, GLUTEN_PARTS)
          if (parts.length === 0) odd.push(`${i.slug}: "${s}" names no part this test knows, add it to the list`)
          for (const p of parts) {
            const byBread = BREAD.includes(p) && /gluten free bread/i.test(gf.how!)
            if (!byBread && !says(gf.how!, p)) odd.push(`${i.slug}: gluten is in the ${p}, but the change is "${gf.how}"`)
          }
        }
      }
      const df = i.can.DF
      if (df.is === "can") {
        const said = carries(i, /dairy|every allergen/i)
        if (said.length === 0) odd.push(`${i.slug}: can be dairy free, but the card does not say where the dairy is`)
        for (const s of said) {
          const parts = named(s, DAIRY_PARTS)
          if (parts.length === 0) odd.push(`${i.slug}: "${s}" names no part this test knows, add it to the list`)
          for (const p of parts) if (!says(df.how!, p)) odd.push(`${i.slug}: dairy is in the ${p}, but the change is "${df.how}"`)
        }
      }
      const ve = i.can.VE
      if (ve.is === "can") {
        for (const a of ["MILK", "CRUSTACEAN"] as Allergen[]) if (i.contains.includes(a)) odd.push(`${i.slug}: can be vegan, with ${a} on the allergy line`)
        // Fish can come off (Chloe, 26 Dec 2026, the Niçoise), but only when
        // the change names every part the card says is fish, the same rule
        // as vegetarian below.
        if (i.contains.includes("FISH")) {
          const parts = carries(i, /\bfish\b/i).flatMap((s) => named(s, MEAT))
          if (parts.length === 0) odd.push(`${i.slug}: can be vegan, but the card does not say where the fish is`)
          for (const p of parts) if (!says(ve.how!, p)) odd.push(`${i.slug}: fish is the ${p}, but the vegan change is "${ve.how}"`)
        }
        if (i.contains.includes("EGG")) {
          const parts = carries(i, /\begg\b/i).flatMap((s) => named(s, EGG_PARTS))
          if (parts.length === 0) odd.push(`${i.slug}: can be vegan, but the card does not say where the egg is`)
          for (const p of parts) if (!says(ve.how!, p)) odd.push(`${i.slug}: egg is in the ${p}, but the change is "${ve.how}"`)
        }
      }
      const v = i.can.V
      if (v.is === "can") {
        const how = v.how!
        if (/^Pick the /.test(how)) {
          // A choice the dish already comes with: it is one of the picks, and not meat or fish.
          const pick = how.replace(/^Pick the /, "").replace(/\.$/, "")
          if (!(i.swap ?? "").toLowerCase().includes(pick.toLowerCase())) odd.push(`${i.slug}: "${how}" is not one of the picks in "${i.swap}"`)
          if (named(pick, [...MEAT, "fish"]).length > 0) odd.push(`${i.slug}: "${how}" is not vegetarian`)
        } else {
          for (const w of named(i.say, MEAT)) if (!says(how, w)) odd.push(`${i.slug}: ${w} is in the dish, but the vegetarian change is "${how}"`)
        }
        if (i.contains.includes("CRUSTACEAN")) odd.push(`${i.slug}: can be vegetarian, with shellfish on the allergy line`)
        if (i.contains.includes("FISH")) {
          for (const p of carries(i, /\bfish\b/i).flatMap((s) => named(s, MEAT))) if (!says(how, p)) odd.push(`${i.slug}: fish is the ${p}, but the vegetarian change is "${how}"`)
        }
      }
      // Halloumi brought in by any answer or swap is dairy the card has to list.
      const brought = [...DIET_KEYS.map((k) => (i.can[k].is === "can" ? i.can[k].how ?? "" : "")), i.swap ?? ""].join(" ")
      if (says(brought, "halloumi") && !lists(i, "MILK")) odd.push(`${i.slug}: halloumi comes in, but dairy is not on the allergy line`)
    }
    assert.deepEqual(odd, [])
    // The ones a slip would hurt most, by name.
    const how = (slug: string, k: DietKey) => bySlug.get(slug)!.can[k].how ?? ""
    assert.match(how("maple-bacon-bagel", "GF"), /Gluten free bread instead of the bagel/)
    assert.match(how("blt", "DF"), /No butter and no bacon jam/)
    assert.match(how("wombok-chicken-salad", "GF"), /No crispy wonton/)
    assert.match(how("grilled-barramundi", "GF"), /Without the roti/)
    assert.match(how("acai", "VE"), /No meringue/)
    // Chloe, 26 Dec 2026: two more salads can be vegan.
    assert.equal(how("tuna-nicoise", "VE"), "Avo instead of the tuna, $3 less, and the lemon dressing instead of the anchovy one.")
    assert.match(how("tuna-nicoise", "V"), /^Avo instead of the tuna, \$3 less, and the lemon dressing instead of the anchovy one\. Or halloumi instead of the tuna/)
    assert.match(how("wombok-chicken-salad", "VE"), /^No chicken and no crispy wonton\. Suggest avo as a paid side\.$/)
  })

  test("a dish left vegetarian as printed still tells staff about the fish", () => {
    assert.ok(V_AS_PRINTED.length > 0)
    for (const slug of V_AS_PRINTED) {
      const i = bySlug.get(slug)
      assert.ok(i, slug)
      assert.equal(i!.can.V.is, "yes", slug)
      assert.equal(i!.can.VE.is, "no", slug)
      assert.ok(i!.contains.includes("FISH"), `${slug}: fish stays on the allergy line`)
      assert.match(i!.where ?? "", /fish sauce/i, slug)
      assert.ok((i!.know ?? []).some((k) => /fish sauce/i.test(k) && /fish allergy/i.test(k)), `${slug}: the card tells staff to say so`)
    }
    assert.match(HOUSE_QUESTIONS.find((h) => h.id === "roti-fish")!.right, /fish sauce/i)
    assert.equal(dietPairs().some((p) => p.key === "V" && V_AS_PRINTED.includes(p.item.slug)), false)
    // Nothing else is vegetarian or vegan as it comes with fish in it. A
    // Can be vegan may list fish only when the change takes every fish part
    // out (checked in "a Can be takes out every part"), never shellfish.
    for (const i of ITEMS) {
      if (V_AS_PRINTED.includes(i.slug)) continue
      if (i.can.V.is === "yes" || i.can.VE.is === "yes") assert.equal(lists(i, "FISH") || lists(i, "CRUSTACEAN"), false, i.slug)
      if (i.can.VE.is === "can") assert.equal(lists(i, "CRUSTACEAN"), false, i.slug)
    }
  })

  test("the diet question asks every Yes and Can be, and a dairy free No only where the card gives the reason", () => {
    const base = bySlug.get("eggs-your-way")!
    const N = { is: "no" as const }
    const Y = { is: "yes" as const }
    const dish = (slug: string, can: MenuItem["can"], section: MenuItem["section"] = "Brunch"): MenuItem => ({ ...base, slug, name: slug, section, can, diet: dietOf(can) })
    const pairs = dietPairs([
      dish("all-no", { V: N, VE: N, GF: N, DF: N }),
      dish("no-with-reasons", { V: N, VE: { is: "no", how: "Eggs." }, GF: { is: "no", how: "The toast." }, DF: { is: "no", how: "The butter." } }),
      dish("kids-board", { V: Y, VE: N, GF: Y, DF: Y }, "Kids"),
      dish(V_AS_PRINTED[0], { V: Y, VE: N, GF: N, DF: { is: "can", how: "No butter." } }),
      dish("all-yes", { V: Y, VE: Y, GF: Y, DF: Y }),
    ]).map((p) => `${p.item.slug}:${p.key}`)
    assert.deepEqual(pairs, ["no-with-reasons:DF", `${V_AS_PRINTED[0]}:DF`, "all-yes:V", "all-yes:VE", "all-yes:DF"])
    assert.deepEqual(dietPairs([]), [])
    assert.deepEqual(dietOf({ V: N, VE: N, GF: N, DF: N }), [])
    assert.deepEqual(dietOf({ V: Y, VE: Y, GF: Y, DF: Y }), ["V", "VE", "GF", "DF"])
    assert.deepEqual(dietOf({ V: { is: "can", how: "No bacon." }, VE: N, GF: { is: "can", how: "Gluten free bread." }, DF: { is: "can", how: "No butter." } }), ["VO", "GFO", "DFO"])
  })

  test("every diet pair comes up in the quiz, and its right answer never calls a listed allergen absent", () => {
    const pairs = dietPairs()
    const asked = new Map<string, Question>()
    eachQuestion("diet", (q, [key, slug]) => asked.set(`${key}:${slug}`, q))
    assert.equal(asked.size, pairs.length, "the seeds reach every dish and diet pair")
    for (const { item, key } of pairs) {
      const q = asked.get(`${key}:${item.slug}`)!
      const right = q.options[q.answer]
      const c = item.can[key]
      if (right === dietOptions(key)[0]) {
        assert.equal(c.is, "yes", q.id)
        const never: Allergen[] = key === "DF" ? ["MILK"] : key === "V" ? ["FISH", "CRUSTACEAN"] : ["MILK", "EGG", "FISH", "CRUSTACEAN"]
        for (const a of never) assert.equal(item.contains.includes(a), false, `${q.id}: the quiz says already, the card lists ${a}`)
      } else if (right === "Yes, with a change") {
        assert.equal(c.is, "can", q.id)
        assert.equal(q.why, c.how, q.id)
      } else {
        assert.equal(right, "No", q.id)
        assert.equal(key, "DF", `${q.id}: only a dairy free No is asked`)
        assert.equal(q.why, `No dairy free version. ${c.how}`, q.id)
      }
    }
  })

  test("each swap and diet question gives the card's own answer", () => {
    const rule = (id: string) => {
      const r = RULE_QUESTIONS.find((x) => x.id === id)
      assert.ok(r, `question ${id}`)
      return r!
    }
    const dish = (slug: string) => {
      const i = bySlug.get(slug)
      assert.ok(i, `dish ${slug}`)
      return i!
    }
    const plain = (s?: string) => (s ?? "").replace(/\.$/, "")
    // Sides: free on the steak, $2 on the burger, and each is the other's wrong answer.
    assert.equal(rule("steak-salad").right, "Yes, no charge")
    assert.ok(rule("steak-salad").wrong.includes("Yes, for $2 more"))
    assert.equal(rule("burger-salad").right, "Yes, for $2 more")
    assert.ok(rule("burger-salad").wrong.includes("Yes, no charge"))
    // No other card swaps the fries, crisps or salad on the plate.
    for (const i of ITEMS) {
      if (i.slug === "steak-frites" || i.slug === "oklahoma-burger") continue
      assert.equal(/instead of (the )?(fries|crisps|salad)/i.test(i.swap ?? ""), false, `${i.slug}: "${i.swap}"`)
    }
    assert.equal(dish("prawn-roll").noSwap, "No fries instead of the crisps. Add fries as a side.")
    assert.equal(rule("prawn-fries").right, "No swap, but they can add fries as a side")
    assert.match(dish("wombok-chicken-salad").swap!, /^Halloumi instead of the chicken\./)
    assert.equal(rule("wombok-swap").right, "Grilled halloumi instead")
    for (const w of rule("wombok-swap").wrong) assert.equal(/halloumi/i.test(w), false, w)
    // Diets: the right answer is the card's change, word for word where it can be.
    assert.equal(`${rule("benny-veg").right}.`, dish("crumpet-benny").can.V.how)
    assert.equal(dish("chilli-benny").can.V.how, dish("crumpet-benny").can.V.how)
    assert.deepEqual(ITEMS.filter((i) => i.can.VE.is === "yes").map((i) => i.name), [rule("vegan-dish").right], "one dish is vegan as it comes")
    assert.equal(rule("acai-vegan").right, "Yes, without the meringue")
    assert.equal(dish("acai").can.VE.how, "No meringue.")
    assert.ok(rule("acai-vegan").wrong.includes("Yes, as it comes"))
    assert.equal(rule("lox-df").right, "Yes, without the cream cheese")
    assert.match(dish("lox-bagel").can.DF.how!, /^No herb cream cheese\.$/)
    assert.ok(rule("lox-df").wrong.includes("Yes, as it comes"))
    assert.equal(rule("eggs-df").right, plain(dish("eggs-your-way").can.DF.how))
    assert.equal(rule("fritters-gf").right, "Yes, as they come")
    assert.equal(lists(dish("pea-fritters"), "GLUTEN") || lists(dish("pea-fritters"), "WHEAT"), false)
    assert.equal(rule("burger-gf").right.toLowerCase(), `yes, on ${plain(dish("oklahoma-burger").can.GF.how).toLowerCase()}`)
    assert.equal(rule("fish-grilled").right, "Sorry, no. Offer the Grilled Barramundi without the roti")
    assert.match(dish("fish-and-chips").can.GF.how!, /We don't grill it instead/)
    assert.equal(dish("grilled-barramundi").can.GF.how, "Without the roti.")
    assert.match(rule("nicoise-veg").right, /^The dressing has anchovy\. We can do lemon dressing instead$/)
    assert.match(dish("tuna-nicoise").where!, /anchovy in the dressing/)
    // A question about a No never has Yes as its right answer.
    for (const id of ["prawn-fries", "off-menu", "fish-grilled", "card-no"]) assert.equal(/^yes/i.test(rule(id).right), false, id)
  })

  test("every quiz has the same make-up, whatever the seed", () => {
    const want = { rule: 2, house: 2, from: 1, add: 2, wine: 1, gf: 1, diet: 1, allergen: 1, photo: 1 }
    const seeds = [...Array.from({ length: SEEDS }, (_, n) => n), 0x7fffffff, 0x80000000, 0xffffffff, -1, 1.5, NaN, Infinity]
    for (const seed of seeds) {
      const got: Record<string, number> = {}
      for (const q of buildQuiz(seed)) {
        const kind = q.id.split(":")[0]
        got[kind] = (got[kind] ?? 0) + 1
        assert.equal(q.options.filter((o) => o === q.options[q.answer]).length, 1, `${seed} ${q.id}: one right answer`)
      }
      assert.deepEqual(got, want, `seed ${seed}`)
    }
  })

  test("a Can be vegan takes off every meat, fish, dairy and egg the dish's own words name (test guard)", () => {
    const slips = (i: MenuItem) => {
      const how = i.can.VE.how ?? ""
      return named(i.say, [...MEAT, "fish", ...DAIRY, ...EGG]).filter((w) => !says(how, w)).map((w) => `${i.slug}: ${w} is in the dish, but the vegan change is "${how}"`)
    }
    assert.deepEqual(ITEMS.filter((i) => i.can.VE.is === "can").flatMap(slips), [])
    // The rule sees a slip when there is one: a made-up change that leaves the chicken on.
    const wombok = bySlug.get("wombok-chicken-salad")!
    assert.deepEqual(slips({ ...wombok, can: { ...wombok.can, VE: { is: "can", how: "No crispy wonton." } } }), [
      'wombok-chicken-salad: chicken is in the dish, but the vegan change is "No crispy wonton."',
    ])
    const nicoise = bySlug.get("tuna-nicoise")!
    assert.equal(slips({ ...nicoise, can: { ...nicoise.can, VE: { is: "can", how: "No tuna." } } }).length, 1, "the anchovy dressing")
  })

  test("the gluten free question is not asked where the answer and the allergy line disagree", () => {
    const base = bySlug.get("eggs-your-way")!
    const dish = (slug: string, GF: MenuItem["can"]["GF"], contains: Allergen[]): MenuItem => {
      const can = { ...base.can, GF }
      return { ...base, slug, name: slug, contains, can, diet: dietOf(can) }
    }
    const menu = [
      dish("yes-with-gluten", { is: "yes" }, ["GLUTEN", "WHEAT", "EGG"]),
      dish("can-without-gluten", { is: "can", how: "Gluten free bread." }, ["EGG"]),
      dish("no-without-gluten", { is: "no" }, ["EGG"]),
      dish("no-with-wheat", { is: "no" }, ["WHEAT", "EGG"]),
    ]
    for (let seed = 1; seed <= 40; seed++) {
      const gf = buildQuiz(seed, menu).filter((q) => q.id.startsWith("gf:"))
      assert.equal(gf.length, 1, `seed ${seed}`)
      assert.equal(gf[0].id, "gf:no-with-wheat")
      assert.equal(gf[0].options[gf[0].answer], GF_NO)
      assert.equal(gf[0].why, "No gluten free version. It has gluten.")
    }
  })
})

describe("menu guide: Know these first cards and the diet rules (Chloe, 26 Dec 2026)", () => {
  const bySlug = new Map(ITEMS.map((i) => [i.slug, i]))
  const backs = FACT_CARDS.map((c) => c.back).join(" ")

  test("one card per fact, each key once, every photo dish a real dish", () => {
    assert.equal(new Set(FACT_CARDS.map((c) => c.key)).size, FACT_CARDS.length)
    for (const c of FACT_CARDS) {
      assert.ok(c.front.trim() && c.back.trim(), c.key)
      if (c.dish) assert.ok(bySlug.has(c.dish), `${c.key}: ${c.dish}`)
    }
    assert.deepEqual(HOUSE_FACTS, FACT_CARDS.map(factLine))
    assert.equal(factLine(FACT_CARDS.find((c) => c.key === "prawns")!), "King prawns: Mooloolaba, Queensland.")
    assert.equal(factLine(FACT_CARDS.find((c) => c.key === "allergy")!).startsWith("Allergy? The card"), true)
  })

  test("allergy and coeliac are never behind a tap; everything else is", () => {
    assert.deepEqual(FACT_CARDS.filter((c) => c.open).map((c) => c.key), ["allergy", "coeliac"])
    assert.match(FACT_CARDS.find((c) => c.key === "coeliac")!.back, /cannot promise no traces/)
    assert.match(FACT_CARDS.find((c) => c.key === "allergy")!.back, /put the allergy on the order/)
  })

  test("no fact was lost when the list became cards", () => {
    for (const f of [
      "Pixel Artisanal Bakers", "baked fresh every morning", "Our own bakery", "Parallel Roasters", "Tarte House Blend", "Free range",
      "Mooloolaba, Queensland", "Coral Coast", "Queensland, wild caught", "New Zealand", "Norway", "Sunny Queen",
      "Sauces, pickles, hash, dressings", "GFO means we can make it gluten free", "DFO dairy free",
      "VO vegetarian", "Opens at 10am", "Happy hour 2 to 3pm, cocktails $15", "Monday to Friday 2 to 3pm", "Weekends 3 to 4pm is snacks only",
      "Desserts until sold out", "5% surcharge", "gluten, nuts, sesame, fish and shellfish",
    ]) assert.ok(backs.includes(f), f)
  })

  test("the where-from cards agree with the dish cards and the quiz", () => {
    const from = (slug: string) => fromText(bySlug.get(slug)!)
    assert.match(from("prawn-roll"), /King prawns: Mooloolaba, Queensland/)
    assert.match(from("grilled-barramundi"), /Barramundi: Coral Coast/)
    assert.match(from("crab-linguine"), /Spanner crab: Queensland, wild caught/)
    assert.match(from("pressed-tuna"), /Yellowfin tuna: Mooloolaba, Queensland/)
    assert.match(from("fish-and-chips"), /Gurnard: New Zealand/)
    assert.match(from("twice-salmon-bagel"), /Sustainable smoked salmon: Norway/)
    assert.match(from("sourdough-hot-honey"), /Sourdough: Pixel Artisanal Bakers/)
    // Each where-from card reads the same entry its dish does.
    for (const c of FACT_CARDS.filter((x) => x.kind === "from" && x.dish && ["sourdough", "prawns", "barramundi", "crab", "tuna", "gurnard", "salmon"].includes(x.key))) {
      assert.ok(from(c.dish!).includes(`${c.front}: ${c.back.replace(/\.$/, "")}`), c.key)
    }
    const q = (id: string) => HOUSE_QUESTIONS.find((h) => h.id === id)!.right
    assert.ok(backs.includes(q("coffee")))
    assert.ok(q("bakery").startsWith("Pixel Artisanal Bakers"))
    assert.ok(backs.includes(q("bar-open")))
    assert.ok(backs.includes(q("happy-hour").split(",")[0]))
    assert.ok(backs.includes(`${q("sunday")} surcharge`))
  })

  test("gluten free bread: the rule is in the swaps, and goes on every card where the bread is the only gluten", () => {
    assert.ok(SWAP_RULES.includes(GF_BREAD_RULE))
    assert.match(GF_BREAD_RULE, /as long as the rest of the dish is gluten free/)
    const bread = ITEMS.filter(breadIsOnlyGluten)
    assert.ok(bread.length >= 10, `${bread.length}`)
    for (const i of bread) {
      assert.match(i.can.GF.how!, /^Gluten free bread\b/, i.slug)
      assert.ok(lists(i, "GLUTEN") || lists(i, "WHEAT"), `${i.slug}: gluten is on the allergy line`)
    }
    assert.ok(bread.some((i) => i.slug === "maple-bacon-bagel"))
    // A dish that is the bread, or a gluten free one, never gets the note.
    assert.equal(breadIsOnlyGluten(bySlug.get("sourdough-hot-honey")!), false)
    assert.equal(breadIsOnlyGluten(bySlug.get("tuna-nicoise")!), false)
    assert.equal(breadIsOnlyGluten(bySlug.get("wombok-chicken-salad")!), false)
  })

  test("vegan: the toast plate and four vegan sides (fries share the fish fryer), and the vegan button shows four dishes", () => {
    assert.ok(SWAP_RULES.includes(VEGAN_TOAST_PLATE))
    const vegan = SIDES.filter((s) => s.vegan)
    assert.deepEqual(vegan.map((s) => s.name), ["Avo", "Exotic mushrooms", "Fresh green salad", "Broccolini and asparagus"])
    // Chloe, 26 Dec 2026: same fryer as the battered gurnard, so the fries are not vegan.
    assert.equal(SIDES.find((s) => s.name === "Fries")!.vegan ?? false, false)
    assert.ok(!/fries/i.test(VEGAN_TOAST_PLATE))
    for (const s of vegan) {
      for (const a of ["MILK", "EGG", "FISH", "CRUSTACEAN"] as Allergen[]) assert.equal(s.contains.includes(a), false, `${s.name}: ${a}`)
      assert.ok(VEGAN_TOAST_PLATE.toLowerCase().includes(s.name.toLowerCase()), s.name)
    }
    assert.match(VEGAN_TOAST_PLATE, /no butter/)
    assert.deepEqual(ITEMS.filter((i) => i.can.VE.is !== "no").map((i) => i.slug).sort(), ["acai", "avo-toast", "tuna-nicoise", "wombok-chicken-salad"])
    assert.equal(bySlug.get("tuna-nicoise")!.can.VE.is, "can")
    assert.equal(bySlug.get("wombok-chicken-salad")!.can.VE.is, "can")
    // The vegetarian and gluten free answers stayed as they were.
    assert.equal(bySlug.get("wombok-chicken-salad")!.can.V.how, "Halloumi instead of the chicken.")
    assert.equal(bySlug.get("wombok-chicken-salad")!.can.GF.how, "No crispy wonton.")
    assert.equal(bySlug.get("tuna-nicoise")!.can.GF.is, "yes")
  })

  test("the guide shows the gluten free rule on Gluten free, and the toast plate and vegan sides on Vegan", () => {
    const guide = fs.readFileSync(path.join(process.cwd(), "src", "components", "kitchen", "MenuGuide.tsx"), "utf8")
    assert.ok(guide.includes('{diet === "GF" && <DietNote>{GF_BREAD_RULE}</DietNote>}'))
    assert.ok(guide.includes('diet === "VE"') && guide.includes("{VEGAN_TOAST_PLATE}") && guide.includes("SIDES.filter((s) => s.vegan)"))
    assert.ok(guide.includes("breadIsOnlyGluten(item)"))
    assert.ok(guide.includes("<KnowFirst "))
  })

  test("on a dish card the allergens and the diet answers are never behind More; coeliac shows on Gluten free", () => {
    const guide = fs.readFileSync(path.join(process.cwd(), "src", "components", "kitchen", "MenuGuide.tsx"), "utf8")
    const card = guide.slice(guide.indexOf("function Card("), guide.indexOf("function Pill("))
    const fold = card.indexOf("<details")
    assert.ok(fold > 0)
    for (const part of ['<Chunk label="Allergy"><Allergens item={item} /></Chunk>', "<DietPills item={item} diet={diet} />", "breadIsOnlyGluten(item)", "{item.sell}"]) {
      assert.ok(card.indexOf(part) > 0 && card.indexOf(part) < fold, part)
    }
    assert.ok(guide.includes('{diet === "GF" && COELIAC && ('))
    assert.ok(guide.includes('FACT_CARDS.find((c) => c.key === "coeliac")'))
  })

  test("the Quiz me deck shows the same allergy detail as the dish card", () => {
    const deck = fs.readFileSync(path.join(process.cwd(), "src", "components", "kitchen", "MenuPractice.tsx"), "utf8")
    for (const part of ["allergenTags(item.contains)", "item.optional?.map(", "ALLERGEN_LABEL[o.allergen]} {o.when}", "{item.where}"]) assert.ok(deck.includes(part), part)
  })

  test("no em dashes in the cards or the new rules", () => {
    const all = JSON.stringify([FACT_CARDS, GF_BREAD_RULE, VEGAN_TOAST_PLATE, SIDES])
    assert.equal(all.includes("—") || all.includes("–"), false)
  })
})

/**
 * Phase 5 (Chloe, 26 Dec 2026): our wines on every card, the one upsell,
 * where it is from with proof, and the Ask box.
 */
describe("menu guide: wine, upsell, where from and the Ask box (26 Dec 2026)", () => {
  const read = (f: string) => fs.readFileSync(path.join(process.cwd(), "src", "components", "kitchen", f), "utf8")

  test("every wine named on a card is on the wine list, and every other drink on the drinks list", () => {
    const drinks = new Set(DRINKS.map((d) => d.name))
    for (const i of ITEMS) {
      if (i.drink.wine) assert.ok(wineByName(i.drink.wine), `${i.slug}: ${i.drink.wine} is not in WINES`)
      if (i.drink.bar) assert.ok(drinks.has(i.drink.bar), `${i.slug}: ${i.drink.bar}`)
    }
    assert.equal(new Set(WINES.map((w) => w.name)).size, WINES.length)
    for (const w of WINES) {
      assert.ok(WINE_GROUPS.includes(w.group), w.name)
      const words = w.taste.split(/,\s*|\s+/).filter(Boolean)
      assert.ok(words.length >= 2 && words.length <= 6, `${w.name}: "${w.taste}" is not a short taste`)
      assert.ok(w.bottle > 0 && (w.glass === undefined || w.glass > 0), w.name)
      for (const slug of w.also ?? []) assert.ok(bySlug.has(slug), `${w.name}: ${slug}`)
    }
    assert.equal(DRINKS.some((d) => d.name === "Fig Whisky Sour"), false)
    for (const n of ["Strawberry Spritz", "Coconut Margarita", "Spicy Margarita", "Jam Gimlet", "Grapefruit Sour", "Papa Salt gin and tonic", "Bottomless Mimosa", "Splice mocktail", "Spicy Watermelon mocktail", "Virgin Mary", "Mango smoothie"]) {
      assert.ok(drinks.has(n), n)
    }
  })

  test("cafe-only dishes pair from the four wines on the printed cafe menu", () => {
    const cafe = WINES.filter((w) => w.cafe).map((w) => w.name).sort()
    assert.deepEqual(cafe, ["Craggy Range Sauvignon Blanc", "Credaro Five Tales Chardonnay", "Fierce III Prosecco", "Whispering Angel Rosé"])
    for (const i of ITEMS.filter((x) => x.menus.length === 1 && x.menus[0] === "cafe")) {
      if (i.drink.wine) assert.ok(cafe.includes(i.drink.wine), `${i.slug}: ${i.drink.wine} is not on the cafe menu`)
    }
  })

  test("no soft drink on more than four cards, iced tea on two at most", () => {
    const count = new Map<string, number>()
    for (const i of ITEMS) count.set(i.drink.soft, (count.get(i.drink.soft) ?? 0) + 1)
    for (const [soft, n] of count) assert.ok(n <= 4, `${soft} is on ${n} cards`)
    const icedTea = ITEMS.filter((i) => /iced tea|arnold palmer/i.test(i.drink.soft)).length
    assert.ok(icedTea <= 2, `iced tea on ${icedTea} cards`)
  })

  test("the card leads with the upsell and the wine, the wine line has the taste and the glass price", () => {
    const chablis = wineByName("L&C Poitout Chablis")!
    assert.equal(wineCardLine(chablis), "L&C Poitout Chablis. Lemon, apple, flinty. $23 glass.")
    assert.equal(wineCardLine(wineByName("Taittinger Brut Prestige")!), "Taittinger Brut Prestige. Peach, brioche, elegant. $135 bottle.")
    const guide = read("MenuGuide.tsx")
    const card = guide.slice(guide.indexOf("function Card("), guide.indexOf("<details", guide.indexOf("function Card(")))
    assert.ok(card.indexOf("{item.sell}") < card.indexOf("<Upsells item={item} diet={diet} />"))
    assert.ok(card.indexOf("<Upsells item={item} diet={diet} />") < card.indexOf('<Chunk label="Allergy">'))
    assert.ok(guide.includes("upsellAdds(item, u)"))
  })

  test("great with is built from the pairings, plus Chloe's hand picks", () => {
    const steak = ["Henschke Henry's Seven", "Nanny Goat Pinot Noir", "Cullen Cabernet Merlot"]
    for (const n of steak) assert.ok(greatWith(wineByName(n)!, ITEMS).includes("Steak & Frites"), n)
    assert.deepEqual(greatWith(wineByName("Taittinger Brut Prestige")!, ITEMS).sort(), ["Sourdough & Hot Honey Butter", "Twice Salmon Bagel"])
    assert.deepEqual(greatWith(wineByName("Maison Saint AIX Rosé")!, ITEMS).sort(), ["Aegean Tuna Niçoise", "Crispy Chilli Burrata"])
    for (const w of WINES) assert.ok(greatWith(w, ITEMS).length > 0, `${w.name} is great with nothing`)
  })

  test("every upsell has a price, says what it adds, and never breaks the diet picked", () => {
    for (const u of Object.values(UPSELLS)) assert.match(u.price, /^\+?\$\d+(\.\d\d)?$/, u.name)
    for (const i of ITEMS) {
      if (!i.upsell) continue
      assert.ok(Object.values(UPSELLS).includes(i.upsell), `${i.slug}: an upsell not in UPSELLS`)
      // What it adds is only what the dish does not already have, so the card can say it.
      for (const a of upsellAdds(i, i.upsell)) assert.equal(i.contains.includes(a), false, `${i.slug}: ${a}`)
      for (const k of DIET_KEYS) {
        const u = upsellFor(i, k)
        if (u) assert.ok(u.fits.includes(k), `${i.slug} on ${k}: ${u.name}`)
        if (k === "VE" && u) assert.equal(/bacon|egg|hash|salmon|burrata|nutella/i.test(u.name), false, `${i.slug}: ${u.name} offered to a vegan`)
        if (k === "GF" && u) assert.equal(/sourdough/i.test(u.name), false, `${i.slug}: sourdough offered on gluten free`)
      }
    }
    assert.equal(upsellFor(bySlug.get("miso-scramble")!, null)!.name, "Potato hash")
    // Eggs Your Way offers bacon; on the vegetarian view that falls back to avo.
    assert.equal(upsellFor(bySlug.get("eggs-your-way")!, null), UPSELLS.bacon)
    assert.equal(upsellFor(bySlug.get("eggs-your-way")!, "V"), UPSELLS.avo)
    assert.equal(upsellFor(bySlug.get("avo-toast")!, "VE")!.name, "Exotic mushrooms")
    assert.equal(upsellFor(bySlug.get("creme-brulee-pancakes")!, "V"), null)
    assert.deepEqual(upsellAdds(bySlug.get("fish-and-chips")!, UPSELLS.misoMayo), ["EGG", "SOY"])
  })

  test("where it is from: every sourced line has its proof, no wholesaler, no claim the proof does not make", () => {
    const WHOLESALERS = /bidfood|pfd|provedores|son of a bunn|marrow|fish factory|premium foods|tasman|jensens|pacific wholesale|coastal fresh|fermex/i
    for (const [key, src] of Object.entries(SOURCED)) {
      assert.ok(src.proof.says.trim(), key)
      assert.equal(WHOLESALERS.test(`${src.item} ${src.source ?? ""}`), false, `${key}: a wholesaler is not where it is from`)
      for (const claim of ["free range", "ethically", "rspca", "grass fed", "wild caught", "sustainable", "wagyu"]) {
        const said = `${src.item} ${src.source ?? ""}`.toLowerCase().replace(/-/g, " ")
        if (said.includes(claim)) assert.ok(src.proof.says.toLowerCase().replace(/-/g, " ").includes(claim), `${key}: "${claim}" without proof`)
      }
    }
    for (const i of ITEMS) for (const s of i.from?.sourced ?? []) assert.ok(Object.values(SOURCED).includes(s), `${i.slug}: ${s.item} is not a SOURCED entry`)
    // Steak: no Wagyu or marble score unless the beef invoice proves it (Chloe has not settled it).
    assert.equal(/wagyu|marble|\bMB ?\d/i.test(JSON.stringify(ITEMS)), false)
    assert.equal(SOURCED.beef.source, "Jack's Creek")
    // A card that says free range chicken or eggs sources it.
    for (const i of ITEMS) {
      const words = `${i.say} ${i.sell}`.toLowerCase()
      if (/free range chicken/.test(words)) assert.ok(i.from?.sourced?.includes(SOURCED.chicken), `${i.slug}: free range chicken`)
      if (/free range (poached )?eggs?/.test(words)) assert.ok(i.from?.sourced?.includes(SOURCED.eggs), `${i.slug}: free range eggs`)
    }
  })

  test("crème brûlée means burnt cream, said on the pancakes", () => {
    assert.deepEqual(bySlug.get("creme-brulee-pancakes")!.know, ["Say it krem broo-LAY. It means burnt cream: the sugar on top is torched until it cracks."])
  })

  test("the Niçoise tuna: rare as it comes, well done if asked; the pressed tuna stays raw", () => {
    const n = bySlug.get("tuna-nicoise")!
    assert.ok(n.know!.includes("The tuna is seared rare, pink in the middle. It can be cooked well done if they ask."))
    assert.match(n.swap!, /Tuna cooked well done if asked/)
    assert.match(bySlug.get("pressed-tuna")!.noSwap!, /raw\. It cannot be cooked/)
  })

  test("the quiz asks which wine, from a different group, and what to add", () => {
    eachQuestion("wine", (q, [slug]) => {
      const i = bySlug.get(slug)!
      const w = wineByName(i.drink.wine)!
      assert.equal(q.options[q.answer], w.name)
      for (const o of q.options) if (o !== w.name) assert.notEqual(wineByName(o)!.group, w.group, `${slug}: ${o}`)
    })
    assert.equal(QUIZ_LENGTH, 12)
    assert.equal(PASS_SCORE, 10)
  })

  test("the Ask box: menu answers first, allergy steps on an allergy question, Ask me anything narrowed to the Beach House front of house", () => {
    const kbItem = (id: string, cat: string, venue: string, q: string): AskItem => ({ id, src: "Manager", cat, venue, q, kw: "", a: "Answer.", who: "", st: "Verified", rev: "" })
    const kb = menuKbItems({
      built: "", contacts: [], people: {}, items: [
        kbItem("A", "Bookings & walk-ins", "Both", "Do we take bookings or is it walk-in only?"),
        kbItem("B", "Bookings & walk-ins", "Burleigh", "Burleigh bookings?"),
        kbItem("C", "Cleaning schedules", "Both", "How do the cleaning lists work?"),
        kbItem("D", "Menus & dietary", "Functions", "Function menus?"),
      ],
    })
    assert.deepEqual(kb.map((k) => k.id), ["A"])
    const idx = menuIndexes("restaurant", kb)
    const burrata = askMenu(idx, "Is the burrata gluten free?")!
    assert.equal(burrata.allergy, true)
    assert.equal(burrata.menu[0].id, "dish:crispy-chilli-burrata")
    const book = askMenu(idx, "walk-in bookings")!
    assert.equal(book.more[0]?.id, "A")
    assert.equal(askMenu(idx, "   "), null)
    const page = fs.readFileSync(path.join(process.cwd(), "src", "app", "kitchen", "menu", "page.tsx"), "utf8")
    assert.ok(page.includes('mayOpen("/kitchen/ask")') && page.includes("getStaffAskKb().then(menuKbItems)"))
  })
})

describe("menu guide: 27 Dec 2026 fixes (Chloe)", () => {
  test("the allergy question says which part has it: Guzzy fish is the Worcestershire in the BBQ sauce", async () => {
    const { allergyReason } = await import("./quiz")
    const guzzy = ITEMS.find((i) => i.slug === "guzzy-burrito")!
    assert.match(allergyReason(guzzy, "FISH"), /Worcestershire/)
    assert.equal(allergyReason(guzzy, "PEANUT"), "")
  })
  test("avo is $4.50 on the Chicken Sandwich only; burrata add-on is $12", () => {
    const chicken = ITEMS.find((i) => i.slug === "chicken-sandwich")!
    const blt = ITEMS.find((i) => i.slug === "blt")!
    assert.ok(chicken.add.includes("Avo $4.50"))
    assert.equal(chicken.upsell?.price, "$4.50")
    assert.ok(blt.add.includes("Avo $6.50"))
    assert.equal(blt.upsell?.price, "$6.50")
    assert.equal(ITEMS.filter((i) => i.add.includes("Avo $4.50")).map((i) => i.slug).join(","), "chicken-sandwich")
    assert.ok(ITEMS.every((i) => !i.add.includes("Burrata $10")))
    assert.ok(ITEMS.filter((i) => i.add.includes("Burrata $12")).length >= 1)
  })
})

