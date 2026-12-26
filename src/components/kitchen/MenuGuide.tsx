"use client"
/* eslint-disable @next/next/no-img-element */

import { useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Camera, ChevronDown, GraduationCap, Printer } from "lucide-react"
import {
  ALLERGEN_LABEL, AT_THE_TABLE, CAN_WORD, DIET_KEYS, DIET_LABEL, DIET_NAME, DRINKS, FACT_CARDS, GF_BREAD_RULE, ITEMS, MENU_LABEL, SECTIONS, SIDES, SWAP_RULES,
  VEGAN_TOAST_PLATE, WINES, WINE_GROUPS, allergenTags, breadIsOnlyGluten, factKey, fromLines, greatWith, itemsFor, upsellAdds, upsellFor, wineByName,
  wineCardLine, winePrice, type Can, type DietKey, type MenuItem, type MenuKey, type Section, type Wine,
} from "@/lib/menu-guide/data"
import type { AskItem } from "@/lib/ask/kb"
import { KnowFirst } from "@/components/kitchen/KnowFirst"
import { MenuAsk } from "@/components/kitchen/MenuAsk"
import { MenuPractice } from "@/components/kitchen/MenuPractice"
import { WinePractice } from "@/components/kitchen/WinePractice"
import { photoUploadsReady, uploadPastryPhoto } from "@/lib/pastry/upload-photo"
import { markMenuRead, saveMenuPhoto } from "@/lib/actions/menu-guide"
import { useGuideReading } from "@/components/kitchen/useGuideReading"

type Tab = "All" | Section | "Wine" | "Sides" | "Drinks"

const PRINT_OUT = "/kitchen/menu-guide/menu-guide.pdf"

/** Brand colours (Chloe): charcoal, duck egg, gold. */
const CHARCOAL = "#3C3E3F"
const DUCK_EGG = "#B4C5C1"
const GOLD = "#C6AB7C"

function photoSrc(item: { slug?: string; photo?: string }, uploaded: Record<string, string>): string | null {
  const up = item.slug ? uploaded[item.slug] : undefined
  if (up) return up.replace("/image/upload/", "/image/upload/c_fill,w_480,h_480,q_auto,f_auto/")
  return item.photo ? `/kitchen/menu-guide/${item.photo}.jpg` : null
}

function Chip({ children, tone = "plain" }: { children: React.ReactNode; tone?: "plain" | "sage" | "warn" | "line" }) {
  const look =
    tone === "sage" ? "bg-[var(--tk-sage-soft)] text-[var(--tk-charcoal)]"
    : tone === "warn" ? "bg-[var(--tk-warn-soft)] text-[var(--tk-warn)]"
    : tone === "line" ? "border border-[var(--tk-line)] text-[var(--tk-ink-soft)]"
    : "bg-[var(--tk-charcoal-soft)] text-[var(--tk-charcoal)]"
  return <span className={`inline-block rounded-full px-2.5 py-1 text-[13px] font-semibold leading-none ${look}`}>{children}</span>
}

function Label({ children }: { children: React.ReactNode }) {
  return <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--tk-ink-mute)]">{children}</div>
}

/** One short labelled chunk of a card: Say, Allergy, Diet, Pair, Ask, Swap, From. */
function Chunk({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <Label>{label}</Label>
      <div className="mt-1 text-[16px] leading-snug text-[var(--tk-charcoal)]">{children}</div>
    </div>
  )
}

const CAN_LOOK: Record<Can["is"], string> = {
  yes: "bg-[var(--tk-charcoal)] text-white",
  can: "bg-[var(--tk-gold-soft)] text-[var(--tk-charcoal)]",
  no: "border border-[var(--tk-line)] text-[var(--tk-ink-mute)]",
}

/** Vegetarian, vegan, gluten free, dairy free: yes, can be (and how), or no (and why). */
function Diets({ item }: { item: MenuItem }) {
  return (
    <ul className="space-y-1.5">
      {DIET_KEYS.map((k) => {
        const c = item.can[k]
        return (
          <li key={k} className="grid grid-cols-[62px_1fr] items-start gap-x-2">
            <span className={`mt-[1px] rounded-full px-1.5 py-1 text-center text-[12px] font-bold leading-none ${CAN_LOOK[c.is]}`}>{CAN_WORD[c.is]}</span>
            <span className={c.is === "no" ? "text-[var(--tk-ink-soft)]" : ""}>
              <b>{DIET_NAME[k]}</b>{c.how ? <>. {c.how}</> : null}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

const PILL_LOOK: Record<Can["is"], string> = {
  yes: "bg-[#3C3E3F] text-white",
  can: "bg-[#C6AB7C59] text-[#3C3E3F]",
  no: "border border-[var(--tk-line)] text-[var(--tk-ink-mute)]",
}

/** The four diet answers at a glance; the picked diet is ringed. The how is under More, Swap. */
function DietPills({ item, diet }: { item: MenuItem; diet: DietKey | null }) {
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {DIET_KEYS.map((k) => (
        <div
          key={k}
          className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[14px] font-semibold leading-tight ${PILL_LOOK[item.can[k].is]} ${diet === k ? "ring-2 ring-[#3C3E3F] ring-offset-1" : ""}`}
        >
          <span>{DIET_NAME[k]}</span>
          <span className="shrink-0">{CAN_WORD[item.can[k].is]}</span>
        </div>
      ))}
    </div>
  )
}

function Allergens({ item }: { item: MenuItem }) {
  const tags = allergenTags(item.contains)
  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {tags.length === 0 && <span className="text-[var(--tk-ink-soft)]">None on the recipe card.</span>}
        {tags.map((t) => <Chip key={t} tone="warn">{t}</Chip>)}
        {item.optional?.map((o) => <Chip key={o.allergen} tone="line">{ALLERGEN_LABEL[o.allergen]} {o.when}</Chip>)}
      </div>
      {item.where && <div className="mt-1.5 text-[15px] leading-snug text-[var(--tk-ink-soft)]">{item.where}</div>}
    </div>
  )
}

function AddPhoto({ slug, has }: { slug: string; has: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  if (!photoUploadsReady) return null

  async function pick(file: File | undefined) {
    if (!file) return
    setBusy(true)
    setError("")
    try {
      const up = await uploadPastryPhoto(file, `menu-guide-${slug}`)
      const res = await saveMenuPhoto(slug, up.url, up.publicId)
      if (!res.ok) setError(res.error)
      else router.refresh()
    } catch {
      setError("That did not upload. Try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-1.5 text-center">
      <label className="inline-flex cursor-pointer items-center gap-1 text-[12px] font-semibold text-[var(--tk-ink-soft)] underline underline-offset-2">
        <Camera className="h-3.5 w-3.5" />
        {busy ? "Uploading" : has ? "Change photo" : "Add photo"}
        <input type="file" accept="image/*" className="hidden" disabled={busy} onChange={(e) => pick(e.target.files?.[0])} />
      </label>
      {error && <div className="mt-1 text-[12px] text-[var(--tk-warn)]">{error}</div>}
    </div>
  )
}

/**
 * The two upsells right under Sell (Chloe, 26 Dec 2026): the one food
 * add-on, big on gold, then the drink, our wine first and biggest. With a
 * diet picked, the add-on is one that keeps to it, or none.
 */
function Upsells({ item, diet }: { item: MenuItem; diet: DietKey | null }) {
  const u = upsellFor(item, diet)
  const adds = upsellAdds(item, u)
  const wine = wineByName(item.drink.wine)
  return (
    <>
      {u && (
        <div className="rounded-xl px-3.5 py-3" style={{ background: GOLD }}>
          <div className="text-[21px] font-bold leading-snug text-[#3C3E3F]">Add: {u.name} {u.price}</div>
          {adds.length > 0 && <div className="mt-0.5 text-[14px] font-semibold text-[#3C3E3F]">Adds {allergenTags(adds).join(", ").toLowerCase()}</div>}
        </div>
      )}
      <div>
        <Label>Drink</Label>
        {wine && <div className="mt-1 text-[18px] font-bold leading-snug text-[var(--tk-charcoal)]">{wineCardLine(wine)}</div>}
        <div className={`${wine ? "mt-1 text-[15px]" : "mt-1 text-[17px] font-semibold"} leading-snug text-[var(--tk-ink-soft)]`}>
          {item.drink.bar && <><b>Bar</b> {item.drink.bar}<span className="text-[var(--tk-ink-mute)]">  ·  </span></>}
          <b>No alcohol</b> {item.drink.soft}
        </div>
      </div>
    </>
  )
}

/**
 * One dish, one idea: photo first, then the name, what to say, the Sell
 * line biggest, the two upsells, the allergens and the diet answers always
 * showing, and the rest (guest questions, swaps, more add-ons, where it is
 * from) behind More.
 */
function Card({ item, uploaded, canAddPhoto, diet }: { item: MenuItem; uploaded: Record<string, string>; canAddPhoto: boolean; diet: DietKey | null }) {
  const src = photoSrc(item, uploaded)
  const asked = item.know && item.know.length > 0 ? item.know : null
  const from = fromLines(item)
  const more = [asked ? "Ask" : null, "Swap", item.add.length > 0 ? "Offer" : null, from.length > 0 ? "From" : null].filter(Boolean).join(", ")
  const picked = diet ? item.can[diet] : null
  return (
    <article data-guide={item.slug} className="overflow-hidden rounded-2xl border border-[var(--tk-line)] bg-[var(--tk-card)]">
      {src && <img src={src} alt={item.name} loading="lazy" className="aspect-[16/9] w-full object-cover" />}
      {canAddPhoto && <AddPhoto slug={item.slug} has={!!src} />}
      <div className="space-y-3.5 p-4">
        <div>
          <div className="flex items-start justify-between gap-3">
            <h3 className="tk-display text-[24px] font-bold leading-tight text-[var(--tk-charcoal)]">{item.name}</h3>
            <div className="shrink-0 pt-1 text-[17px] font-semibold text-[var(--tk-ink-soft)]">{item.price}</div>
          </div>
          {(item.diet.length > 0 || item.afternoon) && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {item.diet.map((d) => <Chip key={d} tone="sage">{DIET_LABEL[d]}</Chip>)}
              {item.afternoon && <Chip tone="line">Afternoon menu too</Chip>}
            </div>
          )}
        </div>

        <Chunk label="Say">{item.say}</Chunk>

        <div className="rounded-xl p-3.5" style={{ background: `${DUCK_EGG}59` }}>
          <Label>Sell</Label>
          <p className="mt-1 text-[20px] font-bold leading-snug text-[var(--tk-charcoal)]">{item.sell}</p>
        </div>

        <Upsells item={item} diet={diet} />

        <Chunk label="Allergy"><Allergens item={item} /></Chunk>

        <div>
          <Label>Diet</Label>
          <div className="mt-1.5"><DietPills item={item} diet={diet} /></div>
          {diet && picked?.how && (
            <div className="mt-2 rounded-lg px-3 py-2 text-[15px] font-semibold leading-snug text-[#3C3E3F]" style={{ background: `${GOLD}40` }}>
              {DIET_NAME[diet]}: {picked.how}
            </div>
          )}
          {breadIsOnlyGluten(item) && (
            <div className="mt-2 inline-block rounded-full px-3 py-1 text-[13px] font-bold text-[#3C3E3F]" style={{ background: "#C6AB7C55" }}>
              Gluten free bread can go with it
            </div>
          )}
        </div>

        <details className="group rounded-xl border border-[var(--tk-line)]">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-3 text-[16px] font-semibold text-[var(--tk-charcoal)] [&::-webkit-details-marker]:hidden">
            <span>More: {more}</span>
            <ChevronDown className="h-5 w-5 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <div className="space-y-3.5 border-t border-[var(--tk-line)] px-3.5 py-3">
            {asked && (
              <Chunk label="Ask">
                <ul className="space-y-1">{asked.map((k) => <li key={k}>{k}</li>)}</ul>
              </Chunk>
            )}
            <Chunk label="Swap">
              {item.swap && <div><b>Can:</b> {item.swap}</div>}
              {item.noSwap && <div><b>Can&apos;t:</b> {item.noSwap}</div>}
              <div className={item.swap || item.noSwap ? "mt-2" : ""}><Diets item={item} /></div>
            </Chunk>
            {item.add.length > 0 && <Chunk label="Offer">{item.add.join("  ·  ")}</Chunk>}
            {from.length > 0 && (
              <Chunk label="From">
                <ul className="space-y-1">{from.map((l) => <li key={l}>{l}</li>)}</ul>
              </Chunk>
            )}
          </div>
        </details>
      </div>
    </article>
  )
}

function Pill({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`shrink-0 rounded-full px-4 py-2.5 text-[15px] font-semibold ${on ? "bg-[var(--tk-charcoal)] text-white" : "border border-[var(--tk-line)] bg-[var(--tk-card)] text-[var(--tk-charcoal)]"}`}
    >
      {children}
    </button>
  )
}

const NOTHING_SEEN: string[] = []

/** The coeliac card from Know these first, shown again when Gluten free is picked. Never hidden. */
const COELIAC = FACT_CARDS.find((c) => c.key === "coeliac")

/** The dish photo for each Know these first card that names a dish. */
function factPhotos(uploaded: Record<string, string>): Record<string, string | null> {
  const out: Record<string, string | null> = {}
  for (const c of FACT_CARDS) {
    const dish = c.dish ? ITEMS.find((i) => i.slug === c.dish) : undefined
    out[c.key] = dish ? photoSrc(dish, uploaded) : null
  }
  return out
}

/** Card keys already read on an earlier visit. */
function factsSeen(seen: string[] | undefined): string[] {
  const prefix = factKey("")
  return (seen ?? []).filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length))
}

/** The rule at the top when a diet is picked: gold, big, the answer only. */
function DietNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-2 rounded-2xl p-4 text-[16px] font-semibold leading-snug text-[#3C3E3F]" style={{ background: "#C6AB7C40" }}>
      {children}
    </div>
  )
}

/**
 * A big block that is not a dish, closed until tapped (Chloe, 26 Dec 2026:
 * "so it's not taking up too many scrolls to get to food images"). One bar:
 * the title, a short count and a chevron. Opening it counts as read.
 */
function Fold({ title, count, onOpen, tone = "gold", children }: { title: string; count: string; onOpen: () => void; tone?: "gold" | "card"; children: React.ReactNode }) {
  return (
    <details
      className={`group rounded-2xl ${tone === "card" ? "border border-[var(--tk-line)] bg-[var(--tk-card)]" : ""}`}
      style={tone === "gold" ? { background: `${GOLD}33` } : undefined}
      onToggle={(e) => { if (e.currentTarget.open) onOpen() }}
    >
      <summary className="flex min-h-[60px] cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <span className="text-[20px] font-bold leading-tight text-[var(--tk-charcoal)]">{title}</span>
        <span className="flex shrink-0 items-center gap-1.5 text-[15px] font-semibold text-[var(--tk-ink-soft)]">
          {count}
          <ChevronDown className="h-6 w-6 transition-transform group-open:rotate-180" />
        </span>
      </summary>
      <div className="px-4 pb-4">{children}</div>
    </details>
  )
}

/** One wine: name, where from, the taste, price, and what it is great with. */
function WineRow({ w, items }: { w: Wine; items: MenuItem[] }) {
  const great = greatWith(w, items)
  return (
    <li className="rounded-xl bg-white/80 px-3.5 py-3">
      <div className="text-[18px] font-bold leading-snug text-[var(--tk-charcoal)]">{w.name}</div>
      <div className="text-[14px] font-semibold text-[var(--tk-ink-soft)]">{w.region}. {winePrice(w)}</div>
      <div className="mt-1 text-[17px] font-semibold leading-snug" style={{ color: CHARCOAL }}>{w.taste}</div>
      {great.length > 0 && <div className="mt-1 text-[15px] leading-snug text-[var(--tk-ink-soft)]"><b>Great with</b> {great.join(", ")}</div>}
    </li>
  )
}

const DRINK_GROUPS: { title: string; kinds: string[] }[] = [
  { title: "Beer", kinds: ["beer"] },
  { title: "Cocktails", kinds: ["cocktail"] },
  { title: "No alcohol", kinds: ["coffee", "soft"] },
]

/** A swap rule with its lead in bold: "Steak & Frites:" or "Not on the menu, like ...?" */
function ruleLead(rule: string): [string, string] {
  const m = rule.match(/^([^.]{3,70}?[:?])\s(.+)$/)
  return m ? [m[1], m[2]] : ["", rule]
}

function ReadBar({ percent, dark = false }: { percent: number; dark?: boolean }) {
  return (
    <div>
      <div className={`flex items-baseline justify-between text-[15px] font-semibold ${dark ? "text-white/85" : "text-[var(--tk-ink-soft)]"}`}>
        <span>How far you have read</span>
        <span>{percent}%</span>
      </div>
      <div className={`mt-1.5 h-2 overflow-hidden rounded-full ${dark ? "bg-white/20" : "bg-[var(--tk-charcoal-soft)]"}`}>
        <div className="h-full rounded-full transition-all" style={{ width: `${percent}%`, background: GOLD }} />
      </div>
    </div>
  )
}

function shuffle<T>(list: readonly T[]): T[] {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/**
 * `reading` is set when a person is signed in: the parts of the guide they
 * had already read, so only new ones are saved as they scroll (Chloe, 26 Dec
 * 2026, for the Menu guide tracker). Null for the office login on its own.
 * `quiz` is the pass mark, for the nudge at the end.
 */
export function MenuGuide({
  uploaded,
  canAddPhoto,
  reading,
  quiz,
  kb,
}: {
  uploaded: Record<string, string>
  canAddPhoto: boolean
  reading: { seen: string[] } | null
  quiz: { pass: number; total: number }
  /** Ask me anything's staff-safe answers for the Ask box. */
  kb: AskItem[]
}) {
  const [menu, setMenu] = useState<MenuKey>("restaurant")
  const [tab, setTab] = useState<Tab>("All")
  const [diet, setDiet] = useState<DietKey | null>(null)
  const [practice, setPractice] = useState<{ title: string; items: MenuItem[] } | null>(null)
  const [wineDeck, setWineDeck] = useState<Wine[] | null>(null)
  const listTop = useRef<HTMLDivElement>(null)
  const { root: guideRef, note, percent } = useGuideReading(!!reading, reading?.seen ?? NOTHING_SEEN, `${menu}|${tab}|${diet ?? ""}`)
  const items = itemsFor(menu)
  const sections = SECTIONS.filter((s) => items.some((i) => i.section === s))
  const inTab = tab === "All" ? items : items.filter((i) => i.section === tab)
  // With a diet picked: only the dishes that are a Yes or a Can be, the Yes ones first.
  const shown = diet
    ? [...inTab.filter((i) => i.can[diet].is === "yes"), ...inTab.filter((i) => i.can[diet].is === "can")]
    : inTab
  const dishTab = tab !== "Wine" && tab !== "Sides" && tab !== "Drinks"
  // The printed cafe menu lists four wines: the cafe pairs from those.
  const wines = menu === "cafe" ? WINES.filter((w) => w.cafe) : WINES
  const groups = SECTIONS.map((s) => [s, shown.filter((i) => i.section === s)] as const).filter(([, list]) => list.length > 0)

  /** Jump: change what shows, and bring the top of it into view if it is above. */
  function jump(change: () => void) {
    change()
    requestAnimationFrame(() => {
      const el = listTop.current
      if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start" })
    })
  }

  return (
    <div ref={guideRef} className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <Link href="/kitchen/menu/quiz" className="flex items-center justify-center gap-2 rounded-2xl bg-[var(--tk-charcoal)] px-4 py-4 text-[17px] font-semibold text-white">
          <GraduationCap className="h-5 w-5" /> Take the quiz
        </Link>
        <a href={PRINT_OUT} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-2 rounded-2xl border border-[var(--tk-line)] bg-[var(--tk-card)] px-4 py-4 text-[17px] font-semibold text-[var(--tk-charcoal)]">
          <Printer className="h-5 w-5" /> Print-out
        </a>
      </div>
      {reading && <div className="px-1"><ReadBar percent={percent} /></div>}

      <KnowFirst photos={factPhotos(uploaded)} seenBefore={factsSeen(reading?.seen)} onSeen={(k) => note(factKey(k))} />

      <Fold title="Swaps and special diets" count={`${SWAP_RULES.length} rules`} onOpen={() => note("swaps")}>
        <ul data-guide="swaps" className="space-y-1.5">
          {SWAP_RULES.map((f) => {
            const [lead, rest] = ruleLead(f)
            return (
              <li key={f} className="rounded-xl bg-white/75 px-3.5 py-2 text-[16px] leading-snug text-[var(--tk-charcoal)]">
                {lead ? <><b>{lead}</b> {rest}</> : f}
              </li>
            )
          })}
        </ul>
      </Fold>

      <p className="rounded-2xl border border-[var(--tk-line)] bg-[var(--tk-card)] p-4 text-[17px] font-semibold leading-snug text-[var(--tk-charcoal)]">{AT_THE_TABLE}</p>

      <div className="grid grid-cols-2 gap-2 rounded-2xl border border-[var(--tk-line)] bg-[var(--tk-card)] p-1.5">
        {(Object.keys(MENU_LABEL) as MenuKey[]).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => jump(() => { setMenu(m); setTab("All") })}
            className={`rounded-xl py-3 text-[17px] font-semibold ${menu === m ? "bg-[var(--tk-charcoal)] text-white" : "text-[var(--tk-charcoal)]"}`}
          >
            {MENU_LABEL[m]}
          </button>
        ))}
      </div>

      {/* The sections stay at the top of the screen, to jump between. */}
      <div ref={listTop} className="sticky top-0 z-20 -mx-1 scroll-mt-0 bg-[var(--tk-bg)] px-1 py-2">
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {(["All", ...sections, "Wine", "Sides", "Drinks"] as Tab[]).map((t) => (
            <Pill key={t} on={tab === t} onClick={() => jump(() => setTab(t))}>{t}</Pill>
          ))}
        </div>
      </div>

      {dishTab && (
        <div>
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <Pill on={diet === null} onClick={() => setDiet(null)}>Any diet</Pill>
            {DIET_KEYS.map((k) => (
              <Pill key={k} on={diet === k} onClick={() => setDiet(diet === k ? null : k)}>{DIET_NAME[k]}</Pill>
            ))}
          </div>
          {diet === "GF" && <DietNote>{GF_BREAD_RULE}</DietNote>}
          {diet === "GF" && COELIAC && (
            <div className="mt-2 rounded-2xl bg-[var(--tk-warn-soft)] p-4">
              <div className="text-[16px] font-bold text-[var(--tk-warn)]">{COELIAC.front}</div>
              <div className="mt-1 text-[16px] font-semibold leading-snug text-[var(--tk-charcoal)]">{COELIAC.back}</div>
            </div>
          )}
          {diet === "VE" && (
            <DietNote>
              {VEGAN_TOAST_PLATE}
              <div className="mt-2 flex flex-wrap gap-1.5">
                {SIDES.filter((s) => s.vegan).map((s) => (
                  <span key={s.name} className="rounded-full bg-white px-2.5 py-1 text-[13px] font-semibold text-[#3C3E3F]">{s.name} {s.price}</span>
                ))}
              </div>
            </DietNote>
          )}
          {diet && (
            <p className="mt-2 px-1 text-[16px] font-semibold text-[var(--tk-charcoal)]">
              {shown.length === 0
                ? `Nothing ${DIET_NAME[diet].toLowerCase()} here.`
                : `${DIET_NAME[diet]}: ${shown.filter((i) => i.can[diet].is === "yes").length} as they come, ${shown.filter((i) => i.can[diet].is === "can").length} with a change. The card says what changes.`}
            </p>
          )}
        </div>
      )}

      {tab === "Wine" ? (
        <div data-guide="wines" className="space-y-3">
          <div className="flex items-center justify-between gap-3 px-1">
            <h2 className="tk-display text-[26px] font-bold leading-tight text-[var(--tk-charcoal)]">
              Wine <span className="text-[16px] font-semibold text-[var(--tk-ink-mute)]">{wines.length}</span>
            </h2>
            <button
              type="button"
              onClick={() => { note("wines"); setWineDeck(shuffle(wines)) }}
              aria-label="Quiz me on the wines"
              className="flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2.5 text-[14px] font-bold"
              style={{ background: GOLD, color: CHARCOAL }}
            >
              <GraduationCap className="h-4 w-4" /> Quiz me
            </button>
          </div>
          <p className="px-1 text-[16px] font-semibold leading-snug text-[var(--tk-charcoal)]">Light to full in each group. Every dish card names the wine to offer with it.</p>
          {WINE_GROUPS.map((g) => {
            const list = wines.filter((w) => w.group === g)
            if (list.length === 0) return null
            return (
              <Fold key={g} title={g} count={`${list.length} ${list.length === 1 ? "wine" : "wines"}`} onOpen={() => note("wines")}>
                <ul className="space-y-2">{list.map((w) => <WineRow key={w.name} w={w} items={items} />)}</ul>
              </Fold>
            )
          })}
        </div>
      ) : tab === "Sides" ? (
        <div data-guide="sides" className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {SIDES.map((s) => {
            const src = photoSrc(s, {})
            const tags = allergenTags(s.contains)
            return (
              <div key={s.name} className="overflow-hidden rounded-2xl border border-[var(--tk-line)] bg-[var(--tk-card)]">
                {src ? <img src={src} alt={s.name} loading="lazy" className="aspect-[4/3] w-full object-cover" /> : <div className="aspect-[4/3] w-full bg-[var(--tk-sage-soft)]" />}
                <div className="p-3">
                  <div className="text-[16px] font-bold leading-tight text-[var(--tk-charcoal)]">{s.name}</div>
                  <div className="mt-0.5 text-[15px] font-semibold text-[var(--tk-ink-soft)]">{s.price}</div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {s.vegan && <Chip tone="sage">VE</Chip>}
                    {tags.length === 0 ? <span className="text-[13px] text-[var(--tk-ink-mute)]">No allergens listed</span> : tags.map((t) => <Chip key={t} tone="warn">{t}</Chip>)}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      ) : tab === "Drinks" ? (
        <div data-guide="drinks" className="space-y-3">
          {DRINK_GROUPS.map((g) => (
            <div key={g.title} className="rounded-2xl border border-[var(--tk-line)] bg-[var(--tk-card)] p-4">
              <Label>{g.title}</Label>
              <ul className="mt-2 space-y-2.5">
                {DRINKS.filter((d) => g.kinds.includes(d.kind)).map((d) => (
                  <li key={d.name} className="text-[16px] leading-snug text-[var(--tk-charcoal)]">
                    <b>{d.name}.</b> <span className="text-[var(--tk-ink-soft)]">{d.line}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p className="px-1 text-[15px] text-[var(--tk-ink-soft)]">Bar opens at 10am. Happy hour 2 to 3pm, cocktails $15.</p>
        </div>
      ) : (
        <div className="space-y-6">
          {groups.map(([section, list]) => (
            <section key={section} className="space-y-3">
              <div className="flex items-center justify-between gap-3 px-1">
                <h2 className="tk-display whitespace-nowrap text-[26px] font-bold leading-tight text-[var(--tk-charcoal)]">
                  {section} <span className="text-[16px] font-semibold text-[var(--tk-ink-mute)]">{list.length}</span>
                </h2>
                <button
                  type="button"
                  onClick={() => setPractice({ title: section, items: shuffle(list) })}
                  aria-label={`Quiz me on ${section}`}
                  className="flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2.5 text-[14px] font-bold"
                  style={{ background: GOLD, color: CHARCOAL }}
                >
                  <GraduationCap className="h-4 w-4" /> Quiz me
                </button>
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                {list.map((i) => <Card key={i.slug} item={i} uploaded={uploaded} canAddPhoto={canAddPhoto} diet={diet} />)}
              </div>
            </section>
          ))}
        </div>
      )}

      <p className="rounded-2xl bg-[var(--tk-warn-soft)] p-4 text-[16px] font-semibold text-[var(--tk-warn)]">
        Allergy? Read the card, answer the guest, then put the allergy on the order so the kitchen sees it.
      </p>

      {/* Every question counts as reading for the tracker, not only the first. */}
      <MenuAsk menu={menu} kb={kb} onAsked={() => { if (reading) markMenuRead(["ask"]).catch(() => {}) }} />

      <div className="rounded-2xl p-5" style={{ background: CHARCOAL }}>
        {reading && <ReadBar percent={percent} dark />}
        <div className={`${reading ? "mt-4" : ""} tk-display text-[24px] font-bold leading-snug text-white`}>
          Ready? {quiz.pass} out of {quiz.total} is a pass.
        </div>
        <Link href="/kitchen/menu/quiz" className="mt-4 flex items-center justify-center gap-2 rounded-2xl py-4 text-[18px] font-bold" style={{ background: GOLD, color: CHARCOAL }}>
          <GraduationCap className="h-5 w-5" /> Take the quiz
        </Link>
      </div>

      {wineDeck && <WinePractice wines={wineDeck} great={(w) => greatWith(w, items)} onClose={() => setWineDeck(null)} />}
      {practice && (
        <MenuPractice title={practice.title} items={practice.items} photo={(i) => photoSrc(i, uploaded)} onClose={() => setPractice(null)} />
      )}
    </div>
  )
}
