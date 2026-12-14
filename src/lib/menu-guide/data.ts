/**
 * Currumbin menu guide (Chloe, 14 Dec 2026): what front of house needs to
 * know about each dish, in one card. One source for the app page
 * (/kitchen/menu), the quiz (/kitchen/menu/quiz) and the print-out.
 *
 * Rules for editing:
 *  - Dishes and prices follow the printed November 2026 Beach House menus.
 *  - "from" is only what an invoice or recipe card backs up. No guesses.
 *  - "contains" comes from the recipe cards (allergenFrom "card"), or from
 *    the menu wording when the dish has no current card ("menu").
 *  - "ask" is an allergen the recipe card lists but the printed menu says
 *    the dish is free of. Staff are told to check with the chef.
 *  - Every drink named in "drink" must be in DRINKS (tested).
 */

export type Allergen =
  | "GLUTEN" | "WHEAT" | "MILK" | "EGG" | "SOY" | "SESAME" | "PEANUT"
  | "TREE_NUT" | "FISH" | "CRUSTACEAN" | "SULPHITE"

export const ALLERGEN_LABEL: Record<Allergen, string> = {
  GLUTEN: "Gluten",
  WHEAT: "Wheat",
  MILK: "Dairy",
  EGG: "Egg",
  SOY: "Soy",
  SESAME: "Sesame",
  PEANUT: "Peanut",
  TREE_NUT: "Tree nuts",
  FISH: "Fish",
  CRUSTACEAN: "Shellfish",
  SULPHITE: "Sulphites",
}

export type MenuKey = "restaurant" | "cafe"
export const MENU_LABEL: Record<MenuKey, string> = { restaurant: "Restaurant", cafe: "Cafe" }

export type Section = "Starters" | "Brunch" | "Lunch" | "Kids" | "Dessert"
export const SECTIONS: Section[] = ["Starters", "Brunch", "Lunch", "Kids", "Dessert"]

export type Diet = "V" | "VO" | "GF" | "GFO" | "DF" | "DFO"
export const DIET_LABEL: Record<Diet, string> = {
  V: "Vegetarian",
  VO: "Vegetarian option",
  GF: "Gluten free",
  GFO: "Gluten free option",
  DF: "Dairy free",
  DFO: "Dairy free option",
}

export interface MenuItem {
  slug: string
  name: string
  price: string
  menus: MenuKey[]
  section: Section
  /** File name in public/kitchen/menu-guide, without .jpg. */
  photo?: string
  /** One line to say at the table. */
  say: string
  /** Where it comes from. Verified only. */
  from?: string
  /** For the quiz: the thing and the place, when there is one clear answer. */
  origin?: { what: string; where: string }
  diet: Diet[]
  /** What a guest can change. */
  swap?: string
  /** What cannot change. */
  noSwap?: string
  /** Add-ons to offer, best one first. */
  add: string[]
  drink: { bar?: string; soft: string }
  contains: Allergen[]
  /** Only with a choice the guest makes (salmon, pistachio). */
  optional?: { allergen: Allergen; when: string }[]
  ask?: Allergen[]
  allergenFrom: "card" | "menu"
  /** A line that makes the dish more interesting to the guest. */
  tip?: string
}

export interface Drink {
  name: string
  kind: "wine" | "beer" | "cocktail" | "soft" | "coffee"
  line: string
}

export const DRINKS: Drink[] = [
  { name: "Prosecco", kind: "wine", line: "Fierce III, King Valley. Dry, light bubbles. $16 glass, $75 bottle." },
  { name: "Sauvignon Blanc", kind: "wine", line: "Craggy Range, New Zealand. Crisp and citrusy. $16 glass, $75 bottle." },
  { name: "Chardonnay", kind: "wine", line: "Credaro 5 Tales, Margaret River. Rounder and fuller. $15 glass, $69 bottle." },
  { name: "Rosé", kind: "wine", line: "Château d'Esclans, Provence. Pale, dry, the fancy one. $23 glass, $99 bottle." },
  { name: "Stone & Wood Pacific Ale", kind: "beer", line: "Byron Bay. Fruity, easy drinking. $11." },
  { name: "Peroni", kind: "beer", line: "Italian lager, clean and dry. $10. Non-alcoholic Peroni $11." },
  { name: "Balter Cerveza", kind: "beer", line: "Local Currumbin brewery. Light Mexican style lager. $9." },
  { name: "Great Northern Super Crisp", kind: "beer", line: "Light and cold. $13." },
  { name: "Grande Mimosa", kind: "cocktail", line: "Prosecco and fresh orange juice. $17." },
  { name: "Aperol Spritz", kind: "cocktail", line: "Bitter orange, bubbles, lots of ice. $18.50." },
  { name: "Margarita", kind: "cocktail", line: "Tequila, lime, salt. $21. Spicy Margarita $21." },
  { name: "Breakfast Mary", kind: "cocktail", line: "Our take on the Bloody Mary. The savoury brunch drink. $19." },
  { name: "Maca Espresso", kind: "cocktail", line: "Our take on the espresso martini. $20." },
  { name: "Fig Whisky Sour", kind: "cocktail", line: "A whisky sour with fig. $20." },
  { name: "Tarte House Blend coffee", kind: "coffee", line: "Parallel Roasters, our own blend. Single origin and filter too." },
  { name: "Crème brûlée cold foam coffee", kind: "coffee", line: "Any iced coffee with a torched crème brûlée cloud on top. +$4." },
  { name: "Parisian Hot Chocolate", kind: "soft", line: "Thick, rich, real chocolate. $9." },
  { name: "Fresh orange juice", kind: "soft", line: "Squeezed here. $10.90." },
  { name: "Watermelon and mint juice", kind: "soft", line: "Squeezed here. $10.90." },
  { name: "Cloudy apple juice", kind: "soft", line: "Squeezed here. $10.90." },
  { name: "Old Fashioned Lemonade", kind: "soft", line: "House made, not from a bottle. $10.90." },
  { name: "Southern Iced Tea", kind: "soft", line: "House made, lightly sweet. $10.90." },
  { name: "Arnold Palmer", kind: "soft", line: "Half iced tea, half lemonade. $10.90." },
  { name: "Custard shake", kind: "soft", line: "Vanilla bean, dulce de leche, peanut butter, choccie or strawberry. $14.50." },
  { name: "Green smoothie", kind: "soft", line: "$13.50. Also banana, mango, berry, choc and peanut butter." },
  { name: "Fresh mint tea", kind: "soft", line: "Made with fresh mint." },
]

export interface Side { name: string; price: string; photo?: string; contains: Allergen[] }

export const SIDES: Side[] = [
  { name: "Poached or fried egg", price: "$4", photo: "side-egg", contains: ["EGG"] },
  { name: "Avo", price: "$6.50", photo: "side-avo", contains: [] },
  { name: "Double-smoked bacon", price: "$7", photo: "side-bacon", contains: [] },
  { name: "House potato hash", price: "$7.50", photo: "side-hash", contains: ["MILK"] },
  { name: "Exotic mushrooms", price: "$7.50", photo: "side-mushrooms", contains: [] },
  { name: "Grilled halloumi", price: "$8", photo: "side-halloumi", contains: ["MILK"] },
  { name: "Poached chicken", price: "$8", photo: "side-chicken", contains: [] },
  { name: "Miso scrambled eggs", price: "$5.50 or $9", contains: ["MILK", "EGG", "SOY"] },
  { name: "Fresh green salad", price: "$9", contains: [] },
  { name: "Smoked salmon", price: "$9.50", photo: "side-salmon", contains: ["FISH"] },
  { name: "Broccolini and asparagus", price: "$9.50", contains: [] },
  { name: "Fries", price: "$10", photo: "side-fries", contains: [] },
  { name: "Seared tuna", price: "$16.90", contains: ["FISH", "SESAME"] },
  { name: "Grilled sirloin", price: "$18.90", contains: [] },
]

/** The short list for the top of the page and the first page of the print-out. */
export const HOUSE_FACTS: string[] = [
  "Everything is made in house and fresh to order. Sauces, pickles, hash, dressings.",
  "Our own bakery makes the sourdough, bagels, crumpets and pastries.",
  "Coffee is Parallel Roasters. It is our own Tarte House Blend.",
  "Eggs and chicken are free range.",
  "Prawns are Mooloolaba king prawns. Barramundi is Coral Coast. Gurnard is from New Zealand.",
  "GFO means we can make it gluten free. DFO dairy free. VO vegetarian.",
  "Bar opens at 10am. Happy hour is 2 to 3pm, cocktails $15.",
  "Sundays have a 5% surcharge.",
  "Allergy? Never guess. Tell the kitchen, check, then answer the guest.",
]

export const ITEMS: MenuItem[] = [
  // ───────── Starters ─────────
  {
    slug: "sourdough-hot-honey", name: "Sourdough & Hot Honey Butter", price: "$15.50", menus: ["restaurant"], section: "Starters",
    say: "Our own fresh sourdough with butter, house chilli honey and everything bagel seasoning.",
    from: "Sourdough baked by our own bakery. Chilli honey made here.",
    diet: [], noSwap: "No gluten free version.",
    add: ["Burrata $10", "Prosciutto $9"],
    drink: { bar: "Prosecco", soft: "Southern Iced Tea" },
    contains: ["GLUTEN", "WHEAT", "MILK", "SESAME"], allergenFrom: "card",
    tip: "The easy first order for a table while they read the menu.",
  },
  {
    slug: "crispy-chilli-burrata", name: "Crispy Chilli Burrata", price: "$29.90", menus: ["restaurant"], section: "Starters", photo: "burrata",
    say: "A whole burrata on heirloom cherry tomatoes with our house crispy chilli.",
    from: "Crispy chilli made here.",
    diet: [], noSwap: "The burrata is the dish. No dairy free version.",
    add: ["Fresh sourdough $5.50", "Prosciutto $9"],
    drink: { bar: "Rosé", soft: "Watermelon and mint juice" },
    contains: ["MILK", "SOY"], allergenFrom: "card",
    tip: "It comes without bread. Always offer the sourdough to mop it up.",
  },
  {
    slug: "charcuterie", name: "Charcuterie", price: "$29.50", menus: ["restaurant"], section: "Starters",
    say: "Prosciutto, finocchiona and salami with cornichons, pickled red onion, hummus and sourdough.",
    from: "Pickles and sourdough made here. Finocchiona is a fennel salami.",
    diet: [], swap: "Gluten free bread on request.",
    add: ["Burrata $10", "Fresh sourdough $5.50"],
    drink: { bar: "Aperol Spritz", soft: "Old Fashioned Lemonade" },
    contains: ["GLUTEN", "WHEAT", "SESAME", "SULPHITE"], allergenFrom: "menu",
    tip: "A sharing plate. Two people, one board, a drink each.",
  },
  {
    slug: "pressed-tuna", name: "Pressed Tuna & Green Tomato", price: "$28", menus: ["restaurant"], section: "Starters",
    say: "Raw yellowfin tuna with salted green tomato, fried capers, shallot, chive and first run olive oil.",
    from: "Sashimi grade yellowfin tuna.",
    diet: ["GF", "DF"], noSwap: "Served raw. It cannot be cooked.",
    add: ["S&P crisps $4", "Fresh sourdough $5.50"],
    drink: { bar: "Prosecco", soft: "Watermelon and mint juice" },
    contains: ["FISH"], allergenFrom: "menu",
    tip: "Tell the guest it is raw before they order.",
  },

  // ───────── Brunch ─────────
  {
    slug: "roti-canai", name: "Roti Canai", price: "$24.90", menus: ["restaurant"], section: "Brunch", photo: "roti-canai",
    say: "Miso scrambled eggs and crispy potato hash on grilled roti with our green curry sauce.",
    from: "Green curry sauce and hash made here.",
    diet: ["V"], noSwap: "No gluten free version. The roti is the dish.",
    add: ["Avo $6.50", "Grilled halloumi $8"],
    drink: { bar: "Grande Mimosa", soft: "Fresh orange juice" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "SULPHITE"], ask: ["FISH"], allergenFrom: "card",
    tip: "Brunch with a little spice. The one guests have not had anywhere else.",
  },
  {
    slug: "crumpet-benny", name: "Crumpet Benny", price: "$26.90 bacon · $28.90 salmon", menus: ["restaurant"], section: "Brunch",
    say: "Free range poached eggs and miso hollandaise on our own wholemeal crumpet, with bacon or smoked salmon.",
    from: "Crumpet made by our bakery. Hollandaise made here.",
    diet: ["GFO"], swap: "Bacon or smoked salmon. Gluten free bread instead of the crumpet.",
    add: ["House potato hash $7.50", "Avo $6.50"],
    drink: { bar: "Grande Mimosa", soft: "Tarte House Blend coffee" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "SULPHITE"], optional: [{ allergen: "FISH", when: "with salmon" }], allergenFrom: "card",
    tip: "Our benny sits on a crumpet, not a muffin. That is the hook.",
  },
  {
    slug: "miso-scramble", name: "Miso Scramble", price: "$23.90", menus: ["restaurant", "cafe"], section: "Brunch", photo: "miso-scramble",
    say: "Soft miso scrambled eggs on white sourdough with togarashi, parmesan and chives.",
    from: "Free range eggs. Our own sourdough.",
    diet: ["GFO", "V"], swap: "Gluten free bread.", noSwap: "The miso is in the egg mix. It cannot come out.",
    add: ["House potato hash $7.50", "Double-smoked bacon $7", "Smoked salmon $9.50"],
    drink: { bar: "Breakfast Mary", soft: "Tarte House Blend coffee" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY"], allergenFrom: "card",
    tip: "Our best known egg dish. Miso makes it savoury, not salty.",
  },
  {
    slug: "brunch-edit", name: "The Tarte Brunch Edit", price: "$25.90", menus: ["restaurant"], section: "Brunch",
    say: "A brunch board. Boiled eggs, everything bagel, hash, avo, goat's cream, pickles and raspberry jam, with your pick of salmon, greens or prosciutto.",
    from: "Bagel, hash, pickles and jam all made here.",
    diet: ["VO", "GFO"], swap: "Pick one: hot smoked salmon (+$3), sautéed greens or prosciutto. Gluten free bread.",
    add: ["Hot smoked salmon +$3", "Grilled halloumi $8"],
    drink: { bar: "Prosecco", soft: "Fresh orange juice" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "SESAME", "SULPHITE"], optional: [{ allergen: "FISH", when: "with salmon" }], allergenFrom: "card",
    tip: "Always ask which one: salmon, greens or prosciutto.",
  },
  {
    slug: "creme-brulee-pancakes", name: "Crème Brûlée Pancakes", price: "$26.90", menus: ["restaurant"], section: "Brunch", photo: "pancakes",
    say: "Buttermilk pancakes under French vanilla bean custard, torched like a crème brûlée, with fresh berries.",
    from: "Custard made here with real vanilla bean.",
    diet: [], noSwap: "No gluten free or dairy free version.",
    add: ["Double-smoked bacon $7"],
    drink: { bar: "Maca Espresso", soft: "Crème brûlée cold foam coffee" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG"], allergenFrom: "card",
    tip: "The top is torched to order so it cracks. Great one for a table to share.",
  },
  {
    slug: "og-burrito", name: "OG Burrito", price: "$25.90", menus: ["restaurant"], section: "Brunch",
    say: "Bacon, fried potato, onion, peppers, cheese, guacamole and fried eggs, with jalapeños and hot sauce.",
    from: "Double-smoked streaky bacon. Free range eggs.",
    diet: [], swap: "No jalapeños or hot sauce for a mild one.", noSwap: "No gluten free wrap.",
    add: ["House potato hash $7.50", "Avo $6.50"],
    drink: { bar: "Balter Cerveza", soft: "Old Fashioned Lemonade" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG"], allergenFrom: "card",
    tip: "Ask how hot they like it.",
  },
  {
    slug: "twice-salmon-bagel", name: "Twice Salmon Bagel", price: "$28.90", menus: ["restaurant"], section: "Brunch", photo: "twice-salmon-bagel",
    say: "Smoked salmon on our own bagel with herbed cream cheese, house pickles, pickled onion and capers two ways.",
    from: "Bagel baked by our bakery. Pickles made here.",
    diet: ["GFO"], swap: "Gluten free bread instead of the bagel.",
    add: ["Avo $6.50", "Poached or fried egg $4"],
    drink: { bar: "Prosecco", soft: "Fresh orange juice" },
    contains: ["GLUTEN", "WHEAT", "MILK", "SESAME", "FISH"], allergenFrom: "menu",
    tip: "Capers come fresh and crispy. That is the twice.",
  },
  {
    slug: "eggs-your-way", name: "Eggs Your Way", price: "$15.90", menus: ["restaurant"], section: "Brunch",
    say: "Two free range eggs, poached or fried, on white or grain sourdough.",
    from: "Free range eggs. Our own sourdough.",
    diet: ["GFO", "V"], swap: "Poached or fried. White or grain. Gluten free bread.",
    add: ["Double-smoked bacon $7", "Avo $6.50", "House potato hash $7.50"],
    drink: { bar: "Grande Mimosa", soft: "Tarte House Blend coffee" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG"], allergenFrom: "card",
    tip: "The lowest price on the menu, so build it. Always offer two sides.",
  },
  {
    slug: "avo-toast", name: "Avo Toast", price: "$21.90", menus: ["restaurant", "cafe"], section: "Brunch",
    say: "Avo on grain sourdough with fried shallots, fried garlic, spicy caramelised peanuts, coriander and spring onion.",
    from: "Our own grain sourdough.",
    diet: ["V", "GFO", "DFO"], swap: "Gluten free bread. Dairy free on request.",
    add: ["Poached or fried egg $4", "Miso scrambled eggs $5.50", "Smoked salmon $9.50"],
    drink: { bar: "Sauvignon Blanc", soft: "Green smoothie" },
    contains: ["GLUTEN", "WHEAT", "PEANUT"], allergenFrom: "menu",
    tip: "It has peanuts. Say so every time.",
  },
  {
    slug: "whipped-yoghurt-pear", name: "Whipped Yoghurt & Poached Pear", price: "$23.90", menus: ["restaurant", "cafe"], section: "Brunch",
    say: "Mascarpone whipped yoghurt with spiced poached pears, strawberry syrup and our house granola.",
    from: "Granola made here. Pears poached here.",
    diet: [], noSwap: "No dairy free version. The granola has nuts.",
    add: [],
    drink: { bar: "Grande Mimosa", soft: "Fresh mint tea" },
    contains: ["GLUTEN", "MILK", "TREE_NUT", "SULPHITE"], allergenFrom: "card",
    tip: "The light option. Offer a pastry from the display with it.",
  },

  // ───────── Lunch ─────────
  {
    slug: "chicken-sandwich", name: "Chicken Sandwich", price: "$24.90", menus: ["restaurant", "cafe"], section: "Lunch", photo: "chicken-sandwich",
    say: "Poached free range chicken with miso mayo, pickled cucumber, crispy chicken skin and watercress on white sourdough.",
    from: "Free range chicken, poached here. Our own sourdough.",
    diet: ["DF", "GFO"], swap: "Gluten free bread.",
    add: ["Fries $10", "Avo $6.50"],
    drink: { bar: "Chardonnay", soft: "Southern Iced Tea" },
    contains: ["GLUTEN", "WHEAT", "EGG", "SOY", "SULPHITE"], allergenFrom: "card",
    tip: "The crispy chicken skin is what people remember.",
  },
  {
    slug: "chicken-milanese", name: "Chicken Milanese & Prosciutto Summer Salad", price: "$28.90", menus: ["restaurant"], section: "Lunch",
    say: "Herb crumbed free range chicken schnitzel with crispy prosciutto and a green salad with orange, avocado and Amazu dressing.",
    from: "Free range chicken, crumbed here.",
    diet: [], noSwap: "The crumb has gluten. No gluten free version.",
    add: ["Side fries $5", "Fried egg $4"],
    drink: { bar: "Peroni", soft: "Old Fashioned Lemonade" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SULPHITE"], allergenFrom: "card",
    tip: "Fries are only $5 with this one. Offer them every time.",
  },
  {
    slug: "fish-and-chips", name: "Fish & Chips", price: "$31.90", menus: ["restaurant", "cafe"], section: "Lunch",
    say: "Tempura gurnard with shoestring fries, a green salad and green pepper amazu.",
    from: "Gurnard from New Zealand.", origin: { what: "the gurnard in the Fish & Chips", where: "New Zealand" },
    diet: ["DF"], noSwap: "The batter has gluten. No gluten free version.",
    add: ["Miso mayo $3.50", "Broccolini and asparagus $9.50"],
    drink: { bar: "Stone & Wood Pacific Ale", soft: "Old Fashioned Lemonade" },
    contains: ["GLUTEN", "WHEAT", "FISH"], allergenFrom: "menu",
    tip: "Gurnard is a sweet, firm white fish. Tempura keeps it light.",
  },
  {
    slug: "prawn-roll", name: "Old Bay Prawn Roll", price: "$39.90", menus: ["restaurant"], section: "Lunch", photo: "prawn-roll",
    say: "Fresh local prawns in our Old Bay mayo with garlic butter, celery and chives in a warm brioche bun, with house crisps.",
    from: "King prawns from Mooloolaba, Queensland.", origin: { what: "the prawns in the Prawn Roll", where: "Mooloolaba, Queensland" },
    diet: ["GFO"], swap: "Gluten free bread instead of the brioche.",
    add: ["Fries $10", "Fresh green salad $9"],
    drink: { bar: "Sauvignon Blanc", soft: "Arnold Palmer" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SESAME", "CRUSTACEAN"], allergenFrom: "menu",
    tip: "Old Bay is the classic American seafood spice. Local prawns, caught up the coast.",
  },
  {
    slug: "tuna-nicoise", name: "Aegean Tuna Niçoise", price: "$33.90", menus: ["restaurant"], section: "Lunch",
    say: "Sesame crusted seared tuna with asparagus, heirloom tomatoes, cucumber, crispy herb potatoes, capers and a lemon anchovy dressing.",
    from: "Sashimi grade yellowfin tuna, seared rare.",
    diet: [], swap: "Sirloin instead of tuna (+$3), or grilled halloumi. Poached chicken in the afternoon.", noSwap: "The dressing has anchovy.",
    add: ["Poached or fried egg $4", "Avo $6.50"],
    drink: { bar: "Rosé", soft: "Watermelon and mint juice" },
    contains: ["SESAME", "FISH", "SULPHITE"], allergenFrom: "card",
    tip: "The tuna is seared rare. Tell the guest, and ask if that suits.",
  },
  {
    slug: "grilled-barramundi", name: "Grilled Barramundi", price: "$39.90", menus: ["restaurant"], section: "Lunch",
    say: "Grilled barramundi in our green curry broth with charred broccolini, pickled green tomato, coriander and warm roti.",
    from: "Coral Coast barramundi, Australian.", origin: { what: "the barramundi", where: "Coral Coast, Australia" },
    diet: ["GFO"], swap: "Gluten free option. Tell the kitchen.",
    add: ["Broccolini and asparagus $9.50", "Fries $10"],
    drink: { bar: "Sauvignon Blanc", soft: "Cloudy apple juice" },
    contains: ["GLUTEN", "WHEAT", "FISH"], ask: ["SOY", "CRUSTACEAN"], allergenFrom: "menu",
    tip: "The roti is for the broth. Tell them to dip it.",
  },
  {
    slug: "steak-frites", name: "Steak & Frites", price: "$41.90", menus: ["restaurant"], section: "Lunch", photo: "steak-frites",
    say: "Grilled sirloin with skin-on shoestring fries, chimichurri, our L'entrecôte sauce and mustard butter.",
    from: "Sauces and mustard butter made here.",
    diet: ["GF"], swap: "Sauce on the side.",
    add: ["Side green salad $5", "Fried egg $4", "Exotic mushrooms $7.50"],
    drink: { bar: "Rosé", soft: "Arnold Palmer" },
    contains: ["MILK", "EGG", "SOY", "FISH", "SULPHITE"], ask: ["GLUTEN"], allergenFrom: "card",
    tip: "Always ask how they want it cooked. L'entrecôte is the famous Paris steak sauce, herby and buttery.",
  },
  {
    slug: "crab-linguine", name: "Crab Linguine", price: "$39.90", menus: ["restaurant"], section: "Lunch",
    say: "Spanner crab through linguine with herb confit tomato, garlic, chilli oil, white wine and parsley.",
    from: "Wild caught spanner crab.",
    diet: ["DFO"], swap: "Dairy free on request. Less chilli on request.", noSwap: "No gluten free pasta.",
    add: ["Fresh sourdough $5.50", "Fresh green salad $9"],
    drink: { bar: "Chardonnay", soft: "Old Fashioned Lemonade" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "CRUSTACEAN", "SULPHITE"], allergenFrom: "card",
    tip: "Real picked crab, not a crab stick. Offer sourdough for the sauce.",
  },
  {
    slug: "pea-fritters", name: "Pea Fritters", price: "$25.90", menus: ["restaurant", "cafe"], section: "Lunch", photo: "pea-fritters",
    say: "Herbed green pea and halloumi fritters with a green salad and our spicy sweet chilli sauce.",
    from: "Fritters and sweet chilli sauce made here.",
    diet: ["V", "GF"], noSwap: "The halloumi is in the fritter. No dairy free version.",
    add: ["Poached or fried egg $4", "Avo $6.50", "Smoked salmon $9.50"],
    drink: { bar: "Sauvignon Blanc", soft: "Watermelon and mint juice" },
    contains: ["MILK", "EGG", "SOY", "SULPHITE"], ask: ["GLUTEN"], allergenFrom: "card",
    tip: "The vegetarian lunch. A poached egg on top makes it a meal.",
  },

  // ───────── Kids ─────────
  {
    slug: "kids-lunch-board", name: "Kids Lunch Board", price: "$21", menus: ["restaurant"], section: "Kids",
    say: "Fish and chips or butter and cheese pasta, with a fresh juice and a mini choc chip cookie.",
    diet: [], swap: "Fish and chips or pasta.",
    add: [],
    drink: { soft: "Cloudy apple juice" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY"], optional: [{ allergen: "FISH", when: "with fish and chips" }], allergenFrom: "menu",
    tip: "Juice and cookie are included. Parents like hearing that.",
  },
  {
    slug: "kids-breakfast-board", name: "Kids Breakfast Board", price: "$20", menus: ["restaurant"], section: "Kids",
    say: "Fried or scrambled eggs on toast, with a fresh juice and a mini choc chip cookie.",
    diet: [], swap: "Fried or scrambled.",
    add: [],
    drink: { soft: "Fresh orange juice" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY"], allergenFrom: "menu",
  },

  // ───────── Dessert ─────────
  {
    slug: "cookie-skillet", name: "Choc Chip Cookie Skillet", price: "$18", menus: ["restaurant", "cafe"], section: "Dessert", photo: "cookie-skillet",
    say: "A brown butter choc chip cookie baked in a skillet and served warm, with crème fraîche or vanilla bean ice cream.",
    from: "Baked to order by us.",
    diet: [], swap: "Crème fraîche or ice cream. Make it pistachio for $2.",
    add: ["Make it pistachio +$2"],
    drink: { bar: "Maca Espresso", soft: "Parisian Hot Chocolate" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY"], optional: [{ allergen: "TREE_NUT", when: "with pistachio" }], allergenFrom: "card",
    tip: "It is baked to order. Tell the table early so it lands with coffee.",
  },
  {
    slug: "creme-brulee-cheesecake", name: "Crème Brûlée Cheesecake", price: "$13.90", menus: ["restaurant"], section: "Dessert",
    say: "New York style baked ricotta cheesecake with a torched crème brûlée top.",
    from: "Made by our pastry team.",
    diet: ["GF"],
    add: [],
    drink: { bar: "Prosecco", soft: "Tarte House Blend coffee" },
    contains: ["MILK", "EGG"], ask: ["GLUTEN"], allergenFrom: "card",
  },
  {
    slug: "key-lime-pie", name: "Key Lime Pie", price: "$12.90", menus: ["restaurant"], section: "Dessert",
    say: "Caramelised biscuit base, key lime curd, whipped cream and lime zest.",
    from: "Made by our pastry team.",
    diet: [],
    add: [],
    drink: { bar: "Margarita", soft: "Southern Iced Tea" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG"], allergenFrom: "menu",
    tip: "Sharp and fresh. The one to offer after a big lunch.",
  },

  // ───────── Cafe only ─────────
  {
    slug: "maple-bacon-bagel", name: "Maple Bacon Bagel", price: "$22.90", menus: ["cafe"], section: "Brunch",
    say: "Maple bacon, a free range egg, hot honey and herbed cream cheese on our everything bagel, with crisps.",
    from: "Bagel baked by our bakery. Hot honey made here.",
    diet: ["GFO"], swap: "Gluten free bread instead of the bagel.",
    add: ["House potato hash $7.50", "Avo $6.50"],
    drink: { bar: "Breakfast Mary", soft: "Tarte House Blend coffee" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "SESAME"], allergenFrom: "card",
  },
  {
    slug: "bec-bagel", name: "BEC Bagel", price: "$22.90", menus: ["cafe"], section: "Brunch", photo: "bec-bagel",
    say: "Bacon, egg and cheese on our bagel with Tarte pickles, gochujang mayo and house BBQ sauce.",
    from: "Bagel, pickles and BBQ sauce all made here.",
    diet: ["GFO"], swap: "Gluten free bread instead of the bagel.",
    add: ["Make it a double $8", "House potato hash $7.50"],
    drink: { bar: "Breakfast Mary", soft: "Tarte House Blend coffee" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "SESAME", "FISH", "SULPHITE"], allergenFrom: "card",
    tip: "Hungry guest? Make it a double.",
  },
  {
    slug: "guzzy-burrito", name: "Guzzy Burrito", price: "$23.50", menus: ["cafe"], section: "Brunch", photo: "guzzy-burrito",
    say: "Scrambled eggs, bacon, potato hash, jalapeño salsa, pico de gallo, guacamole and cheddar, with our spicy BBQ sauce.",
    from: "Hash, salsa and BBQ sauce made here.",
    diet: [], noSwap: "No gluten free wrap.",
    add: ["House potato hash $7.50", "Avo $6.50"],
    drink: { bar: "Balter Cerveza", soft: "Old Fashioned Lemonade" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "SULPHITE"], allergenFrom: "card",
  },
  {
    slug: "lox-bagel", name: "Lox Bagel", price: "$24.90", menus: ["cafe"], section: "Brunch", photo: "lox-bagel",
    say: "Smoked salmon, herb cream cheese, pickled onion, crispy capers and watercress on our own bagel, with house crisps.",
    from: "Bagel baked by our bakery.",
    diet: ["GFO"], swap: "Gluten free bread instead of the bagel.",
    add: ["Avo $6.50", "Poached or fried egg $4"],
    drink: { bar: "Prosecco", soft: "Fresh orange juice" },
    contains: ["GLUTEN", "WHEAT", "MILK", "SESAME", "FISH"], allergenFrom: "menu",
  },
  {
    slug: "b-and-e", name: "B&E", price: "$18.90", menus: ["cafe"], section: "Brunch",
    say: "Bacon, fried egg, red cheddar, pickles, gochujang mayo and house BBQ sauce on a soft milk bun.",
    from: "Double-smoked streaky bacon. Free range egg.",
    diet: ["GFO"], swap: "Gluten free bread instead of the bun.",
    add: ["Make it a double $8", "House potato hash $7.50"],
    drink: { soft: "Tarte House Blend coffee" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "FISH", "SULPHITE"], allergenFrom: "card",
    tip: "The fast one. Offer a coffee with it every time.",
  },
  {
    slug: "chilli-benny", name: "Chilli Benny", price: "$24.90 bacon · $26.90 salmon", menus: ["cafe"], section: "Brunch",
    say: "Free range poached eggs, miso hollandaise and our crispy chilli on white sourdough, with bacon or smoked salmon.",
    from: "Hollandaise and crispy chilli made here.",
    diet: ["GFO"], swap: "Bacon or smoked salmon. Gluten free bread.",
    add: ["House potato hash $7.50", "Avo $6.50"],
    drink: { bar: "Grande Mimosa", soft: "Tarte House Blend coffee" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "SULPHITE"], optional: [{ allergen: "FISH", when: "with salmon" }], allergenFrom: "card",
  },
  {
    slug: "acai", name: "Acai", price: "$19.90", menus: ["cafe"], section: "Brunch", photo: "acai",
    say: "Acai with berries, banana, house granola, macadamia praline and house meringue.",
    from: "Granola, praline and meringue made here.",
    diet: ["V", "GFO"], swap: "Gluten free without the granola.",
    add: ["Peanut butter $2", "Nutella $3"],
    drink: { soft: "Fresh mint tea" },
    contains: ["GLUTEN", "EGG", "TREE_NUT", "SULPHITE"], optional: [{ allergen: "PEANUT", when: "with peanut butter" }], allergenFrom: "card",
    tip: "It has nuts in the praline and granola. Say so.",
  },
  {
    slug: "christmas-sandwich", name: "Christmas Sandwich", price: "$25.90", menus: ["cafe"], section: "Lunch",
    say: "Poached free range chicken, cranberry sauce, potato hash, pickles, miso mayo and watercress on soft scotch loaf.",
    from: "Chicken poached here. Hash and pickles made here.",
    diet: [], swap: "Gluten free bread on request.",
    add: ["Fries $10", "Avo $6.50"],
    drink: { bar: "Prosecco", soft: "Arnold Palmer" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "SULPHITE"], allergenFrom: "menu",
    tip: "Only here for Christmas. Say so.",
  },
  {
    slug: "oklahoma-burger", name: "Oklahoma Burger", price: "$24.90", menus: ["cafe"], section: "Lunch", photo: "oklahoma-burger",
    say: "A smash patty with onions pressed in, bacon and jalapeño jam, red cheddar, pickles and American mustard on a seeded bun, with fries.",
    from: "Jam and pickles made here.",
    diet: [], noSwap: "No gluten free bun.",
    add: ["Make it a double $8", "Miso mayo $3.50"],
    drink: { bar: "Stone & Wood Pacific Ale", soft: "Custard shake" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "SESAME", "SULPHITE"], allergenFrom: "card",
    tip: "Fries are already on the plate. Offer the shake.",
  },
  {
    slug: "blt", name: "BLT Sandwich", price: "$23.90", menus: ["cafe"], section: "Lunch", photo: "blt",
    say: "Double-smoked bacon, tomato, baby gem, miso mayo and our bacon, onion and jalapeño jam on fresh sourdough.",
    from: "Double-smoked streaky bacon. Our own sourdough.",
    diet: ["GFO"], swap: "Gluten free bread.",
    add: ["Avo $4.50", "Double bacon $7"],
    drink: { bar: "Great Northern Super Crisp", soft: "Southern Iced Tea" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "SULPHITE"], allergenFrom: "card",
  },
  {
    slug: "wombok-chicken-salad", name: "Chopped Wombok Chicken Salad", price: "$22.90", menus: ["cafe"], section: "Lunch", photo: "wombok-salad",
    say: "Wombok slaw with miso poached chicken, crispy wonton, fried shallots, mint, coriander and a sesame miso citrus dressing.",
    from: "Free range chicken, poached here. Dressing made here.",
    diet: ["GF", "DF"],
    add: ["Avo $6.50", "Grilled halloumi $8"],
    drink: { bar: "Sauvignon Blanc", soft: "Watermelon and mint juice" },
    contains: ["SOY", "SESAME", "SULPHITE"], ask: ["GLUTEN"], allergenFrom: "card",
    tip: "The light lunch. Fresh, crunchy, lots of herbs.",
  },
]

export function itemsFor(menu: MenuKey): MenuItem[] {
  return ITEMS.filter((i) => i.menus.includes(menu))
}

/** Allergens shown as "contains", gluten and wheat folded into one tag. */
export function allergenTags(list: Allergen[]): string[] {
  const out: string[] = []
  for (const a of list) {
    if (a === "WHEAT" && list.includes("GLUTEN")) continue
    out.push(ALLERGEN_LABEL[a])
  }
  return out
}
