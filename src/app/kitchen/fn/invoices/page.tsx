export const dynamic = "force-dynamic"

import Link from "next/link"
import { FnPage } from "@/components/fn/ui"
import { getInvoicesPage, whoAmI, type InvoiceView } from "@/lib/fn/data"
import type { InvoiceState } from "@/lib/fn/flags"
import { FN_PATH, addDays, money, validDay } from "@/lib/fn/shared"
import { PaidToggle } from "./PaidToggle"

/**
 * Invoices (Shawna's mockup "Invoices"): every function invoice the scan or
 * Georgia's app knows, what is owed and what is paid. Managers only.
 */

const CSS = `
.fi-tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
@media (min-width:700px){.fi-tiles{grid-template-columns:repeat(4,minmax(0,1fr))}}
.fi-tile{background:#fff;border-radius:14px;padding:12px;text-align:center}
.fi-tile b{display:block;font-family:Georgia,serif;font-size:24px}
.fi-tile span{font-size:12px;color:#6E6E6A}
.fi-table{min-width:1000px}
.fi-table td{vertical-align:middle}
.fi-paid td{color:#6E6E6A}
.fi-st{font-weight:700;white-space:nowrap}
.fi-st.overdue,.fi-st.says_paid,.fi-st.none{color:#B45309}
.fi-st.due_soon{color:#9A6B12}
.fi-st.paid{color:#3D5A2A}
.fi-st.outstanding{color:#3B3B3B;font-weight:400}
.fi-num{font-variant-numeric:tabular-nums;white-space:nowrap}
`

const ORDER: Record<InvoiceState, number> = { overdue: 0, says_paid: 1, due_soon: 2, outstanding: 3, nothing: 4, paid: 5 }

/** "1 Dec" */
function dayMonth(day: string): string {
  const d = validDay(day.slice(0, 10))
  return d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "UTC" }) : ""
}

function typeOf(i: InvoiceView): string {
  return i.kind === "deposit" ? "Deposit" : i.kind === "balance" ? "Balance" : "Invoice"
}

function statusOf(i: InvoiceView): string {
  switch (i.state) {
    case "paid":
      return `Paid${i.paidAt ? ` ${dayMonth(i.paidAt)}` : ""}`
    case "overdue":
      return "Overdue"
    case "due_soon":
      return "Due soon"
    case "says_paid":
      return "Check: customer says paid"
    case "nothing":
      return "Nothing owing"
    default:
      return "Outstanding"
  }
}

/** Where the invoice came from, and how it was found paid. */
function sourceOf(i: InvoiceView): string[] {
  const from = i.source === "georgia" ? "Georgia's app" : i.source === "scan" ? "hello@ invoice" : i.source === "manual" ? "Added by hand" : i.source
  const lines = [from]
  if (i.status === "paid" && i.paidHow && i.paidHow !== from) {
    lines.push(/xero|inbox|bank|georgia|app/i.test(i.paidHow) ? i.paidHow : `Marked paid by ${i.paidHow}`)
  }
  return lines
}

export default async function InvoicesPage() {
  const me = await whoAmI()
  if (!me?.manager) {
    return (
      <FnPage title="Invoices" back={FN_PATH} backLabel="Functions" narrow>
        <div className="fx-card">Managers only. Ask a manager, supervisor or owner to open this page.</div>
      </FnPage>
    )
  }
  const p = await getInvoicesPage()
  const today = p.today
  const since = addDays(today, -30)
  const overdue = p.invoices.filter((i) => i.state === "overdue").length
  const dueSoon = p.invoices.filter((i) => i.state === "due_soon").length
  const paid30 = p.invoices.filter((i) => i.status === "paid" && i.paidAt && i.paidAt.slice(0, 10) >= since).length

  const nothing = p.invoices.filter((i) => i.state === "nothing").sort((a, b) => a.functionDate.localeCompare(b.functionDate))
  const owing = p.invoices.filter((i) => i.state !== "paid" && i.state !== "nothing").sort((a, b) => ORDER[a.state] - ORDER[b.state] || (a.due || "9999").localeCompare(b.due || "9999"))
  const paid = p.invoices.filter((i) => i.state === "paid").sort((a, b) => (b.paidAt || "").localeCompare(a.paidAt || "") || a.functionDate.localeCompare(b.functionDate))
  const noInvoice = [...p.noInvoice].sort((a, b) => a.date.localeCompare(b.date))

  const fnCell = (id: string, name: string, date: string) => (
    <Link href={`${FN_PATH}/${id}`} style={{ textDecoration: "none", fontWeight: 700 }}>
      {name || "Function"}
      {date ? ` · ${dayMonth(date)}` : ""}
    </Link>
  )

  const row = (i: InvoiceView) => (
    <tr key={i.id} className={i.state === "paid" ? "fi-paid" : undefined}>
      <td>{fnCell(i.functionId, i.functionName, i.functionDate)}</td>
      <td>
        {typeOf(i)}
        {i.label && i.label.toLowerCase() !== typeOf(i).toLowerCase() ? <div className="fx-small fx-mute">{i.label}</div> : null}
      </td>
      <td className="fi-num">{i.number || <span className="fx-mute">No number</span>}</td>
      <td className="fi-num">{i.amount > 0 || i.state === "nothing" ? money(i.amount) : <span className="fx-mute">Not known</span>}</td>
      <td className="fi-num">{i.paidAmount > 0 ? money(i.paidAmount) : ""}</td>
      <td className="fi-num">{dayMonth(i.due) || <span className="fx-mute">Not set</span>}</td>
      <td>
        <span className={`fi-st ${i.state}`}>{statusOf(i)}</span>
      </td>
      <td className="fx-small">
        {sourceOf(i).map((s, n) => (
          <div key={n}>{s}</div>
        ))}
      </td>
      <td>
        {i.hasPdf ? (
          <a href={`${FN_PATH}/invoice/${i.number}`} target="_blank" rel="noreferrer">
            PDF
          </a>
        ) : null}
      </td>
      <td>
        {i.state !== "nothing" && <PaidToggle functionId={i.functionId} invoiceId={i.id} paid={i.status === "paid"} label={i.number || `the ${typeOf(i).toLowerCase()} for ${i.functionName || "this function"}`} />}
      </td>
    </tr>
  )

  return (
    <FnPage
      title="Invoices"
      sub="Matched by booking reference (TARTE-YYYY-NNNNN). Invoices from hello@ and Georgia's app, payments from the Xero bank feed the inbox reads. Managers only."
      back={FN_PATH}
      backLabel="Functions"
    >
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="fi-tiles">
        <div className="fi-tile">
          <b style={{ color: overdue ? "#B45309" : undefined }}>{overdue}</b>
          <span>Overdue</span>
        </div>
        <div className="fi-tile">
          <b>{dueSoon}</b>
          <span>Due in 7 days</span>
        </div>
        <div className="fi-tile">
          <b style={{ color: noInvoice.length ? "#B45309" : undefined }}>{noInvoice.length}</b>
          <span>Confirmed, no invoice</span>
        </div>
        <div className="fi-tile">
          <b style={{ color: "#3D5A2A" }}>{paid30}</b>
          <span>Paid in the last 30 days</span>
        </div>
      </div>

      <div className="fx-card fx-scroll" style={{ padding: "6px 14px" }}>
        {owing.length + nothing.length + paid.length + noInvoice.length === 0 ? (
          <p className="fx-mute">No function invoices yet.</p>
        ) : (
          <table className="fx-table fi-table">
            <thead>
              <tr>
                <th>Function</th>
                <th>Type</th>
                <th>Number</th>
                <th>Amount</th>
                <th>Paid</th>
                <th>Due</th>
                <th>Status</th>
                <th>Source</th>
                <th>
                  <span className="sr-only">PDF</span>
                </th>
                <th>
                  <span className="sr-only">Change</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {owing.map(row)}
              {noInvoice.map((f) => (
                <tr key={`none:${f.id}`}>
                  <td>{fnCell(f.id, f.name, f.date)}</td>
                  <td>None yet</td>
                  <td />
                  <td />
                  <td />
                  <td />
                  <td>
                    <span className="fi-st none">No invoice sent</span>
                  </td>
                  <td className="fx-small fx-mute">Confirmed</td>
                  <td />
                  <td />
                </tr>
              ))}
              {nothing.map(row)}
              {paid.map(row)}
            </tbody>
          </table>
        )}
      </div>
      <p style={{ margin: 0, fontSize: 11, color: "#fff" }}>
        Functions from {dayMonth(addDays(today, -45))} on. Marking an invoice paid or unpaid records your name on the function.
      </p>
    </FnPage>
  )
}
