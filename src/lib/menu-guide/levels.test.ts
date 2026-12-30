import { test, describe } from "node:test"
import assert from "node:assert/strict"
import { ITEMS, WINES } from "./data"
import {
  LEVELS, PASS_SCORE, QUIZ_LENGTH, TOP_LEVEL, buildQuiz, levelLength, levelOf, levelReached, markQuiz, mayOpenLevel, nextLevel, publicQuiz,
  type Mix, type Question,
} from "./quiz"
import { levelName, passFor, trackerRows, type AttemptIn } from "./tracker"

// Menu quiz levels (30 Dec 2026). Made-up people only: this repo is public.

const SEEDS = [...Array.from({ length: 2500 }, (_, n) => n), 0xffffffff, 0x7fffffff, 20261230, 123456789, 4000000000]
const FEW = SEEDS.filter((_, n) => n % 10 === 0)

/** Which part of the mix a question id belongs to. */
const KIND: Record<string, keyof Mix> = {
  rule: "rule", house: "house", from: "from", add: "add", wine: "wine", winetaste: "wineTaste", wineprice: "winePrice",
  gf: "gf", diet: "diet", allergen: "allergen", photo: "photo",
}
const kindOf = (q: Question) => q.id.split(":")[0]
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const wineNamed = (id: string) => WINES.find((w) => w.name === id.slice(id.indexOf(":") + 1))

/** Answers with exactly `right` of them correct. */
function answersWith(quiz: Question[], right: number): number[] {
  return quiz.map((q, n) => (n < right ? q.answer : (q.answer + 1) % q.options.length))
}

describe("menu quiz levels: the four levels", () => {
  test("Beginner, Allergy Pro, Top Seller, Menu Master, numbered 1 to 4", () => {
    assert.deepEqual(LEVELS.map((l) => l.n), [1, 2, 3, 4])
    assert.deepEqual(LEVELS.map((l) => l.name), ["Beginner", "Allergy Pro", "Top Seller", "Menu Master"])
    assert.equal(TOP_LEVEL, 4)
  })

  test("12, 12, 12 and 15 questions; pass at 10, 10, 10 and 14", () => {
    assert.deepEqual(LEVELS.map(levelLength), [12, 12, 12, 15])
    assert.deepEqual(LEVELS.map((l) => l.pass), [10, 10, 10, 14])
    assert.equal(levelLength(LEVELS[0]), QUIZ_LENGTH)
    assert.equal(LEVELS[0].pass, PASS_SCORE)
    for (const l of LEVELS) assert.ok(l.pass <= levelLength(l), l.name)
  })

  test("levelOf knows 1 to 4 and nothing else", () => {
    for (const n of [1, 2, 3, 4]) assert.equal(levelOf(n)?.n, n)
    assert.equal(levelOf("3")?.n, 3)
    for (const bad of [0, 5, -1, 1.5, NaN, Infinity, "2x", "", "0", "12", null, undefined, {}, [2]]) assert.equal(levelOf(bad), null, String(bad))
  })

  test("the tracker's words for a level", () => {
    assert.equal(levelName(0), "")
    assert.equal(levelName(1), "Beginner")
    assert.equal(levelName(4), "Menu Master")
    assert.equal(levelName(5), "")
    assert.deepEqual([1, 2, 3, 4].map(passFor), [10, 10, 10, 14])
    assert.equal(passFor(0), 10)
  })
})

describe("menu quiz levels: level 1 is the quiz as it always was", () => {
  test("no level given deals level 1: 12 questions, none about the wine list itself", () => {
    for (const seed of SEEDS) {
      const quiz = buildQuiz(seed)
      assert.deepEqual(quiz, buildQuiz(seed, ITEMS, 1), `seed ${seed}`)
      assert.equal(quiz.length, 12, `seed ${seed}`)
      assert.ok(!quiz.some((q) => q.id.startsWith("winetaste:") || q.id.startsWith("wineprice:")), `seed ${seed}`)
    }
  })

  test("a level that is not one deals level 1, and marks as level 1", () => {
    for (const seed of FEW) {
      const one = buildQuiz(seed, ITEMS, 1)
      for (const bad of [0, 5, -1, 2.5, NaN, "2x" as unknown as number]) {
        assert.deepEqual(buildQuiz(seed, ITEMS, bad), one, `seed ${seed} level ${String(bad)}`)
        assert.deepEqual(publicQuiz(seed, bad), publicQuiz(seed), `seed ${seed} level ${String(bad)}`)
        const m = markQuiz(seed, answersWith(one, 10), bad)
        assert.equal(m.total, 12)
        assert.equal(m.passed, true)
      }
    }
  })
})

describe("menu quiz levels: every quiz at every level", () => {
  for (const level of LEVELS) {
    test(`level ${level.n} ${level.name}: right length, right mix, no repeats, sound options`, () => {
      for (const seed of SEEDS) {
        const quiz = buildQuiz(seed, ITEMS, level.n)
        const where = `level ${level.n} seed ${seed}`
        assert.equal(quiz.length, levelLength(level), where)
        assert.equal(new Set(quiz.map((q) => q.id)).size, quiz.length, `${where}: an id twice`)
        assert.equal(new Set(quiz.map((q) => (q.photo ? `${q.prompt} ${q.photo}` : q.prompt))).size, quiz.length, `${where}: a prompt twice`)

        const counts: Record<string, number> = {}
        for (const q of quiz) {
          const kind = KIND[kindOf(q)]
          assert.ok(kind, `${where}: unknown kind ${q.id}`)
          counts[kind] = (counts[kind] ?? 0) + 1
          assert.ok(q.options.length >= 3, `${where} ${q.id}: ${q.options.length} options`)
          assert.equal(new Set(q.options).size, q.options.length, `${where} ${q.id}: an option twice`)
          assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length, `${where} ${q.id}: answer ${q.answer}`)
          assert.ok(q.prompt && q.why, `${where} ${q.id}`)
        }
        for (const [kind, want] of Object.entries(level.mix)) assert.equal(counts[kind] ?? 0, want, `${where}: ${kind}`)
      }
    })
  }

  test("the same seed and level is the same quiz, and the levels differ", () => {
    for (const seed of FEW) {
      for (const level of LEVELS) assert.deepEqual(buildQuiz(seed, ITEMS, level.n), buildQuiz(seed, ITEMS, level.n))
      assert.notDeepEqual(buildQuiz(seed, ITEMS, 2).map((q) => q.id), buildQuiz(seed, ITEMS, 1).map((q) => q.id))
    }
  })
})

describe("menu quiz levels: the wine list questions (levels 3 and 4)", () => {
  test("what a wine tastes like: the right answer is that wine's own taste, no wrong one is a near-alike", () => {
    let seen = 0
    for (const level of [3, 4]) {
      for (const seed of SEEDS) {
        for (const q of buildQuiz(seed, ITEMS, level).filter((x) => x.id.startsWith("winetaste:"))) {
          const where = `level ${level} seed ${seed} ${q.id}`
          const w = wineNamed(q.id)
          assert.ok(w, where)
          seen++
          assert.equal(q.options[q.answer], cap(w.taste), where)
          assert.ok(q.prompt.includes(w.name), where)
          const sameGroup = new Set(WINES.filter((o) => o.group === w.group).map((o) => cap(o.taste)))
          q.options.forEach((o, n) => {
            if (n === q.answer) return
            assert.notEqual(o, cap(w.taste), where)
            assert.ok(!sameGroup.has(o), `${where}: wrong answer "${o}" is a ${w.group} too`)
            assert.ok(WINES.some((x) => cap(x.taste) === o), `${where}: "${o}" is no wine of ours`)
          })
        }
      }
    }
    assert.ok(seen > 1000)
  })

  test("what a glass costs: the right answer is that wine's glass price, no wrong one equals it", () => {
    let seen = 0
    for (const seed of SEEDS) {
      for (const q of buildQuiz(seed, ITEMS, 3).filter((x) => x.id.startsWith("wineprice:"))) {
        const where = `seed ${seed} ${q.id}`
        const w = wineNamed(q.id)
        assert.ok(w, where)
        seen++
        assert.ok(typeof w.glass === "number" && w.glass > 0, `${where}: not sold by the glass`)
        assert.equal(q.options[q.answer], `$${w.glass}`, where)
        assert.equal(q.options.filter((o) => o === `$${w.glass}`).length, 1, where)
        for (const o of q.options) assert.match(o, /^\$\d+(\.\d+)?$/, where)
      }
    }
    assert.ok(seen > 1000)
  })

  test("a wine asked as a pairing is not asked again for its taste or price", () => {
    for (const level of [3, 4]) {
      for (const seed of SEEDS) {
        const quiz = buildQuiz(seed, ITEMS, level)
        const paired = new Set(quiz.filter((q) => q.id.startsWith("wine:")).map((q) => q.options[q.answer]))
        const listed = quiz.filter((q) => q.id.startsWith("winetaste:") || q.id.startsWith("wineprice:")).map((q) => wineNamed(q.id)!.name)
        assert.equal(new Set(listed).size, listed.length, `level ${level} seed ${seed}`)
        for (const name of listed) assert.ok(!paired.has(name), `level ${level} seed ${seed}: ${name} twice`)
      }
    }
  })
})

describe("menu quiz levels: marking", () => {
  test("all right passes at every level; one under the pass mark fails, the pass mark passes", () => {
    for (const level of LEVELS) {
      for (const seed of FEW) {
        const quiz = buildQuiz(seed, ITEMS, level.n)
        const where = `level ${level.n} seed ${seed}`
        const all = markQuiz(seed, quiz.map((q) => q.answer), level.n)
        assert.deepEqual([all.score, all.total, all.passed], [quiz.length, levelLength(level), true], where)
        const just = markQuiz(seed, answersWith(quiz, level.pass), level.n)
        assert.deepEqual([just.score, just.passed], [level.pass, true], where)
        const under = markQuiz(seed, answersWith(quiz, level.pass - 1), level.n)
        assert.deepEqual([under.score, under.passed], [level.pass - 1, false], where)
        const none = markQuiz(seed, [], level.n)
        assert.deepEqual([none.score, none.total, none.passed], [0, levelLength(level), false], where)
      }
    }
  })

  test("Menu Master: 14 of 15 passes, 13 does not", () => {
    const quiz = buildQuiz(77, ITEMS, 4)
    assert.equal(quiz.length, 15)
    assert.equal(markQuiz(77, answersWith(quiz, 15), 4).passed, true)
    assert.equal(markQuiz(77, answersWith(quiz, 14), 4).passed, true)
    assert.equal(markQuiz(77, answersWith(quiz, 13), 4).passed, false)
    // 13 is over the level 1 mark of 10: the level's own mark is the one used.
    assert.equal(markQuiz(77, answersWith(quiz, 13), 4).score, 13)
  })

  test("a level is marked against its own questions", () => {
    for (const seed of FEW) {
      for (const level of LEVELS) {
        const quiz = buildQuiz(seed, ITEMS, level.n)
        const m = markQuiz(seed, quiz.map((q) => q.answer), level.n)
        assert.deepEqual(m.rows.map((r) => r.prompt), quiz.map((q) => q.prompt), `level ${level.n} seed ${seed}`)
        assert.deepEqual(m.rows.map((r) => r.right), quiz.map((q) => q.options[q.answer]))
        assert.ok(m.rows.every((r) => r.ok && r.chosen === r.right))
      }
    }
  })

  test("nasty answers are wrong, never a crash", () => {
    for (const level of LEVELS) {
      for (const bad of [null, undefined, "abc", {}, [-1, 99, 1.5, "0", null, NaN], Array(40).fill(-1)]) {
        const m = markQuiz(5, bad, level.n)
        assert.equal(m.score, 0)
        assert.equal(m.passed, false)
        assert.equal(m.total, levelLength(level))
      }
    }
  })
})

describe("menu quiz levels: the level reached and what it opens", () => {
  test("nobody has a level until they pass Beginner", () => {
    assert.equal(levelReached([]), 0)
    assert.equal(levelReached([{ score: 9 }, { level: 1, score: 0 }]), 0)
  })

  test("a pass kept before levels (no level on the row) is Beginner", () => {
    assert.equal(levelReached([{ score: 10 }]), 1)
    assert.equal(levelReached([{ level: null, score: 12 }]), 1)
    assert.equal(levelReached([{ level: 1, score: 10 }]), 1)
  })

  test("a level counts only when every level under it is passed", () => {
    assert.equal(levelReached([{ level: 1, score: 11 }, { level: 3, score: 12 }]), 1)
    assert.equal(levelReached([{ level: 3, score: 12 }, { level: 2, score: 12 }]), 0)
    assert.equal(levelReached([{ score: 10 }, { level: 2, score: 10 }]), 2)
    assert.equal(levelReached([{ score: 10 }, { level: 2, score: 9 }, { level: 3, score: 12 }]), 1)
  })

  test("13 of 15 at Menu Master is not a pass; all four passed is 4", () => {
    const three = [{ level: 1, score: 10 }, { level: 2, score: 10 }, { level: 3, score: 10 }]
    assert.equal(levelReached([...three, { level: 4, score: 13 }]), 3)
    assert.equal(levelReached([...three, { level: 4, score: 14 }]), 4)
    assert.equal(levelReached([{ level: 4, score: 15 }, ...three.reverse()]), 4)
  })

  test("a failed go after a pass does not take the level away", () => {
    assert.equal(levelReached([{ level: 1, score: 10 }, { level: 1, score: 3 }]), 1)
  })

  test("the next level, and which levels may be opened", () => {
    assert.deepEqual([0, 1, 2, 3, 4].map(nextLevel), [1, 2, 3, 4, 4])
    assert.equal(nextLevel(-3), 1)
    const open = (reached: number) => [0, 1, 2, 3, 4, 5].filter((l) => mayOpenLevel(reached, l))
    assert.deepEqual(open(0), [1])
    assert.deepEqual(open(1), [1, 2])
    assert.deepEqual(open(2), [1, 2, 3])
    assert.deepEqual(open(3), [1, 2, 3, 4])
    assert.deepEqual(open(4), [1, 2, 3, 4])
    for (const reached of [0, 1, 2, 3, 4]) {
      assert.equal(mayOpenLevel(reached, 0), false)
      assert.equal(mayOpenLevel(reached, 5), false)
      assert.equal(mayOpenLevel(reached, -1), false)
      assert.equal(mayOpenLevel(reached, NaN), false)
    }
  })
})

describe("menu quiz levels: the managers tracker", () => {
  const at = (iso: string) => new Date(iso)
  const go = (personId: string, score: number, iso: string, level?: number | null, total = 12): AttemptIn => ({
    personId, personName: `Person ${personId}`, score, total, missed: [], createdAt: at(iso), ...(level === undefined ? {} : { level }),
  })
  const one = (attempts: AttemptIn[]) => {
    const rows = trackerRows(attempts, [])
    assert.equal(rows.length, 1)
    return rows[0]
  }

  test("attempts kept before levels behave as before: 10 of 12 is passed", () => {
    const r = one([go("p1", 7, "2026-12-20T09:00:00+10:00"), go("p1", 10, "2026-12-21T09:00:00+10:00")])
    assert.deepEqual([r.passed, r.level, r.onLevel, r.best, r.latest, r.total, r.attempts], [true, 1, 1, 10, 10, 12, 2])
    const fail = one([go("p2", 9, "2026-12-20T09:00:00+10:00", null)])
    assert.deepEqual([fail.passed, fail.level, fail.onLevel, fail.best, fail.latest], [false, 0, 1, 9, 9])
  })

  test("passed Beginner, then 7 of 12 at Allergy Pro: still a Beginner, scores are for level 2", () => {
    const r = one([go("p1", 11, "2026-12-28T09:00:00+10:00"), go("p1", 7, "2026-12-30T09:00:00+10:00", 2)])
    assert.deepEqual([r.level, r.onLevel, r.best, r.latest, r.total, r.passed, r.attempts], [1, 2, 7, 7, 12, true, 2])
    assert.equal(levelName(r.level), "Beginner")
  })

  test("going back to a lower level does not change the scores shown", () => {
    const r = one([
      go("p1", 12, "2026-12-28T09:00:00+10:00", 1),
      go("p1", 8, "2026-12-29T09:00:00+10:00", 2),
      go("p1", 5, "2026-12-30T09:00:00+10:00", 1),
      go("p1", 6, "2026-12-30T10:00:00+10:00", 2),
    ])
    assert.deepEqual([r.level, r.onLevel, r.best, r.latest, r.passed, r.attempts], [1, 2, 8, 6, true, 4])
  })

  test("14 of 15 at Menu Master without levels 2 and 3 does not make a Menu Master", () => {
    const r = one([go("p1", 10, "2026-12-28T09:00:00+10:00", 1), go("p1", 14, "2026-12-30T09:00:00+10:00", 4, 15)])
    assert.deepEqual([r.level, r.onLevel, r.best, r.latest, r.total, r.passed], [1, 4, 14, 14, 15, true])
    const cold = one([go("p2", 14, "2026-12-30T09:00:00+10:00", 4, 15)])
    assert.deepEqual([cold.level, cold.onLevel, cold.passed], [0, 4, false])
  })

  test("all four passed, in any order of rows, is level 4", () => {
    const r = one([
      go("p1", 14, "2026-12-30T12:00:00+10:00", 4, 15),
      go("p1", 10, "2026-12-27T09:00:00+10:00", 1),
      go("p1", 11, "2026-12-29T09:00:00+10:00", 3),
      go("p1", 12, "2026-12-28T09:00:00+10:00", 2),
    ])
    assert.deepEqual([r.level, r.onLevel, r.best, r.latest, r.total, r.passed], [4, 4, 14, 14, 15, true])
    assert.equal(levelName(r.level), "Menu Master")
  })

  test("each person has their own level", () => {
    const rows = trackerRows([go("a", 10, "2026-12-28T09:00:00+10:00"), go("a", 10, "2026-12-29T09:00:00+10:00", 2), go("b", 12, "2026-12-30T09:00:00+10:00", 2)], [])
    assert.equal(rows.find((r) => r.personId === "a")!.level, 2)
    assert.equal(rows.find((r) => r.personId === "b")!.level, 0)
  })
})

describe("menu quiz levels: the answers never reach the browser", () => {
  test("the public quiz has only a position, the prompt, the photo and the options", () => {
    for (const level of LEVELS) {
      for (const seed of FEW) {
        const pub = publicQuiz(seed, level.n)
        const built = buildQuiz(seed, ITEMS, level.n)
        assert.equal(pub.length, levelLength(level))
        pub.forEach((q, n) => {
          assert.deepEqual(Object.keys(q).sort(), ["id", "options", "photo", "prompt"], `level ${level.n} seed ${seed}`)
          assert.equal(q.id, `q${n + 1}`)
          assert.equal(q.prompt, built[n].prompt)
          assert.deepEqual(q.options, built[n].options)
          assert.ok(!("answer" in q) && !("why" in q))
        })
        const sent = JSON.stringify(pub)
        for (const b of built) assert.ok(!sent.includes(b.id), `level ${level.n} seed ${seed}: ${b.id} sent`)
      }
    }
  })
})
