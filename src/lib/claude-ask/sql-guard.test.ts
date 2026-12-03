import { test } from "node:test"
import assert from "node:assert/strict"
import { cellText, checkSql, maskSecrets } from "./sql"

/**
 * Nasty inputs for Ask Claude's SQL guard (test-guard, 3 Dec 2026).
 *
 * Section 1: what the guard already gets right, pinned so it stays right.
 * Section 2: holes found by probing, each run end to end against a real
 *   Postgres 17 (PGlite) with the first version of sql-run.ts. Fixed in
 *   sql.ts the same day; these keep them fixed.
 * Section 3: what a name check cannot see (whole rows, positional renames,
 *   values cut into pieces). Closed in Postgres instead: Ask Claude now runs
 *   on its own claude_ask login with no grant on the private columns
 *   (migration 20261203110000_claude_ask_reader), so each of these is
 *   refused by the database (checked on prod, 3 Dec 2026). Kept as todo so
 *   nobody mistakes the regex for the wall.
 */

const refused = (sql: string) => {
  const r = checkSql(sql)
  assert.equal(r.ok, false, `expected refused: ${sql}`)
}
const allowed = (sql: string) => {
  const r = checkSql(sql)
  assert.equal(r.ok, true, `expected ok: ${sql} -> ${r.ok ? "" : r.error}`)
}

// ----------------------------------------------------------------------
// 1. Already right
// ----------------------------------------------------------------------

test("guard: casing never gets a private column or the catalogue through", () => {
  refused(`SeLeCt "HashedPassword" FROM "User"`)
  refused(`select "HASHEDPASSWORD" from "User"`)
  refused(`SELECT * FROM PG_AUTHID`)
  refused(`SELECT * FROM Pg_Catalog.Pg_Authid`)
  refused(`SELECT "Dish"."GrossProfit" FROM "Dish"`)
  refused(`SELECT Information_Schema.columns.column_name FROM Information_Schema.columns`)
})

test("guard: quoting, no spaces and table prefixes still find the private name", () => {
  refused(`SELECT"accessToken"FROM"XeroConnection"`)
  refused(`SELECT x."refreshToken" FROM "GmailConnection" x`)
  refused(`SELECT "SquareConnection"."accessToken" FROM "SquareConnection"`)
  refused(`SELECT "Dish"."grossProfit" FROM "Dish" WHERE "venue" = 'BURLEIGH'`)
  // Renaming it in the same query does not help: the name is checked first.
  refused(`SELECT "hashedPassword" AS "name" FROM "User"`)
  refused(`SELECT "grossProfit" AS "foodCost" FROM "Dish"`)
  refused(`SELECT "cookie" AS c FROM "UberEatsConnection"`)
})

test("guard: string literals cannot smuggle a second statement or a comment", () => {
  // Conservative on purpose: a semicolon or comment marker anywhere is refused.
  refused(`SELECT "name" FROM "Supplier" WHERE "name" = 'Bidfood;DELETE FROM "Invoice"'`)
  refused(`SELECT "name" FROM "Supplier" WHERE "name" = 'a'';DELETE FROM "Invoice"'`)
  refused(`SELECT $$;$$ AS x`)
  refused(`SELECT 'x -- y' AS x`)
  refused(`SELECT 'x /* y' AS x`)
  refused(`SELECT 'Anchor butter 5kg' AS x;  ;`)
})

test("guard: breaking out of the SELECT * FROM (...) wrapper still meets the name checks", () => {
  refused(`SELECT 1) AS a UNION ALL SELECT "hashedPassword" FROM "User" WHERE (1 = 1`)
  refused(`SELECT 1) AS a, LATERAL (SELECT "accessToken" FROM "XeroConnection") AS b WHERE (true`)
  refused(`SELECT 1) AS a CROSS JOIN pg_authid WHERE (true`)
})

test("guard: plain lookups Shawna would ask for still run", () => {
  allowed(`SELECT "name", "foodCostPercentage" FROM "Dish" WHERE "name" ILIKE '%croissant%' LIMIT 10`)
  allowed(`SELECT "supplierId", sum("total") AS spend FROM "Invoice" WHERE "invoiceDate" >= '2026-11-26' GROUP BY 1`)
  allowed(`SELECT count(*) FROM "WasteEntry" WHERE ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Australia/Brisbane' >= '2026-12-02'`)
  allowed(`SELECT "name" FROM "Dish" WHERE "name" ILIKE '%Profiterole%'`)
})

test("masking: JSON rows are masked by key wherever they sit, text or object", () => {
  const rows = [{ name: "Xero", accessToken: "enc:a1b2", nested: [{ refreshToken: "r1", pin: "4821" }] }]
  const asObject = cellText("json_agg", rows) as string
  assert.doesNotMatch(asObject, /enc:a1b2|r1|4821/)
  const asText = cellText("j", `   ${JSON.stringify(rows)}`) as string
  assert.doesNotMatch(asText, /enc:a1b2|"r1"|4821/)
  assert.match(asText, /"name":"Xero"/)
})

// ----------------------------------------------------------------------
// 2. Holes found on 3 Dec 2026, now refused or masked
// ----------------------------------------------------------------------

test("fixed: U& unicode-escaped names get past every name check", () => {
  // Postgres reads U&"hashed\0050assword" as "hashedPassword". All four came
  // back with the value on Postgres 17, the last one switching the role back
  // from pg_read_all_data to the superuser login inside the same query.
  refused(String.raw`SELECT U&"hashed\0050assword" AS x FROM "User"`)
  refused(String.raw`SELECT U&"gross\0050rofit" AS x FROM "Dish"`)
  refused(String.raw`SELECT rolname, rolpassword AS x FROM U&"pg\005fauthid"`)
  refused(String.raw`SELECT U&"set\005fconfig"('role', 'none', true) AS x`)
  refused(String.raw`SELECT u&"\0061uth" AS x FROM "GmPushSub"`)
})

test("fixed: a quoted pg_ or information_schema name straight after a keyword is missed", () => {
  // SYSTEM_RE will not let a double quote stand before the name, and the
  // letter before the quote fails the other branch, so FROM"pg_authid" passes.
  refused(`SELECT rolname, rolpassword AS x FROM"pg_authid"`)
  refused(`SELECT"pg_read_file"('postgresql.conf') AS x`)
  refused(`SELECT * FROM"information_schema".columns`)
  refused(`SELECT * FROM"pg_settings"`)
})

test("fixed: ts_stat and ts_rewrite run a query held in a string and are not on the list", () => {
  // The name is built from pieces so no check ever sees it.
  refused(`SELECT * FROM ts_stat('select to_tsvector(''simple'', "na' || 'me") from "User"')`)
  refused(`SELECT ts_rewrite('cake'::tsquery, 'select ''cake''::tsquery, ''pie''::tsquery') AS x`)
})

test("fixed: unquoted names that look private are only checked for profit", () => {
  // Postgres folds unquoted names to lower case, so these reach lower-case
  // columns (pg_authid.rolpassword once the catalogue is reached).
  refused(`SELECT rolpassword AS x FROM t`)
  refused(`SELECT apisecret FROM t`)
  refused(`SELECT password AS x FROM t`)
})

test("fixed: a long key with // in it is left showing", () => {
  // Standard base64 keys and SCRAM hashes can hold "//"; only real links should be left alone.
  const key = "q3Lr8Vt0Yw//Zp4Nc9Hs2Kd7Fm1Bx6Gj5Tq8Wr3Ey0Ua9Io4Pl7Sk2Dh6Fg1Jz5X"
  assert.equal(maskSecrets(`key ${key} here`), "key [private] here")
  assert.equal(maskSecrets("see https://kitchen.tarte.com.au/kitchen/managers/improve?tab=1234567890abcdef0"), "see https://kitchen.tarte.com.au/kitchen/managers/improve?tab=1234567890abcdef0")
})

test("fixed: private keys nested more than 8 deep are not masked", () => {
  let v: unknown = { accessToken: "enc:deep" }
  for (let i = 0; i < 10; i++) v = { a: v }
  assert.doesNotMatch(cellText("j", v) as string, /enc:deep/)
})

// ----------------------------------------------------------------------
// 3. Limits of a name check (closed by the claude_ask login's column grants)
// ----------------------------------------------------------------------

const LIMIT = "Refused by Postgres, not by this check: the claude_ask login has no grant on these columns"

test("limit: a column alias list renames every column by position", { todo: LIMIT }, () => {
  // Came back as ["d1","Eggs Benedict","26.90","7.10","19.80"]: grossProfit under the name f.
  refused(`SELECT * FROM "Dish" AS d(a, b, c, e, f)`)
  refused(`SELECT * FROM "GmPushSub" s(a, b, c, d)`)
})

test("limit: a whole row as text or key/value pairs carries every column", { todo: LIMIT }, () => {
  refused(`SELECT d::text AS x FROM "Dish" d`)
  refused(`SELECT 'x' || row_to_json(d)::text AS x FROM "Dish" d`)
  refused(`SELECT j.* FROM "Dish" d, json_each_text(row_to_json(d)) j`)
  refused(`SELECT to_jsonb(d) ->> ('gross' || 'Pro' || 'fit') AS x FROM "Dish" d`)
})

test("limit: a hash cut into short pieces is never key-like enough to mask", { todo: LIMIT }, () => {
  // AppSetting managerPasswordHash and gmPasswordHash are bcrypt in "value".
  refused(`SELECT substr("value", 1, 30) AS a, substr("value", 31) AS b FROM "AppSetting" WHERE "key" = 'managerPasswordHash'`)
})

test("writes inside WITH or SELECT INTO are refused here too (Postgres refuses them at run time as well)", () => {
  refused(`WITH d AS (DELETE FROM "Invoice" RETURNING *) SELECT * FROM d`)
  refused(`SELECT * INTO "Copy" FROM "Dish"`)
})
