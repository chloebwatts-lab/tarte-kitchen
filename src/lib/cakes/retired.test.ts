import { test } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { TOOL_GROUPS } from "../staff-tools"
import { buildFeed } from "../upcoming/merge"

// Cake orders retired (Shawna, 4 Dec 2026): Pastry Orders took over. The flag
// is one line in shared.ts; everything it turns on or off sits in other files.
// These guards fail if a later change breaks the deal: website orders still
// come in quietly so the Pastry Orders cross-check keeps flagging what the
// inbox scan missed, only Cake orders' own pushes, reminders and 6am list stop.

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")

/** The source of one exported function, up to the next export. */
function body(src: string, name: string): string {
  const start = src.search(new RegExp(`export (async )?function ${name}\\(`))
  assert.ok(start >= 0, `${name} not found`)
  const next = src.indexOf("\nexport ", start + 1)
  return src.slice(start, next < 0 ? undefined : next)
}

test("retired: the cron still imports website orders (quietly) and still runs the Pastry Orders cross-check", () => {
  const route = read("src/app/api/cron/cake-orders/route.ts")
  const morningAt = route.indexOf('kind === "morning"')
  const importAt = route.indexOf("importWebsiteCakeOrders({")
  const crossAt = route.indexOf("crossCheckCakeOrders({")
  assert.ok(morningAt > 0 && importAt > morningAt && crossAt > importAt)
  assert.match(route.slice(importAt, crossAt), /quiet: CAKE_ORDERS_RETIRED/)
  // The only branch on the flag is the 6am list's early return, before the import.
  const branches = [...route.matchAll(/if\s*\(\s*!?\s*CAKE_ORDERS_RETIRED/g)].map((m) => m.index ?? -1)
  assert.equal(branches.length, 1)
  assert.ok(branches[0] > morningAt && branches[0] < importAt)
  // Reminders stop.
  assert.match(route, /dryRun \|\| CAKE_ORDERS_RETIRED \? \{ due: 0, sent: 0 \}/)
})

test("a quiet import saves orders but sends no push", () => {
  const imp = body(read("src/lib/cakes/import.ts"), "importWebsiteCakeOrders")
  const pushes = [...imp.matchAll(/send\w*Push\(|sendNotification\(/g)]
  assert.equal(pushes.length, 1)
  const at = pushes[0].index ?? -1
  assert.match(imp.slice(imp.lastIndexOf("if (", at), at), /^if \(!opts\.quiet && /)
  assert.match(imp, /db\.cakeOrder\.createMany\(/)
})

test("the cron, import and cross-check never go through the refused Cake orders actions", () => {
  for (const f of ["src/app/api/cron/cake-orders/route.ts", "src/lib/cakes/import.ts", "src/lib/pastry-orders/cross-check-run.ts"]) {
    assert.doesNotMatch(read(f), /@\/lib\/actions\/cake-orders/, f)
  }
})

test("retired: order writes are refused first thing; the alerts switch Pastry Orders uses is not", () => {
  const actions = read("src/lib/actions/cake-orders.ts")
  for (const fn of ["saveCakeOrder", "setCakeOrderStatus", "markOrderSeen"]) {
    assert.match(body(actions, fn), /^[^{]*\{\s*if \(CAKE_ORDERS_RETIRED\) return \{ ok: false, error: ARCHIVED \}/, fn)
  }
  // The flag may pick the test alert's wording and link, but never refuses the switch.
  assert.doesNotMatch(body(actions, "saveCakePush"), /if \(CAKE_ORDERS_RETIRED\) return/)
  assert.match(body(actions, "saveCakePush"), /Pastry order alerts are on/)
  assert.match(read("src/components/kitchen/PastryOrders.tsx"), /import \{ saveCakePush \} from "@\/lib\/actions\/cake-orders"/)
})

test("retired: Tarte Shifts gets no CakeOrder rows, and the guard comes before any read", () => {
  const b = body(read("src/lib/upcoming/load.ts"), "readCakePickups")
  const guard = b.indexOf("if (CAKE_ORDERS_RETIRED) return []")
  assert.ok(guard > 0 && guard < b.indexOf("db.cakeOrder"))
})

test("an empty cake list still feeds every Pastry Orders cake to Tarte Shifts", () => {
  const range = { from: "2026-12-05", to: "2026-12-19" }
  const items = buildFeed({
    range,
    invoices: [],
    calendar: [],
    cakes: [],
    pastry: [
      { id: "pastry:03041:2026-12-12", venue: "BEACH_HOUSE", date: "2026-12-12", time: "09:30", title: "Pat Placeholder, 1x Celebration cake 8in", notes: null, flagged: false },
      { id: "pastry:03044:2026-12-06", venue: "BURLEIGH", date: "2026-12-06", time: "", title: "Sam Example, 1x Cherry Pie", notes: "Needs attention: check the date", flagged: true },
    ],
    pastryOrderNumbers: ["03041", "03044"],
  })
  assert.deepEqual(
    items.map((i) => [i.id, i.kind, i.source, i.status]),
    [
      ["pastry:03044:2026-12-06", "cake", "pastry_order", "new"],
      ["pastry:03041:2026-12-12", "cake", "pastry_order", "seen"],
    ]
  )
  // Pastry Orders unreadable and the calendar down: an empty feed, not a crash.
  assert.deepEqual(buildFeed({ range, invoices: [], calendar: null, cakes: [] }), [])
})

test("retired: no tile opens the old cake list; Pastry Orders has the tile", () => {
  const hrefs = TOOL_GROUPS.flatMap((g) => [g.href, ...g.tools.map((t) => t.href)]).filter(Boolean) as string[]
  assert.ok(!hrefs.some((h) => h.startsWith("/kitchen/pastry/cakes")))
  assert.ok(hrefs.includes("/kitchen/pastry/orders"))
  const pastry = read("src/app/kitchen/pastry/page.tsx")
  assert.doesNotMatch(pastry, /href=["{`]+\/kitchen\/pastry\/cakes/)
  assert.match(pastry, /href="\/kitchen\/pastry\/orders"/)
})

test("retired: the cake page sends non-managers to Pastry Orders before loading anything, and is read only", () => {
  const page = read("src/app/kitchen/pastry/cakes/page.tsx")
  const sent = page.indexOf('redirect("/kitchen/pastry/orders")')
  assert.ok(sent > 0 && sent < page.indexOf("getCakeBoard("))
  assert.match(page, /isManagerRole\(person\.role\)/)
  assert.match(page, /readOnly=\{CAKE_ORDERS_RETIRED\}/)
})
