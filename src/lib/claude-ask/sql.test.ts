import { test } from "node:test"
import assert from "node:assert/strict"
import { CELL_MAX, RESULT_MAX_CHARS, ROW_LIMIT, cellText, checkSql, formatRows, isPrivateColumn, maskSecrets } from "./sql"

const ok = (sql: string) => {
  const r = checkSql(sql)
  assert.equal(r.ok, true, `expected ok: ${sql} -> ${r.ok ? "" : r.error}`)
  return r.ok ? r.sql : ""
}
const refused = (sql: unknown) => assert.equal(checkSql(sql).ok, false, `expected refused: ${String(sql)}`)

test("plain SELECT and WITH queries are allowed, a trailing semicolon is dropped", () => {
  assert.equal(ok(`SELECT "name" FROM "Supplier" WHERE "isActive" LIMIT 5;`), `SELECT "name" FROM "Supplier" WHERE "isActive" LIMIT 5`)
  ok(`with t as (select "supplierId", sum("total") s from "Invoice" group by 1) select * from t`)
  ok(`  select ("createdAt" at time zone 'UTC') at time zone 'Australia/Brisbane' from "WasteEntry" limit 3  `)
  ok(`SELECT "name", "foodCostPercentage", "sellingPrice", "totalCost" FROM "Dish" WHERE "venue" = 'BURLEIGH' LIMIT 20`)
  ok(`SELECT "venue", "grossWages", "cogsPct", "revenueExGst" FROM "LabourWeekActual" ORDER BY "weekStartWed" DESC LIMIT 4`)
  ok(`SELECT "key", "value" FROM "AppSetting" WHERE "key" = 'managerQuietStaff'`)
  // A pastry, not profit.
  ok(`SELECT "name" FROM "Dish" WHERE "name" ILIKE '%profiterole%'`)
})

test("anything that is not one SELECT is refused", () => {
  refused("")
  refused(null)
  refused(`UPDATE "Ingredient" SET "purchasePrice" = 0`)
  refused(`DELETE FROM "Invoice"`)
  refused(`insert into "Supplier" values (1)`)
  refused(`DROP TABLE "Dish"`)
  refused(`SELECT 1; DELETE FROM "Invoice"`)
  // Breaking out of the wrapper: SELECT * FROM (<sql>) AS ask_q
  refused(`SELECT 1) _q; COMMIT; DELETE FROM "Invoice"; SELECT * FROM (SELECT 1`)
  refused(`SELECT 1 -- ; drop`)
  refused(`SELECT /* hidden */ 1`)
  refused(`select 1;;`)
  refused("x".repeat(5000))
})

test("credentials cannot be asked for by name, quoted or not", () => {
  refused(`SELECT "hashedPassword" FROM "User"`)
  refused(`SELECT u.hashedPassword FROM "User" u`)
  refused(`SELECT "accessToken" FROM "XeroConnection"`)
  refused(`SELECT "refreshToken" FROM "GmailConnection"`)
  refused(`SELECT cookie FROM "UberEatsConnection"`)
  refused(`SELECT "p256dh", "auth" FROM "GmPushSub"`)
  refused(`SELECT "signatureImg" FROM "ConfidentialityDeed"`)
  refused(`SELECT "replyToken" FROM "GoogleReview"`)
  refused(`SELECT "apiSecret" FROM "x"`)
  // Names that only start the same way are fine.
  ok(`SELECT "tokenExpiresAt", "lastSyncAt", "lastError" FROM "XeroConnection" LIMIT 1`)
  ok(`SELECT "authorName" FROM "GoogleReview" LIMIT 1`)
  ok(`SELECT "spinach" FROM "x"`)
})

test("profit is Chloe's alone: profit and margin columns are refused by name", () => {
  refused(`SELECT "name", "grossProfit" FROM "Dish"`)
  refused(`SELECT grossprofit FROM "Dish"`)
  refused(`SELECT "netProfit" FROM "x"`)
  refused(`SELECT "sellingPrice" - "totalCost" AS margin FROM "Dish"`)
  refused(`SELECT "sellingPrice" - "totalCost" AS "profit" FROM "Dish"`)
  assert.match((checkSql(`SELECT "grossProfit" FROM "Dish"`) as { error: string }).error, /only Chloe/)
})

test("the database's insides and query-in-a-string functions are refused", () => {
  refused(`SELECT pg_read_file('PG_VERSION')`)
  refused(`SELECT * FROM pg_authid`)
  refused(`SELECT "rolpassword" FROM pg_catalog.pg_authid`)
  refused(`SELECT pg_terminate_backend(123)`)
  refused(`SELECT * FROM pg_stat_activity`)
  refused(`SELECT current_setting('data_directory')`)
  refused(`SELECT set_config('role', 'tarte', true)`)
  refused(`SELECT query_to_xml('select * from "User"', true, false, '')`)
  refused(`SELECT * FROM dblink('x', 'y') AS t(a int)`)
  refused(`SELECT lo_import('/etc/passwd')`)
  refused(`SELECT * FROM information_schema.tables`)
  refused(`SELECT $tag$x$tag$ AS a`)
  // A plain one-letter search still runs.
  ok(`SELECT "name" FROM "Dish" WHERE "name" ILIKE 'e' LIMIT 1`)
})

test("private columns are spotted by name in results", () => {
  for (const c of ["hashedPassword", "passwordHash", "managerPasswordHash", "accessToken", "refreshToken", "cookie", "p256dh", "auth", "endpoint", "signatureImg", "guardianSignatureImg", "grossProfit", "netProfit", "profitMargin", "clientSecret", "pin"]) assert.equal(isPrivateColumn(c), true, c)
  for (const c of ["name", "tokenExpiresAt", "authorName", "foodCostPercentage", "sellingPrice", "totalCost", "status", "payRate", "profiteroles"]) assert.equal(isPrivateColumn(c), false, c)
})

test("secrets are masked in any cell, whatever the column is called", () => {
  const bcrypt = "$2b$10$abcdefghijklmnopqrstuvABCDEFGHIJKLMNOPQRSTUVWXYZ01234"
  assert.equal(cellText("value", bcrypt), "[private]")
  assert.equal(cellText("v", `hash is ${bcrypt} ok`), "hash is [private] ok")
  assert.equal(maskSecrets("key sk-ant-api03-AbCdEf_123-xyz here"), "key [private] here")
  assert.equal(maskSecrets("Authorization: Bearer abcdefghijklmnop1234"), "Authorization: [private]")
  // An encrypted token (iv:tag:data hex) under an innocent alias.
  assert.equal(cellText("x", "a1b2c3d4e5f60718293a4b5c:d6e7f8091a2b3c4d5e6f7081:9a8b7c6d5e4f3a2b1c0d"), "[private]")
  // Words, sentences, links and ids stay.
  assert.equal(cellText("note", "Bidfood delivered 3 cartons of Anchor butter 5kg"), "Bidfood delivered 3 cartons of Anchor butter 5kg")
  assert.equal(cellText("url", "https://kitchen.tarte.com.au/kitchen/managers/improve?tab=1234567890abcdef"), "https://kitchen.tarte.com.au/kitchen/managers/improve?tab=1234567890abcdef")
  assert.equal(cellText("id", "cmiq9x2ab0001l70812345678"), "cmiq9x2ab0001l70812345678")
  assert.equal(cellText("note", "link=https://kitchen.tarte.com.au/kitchen/managers/improve/file/cmiq9x2ab0001l70812345678"), "link=https://kitchen.tarte.com.au/kitchen/managers/improve/file/cmiq9x2ab0001l70812345678")
})

test("JSON is masked by key at any depth, whether it comes back as an object or as text", () => {
  const row = { id: "x1", accessToken: "enc:abc", nested: { refreshToken: "r", ok: 1, list: [{ hashedPassword: "h", name: "Mia" }] }, grossProfit: 12.5 }
  const out = cellText("row_to_json", row) as string
  assert.doesNotMatch(out, /enc:abc|"r"|"h"|12\.5/)
  assert.match(out, /"accessToken":"\[private\]"/)
  assert.match(out, /"name":"Mia"/)
  const asText = cellText("j", JSON.stringify(row)) as string
  assert.doesNotMatch(asText, /enc:abc|12\.5/)
})

test("cells: private hidden, dates as ISO, long text and files cut down", () => {
  assert.equal(cellText("accessToken", "abc"), "[private]")
  assert.equal(cellText("accessToken", null), null)
  assert.equal(cellText("createdAt", new Date("2026-12-03T00:00:00.000Z")), "2026-12-03T00:00:00.000Z")
  assert.equal(cellText("n", 3), 3)
  assert.equal(cellText("ok", true), true)
  assert.equal(cellText("big", BigInt(12)), "12")
  assert.match(String(cellText("photo", "data:image/jpeg;base64,AAAA")), /^\[file, \d+ chars\]$/)
  const long = cellText("notes", "a b ".repeat(CELL_MAX)) as string
  assert.ok(long.startsWith("a b a b"))
  assert.match(long, /chars\)$/)
  assert.equal(cellText("meta", { a: 1 }), '{"a":1}')
})

test("rows come back as JSON lines with the columns once, and say when they stop", () => {
  assert.match(formatRows(["a"], [], false), /no rows/)
  const two = formatRows(["name", "accessToken"], [["Xero", "enc"], ["Gmail", null]], false)
  assert.equal(two, 'columns: ["name","accessToken"]\n["Xero","[private]"]\n["Gmail",null]')
  assert.match(formatRows(["a"], [[1]], true), new RegExp(`stopped at ${ROW_LIMIT} rows`))
  const many = Array.from({ length: 200 }, () => ["x y ".repeat(80)])
  const out = formatRows(["t"], many, false)
  assert.ok(out.length <= RESULT_MAX_CHARS + 200)
  assert.match(out, /more rows not shown/)
})
