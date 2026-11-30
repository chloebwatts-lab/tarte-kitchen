import { test, beforeEach } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"

process.env.DATABASE_URL = "postgresql://fake:fake@127.0.0.1:1/fake"

import { db } from "@/lib/db"
import { CAMPAIGN, FIELD_NAMES, LINK_FIELDS, LINK_HOURLY_MAX, matchKey, sortKey, unsignsUnseen, type SignOnStatus } from "@/lib/council/sign-on"
import { signByLink, type LinkSignInput } from "./council-link"

/**
 * signByLink is public (no login), so its promises are tested end to end: it
 * never alters a signed business, never touches the note, answers the same
 * whether or not a business has signed, and stops at the hourly cap.
 *
 * The Prisma delegates are replaced with in-memory tables. Nothing here opens
 * a connection. Only the calls the action is allowed to make exist on the
 * fake: a delete, an upsert or an update without the signature test would
 * throw.
 */
type Row = {
  id: string; campaign: string; name: string; sortName: string; street: string; source: string; unsure: boolean; status: string
  owner: string; permit: string; worksPct: string; openedPct: string; nowPct: string; setupHours: string; email: string; note: string
  signature: string | null; signatureUrl: string | null; signedAt: Date | null
}
type Ev = { signOnId: string; action: string; snapshot: Record<string, unknown>; createdAt: Date }

let rows: Row[] = []
let events: Ev[] = []
let dbCalls = 0
/** Runs once, just before the row write: stands in for someone else saving at the same moment. */
let beforeWrite: (() => void) | null = null
let failEvents = false
/** When set, the next save waits on this: stands in for a query that never comes back. */
let stuck: Promise<void> | null = null

const get = (id: string) => {
  const r = rows.find((x) => x.id === id)
  if (!r) throw new Error(`no row ${id}`)
  return r
}

const tx = {
  councilSignOn: {
    async create({ data }: { data: Partial<Row> & { name: string; sortName: string } }) {
      dbCalls++
      if (rows.some((r) => r.campaign === data.campaign && r.sortName === data.sortName)) throw new Error("Unique constraint failed")
      const row = listed(data.name, data)
      rows.push(row)
      return { ...row }
    },
    async findUniqueOrThrow({ where }: { where: { id: string } }) {
      dbCalls++
      return { ...get(where.id) }
    },
    async updateMany({ where, data }: { where: { id: string; signature: null }; data: Partial<Row> }) {
      dbCalls++
      assert.deepEqual(Object.keys(where).sort(), ["id", "signature"], "the write itself must test for no signature")
      assert.equal(where.signature, null)
      beforeWrite?.()
      beforeWrite = null
      const r = get(where.id)
      if (r.signature !== null) return { count: 0 }
      Object.assign(r, data)
      return { count: 1 }
    },
  },
  councilSignOnEvent: {
    async create({ data }: { data: Omit<Ev, "createdAt"> }) {
      dbCalls++
      if (failEvents) throw new Error("event table down")
      events.push({ ...data, createdAt: new Date() })
      return data
    },
  },
}

const fakes: Record<string, unknown> = {
  councilSignOn: {
    async findMany({ where }: { where: { campaign: string } }) {
      dbCalls++
      return rows.filter((r) => r.campaign === where.campaign).map((r) => ({ id: r.id, name: r.name }))
    },
  },
  councilSignOnEvent: {
    async count({ where }: { where: { action: { startsWith: string }; createdAt: { gte: Date } } }) {
      dbCalls++
      const wait = stuck
      stuck = null
      if (wait) await wait
      return events.filter((e) => e.action.startsWith(where.action.startsWith) && e.createdAt >= where.createdAt.gte).length
    },
  },
  $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => {
    const before = { rows: rows.map((r) => ({ ...r })), events: [...events] }
    try {
      return await fn(tx)
    } catch (e) {
      rows = before.rows
      events = before.events
      throw e
    }
  },
}
for (const [name, value] of Object.entries(fakes)) Object.defineProperty(db, name, { value, configurable: true })

const png = (fill: string) => "data:image/png;base64," + "iVBORw0KGgo".padEnd(400, fill)
const SIG = png("A")
const SIG2 = png("B")

function listed(name: string, over: Partial<Row> = {}): Row {
  return {
    id: `id-${sortKey(name)}`, campaign: CAMPAIGN, name, sortName: sortKey(name), street: "", source: "seed", unsure: false, status: "todo",
    owner: "", permit: "", worksPct: "", openedPct: "", nowPct: "", setupHours: "", email: "", note: "",
    signature: null, signatureUrl: null, signedAt: null,
    ...over,
  }
}
const sign = (business: string, fields: Record<string, unknown> = { owner: "Sam Lee" }, signature = SIG) => signByLink({ business, fields, signature })
const linkEvents = (n: number, minutesAgo: number, action = "link:add") => {
  for (let i = 0; i < n; i++) events.push({ signOnId: "x", action, snapshot: {}, createdAt: new Date(Date.now() - minutesAgo * 60_000) })
}

beforeEach(() => {
  rows = [
    listed("Jimmy Wah's", { street: "Gold Coast Hwy", unsure: true, status: "later", owner: "Manager", worksPct: "down 10%", note: "come back Tue" }),
    listed("Costa Taco", { status: "signed", owner: "First Owner", nowPct: "flat", note: "ours", signature: SIG, signatureUrl: "https://example.test/sig.png", signedAt: new Date("2026-11-20T03:00:00Z") }),
  ]
  events = []
  dbCalls = 0
  beforeWrite = null
  failEvents = false
  stuck = null
})

test("signByLink: name and signature alone sign a listed business, and leave everything else on it alone", async () => {
  assert.deepEqual(await sign("jimmy wahs"), { ok: true })
  assert.equal(rows.length, 2, "found the listed business, no duplicate")
  const r = get("id-jimmy wah s")
  assert.equal(r.status, "signed")
  assert.equal(r.signature, SIG)
  assert.equal(r.signatureUrl, null)
  assert.ok(r.signedAt && Math.abs(Date.now() - r.signedAt.getTime()) < 5000)
  assert.equal(r.owner, "Sam Lee")
  assert.equal(r.worksPct, "down 10%", "a blank answer keeps ours")
  assert.deepEqual([r.name, r.sortName, r.street, r.source, r.unsure], ["Jimmy Wah's", "jimmy wah s", "Gold Coast Hwy", "seed", true])
  assert.deepEqual(events.map((e) => [e.signOnId, e.action, e.snapshot.signature]), [[r.id, "link:sign", SIG]])
})

test("signByLink: a signed business is never altered; the second signature is kept in the history only", async () => {
  const before = structuredClone(rows)
  const answer = await sign("COSTA TACO", { owner: "Someone Else", nowPct: "up 50%", permit: "123", note: "changed" }, SIG2)
  assert.deepEqual(rows, before)
  assert.deepEqual(events.map((e) => [e.action, e.snapshot.signature, e.snapshot.owner, e.snapshot.note]), [["link:repeat", SIG2, "Someone Else", ""]])
  // Same answer as a first signature, so the page does not show who has signed.
  assert.deepEqual(answer, await sign("Jimmy Wah's"))
})

test("signByLink: a signed business since marked Said no on the iPad is not altered either", async () => {
  get("id-costa taco").status = "no"
  const before = structuredClone(rows)
  assert.deepEqual(await sign("Costa Taco", { owner: "Sam Lee" }, SIG2), { ok: true })
  assert.deepEqual(rows, before)
  assert.equal(events[0].action, "link:repeat")
})

test("signByLink: an unlisted business is added as signed, marked as coming from the link", async () => {
  assert.deepEqual(await sign("  The  New\nCafe ", { owner: "Sam Lee", setupHours: "3", hacker: "x", status: "no", source: "seed" }), { ok: true })
  const r = rows.find((x) => x.sortName === "new cafe")
  assert.ok(r)
  assert.deepEqual([r.campaign, r.name, r.source, r.status, r.owner, r.setupHours, r.signature], [CAMPAIGN, "The New Cafe", "link", "signed", "Sam Lee", "3", SIG])
  assert.ok(!("hacker" in r))
  assert.deepEqual(events.map((e) => [e.signOnId, e.action]), [[r.id, "link:add"]])
})

test("signByLink: the note is never theirs, on a listed business or a new one", async () => {
  await sign("Jimmy Wah's", { owner: "Sam Lee", note: "hacked" })
  await sign("New Cafe", { owner: "Sam Lee", note: "hacked" })
  assert.deepEqual(rows.map((r) => r.note), ["come back Tue", "ours", ""])
  assert.ok(events.every((e) => e.snapshot.note !== "hacked"))
})

test("signByLink: a note saved on the iPad in the same moment is kept", async () => {
  beforeWrite = () => {
    get("id-jimmy wah s").note = "spoke to Sam, all good"
  }
  assert.deepEqual(await sign("Jimmy Wah's"), { ok: true })
  assert.equal(get("id-jimmy wah s").note, "spoke to Sam, all good")
})

test("signByLink: if the iPad signs first, the link signature does not land on top", async () => {
  beforeWrite = () => {
    Object.assign(get("id-jimmy wah s"), { status: "signed", owner: "Signed On iPad", signature: SIG2 })
  }
  assert.deepEqual(await sign("Jimmy Wah's"), { ok: true })
  const r = get("id-jimmy wah s")
  assert.deepEqual([r.owner, r.signature], ["Signed On iPad", SIG2])
  assert.deepEqual(events.map((e) => [e.action, e.snapshot.signature]), [["link:repeat", SIG]])
})

test("signByLink: two links for one business at once, one lands and both are kept", async () => {
  const answers = await Promise.all([sign("Jimmy Wah's", { owner: "A" }, SIG), sign("Jimmy Wah's", { owner: "B" }, SIG2)])
  assert.deepEqual(answers, [{ ok: true }, { ok: true }])
  assert.deepEqual(events.map((e) => e.action).sort(), ["link:repeat", "link:sign"])
  const landed = events.find((e) => e.action === "link:sign")!
  assert.equal(get("id-jimmy wah s").signature, landed.snapshot.signature)
  assert.deepEqual(events.map((e) => e.snapshot.signature).sort(), [SIG, SIG2].sort())
})

test("signByLink: the hourly cap counts every link signature in the last hour and nothing else", async () => {
  linkEvents(LINK_HOURLY_MAX + 5, 61)
  linkEvents(LINK_HOURLY_MAX + 5, 5, "sign")
  linkEvents(LINK_HOURLY_MAX - 2, 59, "link:sign")
  assert.deepEqual(await sign("Costa Taco", { owner: "Sam Lee" }, SIG2), { ok: true }, "a repeat is under the cap and uses one up")
  assert.deepEqual(await sign("New Cafe"), { ok: true }, "the last one allowed")
  const before = structuredClone({ rows, events })
  for (const business of ["Jimmy Wah's", "Costa Taco", "Another Cafe"]) {
    const r = await sign(business)
    assert.ok(!r.ok && /try again in an hour/.test(r.error), business)
  }
  assert.deepEqual({ rows, events }, before, "nothing is written over the cap")
})

test("signByLink: the hourly cap holds when many arrive at once", async () => {
  const answers = await Promise.all(Array.from({ length: LINK_HOURLY_MAX + 20 }, (_, i) => sign(`Cafe ${i}`)))
  assert.equal(answers.filter((a) => a.ok).length, LINK_HOURLY_MAX)
  assert.equal(events.length, LINK_HOURLY_MAX)
})

test("signByLink: one stuck save does not hold up the next for more than a minute", async (t) => {
  t.mock.method(console, "error", () => {})
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const settle = async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r))
  }
  let release = () => {}
  stuck = new Promise<void>((r) => {
    release = r
  })
  const first = sign("Stuck Cafe")
  let next: unknown = "still waiting"
  const second = sign("Jimmy Wah's").then((r) => {
    next = r
  })
  try {
    await settle()
    t.mock.timers.tick(60_000)
    await settle()
    assert.deepEqual(next, { ok: true })
  } finally {
    // Let everything finish, or the queue would stay stuck for the tests below.
    release()
    await Promise.all([first, second])
    await settle()
  }
})

test("signByLink: a save that fails does not hold up the next", async (t) => {
  t.mock.method(console, "error", () => {})
  failEvents = true
  assert.equal((await sign("New Cafe")).ok, false)
  failEvents = false
  assert.deepEqual(await sign("Jimmy Wah's"), { ok: true })
})

test("signByLink: junk is refused before the database is touched", async () => {
  const bad: unknown[] = [
    null, undefined, {}, "text", [],
    { business: "Commune", fields: { owner: "Sam" } },
    { business: "Commune", fields: null, signature: SIG },
    { business: "Commune", fields: { owner: ["Sam"] }, signature: SIG },
    { business: " '' ", fields: { owner: "Sam" }, signature: SIG },
    { business: { length: 1 }, fields: { owner: "Sam" }, signature: SIG },
    { business: "Commune", fields: { owner: " \u0000 " }, signature: SIG },
    { business: "Commune", fields: { owner: "Sam" }, signature: ["x"] },
    { business: "Commune", fields: { owner: "Sam" }, signature: SIG.replace("png", "svg+xml") },
    { business: "Commune", fields: { owner: "Sam" }, signature: "data:image/png;base64," + "A".repeat(500_000) },
  ]
  for (const input of bad) {
    const r = await signByLink(input as LinkSignInput)
    assert.equal(r.ok, false, JSON.stringify(input)?.slice(0, 80))
    assert.deepEqual(Object.keys(r).sort(), ["error", "ok"])
  }
  assert.equal(dbCalls, 0)
  assert.equal(rows.length, 2)
})

test("signByLink: if the history cannot be written the signature is not half saved", async (t) => {
  t.mock.method(console, "error", () => {})
  const before = structuredClone(rows)
  failEvents = true
  for (const business of ["Jimmy Wah's", "Costa Taco", "New Cafe"]) {
    assert.deepEqual(await sign(business), { ok: false, error: "That did not save. Please try again." }, business)
  }
  assert.deepEqual(rows, before)
  assert.deepEqual(events, [])
})

/**
 * Oliver's iPad sends its saves in order, each saying whether the iPad was
 * showing the business as signed. Returns what the server does with each one.
 */
function replay(serverStart: SignOnStatus, ipadStart: SignOnStatus, taps: SignOnStatus[]) {
  let server = serverStart
  let ipad = ipadStart
  const queue = taps.map((next) => {
    const item = { next, sawSigned: ipad === "signed" }
    ipad = next
    return item
  })
  const refused = queue.map(({ next, sawSigned }) => {
    const no = unsignsUnseen({ was: server, next, sawSigned })
    if (!no) server = next
    return no
  })
  return { server, refused: refused.filter(Boolean).length }
}

test("iPad queue: Oliver's own saves always go through, in any order", () => {
  assert.deepEqual(replay("todo", "todo", ["signed", "later"]), { server: "later", refused: 0 })
  assert.deepEqual(replay("todo", "todo", ["signed", "no", "signed"]), { server: "signed", refused: 0 })
  assert.deepEqual(replay("todo", "todo", ["later", "signed"]), { server: "signed", refused: 0 })
  assert.deepEqual(replay("signed", "signed", ["no", "later", "signed"]), { server: "signed", refused: 0 })
})

test("iPad queue: a business that signed by link stays signed unless Oliver signs it again", () => {
  assert.deepEqual(replay("signed", "todo", ["later"]), { server: "signed", refused: 1 })
  assert.deepEqual(replay("signed", "later", ["no", "later"]), { server: "signed", refused: 2 })
  assert.deepEqual(replay("signed", "todo", ["later", "signed"]), { server: "signed", refused: 1 })
  // A save queued by an older page has no sawSigned, so it counts as not seen.
  assert.ok(unsignsUnseen({ was: "signed", next: "later", sawSigned: false }))
})

// Source checks: the public surface stays as small as it is today.

test("the iPad says what it was showing, and saveSignOn checks it before it writes", () => {
  assert.match(read("src", "components", "kitchen", "GmCouncil.tsx"), /\n\s+sawSigned: row\.status === "signed",\n/)
  const save = read("src", "lib", "actions", "council.ts").split("export async function saveSignOn(")[1].split("\nexport ")[0]
  const check = save.indexOf("unsignsUnseen({ was: existing.status, next: input.status, sawSigned: input.sawSigned === true })")
  assert.ok(check > 0)
  assert.ok(check < save.indexOf("$transaction("))
  // The write tests it again, and only that one miss is answered quietly. Any other error still throws.
  assert.ok(save.includes('...(mustBeUnsigned ? { status: { not: "signed" } } : {})'))
  assert.match(save, /if \(mustBeUnsigned && [^\n]*\?\.code === "P2025"\) return null\n\s+throw e\n/)
})

test("a save refused because the business signed leaves no draft to cover the owner's answers", () => {
  const pad = read("src", "components", "kitchen", "GmCouncil.tsx")
  assert.match(pad, /if \(r\.code !== "signed-since"\) writeJson\(draftKey\(row\.id\), fields\)/)
  assert.match(pad, /signedSince: r\.code === "signed-since"/)
})

const read = (...p: string[]) => fs.readFileSync(path.join(process.cwd(), ...p), "utf8")

test("link fields are every sign-on field except the note", () => {
  assert.deepEqual([...LINK_FIELDS, "note"].sort(), [...FIELD_NAMES].sort())
})

test("no two listed businesses share a link name, so a link can only sign its own", () => {
  const sql = read("prisma", "migrations", "20261113160000_council_sign_on", "migration.sql")
  const names = [...sql.matchAll(/^\s*\('seed-[a-z0-9-]+', '((?:[^']|'')*)'/gm)].map((m) => m[1].replace(/''/g, "'"))
  assert.equal(names.length, 45)
  assert.equal(new Set(names.map(matchKey)).size, names.length)
})

test("council-link.ts exposes one public action, with no delete or unguarded write", () => {
  const src = read("src", "lib", "actions", "council-link.ts")
  assert.match(src, /^"use server"\n/)
  // Every function exported from a "use server" file can be called by anyone.
  assert.deepEqual([...src.matchAll(/^export (?!interface |type )(.*?)\(/gm)].map((m) => m[1]), ["async function signByLink"])
  assert.doesNotMatch(src, /\.(update|upsert|delete|deleteMany|createMany|\$executeRaw\w*)\(/)
  assert.doesNotMatch(src, /\bdb\.councilSignOn(Event)?\.(create|updateMany)\(/, "writes only inside $transaction")
})

test("the public page and form never reach the database or the locked GM actions", () => {
  for (const file of ["src/app/council/sign/page.tsx", "src/components/council/link-sign.tsx", "src/components/kitchen/use-signature-pad.ts"]) {
    const src = read(...file.split("/"))
    assert.doesNotMatch(src, /@\/lib\/db|@\/lib\/actions\/council"|GmCouncil|generated\/prisma/, file)
  }
  assert.match(read("src", "app", "council", "sign", "page.tsx"), /robots: \{ index: false, follow: false \}/)
})

test("/council/sign opens with no login: Caddy lets it past and middleware does not match it", () => {
  assert.match(read("Caddyfile"), /\n\t\tnot path \/council \/council\/\*\n/)
  const matcher = read("src", "middleware.ts").split("matcher: [")[1]
  assert.ok(matcher)
  const paths = [...matcher.matchAll(/"(\/[^"]*)"/g)].map((m) => m[1])
  assert.ok(paths.includes("/kitchen/:path*"), "the iPad page stays behind the staff login")
  assert.ok(paths.every((p) => !p.startsWith("/council") && !p.startsWith("/:")))
})
