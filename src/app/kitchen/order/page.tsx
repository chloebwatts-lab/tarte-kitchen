export const dynamic = "force-dynamic"

import Link from "next/link"
import { cookies } from "next/headers"
import { AlertTriangle, ArrowRight, Check, ClipboardList, Send } from "lucide-react"
import { getDeptOrderHub } from "@/lib/actions/dept-orders"
import { KitchenBreadcrumb } from "@/components/kitchen/KitchenBreadcrumb"
import { KitchenVenuePicker } from "@/components/kitchen-venue-picker"
import { VENUE_LABEL } from "@/lib/venues"
import { OrderReminders } from "@/components/kitchen/OrderReminders"
import { UnapprovedStrip } from "@/components/kitchen/UnapprovedStrip"
import { pushPublicKey } from "@/lib/gm/push"
import {
  DEPT_BLURB,
  DEPT_COLOR,
  DEPT_LABEL,
  DEPT_SLUG,
} from "@/lib/departments"

type Venue = "BURLEIGH" | "BEACH_HOUSE" | "TEA_GARDEN"

function isVenue(v: string | null): v is Venue {
  return v === "BURLEIGH" || v === "BEACH_HOUSE" || v === "TEA_GARDEN"
}

export default async function DeptOrderHubPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const sp = await searchParams
  const venueParam = typeof sp.venue === "string" ? sp.venue : null
  // Explicit ?venue= wins; otherwise use the venue remembered by the
  // picker's tk-venue cookie. Never silently default to a venue.
  const cookieVenue = (await cookies()).get("tk-venue")?.value ?? null
  const venue: Venue | null = isVenue(venueParam)
    ? venueParam
    : isVenue(cookieVenue)
      ? cookieVenue
      : null
  if (!venue) return <KitchenVenuePicker />
  const venueLabel = VENUE_LABEL[venue].replace(/\s*\(.*\)$/, "")

  const hub = await getDeptOrderHub(venue)
  // The tick means every order has gone, not just that every section approved.
  const allGone = hub.allIn && hub.suppliersWaiting === 0 && hub.problems.length === 0 && !hub.boardError

  return (
    <div className="space-y-8">
      <KitchenBreadcrumb
        crumbs={[
          { label: "Staff tools", href: "/staffaccess" },
          { label: venueLabel, href: `/kitchen?venue=${venue}` },
          { label: "Ordering" },
        ]}
      />

      <div className="px-1">
        <div
          className="tk-display leading-none text-[var(--tk-charcoal)]"
          style={{ fontSize: 44, fontWeight: 700, letterSpacing: "-0.025em" }}
        >
          Ordering
        </div>
        <p className="mt-2 max-w-2xl text-[16px] leading-snug text-[var(--tk-ink-soft)]">
          Open your section and put in what you need through the day. Your
          department head checks it and approves it.{" "}
          <strong className="text-[var(--tk-charcoal)]">Nothing is ordered until it is approved.</strong>
        </p>
        <p className="mt-1 text-[14px] text-[var(--tk-ink-soft)]">
          {hub.dateLabel}
        </p>
      </div>

      {hub.problems.length > 0 ? (
        <Link
          href={`/kitchen/order/sheet?venue=${venue}`}
          className="block rounded-[16px] border-2 px-5 py-4"
          style={{ background: "#fbe9e7", borderColor: "#e9b3ad", color: "#b3261e" }}
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="text-[18px] font-semibold leading-snug">
                {hub.problems.length} order{hub.problems.length === 1 ? " has" : "s have"} NOT gone. Tap to sort {hub.problems.length === 1 ? "it" : "them"} out.
              </div>
              {hub.problems.map((p, i) => (
                <div key={i} className="mt-1 text-[15px] leading-snug">
                  <span className="font-semibold">{p.supplier}:</span> {p.headline}
                </div>
              ))}
            </div>
            <ArrowRight className="mt-1 h-5 w-5 shrink-0" />
          </div>
        </Link>
      ) : null}

      {hub.boardError ? (
        <div className="mt-4 flex items-start gap-3 rounded-[18px] border-2 px-5 py-4" style={{ borderColor: "#e9b3ad", background: "#fbeeec", color: "#b3261e" }}>
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={2} />
          <div className="text-[16px] font-semibold leading-snug">
            Cannot read where the orders stand right now. Refresh the page. If this stays, check each order with the supplier.
          </div>
        </div>
      ) : null}
      {hub.senderDown ? (
        <div className="flex items-start gap-3 rounded-[16px] px-5 py-4 text-[15px] font-semibold leading-snug" style={{ background: "#fbe9e7", color: "#b3261e" }}>
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <span>The automatic sender is not running. Open the order sheet to send what is waiting, or order another way. Tell Chloe.</span>
        </div>
      ) : null}

      {hub.sending.mode === "trial" ? (
        <div className="rounded-[16px] px-5 py-4 text-[15px] font-semibold leading-snug" style={{ background: "var(--tk-gold-soft)", color: "#8a6d1f" }}>
          Trial run. No supplier is emailed. Place every order the usual way.
        </div>
      ) : null}

      <UnapprovedStrip venue={venue} items={hub.neverApproved} />

      <div className="space-y-3">
        <div className="tk-caps px-1" style={{ color: "var(--tk-ink-mute)" }}>
          <ClipboardList className="mr-1.5 inline h-3.5 w-3.5" />
          Your section
        </div>
        {hub.depts.map((card) => {
          const color = DEPT_COLOR[card.dept]
          const chip =
            card.status === "APPROVED"
              ? { label: "In", bg: "var(--tk-done-soft)", fg: "var(--tk-done)" }
              : card.status === "OPEN"
                ? { label: "Open", bg: "var(--tk-gold-soft)", fg: "#8a6d1f" }
                : {
                    label: "Not started",
                    bg: "var(--tk-charcoal-soft)",
                    fg: "var(--tk-ink-soft)",
                  }
          return (
            <Link
              key={card.dept}
              href={`/kitchen/order/${DEPT_SLUG[card.dept]}?venue=${venue}`}
              className="group flex min-h-[88px] items-center gap-5 rounded-[16px] border border-[var(--tk-line)] bg-white px-5 py-4 transition active:scale-[0.997]"
            >
              <div
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] text-[17px] font-bold"
                style={{ background: color.bg, color: color.fg }}
              >
                {DEPT_LABEL[card.dept].charAt(0)}
              </div>
              <div className="min-w-0 flex-1">
                <div
                  className="text-[19px] font-semibold leading-snug text-[var(--tk-charcoal)]"
                  style={{ letterSpacing: "-0.01em" }}
                >
                  {DEPT_LABEL[card.dept]}
                  {card.ownerName ? (
                    <span className="ml-2 text-[14px] font-normal text-[var(--tk-ink-soft)]">
                      {card.ownerName}
                    </span>
                  ) : null}
                </div>
                <div className="mt-0.5 text-[14px] text-[var(--tk-ink-soft)]">
                  {card.requestedLines > 0
                    ? `${card.requestedLines} item${card.requestedLines === 1 ? "" : "s"}${hub.showPrices ? ` · $${card.total.toFixed(2)}` : ""}${card.approvedBy ? ` · approved by ${card.approvedBy}` : ""}`
                    : DEPT_BLURB[card.dept]}
                </div>
              </div>
              <div
                className="hidden shrink-0 rounded-full px-3 py-1.5 text-[12px] font-semibold sm:block"
                style={{ background: chip.bg, color: chip.fg }}
              >
                {chip.label}
              </div>
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--tk-bg)] text-[var(--tk-ink-soft)] transition group-hover:bg-[var(--tk-charcoal)] group-hover:text-white">
                <ArrowRight className="h-[18px] w-[18px]" />
              </div>
            </Link>
          )
        })}
      </div>

      <div className="space-y-3">
        <div className="tk-caps px-1" style={{ color: "var(--tk-ink-mute)" }}>
          <Send className="mr-1.5 inline h-3.5 w-3.5" />
          Orders
        </div>
        {venue === "BEACH_HOUSE" || venue === "BURLEIGH" ? <OrderReminders venue={venue} pushKey={pushPublicKey()} /> : null}
        <Link
          href={`/kitchen/order/sheet?venue=${venue}`}
          className="group flex min-h-[88px] items-center gap-5 rounded-[16px] border border-[var(--tk-line)] bg-white px-5 py-4 transition active:scale-[0.997]"
        >
          <div
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px]"
            style={{
              background: allGone ? "var(--tk-done-soft)" : "var(--tk-gold-soft)",
              color: allGone ? "var(--tk-done)" : "#8a6d1f",
            }}
          >
            {allGone ? (
              <Check className="h-6 w-6" strokeWidth={1.8} />
            ) : (
              <Send className="h-6 w-6" strokeWidth={1.8} />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div
              className="text-[19px] font-semibold leading-snug text-[var(--tk-charcoal)]"
              style={{ letterSpacing: "-0.01em" }}
            >
              Order sheet
            </div>
            <div className="mt-0.5 text-[14px] text-[var(--tk-ink-soft)]">
              {hub.suppliersWaiting > 0
                ? `${hub.suppliersWaiting} supplier${hub.suppliersWaiting === 1 ? "" : "s"} still to go`
                : hub.suppliersSent > 0
                  ? `${hub.suppliersSent} order${hub.suppliersSent === 1 ? "" : "s"} placed today`
                  : "Every supplier's order and where it stands"}
              {!hub.allIn
                ? ` · waiting on ${hub.depts
                    .filter((d) => d.status !== "APPROVED")
                    .map((d) => DEPT_LABEL[d.dept])
                    .join(", ")}`
                : ""}
            </div>
          </div>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--tk-bg)] text-[var(--tk-ink-soft)] transition group-hover:bg-[var(--tk-charcoal)] group-hover:text-white">
            <ArrowRight className="h-[18px] w-[18px]" />
          </div>
        </Link>
      </div>
    </div>
  )
}
