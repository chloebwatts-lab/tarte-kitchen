import test from "node:test"
import assert from "node:assert/strict"
import { parseAskKb, screenText } from "./kb"
import { ask, buildIndex } from "./search"

// Made-up data only. The real answers are never in this (public) repo.
const item = (o: Record<string, unknown> = {}) => ({
  id: "M001", src: "Manager", cat: "Hours & customer basics", venue: "Both", q: "Is there a high chair?",
  kw: "high chair; baby", a: "Yes, two high chairs are kept by the back door.", who: "Venue manager", st: "Verified", rev: "01/01/2030", ...o,
})
const kb = (items: unknown[], extra: Record<string, unknown> = {}) => ({
  built: "01/01/2030",
  items,
  contacts: [{ role: "Owner", name: "Pat Example", reach: "hello@example.com", when: "Final say" }],
  people: { "Venue manager": "the manager on duty" },
  ...extra,
})
const asFile = (o: unknown) => `window.TARTE_KB = ${JSON.stringify(o)};\n`

test("nasty input is refused with a message, never a throw", () => {
  const nasty: unknown[] = [
    null, undefined, 42, {}, [],
    "window.TARTE_KB = null;",
    "{}",
    '{"items":[null],"contacts":[],"people":{}}',
    '{"items":[[]],"contacts":[],"people":{}}',
    '{"items":["M001"],"contacts":[],"people":{}}',
    '{"items":[{"id":"M001","q":"x","a":"y"}],"contacts":[null],"people":{}}',
    '{"items":[{"id":"M001","q":"x","a":"y"}],"contacts":[],"people":[]}',
    '{"items":[{"id":"M001","q":"x","a":"y"}],"contacts":[],"people":null}',
    '{"built":5,"items":[{"id":"M001","q":"x","a":"y"}],"contacts":[],"people":{}}',
    `{${"[".repeat(50000)}}`,
    `window.TARTE_KB = {${" ".repeat(50000)}}`,
  ]
  for (const n of nasty) {
    let r: ReturnType<typeof parseAskKb> | undefined
    assert.doesNotThrow(() => { r = parseAskKb(n as string) }, String(n).slice(0, 60))
    assert.equal(r?.ok, false, String(n).slice(0, 60))
    if (r && !r.ok) assert.ok(r.error.length > 0)
  }
})

test("a file over the size limit, or with too many answers, is refused", () => {
  const huge = asFile(kb([item({ a: "x".repeat(5000) })])) + " ".repeat(5 * 1024 * 1024)
  assert.equal(parseAskKb(huge).ok, false)
  const many = Array.from({ length: 5001 }, (_, i) => item({ id: `M${i}` }))
  assert.equal(parseAskKb(asFile(kb(many))).ok, false)
  // A single field far past its limit is refused, not cut short.
  assert.equal(parseAskKb(asFile(kb([item({ a: "x".repeat(6001) })]))).ok, false)
  assert.equal(parseAskKb(asFile(kb([item({ q: "x".repeat(601) })]))).ok, false)
})

test("a file where every answer breaks the rule loads nothing", () => {
  const r = parseAskKb(asFile(kb([
    item({ a: "The alarm code is 4821#." }),
    item({ id: "M002", a: "Text Sam on 0412 345 678." }),
  ])))
  assert.equal(r.ok, false)
})

test("a value hidden in the keywords, the clash note or the who field is still caught", () => {
  const r = parseAskKb(asFile(kb([
    item(),
    item({ id: "M002", kw: "alarm; pin is 4821" }),
    item({ id: "M003", open: "Sam says ring 0412 345 678 first." }),
    item({ id: "M004", who: "Sam Sample 0412345678" }),
  ])))
  assert.ok(r.ok)
  if (!r.ok) return
  assert.deepEqual(r.data.items.map((i) => i.id), ["M001"])
  assert.deepEqual(r.leftOut.map((l) => l.where), ["M002", "M003", "M004"])
})

test("the people list is screened too, and odd keys do no harm", () => {
  const file = '{"built":"01/01/2030","items":[{"id":"M001","q":"x","a":"y","who":"Head chef"}],"contacts":[],' +
    '"people":{"Head chef":"Sam Sample","Bar lead":"Lee Sample 0412 345 678","__proto__":"x"}}'
  const r = parseAskKb(file)
  assert.ok(r.ok)
  if (!r.ok) return
  assert.equal(r.data.people["Head chef"], "Sam Sample")
  assert.equal(Object.hasOwn(r.data.people, "Bar lead"), false)
  assert.deepEqual(r.leftOut.map((l) => l.where), ["People: Bar lead"])
  // Nothing leaked onto every object.
  assert.equal(({} as Record<string, unknown>).x, undefined)
  assert.equal(Object.getPrototypeOf(r.data.people), Object.prototype)
})

test("the screen catches the obvious shapes however they are spaced", () => {
  for (const bad of [
    "0412345678", "0412 345 678", "0412-345-678", "04 1234 5678", "+61412345678", "+61 412 345 678", "61 412 345 678",
    "PIN 4821", "The pin for the till is 4821.", "Password: Croissant99!", "passcode = 778899", "The safe combination is 12-34-56",
    "door code: 4821#", "Lockbox code is 4821",
    "BSB 064 000", "BSB: 064000", "acct no 12345678", "Account number 12345678", "account #: 123456789",
    "TFN 123456789", "tax file number is 123 456 789",
    "salary of $75,000", "pay rate of $28", "A barista is paid $31.50 an hour", "base rate is $30.10 per hour",
  ]) assert.notEqual(screenText(bad), null, bad)
  assert.equal(screenText(""), null)
})

test("the screen stays quick on a very long answer", () => {
  const long = `pin ${"a ".repeat(100000)}code ${"1".repeat(20000)} ${"paid ".repeat(20000)}${"bsb ".repeat(20000)}04${" ".repeat(20000)}`
  const t = Date.now()
  screenText(long)
  assert.ok(Date.now() - t < 2000)
})

test("search copes with an odd who and a one-answer file", () => {
  const r = parseAskKb(asFile(kb([item({ who: "constructor" })])))
  assert.ok(r.ok)
  if (!r.ok) return
  const index = buildIndex(r.data)
  const hit = ask(index, "high chair for a baby", "All")
  assert.equal(hit.kind, "answer")
  const miss = ask(index, "zebra crossing permit", "All")
  assert.equal(miss.kind, "none")
  if (miss.kind === "none") assert.equal(miss.who, "Operations manager")
})
