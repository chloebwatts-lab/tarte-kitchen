import { DRINKS, ITEMS, MENU_TAG_DISPUTED, type Allergen, type MenuItem } from "./data"

/**
 * The menu quiz. Questions are built from the menu guide data, so the quiz
 * can never ask something the guide does not say. Pure and seeded: the page
 * builds a quiz from a seed, the server rebuilds the same quiz from that
 * seed to mark it, and the answers never go to the browser.
 */

export interface Question {
  id: string
  prompt: string
  /** File name in public/kitchen/menu-guide, without .jpg. */
  photo?: string
  options: string[]
  answer: number
  why: string
}
export type PublicQuestion = Omit<Question, "answer" | "why">

export const QUIZ_LENGTH = 12
/** 10 of 12. */
export const PASS_SCORE = 10

interface Fixed { id: string; prompt: string; right: string; wrong: [string, string, string]; why: string }

/** Written by hand: the house facts and the swaps that matter most. */
export const HOUSE_QUESTIONS: Fixed[] = [
  { id: "allergy", prompt: "A guest says they have an allergy. What do you do?", right: "Check the dish card, tell them what is in it, and put the allergy on the order", wrong: ["Say it should be fine", "Tell them to pick something plain", "Guess from the menu wording"], why: "The card says what is in the dish and where. The allergy goes on the order so the kitchen sees it." },
  { id: "traces", prompt: "A coeliac guest asks if a dish is completely safe. What is the honest answer?", right: "What is in the dish, and that one kitchen means we cannot promise no traces", wrong: ["Yes, completely safe", "We cannot serve coeliacs at all", "No idea, it is up to them"], why: "One kitchen handles gluten, nuts, sesame, fish and shellfish. Say what is in the dish and that we cannot promise no traces." },
  { id: "afternoon", prompt: "It is 2.30pm on a Tuesday. Which of these can a guest still order?", right: "Fish & Chips", wrong: ["Roti Canai", "Crumpet Benny", "Steak & Frites"], why: "Afternoon menu, Monday to Friday 2 to 3pm: snacks, chicken sandwich, salmon bagel, fish and chips, prawn roll, Niçoise and crab linguine." },
  { id: "nicoise-say", prompt: "How do you say Niçoise?", right: "nee-SWAHZ", wrong: ["nih-COYZ", "NICK-oh-see", "nee-COY-see"], why: "nee-SWAHZ. A classic salad from Nice, France." },
  { id: "roti-veg", prompt: "A vegetarian asks about the Roti Canai. What do you say?", right: "It is not vegetarian, there is fish sauce in the green curry", wrong: ["Yes, it is vegetarian", "Only without the hash", "Only without the eggs"], why: "The green curry sauce has fish sauce in it." },
  { id: "burrata-soy", prompt: "Why does the Crispy Chilli Burrata have soy in it?", right: "Tamari in the crispy chilli", wrong: ["Soy milk in the burrata", "Soy sauce on the tomatoes", "It does not"], why: "The house crispy chilli is made with tamari. The burrata is the dairy." },
  { id: "coffee", prompt: "Who roasts our coffee?", right: "Parallel Roasters", wrong: ["We roast it ourselves", "It changes every week", "A supermarket brand"], why: "Parallel Roasters. It is our own Tarte House Blend." },
  { id: "gfo", prompt: "What does GFO on the menu mean?", right: "We can make it gluten free", wrong: ["It is already gluten free", "It has no dairy", "It is vegetarian"], why: "GFO is gluten free option. GF means it already is." },
  { id: "bakery", prompt: "Where do our sourdough and bagels come from?", right: "Our own bakery makes them", wrong: ["Another bakery delivers them", "They come in frozen", "From the supermarket"], why: "Our own bakery makes the sourdough, bagels, crumpets and pastries." },
  { id: "bar-open", prompt: "When does the bar open?", right: "10am", wrong: ["8am", "11:30am", "Midday"], why: "No alcohol before 10am." },
  { id: "happy-hour", prompt: "When is happy hour?", right: "2 to 3pm, cocktails $15", wrong: ["4 to 5pm, cocktails $15", "2 to 3pm, half price wine", "All day Friday"], why: "2 to 3pm. All cocktails $15." },
  { id: "sunday", prompt: "What is the Sunday surcharge?", right: "5%", wrong: ["10%", "15%", "There is none"], why: "5% on Sundays." },
  { id: "nicoise-swap", prompt: "A guest wants the Niçoise without tuna. What can you offer?", right: "Sirloin for $3 more, or grilled halloumi", wrong: ["Nothing, it cannot change", "Prawns for $3 more", "Barramundi for $5 more"], why: "Sirloin (+$3) or grilled halloumi. Poached chicken on the afternoon menu." },
  { id: "brunch-edit", prompt: "The Tarte Brunch Edit comes with a choice. What is it?", right: "Hot smoked salmon, sautéed greens or prosciutto", wrong: ["Bacon, sausage or mushrooms", "White, grain or gluten free bread", "Poached, fried or scrambled eggs"], why: "Salmon (+$3), greens or prosciutto. Always ask which." },
  { id: "burrata-bread", prompt: "A guest orders the Crispy Chilli Burrata. What do you always offer?", right: "Fresh sourdough, because it comes without bread", wrong: ["Fries", "A side of bacon", "Nothing, it is a full dish"], why: "It comes without bread. Sourdough is $5.50." },
  { id: "raw-tuna", prompt: "What do you tell a guest before they order the Pressed Tuna?", right: "It is served raw", wrong: ["It is very spicy", "It takes 25 minutes", "It comes with fries"], why: "The tuna is raw. Say so before they order." },
  { id: "peanuts", prompt: "Which dish do you mention peanuts on, every time?", right: "Avo Toast", wrong: ["Miso Scramble", "Crumpet Benny", "Pea Fritters"], why: "The Avo Toast has spicy caramelised peanuts." },
  { id: "milanese-fries", prompt: "Side fries are only $5 with one dish. Which one?", right: "Chicken Milanese", wrong: ["Steak & Frites", "Fish & Chips", "Chicken Sandwich"], why: "Chicken Milanese: add side fries $5 or a fried egg $4." },
  { id: "crumpet", prompt: "What makes our benny different?", right: "It sits on our own crumpet", wrong: ["It has no hollandaise", "It is served cold", "It comes on a bagel"], why: "Our own wholemeal crumpet, with miso hollandaise." },
  { id: "crab", prompt: "What crab is in the Crab Linguine?", right: "Wild caught spanner crab", wrong: ["Blue swimmer crab", "Crab stick", "Mud crab"], why: "Real picked spanner crab, wild caught." },
  { id: "fish", prompt: "What fish is in the Fish & Chips?", right: "Gurnard", wrong: ["Barramundi", "Flathead", "Basa"], why: "Tempura gurnard, a sweet, firm white fish." },
  { id: "kids", prompt: "What does the Kids Lunch Board price include?", right: "The meal, a fresh juice and a mini cookie", wrong: ["Just the meal", "The meal and a milkshake", "The meal and an ice cream"], why: "Juice and a mini choc chip cookie are included." },
  { id: "steak", prompt: "A guest orders the Steak & Frites. What do you always ask?", right: "How they would like it cooked", wrong: ["If they want it gluten free", "If they want bread", "Nothing"], why: "Always ask how they want the steak cooked." },
]

const PLACE_DECOYS = ["Thailand", "Tasmania", "Vietnam", "Western Australia", "Norway"]

const ALLERGY_WORD: Partial<Record<Allergen, string>> = {
  PEANUT: "peanuts",
  CRUSTACEAN: "shellfish",
  FISH: "fish",
  SESAME: "sesame",
  TREE_NUT: "tree nuts",
}

const GF_OPTIONS = ["It is already gluten free", "Yes, ask for the gluten free option", "No"]

/** Small seeded generator (mulberry32). Same seed, same quiz. */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function shuffled<T>(list: readonly T[], rand: () => number): T[] {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

function ask(id: string, prompt: string, right: string, wrong: string[], why: string, rand: () => number, photo?: string): Question {
  const options = shuffled([right, ...wrong.slice(0, 3)], rand)
  return { id, prompt, photo, options, answer: options.indexOf(right), why }
}

/**
 * The food an add-on names: the last word before the price, without a plural
 * s. "Double-smoked bacon $7" and "Double bacon $7" are the same thing to a
 * guest, so one can never be the wrong answer to the other.
 */
const food = (offer: string) => offer.replace(/\s*\+?\$.*$/, "").trim().toLowerCase().split(" ").pop()!.replace(/s$/, "")

/**
 * The gluten free question is only asked where the menu tag and the card say
 * the same thing: tagged GF, tagged GFO, or gluten on the card with no gluten
 * free swap offered. A dish with no tag and no gluten is left out.
 */
function gfAnswer(i: MenuItem): 0 | 1 | 2 | null {
  const gluten = i.contains.includes("GLUTEN") || i.contains.includes("WHEAT")
  if (MENU_TAG_DISPUTED.includes(i.slug) || i.section === "Kids") return null
  if (i.diet.includes("GF")) return gluten ? null : 0
  if (i.diet.includes("GFO")) return gluten ? 1 : null
  if (!gluten || /gluten free/i.test(i.swap ?? "")) return null
  return 2
}

function mentions(item: MenuItem, a: Allergen): boolean {
  return item.contains.includes(a) || !!item.optional?.some((o) => o.allergen === a)
}

export function buildQuiz(seed: number, items: MenuItem[] = ITEMS): Question[] {
  const rand = rng(seed)
  const out: Question[] = []

  for (const f of shuffled(HOUSE_QUESTIONS, rand).slice(0, 4)) {
    out.push(ask(`house:${f.id}`, f.prompt, f.right, f.wrong, f.why, rand))
  }

  const withOrigin = shuffled(items.filter((i) => i.origin), rand)
  for (const i of withOrigin.slice(0, 1)) {
    const others = items.filter((o) => o.origin && o.slug !== i.slug).map((o) => o.origin!.where)
    const wrong = shuffled([...new Set([...others, ...PLACE_DECOYS])].filter((w) => w !== i.origin!.where), rand)
    out.push(ask(`from:${i.slug}`, `Where do we get ${i.origin!.what} from?`, i.origin!.where, wrong, i.from ?? i.origin!.where, rand))
  }

  const allAdds = [...new Set(items.flatMap((i) => i.add))]
  for (const i of shuffled(items.filter((x) => x.add.length > 0), rand).slice(0, 2)) {
    const mine = new Set(i.add.map(food))
    // A food already on the plate (the Benny's salmon or bacon) is not a wrong answer either.
    const onPlate = (a: string) => new RegExp(`\\b${food(a).replace(/[^a-z]/g, "")}`, "i").test(`${i.say} ${i.swap ?? ""}`)
    const wrong = shuffled(allAdds.filter((a) => !mine.has(food(a)) && !onPlate(a)), rand)
    const seen = new Set<string>()
    const distinct = wrong.filter((w) => (seen.has(food(w)) ? false : (seen.add(food(w)), true)))
    out.push(ask(`add:${i.slug}`, `A guest orders the ${i.name}. What do we offer with it?`, i.add[0], distinct, `Offer: ${i.add.join(", ")}.`, rand))
  }

  const barDrinks = DRINKS.filter((d) => d.kind === "wine" || d.kind === "beer" || d.kind === "cocktail").map((d) => d.name)
  for (const i of shuffled(items.filter((x) => x.drink.bar), rand).slice(0, 2)) {
    const wrong = shuffled(barDrinks.filter((d) => d !== i.drink.bar), rand)
    out.push(ask(`drink:${i.slug}`, `What is our drink pick with the ${i.name}?`, i.drink.bar!, wrong, `${i.drink.bar}. Without alcohol: ${i.drink.soft}.`, rand))
  }

  for (const i of shuffled(items.filter((x) => gfAnswer(x) !== null), rand).slice(0, 1)) {
    const answer = gfAnswer(i)!
    const glutenIs = (i.where ?? "").split(/(?<=\.)\s+/).find((s) => /gluten/i.test(s))
    const no = i.noSwap && /gluten/i.test(i.noSwap) ? i.noSwap : ["No gluten free option on the menu.", glutenIs].filter(Boolean).join(" ")
    const why = answer === 0 ? "GF on the menu." : answer === 1 ? (i.swap ?? "GFO on the menu.") : no
    out.push({ id: `gf:${i.slug}`, prompt: `Can the ${i.name} be made gluten free?`, options: GF_OPTIONS, answer, why })
  }

  const allergens = shuffled(Object.keys(ALLERGY_WORD) as Allergen[], rand)
  for (const a of allergens) {
    const has = shuffled(items.filter((i) => i.contains.includes(a)), rand)
    const clear = shuffled(items.filter((i) => !mentions(i, a)), rand)
    if (has.length === 0 || clear.length < 3) continue
    out.push(ask(`allergen:${a}:${has[0].slug}`, `A guest is allergic to ${ALLERGY_WORD[a]}. Which dish has it?`, has[0].name, clear.map((i) => i.name), `The ${has[0].name} has ${ALLERGY_WORD[a]}. Put the allergy on the order so the kitchen sees it.`, rand))
    break
  }

  for (const i of shuffled(items.filter((x) => x.photo), rand).slice(0, 1)) {
    const same = shuffled(items.filter((o) => o.slug !== i.slug && o.section === i.section), rand)
    const rest = shuffled(items.filter((o) => o.slug !== i.slug && o.section !== i.section), rand)
    out.push(ask(`photo:${i.slug}`, "Which dish is this?", i.name, [...same, ...rest].map((o) => o.name), i.say, rand, i.photo))
  }

  return shuffled(out, rand)
}

export function publicQuiz(seed: number): PublicQuestion[] {
  // The built id can name the right dish (allergen:FISH:<slug>), so the
  // browser gets a plain position instead.
  return buildQuiz(seed).map(({ prompt, photo, options }, n) => ({ id: `q${n + 1}`, prompt, photo, options }))
}

export interface Marked {
  score: number
  total: number
  passed: boolean
  rows: { prompt: string; chosen: string | null; right: string; ok: boolean; why: string }[]
}

/** Marks a finished quiz. Anything not answered, or out of range, is wrong. */
export function markQuiz(seed: number, answers: unknown): Marked {
  const quiz = buildQuiz(seed)
  const given = Array.isArray(answers) ? answers : []
  const rows = quiz.map((q, n) => {
    const pick = given[n]
    const valid = Number.isInteger(pick) && pick >= 0 && pick < q.options.length
    return { prompt: q.prompt, chosen: valid ? q.options[pick as number] : null, right: q.options[q.answer], ok: valid && pick === q.answer, why: q.why }
  })
  const score = rows.filter((r) => r.ok).length
  return { score, total: rows.length, passed: score >= PASS_SCORE, rows }
}
