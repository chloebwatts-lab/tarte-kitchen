/**
 * Recipe cards: fix the 23 Dec 2026 import errors from the chef's book.
 *
 * Source: the read-only recipe card audit of 23 Dec 2026, which compared every
 * card with the chefs' written recipes (the Beach House Recipe Book, the 2022
 * and Beach House pastry sheets, the Archive recipe PDFs, the cocktails PDF),
 * plus the head chef's rulings the same day:
 *   - Mustard Compound Butter is butter, red chilli, Dijon, golden shallot and
 *     parsley (no flour, no Hot English mustard).
 *   - Entrecote Sauce BH follows the book: walnuts, anchovies, Worcestershire,
 *     tarragon, 20 yolks; no BBQ sauce, figs, rice wine or sherry vinegar.
 *   - Tamari (gluten free) in place of soy sauce in Braised Chuck, Chilli Sauce
 *     and Rendang Curry.
 *   - The "Corn flour" record is maize (gluten free), and the arrowroot
 *     biscuit record is the Leda gluten free biscuit (both from the invoices).
 *
 * Everything runs in ONE database transaction:
 *   1. Ingredient records: Corn flour and the arrowroot biscuits lose WHEAT and
 *      GLUTEN. New records for products the cards need, priced from the latest
 *      invoice line in InvoiceLineItem, with invoice-description mappings so
 *      later invoices keep the price current.
 *   2. PreparationItem lines: every edit names the line it expects (position,
 *      ingredient or sub-card, quantity, unit) and the run stops if a card has
 *      moved on since the audit.
 *   3. Every card whose lines changed is recosted through the app's own
 *      recalculateFromPreparation (src/lib/actions/ingredients.ts), smallest
 *      sub-recipes first. That recosts the card, every card above it and every
 *      dish that uses them. No cost is set by hand.
 *   4. Prints a before and after for every fixed card, every card above it and
 *      every dish, with allergens, and stops (rolls back) if a fixed card ends
 *      with a zero batch cost or a zero-cost line on a priced ingredient.
 *
 * Usage (DATABASE_URL must point at the database to fix):
 *   npx tsx scripts/fix-recipe-cards-20261223.ts             dry run: runs it all, prints, rolls back
 *   npx tsx scripts/fix-recipe-cards-20261223.ts --baseline  recost the same cards with no edits, rolled back (shows drift)
 *   npx tsx scripts/fix-recipe-cards-20261223.ts --apply     writes
 */
import { PrismaClient } from "../src/generated/prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"
import { Pool } from "pg"

const APPLY = process.argv.includes("--apply")
const BASELINE = process.argv.includes("--baseline")
if (APPLY && BASELINE) throw new Error("--apply and --baseline together make no sense")

const pool = new Pool({ connectionString: process.env.DATABASE_URL })
const real = new PrismaClient({ adapter: new PrismaPg(pool) })

// The app's `db` (src/lib/db.ts) uses globalThis.prisma when it is set. Point it
// at whichever client is current, so the app's own recalculation runs inside
// this script's transaction (and is rolled back with it on a dry run).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let current: any = real
;(globalThis as unknown as { prisma: unknown }).prisma = new Proxy(
  {},
  {
    get(_t, prop) {
      const v = current[prop as string]
      return typeof v === "function" ? v.bind(current) : v
    },
  }
)

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------

const I = {
  saltedButter: "cmn8ccer200e616qzwbqhl3tt",
  chilliRed: "cmn8ccder004b16qz876pxlev",
  flatParsley: "cmn8ccdu7006s16qznmtbwssr",
  pizzaFlour: "cmn8cceht00cd16qzlfxe3emd",
  dijon: "cmn8ccdpu005z16qz2up6s4h4",
  eshallotGolden: "cmn8ccdsk006g16qzwin225ba",
  bbqSauce: "cmn8cccmq001s16qz917ou9p5",
  tarragon: "cmn8ccf3o00gb16qzvjvgb3vh",
  sage: "cmn8cceqk00e216qz31hpan3x",
  dryFigs: "cmn8ccdr6006616qzrpdcjf0j",
  walnut: "cmn8ccf8900he16qzoyk2t5rf",
  riceWineVinegar: "cmn8cceoj00do16qzd1hp5l4r",
  anchoviesTin: "cmn8ccc8f000t16qzrrvsisl6",
  sherryVinegar: "cmn8cceue00ep16qz2hl01jid",
  worcestershire: "cmn8ccfbi00i216qzxwuojbsy",
  eggYolk: "cmn8ccdry006a16qzd812bt6x",
  balsamic: "cmn8cccj3001k16qzxt53lqvs",
  tahini: "cmn8ccf3800g716qz79b934oj",
  wholemealFlour: "cmn8ccei100cg16qzen7fnosh",
  sumac: "cmn8ccf2000fx16qzr3c07whz",
  water: "cmn8ccf8h00hf16qzp111hwwi",
  liquidSmoke: "cmqafvs6v0000ujq0w33hafd4",
  chilliFlakes: "cmn8ccdf8004d16qz1kj5rrsn",
  cuminPowder: "cmn8ccdos005r16qzxdnylhe6",
  corianderSeeds: "cmn8ccdlb005816qzpmozxk83",
  cornFlour: "cmn8ccdlp005a16qz5ettqeq4",
  sesameSeeds: "cmn8ccetv00em16qzsbus40yh",
  saffron: "cmn8cceqg00e116qzml1ovcc3",
  saltFlakes: "cmn8ccetf00ei16qzsocqx65i",
  sourdoughWhite: "cmn8ccez300fa16qz1mdo57w2",
  cashew: "cmn8ccd57003h16qzyhvpriny",
  hazelnutWhole: "cmn8cce0u008816qzot8c0eyr",
  cornSyrup: "cmn8ccdm1005c16qzgh0ifr6z",
  cocoaVeliche: "cmn8ccdim004u16qz7zw2m3kp",
  slipperBug: "cmimp0019d2eb389620003",
  cognac: "cmqablcxk000276q0290yqmkw",
  bakersFlour: "cmn8ccchy001h16qzd99l3yk2",
  gfPlainFlour: "cmn8ccehz00cf16qzx8jjezqn",
  gingerPowder: "cmn8ccdxa007g16qz7isz21np",
  ginger: "cmn8ccdx7007f16qzomqve5d5",
  grapeseedOil: "cmn8ccdy4007o16qzn3sdkfyl",
  beefSkirt: "cmn8cccq2002316qz9ackse2y",
  soySauce: "cmn8cceze00fc16qzjkzlwmey",
  tamari: "cmn8ccerq00eb16qzlllz9olb",
  arrowrootBiscuits: "cmn8cccr7002716qzqe5s19nv",
  gcEggs: "cmn8ccdwm007916qzosd7ljjv",
  bagelSeasoning: "cmn8ccchi001g16qzwmxu3fge",
  lemongrass: "cmn8cce5e009e16qzm8ndj9g1",
  passata: "cmn8cceew00bo16qz4bwh9ad6",
  coriander: "cmn8ccdl6005716qzqbvemxxu",
  heirloomTomato: "cmn8ccf5e00gm16qzxinaxdvg",
  thyme: "cmn8ccf3y00gd16qz8efaje47",
  limeJuice: "cmn8cce6b009j16qzg2s1w0j3",
  orangeJuiceHouse: "cmqajoss20001zjq08elvz997",
  cucumber: "cmn8ccdop005q16qzs734ytmm",
  lemonJuice: "cmn8cce4l009816qziv1pk29j",
  oliveOilFino: "cmn8cceb200ax16qzyoeb56yv",
  evoo: "cmn8cceb800az16qz36j5prxg",
  tableSalt: "cmn8ccf3400g616qzc5i2k5g2",
  blackPepper: "cmn8cccrt002916qz50nmrlz0",
  condensedMilk: "cmn8ccdk5005216qz0ryvd28g",
  lemonCompound: "cmn8cce4b009616qzmwnpe09j",
  bagelEverything: "cmn8cccgz001f16qzu0k0bce2",
  aperol: "ing_aperol",
  cinnamon: "cmn8ccdi6004p16qzlnw5sher",
  chips: "cmn8ccdfp004f16qzvbzp9fk2",
  kingBrown: "cmn8ccea100aj16qz2u8q5m1r",
}

const P = {
  thaiBasePaste: "cmn8ccfo300mo16qzweiout7g",
  herbedCreamCheese: "cmn8ccfi100ke16qz295vk30s",
  baconJam: "cmn8ccfcu00ii16qz5rgjmnej",
}

/** Ingredient records with wrong allergens. */
const RECORD_FIXES = [
  {
    id: I.cornFlour,
    expectName: "Corn flour",
    removeAllergens: ["WHEAT", "GLUTEN"],
    rename: null as string | null,
    note: "Maize cornflour, gluten free (Bidfood CORNFLOUR MAIZE CATERERS 5kg). WHEAT and GLUTEN removed 23 Dec 2026.",
  },
  {
    id: I.arrowrootBiscuits,
    expectName: "Biscuits Arrowroot",
    removeAllergens: ["WHEAT", "GLUTEN"],
    rename: "Biscuits Arrowroot gluten free (Leda)",
    note: "This is the Leda gluten free arrowroot biscuit (every invoice line on this record is BISCUITS ARROWROOT EGG DAIRY GLUTEN FREE LEDA 8x205gr). WHEAT and GLUTEN removed 23 Dec 2026.",
  },
]

/**
 * New ingredient records. Price = unit price on the latest invoice line from
 * that supplier whose description contains `like`; one invoice unit holds
 * `perUnitBase` g (or ml).
 */
type NewRecord = {
  key: string
  name: string
  category: string
  baseUnitType: "WEIGHT" | "VOLUME"
  supplier: string
  like: string
  purchaseQuantity: number
  purchaseUnit: string
  perUnitBase: number
  allergens: string[]
  note: string
}
const NEW: NewRecord[] = [
  { key: "chuck", name: "Beef chuck roll", category: "MEAT", baseUnitType: "WEIGHT", supplier: "Marrow Meats", like: "Oakey Chuck Roll", purchaseQuantity: 1, purchaseUnit: "kg", perUnitBase: 1000, allergens: [], note: "Diced for Braised Chuck. Trim waste not known, set at 0." },
  { key: "greenCurryPaste", name: "Green curry paste (Maeploy 1 kg)", category: "CONDIMENT", baseUnitType: "WEIGHT", supplier: "Bidfood", like: "PASTE CURRY GREEN MAEPLOY", purchaseQuantity: 1, purchaseUnit: "kg", perUnitBase: 1000, allergens: ["CRUSTACEAN"], note: "Crustacean set on the safe side: Mae Ploy curry pastes list shrimp paste. Check the tub label." },
  { key: "citricAcid", name: "Citric acid", category: "DRY_GOOD", baseUnitType: "WEIGHT", supplier: "Bidfood", like: "CITRIC ACID", purchaseQuantity: 1, purchaseUnit: "kg", perUnitBase: 1000, allergens: [], note: "" },
  { key: "darkCherries", name: "Cherries dark pitted in juice (3 kg can)", category: "FRUIT", baseUnitType: "WEIGHT", supplier: "Bidfood", like: "CHERRIES DARK PITTED", purchaseQuantity: 3, purchaseUnit: "kg", perUnitBase: 3000, allergens: [], note: "Cherry pie filling: 1 can, drained overnight; the juice goes into the filling." },
  { key: "sourCherriesCan", name: "Sour cherries pitted (4.25 kg can)", category: "FRUIT", baseUnitType: "WEIGHT", supplier: "Fermex", like: "SOUR CHERRY PITTED 4.25KG", purchaseQuantity: 4.25, purchaseUnit: "kg", perUnitBase: 4250, allergens: [], note: "" },
  { key: "sourCherriesFrozen", name: "Sour cherries pitted frozen (1 kg)", category: "FROZEN", baseUnitType: "WEIGHT", supplier: "Fermex", like: "CHERRY SOUR PITTED FROZEN", purchaseQuantity: 1, purchaseUnit: "kg", perUnitBase: 1000, allergens: [], note: "" },
  { key: "pectinYellow", name: "Pectin yellow", category: "DRY_GOOD", baseUnitType: "WEIGHT", supplier: "Eustralis", like: "Pectin Yellow", purchaseQuantity: 1, purchaseUnit: "kg", perUnitBase: 1000, allergens: [], note: "Jam pectin (15 g per 1 kg raspberry)." },
  { key: "sodaWater", name: "Soda water (1.1 l)", category: "OTHER", baseUnitType: "VOLUME", supplier: "Bidfood", like: "SODA WATER", purchaseQuantity: 1.1, purchaseUnit: "l", perUnitBase: 1100, allergens: [], note: "" },
]

// ---------------------------------------------------------------------------
// Card fixes
// ---------------------------------------------------------------------------

/** A line: `ing` (an id from I, or "new:<key>"), `sub` (a card id), or neither (a broken import link). */
type L = { ing?: string; sub?: string; qty: number; unit: string }
type Edit = { at: number; from: L; to: L | "delete" }
type CardFix = {
  id: string
  name: string
  section: "allergen" | "quantity" | "link" | "note"
  edits?: Edit[]
  adds?: L[]
  yield?: { quantity?: number; weightGrams?: number }
  rename?: string
  method?: { find: string; replace: string }
  why: string
}

const TAMARI_NOTE = { find: "Tamari, not tamari", replace: "Tamari, not soy sauce" }

const CARDS: CardFix[] = [
  // ---- allergen change or allergen risk ----------------------------------
  {
    id: "cmn8ccfkj00l516qzk8s75qd3", name: "Mustard Compound Butter", section: "allergen",
    edits: [{ at: 3, from: { ing: I.pizzaFlour, qty: 550, unit: "g" }, to: { ing: I.dijon, qty: 550, unit: "g" } }],
    adds: [{ ing: I.eshallotGolden, qty: 100, unit: "g" }],
    yield: { quantity: 1450, weightGrams: 1450 },
    why: "Head chef 23 Dec: butter, red chilli, Dijon, golden shallot, parsley. Pizza flour was an import error. Shallot at the chilli's weight; yield is the sum of the lines.",
  },
  {
    id: "cmn8ccfgr00k116qzcde38a3o", name: "Entrecote Sauce BH", section: "allergen",
    edits: [
      { at: 2, from: { ing: I.bbqSauce, qty: 200, unit: "ml" }, to: { ing: I.tarragon, qty: 200, unit: "g" } },
      { at: 4, from: { ing: I.sage, qty: 1, unit: "ea" }, to: { ing: I.sage, qty: 60, unit: "g" } },
      { at: 6, from: { ing: I.dryFigs, qty: 100, unit: "g" }, to: { ing: I.walnut, qty: 100, unit: "g" } },
      { at: 7, from: { ing: I.riceWineVinegar, qty: 600, unit: "ml" }, to: { ing: I.anchoviesTin, qty: 600, unit: "g" } },
      { at: 10, from: { ing: I.eggYolk, qty: 340, unit: "g" }, to: { ing: I.eggYolk, qty: 20, unit: "ea" } },
      { at: 13, from: { ing: I.sherryVinegar, qty: 100, unit: "ml" }, to: { ing: I.worcestershire, qty: 100, unit: "ml" } },
    ],
    why: "Book p36: tarragon 200 g, sage 60 g, walnuts 100 g, anchovies 600 g, 20 yolks, Worcestershire 100 g.",
  },
  {
    id: "cmn8ccfmw00m516qzakt6kieh", name: "Smoked Hummus", section: "allergen",
    edits: [
      { at: 1, from: { ing: I.balsamic, qty: 1000, unit: "g" }, to: { ing: I.tahini, qty: 1000, unit: "g" } },
      { at: 4, from: { ing: I.wholemealFlour, qty: 20, unit: "g" }, to: { ing: I.sumac, qty: 20, unit: "g" } },
    ],
    adds: [{ ing: I.water, qty: 1000, unit: "ml" }, { ing: I.liquidSmoke, qty: 1, unit: "ml" }],
    why: "Book p7: tahini 1000 g, sumac 20 g, iced water 1 l, 20 drops smoking liquid (about 1 ml).",
  },
  {
    id: "cmn8ccfok00mw16qzj4uc18d0", name: "Zaatar", section: "allergen",
    edits: [
      { at: 0, from: { ing: I.chilliFlakes, qty: 500, unit: "g" }, to: { ing: I.cuminPowder, qty: 500, unit: "g" } },
      { at: 1, from: { ing: I.cuminPowder, qty: 800, unit: "g" }, to: { ing: I.corianderSeeds, qty: 800, unit: "g" } },
      { at: 2, from: { ing: I.cornFlour, qty: 2800, unit: "g" }, to: { ing: I.sesameSeeds, qty: 2800, unit: "g" } },
      { at: 3, from: { ing: I.wholemealFlour, qty: 150, unit: "g" }, to: { ing: I.sumac, qty: 150, unit: "g" } },
      { at: 5, from: { ing: I.saffron, qty: 3, unit: "g" }, to: { ing: I.saltFlakes, qty: 300, unit: "g" } },
    ],
    why: "Book p8: cumin 500 g, coriander seeds 800 g, sesame 2800 g, sumac 150 g, salt flakes 300 g. Chilli flakes stay for the Aleppo pepper (no Aleppo record).",
  },
  {
    id: "cmn8ccfdj00is16qzu3qpt5b0", name: "Bread Crisps", section: "allergen",
    edits: [{ at: 1, from: { ing: I.saffron, qty: 20, unit: "g" }, to: "delete" }],
    adds: [{ ing: I.sourdoughWhite, qty: 1000, unit: "g" }],
    why: "Book p9: overnight sourdough, olive oil, salt flakes (no weights). Saffron was an import error. Sourdough at the 1000 g yield.",
  },
  {
    id: "cmn8ccfhm00kb16qzzz8wxwhf", name: "Hazelnut Sauce", section: "allergen",
    edits: [
      { at: 0, from: { ing: I.cashew, qty: 3000, unit: "g" }, to: { ing: I.hazelnutWhole, qty: 3000, unit: "g" } },
      { at: 2, from: { ing: I.cornSyrup, qty: 60, unit: "g" }, to: { ing: I.cocoaVeliche, qty: 60, unit: "g" } },
    ],
    why: "Book p11: 3000 g roasted skinned hazelnut, 60 g cocoa powder.",
  },
  {
    id: "cmn8ccfd600in16qzcb79y5vv", name: "Bisque", section: "allergen",
    adds: [{ ing: I.slipperBug, qty: 200, unit: "g" }, { ing: I.cognac, qty: 800, unit: "ml" }],
    why: "Book p40: 200 g lobster tail (the house lobster record, as on the Lobster Roll), 800 g cognac. Lobster stock left off: no lobster heads record or invoice.",
  },
  {
    id: "cmn8ccfkh00l416qz8ujk8rfo", name: "Mushroom Mix", section: "allergen",
    edits: [{ at: 3, from: { ing: I.bbqSauce, qty: 30, unit: "g" }, to: { ing: I.tarragon, qty: 30, unit: "g" } }],
    why: "Book p50 and the Archive mushroom mix both have tarragon, neither has BBQ sauce. Only this line; the rest waits for the chef.",
  },
  {
    id: "new_pea_halloumi_01", name: "Pea Halloumi Fritters", section: "allergen",
    edits: [{ at: 8, from: { ing: I.bakersFlour, qty: 1.5, unit: "kg" }, to: { ing: I.gfPlainFlour, qty: 1.5, unit: "kg" } }],
    why: "Book p21: 1.5 kg GF flour. Beach House buys plain gluten free flour (Baking Tec / White Wing), which is this record.",
  },
  {
    id: "cmn8ccfnb00mb16qz0797wkqq", name: "Sweet Chilli Sauce", section: "allergen",
    edits: [{ at: 5, from: { ing: I.gingerPowder, qty: 30, unit: "g" }, to: { ing: I.ginger, qty: 30, unit: "g" } }],
    adds: [{ ing: I.grapeseedOil, qty: 60, unit: "ml" }],
    method: TAMARI_NOTE,
    why: "Book p15: 30 g minced (fresh) ginger, 60 g grapeseed oil. Cornflour is maize (record fixed).",
  },
  {
    id: "cmn8ccfdf00iq16qzc2xpbzfs", name: "Braised Chuck", section: "allergen",
    edits: [
      { at: 0, from: { ing: I.beefSkirt, qty: 16, unit: "kg" }, to: { ing: "new:chuck", qty: 16, unit: "kg" } },
      { at: 1, from: { ing: I.soySauce, qty: 1100, unit: "ml" }, to: { ing: I.tamari, qty: 1100, unit: "ml" } },
    ],
    why: "Book p17: 16 kg diced beef chuck (Oakey chuck roll from the invoices). Tamari per the head chef.",
  },
  {
    id: "cmn8ccfm100lu16qzq88wxq17", name: "Rendang Curry", section: "allergen",
    edits: [{ at: 3, from: { ing: I.soySauce, qty: 400, unit: "ml" }, to: { ing: I.tamari, qty: 400, unit: "ml" } }],
    why: "Tamari per the head chef. Rendang paste and olive oil left off: no paste record or invoice, no oil quantity.",
  },
  {
    id: "cmn8ccfeg00j316qz3a6jn11t", name: "Chilli Sauce", section: "allergen",
    edits: [{ at: 2, from: { ing: I.soySauce, qty: 350, unit: "ml" }, to: { ing: I.tamari, qty: 350, unit: "ml" } }],
    yield: { weightGrams: 11350 },
    why: "Book p38: 350 g tamari. Batch weighs 2 kg + 6 l + 350 g + 3 kg = 11,350 g, not 75,000 g.",
  },
  {
    id: "new_pork_sausroll_01", name: "Pork and Pineapple Sausage Roll", section: "allergen",
    edits: [{ at: 7, from: { ing: I.flatParsley, qty: 40, unit: "g" }, to: { ing: I.flatParsley, qty: 80, unit: "g" } }],
    adds: [{ ing: I.gcEggs, qty: 4, unit: "ea" }, { ing: I.bagelSeasoning, qty: 100, unit: "g" }],
    why: "Archive recipe: 80 g parsley; egg wash and everything bagel mix are in the method with no amounts. Added at 4 eggs and 100 g a 46-roll batch so the egg and sesame show; chef to confirm the amounts.",
  },
  {
    id: "cmn8ccfh700k816qzntj9ely1", name: "Green Curry", section: "allergen",
    edits: [{ at: 0, from: { sub: P.thaiBasePaste, qty: 1, unit: "serve" }, to: { ing: "new:greenCurryPaste", qty: 1000, unit: "g" } }],
    why: "Book p3: 1 kg green curry paste. Beach House buys a 1 kg Maeploy green curry tub every week or two. Lemongrass and lime leaf left: their records are per bunch and per bag, the book counts stalks and leaves.",
  },
  // ---- quantities and cost only --------------------------------------------
  {
    id: "cmn8ccfit00kl16qzvjriw6iz", name: "Jalapeno Salsa", section: "quantity",
    edits: [{ at: 4, from: { ing: I.cuminPowder, qty: 150, unit: "g" }, to: { ing: I.corianderSeeds, qty: 150, unit: "g" } }],
    adds: [{ ing: I.passata, qty: 28000, unit: "ml" }, { ing: I.coriander, qty: 10, unit: "ea" }, { ing: I.water, qty: 1000, unit: "ml" }],
    why: "Book p4: 150 g coriander seeds, 40 passatas (the 700 ml Mutti bottles Beach House buys: 28 l), 10 bunches coriander, 1 l water.",
  },
  {
    id: "cmn8ccffe00jf16qz1y3rxw9j", name: "Confit Tomato", section: "quantity",
    edits: [
      { at: 0, from: { ing: I.heirloomTomato, qty: 3500, unit: "g" }, to: { ing: I.heirloomTomato, qty: 6250, unit: "g" } },
      { at: 4, from: { ing: I.thyme, qty: 1, unit: "ea" }, to: { ing: I.thyme, qty: 2.5, unit: "ea" } },
    ],
    why: "Book p16: 6250 g heirloom cherry tomatoes, 2.5 bunches thyme (the Thyme record is per bunch).",
  },
  {
    id: "cmn8ccff400jd16qz06ibgy2f", name: "Citrus Dressing", section: "quantity",
    edits: [{ at: 1, from: { ing: I.limeJuice, qty: 750, unit: "g" }, to: { ing: I.orangeJuiceHouse, qty: 750, unit: "ml" } }],
    why: "Book p1: 750 citrus juice (orange or grapefruit).",
  },
  {
    id: "cmn8ccfkw00lb16qz2kphq12z", name: "Parsley Oil", section: "quantity",
    edits: [{ at: 0, from: { ing: I.flatParsley, qty: 180, unit: "g" }, to: { ing: I.flatParsley, qty: 6, unit: "ea" } }],
    why: "Book p5: 6 bunches parsley (the record is per bunch, 80 g each, so 180 g was 2.25 bunches). Spinach left off: the book says 4 full hands, no weight.",
  },
  {
    id: "cmn8ccfmf00lz16qzjjo5wp2h", name: "Salmon Curing Mix", section: "quantity",
    rename: "Salt & Sugar Mix (Salmon Curing)",
    why: "Book p6: 1500 g salt and 900 g sugar is the salt and sugar mix; the curing mix itself is beetroot, orange zest and 240 g of this.",
  },
  {
    id: "cmn8ccfdh00ir16qz9nm0bbzc", name: "Braising Liquid", section: "quantity",
    edits: [{ at: 0, from: { ing: I.lemongrass, qty: 2, unit: "ea" }, to: { ing: I.lemongrass, qty: 165, unit: "g" } }],
    why: "Book p17: 165 g lemongrass. Galangal and olive oil left off: no galangal record or invoice, no oil quantity.",
  },
  {
    id: "cmn8ccfgd00jw16qzeavb0tqt", name: "Cucumber Dressing", section: "quantity",
    adds: [{ ing: I.cucumber, qty: 310, unit: "g" }],
    why: "Book p52: 310 g cucumber juice.",
  },
  {
    id: "cmn8ccfjf00kq16qzldg6xe79", name: "Lemon Dressing Recipe - Tarte", section: "quantity",
    edits: [
      { at: 0, from: { ing: I.lemonJuice, qty: 200, unit: "ml" }, to: { ing: I.lemonJuice, qty: 300, unit: "ml" } },
      { at: 1, from: { ing: I.oliveOilFino, qty: 700, unit: "ml" }, to: { ing: I.evoo, qty: 700, unit: "ml" } },
      { at: 2, from: { ing: I.dijon, qty: 40, unit: "g" }, to: { ing: I.dijon, qty: 15, unit: "g" } },
      { at: 4, from: { ing: I.tableSalt, qty: 5, unit: "g" }, to: { ing: I.tableSalt, qty: 1, unit: "g" } },
      { at: 5, from: { ing: I.blackPepper, qty: 5, unit: "g" }, to: { ing: I.blackPepper, qty: 0.5, unit: "g" } },
    ],
    why: "Book p53 (6 l: 1.8 l lemon, 4.2 l EVOO, 90 g Dijon, 6 g salt, 3 g pepper) per litre. Onion left: the book has half a french onion a litre, no weight.",
  },
  {
    id: "cmn8ccfcc00ic16qzk80fi2di", name: "Almond Cream Pastry", section: "quantity",
    edits: [{ at: 2, from: { ing: I.gcEggs, qty: 128, unit: "ea" }, to: { ing: I.gcEggs, qty: 2000, unit: "g" } }],
    why: "Beach House almond cream and the 2022 pastry sheet: 2000 g eggs (about 33), not 128 eggs.",
  },
  {
    id: "cmn8ccfky00lc16qzlt4jf9l7", name: "Passionfruit Curd", section: "quantity",
    edits: [{ at: 1, from: { ing: I.condensedMilk, qty: 6570, unit: "g" }, to: { ing: I.condensedMilk, qty: 7110, unit: "g" } }],
    adds: [{ ing: I.lemonCompound, qty: 12, unit: "g" }, { ing: "new:citricAcid", qty: 60, unit: "g" }],
    why: "Beach House passionfruit curd: 18 tins condensed milk (the tins bought are 395 g: 7110 g), 12 g lemon compound, 12 tsp citric acid (at 5 g a tsp).",
  },
  {
    id: "cmn8ccfeb00j116qz4tdx4iif", name: "Cherry Pie Filling Mixture", section: "quantity",
    adds: [
      { ing: "new:darkCherries", qty: 3000, unit: "g" },
      { ing: "new:sourCherriesFrozen", qty: 2000, unit: "g" },
      { ing: "new:sourCherriesCan", qty: 4250, unit: "g" },
      { ing: "new:citricAcid", qty: 7.5, unit: "g" },
    ],
    why: "2022 pastry sheet: 3000 g dark cherry (3 kg tin, drained), 2000 g frozen cherry, 4250 g sour cherry (tin), 2200 ml cherry juice (from the drained tins), 1.5 tsp citric acid (at 5 g a tsp).",
  },
  {
    id: "cmn8ccfju00ku16qz2ntbmcap", name: "Maple Bacon Bagel", section: "quantity",
    edits: [
      { at: 0, from: { ing: I.bagelEverything, qty: 100, unit: "ea" }, to: { ing: I.bagelEverything, qty: 1, unit: "ea" } },
      { at: 1, from: { sub: P.herbedCreamCheese, qty: 30, unit: "serve" }, to: { sub: P.herbedCreamCheese, qty: 30, unit: "g" } },
    ],
    why: "The Maple Bacon Bagel dish: 1 bagel and 30 g herbed cream cheese (30 serves was 4.5 kg).",
  },
  {
    id: "cmn8ccfdd00ip16qze0cjgz4o", name: "BLT", section: "quantity",
    edits: [
      { at: 0, from: { ing: I.sourdoughWhite, qty: 200, unit: "g" }, to: { ing: I.sourdoughWhite, qty: 170, unit: "g" } },
      { at: 3, from: { sub: P.baconJam, qty: 30, unit: "serve" }, to: { sub: P.baconJam, qty: 50, unit: "g" } },
    ],
    why: "The BLT dish: 170 g sourdough, 50 g bacon jam (30 serves was 4.5 kg).",
  },
  {
    id: "prep_spritz_01", name: "Aperol Spritz", section: "quantity",
    edits: [{ at: 0, from: { ing: I.aperol, qty: 90, unit: "ml" }, to: { ing: I.aperol, qty: 60, unit: "ml" } }],
    adds: [{ ing: "new:sodaWater", qty: 30, unit: "ml" }],
    method: { find: "90ml Aperol + 90ml Prosecco + splash soda", replace: "60ml Aperol + 90ml Prosecco + 30ml soda" },
    why: "Beach House cocktails recipe: 60 ml Aperol, 90 ml prosecco, 30 ml soda.",
  },
  {
    id: "cmn8ccflv00ls16qzlmcq0zp0", name: "Raspberry Jam - 1 Batch", section: "quantity",
    adds: [{ ing: "new:pectinYellow", qty: 15, unit: "g" }],
    why: "2022 pastry sheet: 15 g yellow pectin per 1000 g raspberry.",
  },
  {
    id: "cmn8ccfgb00jv16qz8a10y7g3", name: "Crumble", section: "quantity",
    edits: [{ at: 2, from: { ing: I.cinnamon, qty: 160, unit: "g" }, to: { ing: I.cinnamon, qty: 40, unit: "g" } }],
    why: "2022 pastry sheet: 16 tsp cinnamon for this batch, about 40 g.",
  },
  // ---- broken links from the import ----------------------------------------
  {
    id: "new_steak_frites_01", name: "Steak Frites", section: "link",
    edits: [{ at: 1, from: { qty: 150, unit: "g" }, to: { ing: I.chips, qty: 150, unit: "g" } }],
    why: "Empty import line: the shoestring fries.",
  },
  {
    id: "cmn8ccfcg00id16qztd8o8clr", name: "Almond cream Tarte Recipe", section: "link",
    edits: [{ at: 2, from: { qty: 35, unit: "ml" }, to: { ing: I.evoo, qty: 35, unit: "ml" } }],
    why: "Empty import line: extra virgin olive oil.",
  },
  {
    id: "cmn8ccfhy00kd16qzbtn5rxja", name: "Herb Dressing", section: "link",
    edits: [{ at: 5, from: { qty: 350, unit: "ml" }, to: { ing: I.evoo, qty: 350, unit: "ml" } }],
    why: "Empty import line: extra virgin olive oil.",
  },
  {
    id: "cmn8ccfn100m716qz6yalaknp", name: "Spiced Mushroom Mix", section: "link",
    edits: [{ at: 1, from: { qty: 30, unit: "ml" }, to: { ing: I.evoo, qty: 30, unit: "ml" } }],
    adds: [{ ing: I.kingBrown, qty: 2, unit: "kg" }],
    why: "Empty import line: extra virgin olive oil. The 2 kg king brown the import dropped.",
  },
  {
    id: "cmn8ccfnd00mc16qzhgd46eik", name: "tapenade", section: "link",
    edits: [{ at: 4, from: { qty: 50, unit: "ml" }, to: { ing: I.evoo, qty: 50, unit: "ml" } }],
    why: "Empty import line: extra virgin olive oil.",
  },
  // ---- method notes only ------------------------------------------------------
  { id: "cmn8ccfd200il16qzn5x0bm3e", name: "BBQ Sauce Recipe - Tarte", section: "note", method: TAMARI_NOTE, why: "Garbled note." },
  { id: "cmqajosyg0003zjq0drxx01cm", name: "Sesame-Miso Citrus Dressing", section: "note", method: TAMARI_NOTE, why: "Garbled note." },
]

/** Cards fixed through an ingredient record only (shown in the before and after). */
const RECORD_ONLY_CARDS = [{ id: "cmn8ccfe700iz16qzm3g3mqsl", name: "Cheesecake Base", why: "The arrowroot biscuit record is the Leda gluten free biscuit; WHEAT and GLUTEN off the record." }]

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Tx = any
const out: string[] = []
const say = (s = "") => { out.push(s); console.log(s) }
const n = (v: unknown) => Number(v)
const money = (v: unknown) => `$${n(v).toFixed(2)}`
const same = (a: unknown, b: number) => Math.abs(n(a) - b) < 1e-9

class Rollback extends Error {}

async function cardSnapshot(tx: Tx, id: string) {
  const p = await tx.preparation.findUnique({
    where: { id },
    include: { items: { include: { ingredient: true, subPreparation: true }, orderBy: { sortOrder: "asc" } } },
  })
  if (!p) return null
  return {
    name: p.name as string,
    method: (p.method ?? "") as string,
    yieldQuantity: n(p.yieldQuantity), yieldUnit: p.yieldUnit as string, yieldWeightGrams: n(p.yieldWeightGrams),
    batchCost: n(p.batchCost), costPerGram: n(p.costPerGram),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    lines: p.items.map((it: any) => ({
      sortOrder: it.sortOrder as number,
      qty: n(it.quantity), unit: it.unit as string, lineCost: n(it.lineCost),
      ingredientId: it.ingredientId as string | null, subId: it.subPreparationId as string | null,
      label: it.ingredient ? it.ingredient.name : it.subPreparation ? `[card] ${it.subPreparation.name}` : "[empty import link]",
      priced: it.ingredient ? n(it.ingredient.purchasePrice) > 0 : it.subPreparation ? n(it.subPreparation.batchCost) > 0 : false,
    })),
  }
}

async function allergensOf(tx: Tx, id: string, seen = new Set<string>()): Promise<Set<string>> {
  const acc = new Set<string>()
  if (seen.has(id)) return acc
  seen.add(id)
  const items = await tx.preparationItem.findMany({ where: { preparationId: id }, include: { ingredient: true } })
  for (const it of items) {
    if (it.ingredient) for (const a of it.ingredient.allergens) acc.add(a)
    if (it.subPreparationId) for (const a of await allergensOf(tx, it.subPreparationId, seen)) acc.add(a)
  }
  return acc
}

async function ancestors(tx: Tx, ids: string[]): Promise<Set<string>> {
  const all = new Set(ids)
  let frontier = [...ids]
  while (frontier.length) {
    const parents = await tx.preparationItem.findMany({ where: { subPreparationId: { in: frontier } }, select: { preparationId: true } })
    frontier = []
    for (const p of parents) if (!all.has(p.preparationId)) { all.add(p.preparationId); frontier.push(p.preparationId) }
  }
  return all
}

async function dishesUsing(tx: Tx, prepIds: string[]) {
  const comps = await tx.dishComponent.findMany({ where: { preparationId: { in: prepIds } }, select: { dishId: true } })
  const ids = [...new Set(comps.map((c: { dishId: string }) => c.dishId))]
  const dishes = await tx.dish.findMany({ where: { id: { in: ids } }, orderBy: { name: "asc" } })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return new Map<string, any>(dishes.map((d: any) => [d.id, { name: d.name, venue: d.venue, active: d.isActive, totalCost: n(d.totalCost), fc: n(d.foodCostPercentage) }]))
}

/** Children before parents among the given cards, from the lines as they are now. */
async function childrenFirst(tx: Tx, ids: string[]): Promise<string[]> {
  const set = new Set(ids)
  const edges = await tx.preparationItem.findMany({ where: { preparationId: { in: ids }, subPreparationId: { in: ids } }, select: { preparationId: true, subPreparationId: true } })
  const kids = new Map<string, string[]>()
  for (const e of edges) kids.set(e.preparationId, [...(kids.get(e.preparationId) ?? []), e.subPreparationId])
  const order: string[] = []
  const done = new Set<string>()
  const visit = (id: string, stack = new Set<string>()) => {
    if (done.has(id) || stack.has(id)) return
    stack.add(id)
    for (const k of kids.get(id) ?? []) if (set.has(k)) visit(k, stack)
    done.add(id)
    order.push(id)
  }
  for (const id of ids) visit(id)
  return order
}

const lineMatches = (row: { ingredientId: string | null; subPreparationId: string | null; quantity: unknown; unit: string }, l: L, resolve: (s?: string) => string | null) =>
  (row.ingredientId ?? null) === (resolve(l.ing) ?? null) &&
  (row.subPreparationId ?? null) === (l.sub ?? null) &&
  same(row.quantity, l.qty) && row.unit === l.unit

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const mode = APPLY ? "APPLY (writes)" : BASELINE ? "BASELINE (no edits, recost only, rolled back)" : "DRY RUN (rolled back)"
  say(`# Recipe card fixes, 23 Dec 2026: ${mode}`)
  say()

  const { recalculateFromPreparation } = await import("../src/lib/actions/ingredients")

  try {
    await real.$transaction(async (tx: Tx) => {
      current = tx
      const newIds: Record<string, string> = {}
      const resolve = (s?: string) => (s ? (s.startsWith("new:") ? newIds[s.slice(4)] ?? `(not created: ${s})` : s) : null)

      const lineCards = CARDS.filter((c) => c.edits?.length || c.adds?.length || c.yield)
      const touchedIds = [...CARDS.map((c) => c.id), ...RECORD_ONLY_CARDS.map((c) => c.id)]
      const closure = await ancestors(tx, lineCards.map((c) => c.id))

      // ---------- before ----------
      const before = new Map<string, Awaited<ReturnType<typeof cardSnapshot>>>()
      const allergensBefore = new Map<string, Set<string>>()
      for (const id of new Set([...closure, ...touchedIds])) {
        before.set(id, await cardSnapshot(tx, id))
        allergensBefore.set(id, await allergensOf(tx, id))
      }
      const dishesBefore = await dishesUsing(tx, [...closure, ...touchedIds])

      if (!BASELINE) {
        // ---------- 1. ingredient records ----------
        say("## Ingredient records")
        say()
        for (const r of RECORD_FIXES) {
          const ing = await tx.ingredient.findUnique({ where: { id: r.id } })
          if (!ing || (ing.name !== r.expectName && ing.name !== r.rename)) throw new Error(`record ${r.id} is not ${r.expectName}`)
          const allergens = (ing.allergens as string[]).filter((a) => !r.removeAllergens.includes(a))
          say(`- ${ing.name}: allergens {${ing.allergens.join(", ")}} to {${allergens.join(", ")}}${r.rename && ing.name !== r.rename ? `; renamed "${r.rename}"` : ""}`)
          await tx.ingredient.update({
            where: { id: r.id },
            data: { allergens, ...(r.rename ? { name: r.rename } : {}), notes: ing.notes ? (ing.notes.includes(r.note) ? ing.notes : `${ing.notes}\n${r.note}`) : r.note },
          })
        }
        for (const rec of NEW) {
          const existing = await tx.ingredient.findFirst({ where: { name: rec.name } })
          if (existing) { newIds[rec.key] = existing.id; say(`- ${rec.name}: exists, reused`); continue }
          const supplier = await tx.supplier.findFirst({ where: { name: rec.supplier } })
          if (!supplier) throw new Error(`no supplier ${rec.supplier}`)
          const line = await tx.invoiceLineItem.findFirst({
            where: { description: { contains: rec.like, mode: "insensitive" }, unitPrice: { gt: 0 }, invoice: { supplierName: rec.supplier, invoiceDate: { not: null } } },
            orderBy: [{ invoice: { invoiceDate: "desc" } }, { createdAt: "desc" }],
            include: { invoice: true },
          })
          if (!line) throw new Error(`no invoice line for ${rec.name}`)
          const price = n(line.unitPrice)
          const date = line.invoice.invoiceDate ? new Date(line.invoice.invoiceDate).toISOString().slice(0, 10) : "?"
          const created = await tx.ingredient.create({
            data: {
              name: rec.name, category: rec.category, baseUnitType: rec.baseUnitType, supplierId: supplier.id,
              supplierProductCode: line.productCode ?? null,
              purchaseQuantity: rec.purchaseQuantity, purchaseUnit: rec.purchaseUnit, purchasePrice: price,
              baseUnitsPerPurchase: rec.perUnitBase, wastePercentage: 0, allergens: rec.allergens,
              notes: `${rec.supplier} ${line.description} $${price} a ${line.unit ?? "unit"} (invoice ${date}). Made 23 Dec 2026 for the recipe card fixes.${rec.note ? " " + rec.note : ""}`,
            },
          })
          newIds[rec.key] = created.id
          const descs = await tx.invoiceLineItem.findMany({
            where: { description: { contains: rec.like, mode: "insensitive" }, invoice: { supplierName: rec.supplier } },
            select: { description: true }, distinct: ["description"],
          })
          let mapped = 0
          for (const d of descs) {
            const m = await tx.supplierItemMapping.findUnique({ where: { supplierId_invoiceDescription: { supplierId: supplier.id, invoiceDescription: d.description } } })
            if (m) continue
            await tx.supplierItemMapping.create({ data: { supplierId: supplier.id, invoiceDescription: d.description, ingredientId: created.id } })
            mapped++
          }
          say(`- NEW ${rec.name}: $${price} per ${rec.purchaseQuantity} ${rec.purchaseUnit} (${rec.supplier} "${line.description}", ${date})${rec.allergens.length ? `, allergens {${rec.allergens.join(", ")}}` : ""}; ${mapped} invoice mapping(s)`)
        }
        say()

        // ---------- 2. card lines ----------
        for (const c of CARDS) {
          const p = await tx.preparation.findUnique({ where: { id: c.id }, include: { items: true } })
          if (!p) throw new Error(`card ${c.name} (${c.id}) not found`)
          if (p.name !== c.name && p.name !== c.rename) throw new Error(`card ${c.id} is "${p.name}", expected "${c.name}"`)
          for (const e of c.edits ?? []) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const row = p.items.find((it: any) => it.sortOrder === e.at)
            if (!row) throw new Error(`${c.name}: no line at position ${e.at}`)
            if (e.to !== "delete" && lineMatches(row, e.to, resolve)) continue // already done
            if (!lineMatches(row, e.from, resolve)) throw new Error(`${c.name}: line ${e.at} is not as the audit found it (${n(row.quantity)} ${row.unit}), stopping`)
            if (e.to === "delete") await tx.preparationItem.delete({ where: { id: row.id } })
            else await tx.preparationItem.update({ where: { id: row.id }, data: { ingredientId: resolve(e.to.ing), subPreparationId: e.to.sub ?? null, quantity: e.to.qty, unit: e.to.unit } })
          }
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          let next = Math.max(-1, ...p.items.map((it: any) => it.sortOrder)) + 1
          for (const a of c.adds ?? []) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            if (p.items.some((it: any) => lineMatches(it, a, resolve))) continue // already added
            await tx.preparationItem.create({ data: { preparationId: c.id, ingredientId: resolve(a.ing), subPreparationId: a.sub ?? null, quantity: a.qty, unit: a.unit, sortOrder: next++, lineCost: 0 } })
          }
          const data: Record<string, unknown> = {}
          if (c.yield?.quantity !== undefined) data.yieldQuantity = c.yield.quantity
          if (c.yield?.weightGrams !== undefined) data.yieldWeightGrams = c.yield.weightGrams
          if (c.rename && p.name !== c.rename) data.name = c.rename
          if (c.method && p.method) {
            if (p.method.includes(c.method.find)) data.method = p.method.split(c.method.find).join(c.method.replace)
            else if (!p.method.includes(c.method.replace)) throw new Error(`${c.name}: method text to fix not found`)
          }
          if (Object.keys(data).length) await tx.preparation.update({ where: { id: c.id }, data })
        }
      }

      // ---------- 3. recost through the app, smallest sub-recipes first ----------
      const order = await childrenFirst(tx, lineCards.map((c) => c.id))
      for (const id of order) await recalculateFromPreparation(id)

      // ---------- 4. before and after ----------
      const closureAfter = await ancestors(tx, lineCards.map((c) => c.id))
      const dishesAfter = await dishesUsing(tx, [...closureAfter, ...touchedIds])
      const problems: string[] = []

      const fmtLines = (s: NonNullable<Awaited<ReturnType<typeof cardSnapshot>>>) =>
        s.lines.map((l) => `    - ${l.qty} ${l.unit} ${l.label}: ${money(l.lineCost)}`)

      for (const section of ["allergen", "quantity", "link", "note"] as const) {
        const title = { allergen: "Cards with an allergen change or risk", quantity: "Cards with quantity or cost errors", link: "Cards with broken import links", note: "Method notes" }[section]
        say(`## ${title}`)
        say()
        const list = [...CARDS.filter((c) => c.section === section), ...(section === "allergen" ? RECORD_ONLY_CARDS.map((r) => ({ ...r, section })) : [])]
        for (const c of list) {
          const b = before.get(c.id)
          const a = await cardSnapshot(tx, c.id)
          if (!b || !a) throw new Error(`no snapshot for ${c.name}`)
          const alB = [...(allergensBefore.get(c.id) ?? [])].sort()
          const alA = [...(await allergensOf(tx, c.id))].sort()
          say(`### ${a.name}${a.name !== b.name ? ` (was "${b.name}")` : ""}`)
          say(`- Why: ${c.why}`)
          if (section === "note") {
            // The sentence that holds the fix, not the start of a long method.
            const around = (m: string, key: string) => {
              const i = m.indexOf(key)
              return (i < 0 ? m.slice(0, 160) : m.slice(Math.max(0, i - 40), i + 120)).replace(/\s+/g, " ").trim()
            }
            const key = (c as CardFix).method?.find ?? ""
            const keyAfter = (c as CardFix).method?.replace ?? ""
            say(`- Method before: ...${around(b.method, key)}...`)
            say(`- Method after: ...${around(a.method, keyAfter)}...`)
            if (a.method.includes(key)) problems.push(`${a.name}: method still has "${key}"`)
            say()
            continue
          }
          say(`- Before: batch ${money(b.batchCost)}, ${b.yieldQuantity} ${b.yieldUnit} / ${b.yieldWeightGrams} g, ${b.costPerGram} a g, allergens {${alB.join(", ")}}`)
          for (const l of fmtLines(b)) say(l)
          say(`- After: batch ${money(a.batchCost)}, ${a.yieldQuantity} ${a.yieldUnit} / ${a.yieldWeightGrams} g, ${a.costPerGram} a g, allergens {${alA.join(", ")}}`)
          for (const l of fmtLines(a)) say(l)
          if (b.method !== a.method) say(`- Method now: ${a.method.slice(0, 200)}`)
          say()
          if (lineCards.some((x) => x.id === c.id)) {
            if (!(a.batchCost > 0)) problems.push(`${a.name}: batch cost is ${money(a.batchCost)}`)
            for (const l of a.lines) if (l.lineCost <= 0 && l.priced) problems.push(`${a.name}: ${l.qty} ${l.unit} ${l.label} costs ${money(l.lineCost)}`)
            for (const l of a.lines) if (!l.ingredientId && !l.subId) problems.push(`${a.name}: empty import line left (${l.qty} ${l.unit})`)
          }
        }
      }

      const parents = [...closureAfter].filter((id) => !touchedIds.includes(id))
      if (parents.length) {
        say("## Cards above the fixed cards (recosted by the cascade)")
        say()
        for (const id of parents) {
          const b = before.get(id)
          const a = await cardSnapshot(tx, id)
          if (!a) continue
          const pct = b && b.batchCost > 0 ? ` (${(((a.batchCost - b.batchCost) / b.batchCost) * 100).toFixed(1)}%)` : ""
          say(`- ${a.name}: batch ${b ? money(b.batchCost) : "new"} to ${money(a.batchCost)}${pct}`)
        }
        say()
      }

      say("## Dishes")
      say()
      say("| Dish | Venue | Cost before | Cost after | Change | Food cost % |")
      say("|---|---|---|---|---|---|")
      const big: string[] = []
      for (const [id, a] of dishesAfter) {
        const b = dishesBefore.get(id)
        const ch = b && b.totalCost > 0 ? ((a.totalCost - b.totalCost) / b.totalCost) * 100 : 0
        if (Math.abs(ch) > 30) big.push(`${a.name} (${a.venue}${a.active ? "" : ", inactive"}): ${ch.toFixed(0)}%`)
        say(`| ${a.name}${a.active ? "" : " (inactive)"} | ${a.venue} | ${b ? money(b.totalCost) : "-"} | ${money(a.totalCost)} | ${ch >= 0 ? "+" : ""}${ch.toFixed(1)}% | ${b ? b.fc.toFixed(1) : "-"} to ${a.fc.toFixed(1)} |`)
      }
      say()
      say(`Dishes moving more than 30%: ${big.length ? big.join("; ") : "none"}`)
      say()
      say(`Checks: ${problems.length ? "PROBLEMS\n" + problems.map((p) => `- ${p}`).join("\n") : "every fixed card has a non-zero batch cost and no zero-cost line on a priced ingredient or card"}`)

      if (problems.length && !BASELINE) throw new Error(`checks failed, rolled back:\n${problems.join("\n")}`)
      if (!APPLY) throw new Rollback("rolled back")
    }, { maxWait: 20_000, timeout: 30 * 60_000 })
    say()
    say("WRITTEN.")
  } catch (e) {
    if (e instanceof Rollback) { say(); say("Nothing written (dry run).") }
    else throw e
  } finally {
    current = real
  }
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1 })
  .finally(async () => { await real.$disconnect(); await pool.end() })
