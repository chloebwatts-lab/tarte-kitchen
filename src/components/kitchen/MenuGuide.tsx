"use client"
/* eslint-disable @next/next/no-img-element */

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Camera, GraduationCap, Printer } from "lucide-react"
import {
  ALLERGEN_LABEL, AT_THE_TABLE, CAN_WORD, DIET_KEYS, DIET_LABEL, DIET_NAME, DRINKS, FACT_CARDS, GF_BREAD_RULE, ITEMS, MENU_LABEL, SECTIONS, SIDES, SWAP_RULES,
  VEGAN_TOAST_PLATE, allergenTags, breadIsOnlyGluten, factKey, itemsFor, type Can, type DietKey, type MenuItem, type MenuKey, type Section,
} from "@/lib/menu-guide/data"
import { KnowFirst } from "@/components/kitchen/KnowFirst"
import { photoUploadsReady, uploadPastryPhoto } from "@/lib/pastry/upload-photo"
import { saveMenuPhoto } from "@/lib/actions/menu-guide"
import { useGuideReading } from "@/components/kitchen/useGuideReading"

type Tab = "All" | Section | "Sides" | "Drinks"

const PRINT_OUT = "/kitchen/menu-guide/menu-guide.pdf"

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

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[64px_1fr] gap-x-3 py-2 md:grid-cols-[76px_1fr]">
      <dt className="pt-[3px] text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--tk-ink-mute)]">{label}</dt>
      <dd className="text-[16px] leading-snug text-[var(--tk-charcoal)]">{children}</dd>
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

function Allergens({ item }: { item: MenuItem }) {
  const tags = allergenTags(item.contains)
  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {tags.length === 0 && <span className="text-[var(--tk-ink-soft)]">None on the recipe card.</span>}
        {tags.map((t) => <Chip key={t}>{t}</Chip>)}
        {item.optional?.map((o) => <Chip key={o.allergen} tone="line">{ALLERGEN_LABEL[o.allergen]} {o.when}</Chip>)}
      </div>
      {item.where && <div className="mt-2 text-[15px] leading-snug text-[var(--tk-ink-soft)]">{item.where}</div>}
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

function Card({ item, uploaded, canAddPhoto }: { item: MenuItem; uploaded: Record<string, string>; canAddPhoto: boolean }) {
  const src = photoSrc(item, uploaded)
  return (
    <article data-guide={item.slug} className="overflow-hidden rounded-2xl border border-[var(--tk-line)] bg-[var(--tk-card)]">
      <div className="flex gap-3 p-3 md:gap-4 md:p-4">
        <div className="w-[104px] shrink-0 md:w-[136px]">
          {src ? (
            <img src={src} alt={item.name} loading="lazy" className="aspect-square w-full rounded-xl object-cover" />
          ) : (
            <div className="flex aspect-square w-full items-center justify-center rounded-xl bg-[var(--tk-sage-soft)] px-2 text-center text-[12px] font-semibold text-[var(--tk-ink-soft)]">
              Photo to come
            </div>
          )}
          {canAddPhoto && <AddPhoto slug={item.slug} has={!!src} />}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="tk-display text-[23px] font-bold leading-tight text-[var(--tk-charcoal)] md:text-[26px]">{item.name}</h2>
          <div className="mt-1 text-[16px] font-semibold text-[var(--tk-ink-soft)]">{item.price}</div>
          {(item.diet.length > 0 || item.afternoon) && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {item.diet.map((d) => <Chip key={d} tone="sage">{DIET_LABEL[d]}</Chip>)}
              {item.afternoon && <Chip tone="line">Afternoon menu too</Chip>}
            </div>
          )}
        </div>
      </div>
      <dl className="divide-y divide-[var(--tk-line)] border-t border-[var(--tk-line)] px-3 md:px-4">
        <Row label="What">{item.say}</Row>
        <Row label="Sell it"><span className="font-semibold">{item.sell}</span></Row>
        {item.from && <Row label="From">{item.from}</Row>}
        {item.know && item.know.length > 0 && (
          <Row label="Know">
            <ul className="space-y-1">{item.know.map((k) => <li key={k}>{k}</li>)}</ul>
          </Row>
        )}
        <Row label="Diet">
          <Diets item={item} />
          {breadIsOnlyGluten(item) && (
            <div className="mt-2 inline-block rounded-full px-3 py-1 text-[13px] font-bold text-[#3C3E3F]" style={{ background: "#C6AB7C55" }}>
              Gluten free bread can go with it
            </div>
          )}
        </Row>
        {(item.swap || item.noSwap) && (
          <Row label="Swap">
            {item.swap && <div><b>Can:</b> {item.swap}</div>}
            {item.noSwap && <div><b>Can&apos;t:</b> {item.noSwap}</div>}
          </Row>
        )}
        {item.add.length > 0 && <Row label="Offer">{item.add.join("  ·  ")}</Row>}
        <Row label="Drink">
          {item.drink.bar ? <>{item.drink.bar}<span className="text-[var(--tk-ink-mute)]">  ·  </span></> : null}
          {item.drink.soft}
        </Row>
        <Row label="Allergy"><Allergens item={item} /></Row>
      </dl>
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

const DRINK_GROUPS: { title: string; kinds: string[] }[] = [
  { title: "Wine", kinds: ["wine"] },
  { title: "Beer", kinds: ["beer"] },
  { title: "Cocktails", kinds: ["cocktail"] },
  { title: "No alcohol", kinds: ["coffee", "soft"] },
]

/**
 * `reading` is set when a person is signed in: the parts of the guide they
 * had already read, so only new ones are saved as they scroll (Chloe, 26 Dec
 * 2026, for the Menu guide tracker). Null for the office login on its own.
 */
export function MenuGuide({ uploaded, canAddPhoto, reading }: { uploaded: Record<string, string>; canAddPhoto: boolean; reading: { seen: string[] } | null }) {
  const [menu, setMenu] = useState<MenuKey>("restaurant")
  const [tab, setTab] = useState<Tab>("All")
  const [diet, setDiet] = useState<DietKey | null>(null)
  const { root: guideRef, note } = useGuideReading(!!reading, reading?.seen ?? NOTHING_SEEN, `${menu}|${tab}|${diet ?? ""}`)
  const items = itemsFor(menu)
  const sections = SECTIONS.filter((s) => items.some((i) => i.section === s))
  const inTab = tab === "All" ? items : items.filter((i) => i.section === tab)
  // With a diet picked: only the dishes that are a Yes or a Can be, the Yes ones first.
  const shown = diet
    ? [...inTab.filter((i) => i.can[diet].is === "yes"), ...inTab.filter((i) => i.can[diet].is === "can")]
    : inTab
  const dishTab = tab !== "Sides" && tab !== "Drinks"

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

      <KnowFirst photos={factPhotos(uploaded)} seenBefore={factsSeen(reading?.seen)} onSeen={(k) => note(factKey(k))} />

      <details open data-guide="swaps" className="rounded-2xl bg-[var(--tk-gold-soft)] p-4">
        <summary className="cursor-pointer text-[17px] font-bold text-[var(--tk-charcoal)]">Swaps and special diets</summary>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-[16px] leading-snug text-[var(--tk-charcoal)]">
          {SWAP_RULES.map((f) => <li key={f}>{f}</li>)}
        </ol>
      </details>

      <p className="rounded-2xl border border-[var(--tk-line)] bg-[var(--tk-card)] p-4 text-[16px] font-semibold leading-snug text-[var(--tk-charcoal)]">{AT_THE_TABLE}</p>

      <div className="grid grid-cols-2 gap-2 rounded-2xl border border-[var(--tk-line)] bg-[var(--tk-card)] p-1.5">
        {(Object.keys(MENU_LABEL) as MenuKey[]).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => { setMenu(m); setTab("All") }}
            className={`rounded-xl py-3 text-[17px] font-semibold ${menu === m ? "bg-[var(--tk-charcoal)] text-white" : "text-[var(--tk-charcoal)]"}`}
          >
            {MENU_LABEL[m]}
          </button>
        ))}
      </div>

      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {(["All", ...sections, "Sides", "Drinks"] as Tab[]).map((t) => (
          <Pill key={t} on={tab === t} onClick={() => setTab(t)}>{t}</Pill>
        ))}
      </div>

      {dishTab && (
        <div>
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            <Pill on={diet === null} onClick={() => setDiet(null)}>Any diet</Pill>
            {DIET_KEYS.map((k) => (
              <Pill key={k} on={diet === k} onClick={() => setDiet(diet === k ? null : k)}>{DIET_NAME[k]}</Pill>
            ))}
          </div>
          {diet === "GF" && <DietNote>{GF_BREAD_RULE}</DietNote>}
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

      {tab === "Sides" ? (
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
                    {tags.length === 0 ? <span className="text-[13px] text-[var(--tk-ink-mute)]">No allergens listed</span> : tags.map((t) => <Chip key={t}>{t}</Chip>)}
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
              <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--tk-ink-mute)]">{g.title}</div>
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
        <div className="grid gap-4 lg:grid-cols-2">
          {shown.map((i) => <Card key={i.slug} item={i} uploaded={uploaded} canAddPhoto={canAddPhoto} />)}
        </div>
      )}

      <p className="rounded-2xl bg-[var(--tk-warn-soft)] p-4 text-[16px] font-semibold text-[var(--tk-warn)]">
        Allergy? Read the card, answer the guest, then put the allergy on the order so the kitchen sees it.
      </p>
    </div>
  )
}
