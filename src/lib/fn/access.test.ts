import { test } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { OWNER_PREFIXES, parseTierOverrides, tierForHref, tierWithOverrides } from "../access/tiers"

// Functions (new) is owners only until Shawna signs off the first import.
// Pages sit behind the layout, but route handlers skip layouts and server
// actions can be called by id, so each needs its own gate. These guards fail
// if a new route or action is added without one.

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")

test("no prefix bleed: only /kitchen/fn and under it are owners only", () => {
  assert.equal(tierForHref("/kitchen/fn/invoices"), "OWNER")
  assert.equal(tierForHref("/kitchen/fnord"), "STAFF")
  assert.equal(tierForHref("/kitchen/f"), "STAFF")
})

test("a tier override can never make someone an owner, so it can never open Functions", () => {
  const o = parseTierOverrides(JSON.stringify({ "Sam Sample": "OWNER", "Alex Sample": "MANAGER" }))
  assert.deepEqual(o, { "Alex Sample": "MANAGER" })
  assert.equal(tierWithOverrides("MANAGER", o, { id: "p1", name: "Sam Sample" }), "MANAGER")
})

test("every owners-only folder gates its layout with requirePage", () => {
  for (const prefix of OWNER_PREFIXES) {
    const layout = path.join("src", "app", ...prefix.split("/").filter(Boolean), "layout.tsx")
    assert.ok(read(layout).includes(`requirePage("${prefix}")`), `${layout} has no requirePage("${prefix}")`)
  }
})

test("every route handler under /kitchen/fn checks mayOpen and a manager itself", () => {
  const dir = path.join(ROOT, "src", "app", "kitchen", "fn")
  const routes: string[] = []
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.name === "route.ts") routes.push(p)
    }
  }
  walk(dir)
  assert.ok(routes.length > 0)
  for (const r of routes) {
    const src = fs.readFileSync(r, "utf8")
    assert.ok(src.includes('mayOpen("/kitchen/fn")'), `${r}: no mayOpen("/kitchen/fn")`)
    assert.ok(/me\?\.manager/.test(src), `${r}: no manager check`)
  }
})

test("every Functions server action goes through me(), and me() checks mayOpen before anything else", () => {
  const src = read("src/lib/actions/fn.ts")
  const meBody = src.slice(src.indexOf("async function me("), src.indexOf("\n}\n", src.indexOf("async function me(")))
  assert.ok(meBody.includes('mayOpen("/kitchen/fn")'), "me() does not check mayOpen")
  assert.ok(meBody.indexOf("mayOpen") < meBody.lastIndexOf("return m"), "mayOpen must run before me() hands back the person")
  const exported = [...src.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{\n\s*(.+)/g)]
  assert.equal(exported.length, src.match(/export async function /g)?.length, "an exported action was not read; widen the pattern")
  for (const [, name, first] of exported) assert.match(first, /await me\((false)?\)/, `${name} does not start with me()`)
})

test("money pages check for a manager on top of the layout", () => {
  for (const p of ["src/app/kitchen/fn/invoices/page.tsx", "src/app/kitchen/fn/review/page.tsx"]) {
    assert.ok(/me\?\.manager/.test(read(p)), `${p}: no manager check`)
  }
})
