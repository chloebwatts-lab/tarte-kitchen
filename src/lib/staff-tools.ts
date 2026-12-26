import type { ComponentType } from "react"
import {
  CalendarCheck, ClipboardCheck, ClipboardList, Croissant, Eye, Lock,
  MessageSquarePlus, PackageOpen, PackageSearch, Printer, Scale, ShieldCheck,
  MessageCircleQuestion, ShoppingBasket, ShoppingCart, Snowflake, Trash2, Wrench, Megaphone, Sunrise,
  Handshake, GraduationCap, ListChecks, Compass, Tag, BarChart3, PartyPopper, CakeSlice, House, BookOpen,
} from "lucide-react"

type Icon = ComponentType<{ className?: string; strokeWidth?: number }>

export interface Tool { title: string; sub: string; href: string; icon: Icon }
export interface ToolGroup {
  slug: string
  title: string
  sub: string
  icon: Icon
  tools: Tool[]
  /** Managers and Oliver: live under their own gate, not a sub page here. */
  href?: string
  locked?: boolean
}

/**
 * Staff tools, two levels. Main tiles are the four things a person walks up
 * to the iPad wanting to do; sub tiles are the actual tools. Anything with
 * numbers or names sits under Managers, behind a second password.
 */
export const TOOL_GROUPS: ToolGroup[] = [
  {
    slug: "checklists",
    title: "Checklists & logs",
    sub: "Cleaning, food safety, cooling, wastage",
    icon: ClipboardCheck,
    tools: [
      { title: "Checklists", sub: "Cleaning & food safety, per venue", href: "/kitchen", icon: ClipboardCheck },
      { title: "Cooling log", sub: "HACCP record for cooked items", href: "/kitchen/cooling", icon: Snowflake },
      { title: "Wastage log", sub: "Log anything binned, as it happens", href: "/log", icon: Trash2 },
      { title: "Pastry rotation", sub: "Prepared / sold / discarded per bake", href: "/kitchen/pastry/rotation", icon: Croissant },
      { title: "Inspection view", sub: "Council-ready last 30 days", href: "/kitchen/inspection", icon: ShieldCheck },
    ],
  },
  {
    slug: "stock",
    title: "Stock & ordering",
    sub: "Counts, the stock walk, orders",
    icon: PackageOpen,
    tools: [
      { title: "Prep list", sub: "Count at close, make prep in the morning", href: "/kitchen/restock", icon: PackageOpen },
      { title: "Stock walk", sub: "Tap Low or Out, it goes on the order list", href: "/kitchen/stock", icon: PackageSearch },
      { title: "High tea prep", sub: "Tea Garden pastry off the high tea bookings", href: "/kitchen/high-tea", icon: CakeSlice },
      { title: "Prep walk-through", sub: "Tomorrow's prep, one tap at a time", href: "/kitchen/prep", icon: ClipboardList },
      { title: "Ordering", sub: "Your section's order, into one daily order", href: "/kitchen/order", icon: ShoppingCart },
      { title: "Where to buy", sub: "Which shop or supplier for what, who to call", href: "/kitchen/ordering", icon: ShoppingBasket },
      { title: "Coolroom serves", sub: "Tub weight to full serves", href: "/kitchen/serves", icon: Scale },
      { title: "Price check", sub: "Managers. What we pay for an item, per venue, off our invoices", href: "/kitchen/prices", icon: Tag },
    ],
  },
  {
    slug: "pastry",
    title: "Pastry",
    sub: "Prep lists, notes for Jess, temps, cleaning, product photos",
    icon: Croissant,
    href: "/kitchen/pastry",
    tools: [],
  },
  {
    // Shawna, 26 Nov 2026: one list of cake and pre-orders for pastry and the
    // counter. 4 Dec 2026: Pastry Orders took over from Cake orders here.
    slug: "pastry-orders",
    title: "Pastry Orders",
    sub: "Every cake and pastry order, pickups, flags and what to make",
    icon: CakeSlice,
    href: "/kitchen/pastry/orders",
    tools: [],
  },
  {
    slug: "menu",
    title: "Menu guide",
    sub: "Know every dish. Then take the quiz",
    icon: BookOpen,
    tools: [
      { title: "Menu guide", sub: "Currumbin: what to say, what to offer, allergens", href: "/kitchen/menu", icon: BookOpen },
      { title: "Menu quiz", sub: "12 quick questions. 10 is a pass", href: "/kitchen/menu/quiz", icon: GraduationCap },
    ],
  },
  {
    slug: "spotted",
    title: "Broken or spotted",
    sub: "Report it in ten seconds",
    icon: Eye,
    tools: [
      { title: "Spotted something?", sub: "Low stock, rubbish, a clean, a broken chair", href: "/kitchen/report", icon: Eye },
      { title: "Something broken?", sub: "Quick fixes, who to call, warranty", href: "/kitchen/fix", icon: Wrench },
      { title: "Printer down?", sub: "Epson docket printers: fix it in 5 stages", href: "/kitchen/printers", icon: Printer },
      { title: "Service calendar", sub: "Grease trap, pest, fire checks: done & due", href: "/kitchen/services", icon: CalendarCheck },
      { title: "Raise something", sub: "For the management meeting. Straight on the agenda", href: "/kitchen/raise", icon: MessageSquarePlus },
    ],
  },
  {
    // Chloe, 4 Dec 2026: the answers everyone may know. The managers' fuller
    // copy stays under Managers; /kitchen/ask only gets what staff may see.
    slug: "ask",
    title: "Ask me anything",
    sub: "Type a question about Tarte. The answer, or who to ask",
    icon: MessageCircleQuestion,
    href: "/kitchen/ask",
    tools: [],
  },
  {
    slug: "managers",
    title: "Managers",
    sub: "Line-up, morning board, jobs board. Password.",
    icon: Lock,
    href: "/kitchen/managers",
    locked: true,
    tools: [
      { title: "Sales insights", sub: "Live from Square vs the same day on earlier weeks", href: "/kitchen/managers/sales", icon: BarChart3 },
      { title: "Line-up", sub: "Five minutes before open, already filled in", href: "/kitchen/lineup", icon: Megaphone },
      { title: "Morning board", sub: "Everything reported, scheduled or below par", href: "/kitchen/managers/board", icon: Sunrise },
      { title: "Jobs board", sub: "What the morning board put on you. Tick it off", href: "/kitchen/jobs", icon: ListChecks },
      { title: "Said + Done", sub: "Kitchen commitments, week by week", href: "/kitchen/commitments", icon: Handshake },
      { title: "Meeting agenda", sub: "What people have raised, and what was decided", href: "/kitchen/managers/agenda", icon: MessageSquarePlus },
      { title: "Staff training", sub: "Food handler records", href: "/kitchen/training", icon: GraduationCap },
      { title: "Menu guide tracker", sub: "Who has read the guide and passed the quiz, and who is on soon without a pass", href: "/kitchen/managers/menu-quiz", icon: ListChecks },
      { title: "Stock list", sub: "Set up what the stock walk asks about", href: "/kitchen/managers/stock-setup", icon: PackageSearch },
      { title: "Where to order it", sub: "Type a product. The supplier we chose, and the dearer one we didn't", href: "/kitchen/managers/preferred", icon: ShoppingCart },
      { title: "Ask me anything", sub: "Type a question. The answer, or who to ask", href: "/kitchen/managers/ask", icon: MessageCircleQuestion },
    ],
  },
  {
    slug: "gm",
    title: "Oliver",
    sub: "GM desk: today, this week, the numbers. Own password.",
    icon: Compass,
    href: "/kitchen/gm",
    locked: true,
    tools: [],
  },
  {
    // Grand Tarte gingerbread house, build day Wed 11 Nov 2026 (Chloe, 10 Nov): Barb's step-by-step 3D guide on the
    // iPad. A static page in public/kitchen, so it sits behind the staff sign-in like every /kitchen page.
    slug: "gingerbread",
    title: "Gingerbread house",
    sub: "Grand Tarte build day, step by step",
    icon: House,
    href: "/kitchen/gingerbread.html",
    tools: [],
  },
  {
    // Tea Garden Snow Village build guide (Chloe, 18 Nov 2026: "same lego style to keep it easy"): one job per screen,
    // tiers, dowels, ramps, tower, snow, houses. Static page in public/kitchen, built by snow-village/build_guide.py.
    slug: "snow-village",
    title: "Snow Village",
    sub: "Tea Garden village build, step by step",
    icon: Snowflake,
    href: "/kitchen/snow-village.html",
    tools: [],
  },
  {
    slug: "functions",
    title: "Functions",
    sub: "What is booked, and the functions app",
    icon: PartyPopper,
    href: "/kitchen/functions",
    tools: [],
  },
  // Owners only until Shawna says yes to the first-import flag report (tiers.ts
  // OWNER_PREFIXES hides it from everyone else). At switch-over the Functions
  // tile above points at /kitchen/fn and this one goes.
  {
    slug: "functions-new",
    title: "Functions (new)",
    sub: "Owners only for now: filled from hello@ by itself, to check before staff see it",
    icon: PartyPopper,
    href: "/kitchen/fn",
    tools: [],
  },
]

export function groupBySlug(slug: string): ToolGroup | undefined {
  return TOOL_GROUPS.find((g) => g.slug === slug)
}
