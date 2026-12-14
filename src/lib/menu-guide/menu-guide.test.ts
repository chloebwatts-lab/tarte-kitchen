import { test, describe } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { AT_THE_TABLE, DRINKS, HOUSE_FACTS, ITEMS, MENU_TAG_DISPUTED, SIDES, allergenTags, itemsFor } from "./data"
import { HOUSE_QUESTIONS, PASS_SCORE, QUIZ_LENGTH, buildQuiz, markQuiz, publicQuiz } from "./quiz"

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
    const all = JSON.stringify([ITEMS, SIDES, DRINKS, HOUSE_FACTS, HOUSE_QUESTIONS, AT_THE_TABLE])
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
