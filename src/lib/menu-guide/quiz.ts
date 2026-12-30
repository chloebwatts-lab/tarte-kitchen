import { DIET_NAME, ITEMS, MENU_TAG_DISPUTED, V_AS_PRINTED, WINES, fromText, wineByName, winePrice, type Allergen, type DietKey, type MenuItem } from "./data"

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

/**
 * Quiz levels (Chloe, 30 Dec 2026: "pass the first and it's beginner, then
 * come up with 3 more"). Level 1 is the quiz as it always was, so everyone
 * who had passed is a Beginner. Each level opens when the one before is
 * passed. `mix` is how many of each kind of question the level deals.
 */
export type LevelNo = 1 | 2 | 3 | 4
export interface Mix { rule: number; house: number; from: number; add: number; wine: number; wineTaste: number; winePrice: number; gf: number; diet: number; allergen: number; photo: number }
export interface Level {
  n: LevelNo
  name: string
  /** One line for staff: what this level is about. */
  about: string
  pass: number
  mix: Mix
}
export const LEVELS: Level[] = [
  { n: 1, name: "Beginner", about: "A bit of everything.", pass: PASS_SCORE, mix: { rule: 2, house: 2, from: 1, add: 2, wine: 1, wineTaste: 0, winePrice: 0, gf: 1, diet: 1, allergen: 1, photo: 1 } },
  { n: 2, name: "Allergy Pro", about: "Allergies, special diets and swaps.", pass: 10, mix: { rule: 3, house: 0, from: 0, add: 0, wine: 0, wineTaste: 0, winePrice: 0, gf: 2, diet: 4, allergen: 3, photo: 0 } },
  { n: 3, name: "Top Seller", about: "Add-ons, wines and where it comes from.", pass: 10, mix: { rule: 0, house: 2, from: 1, add: 4, wine: 3, wineTaste: 1, winePrice: 1, gf: 0, diet: 0, allergen: 0, photo: 0 } },
  { n: 4, name: "Menu Master", about: "Everything. 15 questions, one miss allowed.", pass: 14, mix: { rule: 3, house: 2, from: 1, add: 2, wine: 2, wineTaste: 1, winePrice: 0, gf: 1, diet: 1, allergen: 2, photo: 0 } },
]
export const TOP_LEVEL = LEVELS.length as LevelNo
export const levelLength = (l: Level): number => Object.values(l.mix).reduce((a, b) => a + b, 0)

/** The level for a number, or null when it is not one (a typed URL, a bad call). */
export function levelOf(n: unknown): Level | null {
  const v = typeof n === "string" && /^[1-9]$/.test(n) ? Number(n) : n
  return LEVELS.find((l) => l.n === v) ?? null
}

/**
 * The highest level passed, 0 for none. A level counts only when every
 * level under it is passed too. Attempts kept before levels are level 1.
 */
export function levelReached(attempts: readonly { level?: number | null; score: number }[]): 0 | LevelNo {
  let reached: 0 | LevelNo = 0
  for (const l of LEVELS) {
    if (!attempts.some((a) => (a.level ?? 1) === l.n && a.score >= l.pass)) break
    reached = l.n
  }
  return reached
}

/** The level to do next: one past the highest passed, the top one once all are done. */
export const nextLevel = (reached: number): LevelNo => Math.min(TOP_LEVEL, Math.max(0, reached) + 1) as LevelNo

/** May open a level: it is the next one, or one already passed. */
export const mayOpenLevel = (reached: number, level: number): boolean => level >= 1 && level <= nextLevel(reached)

interface Fixed { id: string; prompt: string; right: string; wrong: [string, string, string]; why: string }

/** Written by hand: the house facts and the swaps that matter most. */
export const HOUSE_QUESTIONS: Fixed[] = [
  { id: "allergy", prompt: "A guest says they have an allergy. What do you do?", right: "Check the dish card, tell them what is in it, and put the allergy on the order", wrong: ["Say it should be fine", "Tell them to pick something plain", "Guess from the menu wording"], why: "The card says what is in the dish and where. The allergy goes on the order so the kitchen sees it." },
  { id: "traces", prompt: "A coeliac guest asks if a dish is completely safe. What is the honest answer?", right: "What is in the dish, and that one kitchen means we cannot promise no traces", wrong: ["Yes, completely safe", "We cannot serve coeliacs at all", "No idea, it is up to them"], why: "One kitchen handles gluten, nuts, sesame, fish and shellfish. Say what is in the dish and that we cannot promise no traces." },
  { id: "afternoon", prompt: "It is 2.30pm on a Tuesday. Which of these can a guest still order?", right: "Fish & Chips", wrong: ["Roti Canai", "Crumpet Benny", "Steak & Frites"], why: "Afternoon menu, Monday to Friday 2 to 3pm: snacks, chicken sandwich, salmon bagel, fish and chips, prawn roll, Niçoise and crab linguine." },
  { id: "nicoise-say", prompt: "How do you say Niçoise?", right: "nee-SWAHZ", wrong: ["nih-COYZ", "NICK-oh-see", "nee-COY-see"], why: "nee-SWAHZ. A classic salad from Nice, France." },
  { id: "roti-fish", prompt: "A guest with a fish allergy asks about the Roti Canai. What do you say?", right: "It has fish sauce in the green curry", wrong: ["There is no fish in it", "Only the roti has fish", "Fish is only in the hash"], why: "The green curry sauce has fish sauce in it. Put the allergy on the order." },
  { id: "burrata-soy", prompt: "Why does the Crispy Chilli Burrata have soy in it?", right: "Tamari in the crispy chilli", wrong: ["Soy milk in the burrata", "Soy sauce on the tomatoes", "It does not"], why: "The house crispy chilli is made with tamari. The burrata is the dairy." },
  { id: "coffee", prompt: "Who roasts our coffee?", right: "Parallel Roasters", wrong: ["We roast it ourselves", "It changes every week", "A supermarket brand"], why: "Parallel Roasters. It is our own Tarte House Blend." },
  { id: "gfo", prompt: "What does GFO on the menu mean?", right: "We can make it gluten free", wrong: ["It is already gluten free", "It has no dairy", "It is vegetarian"], why: "GFO is gluten free option. GF means it already is." },
  { id: "bakery", prompt: "Where does our sourdough come from?", right: "Pixel Artisanal Bakers, baked fresh every morning", wrong: ["Our own bakery bakes it", "It comes in frozen", "From the supermarket"], why: "Pixel Artisanal Bakers bake it fresh every morning. Our own bakery makes the bagels, crumpets and pastries." },
  { id: "bar-open", prompt: "When does the bar open?", right: "10am", wrong: ["8am", "11:30am", "Midday"], why: "No alcohol before 10am." },
  { id: "happy-hour", prompt: "When is happy hour?", right: "2 to 3pm, cocktails $15", wrong: ["4 to 5pm, cocktails $15", "2 to 3pm, half price wine", "All day Friday"], why: "2 to 3pm. All cocktails $15." },
  { id: "sunday", prompt: "What is the Sunday surcharge?", right: "5%", wrong: ["10%", "15%", "There is none"], why: "5% on Sundays." },
  { id: "nicoise-swap", prompt: "A guest wants the Niçoise without tuna. What can you offer?", right: "Sirloin for $3 more, grilled halloumi, or avo for $3 less", wrong: ["Nothing, it cannot change", "Prawns for $3 more", "Barramundi for $5 more"], why: "Sirloin (+$3), grilled halloumi, or avo ($3 less, and vegan with the lemon dressing instead of the anchovy one). Poached chicken on the afternoon menu." },
  { id: "brunch-edit", prompt: "The Tarte Brunch Edit comes with a choice. What is it?", right: "Hot smoked salmon, sautéed greens or prosciutto", wrong: ["Bacon, sausage or mushrooms", "White, grain or gluten free bread", "Poached, fried or scrambled eggs"], why: "Salmon (+$3), greens or prosciutto. Always ask which." },
  { id: "burrata-bread", prompt: "A guest orders the Crispy Chilli Burrata. What do you always offer?", right: "Fresh sourdough, because it comes without bread", wrong: ["Fries", "A side of bacon", "Nothing, it is a full dish"], why: "It comes without bread. Sourdough is $5.50." },
  { id: "raw-tuna", prompt: "What do you tell a guest before they order the Pressed Tuna?", right: "It is served raw", wrong: ["It is very spicy", "It takes 25 minutes", "It comes with fries"], why: "The tuna is raw. Say so before they order." },
  { id: "peanuts", prompt: "Which dish do you mention peanuts on, every time?", right: "Avo Toast", wrong: ["Miso Scramble", "Crumpet Benny", "Pea Fritters"], why: "The Avo Toast has spicy caramelised peanuts." },
  { id: "milanese-fries", prompt: "Side fries are only $5 with one dish. Which one?", right: "Chicken Milanese", wrong: ["Steak & Frites", "Fish & Chips", "Chicken Sandwich"], why: "Chicken Milanese: add side fries $5 or a fried egg $4." },
  { id: "crumpet", prompt: "What makes our benny different?", right: "It sits on our own crumpet", wrong: ["It has no hollandaise", "It is served cold", "It comes on a bagel"], why: "Our own wholemeal crumpet, with miso hollandaise." },
  { id: "crab", prompt: "What crab is in the Crab Linguine?", right: "Wild caught spanner crab", wrong: ["Blue swimmer crab", "Crab stick", "Mud crab"], why: "Queensland spanner crab, wild caught." },
  { id: "fish", prompt: "What fish is in the Fish & Chips?", right: "Gurnard", wrong: ["Barramundi", "Flathead", "Basa"], why: "Tempura gurnard, a sweet, firm white fish." },
  { id: "kids", prompt: "What does the Kids Lunch Board price include?", right: "The meal, a fresh juice and a mini cookie", wrong: ["Just the meal", "The meal and a milkshake", "The meal and an ice cream"], why: "Juice and a mini choc chip cookie are included." },
  { id: "steak", prompt: "A guest orders the Steak & Frites. What do you always ask?", right: "How they would like it cooked", wrong: ["If they want it gluten free", "If they want bread", "Nothing"], why: "Always ask how they want the steak cooked." },
]

/**
 * Swaps and special diets (Chloe, 15 and 16 Dec 2026). The questions front
 * of house kept taking to the chefs. Two of these are in every quiz, and
 * the tests hold each one to the dish card it is about.
 */
export const RULE_QUESTIONS: Fixed[] = [
  { id: "steak-salad", prompt: "A guest wants salad instead of fries on the Steak & Frites. What do you say?", right: "Yes, no charge", wrong: ["Yes, for $2 more", "No, the plate comes as it is", "Yes, for $5 more"], why: "Steak & Frites: salad instead of fries, no charge." },
  { id: "burger-salad", prompt: "A guest wants salad instead of fries on the Oklahoma Burger. What do you say?", right: "Yes, for $2 more", wrong: ["Yes, no charge", "No, the plate comes as it is", "Yes, for $5 more"], why: "Oklahoma Burger: salad instead of fries, +$2." },
  { id: "prawn-fries", prompt: "A guest wants fries instead of the crisps on the Prawn Roll. What do you say?", right: "No swap, but they can add fries as a side", wrong: ["Yes, no charge", "Yes, for $2 more", "Go and ask the kitchen"], why: "Only the steak and the burger swap a side. Every other plate comes as it is. Add a side." },
  { id: "off-menu", prompt: "A guest asks for roasted potatoes instead of fries. What do you say?", right: "Sorry, we don't do that. Offer something from the sides list", wrong: ["Go and ask the chef", "Yes, for $2 more", "Yes, no charge"], why: "If it is not on the menu the answer is no. Offer the sides list." },
  { id: "wombok-swap", prompt: "A guest wants the Wombok Chicken Salad without chicken. What can you offer?", right: "Grilled halloumi instead", wrong: ["Sirloin for $3 more", "Seared tuna for $3 more", "Nothing, it cannot change"], why: "Halloumi instead of the chicken. Sirloin and tuna are upstairs only." },
  { id: "benny-veg", prompt: "A vegetarian wants the Crumpet Benny. What do you say?", right: "No bacon or salmon, same price. Mushrooms or halloumi are a paid side", wrong: ["It cannot be vegetarian", "We swap the bacon for halloumi, no charge", "We swap the bacon for avo, no charge"], why: "No bacon or salmon, same price. Mushrooms or halloumi go on as a paid side." },
  { id: "vegan-dish", prompt: "A vegan guest asks what they can have. Which dish is vegan as it comes?", right: "Avo Toast", wrong: ["Pea Fritters", "Miso Scramble", "Whipped Yoghurt & Poached Pear"], why: "The Avo Toast is vegan as it comes. The Acai is vegan without the meringue." },
  { id: "acai-vegan", prompt: "A vegan guest wants the Acai. What do you say?", right: "Yes, without the meringue", wrong: ["Yes, as it comes", "No, it cannot be vegan", "Yes, without the banana"], why: "The meringue is egg. Leave it off and the Acai is vegan." },
  { id: "lox-df", prompt: "A dairy free guest wants the Lox Bagel. What do you say?", right: "Yes, without the cream cheese", wrong: ["No, it cannot be dairy free", "Yes, as it comes", "Yes, on gluten free bread"], why: "The dairy is the herb cream cheese. Leave it off." },
  { id: "eggs-df", prompt: "A dairy free guest orders Eggs Your Way. What changes?", right: "No butter on the toast", wrong: ["Nothing, it is already dairy free", "It cannot be dairy free", "Gluten free bread"], why: "The only dairy is the butter on the toast." },
  { id: "fish-grilled", prompt: "A gluten free guest asks for the Fish & Chips with the fish grilled. What do you say?", right: "Sorry, no. Offer the Grilled Barramundi without the roti", wrong: ["Yes, no charge", "Yes, for $2 more", "Go and ask the kitchen"], why: "We don't grill the fish instead. The Grilled Barramundi is gluten free without the roti." },
  { id: "fritters-gf", prompt: "A guest asks if the Pea Fritters are gluten free. What do you say?", right: "Yes, as they come", wrong: ["Only without the sweet chilli sauce", "No, there is flour in them", "Only on gluten free bread"], why: "Gluten free flour in the fritter and tamari in the sweet chilli." },
  { id: "burger-gf", prompt: "A gluten free guest wants the Oklahoma Burger. What do you say?", right: "Yes, on gluten free bread instead of the bun", wrong: ["No, it cannot be gluten free", "Yes, as it comes", "Yes, without the cheese"], why: "Gluten free bread instead of the seeded bun." },
  { id: "nicoise-veg", prompt: "A vegetarian wants the Niçoise with halloumi. What must you tell them?", right: "The dressing has anchovy. We can do lemon dressing instead", wrong: ["Nothing, halloumi makes it vegetarian", "It cannot be vegetarian", "The potatoes are cooked in butter"], why: "Tell them the dressing has anchovy. If that is a no, lemon dressing instead." },
  { id: "nicoise-vegan", prompt: "A vegan guest wants the Niçoise. What do you say?", right: "Yes: avo instead of the tuna, $3 less, and the lemon dressing instead of the anchovy one", wrong: ["No, it cannot be vegan", "Yes, with halloumi instead of the tuna", "Yes, as it comes without the tuna"], why: "Avo instead of the tuna, $3 less, and the lemon dressing instead of the anchovy one. Halloumi is dairy." },
  { id: "tuna-done", prompt: "A guest wants the tuna on the Niçoise cooked through. What do you say?", right: "Yes, we can cook it well done", wrong: ["No, it only comes rare", "Have the Pressed Tuna instead", "Go and ask the chef"], why: "Seared rare is how it comes. Well done if they ask. The Pressed Tuna is raw and cannot be cooked." },
  { id: "card-no", prompt: "The card says No for gluten free. The guest asks if the kitchen can do it anyway. What do you do?", right: "It is a no. Offer a dish the card says Yes or Can be for", wrong: ["Go and ask the chef", "Say yes and tell the kitchen", "Tell them to order it and see"], why: "If the card says No, it is a no. Offer a dish that says Yes or Can be." },
]

const PLACE_DECOYS = ["Thailand", "Tasmania", "Vietnam", "Western Australia", "Norway"]

const ALLERGY_WORD: Partial<Record<Allergen, string>> = {
  PEANUT: "peanuts",
  CRUSTACEAN: "shellfish",
  FISH: "fish",
  SESAME: "sesame",
  TREE_NUT: "tree nuts",
}

/** Words that find the sentence in a dish's "where" saying which part carries the allergen. */
const ALLERGY_TRACE: Partial<Record<Allergen, RegExp>> = {
  PEANUT: /peanut/i,
  CRUSTACEAN: /shellfish|prawn|crab|shrimp|crustacean/i,
  FISH: /\bfish\b|anchov|worcestershire/i,
  SESAME: /sesame/i,
  TREE_NUT: /tree nut|\bnuts\b|walnut|almond|macadamia|pistachio|hazelnut|cashew|pecan/i,
}

/** The sentence of "where" that says why the dish has this allergen (Chloe, 27 Dec 2026: "What's this with Guzzy?"). */
export function allergyReason(i: Pick<MenuItem, "where">, a: Allergen): string {
  const re = ALLERGY_TRACE[a]
  if (!re || !i.where) return ""
  return i.where.split(/(?<=\.)\s+/).find((x) => re.test(x)) ?? ""
}

const GF_OPTIONS = ["It is already gluten free", "Yes, ask for the gluten free option", "No"]

/** The same three answers for vegetarian, vegan and dairy free. */
export const dietOptions = (k: DietKey) => [`It is already ${DIET_NAME[k].toLowerCase()}`, "Yes, with a change", "No"]
const DIET_ANSWER = { yes: 0, can: 1, no: 2 } as const

/**
 * Dish and diet pairs worth asking: every Yes and Can be, and a No only
 * where the card gives the reason (the cream in the Miso Scramble). Gluten
 * free has its own question. Kids boards and the Roti Canai's V are left out.
 */
export function dietPairs(items: MenuItem[] = ITEMS): { item: MenuItem; key: DietKey }[] {
  const out: { item: MenuItem; key: DietKey }[] = []
  for (const item of items) {
    if (item.section === "Kids") continue
    for (const key of ["V", "VE", "DF"] as DietKey[]) {
      if (key === "V" && V_AS_PRINTED.includes(item.slug)) continue
      const c = item.can[key]
      if (c.is !== "no" || (key === "DF" && c.how)) out.push({ item, key })
    }
  }
  return out
}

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
const upsellText = (u: { name: string; price: string }) => `${u.name} ${u.price}`

const food = (offer: string) => offer.replace(/\s*\+?\$.*$/, "").trim().toLowerCase().split(" ").pop()!.replace(/s$/, "")

/**
 * The gluten free question follows the card's own answer, and is only asked
 * where that answer and the allergens agree: Yes with no gluten listed, Can
 * be or No with gluten listed. Disputed menu tags and kids boards are left out.
 */
function gfAnswer(i: MenuItem): 0 | 1 | 2 | null {
  const gluten = i.contains.includes("GLUTEN") || i.contains.includes("WHEAT")
  if (MENU_TAG_DISPUTED.includes(i.slug) || i.section === "Kids") return null
  if (i.can.GF.is === "yes") return gluten ? null : 0
  return gluten ? (i.can.GF.is === "can" ? 1 : 2) : null
}

/** Everything the card says is on or can go on the plate. */
const plateText = (i: MenuItem) => [i.say, i.swap ?? "", ...Object.values(i.can).map((c) => c.how ?? "")].join(" ")

function mentions(item: MenuItem, a: Allergen): boolean {
  return item.contains.includes(a) || !!item.optional?.some((o) => o.allergen === a)
}

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function buildQuiz(seed: number, items: MenuItem[] = ITEMS, level: number = 1): Question[] {
  const rand = rng(seed)
  const out: Question[] = []
  // Level 1 deals in the order and numbers it always has, so an old seed is the same quiz.
  const mix = (levelOf(level) ?? LEVELS[0]).mix

  for (const f of shuffled(RULE_QUESTIONS, rand).slice(0, mix.rule)) {
    out.push(ask(`rule:${f.id}`, f.prompt, f.right, f.wrong, f.why, rand))
  }
  for (const f of shuffled(HOUSE_QUESTIONS, rand).slice(0, mix.house)) {
    out.push(ask(`house:${f.id}`, f.prompt, f.right, f.wrong, f.why, rand))
  }

  const withOrigin = shuffled(items.filter((i) => i.origin), rand)
  for (const i of withOrigin.slice(0, mix.from)) {
    const others = items.filter((o) => o.origin && o.slug !== i.slug).map((o) => o.origin!.where)
    const wrong = shuffled([...new Set([...others, ...PLACE_DECOYS])].filter((w) => w !== i.origin!.where), rand)
    out.push(ask(`from:${i.slug}`, `Where do we get ${i.origin!.what} from?`, i.origin!.where, wrong, fromText(i) || i.origin!.where, rand))
  }

  // The add-on to offer every time (Chloe, 26 Dec 2026: prioritise upsell). Two a quiz.
  const offers = [...new Set(items.flatMap((i) => (i.upsell ? [upsellText(i.upsell)] : [])))]
  for (const i of shuffled(items.filter((x) => x.upsell), rand).slice(0, mix.add)) {
    const right = upsellText(i.upsell!)
    const mine = new Set([right, ...i.add].map(food))
    // A food already on the plate (the Benny's salmon or bacon) is not a wrong answer either.
    const onPlate = (a: string) => new RegExp(`\\b${food(a).replace(/[^a-z]/g, "")}`, "i").test(plateText(i))
    const wrong = shuffled(offers.filter((a) => !mine.has(food(a)) && !onPlate(a)), rand)
    const seen = new Set<string>()
    const distinct = wrong.filter((w) => (seen.has(food(w)) ? false : (seen.add(food(w)), true)))
    out.push(ask(`add:${i.slug}`, `What do you offer to add to the ${i.name}?`, right, distinct, `Add: ${right}. Then the drink.`, rand))
  }

  // Which of our wines goes with it (Chloe, 26 Dec 2026). One a quiz.
  for (const i of shuffled(items.filter((x) => wineByName(x.drink.wine)), rand).slice(0, mix.wine)) {
    const w = wineByName(i.drink.wine)!
    // Never mark wrong a wine the Wine tab calls great with this dish (its hand picks).
    const wrong = shuffled(WINES.filter((o) => o.name !== w.name && o.group !== w.group && !o.also?.includes(i.slug)), rand).map((o) => o.name)
    out.push(ask(`wine:${i.slug}`, `Which of our wines do you pair with the ${i.name}?`, w.name, wrong, `${w.name}: ${w.taste}. ${i.drink.bar ? `From the bar: ${i.drink.bar}. ` : ""}Without alcohol: ${i.drink.soft}.`, rand))
  }

  for (const i of shuffled(items.filter((x) => gfAnswer(x) !== null), rand).slice(0, mix.gf)) {
    const answer = gfAnswer(i)!
    const how = i.can.GF.how
    const why = answer === 0 ? (how ?? "Gluten free as it comes.") : answer === 1 ? how! : `No gluten free version. ${how ?? "It has gluten."}`
    out.push({ id: `gf:${i.slug}`, prompt: `Can the ${i.name} be made gluten free?`, options: GF_OPTIONS, answer, why })
  }

  for (const { item, key } of shuffled(dietPairs(items), rand).slice(0, mix.diet)) {
    const c = item.can[key]
    const name = DIET_NAME[key].toLowerCase()
    const why = c.is === "yes" ? (c.how ?? `${DIET_NAME[key]} as it comes.`) : c.is === "can" ? c.how! : `No ${name} version. ${c.how ?? ""}`.trim()
    out.push({ id: `diet:${key}:${item.slug}`, prompt: `A ${name} guest wants the ${item.name}. Can they have it?`, options: dietOptions(key), answer: DIET_ANSWER[c.is], why })
  }

  const allergens = mix.allergen > 0 ? shuffled(Object.keys(ALLERGY_WORD) as Allergen[], rand) : []
  let asked = 0
  for (const a of allergens) {
    const has = shuffled(items.filter((i) => i.contains.includes(a)), rand)
    const clear = shuffled(items.filter((i) => !mentions(i, a)), rand)
    if (has.length === 0 || clear.length < 3) continue
    out.push(ask(`allergen:${a}:${has[0].slug}`, `A guest is allergic to ${ALLERGY_WORD[a]}. Which dish has it?`, has[0].name, clear.map((i) => i.name), `The ${has[0].name} has ${ALLERGY_WORD[a]}. ${allergyReason(has[0], a)} Put the allergy on the order so the kitchen sees it.`.replace(/\s+/g, " "), rand))
    if (++asked >= mix.allergen) break
  }

  for (const i of shuffled(items.filter((x) => x.photo), rand).slice(0, mix.photo)) {
    const same = shuffled(items.filter((o) => o.slug !== i.slug && o.section === i.section), rand)
    const rest = shuffled(items.filter((o) => o.slug !== i.slug && o.section !== i.section), rand)
    out.push(ask(`photo:${i.slug}`, "Which dish is this?", i.name, [...same, ...rest].map((o) => o.name), i.say, rand, i.photo))
  }

  // The wine list itself (levels 3 and 4): how it tastes, and what a glass costs.
  // Dealt after everything level 1 deals, so level 1 is untouched.
  if (mix.wineTaste > 0 || mix.winePrice > 0) {
    const paired = new Set(out.filter((q) => q.id.startsWith("wine:")).map((q) => q.options[q.answer]))
    const list = shuffled(WINES.filter((w) => !paired.has(w.name)), rand)
    for (const w of list.slice(0, mix.wineTaste)) {
      // Wrong answers come from the other kinds of wine, so two near-alike whites are never both on the card.
      const others = shuffled(WINES.filter((o) => o.group !== w.group && o.taste !== w.taste), rand).map((o) => sentence(o.taste))
      out.push(ask(`winetaste:${w.name}`, `A guest asks what the ${w.name} tastes like. What do you say?`, sentence(w.taste), others, `${sentence(w.taste)}. ${w.group}: ${w.grape}, from ${w.region}.`, rand))
    }
    const byGlass = list.slice(mix.wineTaste).filter((w) => w.glass)
    for (const w of byGlass.slice(0, mix.winePrice)) {
      const others = shuffled([...new Set(WINES.flatMap((o) => (o.glass && o.glass !== w.glass ? [o.glass] : [])))], rand)
      out.push(ask(`wineprice:${w.name}`, `How much is a glass of the ${w.name}?`, `$${w.glass}`, others.map((g) => `$${g}`), `${winePrice(w)}.`, rand))
    }
  }

  return shuffled(out, rand)
}

export function publicQuiz(seed: number, level: number = 1): PublicQuestion[] {
  // The built id can name the right dish (allergen:FISH:<slug>), so the
  // browser gets a plain position instead.
  return buildQuiz(seed, ITEMS, level).map(({ prompt, photo, options }, n) => ({ id: `q${n + 1}`, prompt, photo, options }))
}

export interface Marked {
  score: number
  total: number
  passed: boolean
  rows: { prompt: string; chosen: string | null; right: string; ok: boolean; why: string }[]
}

/** Marks a finished quiz. Anything not answered, or out of range, is wrong. */
export function markQuiz(seed: number, answers: unknown, level: number = 1): Marked {
  const quiz = buildQuiz(seed, ITEMS, level)
  const given = Array.isArray(answers) ? answers : []
  const rows = quiz.map((q, n) => {
    const pick = given[n]
    const valid = Number.isInteger(pick) && pick >= 0 && pick < q.options.length
    return { prompt: q.prompt, chosen: valid ? q.options[pick as number] : null, right: q.options[q.answer], ok: valid && pick === q.answer, why: q.why }
  })
  const score = rows.filter((r) => r.ok).length
  return { score, total: rows.length, passed: score >= (levelOf(level) ?? LEVELS[0]).pass, rows }
}
