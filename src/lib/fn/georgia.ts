/**
 * Georgia Rodney's Supabase export (4 Dec 2026) -> Functions rows, ids
 * unchanged. Pure: scripts/functions-import.ts reads the file on the server
 * and writes what this returns. Nothing about Georgia herself comes across:
 * profiles, auth users and owner fields are left behind (Shawna's Step 1).
 */

import { duplicateChecks, rowChecks, type FlagDraft } from "./flags"
import { FUNCTION_STYLES, cleanTime, nameWords, num, plain, refsIn, validDay, venueOf } from "./shared"

type Raw = Record<string, unknown>

export interface ExportFile {
  source?: string
  exported_at?: string
  tables: Record<string, Raw[]>
}

/** Fields Georgia typed by hand: the scan treats them as a person's, so it flags rather than overwrites. */
export const GEORGIA_MANUAL = ["name", "customerName", "customerEmail", "eventType", "style", "venue", "space", "date", "arrive", "start", "finish", "pax", "kidsPax", "setupNotes"]

const s = (v: unknown, max = 500) => plain(typeof v === "number" ? String(v) : v, max)
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [])
const int = (v: unknown): number | null => {
  const n = num(v)
  return n == null ? null : Math.round(n)
}

export function mapFunction(r: Raw) {
  const name = s(r.client_name, 200) || "Function"
  const style = s(r.style_label, 120)
  const known = FUNCTION_STYLES.find((x) => x.style === style)
  const fromName = venueOf(name)
  const place = fromName.venue ? fromName : venueOf(known?.space ?? style)
  return {
    id: s(r.id, 80),
    name,
    customerName: s(r.customer_name, 200),
    customerEmail: s(r.customer_email, 200).toLowerCase(),
    customerPhone: "",
    eventType: s(r.event_type, 120),
    style,
    venue: place.venue,
    space: place.space,
    date: validDay(r.event_date),
    arrive: cleanTime(r.arrive_time),
    start: cleanTime(r.start_time),
    finish: cleanTime(r.finish_time),
    pax: int(r.pax),
    kidsPax: int(r.kids_pax) ?? 0,
    status: "confirmed",
    setupNotes: s(r.setup_notes, 4000),
    setupImage: s(r.setup_image_url, 500),
    notes: "",
    dietText: "",
    extras: "",
    refs: [] as string[],
    threads: [] as string[],
    manual: [...GEORGIA_MANUAL],
    source: "georgia",
    thankYouSent: r.thank_you_sent === true,
    numbersAt: s(r.numbers_generated_at, 40),
    oldStatus: s(r.status, 20),
    updatedAt: "",
    updatedBy: "Georgia's app",
  }
}
export type ImportedFunction = ReturnType<typeof mapFunction>

export function mapInvoice(r: Raw) {
  const file = s(r.file_url, 500)
  const kind = ["deposit", "balance", "other"].includes(String(r.kind)) ? String(r.kind) : "other"
  return {
    id: s(r.id, 80),
    functionId: s(r.function_id, 80),
    kind,
    label: s(r.label, 120),
    number: refsIn(file)[0] ?? refsIn(s(r.label))[0] ?? "",
    amount: num(r.amount) ?? 0,
    due: validDay(r.due_date),
    status: r.status === "paid" ? "paid" : "outstanding",
    paidAt: "",
    paidHow: r.status === "paid" ? "Georgia's app" : "",
    file,
    source: "georgia",
    manual: ["status", "amount", "due"],
    updatedAt: "",
    updatedBy: "Georgia's app",
  }
}
export type ImportedInvoice = ReturnType<typeof mapInvoice>

export function mapOrderItem(r: Raw) {
  return {
    id: s(r.id, 80),
    functionId: s(r.function_id, 80),
    category: s(r.category, 80),
    item: s(r.item_name, 200) || "Item",
    ratio: num(r.ratio_per_guest),
    computed: int(r.computed_qty) ?? 0,
    override: int(r.override_qty),
    role: s(r.prep_role, 20) || "pastry",
    done: r.done === true,
    doneBy: s(r.done_by, 120),
    doneAt: s(r.done_at, 40),
    due: s(r.due_time, 40),
    included: r.included !== false,
    allergens: arr(r.allergens),
    allergensConfirmed: r.allergens_confirmed === true,
    allergyPlate: r.is_allergy_plate === true,
    allergyNote: s(r.allergy_note, 1000),
    sort: int(r.sort_order) ?? 0,
  }
}

export function mapRatio(r: Raw) {
  return {
    id: s(r.id, 80),
    style: s(r.style_label, 120),
    category: s(r.category, 80),
    item: s(r.item_name, 200) || "Item",
    ratio: num(r.ratio_per_guest) ?? 0,
    role: s(r.prep_role, 20) || "pastry",
    allergens: arr(r.allergens),
    allergensConfirmed: r.allergens_confirmed === true,
    optional: r.optional === true,
    sort: int(r.sort_order) ?? 0,
    updatedBy: "",
  }
}

export function mapPackage(r: Raw) {
  return {
    id: s(r.id, 80),
    name: s(r.name, 200),
    description: s(r.description, 2000),
    price: num(r.price),
    // As Georgia's app showed it (per person); the cake is flagged, not changed.
    unit: "pp",
    category: s(r.category, 80),
    sort: int(r.sort_order) ?? 0,
    hidden: false,
    updatedBy: "",
  }
}

export function mapDietary(r: Raw) {
  return {
    id: s(r.id, 80),
    functionId: s(r.function_id, 80),
    count: int(r.guest_count) ?? 1,
    guest: s(r.guest_name, 120),
    requirement: s(r.requirement, 300),
    allergens: arr(r.allergens),
    note: s(r.note, 1000),
    source: "georgia",
  }
}

export interface ImportPlan {
  functions: ImportedFunction[]
  invoices: ImportedInvoice[]
  orderItems: ReturnType<typeof mapOrderItem>[]
  ratios: ReturnType<typeof mapRatio>[]
  packages: ReturnType<typeof mapPackage>[]
  allergens: { id: string; section: string; dish: string; allergens: string[] }[]
  dietary: ReturnType<typeof mapDietary>[]
  guide: { id: string; style: string; requirement: string; note: string; sort: number; updatedBy: string }[]
  runItems: { id: string; functionId: string; time: string; title: string; detail: string; done: boolean; doneBy: string; doneAt: string; sort: number }[]
  roles: { id: string; functionId: string; role: string; staffId: string; name: string; sort: number }[]
  enquiries: { id: string; name: string; eventType: string; pax: number | null; date: string; dateText: string; status: string; notes: string; source: string; manual: string[]; receivedAt: string; updatedBy: string }[]
  todos: { id: string; text: string; done: boolean; createdBy: string }[]
  setups: { id: string; style: string; image: string; caption: string; addedBy: string }[]
  flags: FlagDraft[]
  /** Tables in the file and how many rows each had, for the report. */
  counts: Record<string, number>
  /** What was deliberately left behind. */
  leftBehind: string[]
}

/** Georgia's four built-in setup photos (her FALLBACK_EXAMPLES), now files in /public/fn/setup. */
export const BUILT_IN_SETUPS = [
  { id: "georgia-hightea-1", style: "High Tea", image: "/fn/setup/hightea-1.jpg", caption: "Balcony stand setup, florals on the centre table." },
  { id: "georgia-hightea-2", style: "High Tea", image: "/fn/setup/hightea-2.jpg", caption: "Indoor stand setup, seated service." },
  { id: "georgia-brunch-1", style: "Brunch", image: "/fn/setup/brunch-1.jpg", caption: "Grazing brunch board layout." },
  { id: "georgia-lunch-1", style: "Family Lunch", image: "/fn/setup/lunch-1.jpg", caption: "Shared-table lunch setup." },
]

export function planImport(file: ExportFile, today: string): ImportPlan {
  const t = file.tables ?? {}
  const rows = (k: string) => (Array.isArray(t[k]) ? t[k] : [])
  const counts: Record<string, number> = {}
  for (const [k, v] of Object.entries(t)) counts[k] = Array.isArray(v) ? v.length : 0

  const functions = rows("functions").map(mapFunction).filter((f) => f.id)
  const fnIds = new Set(functions.map((f) => f.id))
  const own = <T extends { functionId: string }>(list: T[]) => list.filter((r) => fnIds.has(r.functionId))
  const invoices = own(rows("invoices").map(mapInvoice))
  for (const f of functions) {
    f.refs = [...new Set(invoices.filter((i) => i.functionId === f.id && i.number).map((i) => i.number))].sort()
  }

  const flags: FlagDraft[] = []
  for (const f of functions) flags.push(...rowChecks(f, today, "import"))
  flags.push(...duplicateChecks(functions.map((f) => ({ ...f, words: nameWords(f.name) })), "import"))

  const packages = rows("menu_packages").map(mapPackage)
  for (const p of packages) {
    if (/cake|pastry/i.test(p.category) && p.price != null) {
      flags.push({
        key: `package:${p.id}:unit`,
        functionId: "",
        kind: "package",
        reason: `${p.name} shows as $${p.price}pp in Georgia's app. A cake is priced per cake, not per person.`,
        fixes: [{ label: `Show as $${p.price} each`, kind: "package", packageId: p.id, patch: { unit: "each" } }, { label: "Leave it", kind: "keep" }],
        source: "import",
      })
    }
  }

  return {
    functions,
    invoices,
    orderItems: own(rows("function_order_items").map(mapOrderItem)),
    ratios: rows("order_item_ratios").map(mapRatio),
    packages,
    allergens: rows("allergen_matrix").map((r) => ({ id: s(r.id, 80), section: s(r.section, 80), dish: s(r.dish, 200), allergens: arr(r.allergens) })),
    dietary: own(rows("dietary_requirements").map(mapDietary)),
    guide: rows("dietary_guide_entries").map((r) => ({ id: s(r.id, 80), style: s(r.style_label, 80), requirement: s(r.requirement, 200), note: s(r.note, 2000), sort: int(r.sort_order) ?? 0, updatedBy: "" })),
    runItems: own(
      rows("run_sheet_items").map((r) => ({
        id: s(r.id, 80),
        functionId: s(r.function_id, 80),
        time: s(r.scheduled_time, 20),
        title: s(r.title, 300) || "Step",
        detail: s(r.detail, 1000),
        done: r.done === true,
        doneBy: s(r.done_by, 120),
        doneAt: s(r.done_at, 40),
        sort: int(r.sort_order) ?? 0,
      }))
    ),
    roles: own(
      rows("function_roles").map((r) => ({
        id: s(r.id, 80),
        functionId: s(r.function_id, 80),
        role: s(r.role_label, 120) || "Staff",
        staffId: "",
        name: s(r.staff_name_override, 120),
        sort: int(r.sort_order) ?? 0,
      }))
    ),
    enquiries: rows("enquiries").map((r) => ({
      id: s(r.id, 80),
      name: s(r.client_name, 200) || "Enquiry",
      eventType: s(r.event_type, 120),
      pax: int(r.pax),
      date: validDay(r.preferred_date),
      dateText: "",
      status: r.status === "declined" ? "declined" : r.status === "confirmed" ? "booked" : "new",
      notes: s(r.notes, 2000),
      source: "georgia",
      manual: ["name", "pax", "date", "status"],
      receivedAt: s(r.created_at, 40),
      updatedBy: "Georgia's app",
    })),
    todos: rows("todos").map((r) => ({ id: s(r.id, 80), text: s(r.text, 1000), done: r.done === true, createdBy: "Georgia's app" })),
    setups: [
      ...rows("setup_examples").map((r) => ({ id: s(r.id, 80), style: s(r.style_label, 80), image: s(r.image_url, 500), caption: s(r.caption, 300), addedBy: "Georgia's app" })),
      ...BUILT_IN_SETUPS.map((x) => ({ ...x, addedBy: "Georgia's app" })),
    ],
    flags,
    counts,
    leftBehind: [
      `profiles (${counts.profiles ?? 0}) and sign-in users (${counts.auth_users ?? 0}): Georgia's and two Tarte logins to her app. Staff tools uses everyone's own name and PIN instead.`,
      `storage file list (${counts.storage_objects ?? 0}): her copies of invoice PDFs. The same invoices are held by the inbox system and open from there.`,
    ],
  }
}
