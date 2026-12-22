import {
  PRINT_KINDS,
  cakePrint,
  cardCakeMessages,
  cardPayment,
  dayOrders,
  isVenueUnset,
  liveCards,
  prepPrint,
  printDays,
  venueWords,
  type CakeRow,
  type PrintRequest,
} from "@/lib/pastry-orders/print"
import type { ItemMerge } from "@/lib/pastry-orders/item-names"
import { PASTRY_VENUES, everyVenue, longDay, niceTime, plain, shortDay, splitWords, type PastryCard, type PastryLine } from "@/lib/pastry-orders/shared"

/**
 * Pastry Orders printouts (Shawna, 2 Dec 2026): what goes on the A4 page.
 * No data loading here (the page does that), so it can be drawn from sample
 * orders too. Rules: src/lib/pastry-orders/print.ts.
 */

export const PRINT_CSS = `
.pp{position:fixed;inset:0;z-index:50;overflow:auto;background:#fff;color:#000;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",Helvetica,Arial,sans-serif;font-size:13px;line-height:1.35;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.pp *{box-sizing:border-box}
.pp-page{max-width:210mm;margin:0 auto;padding:16px 18px 48px}
.pp-bar{position:sticky;top:0;z-index:2;display:flex;gap:10px;align-items:center;justify-content:space-between;background:#fff;border-bottom:1px solid #ddd;padding:10px 18px}
.pp-bar a,.pp-bar button{font:inherit;font-size:15px;font-weight:600;border-radius:999px;padding:9px 16px;border:1px solid #000;background:#fff;color:#000;text-decoration:none;cursor:pointer}
.pp-bar button{background:#000;color:#fff}
.pp-serif,.pp h1,.pp h2,.pp h3{font-family:Georgia,"Times New Roman",serif;font-weight:700;color:#000;margin:0}
.pp h1{font-size:26px;line-height:1.1}
.pp h2{font-size:18px;margin:18px 0 6px;padding-bottom:3px;border-bottom:1.5px solid #000}
.pp h3{font-size:15px;margin:0 0 4px}
.pp-sub{font-size:13px;margin-top:4px}
.pp-small{font-size:11px;color:#333}
.pp-head{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:6px}
.pp-mark{font-family:Georgia,"Times New Roman",serif;font-weight:700;font-size:22px}
.pp-cols{display:grid;grid-template-columns:1fr 1fr;gap:0 24px}
.pp-cols.one{grid-template-columns:1fr}
.pp-split{display:block;font-size:10.5px;color:#555;font-weight:400;margin-top:1px}
.pp-make{list-style:none;margin:0;padding:0}
.pp-make li{display:flex;gap:10px;padding:3px 0;border-bottom:1px solid #ccc;font-size:13.5px}
.pp-make b{min-width:34px;text-align:right}
.pp table{width:100%;border-collapse:collapse;margin-top:4px}
.pp th{text-align:left;font-size:10.5px;text-transform:uppercase;letter-spacing:.06em;border-bottom:1.5px solid #000;padding:4px 6px 3px}
.pp td{vertical-align:top;border-bottom:1px solid #bbb;padding:5px 6px}
.pp tr{break-inside:avoid}
.pp-time{font-family:Georgia,"Times New Roman",serif;font-weight:700;white-space:nowrap}
.pp-name{font-family:Georgia,"Times New Roman",serif;font-weight:700;font-size:14px}
.pp-items{margin:0;padding:0;list-style:none}
.pp-flag{font-weight:600}
.pp-day td{background:#eee;font-family:Georgia,"Times New Roman",serif;font-weight:700;font-size:14px;border-bottom:1.5px solid #000}
.pp-box{display:inline-block;width:18px;height:18px;border:1.5px solid #000;text-align:center;line-height:16px;font-weight:700}
.pp-venue{break-before:page}
.pp-venue:first-of-type{break-before:auto}
.pp-slips{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.pp-slip{border:1.5px dashed #000;padding:10px 12px;min-height:84mm;break-inside:avoid;display:flex;flex-direction:column;gap:4px}
.pp-slip .who{font-family:Georgia,"Times New Roman",serif;font-weight:700;font-size:24px;line-height:1.1;word-break:break-word}
.pp-slip .meta{font-size:13px;font-weight:600}
.pp-slip ul{margin:4px 0 0;padding:0;list-style:none;font-size:14px}
.pp-slip li{padding:1px 0}
.pp-slip .msg{font-family:Georgia,"Times New Roman",serif;font-size:14px;border-top:1px solid #000;padding-top:4px;margin-top:4px}
.pp-empty{font-family:Georgia,"Times New Roman",serif;font-size:16px;margin:24px 0}
@page{size:A4 portrait;margin:12mm}
@media print{
  html,body{background:#fff!important}
  .pp{position:static;overflow:visible}
  .pp-bar{display:none!important}
  .pp-page{max-width:none;padding:0}
  .tk-root{background:#fff!important}
  .tk-root>.mx-auto{max-width:none!important;padding:0!important;margin:0!important}
}
`

const qtyText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))

function Items({ card }: { card: PastryCard }) {
  return (
    <ul className="pp-items">
      {card.lines.map((l) => (
        <li key={l.id}>
          <b>{qtyText(Number(l.qty) || 0)} x</b> {plain(l.item, 200)}
        </li>
      ))}
    </ul>
  )
}

function Head({ title, sub, printedFor }: { title: string; sub: string; printedFor: string }) {
  return (
    <div className="pp-head">
      <div>
        <h1>{title}</h1>
        <div className="pp-sub">{sub}</div>
      </div>
      <div style={{ textAlign: "right" }}>
        <div className="pp-mark">Tarte.</div>
        <div className="pp-small">{printedFor}</div>
      </div>
    </div>
  )
}

function CakeTable({ rows, showDay }: { rows: CakeRow[]; showDay: boolean }) {
  const days = [...new Set(rows.map((r) => r.day))]
  return (
    <table>
      <thead>
        <tr>
          <th style={{ width: "10%" }}>{showDay ? "Pickup" : "Time"}</th>
          <th style={{ width: "17%" }}>Customer</th>
          <th style={{ width: "10%" }}>Venue</th>
          <th style={{ width: "9%" }}>Size</th>
          <th style={{ width: "18%" }}>Flavour</th>
          <th style={{ width: "16%" }}>Message</th>
          <th style={{ width: "20%" }}>Flag</th>
        </tr>
      </thead>
      <tbody>
        {days.map((day) => [
          showDay && day ? (
            <tr key={`d${day}`} className="pp-day">
              <td colSpan={7}>{longDay(day)}</td>
            </tr>
          ) : null,
          ...rows
            .filter((r) => r.day === day)
            .map((r) => (
              <tr key={r.key}>
                <td className="pp-time">{niceTime(r.time) || "No time"}</td>
                <td>
                  <div className="pp-name">{r.customer || "No name"}</div>
                  <div className="pp-small">#{r.order}</div>
                </td>
                <td>{r.venue || "Not set"}</td>
                <td>
                  {r.qty > 1 ? `${r.qty} x ` : ""}
                  {r.size || "Not given"}
                </td>
                <td>{r.flavour || "Not given"}</td>
                <td className="pp-serif" style={{ fontWeight: 400 }}>
                  {r.message ? `"${r.message}"` : ""}
                </td>
                <td className="pp-flag">{r.flag}</td>
              </tr>
            )),
        ])}
      </tbody>
    </table>
  )
}

/** Title for the bar above the page. */
export function printTitle(req: PrintRequest): string {
  const kind = PRINT_KINDS.find((k) => k.key === req.kind)!
  return `${kind.title}, ${req.kind === "cakes" && req.week ? "next 7 days" : shortDay(req.day)}`
}

/** The printout itself, from the order lines the page loaded. */
export function PastryPrintBody({ req, lines, now, merges = [] }: { req: PrintRequest; lines: PastryLine[]; now: Date; merges?: readonly ItemMerge[] }) {
  const cards = liveCards(lines)
  const { from, to } = printDays(req)
  const kind = PRINT_KINDS.find((k) => k.key === req.kind)!
  const where = venueWords(req.venue)
  const printedFor = `Printed ${new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Australia/Brisbane" }).format(now)}`
  const dayWords = longDay(req.day)

  let body: React.ReactNode
  if (req.kind === "prep") {
    const p = prepPrint(cards, req.day, req.venue, merges)
    body = (
      <>
        <Head title={kind.title} sub={`${dayWords}, ${where}`} printedFor={printedFor} />
        {p.orders.length === 0 ? (
          <div className="pp-empty">No orders to make for this day.</div>
        ) : (
          <>
            <h2>To make</h2>
            <div className={`pp-cols${p.columns.length === 1 ? " one" : ""}`}>
              {p.columns.map((col) => (
                <div key={col.venue}>
                  <h3>
                    {col.venue}: {qtyText(col.total)} {col.total === 1 ? "item" : "items"}
                  </h3>
                  {col.items.length === 0 ? (
                    <div className="pp-small">Nothing for {col.venue}.</div>
                  ) : (
                    <ul className="pp-make">
                      {col.items.map((i) => (
                        <li key={i.item}>
                          <b>{qtyText(i.qty)}</b>
                          <span>
                            {i.item}
                            {col.joined && i.split && i.split.length > 0 && <small className="pp-split">{splitWords(i.split)}</small>}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
            <h2>Orders by pickup time</h2>
            <table>
              <thead>
                <tr>
                  <th style={{ width: "11%" }}>Time</th>
                  <th style={{ width: "24%" }}>Customer</th>
                  {everyVenue(req.venue) && <th style={{ width: "12%" }}>Venue</th>}
                  <th>Items</th>
                </tr>
              </thead>
              <tbody>
                {p.orders.map((c) => (
                  <tr key={c.key}>
                    <td className="pp-time">{niceTime(c.time) || "No time"}</td>
                    <td>
                      <div className="pp-name">{c.customer || "No name"}</div>
                      <div className="pp-small">#{c.order}</div>
                    </td>
                    {everyVenue(req.venue) && <td>{c.venue || "Not set"}</td>}
                    <td>
                      <Items card={c} />
                      {c.notes.map((n) => (
                        <div key={n} className="pp-small">
                          {n}
                        </div>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </>
    )
  } else if (req.kind === "cakes") {
    const { rows, undated } = cakePrint(cards, req)
    const sub = req.week ? `Next 7 days, ${shortDay(from)} to ${shortDay(to)}, ${where}` : `${dayWords}, ${where}`
    body = (
      <>
        <Head title={kind.title} sub={sub} printedFor={printedFor} />
        {rows.length === 0 ? (
          <div className="pp-empty">No celebration cakes {req.week ? "in these 7 days" : "on this day"}.</div>
        ) : (
          <CakeTable rows={rows} showDay={req.week} />
        )}
        {undated.length > 0 && (
          <>
            <h2>No pickup day yet</h2>
            <CakeTable rows={undated} showDay={false} />
          </>
        )}
      </>
    )
  } else if (req.kind === "slips") {
    const orders = dayOrders(cards, req.day, req.venue)
    body = (
      <>
        <div className="pp-small" style={{ marginBottom: 6 }}>
          Order slips, {dayWords}, {where}. {printedFor}.
        </div>
        {orders.length === 0 ? (
          <div className="pp-empty">No orders for this day.</div>
        ) : (
          <div className="pp-slips">
            {orders.map((c) => {
              const messages = cardCakeMessages(c)
              return (
                <div key={c.key} className="pp-slip">
                  <div className="who">{c.customer || "No name"}</div>
                  <div className="meta">
                    #{c.order} · {niceTime(c.time) || "No time"}, {shortDay(c.date)} · {c.venue || "Venue not set"}
                  </div>
                  <ul>
                    {c.lines.map((l) => (
                      <li key={l.id}>
                        <b>{qtyText(Number(l.qty) || 0)} x</b> {plain(l.item, 200)}
                      </li>
                    ))}
                  </ul>
                  {messages.map((m) => (
                    <div key={m} className="msg">
                      On the cake: <b>&quot;{m}&quot;</b>
                    </div>
                  ))}
                  {c.notes.map((n) => (
                    <div key={n} className="pp-small">
                      {n}
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
        )}
      </>
    )
  } else {
    // One page per venue. With both venues, orders whose pickup place is not
    // known get a page of their own; with one venue they print on it.
    const sections: { key: string; label: string; orders: PastryCard[] }[] =
      everyVenue(req.venue)
        ? [
            ...PASTRY_VENUES.map((v) => ({ key: v, label: v, orders: dayOrders(cards, req.day, v, false) })),
            { key: "unset", label: "Venue not set", orders: dayOrders(cards, req.day, "Both").filter(isVenueUnset) },
          ].filter((s) => s.key !== "unset" || s.orders.length > 0)
        : [{ key: req.venue, label: req.venue, orders: dayOrders(cards, req.day, req.venue) }]
    body = sections.map(({ key, label, orders }) => {
      return (
        <section key={key} className="pp-venue">
          <Head title={kind.title} sub={`${dayWords}, ${label}`} printedFor={printedFor} />
          {orders.length === 0 ? (
            <div className="pp-empty">No pickups at {label} on this day.</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th style={{ width: "10%" }}>Time</th>
                  <th style={{ width: "22%" }}>Customer</th>
                  <th>Items</th>
                  <th style={{ width: "15%" }}>Payment</th>
                  <th style={{ width: "8%", textAlign: "center" }}>Done</th>
                  <th style={{ width: "11%" }}>Initials</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((c) => (
                  <tr key={c.key}>
                    <td className="pp-time">{niceTime(c.time) || "No time"}</td>
                    <td>
                      <div className="pp-name">{c.customer || "No name"}</div>
                      <div className="pp-small">#{c.order}</div>
                      {isVenueUnset(c) && <div className="pp-flag">Venue not set</div>}
                    </td>
                    <td>
                      <Items card={c} />
                    </td>
                    <td>{cardPayment(c)}</td>
                    <td style={{ textAlign: "center" }}>
                      <span className="pp-box">{c.state === "pickedup" ? "✓" : ""}</span>
                    </td>
                    <td />
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )
    })
  }

  return <div className="pp-page">{body}</div>
}
