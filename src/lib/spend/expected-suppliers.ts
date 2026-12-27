/**
 * Canonical list of suppliers Tarte expects to receive invoices from at
 * accounts@. Drives the coverage audit on the live spend page: anything
 * here without a recent invoice gets flagged so we can chase the
 * supplier to add accounts@ to their billing list.
 *
 * Categories and intervals come from chat with Chris 2026-05-16/17 and
 * the tarte_suppliers.md memory. `nameAliases` covers all the variants
 * we've seen come through Gmail (different casings, "The Provedores"
 * vs "Provedores", etc.) so the audit groups them under one canonical
 * row.
 */

export type SupplierCategory =
  | "broadline"
  | "fruit-veg"
  | "produce"
  | "meat"
  | "seafood"
  | "bread"
  | "pastry-supply"
  | "pastry-dry"
  | "dairy-specialty"
  | "milk"
  | "eggs"
  | "booze"
  | "specialty"
  | "unknown"

export interface ExpectedSupplier {
  canonicalName: string
  nameAliases: string[]
  category: SupplierCategory
  /// Typical days between invoices. Used to compute "overdue", actual
  /// gap > 2× this triggers the amber/red flag.
  expectedIntervalDays: number
  /// If true, missing invoices block the spend tally from being credible
  /// (e.g. Bidfood, Pacific). Soft fail for the small ones.
  critical: boolean
  /// Free-text note shown next to the row (e.g. "booze, folded into
  /// Drinks line in COGS xlsx; needs accounts@ added").
  note?: string
  /// Its stock keeps for weeks (coffee, dry goods, liquor), so a big week
  /// of it can be stock bought ahead and spread over the weeks it is used
  /// (bought-ahead.ts). Fresh food never: a big week of it is a busy week.
  keeps?: boolean
}

export const EXPECTED_SUPPLIERS: ExpectedSupplier[] = [
  // ---- Confirmed invoicing today ----
  {
    canonicalName: "Bidfood",
    nameAliases: ["Bidfood"],
    category: "broadline",
    expectedIntervalDays: 3,
    critical: true,
  },
  {
    canonicalName: "Pixel Bread",
    nameAliases: ["Pixel Bread", "Pixel Bakehouse", "Pixel"],
    category: "bread",
    expectedIntervalDays: 1,
    critical: true,
  },
  {
    canonicalName: "Son of a Bunn",
    nameAliases: ["Son Of A Bunn", "Son of a Bunn"],
    category: "meat",
    expectedIntervalDays: 3,
    critical: true,
    note: "meats, not cleaning, not bakery",
  },
  {
    canonicalName: "Jensens",
    nameAliases: [
      "Jensens",
      "Jensen's",
      // Louise's COGS xlsx splits "Produce Oz" out as its own supplier
      // line, but per Chris (2026-07-13) Produce Oz is BY Jensens, the
      // invoices arrive in the normal Jensens flow from
      // accounts@jensens.net.au. Aliasing it here folds the xlsx history
      // into Jensens' weekly estimate instead of flagging a phantom
      // "missing" supplier (was overstating Currumbin by ~$2.7k/wk).
      "Produce Oz",
      "Produce Oz by Jensens",
    ],
    category: "fruit-veg",
    expectedIntervalDays: 3,
    critical: true,
    note: "Fruit & veg, incl. the Produce Oz line (same emails)",
  },
  {
    canonicalName: "Global Food & Wine",
    nameAliases: ["Global Food & Wine"],
    category: "seafood",
    expectedIntervalDays: 7,
    critical: true,
    note: "seafood + some wine",
  },
  {
    canonicalName: "EasyVend",
    nameAliases: ["EasyVend"],
    category: "milk",
    expectedIntervalDays: 7,
    critical: true,
    note: "Norco milk via EasyVend platform (confirmed by Chris)",
  },
  {
    canonicalName: "Marrow Meats",
    nameAliases: ["Marrow Meats"],
    category: "meat",
    expectedIntervalDays: 7,
    critical: true,
  },
  {
    canonicalName: "Fermex",
    nameAliases: ["Fermex"],
    category: "pastry-dry",
    expectedIntervalDays: 7,
    critical: false,
    keeps: true,
    note: "Sender changed to mail@fermexdistributors.com.au ~2026-06-30 (sat in unknown-sender queue until mapped 2026-07-12)",
  },
  {
    canonicalName: "Coastal Fresh",
    nameAliases: ["Coastal Fresh"],
    category: "specialty",
    expectedIntervalDays: 14,
    critical: false,
  },
  {
    canonicalName: "Cheese Time",
    nameAliases: ["Cheese Time", "Cheese Time Pty Ltd"],
    category: "specialty",
    expectedIntervalDays: 14,
    critical: false,
  },

  {
    canonicalName: "Tasman Distribution",
    // "Disrtibution" is how Louise's COGS xlsx spells it.
    nameAliases: ["Tasman Distribution", "Tasman Disrtibution", "Tasman Star Seafood"],
    category: "seafood",
    expectedIntervalDays: 7,
    critical: false,
    note: "Currumbin seafood, paid by card via Stripe. Receipts go to shawna@ who forwards them to accounts@; mapped 2026-10-05",
  },

  {
    canonicalName: "The Fish Factory",
    nameAliases: ["The Fish Factory", "Fish Factory"],
    category: "seafood",
    expectedIntervalDays: 2,
    critical: true,
    note: "Currumbin seafood, several deliveries a week (~$3k/wk). Invoices from accounts@fishfactory.com.au, mapped 2026-10-16 after the w/e 13 Oct COGS gap",
  },
  {
    canonicalName: "Ocean Made Seafood",
    nameAliases: ["Ocean Made Seafood", "Ocean Made", "Oceanmade"],
    category: "seafood",
    expectedIntervalDays: 7,
    critical: false,
    note: "Currumbin seafood via Fresho (orders@fresho.com, letterhead prints OCEANMADE), mapped 2026-10-16",
  },

  // ---- Known to deliver but invoices NOT reaching accounts@ ----
  {
    canonicalName: "Pacific Wholesale",
    nameAliases: ["Pacific Wholesale", "Pacific Fruit & Veg"],
    category: "fruit-veg",
    expectedIntervalDays: 3,
    critical: true,
    note: "PDFs arrive as application/octet-stream, parser fixed 2026-05-17, flow should resume next cron run",
  },
  {
    canonicalName: "The Provedores",
    nameAliases: ["The Provedores", "Provedores"],
    category: "dairy-specialty",
    expectedIntervalDays: 7,
    critical: true,
    note: "Same octet-stream bug as Pacific, fixed 2026-05-17",
  },
  {
    canonicalName: "Eustralis",
    nameAliases: ["Eustralis", "EUSTRALIS FOODS QLD PTY LTD"],
    category: "pastry-supply",
    expectedIntervalDays: 7,
    critical: true,
    note: "Invoices come from messaging-service@post.xero.com (shared with Pixel); 2nd mapping added 2026-05-17",
  },
  {
    canonicalName: "Gold Coast Eggs",
    nameAliases: ["Gold Coast Eggs", "GC Eggs"],
    category: "eggs",
    expectedIntervalDays: 7,
    critical: true,
    note: "Weekly emails from renee@gceggs.com.au (invoices + activity statements), sender mapped to supplier 2026-07-12 via scripts/add-gc-eggs-supplier-email.ts",
  },
  {
    canonicalName: "Knotsbury Farm",
    nameAliases: ["Knotsbury Farm", "Knotsbury"],
    category: "eggs",
    expectedIntervalDays: 7,
    critical: false,
    note: "Currumbin eggs since 29 Sep 2026, for PART of the egg order only; Gold Coast Eggs still supplies the rest (Chloe 2026-10-05). Via the shared Xero sender",
  },
  {
    canonicalName: "Joval Wines",
    nameAliases: ["Joval Wines", "Joval", "Joval Wines Pty Ltd"],
    category: "booze",
    expectedIntervalDays: 7,
    critical: true,
    keeps: true,
    note: "Added 2026-05-17, invoices from accountsreceivable@joval.com.au",
  },
  {
    canonicalName: "Paramount Liquor",
    nameAliases: ["Paramount Liquor", "Paramount"],
    category: "booze",
    expectedIntervalDays: 14,
    critical: true,
    keeps: true,
    note: "Forwarded via shawna@tarte.com.au, subject pattern 'Fwd: Invoice - …'. Added 2026-05-17.",
  },
  {
    canonicalName: "Breadtop",
    nameAliases: ["Breadtop", "EAC Business Group"],
    category: "bread",
    expectedIntervalDays: 7,
    critical: false,
    note: "Legal entity EAC BUSINESS GROUP PTY LTD, invoices via shared Xero sender as 'Ka Wai Chan', hint-matched since 2026-07-13",
  },
  {
    canonicalName: "Panya",
    nameAliases: ["Panya"],
    category: "specialty",
    expectedIntervalDays: 7,
    critical: false,
  },
  {
    canonicalName: "Made Brands",
    nameAliases: ["Made Brands", "Made Group"],
    category: "specialty",
    expectedIntervalDays: 7,
    critical: false,
    note: "Weekly invoices from do_not_reply@madegroup.com, mapped 2026-07-12",
  },

  // ---- Discovered in the unknown-sender queue audit 2026-07-12 ----
  {
    canonicalName: "Parallel Roasters",
    nameAliases: ["Parallel Roasters"],
    category: "specialty",
    expectedIntervalDays: 7,
    critical: false,
    keeps: true,
    note: "Coffee, one invoice per venue per week. Burleigh's comes via Unleashed (noreply@unleashedsoftware.com); Currumbin's only from accounts@parallelroasters.com, subject 'Tarte Beachouse' (mapped 2026-10-16)",
  },
  {
    canonicalName: "Mediterranean Markets",
    nameAliases: ["Mediterranean Markets"],
    category: "specialty",
    expectedIntervalDays: 14,
    critical: false,
  },
  {
    canonicalName: "Salumi",
    nameAliases: ["Salumi"],
    category: "meat",
    expectedIntervalDays: 14,
    critical: false,
    note: "Cured meats, appears in weekly payments files",
  },
  {
    canonicalName: "PE Foods",
    nameAliases: ["PE Foods"],
    category: "unknown",
    expectedIntervalDays: 7,
    critical: false,
    note: "accounts@pefoods.com.au, confirm what they supply",
  },
  {
    canonicalName: "Cookers",
    nameAliases: ["Cookers"],
    category: "specialty",
    expectedIntervalDays: 14,
    critical: false,
    note: "Bulk cooking oil",
  },
  {
    canonicalName: "Moet Hennessy",
    nameAliases: ["Moet Hennessy"],
    category: "booze",
    expectedIntervalDays: 30,
    critical: false,
    keeps: true,
  },
  {
    canonicalName: "El Chori",
    nameAliases: ["El Chori"],
    category: "meat",
    expectedIntervalDays: 14,
    critical: false,
    note: "Invoices via shared Xero domain, appears in Burleigh payments files",
  },
  {
    canonicalName: "Gold Coast Premium Foods",
    nameAliases: ["Gold Coast Premium Foods"],
    category: "specialty",
    expectedIntervalDays: 14,
    critical: false,
    note: "Invoices via shared Xero domain, mapped 2026-07-13",
  },
]

/**
 * Lookup: any invoice supplierName string → its canonical expected
 * supplier (or null if it's not on the list).
 */
/** Whether a supplier's stock keeps (by canonical name, spendSupplierKey). */
export function stockKeeps(canonicalName: string): boolean {
  return EXPECTED_SUPPLIERS.some((s) => s.canonicalName === canonicalName && s.keeps === true)
}

/** Every invoice name of the suppliers whose stock keeps, for the stock query. */
export const STOCK_KEEPS_ALIASES: string[] = EXPECTED_SUPPLIERS.filter((s) => s.keeps).flatMap((s) => s.nameAliases)

export function matchExpectedSupplier(
  invoiceSupplierName: string
): ExpectedSupplier | null {
  const lower = invoiceSupplierName.toLowerCase().trim()
  for (const s of EXPECTED_SUPPLIERS) {
    if (s.nameAliases.some((a) => a.toLowerCase() === lower)) return s
  }
  return null
}
