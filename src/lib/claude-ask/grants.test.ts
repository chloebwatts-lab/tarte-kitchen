import { test } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { checkSql, isPrivateColumn } from "./sql"

/**
 * Ask Claude's login (claude_ask) only reads what Postgres grants it
 * (migration 20261203110000_claude_ask_reader). That migration took the
 * table grant off every table that had a private column on 3 Dec 2026 and
 * granted the other columns back. Tables added later get a full table grant
 * (ALTER DEFAULT PRIVILEGES), and a column added later to a fully granted
 * table is readable too, so a new token or hash column would come back
 * through SELECT * or a whole row (u::text, row_to_json) even though the
 * name check refuses it by name. Shown on Postgres 17 (PGlite) with the real
 * schema and migration: a table made after the grants with an "accessToken"
 * column returned it through l::text.
 *
 * This test fails when a private-looking column appears that the grants
 * migration did not cover, so the push stops until a migration revokes it
 * from claude_ask (and the column is added to COVERED below).
 * (test-guard, 3 Dec 2026)
 */

const read = (...p: string[]) => fs.readFileSync(path.join(process.cwd(), ...p), "utf8")

/// The private-column rule in the grants migration, as written there.
const MIGRATION_PRIVATE = (c: string) =>
  /(hash|token|secret|password|passcode|apikey|api_key|cookie|cipher|encrypted|dataurl|signature|signatureimg|signatureurl|sensitive)$/i.test(c) ||
  /^(auth|endpoint|p256dh|pin)$/i.test(c) ||
  (/profit|margin/i.test(c) && !/profiterole/i.test(c))

/// Table.column pairs the 20261203110000 migration revoked (read from the
/// real schema plus that migration, applied on PGlite, 3 Dec 2026).
const COVERED = [
  "CakePushSub.auth",
  "CakePushSub.endpoint",
  "CakePushSub.p256dh",
  // one-stop ordering reminders, 4 Dec 2026 (20261204180000_supplier_order_emails)
  "OrderPushSub.auth",
  "OrderPushSub.endpoint",
  "OrderPushSub.p256dh",
  "ConfidentialityDeed.guardianSignatureImg",
  "ConfidentialityDeed.signatureImg",
  "ConfidentialityDeed.textHash",
  "CouncilSignOn.signature",
  "CouncilSignOn.signatureUrl",
  "DeputyConnection.accessToken",
  "DeputyConnection.refreshToken",
  "Dish.grossProfit",
  "GbpConnection.accessToken",
  "GbpConnection.refreshToken",
  "GmPushSub.auth",
  "GmPushSub.endpoint",
  "GmPushSub.p256dh",
  "GmailConnection.accessToken",
  "GmailConnection.refreshToken",
  "GoogleReview.replyToken",
  "KitchenChangeRequestFile.dataUrl",
  "LightspeedConnection.accessToken",
  "LightspeedConnection.refreshToken",
  "SquareConnection.accessToken",
  "UberEatsConnection.cookie",
  "User.hashedPassword",
  "XeroConnection.accessToken",
  "XeroConnection.refreshToken",
]

const SCALARS = new Set(["String", "Int", "BigInt", "Float", "Decimal", "Boolean", "DateTime", "Json", "Bytes"])

/** Every column in prisma/schema.prisma as "Table.column", using @@map and @map names. */
function schemaColumns(schema: string): string[] {
  const enums = new Set([...schema.matchAll(/^enum\s+(\w+)\s*\{/gm)].map((m) => m[1]))
  const out: string[] = []
  for (const m of schema.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
    const body = m[2]
    const table = /@@map\("([^"]+)"\)/.exec(body)?.[1] ?? m[1]
    for (const line of body.split("\n")) {
      const f = /^\s*(\w+)\s+(\w+)(\[\])?\??(\s|$)/.exec(line)
      if (!f || line.trim().startsWith("//") || line.trim().startsWith("@@")) continue
      if (!SCALARS.has(f[2]) && !enums.has(f[2])) continue
      const column = /@map\("([^"]+)"\)/.exec(line)?.[1] ?? f[1]
      out.push(`${table}.${column}`)
    }
  }
  return out
}

test("grants: every private-looking column in the schema was revoked from claude_ask", () => {
  const cols = schemaColumns(read("prisma", "schema.prisma"))
  assert.ok(cols.length > 500, `parsed only ${cols.length} columns from schema.prisma`)
  assert.ok(cols.includes("Dish.grossProfit") && cols.includes("User.hashedPassword"), "schema parse lost known columns")
  const privateNow = cols.filter((c) => MIGRATION_PRIVATE(c.split(".")[1])).sort()
  const uncovered = privateNow.filter((c) => !COVERED.includes(c))
  assert.deepEqual(uncovered, [], `New private-looking columns are readable by claude_ask through SELECT * and whole rows: ${uncovered.join(", ")}. Add a migration that REVOKEs the table grant from claude_ask and grants the other columns back, then add them to COVERED`)
})

test("grants: the app's own private-name rule never names a column the grants left open", () => {
  // Every column sql.ts hides by name is also refused by Postgres.
  for (const c of schemaColumns(read("prisma", "schema.prisma"))) {
    const col = c.split(".")[1]
    if (isPrivateColumn(col)) assert.ok(MIGRATION_PRIVATE(col), `${c} is private in sql.ts but the grants migration rule misses it`)
  }
})

test("grants: the migration still revokes by that rule and keeps conversations and settings values private", () => {
  const sql = read("prisma", "migrations", "20261203110000_claude_ask_reader", "migration.sql")
  assert.match(sql, /REVOKE SELECT ON public\.%I FROM claude_ask/)
  assert.match(sql, /REVOKE SELECT ON public\."KitchenAskThread" FROM claude_ask/)
  assert.match(sql, /REVOKE SELECT ON public\."AppSetting" FROM claude_ask/)
  assert.match(sql, /NOSUPERUSER/)
  assert.match(sql, /CREATE ROLE claude_ask NOLOGIN/)
  assert.doesNotMatch(sql, /PASSWORD\s+'|\bWITH\s+LOGIN\b|ROLE claude_ask LOGIN/i, "the login and its password belong on the droplet, never in the public repo")
})

test("guard: legit words inside a search are not mistaken for writes or private columns", () => {
  for (const sql of [
    `SELECT "name" FROM "Dish" WHERE "name" ILIKE '%hash brown%'`,
    `SELECT "text" FROM "KitchenChangeRequest" WHERE "text" ILIKE '%delete the old%'`,
    `SELECT "text" FROM "KitchenChangeRequest" WHERE "text" ILIKE '%put it into the coolroom%'`,
    `SELECT "createdAt", "updatedAt" FROM "Supplier" LIMIT 3`,
    `SELECT "key", "value" FROM claude_ask.app_settings`,
  ]) {
    const r = checkSql(sql)
    assert.equal(r.ok, true, `${sql} -> ${r.ok ? "" : r.error}`)
  }
  for (const sql of [`SELECT "name" FROM "Dish" FOR UPDATE`, `SELECT "name" FROM "Dish" UESCAPE '!'`, `SELECT x FROM t WHERE "y" = (SELECT pg_sleep(9))`]) {
    assert.equal(checkSql(sql).ok, false, sql)
  }
})

test(
  "guard: dollar quotes and E'' strings are refused, so they cannot hide a private name from the outside-strings check",
  () => {
    assert.equal(checkSql(`SELECT $$'$$ AS a, "apiSecret" AS b, $$'$$ AS c FROM t`).ok, false)
    assert.equal(checkSql(`SELECT E'\\'' AS a, "apiSecret" AS b, '' AS c FROM t`).ok, false)
  },
)
