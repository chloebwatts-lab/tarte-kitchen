/**
 * Currumbin menu guide (Chloe, 14 Dec 2026): what front of house needs to
 * know about each dish, in one card. One source for the app page
 * (/kitchen/menu), the quiz (/kitchen/menu/quiz) and the print-out.
 *
 * Rules for editing:
 *  - Dishes and prices follow the printed November 2026 Beach House menus.
 *  - "from" is only what an invoice, the printed menu or a recipe card backs
 *    up. No guesses.
 *  - "contains" comes from the recipe cards (allergenFrom "card"), or from
 *    the menu wording when the dish has no current card ("menu"). Where the
 *    card and the printed menu disagree, the card wins and the dish is shown
 *    as containing the allergen (Chloe, 14 Dec 2026: staff answer the guest
 *    from the card, they do not go and ask the chefs).
 *  - "where" says which part of the dish carries each allergen, traced from
 *    the recipe card down to the ingredient.
 *  - "sell" is the line said at the table. "know" is the short answer to
 *    what guests ask: how to say it, what a word means, raw, spicy.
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
  /** Also on the afternoon menu (Monday to Friday 2 to 3pm). */
  afternoon?: boolean
  /** What it is, in one line. */
  say: string
  /** The line that sells it at the table. */
  sell: string
  /** Where it comes from. Verified only. */
  from?: string
  /** For the quiz: the thing and the place, when there is one clear answer. */
  origin?: { what: string; where: string }
  /** Short answers to what guests ask: how to say it, what a word means, raw, spicy. */
  know?: string[]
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
  /** Which part of the dish carries the allergens. */
  where?: string
  allergenFrom: "card" | "menu"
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
  "Prawns are Mooloolaba king prawns. Barramundi is Coral Coast. Spanner crab is Queensland wild caught. Tuna is Australian yellowfin.",
  "GFO means we can make it gluten free. DFO dairy free. VO vegetarian.",
  "Bar opens at 10am. Happy hour is 2 to 3pm, cocktails $15.",
  "Afternoon menu is Monday to Friday 2 to 3pm. Weekends 3 to 4pm is snacks only. Desserts until sold out.",
  "Sundays have a 5% surcharge.",
  "Allergy? The card tells you what is in the dish and where. Answer the guest, then put the allergy on the order so the kitchen sees it.",
  "Coeliac or a serious allergy: one kitchen handles gluten, nuts, sesame, fish and shellfish, so we cannot promise no traces. Say so kindly.",
]

/** How to use a card at the table. Shown above the dishes. */
export const AT_THE_TABLE = "Every table: say what it is, say the Sell it line like you mean it, then offer one side and one drink."

export const ITEMS: MenuItem[] = [
  // ───────── Starters ─────────
  {
    slug: "sourdough-hot-honey", name: "Sourdough & Hot Honey Butter", price: "$15.50", menus: ["restaurant"], section: "Starters", photo: "sourdough", afternoon: true,
    say: "Fresh white sourdough with butter, house chilli honey and everything bagel seasoning.",
    sell: "Our own sourdough with hot honey butter. Sweet, salty, a little heat. The easy yes while the table reads the menu.",
    from: "Sourdough baked by our own bakery. Chilli honey made here.",
    know: [
      "Hot honey is honey with chilli and a little vinegar. Sweet first, then a gentle heat.",
      "Everything bagel seasoning is sesame, poppy seeds, garlic, onion, rosemary, salt and pepper.",
    ],
    diet: [], noSwap: "No gluten free version.",
    add: ["Burrata $10", "Prosciutto $9"],
    drink: { bar: "Prosecco", soft: "Southern Iced Tea" },
    contains: ["GLUTEN", "WHEAT", "MILK", "SESAME"], allergenFrom: "card",
    where: "Gluten is the bread. Dairy is the butter. Sesame is the bagel seasoning.",
  },
  {
    slug: "crispy-chilli-burrata", name: "Crispy Chilli Burrata", price: "$29.90", menus: ["restaurant"], section: "Starters", photo: "burrata", afternoon: true,
    say: "Byron Bay burrata on fresh heirloom cherry tomatoes with our house crispy chilli and basil.",
    sell: "Cut it open and the cream runs into the tomatoes and chilli oil. Add sourdough to mop it all up.",
    from: "Byron Bay burrata. Crispy chilli made here.",
    know: [
      "Burrata (boo-RAH-tah) is a ball of fresh mozzarella with a soft cream centre.",
      "Crispy chilli is our own chilli oil with shallot, garlic, cinnamon and star anise.",
      "It comes without bread. Always offer the sourdough.",
    ],
    diet: [], noSwap: "The burrata is the dish. No dairy free version.",
    add: ["Fresh sourdough $5.50", "Prosciutto $9"],
    drink: { bar: "Rosé", soft: "Watermelon and mint juice" },
    contains: ["MILK", "SOY"], allergenFrom: "card",
    where: "Dairy is the burrata. Soy is the tamari in the crispy chilli. No gluten unless they add sourdough.",
  },
  {
    slug: "charcuterie", name: "Charcuterie", price: "$29.50", menus: ["restaurant"], section: "Starters", photo: "charcuterie", afternoon: true,
    say: "Prosciutto, finocchiona and classic salami with cornichons, pickled red onion, hummus and fresh sourdough.",
    sell: "A board made for sharing over a drink. Three cured meats, our own pickles and sourdough. Lovely with a spritz.",
    from: "Pickled onion and sourdough made here.",
    know: [
      "Say it shar-KOO-tuh-ree.",
      "Finocchiona (fin-ok-YOH-nah) is an Italian salami with fennel.",
      "Cornichons (KOR-nee-shon) are tiny tart French pickles.",
    ],
    diet: [], noSwap: "Not gluten free.",
    add: ["Burrata $10", "Fresh sourdough $5.50"],
    drink: { bar: "Aperol Spritz", soft: "Old Fashioned Lemonade" },
    contains: ["GLUTEN", "WHEAT", "SESAME", "SULPHITE"], allergenFrom: "menu",
    where: "Gluten is the sourdough. Sesame is the bagel seasoning on the board.",
  },
  {
    slug: "pressed-tuna", name: "Pressed Tuna & Green Tomato", price: "$28", menus: ["restaurant"], section: "Starters", photo: "pressed-tuna", afternoon: true,
    say: "Raw yellowfin tuna, pressed thin, with salted green tomato, fried capers, shallot, chive and Joseph's First Run olive oil.",
    sell: "Our lightest plate. Paper thin raw tuna, salty capers and beautiful olive oil. Perfect with a glass of Prosecco.",
    from: "Australian yellowfin tuna, sashimi grade.",
    know: [
      "It is served raw, like a carpaccio. Say so before they order.",
      "No gluten and no dairy as it comes.",
    ],
    diet: ["GF", "DF"], noSwap: "Served raw. It cannot be cooked.",
    add: ["S&P crisps $4", "Fresh sourdough $5.50"],
    drink: { bar: "Prosecco", soft: "Watermelon and mint juice" },
    contains: ["FISH"], allergenFrom: "menu",
    where: "Fish only. Crisps and sourdough are extras.",
  },

  // ───────── Brunch ─────────
  {
    slug: "roti-canai", name: "Roti Canai", price: "$24.90", menus: ["restaurant"], section: "Brunch", photo: "roti-canai",
    say: "Miso scrambled eggs and crispy potato hash on grilled roti with our green curry sauce.",
    sell: "Brunch with a twist. Flaky grilled roti, soft miso eggs, crispy hash and a fragrant green curry to drag it all through.",
    from: "Green curry sauce and hash made here.",
    know: [
      "Roti canai (ROH-tee cha-NAI) is a flaky Malaysian flatbread.",
      "The curry is coconut based with lemongrass, ginger and lime leaf.",
      "Not vegetarian. There is fish sauce in the green curry.",
    ],
    diet: [], noSwap: "No gluten free version. Not vegetarian: fish sauce in the curry.",
    add: ["Avo $6.50", "Grilled halloumi $8"],
    drink: { bar: "Grande Mimosa", soft: "Fresh orange juice" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "FISH", "SULPHITE"], allergenFrom: "card",
    where: "Gluten and soy are the roti. Fish is the fish sauce in the curry. Dairy is in the eggs and the hash.",
  },
  {
    slug: "crumpet-benny", name: "Crumpet Benny", price: "$26.90 bacon · $28.90 salmon", menus: ["restaurant"], section: "Brunch",
    say: "Free range poached eggs and miso hollandaise on our own wholemeal crumpet, with bacon or smoked salmon.",
    sell: "Our benny sits on a crumpet we make ourselves, so the miso hollandaise soaks right in.",
    from: "Crumpet made by our bakery. Hollandaise made here.",
    know: [
      "Miso hollandaise is classic hollandaise with white miso. Rich and savoury.",
      "Always ask: bacon or smoked salmon.",
    ],
    diet: ["GFO"], swap: "Bacon or smoked salmon. Gluten free bread instead of the crumpet.",
    add: ["House potato hash $7.50", "Avo $6.50"],
    drink: { bar: "Grande Mimosa", soft: "Tarte House Blend coffee" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "SULPHITE"], optional: [{ allergen: "FISH", when: "with salmon" }], allergenFrom: "card",
    where: "Gluten is the crumpet. Dairy, egg and soy are in the hollandaise, so it cannot be dairy free.",
  },
  {
    slug: "miso-scramble", name: "Miso Scramble", price: "$23.90", menus: ["restaurant", "cafe"], section: "Brunch", photo: "miso-scramble",
    say: "Soft miso scrambled eggs on white sourdough with togarashi, parmesan and chives.",
    sell: "Our signature eggs. Soft and creamy, with white miso for a deep savoury flavour. Not salty, just more.",
    from: "Free range eggs. Our own sourdough.",
    know: [
      "Miso is a Japanese fermented soybean paste. It is whisked into the eggs.",
      "Togarashi (toh-gah-RAH-shee) is a Japanese chilli spice sprinkle.",
    ],
    diet: ["GFO", "V"], swap: "Gluten free bread.", noSwap: "The miso is in the egg mix. It cannot come out.",
    add: ["House potato hash $7.50", "Double-smoked bacon $7", "Smoked salmon $9.50"],
    drink: { bar: "Breakfast Mary", soft: "Tarte House Blend coffee" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "SESAME"], allergenFrom: "card",
    where: "Gluten is the sourdough. Soy is the miso. Dairy is the cream in the eggs and the parmesan. Sesame is the togarashi, which can be left off.",
  },
  {
    slug: "brunch-edit", name: "The Tarte Brunch Edit", price: "$25.90", menus: ["restaurant"], section: "Brunch",
    say: "A brunch board. Boiled eggs, everything bagel, hash, avo, goat's cream, pickles and raspberry jam, with your pick of salmon, greens or prosciutto.",
    sell: "A little of everything on one board, built your way. The one for the guest who cannot choose.",
    from: "Bagel, hash, pickles and jam all made here.",
    know: ["Always ask which one: hot smoked salmon (+$3), sautéed greens or prosciutto."],
    diet: ["VO", "GFO"], swap: "Pick one: hot smoked salmon (+$3), sautéed greens or prosciutto. Gluten free bread.",
    add: ["Hot smoked salmon +$3", "Grilled halloumi $8"],
    drink: { bar: "Prosecco", soft: "Fresh orange juice" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "SESAME", "SULPHITE"], optional: [{ allergen: "FISH", when: "with salmon" }], allergenFrom: "card",
    where: "Gluten and sesame are the everything bagel. Dairy is the goat's cream and the hash.",
  },
  {
    slug: "creme-brulee-pancakes", name: "Crème Brûlée Pancakes", price: "$26.90", menus: ["restaurant"], section: "Brunch", photo: "pancakes",
    say: "Buttermilk pancakes under French vanilla bean custard, torched like a crème brûlée, with fresh berries.",
    sell: "The showstopper. Vanilla bean custard torched to order so the top cracks like a crème brûlée. One for the table to share.",
    from: "Custard made here with real vanilla bean.",
    know: ["Say it krem broo-LAY. It means burnt cream."],
    diet: [], noSwap: "No gluten free or dairy free version.",
    add: ["Double-smoked bacon $7"],
    drink: { bar: "Maca Espresso", soft: "Crème brûlée cold foam coffee" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG"], allergenFrom: "card",
    where: "Gluten, dairy and egg are in both the pancakes and the custard.",
  },
  {
    slug: "og-burrito", name: "OG Burrito", price: "$25.90", menus: ["restaurant"], section: "Brunch",
    say: "Bacon, fried potato, onion, peppers, cheese, guacamole and fried eggs, with jalapeños and hot sauce.",
    sell: "A proper breakfast burrito. Bacon, fried eggs, crispy potato, melted cheese and guac, with as much heat as they like.",
    from: "Double-smoked streaky bacon. Free range eggs.",
    know: ["Ask how hot they like it. Jalapeños and hot sauce can come off."],
    diet: [], swap: "No jalapeños or hot sauce for a mild one.", noSwap: "No gluten free wrap.",
    add: ["House potato hash $7.50", "Avo $6.50"],
    drink: { bar: "Balter Cerveza", soft: "Old Fashioned Lemonade" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG"], allergenFrom: "card",
    where: "Gluten is the tortilla. Dairy is the cheese and the hash.",
  },
  {
    slug: "twice-salmon-bagel", name: "Twice Salmon Bagel", price: "$28.90", menus: ["restaurant"], section: "Brunch", photo: "twice-salmon-bagel", afternoon: true,
    say: "Smoked salmon on our own bagel with herbed cream cheese, house pickles, pickled red onion and capers two ways.",
    sell: "A bagel we bake ourselves, piled with smoked salmon, herbed cream cheese and capers both fresh and crispy.",
    from: "Bagel baked by our bakery. Pickles made here.",
    diet: ["GFO"], swap: "Gluten free bread instead of the bagel.",
    add: ["Avo $6.50", "Poached or fried egg $4"],
    drink: { bar: "Prosecco", soft: "Fresh orange juice" },
    contains: ["GLUTEN", "WHEAT", "MILK", "SESAME", "FISH"], allergenFrom: "menu",
    where: "Gluten and sesame are the bagel. Dairy is the cream cheese.",
  },
  {
    slug: "eggs-your-way", name: "Eggs Your Way", price: "$15.90", menus: ["restaurant"], section: "Brunch",
    say: "Two free range eggs, poached or fried, on white or grain sourdough.",
    sell: "Simple and done properly. Free range eggs on our own sourdough. Then build it with sides.",
    from: "Free range eggs. Our own sourdough.",
    know: ["Always ask: poached or fried, white or grain."],
    diet: ["GFO", "V"], swap: "Poached or fried. White or grain. Gluten free bread.",
    add: ["Double-smoked bacon $7", "Avo $6.50", "House potato hash $7.50"],
    drink: { bar: "Grande Mimosa", soft: "Tarte House Blend coffee" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG"], allergenFrom: "card",
    where: "Gluten is the sourdough. Dairy is the butter on the toast.",
  },
  {
    slug: "avo-toast", name: "Avo Toast", price: "$21.90", menus: ["restaurant", "cafe"], section: "Brunch",
    say: "Avo on grain sourdough with fried shallots, fried garlic, spicy caramelised peanuts, coriander and spring onion.",
    sell: "Not your usual avo toast. Crunchy fried shallots and garlic, spicy caramelised peanuts and fresh herbs on our grain sourdough.",
    from: "Our own grain sourdough.",
    know: ["It has peanuts. Say so every time."],
    diet: ["V", "GFO", "DFO"], swap: "Gluten free bread. Dairy free on request.",
    add: ["Poached or fried egg $4", "Miso scrambled eggs $5.50", "Smoked salmon $9.50"],
    drink: { bar: "Sauvignon Blanc", soft: "Green smoothie" },
    contains: ["GLUTEN", "WHEAT", "MILK", "PEANUT"], allergenFrom: "menu",
    where: "Gluten is the sourdough. Peanuts are the topping. For a dairy allergy, order it dairy free.",
  },
  {
    slug: "whipped-yoghurt-pear", name: "Whipped Yoghurt & Poached Pear", price: "$23.90", menus: ["restaurant", "cafe"], section: "Brunch",
    say: "Mascarpone whipped yoghurt with spiced poached pears, strawberry syrup and our house granola.",
    sell: "The light, fresh one. Silky whipped yoghurt, spiced poached pears and our own crunchy granola.",
    from: "Granola made here. Pears poached here.",
    know: ["The granola has nuts. Say so."],
    diet: [], noSwap: "No dairy free version.",
    add: [],
    drink: { bar: "Grande Mimosa", soft: "Fresh mint tea" },
    contains: ["GLUTEN", "MILK", "TREE_NUT", "SULPHITE"], allergenFrom: "card",
    where: "Dairy is the yoghurt and mascarpone. Nuts and gluten are the granola.",
  },

  // ───────── Lunch ─────────
  {
    slug: "chicken-sandwich", name: "Chicken Sandwich", price: "$24.90", menus: ["restaurant", "cafe"], section: "Lunch", photo: "chicken-sandwich", afternoon: true,
    say: "Poached free range chicken with miso mayo, pickled cucumber, crispy chicken skin and watercress on white sourdough.",
    sell: "A proper chicken sandwich. Juicy poached chicken, miso mayo and shards of crispy chicken skin for crunch, on our own sourdough.",
    from: "Free range chicken, poached here. Our own sourdough.",
    know: ["Dairy free as it comes."],
    diet: ["DF", "GFO"], swap: "Gluten free bread.",
    add: ["Fries $10", "Avo $6.50"],
    drink: { bar: "Chardonnay", soft: "Southern Iced Tea" },
    contains: ["GLUTEN", "WHEAT", "EGG", "SOY", "SULPHITE"], allergenFrom: "card",
    where: "Gluten is the sourdough. Egg and soy are the miso mayo.",
  },
  {
    slug: "chicken-milanese", name: "Chicken Milanese & Prosciutto Summer Salad", price: "$28.90", menus: ["restaurant"], section: "Lunch",
    say: "Herb crumbed free range chicken schnitzel with crispy prosciutto and a green salad with orange, avocado and Amazu dressing.",
    sell: "Golden herb crumbed chicken, crispy prosciutto and a bright salad with orange and avocado. Crunchy and fresh at once.",
    from: "Free range chicken, crumbed here.",
    know: [
      "Milanese (mil-ah-NAY-zeh) is a thin crumbed cutlet, Milan style.",
      "Amazu (ah-MAH-zoo) is a sweet rice vinegar dressing.",
    ],
    diet: [], noSwap: "The crumb has gluten. No gluten free version.",
    add: ["Side fries $5", "Fried egg $4"],
    drink: { bar: "Peroni", soft: "Old Fashioned Lemonade" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SULPHITE"], allergenFrom: "card",
    where: "Gluten is the crumb. Egg and dairy are in the crumbing and the butter.",
  },
  {
    slug: "fish-and-chips", name: "Fish & Chips", price: "$31.90", menus: ["restaurant", "cafe"], section: "Lunch", afternoon: true,
    say: "Tempura gurnard with shoestring fries, a fresh green salad with lemon dressing and green pepper amazu.",
    sell: "Fish and chips done light. Crisp tempura, sweet white fish, and a sharp green pepper amazu instead of heavy tartare.",
    from: "Gurnard, usually from New Zealand.",
    know: [
      "Gurnard is a sweet, firm white fish.",
      "Amazu (ah-MAH-zoo) is a sweet rice vinegar dressing. Ours has green pepper.",
    ],
    diet: ["DF"], noSwap: "The batter has gluten. No gluten free version.",
    add: ["Miso mayo $3.50", "Broccolini and asparagus $9.50"],
    drink: { bar: "Stone & Wood Pacific Ale", soft: "Old Fashioned Lemonade" },
    contains: ["GLUTEN", "WHEAT", "FISH"], allergenFrom: "menu",
    where: "Gluten is the tempura batter. No dairy.",
  },
  {
    slug: "prawn-roll", name: "Old Bay Prawn Roll", price: "$39.90", menus: ["restaurant"], section: "Lunch", photo: "prawn-roll", afternoon: true,
    say: "Fresh local prawns in our Old Bay mayo with garlic butter, celery and chives in a warm brioche bun, with house crisps.",
    sell: "Our take on a lobster roll, with local king prawns. Generous, buttery, a little spice from the Old Bay. The treat lunch.",
    from: "King prawns from Mooloolaba, Queensland.", origin: { what: "the prawns in the Prawn Roll", where: "Mooloolaba, Queensland" },
    know: ["Old Bay is the classic American seafood spice: celery salt, paprika and pepper."],
    diet: ["GFO"], swap: "Gluten free bread instead of the brioche.",
    add: ["Fries $10", "Fresh green salad $9"],
    drink: { bar: "Sauvignon Blanc", soft: "Arnold Palmer" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SESAME", "CRUSTACEAN"], allergenFrom: "menu",
    where: "Shellfish is the prawns. Gluten is the brioche. Dairy is the brioche and the garlic butter. Egg is the mayo.",
  },
  {
    slug: "tuna-nicoise", name: "Aegean Tuna Niçoise", price: "$33.90", menus: ["restaurant"], section: "Lunch", photo: "nicoise", afternoon: true,
    say: "Sesame crusted seared tuna with asparagus, heirloom tomatoes, cucumber, crispy herb potatoes, capers and a lemon anchovy dressing.",
    sell: "Summer on a plate. Rare seared tuna in a sesame crust, crispy herb potatoes and a bright lemon dressing. Fresh but filling.",
    from: "Australian yellowfin tuna, sashimi grade.",
    know: [
      "Say it nee-SWAHZ. A classic salad from Nice, France.",
      "Aegean is ih-JEE-un, the sea between Greece and Türkiye.",
      "The tuna is seared rare, pink in the middle. Tell the guest.",
    ],
    diet: [], swap: "Sirloin instead of tuna (+$3), or grilled halloumi. Poached chicken on the afternoon menu.", noSwap: "The dressing has anchovy.",
    add: ["Poached or fried egg $4", "Avo $6.50"],
    drink: { bar: "Rosé", soft: "Watermelon and mint juice" },
    contains: ["SESAME", "FISH", "SULPHITE"], optional: [{ allergen: "MILK", when: "with halloumi" }], allergenFrom: "card",
    where: "Fish is the tuna and the anchovy in the dressing. Sesame is the crust. No gluten or dairy with the tuna.",
  },
  {
    slug: "grilled-barramundi", name: "Grilled Barramundi", price: "$39.90", menus: ["restaurant"], section: "Lunch",
    say: "Grilled barramundi in our green curry broth with charred broccolini, pickled green tomato, coriander and warm roti.",
    sell: "Grilled barramundi in a fragrant coconut green curry broth, with warm roti to soak it all up. Light, but full of flavour.",
    from: "Coral Coast barramundi, Australian.", origin: { what: "the barramundi", where: "Coral Coast, Australia" },
    know: [
      "The broth is coconut based with lemongrass, ginger and lime leaf.",
      "The roti is for the broth. Tell them to dip it.",
    ],
    diet: ["GFO"], swap: "Gluten free without the roti.",
    add: ["Broccolini and asparagus $9.50", "Fries $10"],
    drink: { bar: "Sauvignon Blanc", soft: "Cloudy apple juice" },
    contains: ["GLUTEN", "WHEAT", "SOY", "FISH", "SULPHITE"], allergenFrom: "menu",
    where: "Gluten and soy are the roti. There is fish sauce in the broth.",
  },
  {
    slug: "steak-frites", name: "Steak & Frites", price: "$41.90", menus: ["restaurant"], section: "Lunch", photo: "steak-frites",
    say: "Grilled sirloin with skin-on shoestring fries, chimichurri, our L'entrecôte sauce and mustard butter.",
    sell: "A Paris bistro classic. Sirloin off the grill, a pile of skin-on fries and our herby, buttery L'entrecôte sauce.",
    from: "Sauces and mustard butter made here.",
    know: [
      "Always ask how they would like it cooked.",
      "L'entrecôte (lon-truh-COAT) is the famous Paris steak sauce: butter, herbs, mustard and capers.",
      "Chimichurri (chim-ee-CHOO-ree) is a fresh parsley, garlic and oil sauce from Argentina.",
    ],
    diet: ["GFO"], swap: "Sauce on the side. Gluten free without the L'entrecôte sauce and mustard butter. Chimichurri stays.",
    add: ["Side green salad $5", "Fried egg $4", "Exotic mushrooms $7.50"],
    drink: { bar: "Rosé", soft: "Arnold Palmer" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "FISH", "SULPHITE"], allergenFrom: "card",
    where: "Every allergen is in the L'entrecôte sauce and the mustard butter. Steak, fries and chimichurri have none on the recipe card.",
  },
  {
    slug: "crab-linguine", name: "Crab Linguine", price: "$39.90", menus: ["restaurant"], section: "Lunch", afternoon: true,
    say: "Spanner crab through linguine with herb confit tomato, garlic, chilli oil, white wine and parsley.",
    sell: "Real picked spanner crab tossed through linguine with confit tomato, garlic and a little chilli. Simple, generous and a bit special.",
    from: "Queensland wild caught spanner crab.",
    know: [
      "Real picked crab, not crab stick.",
      "A little chilli from the oil. Less on request.",
    ],
    diet: ["DFO"], swap: "Dairy free on request. Less chilli on request.", noSwap: "No gluten free pasta.",
    add: ["Fresh sourdough $5.50", "Fresh green salad $9"],
    drink: { bar: "Chardonnay", soft: "Old Fashioned Lemonade" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "CRUSTACEAN", "SULPHITE"], allergenFrom: "card",
    where: "Shellfish is the crab. Gluten and egg are the pasta. Dairy is the butter, which can come out.",
  },
  {
    slug: "pea-fritters", name: "Pea Fritters", price: "$25.90", menus: ["restaurant", "cafe"], section: "Lunch", photo: "pea-fritters",
    say: "Herbed green pea and halloumi fritters with a green salad and our spicy sweet chilli sauce.",
    sell: "Our vegetarian favourite. Golden pea and halloumi fritters, a crunchy salad and a sweet chilli sauce we make ourselves.",
    from: "Fritters and sweet chilli sauce made here.",
    know: ["The sweet chilli sauce is made here and has a little heat."],
    diet: ["V"], noSwap: "Halloumi is in the fritter, so no dairy free version. Not gluten free.",
    add: ["Poached or fried egg $4", "Avo $6.50", "Smoked salmon $9.50"],
    drink: { bar: "Sauvignon Blanc", soft: "Watermelon and mint juice" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "SULPHITE"], allergenFrom: "card",
    where: "Dairy and egg are in the fritter. Gluten and soy are the soy sauce in the sweet chilli.",
  },

  // ───────── Kids ─────────
  {
    slug: "kids-lunch-board", name: "Kids Lunch Board", price: "$21", menus: ["restaurant"], section: "Kids", afternoon: true,
    say: "Fish and chips or butter and cheese pasta, with a fresh juice and a mini choc chip cookie.",
    sell: "Juice and a mini choc chip cookie are included. Parents love hearing that.",
    diet: [], swap: "Fish and chips or pasta.",
    add: [],
    drink: { soft: "Cloudy apple juice" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY"], optional: [{ allergen: "FISH", when: "with fish and chips" }], allergenFrom: "menu",
  },
  {
    slug: "kids-breakfast-board", name: "Kids Breakfast Board", price: "$20", menus: ["restaurant"], section: "Kids",
    say: "Fried or scrambled eggs on toast, with a fresh juice and a mini choc chip cookie.",
    sell: "Eggs their way on toast, with a juice and a mini cookie included.",
    diet: [], swap: "Fried or scrambled.",
    add: [],
    drink: { soft: "Fresh orange juice" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY"], allergenFrom: "menu",
  },

  // ───────── Dessert ─────────
  {
    slug: "cookie-skillet", name: "Choc Chip Cookie Skillet", price: "$18", menus: ["restaurant", "cafe"], section: "Dessert", photo: "cookie-skillet", afternoon: true,
    say: "A brown butter choc chip cookie baked in a skillet and served warm, with crème fraîche or vanilla bean ice cream.",
    sell: "Baked to order and served warm in the skillet, gooey in the middle. Order it early so it lands with the coffees.",
    from: "Baked to order by us.",
    know: ["It is baked to order, so it takes a little while. Tell the table."],
    diet: [], swap: "Crème fraîche or ice cream. Make it pistachio for $2.",
    add: ["Make it pistachio +$2"],
    drink: { bar: "Maca Espresso", soft: "Parisian Hot Chocolate" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY"], optional: [{ allergen: "TREE_NUT", when: "with pistachio" }], allergenFrom: "card",
    where: "Gluten, dairy, egg and soy are all in the cookie. Pistachio adds tree nuts.",
  },
  {
    slug: "creme-brulee-cheesecake", name: "Crème Brûlée Cheesecake", price: "$13.90", menus: ["restaurant"], section: "Dessert", afternoon: true,
    say: "New York style baked ricotta cheesecake with a torched crème brûlée top.",
    sell: "Baked ricotta cheesecake with a torched crème brûlée top that cracks under the spoon.",
    from: "Made by our pastry team.",
    diet: [], noSwap: "Not gluten free. The recipe has a biscuit base.",
    add: [],
    drink: { bar: "Prosecco", soft: "Tarte House Blend coffee" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG"], allergenFrom: "card",
    where: "Gluten is the biscuit base. Dairy and egg are the filling.",
  },
  {
    slug: "key-lime-pie", name: "Key Lime Pie", price: "$12.90", menus: ["restaurant"], section: "Dessert", afternoon: true,
    say: "Caramelised biscuit base, key lime curd, whipped cream and lime zest.",
    sell: "Sharp, fresh and creamy. The one to offer after a big lunch.",
    from: "Made by our pastry team.",
    know: ["Key lime pie is an American classic from Florida. Tart lime curd on a biscuit base."],
    diet: [],
    add: [],
    drink: { bar: "Margarita", soft: "Southern Iced Tea" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG"], allergenFrom: "menu",
    where: "Gluten is the biscuit base. Dairy is the cream and the curd.",
  },

  // ───────── Cafe only ─────────
  {
    slug: "maple-bacon-bagel", name: "Maple Bacon Bagel", price: "$22.90", menus: ["cafe"], section: "Brunch",
    say: "Maple bacon, a free range egg, hot honey and herbed cream cheese on our everything bagel, with crisps.",
    sell: "Sweet, salty and a little spicy. Maple bacon and hot honey on our own everything bagel.",
    from: "Bagel baked by our bakery. Hot honey made here.",
    know: ["Hot honey is honey with chilli. Sweet first, then a gentle heat."],
    diet: ["GFO"], swap: "Gluten free bread instead of the bagel, and no mustard butter.",
    add: ["House potato hash $7.50", "Avo $6.50"],
    drink: { bar: "Breakfast Mary", soft: "Tarte House Blend coffee" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "SESAME"], allergenFrom: "card",
    where: "Gluten and sesame are the bagel. Dairy is the cream cheese. Soy is the miso in the egg. The recipe card also has a mustard butter with flour in it.",
  },
  {
    slug: "bec-bagel", name: "BEC Bagel", price: "$22.90", menus: ["cafe"], section: "Brunch", photo: "bec-bagel",
    say: "Bacon, egg and cheese on our bagel with Tarte pickles, gochujang mayo and house BBQ sauce.",
    sell: "The classic bacon, egg and cheese, done our way with gochujang mayo and our own BBQ sauce. Hungry? Make it a double.",
    from: "Bagel, pickles and BBQ sauce all made here.",
    know: ["Gochujang (GO-choo-jang) is a Korean chilli paste. It gives the mayo a gentle heat."],
    diet: ["GFO"], swap: "Gluten free bread instead of the bagel, and no BBQ sauce.",
    add: ["Make it a double $8", "House potato hash $7.50"],
    drink: { bar: "Breakfast Mary", soft: "Tarte House Blend coffee" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "SESAME", "FISH", "SULPHITE"], allergenFrom: "card",
    where: "Gluten and sesame are the bagel. Our BBQ sauce has soy sauce (gluten) and Worcestershire (fish).",
  },
  {
    slug: "guzzy-burrito", name: "Guzzy Burrito", price: "$23.50", menus: ["cafe"], section: "Brunch", photo: "guzzy-burrito",
    say: "Scrambled eggs, bacon, potato hash, jalapeño salsa, pico de gallo, guacamole and cheddar, with our spicy BBQ sauce.",
    sell: "Our loaded breakfast burrito. Soft scrambled eggs, bacon, crispy hash, guac and a spicy BBQ sauce.",
    from: "Hash, salsa and BBQ sauce made here.",
    know: [
      "It has a kick: jalapeño salsa and spicy BBQ sauce.",
      "Pico de gallo (PEE-ko de GUY-oh) is fresh chopped tomato salsa.",
    ],
    diet: [], noSwap: "No gluten free wrap.",
    add: ["House potato hash $7.50", "Avo $6.50"],
    drink: { bar: "Balter Cerveza", soft: "Old Fashioned Lemonade" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "FISH", "SULPHITE"], allergenFrom: "card",
    where: "Gluten is the tortilla. Dairy is the cheese, eggs and hash. Soy is the miso in the eggs. Our BBQ sauce has Worcestershire (fish).",
  },
  {
    slug: "lox-bagel", name: "Lox Bagel", price: "$24.90", menus: ["cafe"], section: "Brunch", photo: "lox-bagel",
    say: "Smoked salmon, herb cream cheese, pickled onion, crispy capers and watercress on our own bagel, with house crisps.",
    sell: "The New York classic on a bagel we bake ourselves. Smoked salmon, herb cream cheese, capers and pickled onion.",
    from: "Bagel baked by our bakery.",
    know: ["Lox is the New York word for cured salmon."],
    diet: ["GFO"], swap: "Gluten free bread instead of the bagel.",
    add: ["Avo $6.50", "Poached or fried egg $4"],
    drink: { bar: "Prosecco", soft: "Fresh orange juice" },
    contains: ["GLUTEN", "WHEAT", "MILK", "SESAME", "FISH"], allergenFrom: "menu",
    where: "Gluten and sesame are the bagel. Dairy is the cream cheese.",
  },
  {
    slug: "b-and-e", name: "B&E", price: "$18.90", menus: ["cafe"], section: "Brunch",
    say: "Bacon, fried egg, red cheddar, pickles, gochujang mayo and house BBQ sauce on a soft milk bun.",
    sell: "The grab and go hero. Bacon, fried egg and red cheddar on a soft milk bun with our own BBQ sauce. Add a coffee.",
    from: "Double-smoked streaky bacon. Free range egg.",
    know: ["Gochujang (GO-choo-jang) is a Korean chilli paste. It gives the mayo a gentle heat."],
    diet: ["GFO"], swap: "Gluten free bread instead of the bun, and no BBQ sauce.",
    add: ["Make it a double $8", "House potato hash $7.50"],
    drink: { soft: "Tarte House Blend coffee" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "FISH", "SULPHITE"], allergenFrom: "card",
    where: "Gluten, dairy and egg are in the milk bun. Our BBQ sauce has soy sauce (gluten) and Worcestershire (fish).",
  },
  {
    slug: "chilli-benny", name: "Chilli Benny", price: "$24.90 bacon · $26.90 salmon", menus: ["cafe"], section: "Brunch",
    say: "Free range poached eggs, miso hollandaise and our crispy chilli on white sourdough, with bacon or smoked salmon.",
    sell: "Our benny with a kick. Miso hollandaise and house crispy chilli over soft poached eggs.",
    from: "Hollandaise and crispy chilli made here.",
    know: [
      "Crispy chilli is our own chilli oil with shallot and garlic.",
      "Always ask: bacon or smoked salmon.",
    ],
    diet: ["GFO"], swap: "Bacon or smoked salmon. Gluten free bread.",
    add: ["House potato hash $7.50", "Avo $6.50"],
    drink: { bar: "Grande Mimosa", soft: "Tarte House Blend coffee" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "SULPHITE"], optional: [{ allergen: "FISH", when: "with salmon" }], allergenFrom: "card",
    where: "Gluten is the sourdough. Dairy, egg and soy are in the hollandaise, so it cannot be dairy free.",
  },
  {
    slug: "acai", name: "Acai", price: "$19.90", menus: ["cafe"], section: "Brunch", photo: "acai",
    say: "Acai with berries, banana, house granola, macadamia praline and house meringue.",
    sell: "Cold, fresh and a bit of a treat. Acai topped with our own granola, macadamia praline and meringue.",
    from: "Granola, praline and meringue made here.",
    know: [
      "Say it ah-sigh-EE.",
      "It has nuts in the praline and the granola. Say so.",
    ],
    diet: ["V", "GFO"], swap: "Gluten free without the granola.",
    add: ["Peanut butter $2", "Nutella $3"],
    drink: { soft: "Fresh mint tea" },
    contains: ["GLUTEN", "EGG", "TREE_NUT", "SULPHITE"], optional: [{ allergen: "PEANUT", when: "with peanut butter" }], allergenFrom: "card",
    where: "Tree nuts are the praline and the granola. Gluten is the granola. Egg is the meringue.",
  },
  {
    slug: "christmas-sandwich", name: "Christmas Sandwich", price: "$25.90", menus: ["cafe"], section: "Lunch",
    say: "Poached free range chicken, cranberry sauce, potato hash, pickles, miso mayo and watercress on soft scotch loaf.",
    sell: "Christmas lunch in a sandwich. Poached chicken, cranberry, crispy hash and miso mayo on soft scotch loaf. Only here for the season.",
    from: "Chicken poached here. Hash and pickles made here.",
    diet: ["GFO"], swap: "Gluten free bread.",
    add: ["Fries $10", "Avo $6.50"],
    drink: { bar: "Prosecco", soft: "Arnold Palmer" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "SULPHITE"], allergenFrom: "menu",
    where: "Gluten is the bread. Egg and soy are the miso mayo. Dairy is the hash.",
  },
  {
    slug: "oklahoma-burger", name: "Oklahoma Burger", price: "$24.90", menus: ["cafe"], section: "Lunch", photo: "oklahoma-burger",
    say: "A smash patty with onions pressed in, bacon and jalapeño jam, red cheddar, pickles and American mustard on a seeded bun, with fries.",
    sell: "A proper smash burger. Onions pressed into the patty on the grill, bacon and jalapeño jam, red cheddar and pickles. Fries are on the plate.",
    from: "Jam and pickles made here.",
    know: [
      "Oklahoma style means the onions are smashed into the patty as it cooks.",
      "The jam has jalapeño. A little heat.",
    ],
    diet: [], noSwap: "No gluten free bun.",
    add: ["Make it a double $8", "Miso mayo $3.50"],
    drink: { bar: "Stone & Wood Pacific Ale", soft: "Custard shake" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "SESAME", "SULPHITE"], allergenFrom: "card",
    where: "Gluten, dairy, egg and soy are in the bun. Dairy is also the cheddar and the butter in the jam.",
  },
  {
    slug: "blt", name: "BLT Sandwich", price: "$23.90", menus: ["cafe"], section: "Lunch", photo: "blt",
    say: "Double-smoked bacon, tomato, baby gem, miso mayo and our bacon, onion and jalapeño jam on fresh sourdough.",
    sell: "A BLT with more going on. Double-smoked bacon, miso mayo and our bacon and jalapeño jam on fresh sourdough.",
    from: "Double-smoked streaky bacon. Our own sourdough.",
    diet: ["GFO"], swap: "Gluten free bread.",
    add: ["Avo $4.50", "Double bacon $7"],
    drink: { bar: "Great Northern Super Crisp", soft: "Southern Iced Tea" },
    contains: ["GLUTEN", "WHEAT", "MILK", "EGG", "SOY", "SULPHITE"], allergenFrom: "card",
    where: "Gluten is the sourdough. Egg and soy are the miso mayo. Dairy is the butter.",
  },
  {
    slug: "wombok-chicken-salad", name: "Chopped Wombok Chicken Salad", price: "$22.90", menus: ["cafe"], section: "Lunch", photo: "wombok-salad",
    say: "Wombok slaw with miso poached chicken, crispy wonton, fried shallots, mint, coriander and a sesame miso citrus dressing.",
    sell: "Fresh, crunchy and full of herbs. Miso poached chicken, crispy wonton and a sesame citrus dressing. The light lunch that still fills you up.",
    from: "Free range chicken, poached here. Dressing made here.",
    know: ["Wombok is Chinese cabbage. Light and crunchy."],
    diet: ["DF"], noSwap: "Not gluten free: crispy wonton, and soy sauce in the dressing.",
    add: ["Avo $6.50", "Grilled halloumi $8"],
    drink: { bar: "Sauvignon Blanc", soft: "Watermelon and mint juice" },
    contains: ["GLUTEN", "WHEAT", "SOY", "SESAME", "SULPHITE"], allergenFrom: "card",
    where: "Gluten is the wonton and the soy sauce in the dressing. Sesame is the dressing.",
  },
]

/**
 * Dishes where the printed menu's gluten free tag and the recipe card
 * disagree (14 Dec 2026). The guide follows the card. The quiz leaves these
 * out of its gluten free question until Chloe settles the menu wording.
 */
export const MENU_TAG_DISPUTED: string[] = ["pea-fritters", "steak-frites", "creme-brulee-cheesecake", "wombok-chicken-salad"]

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
