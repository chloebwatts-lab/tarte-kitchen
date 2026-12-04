/**
 * The plain-text order email a submitted purchase order freezes as its
 * snapshot (subject + body). Pure, shared by the admin submit
 * (actions/orders.ts submitOrder) and the department order sheet
 * (actions/dept-orders.ts), so both send the same words.
 */

export interface OrderForEmail {
  venue: string
  orderDate: Date
  expectedDate: Date | null
  subtotal: { toString(): string } | number
  supplier: { name: string }
  lines: Array<{
    quantity: { toString(): string } | number
    unit: string
    description: string | null
    ingredient: { name: string; supplierProductCode: string | null } | null
  }>
}

export function orderEmailSnapshot(order: OrderForEmail): { subject: string; body: string } {
  const subject = `Order: ${order.supplier.name}: ${order.orderDate.toISOString().split("T")[0]}`
  const bodyLines = [
    `Hi ${order.supplier.name},`,
    ``,
    `Please deliver the below to Tarte (${order.venue.replace(/_/g, " ")}):`,
    ``,
    ...order.lines.map((l) => {
      const code = l.ingredient?.supplierProductCode ? ` [${l.ingredient.supplierProductCode}]` : ""
      const label = l.ingredient?.name ?? l.description ?? "(unlinked item)"
      return `  ${Number(l.quantity)} ${l.unit} × ${label}${code}`
    }),
    ``,
    `Total (ex GST): $${Number(order.subtotal).toFixed(2)}`,
    order.expectedDate ? `Required by: ${order.expectedDate.toISOString().split("T")[0]}` : "",
    ``,
    `Thanks,`,
    `Tarte`,
  ].filter(Boolean)
  return { subject, body: bodyLines.join("\n") }
}
