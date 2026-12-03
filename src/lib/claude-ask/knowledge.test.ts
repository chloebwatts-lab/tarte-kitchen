import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "fs"
import { tmpdir } from "os"
import path from "path"
import { READ_MAX_LINES, compactSchema, fileTree, listFiles, readFileSlice, safePath, searchCode, searchRegex, allFiles } from "./knowledge"

let root = ""
before(() => {
  root = mkdtempSync(path.join(tmpdir(), "claude-ask-knowledge-"))
  mkdirSync(path.join(root, "src/lib"), { recursive: true })
  mkdirSync(path.join(root, "src/generated/prisma"), { recursive: true })
  mkdirSync(path.join(root, "node_modules/x"), { recursive: true })
  mkdirSync(path.join(root, "prisma"), { recursive: true })
  writeFileSync(path.join(root, "src/lib/wages.ts"), "export const SUPER = 0.12\n// Publish the roster\nconst x = 1\n")
  writeFileSync(path.join(root, "src/lib/big.ts"), Array.from({ length: 700 }, (_, i) => `line ${i + 1}`).join("\n"))
  writeFileSync(path.join(root, "src/generated/prisma/client.ts"), "Publish secret generated\n")
  writeFileSync(path.join(root, "node_modules/x/index.js"), "Publish\n")
  writeFileSync(path.join(root, "prisma/schema.prisma"), "model Employee { id String }\n")
  writeFileSync(path.join(root, ".env"), "ANTHROPIC_API_KEY=sk-test\n")
  writeFileSync(path.join(root, "src/.env.local"), "X=1\n")
  writeFileSync(path.join(root, "CHANGELOG.txt"), "2026-11-13 abc1234 Roster: publish by area\n")
  writeFileSync(path.join(root, "secrets.md"), "Publish nothing here\n")
})
after(() => rmSync(root, { recursive: true, force: true }))

test("paths: relative, allowed top level only, no .., no .env, no generated or node_modules", () => {
  assert.equal(safePath(root, "src/lib/wages.ts").ok, true)
  assert.equal(safePath(root, "").ok, true)
  assert.equal(safePath(root, "CHANGELOG.txt").ok, true)
  for (const bad of ["/etc/passwd", "../x", "src/../.env", ".env", "src/.env.local", "node_modules/x/index.js", "src/generated/prisma/client.ts", "secrets.md", "C:/x", "package.json"]) {
    assert.equal(safePath(root, bad).ok, false, bad)
  }
})

test("reading a file numbers the lines and stops at the line limit", async () => {
  const small = await readFileSlice(root, "src/lib/wages.ts")
  assert.match(small, /^src\/lib\/wages\.ts \(4 lines\)\n1\texport const SUPER = 0\.12/)
  const big = await readFileSlice(root, "src/lib/big.ts")
  assert.match(big, new RegExp(`${READ_MAX_LINES}\\tline ${READ_MAX_LINES}\\n`))
  assert.match(big, /read again with start=501/)
  const slice = await readFileSlice(root, "src/lib/big.ts", 650, 652)
  assert.match(slice, /650\tline 650\n651\tline 651\n652\tline 652\n\(lines 653 to 700 not shown/)
  assert.match(await readFileSlice(root, ".env"), /Only src/)
  assert.match(await readFileSlice(root, "src/lib/nope.ts"), /No file/)
  assert.match(await readFileSlice(root, "src/lib"), /is a folder/)
})

test("listing never shows .env, node_modules or the generated client", async () => {
  const top = await listFiles(root, "")
  assert.match(top, /src\//)
  assert.match(top, /CHANGELOG\.txt/)
  assert.doesNotMatch(top, /\.env|node_modules|secrets\.md/)
  const src = await listFiles(root, "src")
  assert.doesNotMatch(src, /generated|\.env/)
})

test("search finds matches in allowed files only, case-insensitive, bad regex searched as text", async () => {
  const hits = await searchCode(root, "publish")
  assert.match(hits, /src\/lib\/wages\.ts:2: \/\/ Publish the roster/)
  assert.match(hits, /CHANGELOG\.txt:1:/)
  assert.doesNotMatch(hits, /generated|node_modules|secrets\.md/)
  assert.match(await searchCode(root, "publish", "CHANGELOG.txt"), /^1 match/)
  assert.match(await searchCode(root, "zzz-not-there"), /No matches/)
  assert.match(await searchCode(root, "x", ".env"), /Only src/)
  assert.equal(searchRegex("roster(").test("the roster( thing"), true)
})

test("the file tree groups files by folder", async () => {
  const files = await allFiles(root)
  assert.deepEqual(files, ["CHANGELOG.txt", "prisma/schema.prisma", "src/lib/big.ts", "src/lib/wages.ts"])
  assert.equal(fileTree(files), "./: CHANGELOG.txt\nprisma/: schema.prisma\nsrc/lib/: big.ts, wages.ts")
})

test("the schema for the prompt keeps every model and field and drops the notes", () => {
  const schema = [
    "// ============",
    "// SECTION",
    "/// Supplier notes",
    "model Supplier {",
    "  id    String @id @default(cuid())",
    "  url   String @default(\"https://x.example/a\") // trailing note",
    "",
    "  @@map(\"supplier\")",
    "}",
  ].join("\n")
  assert.equal(compactSchema(schema), 'model Supplier {\n id String @id @default(cuid())\n url String @default("https://x.example/a")\n @@map("supplier")\n}')
})

test("the allow list never opens package.json, .env or the repo's other files", () => {
  for (const bad of ["package.json", "Dockerfile", ".env.local", "scripts/deploy.sh", "docker-compose.yml", "Caddyfile"]) assert.equal(safePath(root, bad).ok, false, bad)
  assert.equal(safePath(root, "AGENTS.md").ok, true)
})
