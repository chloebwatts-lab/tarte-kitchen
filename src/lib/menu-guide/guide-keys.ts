import { FACT_CARDS, ITEMS, factKey } from "./data"

/**
 * The parts of the menu guide a reader can reach: every Know these first
 * card (counted when flipped, or for the two always-open ones, when on
 * screen), the swaps box, every dish card (restaurant and cafe), and the
 * Sides and Drinks tabs. The guide marks the on-screen ones with
 * data-guide="<key>". Kept apart from tracker.ts so the guide page can show
 * a reader how far they are without loading the roster code.
 */
export const GUIDE_KEYS: readonly string[] = [
  ...FACT_CARDS.map((c) => factKey(c.key)),
  "swaps",
  ...ITEMS.map((i) => i.slug),
  "sides",
  "drinks",
]
const KEY_SET: ReadonlySet<string> = new Set(GUIDE_KEYS)

/** Only real guide parts, each once. Anything else the browser sends is dropped. */
export function cleanGuideKeys(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const out = new Set<string>()
  for (const k of raw) if (typeof k === "string" && KEY_SET.has(k)) out.add(k)
  return [...out]
}

/** Percent of the guide reached, rounded down so 100 means every part. */
export function readPercent(seen: readonly string[]): number {
  return Math.floor((cleanGuideKeys(seen).length / GUIDE_KEYS.length) * 100)
}
