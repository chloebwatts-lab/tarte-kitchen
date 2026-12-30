import { test } from "node:test"
import assert from "node:assert/strict"
import type { RawCalendarEvent } from "@/lib/functions/calendar"
import {
  buildFeed,
  cakeItems,
  calendarEntries,
  clockText,
  functionsFromInvoices,
  nameWords,
  startMinutesOf,
  validDay,
  type CakeRowIn,
  type FeedItem,
  type InvoiceRowIn,
} from "./merge"

// The hello@ calendar and tarte-inbox invoices as they stood on Sat 28 Nov
// 2026 (titles and booking details as written by the team; no contact details).
const RANGE = { from: "2026-11-28", to: "2026-12-12" }

let nextId = 1
function inv(
  invoiceNumber: string,
  threadId: string,
  ed: Record<string, unknown>,
  opts: { kind?: string; amount?: number; bookingState?: string | null; id?: number } = {}
): InvoiceRowIn {
  return {
    id: opts.id ?? (Number(invoiceNumber.slice(-5)) || nextId++),
    invoiceNumber,
    kind: opts.kind ?? "standard",
    threadId,
    customerName: (ed.customer_name as string) ?? null,
    amount: opts.amount ?? 0,
    editable: { customer_confirmed: true, booking_type: "private_hire", ...ed },
    bookingState: opts.bookingState ?? null,
  }
}

const INVOICES: InvoiceRowIn[] = [
  inv("TARTE-2026-00078", "t-liz", { event_date: "2026-11-28", customer_name: "Liz Webber", guests: 12, venue_space: "The Hideout", time_label: "12:00pm - 2:00pm", package_name: "Family Style Lunch in The Hideout", per_person_price: 89 }, { amount: 1707, bookingState: "enquiry_received" }),
  inv("TARTE-2026-00043", "t-ashlee", { event_date: "2026-11-29", customer_name: "Ashlee Price", guests: 16, venue_space: "The Hideout", time_label: "11:00am - 2:00pm", package_name: "Family style Lunch", dietaries: "TBC", amount_paid: 1424, per_person_price: 89 }, { amount: 1424 }),
  inv("TARTE-2026-00044", "t-ashlee", { event_date: "2026-11-29", customer_name: "Ashlee Price", guests: 16, venue_space: "The Hideout", time_label: "11:00am - 2:00pm", package_name: "Family style Lunch", amount_paid: 1424 }, { kind: "balance", amount: 1424 }),
  inv("TARTE-2026-00072", "t-gemma", { event_date: "2026-12-02", customer_name: "Gemma", guests: 19, venue_space: "The Hideout", time_label: "12:00pm - 3:00pm", package_name: "Set Menu Lunch in The Hideout", dietaries: "1x gluten and lactose free", per_person_price: 89 }, { amount: 1691, bookingState: "enquiry_received" }),
  inv("TARTE-2026-00081", "t-nadeen", { event_date: "2026-12-04", customer_name: "Nadeen Stammer", guests: 20, venue_space: "The Hideout", time_label: "11:30am", package_name: "Family Style Lunch in The Hideout", per_person_price: 89 }, { amount: 1780, bookingState: "enquiry_received" }),
  inv("TARTE-2026-00061", "t-josh", { event_date: "2026-12-05", customer_name: "Josh Walker", guests: 17, venue_space: null, time_label: "1:30pm", package_name: "Set Lunch", booking_type: "table_booking", dietaries: "1x vegan", per_person_price: 65 }, { amount: 1105, bookingState: "deposit_paid" }),
  inv("TARTE-2026-00080", "t-josh", { event_date: "2026-12-05", customer_name: "Josh Walker", guests: 17, time_label: "1:30pm", package_name: "Set Lunch", booking_type: "table_booking" }, { kind: "balance", amount: 1105, bookingState: "deposit_paid" }),
  inv("TARTE-2026-00068", "t-jasmine", { event_date: "2026-12-05", customer_name: "Jasmine Green", guests: 20, venue_space: "The Hideout", time_label: "11:00am", package_name: "Private High Tea in The Hideout", amount_paid: 890, per_person_price: 89 }, { amount: 1780, bookingState: "deposit_paid" }),
  inv("TARTE-2026-00069", "t-jasmine", { event_date: "2026-12-05", customer_name: "Jasmine Green", guests: 20, venue_space: "The Hideout", time_label: "11:00am", package_name: "Private High Tea in The Hideout", amount_paid: 890 }, { kind: "balance", amount: 1780, bookingState: "deposit_paid" }),
  inv("TARTE-2026-00033", "t-hannah", { event_date: "2026-12-06", customer_name: "Hannah Peddie", guests: 21, venue_space: "Tea Garden", time_label: null, package_name: "Private High Tea in Tea Garden", amount_paid: 500, per_person_price: 89 }, { amount: 1869, bookingState: "paid" }),
  inv("TARTE-2026-00037", "t-hannah", { event_date: "2026-12-06", customer_name: "Hannah Peddie", guests: 21, venue_space: "Tea Garden", package_name: "Private High Tea in Tea Garden", amount_paid: 500 }, { kind: "balance", amount: 1869, bookingState: "paid" }),
  inv("TARTE-2026-00051", "t-chloe", { event_date: "2026-12-06", customer_name: "Chloe L", guests: 40, venue_space: "Tea Garden", time_label: "3:00pm onwards", package_name: "Full Tea Garden Venue Hire \u2013 Standard High Tea", per_person_price: 55 }, { amount: 3399, bookingState: "deposit_paid" }),
  inv("TARTE-2026-00084", "t-chloe", { event_date: "2026-12-06", customer_name: "Chloe L", guests: 40, venue_space: "Tea Garden", time_label: "3:00pm onwards" }, { kind: "balance", amount: 3399, bookingState: "deposit_paid" }),
  inv("TARTE-2026-00071", "t-felicity", { event_date: "2026-12-06", customer_name: "Felicity Robinson", guests: 16, venue_space: "The Hideout", time_label: "12:00pm (arrival from 11:30am)", package_name: "Hideout Family Lunch", per_person_price: 89 }, { amount: 1536, bookingState: "deposit_paid" }),
  inv("TARTE-2026-00079", "t-felicity", { event_date: "2026-12-06", customer_name: "Felicity Robinson", guests: 16, venue_space: "The Hideout", time_label: "12:00pm (arrival from 11:30am)" }, { kind: "balance", amount: 1536, bookingState: "deposit_paid" }),
  // Not confirmed by the customer: never a booking.
  inv("TARTE-2026-00031", "t-fiona", { event_date: "2026-12-08", customer_name: "Fiona Green", customer_confirmed: false, venue_space: "The Hideout" }, { amount: 1513 }),
  // Outside the range.
  inv("TARTE-2026-00075", "t-shahena", { event_date: "2026-12-18", customer_name: "Shahena Stanford", venue_space: "The Hideout" }, { amount: 1068 }),
]

const allDay = (id: string, day: string, summary: string, description?: string): RawCalendarEvent => ({
  id,
  status: "confirmed",
  summary,
  description,
  eventType: "default",
  organizer: { email: "hello@tarte.com.au", self: true },
  start: { date: day },
  end: { date: day },
})
const timed = (id: string, start: string, end: string, summary: string, extra: Partial<RawCalendarEvent> = {}): RawCalendarEvent => ({
  id,
  status: "confirmed",
  summary,
  eventType: "default",
  organizer: { email: "hello@tarte.com.au", self: true },
  start: { dateTime: start },
  end: { dateTime: end },
  ...extra,
})

const CALENDAR: RawCalendarEvent[] = [
  timed("ev-ashlee", "2026-11-29T11:00:00+10:00", "2026-11-29T14:00:00+10:00", "Ashlee Price Hideout Family lunch function ", { description: "deposit invoice sent" }),
  allDay("ev-emma", "2026-12-02", "EMMA EVOKE FUNCTION - deposit sent"),
  allDay("ev-megan", "2026-12-03", "Hideout Save Date Megan Bardsley"),
  allDay("ev-nadeen", "2026-12-04", "Nadeen hideout lunch"),
  allDay("ev-jasmine", "2026-12-05", "Hideout High Tea Jasmine Green deposit sent "),
  timed("ev-gmail", "2026-12-05T10:00:00+10:00", "2026-12-05T11:00:00+10:00", "Reservation at Tarte Beach House, Currumbin", { eventType: "fromGmail" }),
  allDay("ev-felicity", "2026-12-06", "Felicity hideout lunch 80th birthday "),
  timed("ev-hannah", "2026-12-06T11:00:00+10:00", "2026-12-06T14:00:00+10:00", " DEPOSIT INVOICE paid HANNAH PEDDIE PRIVATE TG HIGH TEA "),
  timed("ev-chloe", "2026-12-06T13:00:00+10:00", "2026-12-06T14:00:00+10:00", "Chloe L TBC 40pax 2-5pm baby shower "),
  timed("ev-paddle", "2026-12-16T09:10:00+10:00", "2026-12-16T10:10:00+10:00", "Kendall Grealy: Paddleboard Hire (Tarte Paddle Hire)"),
]

const feed = () => buildFeed({ range: RANGE, invoices: INVOICES, calendar: CALENDAR, cakes: [] })
const byId = (items: FeedItem[], id: string) => {
  const it = items.find((i) => i.id === id)
  assert.ok(it, `missing ${id}`)
  return it
}

test("28 Nov: Liz Webber's paid function has no calendar entry", () => {
  const liz = byId(feed(), "fn:TARTE-2026-00078")
  assert.equal(liz.title, "Liz Webber, Family Style Lunch in The Hideout")
  assert.equal(liz.date, "2026-11-28")
  assert.equal(liz.venue, "BEACH_HOUSE")
  assert.equal(liz.space, "The Hideout")
  assert.equal(liz.time, "12:00pm - 2:00pm")
  assert.equal(liz.startMinutes, 720)
  assert.equal(liz.guests, 12)
  assert.equal(liz.onCalendar, false)
  // amount_paid never typed in (the deposit went straight to Xero): neutral, never "unpaid".
  assert.equal(liz.status, "booked")
  assert.equal(liz.source, "invoice")
})

test("one item per thread: the standard invoice, never the balance one", () => {
  const items = feed()
  assert.ok(byId(items, "fn:TARTE-2026-00043"))
  assert.equal(items.find((i) => i.id === "fn:TARTE-2026-00044"), undefined)
  assert.equal(items.filter((i) => i.title.startsWith("Ashlee Price")).length, 1)
  const ashlee = byId(items, "fn:TARTE-2026-00043")
  assert.equal(ashlee.status, "paid")
  assert.equal(ashlee.onCalendar, true)
  assert.equal(ashlee.title, "Ashlee Price, Family style Lunch in The Hideout")
  assert.equal(ashlee.notes, "Dietaries: TBC")
  // The calendar entry it matched is not repeated.
  assert.equal(items.find((i) => i.id === "cal:ev-ashlee"), undefined)
})

test("2 Dec: Gemma's invoice is the only one that day and 'EMMA EVOKE FUNCTION' the only entry: same function", () => {
  const items = feed()
  const gemma = byId(items, "fn:TARTE-2026-00072")
  assert.equal(gemma.onCalendar, true)
  assert.equal(items.find((i) => i.id === "cal:ev-emma"), undefined)
  assert.equal(gemma.notes, "Dietaries: 1x gluten and lactose free")
})

test("3 Dec: a calendar-only save the date hold comes through as tbc", () => {
  const megan = byId(feed(), "cal:ev-megan")
  assert.equal(megan.kind, "function")
  assert.equal(megan.source, "calendar")
  assert.equal(megan.status, "tbc")
  assert.equal(megan.space, "The Hideout")
  assert.equal(megan.time, null)
  assert.equal(megan.startMinutes, null)
  assert.equal(megan.onCalendar, true)
})

test("4 Dec: Nadeen matched by first name", () => {
  const nadeen = byId(feed(), "fn:TARTE-2026-00081")
  assert.equal(nadeen.onCalendar, true)
  assert.equal(nadeen.startMinutes, 690)
})

test("5 Dec: Jasmine Green on the calendar, Josh Walker's table booking not", () => {
  const items = feed()
  const jasmine = byId(items, "fn:TARTE-2026-00068")
  assert.equal(jasmine.onCalendar, true)
  assert.equal(jasmine.status, "deposit_paid")
  const josh = byId(items, "fn:TARTE-2026-00061")
  assert.equal(josh.onCalendar, false)
  assert.equal(josh.title, "Josh Walker, Set Lunch")
  assert.equal(josh.guests, 17)
  assert.equal(josh.time, "1:30pm")
  assert.equal(josh.startMinutes, 810)
  assert.equal(josh.space, null)
  assert.equal(josh.venue, "BEACH_HOUSE")
  // The booking says the deposit landed although amount_paid is blank.
  assert.equal(josh.status, "deposit_paid")
  // Gmail's own "Reservation at" card is not a function.
  assert.equal(items.filter((i) => i.date === "2026-12-05").length, 2)
})

test("6 Dec: Felicity, Hannah Peddie and Chloe L all on the calendar; Tea Garden venue", () => {
  const items = feed()
  for (const id of ["fn:TARTE-2026-00071", "fn:TARTE-2026-00033", "fn:TARTE-2026-00051"]) assert.equal(byId(items, id).onCalendar, true, id)
  assert.equal(items.filter((i) => i.date === "2026-12-06").length, 3)
  const hannah = byId(items, "fn:TARTE-2026-00033")
  assert.equal(hannah.venue, "TEA_GARDEN")
  assert.equal(hannah.status, "deposit_paid")
  // No time on the invoice: the calendar's time fills it.
  assert.equal(hannah.time, "11:00am - 2:00pm")
  assert.equal(hannah.startMinutes, 660)
  const chloe = byId(items, "fn:TARTE-2026-00051")
  assert.equal(chloe.venue, "TEA_GARDEN")
  assert.equal(chloe.time, "3:00pm onwards")
  // Long dashes in the package name read as a comma (house rule: none on screen).
  assert.equal(chloe.title, "Chloe L, Full Tea Garden Venue Hire, Standard High Tea")
  assert.equal(chloe.startMinutes, 900)
})

test("unconfirmed, out of range and paddle hire never show; sorted by day then time", () => {
  const items = feed()
  assert.equal(items.find((i) => i.title.startsWith("Fiona")), undefined)
  assert.equal(items.find((i) => i.title.startsWith("Shahena")), undefined)
  assert.equal(items.find((i) => /paddle/i.test(i.title)), undefined)
  assert.deepEqual(
    items.map((i) => i.id),
    [
      "fn:TARTE-2026-00078",
      "fn:TARTE-2026-00043",
      "fn:TARTE-2026-00072",
      "cal:ev-megan",
      "fn:TARTE-2026-00081",
      "fn:TARTE-2026-00068",
      "fn:TARTE-2026-00061",
      "fn:TARTE-2026-00033",
      "fn:TARTE-2026-00071",
      "fn:TARTE-2026-00051",
    ]
  )
})

test("a cancelled booking (Tarte / Cancel Function label) is skipped", () => {
  const rows = [inv("TARTE-2026-00090", "t-x", { event_date: "2026-12-01", customer_name: "Sam Example", venue_space: "The Hideout" }, { amount: 900, bookingState: "cancelled" })]
  assert.equal(functionsFromInvoices(rows, RANGE).length, 0)
})

test("a thread with only a balance invoice still shows, under that number", () => {
  const rows = [inv("TARTE-2026-00091", "t-y", { event_date: "2026-12-01", customer_name: "Sam Example" }, { kind: "balance", amount: 900 })]
  const [f] = functionsFromInvoices(rows, RANGE)
  assert.equal(f.item.id, "fn:TARTE-2026-00091")
  assert.equal(f.item.title, "Sam Example, Function")
})

test("a save-the-date paid in full is only the deposit", () => {
  const rows = [inv("TARTE-2026-00045", "t-alice", { event_date: "2026-12-01", customer_name: "Alice Example", flat_deposit_amount: 500, guests: 28, amount_paid: 500, venue_space: "The Hideout" }, { amount: 500 })]
  assert.equal(functionsFromInvoices(rows, RANGE)[0].item.status, "deposit_paid")
})

test("the same customer on the same day in two threads is one function, the latest thread", () => {
  const rows = [
    inv("TARTE-2026-00035", "t-old", { event_date: "2026-12-01", customer_name: "Shannon Example", flat_deposit_amount: 500, amount_paid: 500 }, { amount: 500 }),
    inv("TARTE-2026-00073", "t-new", { event_date: "2026-12-01", customer_name: "Shannon Example", guests: 30, per_person_price: 89, venue_space: "The Hideout" }, { amount: 2670 }),
  ]
  const fs = functionsFromInvoices(rows, RANGE)
  assert.equal(fs.length, 1)
  assert.equal(fs[0].item.id, "fn:TARTE-2026-00073")
  assert.equal(fs[0].item.status, "deposit_paid")
})

test("the one-each fallback never pairs with a TBC hold or a different space", () => {
  const rows = [inv("TARTE-2026-00092", "t-z", { event_date: "2026-12-03", customer_name: "Pat Example", venue_space: "Tea Garden" }, { amount: 900 })]
  const hold = buildFeed({ range: RANGE, invoices: rows, calendar: [allDay("h", "2026-12-03", "Hideout Save Date Megan Bardsley")], cakes: [] })
  assert.equal(byId(hold, "fn:TARTE-2026-00092").onCalendar, false)
  assert.ok(byId(hold, "cal:h"))
  const other = buildFeed({ range: RANGE, invoices: rows, calendar: [allDay("o", "2026-12-03", "Hideout lunch Smith 14pax")], cakes: [] })
  assert.equal(byId(other, "fn:TARTE-2026-00092").onCalendar, false)
  assert.equal(byId(other, "cal:o").guests, 14)
})

test("names match whole words only, 3+ letters", () => {
  assert.deepEqual(nameWords("Chloe L"), ["chloe"])
  assert.deepEqual(nameWords("Liz Webber"), ["liz", "webber"])
  const rows = [
    inv("TARTE-2026-00093", "t-a", { event_date: "2026-12-03", customer_name: "Ann Example" }, { amount: 900 }),
    inv("TARTE-2026-00094", "t-b", { event_date: "2026-12-03", customer_name: "Bo Other" }, { amount: 900 }),
  ]
  const items = buildFeed({ range: RANGE, invoices: rows, calendar: [allDay("a", "2026-12-03", "Anniversary lunch Hideout")], cakes: [] })
  assert.equal(byId(items, "fn:TARTE-2026-00093").onCalendar, false)
  assert.ok(byId(items, "cal:a"))
})

test("calendar not readable: onCalendar unknown (null), invoices still listed", () => {
  const items = buildFeed({ range: RANGE, invoices: INVOICES, calendar: null, cakes: [] })
  const liz = byId(items, "fn:TARTE-2026-00078")
  assert.equal(liz.onCalendar, null)
  assert.equal(items.filter((i) => i.source === "calendar").length, 0)
})

test("calendar statuses: TBC, enquiry, deposit paid, booked", () => {
  const cs = calendarEntries(
    [
      allDay("1", "2026-12-01", "TBC - Pennie hideout 20pax"),
      allDay("2", "2026-12-01", "ENQUIRY - Tea Garden high tea"),
      allDay("3", "2026-12-01", "Smith TG high tea", "deposit receievd and balance sent"),
      allDay("4", "2026-12-01", "Jones hideout lunch - deposit sent"),
      allDay("5", "2026-12-01", "CANCELLED Brown hideout"),
    ],
    RANGE
  )
  assert.deepEqual(cs.map((c) => [c.item.id, c.item.status]), [
    ["cal:1", "tbc"],
    ["cal:2", "tbc"],
    ["cal:3", "deposit_paid"],
    ["cal:4", "booked"],
  ])
  assert.equal(cs[0].item.title, "Pennie hideout 20pax")
  assert.equal(cs[0].item.guests, 20)
  assert.equal(cs[1].item.venue, "TEA_GARDEN")
  assert.equal(cs[2].item.notes, "deposit receievd and balance sent")
})

const cake = (over: Partial<CakeRowIn>): CakeRowIn => ({
  id: "c1",
  venue: "BEACH_HOUSE",
  pickupDate: "2026-11-29",
  pickupTime: "13:00",
  customerName: "Tara Example",
  product: "Tarte Signature Celebration Cake",
  quantity: 1,
  details: "Raspberries / 6 Inch / Dulce De Leche",
  message: null,
  dietary: null,
  status: "NEW",
  ...over,
})

test("cakes: pickups still to happen, with notes, status and time", () => {
  const items = cakeItems(
    [
      cake({}),
      cake({ id: "c2", venue: "BURLEIGH", pickupTime: "07:30", quantity: 6, product: "Plain Croissant", details: "Baked", message: "Happy 40th", dietary: "Nut free", status: "SEEN" }),
      cake({ id: "c3", status: "COLLECTED" }),
      cake({ id: "c4", status: "CANCELLED" }),
      cake({ id: "c5", pickupDate: null }),
      cake({ id: "c6", pickupDate: "2026-12-24" }),
      cake({ id: "c7", venue: "BOTH", status: "READY", pickupTime: null }),
    ],
    RANGE
  )
  assert.deepEqual(items.map((i) => i.id), ["cake:c1", "cake:c2", "cake:c7"])
  const [a, b, c] = items
  assert.equal(a.title, "Cake pickup: Tara Example, 1x Tarte Signature Celebration Cake")
  assert.equal(a.time, "1:00pm")
  assert.equal(a.startMinutes, 780)
  assert.equal(a.status, "new")
  assert.equal(a.kind, "cake")
  assert.equal(a.source, "cake_order")
  assert.equal(a.onCalendar, null)
  assert.equal(a.notes, "Raspberries / 6 Inch / Dulce De Leche")
  assert.equal(b.venue, "BURLEIGH")
  assert.equal(b.title, "Cake pickup: Tara Example, 6x Plain Croissant")
  assert.equal(b.notes, 'Baked. On the cake: "Happy 40th". Dietary: Nut free')
  assert.equal(b.status, "seen")
  assert.equal(c.venue, "BURLEIGH")
  assert.equal(c.status, "ready")
  assert.equal(c.time, null)
})

test("cakes and functions share one list: day, then time, no-time first", () => {
  const items = buildFeed({
    range: RANGE,
    invoices: INVOICES,
    calendar: CALENDAR,
    cakes: [cake({ id: "late", pickupDate: "2026-11-28", pickupTime: "14:00" }), cake({ id: "early", pickupDate: "2026-11-28", pickupTime: "08:00" })],
  })
  assert.deepEqual(items.slice(0, 3).map((i) => i.id), ["cake:early", "fn:TARTE-2026-00078", "cake:late"])
})

test("times and days", () => {
  assert.equal(startMinutesOf("12:00pm - 2:00pm"), 720)
  assert.equal(startMinutesOf("12:00pm (arrival from 11:30am)"), 720)
  assert.equal(startMinutesOf("3pm onwards"), 900)
  assert.equal(startMinutesOf("12am"), 0)
  assert.equal(startMinutesOf("13:00"), 780)
  assert.equal(startMinutesOf("lunch"), null)
  assert.equal(startMinutesOf(null), null)
  assert.equal(clockText(810), "1:30pm")
  assert.equal(clockText(0), "12:00am")
  assert.equal(validDay("2026-02-30"), null)
  assert.equal(validDay("2026-12-24"), "2026-12-24")
})

test("best name match wins: Emma Jones takes her own entry, not Emma W's", () => {
  const rows = [inv("TARTE-2026-00095", "t-ej", { event_date: "2026-12-03", customer_name: "Emma Jones", venue_space: "Tea Garden" }, { amount: 900 })]
  const items = buildFeed({
    range: RANGE,
    invoices: rows,
    calendar: [allDay("w", "2026-12-03", "Emma W TG high tea deposit paid"), allDay("j", "2026-12-03", "Emma Jones TG high tea")],
    cakes: [],
  })
  assert.equal(byId(items, "fn:TARTE-2026-00095").onCalendar, true)
  assert.ok(byId(items, "cal:w"))
  assert.equal(items.find((i) => i.id === "cal:j"), undefined)
})

test("one each on a day but nothing ties them: both stay, the invoice says not on the calendar", () => {
  const liz = INVOICES.filter((r) => r.threadId === "t-liz")
  const items = buildFeed({ range: RANGE, invoices: liz, calendar: [allDay("s", "2026-11-28", "Smith hideout lunch 14pax")], cakes: [] })
  assert.equal(byId(items, "fn:TARTE-2026-00078").onCalendar, false)
  assert.equal(byId(items, "fn:TARTE-2026-00078").guests, 12)
  assert.equal(byId(items, "cal:s").guests, 14)
  // Same numbers tie them when the name does not.
  const same = buildFeed({ range: RANGE, invoices: liz, calendar: [allDay("x", "2026-11-28", "Hideout lunch 12pax")], cakes: [] })
  assert.equal(byId(same, "fn:TARTE-2026-00078").onCalendar, true)
  assert.equal(same.length, 1)
})

test("a range typed without am/pm on the first hour", () => {
  assert.equal(startMinutesOf("11-2pm"), 660)
  assert.equal(startMinutesOf("2-5pm"), 840)
  assert.equal(startMinutesOf("12-3pm"), 720)
  assert.equal(startMinutesOf("11-12pm"), 660)
  assert.equal(startMinutesOf("9 to 11am"), 540)
  assert.equal(startMinutesOf("12:00pm - 2:00pm"), 720)
})

test("an entry quoting the invoice number is that function, whatever the title says", () => {
  const liz = INVOICES.filter((r) => r.threadId === "t-liz")
  const items = buildFeed({
    range: RANGE,
    invoices: liz,
    calendar: [
      allDay("other", "2026-11-28", "Webber family TBC"),
      timed("guard", "2026-11-28T12:00:00+10:00", "2026-11-28T14:00:00+10:00", "BOOKED Hideout lunch 12pax", { description: "Invoice: TARTE-2026-00078 Guests: 12" }),
    ],
    cakes: [],
  })
  assert.equal(byId(items, "fn:TARTE-2026-00078").onCalendar, true)
  assert.equal(items.find((i) => i.id === "cal:guard"), undefined)
  assert.equal(byId(items, "cal:other").status, "tbc")
})

test("a first name alone never claims an entry in another space or with other numbers", () => {
  const rows = [inv("TARTE-2026-00096", "t-ej2", { event_date: "2026-12-03", customer_name: "Emma Jones", venue_space: "The Hideout", guests: 12 }, { amount: 900 })]
  const items = buildFeed({ range: RANGE, invoices: rows, calendar: [allDay("w2", "2026-12-03", "Emma W TG high tea 20pax deposit paid")], cakes: [] })
  assert.equal(byId(items, "fn:TARTE-2026-00096").onCalendar, false)
  assert.equal(byId(items, "fn:TARTE-2026-00096").guests, 12)
  assert.equal(byId(items, "cal:w2").guests, 20)
})

test("pastry orders join the feed as cake items and replace the same website cake order", () => {
  const cake = (id: string, orderRef: string | null) => ({ id, orderRef, venue: "BEACH_HOUSE", pickupDate: "2026-11-29", pickupTime: "13:00", customerName: "Pat Placeholder", product: "Tarte Signature Celebration Cake", quantity: 1, details: null, message: null, dietary: null, status: "NEW" })
  const items = buildFeed({
    range: { from: "2026-11-28", to: "2026-12-12" },
    invoices: [],
    calendar: [],
    cakes: [cake("c1", "90032"), cake("c2", null)],
    pastry: [{ id: "pastry:90032:2026-11-29", venue: "BEACH_HOUSE", date: "2026-11-29", time: "13:00", title: "Pat Placeholder, 1x Celebration cake 6in", notes: null, flagged: false }],
    pastryOrderNumbers: ["90032"],
  })
  assert.deepEqual(items.map((i) => i.id).sort(), ["cake:c2", "pastry:90032:2026-11-29"])
  const p = items.find((i) => i.id.startsWith("pastry:"))!
  assert.equal(p.kind, "cake")
  assert.equal(p.source, "pastry_order")
  assert.equal(p.time, "1:00pm")
  assert.equal(p.title, "Cake pickup: Pat Placeholder, 1x Celebration cake 6in")
  // Without pastry orders the feed is exactly as before.
  assert.equal(buildFeed({ range: { from: "2026-11-28", to: "2026-12-12" }, invoices: [], calendar: [], cakes: [cake("c1", "90032")] }).length, 1)
})

// 28 Nov 2026, Chloe: "show them as tbc". An invoiced quote the customer has
// not said yes to comes through as tbc once the invoice was seen in hello@ Sent.
const JAN = { from: "2027-01-01", to: "2027-01-31" }
const fionaRow = (over: Partial<InvoiceRowIn> = {}, ed: Record<string, unknown> = {}): InvoiceRowIn => ({
  ...inv("TARTE-2026-00031", "19ff958308de94db", { event_date: "2027-01-06", customer_name: "Fiona Green", guests: 17, venue_space: "The Hideout", time_label: "12:00pm - 2:00pm", package_name: "Private Lunch in The Hideout", customer_confirmed: false, ...ed }, { amount: 1513 }),
  sentSeen: true,
  guardState: "live",
  ...over,
})
const guardTbc = allDay("tarteguard202600031", "2027-01-06", "TBC Fiona Green Hideout private lunch 17pax", "Invoice: TARTE-2026-00031\nGuests: 17\nAdded automatically because this booking was not on the calendar.")

test("invoiced, emailed, not confirmed: status tbc", () => {
  const items = buildFeed({ range: JAN, invoices: [fionaRow()], calendar: [], cakes: [] })
  assert.equal(items.length, 1)
  assert.equal(items[0].id, "fn:TARTE-2026-00031")
  assert.equal(items[0].status, "tbc")
  assert.equal(items[0].guests, 17)
})

test("not confirmed and the invoice was never seen in Sent: left out", () => {
  assert.equal(buildFeed({ range: JAN, invoices: [fionaRow({ sentSeen: false })], calendar: [], cakes: [] }).length, 0)
  assert.equal(buildFeed({ range: JAN, invoices: [fionaRow({ sentSeen: undefined })], calendar: [], cakes: [] }).length, 0)
})

test("a cancelled unconfirmed quote is never shown", () => {
  assert.equal(buildFeed({ range: JAN, invoices: [fionaRow({ bookingState: "cancelled" })], calendar: [], cakes: [] }).length, 0)
})

test("the guard's TBC calendar entry and its invoice are one item, not two", () => {
  const items = buildFeed({ range: JAN, invoices: [fionaRow()], calendar: [guardTbc], cakes: [] })
  assert.equal(items.length, 1)
  assert.equal(items[0].status, "tbc")
  assert.equal(items[0].onCalendar, true)
})

test("the guard's TBC entry pairs by invoice number even if the name is typed differently", () => {
  const odd = allDay("tarteguard202600031", "2027-01-06", "TBC Hideout lunch", "Invoice: TARTE-2026-00031")
  const items = buildFeed({ range: JAN, invoices: [fionaRow()], calendar: [odd], cakes: [] })
  assert.equal(items.length, 1)
})

test("once she confirms the same invoice is booked, then deposit paid", () => {
  const booked = buildFeed({ range: JAN, invoices: [fionaRow({}, { customer_confirmed: true })], calendar: [], cakes: [] })
  assert.equal(booked[0].status, "booked")
  const dep = buildFeed({ range: JAN, invoices: [fionaRow({}, { customer_confirmed: true, amount_paid: 500 })], calendar: [], cakes: [] })
  assert.equal(dep[0].status, "deposit_paid")
})

test("a team TBC entry for the same quote also pairs and stays tbc", () => {
  const team = allDay("team-fiona", "2027-01-06", "TBC Fiona Hideout")
  const items = buildFeed({ range: JAN, invoices: [fionaRow()], calendar: [team], cakes: [] })
  assert.equal(items.length, 1)
  assert.equal(items[0].status, "tbc")
})

test("a confirmed duplicate thread beats an unconfirmed one for the same customer and day", () => {
  const dup = { guardState: "live", ...inv("TARTE-2026-00099", "t-fiona-2", { event_date: "2027-01-06", customer_name: "Fiona Green", guests: 17, venue_space: "The Hideout" }, { amount: 1513, id: 99 }), sentSeen: true }
  const items = buildFeed({ range: JAN, invoices: [fionaRow(), dup], calendar: [], cakes: [] })
  assert.equal(items.length, 1)
  assert.equal(items[0].status, "booked")
})

test("a declined or aged-out quote (Fiona Green, declined 19 Aug 2026) is never tbc, whatever the guard cannot see", () => {
  for (const guardState of ["declined", "dropped", null, undefined]) {
    assert.equal(buildFeed({ range: JAN, invoices: [fionaRow({ guardState })], calendar: [], cakes: [] }).length, 0, String(guardState))
  }
  // a confirmed booking never needs the guard's say
  assert.equal(buildFeed({ range: JAN, invoices: [fionaRow({ guardState: null }, { customer_confirmed: true })], calendar: [], cakes: [] })[0].status, "booked")
})

// Shawna, 3 Dec 2026: Tarte Shifts counts booked functions in its roster
// sales forecast, so each invoice function carries its amount ex GST.
test("invoice functions carry the invoice amount ex GST; a save-the-date deposit, a calendar entry and a zero amount carry none", () => {
  const range = { from: "2026-12-01", to: "2026-12-31" }
  const fns = functionsFromInvoices([
    inv("TARTE-2026-00901", "t-a", { event_date: "2026-12-06", customer_name: "Test Hire", guests: 40, venue_space: "Tea Garden", per_person_price: 55 }, { amount: 3399 }),
    inv("TARTE-2026-00902", "t-a", { event_date: "2026-12-06", customer_name: "Test Hire", guests: 40, venue_space: "Tea Garden" }, { kind: "balance", amount: 3399 }),
    inv("TARTE-2026-00903", "t-b", { event_date: "2026-12-07", customer_name: "Test Deposit", venue_space: "The Hideout", flat_deposit_amount: 200 }, { amount: 200 }),
    inv("TARTE-2026-00904", "t-c", { event_date: "2026-12-08", customer_name: "Test Zero", venue_space: "The Hideout" }, { amount: 0 }),
  ], range)
  const by = (n: string) => fns.find((f) => f.item.id === `fn:${n}`)!.item
  assert.equal(by("TARTE-2026-00901").amountExGst, 3090)
  assert.equal("amountExGst" in by("TARTE-2026-00903"), false)
  assert.equal("amountExGst" in by("TARTE-2026-00904"), false)
})

test("same customer and day on two threads: the older thread's amount is kept when the latest is a save-the-date", () => {
  const fns = functionsFromInvoices([
    inv("TARTE-2026-00911", "t-old", { event_date: "2026-12-12", customer_name: "Test Twice", guests: 20, venue_space: "The Hideout", per_person_price: 89 }, { amount: 1780 }),
    inv("TARTE-2026-00912", "t-new", { event_date: "2026-12-12", customer_name: "Test Twice", venue_space: "The Hideout", flat_deposit_amount: 200 }, { amount: 200 }),
  ], { from: "2026-12-01", to: "2026-12-31" })
  assert.equal(fns.length, 1)
  assert.equal(fns[0].item.amountExGst, 1618.18)
})

test("cancelled in Functions: the booking and its calendar entry come off; hidden, moved to a new day or on again stays", () => {
  const row = fionaRow({}, { customer_confirmed: true })
  const base = { range: JAN, invoices: [row], calendar: [guardTbc], cakes: [] }
  const day = String(row.editable?.event_date)
  assert.equal(buildFeed(base).length, 1)
  const off = [{ id: "f1", date: day, threads: [row.threadId], refs: [row.invoiceNumber], cancelledAt: "2026-12-20T09:00:00+10:00" }]
  assert.deepEqual(buildFeed({ ...base, off }), [])
  assert.equal(buildFeed({ ...base, off: [{ id: "f1", date: "2027-01-20", threads: [row.threadId], refs: [row.invoiceNumber], cancelledAt: "2026-12-20T09:00:00+10:00" }] }).length, 1)
  assert.equal(buildFeed({ ...base, off, liveThreads: new Set([row.threadId]) }).length, 1)
  assert.equal(buildFeed({ ...base, off: [{ id: "f1", date: day, threads: ["someone-else"], refs: [row.invoiceNumber], cancelledAt: "2026-12-20T09:00:00+10:00" }] }).length, 1)
})

test("cancelled in Functions: a hold made from the calendar has no thread, so its own entry comes off, on that day only, until the entry is changed", () => {
  const hold = { ...allDay("hold1", "2027-01-30", "TBC Save the date Jo Sample Hideout High Tea"), updated: "2026-12-19T00:00:00.000Z" }
  const base = { range: JAN, invoices: [], calendar: [hold], cakes: [] }
  assert.equal(buildFeed(base).length, 1)
  const off = { id: "fn_cal_hold1", date: "2027-01-30", threads: [], refs: [], cancelledAt: "2026-12-20T09:00:00+10:00" }
  assert.deepEqual(buildFeed({ ...base, off: [off] }), [])
  assert.equal(buildFeed({ ...base, off: [{ ...off, date: "2027-01-23" }] }).length, 1)
  assert.equal(buildFeed({ ...base, calendar: [{ ...hold, updated: "2026-12-21T00:00:00.000Z", summary: "DEPOSIT PAID Jo Sample Hideout High Tea" }], off: [off] }).length, 1, "changed after the cancel")
  assert.equal(buildFeed({ ...base, off: [{ ...off, cancelledAt: null }] }).length, 1, "no time to go by: it stays on")
})

test("cancelled in hello@ and invoiced again: the new invoice is on the feed", () => {
  const old = { ...fionaRow({}, { customer_confirmed: true }), cancelled: true, bookingState: "cancelled" }
  const again = { ...old, id: old.id + 1, invoiceNumber: "TARTE-2026-00933", cancelled: false }
  const feed = (invoices: InvoiceRowIn[]) => buildFeed({ range: JAN, invoices, calendar: [], cakes: [] }).map((i) => i.id)
  assert.deepEqual(feed([old]), [])
  assert.deepEqual(feed([old, again]), ["fn:TARTE-2026-00933"])
  // A balance invoice the inbox makes by itself is not a new booking.
  assert.deepEqual(feed([old, { ...again, kind: "balance" }]), [])
})

test("one customer, two booked functions the same day in two spaces: both on the feed; a quote beside a booking is still one", () => {
  const one = fionaRow({}, { customer_confirmed: true, venue_space: "The Hideout" })
  const two = (ed: Record<string, unknown>, more: Partial<InvoiceRowIn> = {}) => buildFeed({ range: JAN, invoices: [one, { ...one, ...more, id: one.id + 1, invoiceNumber: "TARTE-2026-00934", threadId: "t-two", editable: { ...one.editable, ...ed } }], calendar: [], cakes: [] }).length
  assert.equal(two({ venue_space: "Tea Garden" }), 2)
  assert.equal(two({}), 1)
  assert.equal(two({ venue_space: "Tea Garden", customer_confirmed: false }, { sentSeen: true, guardState: "live" }), 1)
})

test("the same customer on two threads, the later one cancelled in Functions and the earlier still on: stays", () => {
  const first = fionaRow({}, { customer_confirmed: true })
  const later = { ...first, id: first.id + 1, invoiceNumber: "TARTE-2026-00932", threadId: "t-later" }
  const day = String(first.editable?.event_date)
  const base = { range: JAN, invoices: [first, later], calendar: [], cakes: [] }
  assert.equal(buildFeed(base).length, 1)
  assert.equal(buildFeed({ ...base, off: [{ id: "f2", date: day, threads: ["t-later"], refs: ["TARTE-2026-00932"], cancelledAt: "2026-12-20T09:00:00+10:00" }], liveThreads: new Set([first.threadId]) }).length, 1)
})

test("cancelled in Functions: when in doubt it stays on", () => {
  const row = fionaRow({}, { customer_confirmed: true })
  const day = String(row.editable?.event_date)
  const off = { id: "f1", date: day, threads: [row.threadId], refs: [row.invoiceNumber], cancelledAt: "2026-12-20T09:00:00+10:00" }
  const feed = (invoices: InvoiceRowIn[], o: Partial<typeof off>[]) => buildFeed({ range: JAN, invoices, calendar: [], cakes: [], off: o.map((x) => ({ ...off, ...x })) }).length
  assert.equal(feed([row], [{}]), 0)
  assert.equal(feed([row], [{ date: "" }]), 1, "cancelled with no day")
  assert.equal(buildFeed({ range: JAN, invoices: [row], calendar: [], cakes: [], off: [{ ...off, cancelledAt: null }] }).length, 1, "cancelled before the time was kept")
  const again = { ...row, id: row.id + 5, invoiceNumber: "TARTE-2026-00941" }
  assert.equal(feed([row, again], [{}]), 1, "a deposit invoice newer than the cancel: booked again")
  assert.equal(feed([row, { ...again, kind: "balance" }], [{}]), 0, "the inbox makes balance invoices by itself")
  const second = { ...again, threadId: "t-second" }
  assert.equal(feed([row, second], [{}]), 1, "the same customer's other thread that day was not cancelled")
  assert.equal(feed([row, second], [{}, { id: "f2", threads: ["t-second"], refs: [second.invoiceNumber], cancelledAt: "2026-12-20T09:00:00+10:00" }]), 0)
})
