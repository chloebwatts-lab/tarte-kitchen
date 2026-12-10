import { test } from "node:test"
import assert from "node:assert/strict"
import { eventAccountCodes, eventSalesByDay, eventVenue, lineExGst, type SaleBooking, type XeroSale, type XeroRevenueAccount } from "./classify"

const CURRUMBIN_ACCOUNTS: XeroRevenueAccount[] = [
  { Code: "41000", Name: "Sales - Cafe" },
  { Code: "41500", Name: "Event Sales" },
  { Code: "44097", Name: "Sales - Online" },
  { Code: "41900", Name: "Uber Eats Sales" },
]

const sale = (over: Partial<XeroSale>): XeroSale => ({
  InvoiceID: over.InvoiceID ?? "inv-1",
  Status: over.Status ?? "AUTHORISED",
  Date: over.Date === undefined ? "2026-11-07" : over.Date,
  Reference: over.Reference ?? "",
  LineAmountTypes: over.LineAmountTypes ?? "Inclusive",
  LineItems: over.LineItems ?? [],
  ...(over.Bookings ? { Bookings: over.Bookings } : {}),
})

test("event account codes: names that say event or function, nothing else", () => {
  const codes = eventAccountCodes([...CURRUMBIN_ACCOUNTS, { Code: "41600", Name: "Functions" }, { Code: "41700", Name: "Eventual rebates" }])
  assert.deepEqual([...codes].sort(), ["41500", "41600"])
})

test("line ex GST: inclusive takes the tax off, exclusive and no-tax stand as they are", () => {
  assert.equal(lineExGst({ LineAmount: 1100, TaxAmount: 100 }, "Inclusive"), 1000)
  assert.equal(lineExGst({ LineAmount: 1000, TaxAmount: 100 }, "Exclusive"), 1000)
  assert.equal(lineExGst({ LineAmount: 250, TaxAmount: 0 }, "NoTax"), 250)
  assert.equal(lineExGst({ LineAmount: Number.NaN }, "Inclusive"), 0)
})

test("venue with no booking: Burleigh org is Burleigh; Currumbin reads tracking, then the line, then the reference", () => {
  assert.equal(eventVenue("Tarte Bakery", {}, { Description: "Tea Garden high tea" }), "BURLEIGH")
  assert.equal(eventVenue("Tarte Currumbin", {}, { Tracking: [{ Name: "Venue", Option: "Tea Garden" }], Description: "Private High Tea in The Hideout" }), "TEA_GARDEN")
  assert.equal(eventVenue("Tarte Currumbin", { Reference: "Tea Garden booking" }, { Description: "Private High Tea in The Hideout" }), "BEACH_HOUSE")
  assert.equal(eventVenue("Tarte Currumbin", {}, { Description: "High Tea - Tea Garden" }), "TEA_GARDEN")
  assert.equal(eventVenue("Tarte Currumbin", { Reference: "TARTE-2026-00412 Tea Garden" }, { Description: "Set brunch 20 pax" }), "TEA_GARDEN")
  assert.equal(eventVenue("Tarte Currumbin", {}, { Description: "Baby shower, 30 guests" }), "BEACH_HOUSE")
})

test("only event-account lines count: the daily Square invoice, Uber and cake lines never do", () => {
  const rows = eventSalesByDay("Tarte Currumbin", [
    sale({ InvoiceID: "amaka", Reference: "Square 7 Nov", LineItems: [{ AccountCode: "41000", LineAmount: 13200, TaxAmount: 1200 }] }),
    sale({ InvoiceID: "uber", LineItems: [{ AccountCode: "41900", LineAmount: 880, TaxAmount: 80 }] }),
    sale({
      InvoiceID: "evt",
      LineItems: [
        { AccountCode: "41500", Description: "Private High Tea in The Hideout", LineAmount: 2200, TaxAmount: 200 },
        { AccountCode: "44097", Description: "Croquembouche", LineAmount: 330, TaxAmount: 30 },
      ],
    }),
  ], CURRUMBIN_ACCOUNTS)
  assert.deepEqual(rows, [{ date: "2026-11-07", venue: "BEACH_HOUSE", exGst: 2000, invoices: 1 }])
})

test("drafts count, voided and deleted do not; days and venues are kept apart", () => {
  const rows = eventSalesByDay("Tarte Currumbin", [
    sale({ InvoiceID: "a", Status: "DRAFT", LineItems: [{ AccountCode: "41500", Description: "Hideout lunch", LineAmount: 1100, TaxAmount: 100 }] }),
    sale({ InvoiceID: "b", Status: "PAID", LineItems: [{ AccountCode: "41500", Description: "Hideout high tea", LineAmount: 550, TaxAmount: 50 }] }),
    sale({ InvoiceID: "c", Status: "VOIDED", LineItems: [{ AccountCode: "41500", Description: "Hideout cancelled", LineAmount: 9999, TaxAmount: 909 }] }),
    sale({ InvoiceID: "d", Status: "DELETED", LineItems: [{ AccountCode: "41500", LineAmount: 9999, TaxAmount: 909 }] }),
    sale({ InvoiceID: "e", Date: "2026-11-08", LineItems: [{ AccountCode: "41500", Description: "High Tea - Tea Garden", LineAmount: 770, TaxAmount: 70 }] }),
    sale({ InvoiceID: "f", Date: null, LineItems: [{ AccountCode: "41500", LineAmount: 100, TaxAmount: 0 }] }),
  ], CURRUMBIN_ACCOUNTS)
  assert.deepEqual(rows, [
    { date: "2026-11-07", venue: "BEACH_HOUSE", exGst: 1500, invoices: 2 },
    { date: "2026-11-08", venue: "TEA_GARDEN", exGst: 700, invoices: 1 },
  ])
})

test("a refund line bigger than the sale stores 0, never negative revenue", () => {
  const rows = eventSalesByDay("Tarte Currumbin", [
    sale({ LineItems: [{ AccountCode: "41500", LineAmount: 100, TaxAmount: 10 }, { AccountCode: "41500", LineAmount: -220, TaxAmount: -20 }] }),
  ], CURRUMBIN_ACCOUNTS)
  assert.equal(rows[0].exGst, 0)
})

test("an org with no event account yields nothing", () => {
  const rows = eventSalesByDay("Tarte Bakery", [sale({ LineItems: [{ AccountCode: "41000", LineAmount: 1100, TaxAmount: 100 }] })], [{ Code: "41000", Name: "Sales" }])
  assert.deepEqual(rows, [])
})

// Edges added by the pre-push guard (12 Nov 2026).
test("exclusive and inclusive invoices on the same day add up ex GST, one count per invoice", () => {
  const rows = eventSalesByDay("Tarte Currumbin", [
    sale({ InvoiceID: "inc", LineAmountTypes: "Inclusive", LineItems: [{ AccountCode: "41500", Description: "Hideout high tea 20 pax", LineAmount: 2200, TaxAmount: 200 }] }),
    sale({
      InvoiceID: "exc",
      LineAmountTypes: "Exclusive",
      LineItems: [
        { AccountCode: "41500", Description: "Hideout canapes", LineAmount: 1500, TaxAmount: 150 },
        { AccountCode: "41500", Description: "Hideout room hire", LineAmount: 269, TaxAmount: 26.9 },
      ],
    }),
  ], CURRUMBIN_ACCOUNTS)
  assert.deepEqual(rows, [{ date: "2026-11-07", venue: "BEACH_HOUSE", exGst: 3769, invoices: 2 }])
})

test("a partial refund line on the event invoice nets off; the day stays positive", () => {
  const rows = eventSalesByDay("Tarte Currumbin", [
    sale({
      LineItems: [
        { AccountCode: "41500", Description: "Hideout lunch 30 pax", LineAmount: 2200, TaxAmount: 200 },
        { AccountCode: "41500", Description: "Less 5 no-shows", LineAmount: -550, TaxAmount: -50 },
      ],
    }),
  ], CURRUMBIN_ACCOUNTS)
  assert.deepEqual(rows, [{ date: "2026-11-07", venue: "BEACH_HOUSE", exGst: 1500, invoices: 1 }])
})

test("one invoice with a Tea Garden line and a Hideout line lands on both venues", () => {
  const rows = eventSalesByDay("Tarte Currumbin", [
    sale({
      InvoiceID: "split",
      LineItems: [
        { AccountCode: "41500", Description: "Ceremony drinks", Tracking: [{ Name: "Venue", Option: "Tea Garden" }], LineAmount: 1100, TaxAmount: 100 },
        { AccountCode: "41500", Description: "Reception in The Hideout", LineAmount: 3300, TaxAmount: 300 },
      ],
    }),
  ], CURRUMBIN_ACCOUNTS)
  assert.deepEqual(rows, [
    { date: "2026-11-07", venue: "BEACH_HOUSE", exGst: 3000, invoices: 1 },
    { date: "2026-11-07", venue: "TEA_GARDEN", exGst: 1000, invoices: 1 },
  ])
})

test("status case does not matter; a missing status, a datetime or a blank account code is refused, not guessed", () => {
  const line = { AccountCode: "41500", Description: "Hideout", LineAmount: 1100, TaxAmount: 100 }
  const rows = eventSalesByDay("Tarte Currumbin", [
    sale({ InvoiceID: "lower", Status: "authorised", LineItems: [line] }),
    sale({ InvoiceID: "nostatus", Status: "", LineItems: [line] }),
    // The Inbox door sends DateString cut to yyyy-mm-dd; a raw Xero datetime is not a trading day.
    sale({ InvoiceID: "datetime", Date: "2026-11-07T00:00:00", LineItems: [line] }),
    sale({ InvoiceID: "nocode", LineItems: [{ ...line, AccountCode: "" }] }),
    sale({ InvoiceID: "nolines", LineItems: [] }),
  ], CURRUMBIN_ACCOUNTS)
  assert.deepEqual(rows, [{ date: "2026-11-07", venue: "BEACH_HOUSE", exGst: 1000, invoices: 1 }])
})

test("Burleigh's event lines are Burleigh whatever they say, and an empty account name is not an event account", () => {
  const accounts: XeroRevenueAccount[] = [{ Code: "200", Name: "Sales" }, { Code: "210", Name: "Function Room Hire" }, { Code: "220", Name: "" }]
  assert.deepEqual([...eventAccountCodes(accounts)], ["210"])
  const rows = eventSalesByDay("Tarte Bakery", [
    sale({ LineItems: [{ AccountCode: "210", Description: "Tea Garden style high tea at Burleigh", LineAmount: 880, TaxAmount: 80 }, { AccountCode: "220", LineAmount: 500, TaxAmount: 0 }] }),
  ], accounts)
  assert.deepEqual(rows, [{ date: "2026-11-07", venue: "BURLEIGH", exGst: 800, invoices: 1 }])
})

// The booking's space from the Inbox app (10 Dec 2026). Xero references carry
// only the TARTE numbers, so a Tea Garden high tea used to land on Beach House.
test("venue: a Tea Garden booking whose Xero text never says Tea Garden is Tea Garden", () => {
  const s = {
    Reference: "TARTE-2026-00901 + TARTE-2026-00905 | EVENT 2026-12-05",
    Bookings: [
      { Number: "TARTE-2026-00901", Space: "Tea Garden", Package: "Private Outdoor Tea Garden High Tea", Type: "private_hire" },
      { Number: "TARTE-2026-00905", Space: "Tea Garden", Package: "Private Outdoor Tea Garden High Tea", Type: "private_hire" },
    ],
  }
  assert.equal(eventVenue("Tarte Currumbin", s, { Description: "High tea, 30 guests" }), "TEA_GARDEN")
  // Without the booking the same invoice falls to Beach House: the old behaviour.
  assert.equal(eventVenue("Tarte Currumbin", { Reference: s.Reference }, { Description: "High tea, 30 guests" }), "BEACH_HOUSE")
})

test("venue: the booking space beats the Xero text; the package is read when the space is blank", () => {
  assert.equal(eventVenue("Tarte Currumbin", { Reference: "Tea Garden overflow", Bookings: [{ Space: "The Hideout", Package: "Private High Tea in The Hideout" }] }, { Description: "High Tea - Tea Garden" }), "BEACH_HOUSE")
  assert.equal(eventVenue("Tarte Currumbin", { Bookings: [{ Space: "Beach House", Package: "Family Style Lunch" }] }, { Description: "Lunch" }), "BEACH_HOUSE")
  assert.equal(eventVenue("Tarte Currumbin", { Bookings: [{ Space: "", Package: "Set Brunch in the Tea Garden", Type: "table_booking" }] }, { Description: "Set brunch 20 pax" }), "TEA_GARDEN")
  // A restaurant table booking with nothing else to go on is Beach House.
  assert.equal(eventVenue("Tarte Currumbin", { Bookings: [{ Space: "", Package: "Set Lunch", Type: "table_booking" }] }, { Description: "Set lunch 12 pax" }), "BEACH_HOUSE")
  // A booking with no space or package falls through to the Xero text.
  assert.equal(eventVenue("Tarte Currumbin", { Bookings: [{ Space: "", Package: "" }] }, { Description: "High Tea - Tea Garden" }), "TEA_GARDEN")
  // Burleigh stays Burleigh whatever a booking says.
  assert.equal(eventVenue("Tarte Bakery", { Bookings: [{ Space: "Tea Garden" }] }, { Description: "High tea" }), "BURLEIGH")
})

test("a week like w/e 8 Dec 2026: booked Tea Garden functions count on Tea Garden, the rest on Beach House", () => {
  const ev = (id: string, date: string, ref: string, exGst: number, space?: string): XeroSale =>
    sale({
      InvoiceID: id,
      Date: date,
      Reference: ref,
      LineAmountTypes: "Exclusive",
      LineItems: [{ AccountCode: "41500", Description: "Function", LineAmount: exGst, TaxAmount: exGst / 10 }],
      ...(space === undefined ? {} : { Bookings: [{ Number: ref.slice(0, 16), Space: space, Package: "", Type: space ? "private_hire" : "table_booking" }] }),
    })
  const rows = eventSalesByDay("Tarte Currumbin", [
    ev("tg-sat", "2026-12-05", "TARTE-2026-00901 | EVENT 2026-12-05", 889.73, "Tea Garden"),
    ev("bh-sat", "2026-12-05", "TARTE-2026-00911 | EVENT 2026-12-05", 1200, "The Hideout"),
    ev("table-sat", "2026-12-05", "TARTE-2026-00921 | EVENT 2026-12-05", 300, ""),
    ev("tg-sun", "2026-12-06", "TARTE-2026-00931 | EVENT 2026-12-06", 2500, "Tea Garden"),
    ev("noslip", "2026-12-06", "Walk-in function", 400),
  ], CURRUMBIN_ACCOUNTS)
  assert.deepEqual(rows, [
    { date: "2026-12-05", venue: "BEACH_HOUSE", exGst: 1500, invoices: 2 },
    { date: "2026-12-05", venue: "TEA_GARDEN", exGst: 889.73, invoices: 1 },
    { date: "2026-12-06", venue: "BEACH_HOUSE", exGst: 400, invoices: 1 },
    { date: "2026-12-06", venue: "TEA_GARDEN", exGst: 2500, invoices: 1 },
  ])
})

// Edges added by the pre-push guard (10 Dec 2026), booking spaces.
test("a booked invoice puts every event line on the booking's venue, even a line tracked elsewhere; cakes still stay out", () => {
  const rows = eventSalesByDay("Tarte Currumbin", [
    sale({
      InvoiceID: "tg-booked",
      Date: "2026-12-12",
      Reference: "TARTE-2026-00940 | EVENT 2026-12-12",
      Bookings: [{ Number: "TARTE-2026-00940", Space: "Tea Garden", Package: "Private Outdoor Tea Garden High Tea", Type: "private_hire" }],
      LineItems: [
        { AccountCode: "41500", Description: "High tea, 24 guests", LineAmount: 2200, TaxAmount: 200 },
        { AccountCode: "41500", Description: "Room hire", Tracking: [{ Name: "Venue", Option: "Hideout" }], LineAmount: 550, TaxAmount: 50 },
        { AccountCode: "44097", Description: "Croquembouche", LineAmount: 330, TaxAmount: 30 },
      ],
    }),
  ], CURRUMBIN_ACCOUNTS)
  assert.deepEqual(rows, [{ date: "2026-12-12", venue: "TEA_GARDEN", exGst: 2500, invoices: 1 }])
})

test("venue with two bookings on one invoice: every space is read before any package, and a Tea Garden space wins", () => {
  // Same rule as the Thursday report (events.mjs): change both together.
  assert.equal(eventVenue("Tarte Currumbin", { Bookings: [{ Space: "The Hideout", Package: "Private High Tea in The Hideout" }, { Space: "Tea Garden", Package: "Private Outdoor Tea Garden High Tea" }] }, { Description: "Ceremony and reception" }), "TEA_GARDEN")
  assert.equal(eventVenue("Tarte Currumbin", { Bookings: [{ Space: "", Package: "Private High Tea in The Hideout" }, { Space: "Tea Garden", Package: "" }] }, { Description: "High tea" }), "TEA_GARDEN")
  assert.equal(eventVenue("Tarte Currumbin", { Bookings: [{ Space: "", Package: "Private Outdoor Tea Garden High Tea" }, { Space: "The Hideout", Package: "" }] }, { Description: "High tea" }), "BEACH_HOUSE")
  // With no space at all, the package beats the Xero text.
  assert.equal(eventVenue("Tarte Currumbin", { Reference: "Tea Garden", Bookings: [{ Space: "", Package: "Private High Tea in The Hideout" }] }, { Description: "High Tea - Tea Garden" }), "BEACH_HOUSE")
})

test("venue: 'restaurant' now reads as Beach House, in a booking and in the Xero text; Tea Garden in the same words still wins", () => {
  assert.equal(eventVenue("Tarte Currumbin", { Bookings: [{ Space: "", Package: "Restaurant set menu", Type: "table_booking" }] }, { Description: "High Tea - Tea Garden" }), "BEACH_HOUSE")
  assert.equal(eventVenue("Tarte Currumbin", {}, { Description: "Restaurant buyout, 40 guests" }), "BEACH_HOUSE")
  // The line is read before the reference, so a line saying restaurant beats a reference saying Tea Garden.
  assert.equal(eventVenue("Tarte Currumbin", { Reference: "TARTE-2026-00950 Tea Garden" }, { Description: "Restaurant buyout, 40 guests" }), "BEACH_HOUSE")
  assert.equal(eventVenue("Tarte Currumbin", {}, { Description: "Tea Garden restaurant menu, 18 pax" }), "TEA_GARDEN")
  assert.equal(eventVenue("Tarte Currumbin", {}, { Tracking: [{ Name: "Venue", Option: "Restaurant" }], Description: "Set lunch" }), "BEACH_HOUSE")
})

test("venue: an empty, null or unknown booking falls through to the Xero text without throwing; case and spacing do not matter", () => {
  assert.equal(eventVenue("Tarte Currumbin", { Bookings: [] }, { Description: "High Tea - Tea Garden" }), "TEA_GARDEN")
  assert.equal(eventVenue("Tarte Currumbin", { Bookings: [] }, { Description: "Baby shower, 30 guests" }), "BEACH_HOUSE")
  assert.equal(eventVenue("Tarte Currumbin", { Bookings: null as unknown as SaleBooking[] }, { Description: "High Tea - Tea Garden" }), "TEA_GARDEN")
  const nulls = { Number: "TARTE-2026-00960", Space: null, Package: null, Type: null } as unknown as SaleBooking
  assert.equal(eventVenue("Tarte Currumbin", { Bookings: [nulls] }, { Description: "High Tea - Tea Garden" }), "TEA_GARDEN")
  assert.equal(eventVenue("Tarte Currumbin", { Bookings: [{ Space: "Upstairs deck", Package: "Cocktail party" }] }, { Description: "Function, 50 guests" }), "BEACH_HOUSE")
  assert.equal(eventVenue("Tarte Currumbin", { Bookings: [{ Space: "Upstairs deck", Package: "Cocktail party" }] }, { Description: "Tea Garden cocktails" }), "TEA_GARDEN")
  assert.equal(eventVenue("Tarte Currumbin", { Bookings: [{ Space: "TEA GARDEN" }] }, { Description: "Hideout" }), "TEA_GARDEN")
  assert.equal(eventVenue("Tarte Currumbin", { Bookings: [{ Space: "teagarden" }] }, { Description: "Hideout" }), "TEA_GARDEN")
  assert.equal(eventVenue("Tarte Currumbin", { Bookings: [{ Space: "the hideout" }] }, { Description: "High Tea - Tea Garden" }), "BEACH_HOUSE")
})
