import test from "node:test"
import assert from "node:assert/strict"
import { extractJson, parseAskKb, screenText, statusCounts } from "./kb"
import { ask, buildIndex, reminders, toks, venueOk } from "./search"

// Made-up data only. The real answers are never in this (public) repo.
const item = (o: Record<string, unknown>) => ({
  id: "M001", src: "Manager", cat: "Hours & customer basics", venue: "Both", q: "Can people bring their dog?",
  kw: "dog; pets; puppy", a: "Yes, dogs are welcome outside on a lead.", who: "Venue manager", st: "Verified", rev: "01/01/2030", ...o,
})
const kb = (items: unknown[], extra: Record<string, unknown> = {}) => ({
  built: "01/01/2030",
  items,
  contacts: [{ role: "Owner", name: "Pat Example", reach: "hello@example.com", when: "Final say" }],
  people: { "Venue manager": "the manager on duty", "Head chef": "Sam Sample" },
  ...extra,
})
const asFile = (o: unknown) => `window.TARTE_KB = ${JSON.stringify(o, null, 0)};\n`

test("reads data.js as build.py writes it, and bare JSON", () => {
  const r = parseAskKb(asFile(kb([item({})])))
  assert.ok(r.ok)
  if (!r.ok) return
  assert.equal(r.data.items.length, 1)
  assert.equal(r.data.built, "01/01/2030")
  assert.deepEqual(r.leftOut, [])
  assert.ok(parseAskKb(JSON.stringify(kb([item({})]))).ok)
})

test("is parsed as JSON, never run as code", () => {
  assert.equal(extractJson("window.TARTE_KB = (function(){ return {} })();"), null)
  const r = parseAskKb('window.TARTE_KB = {"items":[], "x": alert(1)};')
  assert.equal(r.ok, false)
})

test("refuses the wrong file, an empty file and a broken shape", () => {
  for (const bad of ["", "   ", "<html></html>", "window.TARTE_KB = [];", asFile({ built: "x", items: [] , contacts: [], people: {} }),
    asFile({ built: "x", items: [item({})] }), asFile(kb([item({ a: 42 })])), asFile(kb([item({ q: "" })])),
    asFile(kb([item({}), item({})])), asFile(kb([item({ id: "<script>" })])), asFile(kb([item({})], { people: { a: 1 } })),
    asFile(kb([item({})], { contacts: [{ name: "No role" }] }))]) {
    assert.equal(parseAskKb(bad).ok, false, bad.slice(0, 60))
  }
})

test("an unknown status is shown as not yet confirmed, never confirmed", () => {
  const r = parseAskKb(asFile(kb([item({ st: "Approved!!" }), item({ id: "M002", st: "" })])))
  assert.ok(r.ok)
  if (r.ok) assert.deepEqual(r.data.items.map((i) => i.st), ["Draft", "Draft"])
})

test("answers that break the rule are left out and listed", () => {
  const r = parseAskKb(asFile(kb([
    item({}),
    item({ id: "M002", q: "What is the alarm code?", a: "The alarm code is 4821#." }),
    item({ id: "M003", q: "How do I reach the chef?", a: "Text Sam on 0412 345 678." }),
    item({ id: "M004", q: "Where do we bank?", a: "BSB 064-000, account number 12345678." }),
    item({ id: "M005", q: "What does a barista get?", a: "A level 2 barista is paid $31.50 an hour." }),
    item({ id: "M006", q: "Wifi?", a: "Yes. The password is croissant99." }),
  ], { contacts: [{ role: "Chef", name: "Sam Sample", reach: "+61 412 345 678", when: "" }, { role: "Owner", name: "Pat Example", reach: "hello@example.com", when: "" }] })))
  assert.ok(r.ok)
  if (!r.ok) return
  assert.deepEqual(r.data.items.map((i) => i.id), ["M001"])
  assert.deepEqual(r.leftOut.map((l) => l.where), ["M002", "M003", "M004", "M005", "M006", "Who to ask: Chef"])
  assert.equal(r.data.contacts.length, 1)
})

test("the screen does not trip on ordinary answers", () => {
  for (const fine of [
    "Never write PINs down or put them in a group chat.",
    "Use the pin page: it emails the PIN to the address on their file.",
    "Kayak hire is $30 an hour including the paddle; a life jacket is $5.",
    "Pay rates, bank, tax and super details are owner-only.",
    "Both food business licences expire 31 Aug 2030: licence 123456.",
    "If one is lost, make a new code in Settings and register the replacement. Since 18 Nov 2030 a manager can do it.",
    "Online vouchers are sold on the website and the code is emailed.",
    "Call 000. Set Brunch is $45 or $55. Deposit of $200 by 1 Dec 2030.",
    "Staff discount needs a manager passcode.",
  ]) assert.equal(screenText(fine), null, fine)
})

test("status counts", () => {
  const r = parseAskKb(asFile(kb([item({}), item({ id: "M002", st: "Draft" }), item({ id: "M003", st: "Needs owner check" })])))
  assert.ok(r.ok)
  if (r.ok) assert.deepEqual(statusCounts(r.data.items), { verified: 1, draft: 1, hold: 1 })
})

// --- search: same behaviour as the original page ---------------------------

const parsed = parseAskKb(asFile(kb([
  item({}),
  item({ id: "M002", cat: "Allergens & dietary", q: "A customer has a nut allergy. What do I do?", kw: "allergy; nut allergy; coeliac", a: "Never tell a customer a dish is safe. Ask the chef on duty.", who: "Head chef" }),
  item({ id: "Q001", src: "Functions", venue: "Functions", cat: "Pricing & payments", q: "How much is the high tea?", kw: "high tea price; cost", a: "High tea is $65 per person.", who: "Events manager", st: "Draft" }),
  item({ id: "M003", venue: "Burleigh", cat: "Hours & customer basics", q: "What time does Burleigh open?", kw: "opening hours", a: "6am daily.", st: "Draft" }),
  item({ id: "M004", venue: "Tea Garden", cat: "Tea Garden", q: "Is the Tea Garden open when it rains?", kw: "rain; wet weather", a: "It closes in heavy rain.", st: "Needs owner check" }),
])))
if (!parsed.ok) throw new Error("fixture")
const index = buildIndex(parsed.data)

test("finds the best answer with synonyms and stemming", () => {
  const r = ask(index, "can a customer bring their puppy?", "All")
  assert.equal(r.kind, "answer")
  if (r.kind === "answer") assert.equal(r.best.id, "M001")
  const h = ask(index, "what does High Tea cost", "All")
  assert.equal(h.kind === "answer" && h.best.id, "Q001")
  assert.deepEqual(toks("Gluten-free dogs?"), ["gluten", "dog"])
})

test("no clear answer names who to ask, and an empty question shows nothing", () => {
  const r = ask(index, "where is the unicorn parking permit", "All")
  assert.equal(r.kind, "none")
  assert.equal(ask(index, "   ", "All").kind, "empty")
  assert.equal(ask(index, "the and of", "All").kind, "empty")
})

test("venue filter matches the original rules", () => {
  const by = (id: string) => index.byId.get(id)!
  assert.equal(venueOk(by("M003"), "Burleigh"), true)
  assert.equal(venueOk(by("M001"), "Burleigh"), true) // Both + Manager
  assert.equal(venueOk(by("Q001"), "Burleigh"), false) // functions are Beach House family
  assert.equal(venueOk(by("M003"), "Beach House"), false)
  assert.equal(venueOk(by("Q001"), "Tea Garden"), true)
  assert.equal(venueOk(by("M004"), "Beach House"), false)
  assert.equal(venueOk(by("M004"), "Tea Garden"), true)
  const r = ask(index, "what time do you open", "Tea Garden")
  if (r.kind === "answer") assert.notEqual(r.best.id, "M003")
})

test("allergy and passwords reminders fire on the same words as the original", () => {
  assert.deepEqual(reminders("is the cake gluten free?"), { allergy: true, secret: false })
  assert.deepEqual(reminders("what's the alarm code"), { allergy: false, secret: true })
  assert.deepEqual(reminders("wifi password for someone with a nut allergy"), { allergy: true, secret: true })
  assert.deepEqual(reminders("can people bring their dog"), { allergy: false, secret: false })
})

test("a word like constructor in a question does not break the search", () => {
  assert.doesNotThrow(() => ask(index, "constructor toString hasOwnProperty", "All"))
})

test("the screen catches the looser spellings too", () => {
  for (const bad of [
    "The wifi password for guests is croissant99.",
    "passcode 778899",
    "The alarm is 4821",
    "Lockbox 4821",
    "Text 0412.345.678",
    "(+61) 412 345 678",
    "account number: 1234 5678",
  ]) assert.notEqual(screenText(bad), null, bad)
})
