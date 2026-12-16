import { test, describe } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { AT_THE_TABLE, DIET_KEYS, DRINKS, HOUSE_FACTS, ITEMS, MENU_TAG_DISPUTED, SIDES, SWAP_RULES, V_AS_PRINTED, allergenTags, dietOf, itemsFor, type Allergen, type DietKey, type MenuItem } from "./data"
import { HOUSE_QUESTIONS, PASS_SCORE, QUIZ_LENGTH, RULE_QUESTIONS, buildQuiz, dietOptions, dietPairs, markQuiz, publicQuiz, type Question } from "./quiz"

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
      TREE_NUT: /\bnuts?\b|pistachio|praline|macadamia|almond|hazelnut/i,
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

  test("both server actions check the page gate first, and every check comes before the write", () => {
    const bodies = read("src", "lib", "actions", "menu-guide.ts").split(/\nexport async function /).slice(1)
    assert.deepEqual(bodies.map((b) => b.slice(0, b.indexOf("("))), ["submitMenuQuiz", "saveMenuPhoto"])
    for (const b of bodies) assert.match(b.split("\n")[1].trim(), /^await assertPage\("\/kitchen\/menu(\/quiz)?"\)$/)
    inOrder(bodies[0], ['assertPage("/kitchen/menu/quiz")', "Number.isInteger(seed)", "markQuiz(", "db.menuQuizAttempt.create("])
    inOrder(bodies[1], ['assertPage("/kitchen/menu")', "personIsManager()", "ITEMS.some(", "isOurCloudinaryUrl(", "db.menuGuidePhoto.upsert("])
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
      TREE_NUT: /\bnuts?\b|pistachio|praline|macadamia|almond|hazelnut/i,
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
    // Not settled, so only with the change: sauces off the steak, wonton off the salad.
    assert.equal(is("steak-frites", "GF"), "can")
    assert.equal(is("wombok-chicken-salad", "GF"), "can")
    assert.deepEqual([...MENU_TAG_DISPUTED].sort(), ["steak-frites", "wombok-chicken-salad"])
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

  test("the add-on question shows four different foods, and every dish has three others to offer as wrong answers", () => {
    const all = [...new Set(ITEMS.flatMap((i) => i.add).map(foodOf))]
    for (const i of ITEMS) {
      if (i.add.length === 0) continue
      const mine = new Set(i.add.map(foodOf))
      assert.ok(all.filter((f) => !mine.has(f)).length >= 3, `${i.slug}: fewer than three other foods, the question would come up short`)
    }
    const shown = new Map<string, Set<string>>()
    eachQuestion("add", (q, [slug], seed) => {
      const i = bySlug.get(slug)!
      assert.equal(q.options[q.answer], i.add[0], `${seed} ${q.id}`)
      assert.equal(new Set(q.options.map(foodOf)).size, 4, `${seed} ${q.id}: the same food twice in ${q.options.join(" | ")}`)
      const mine = new Set(i.add.map(foodOf))
      q.options.forEach((o, n) => {
        if (n !== q.answer) assert.equal(mine.has(foodOf(o)), false, `${seed} ${i.name}: "${o}" is marked wrong, the card offers ${i.add.join(", ")}`)
      })
      if (!shown.has(slug)) shown.set(slug, new Set())
      for (const o of q.options) shown.get(slug)!.add(o)
    })
    // Same food under another name or price, or with a plural.
    const never: [string, string[]][] = [
      ["blt", ["Avo $6.50", "Double-smoked bacon $7"]],
      ["chicken-milanese", ["Fries $10", "Poached or fried egg $4", "Miso scrambled eggs $5.50"]],
      ["steak-frites", ["Fresh green salad $9", "Poached or fried egg $4"]],
      ["brunch-edit", ["Smoked salmon $9.50"]],
    ]
    for (const [slug, offers] of never) {
      assert.ok(shown.has(slug), `${slug} came up`)
      for (const o of offers) {
        assert.ok(ITEMS.some((i) => i.add.includes(o)), `${o} is still an add-on somewhere`)
        assert.equal(shown.get(slug)!.has(o), false, `${slug}: ${o}`)
      }
    }
  })

  test("the browser gets q1 to q12 and no built id, the quiz screen never reads an id, and marking goes by position", () => {
    const plain = Array.from({ length: QUIZ_LENGTH }, (_, n) => `q${n + 1}`)
    for (let seed = 1; seed <= 200; seed++) {
      const full = buildQuiz(seed)
      const sent = publicQuiz(seed)
      assert.deepEqual(sent.map((p) => p.id), plain, `seed ${seed}`)
      const wire = JSON.stringify(sent)
      for (const q of full) assert.equal(wire.includes(JSON.stringify(q.id)), false, `${seed}: ${q.id} went to the browser`)
      assert.equal(/"(house|from|add|drink|gf|allergen|photo):/.test(wire), false, `seed ${seed}`)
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
