/**
 * Ask Claude reads the app's own source, as it is live, to answer "how does
 * this work" questions. In production the image carries a copy at
 * /app/knowledge (Dockerfile: src without the generated Prisma client,
 * prisma/schema.prisma, the notes in docs, AGENTS.md, and CHANGELOG.txt from
 * `git log` at deploy, see scripts/deploy.sh). Locally the repo root is
 * used, so the same allow list keeps .env, node_modules and everything else
 * out. Copied from Tarte Shifts (src/lib/ask/knowledge.ts there).
 */
import { promises as fs } from "fs"
import path from "path"

/// Top-level entries Claude may read. Anything else is refused.
export const ALLOWED_TOP = ["src", "prisma", "docs", "AGENTS.md", "CHANGELOG.txt"] as const
/// Folders skipped everywhere: build output, packages, the generated client, data.
const SKIP_DIRS = new Set(["node_modules", "generated", ".next", ".git", ".pgdata", "migrations"])
const TEXT_EXT = /\.(ts|tsx|js|mjs|md|prisma|txt|sql|css)$/i

export const READ_MAX_LINES = 500
export const READ_MAX_BYTES = 60_000
export const SEARCH_MAX_HITS = 60
const SEARCH_LINE_MAX = 200
const LIST_MAX = 300

export function knowledgeRoot(): string {
  return process.env.ASK_KNOWLEDGE_DIR || process.cwd()
}

/**
 * The absolute path for a path Claude asked for, or why it is refused.
 * Relative only, no "..", first part on the allow list, no .env files, no
 * skipped folders.
 */
export function safePath(root: string, rel: unknown): { ok: true; abs: string; rel: string } | { ok: false; error: string } {
  const raw = typeof rel === "string" ? rel.trim().replace(/\\/g, "/") : ""
  if (!raw || raw === "." || raw === "/") return { ok: true, abs: root, rel: "" }
  if (raw.startsWith("/") || /^[A-Za-z]:/.test(raw)) return { ok: false, error: "Use a path from the app's root, like src/lib/dates.ts" }
  const parts = raw.split("/").filter((p) => p && p !== ".")
  if (parts.some((p) => p === "..")) return { ok: false, error: "No .. in paths" }
  if (!parts.length) return { ok: true, abs: root, rel: "" }
  if (!(ALLOWED_TOP as readonly string[]).includes(parts[0])) return { ok: false, error: `Only ${ALLOWED_TOP.join(", ")} can be read` }
  if (parts.some((p) => p.startsWith(".env") || SKIP_DIRS.has(p))) return { ok: false, error: "That part of the app is not readable here" }
  const abs = path.resolve(root, ...parts)
  if (abs !== root && !abs.startsWith(root.endsWith(path.sep) ? root : root + path.sep)) return { ok: false, error: "Outside the app" }
  return { ok: true, abs, rel: parts.join("/") }
}

/** A folder's contents, folders first with a trailing slash. The root shows only the allowed entries. */
export async function listFiles(root: string, rel: unknown): Promise<string> {
  const p = safePath(root, rel)
  if (!p.ok) return p.error
  let entries: { name: string; dir: boolean }[]
  try {
    const list = await fs.readdir(p.abs, { withFileTypes: true })
    entries = list.map((e) => ({ name: e.name, dir: e.isDirectory() }))
  } catch {
    return `No folder at ${p.rel || "."}`
  }
  if (!p.rel) entries = entries.filter((e) => (ALLOWED_TOP as readonly string[]).includes(e.name))
  entries = entries.filter((e) => !e.name.startsWith(".env") && !SKIP_DIRS.has(e.name) && !e.name.startsWith("."))
  entries.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1))
  const shown = entries.slice(0, LIST_MAX).map((e) => (e.dir ? `${e.name}/` : e.name))
  const more = entries.length > LIST_MAX ? `\n(${entries.length - LIST_MAX} more)` : ""
  return shown.length ? `${p.rel || "."}:\n${shown.join("\n")}${more}` : `${p.rel || "."} is empty`
}

/** Lines start..end of a file (1-based, inclusive), numbered, capped at READ_MAX_LINES and READ_MAX_BYTES. */
export async function readFileSlice(root: string, rel: unknown, start?: unknown, end?: unknown): Promise<string> {
  const p = safePath(root, rel)
  if (!p.ok) return p.error
  if (!p.rel) return "Give a file path"
  let text: string
  try {
    const st = await fs.stat(p.abs)
    if (st.isDirectory()) return `${p.rel} is a folder. Use list_files`
    text = await fs.readFile(p.abs, "utf8")
  } catch {
    return `No file at ${p.rel}`
  }
  const lines = text.split("\n")
  const from = Math.max(1, Number.isInteger(start) ? (start as number) : 1)
  const wantTo = Number.isInteger(end) ? (end as number) : from + READ_MAX_LINES - 1
  const to = Math.min(lines.length, wantTo, from + READ_MAX_LINES - 1)
  if (from > lines.length) return `${p.rel} has only ${lines.length} lines`
  const out: string[] = []
  let bytes = 0
  let last = from - 1
  for (let n = from; n <= to; n++) {
    const line = `${n}\t${lines[n - 1]}`
    if (bytes + line.length > READ_MAX_BYTES) break
    out.push(line)
    bytes += line.length + 1
    last = n
  }
  const tail = last < lines.length ? `\n(lines ${last + 1} to ${lines.length} not shown; read again with start=${last + 1})` : ""
  return `${p.rel} (${lines.length} lines)\n${out.join("\n")}${tail}`
}

/** Every readable text file under a folder, as paths from the root. */
async function walk(root: string, relDir: string, out: string[]) {
  const abs = relDir ? path.join(root, relDir) : root
  let list
  try {
    list = await fs.readdir(abs, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of list) {
    if (e.name.startsWith(".") || SKIP_DIRS.has(e.name)) continue
    const rel = relDir ? `${relDir}/${e.name}` : e.name
    if (!relDir && !(ALLOWED_TOP as readonly string[]).includes(e.name)) continue
    if (e.isDirectory()) await walk(root, rel, out)
    else if (TEXT_EXT.test(e.name)) out.push(rel)
  }
}

export async function allFiles(root: string, under = ""): Promise<string[]> {
  const out: string[] = []
  await walk(root, under, out)
  return out.sort()
}

/** A pattern as a case-insensitive regex; an invalid one is searched for as plain text. */
export function searchRegex(pattern: string): RegExp {
  try {
    return new RegExp(pattern, "i")
  } catch {
    return new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")
  }
}

/** "path:line: text" for each line that matches, up to SEARCH_MAX_HITS. */
export async function searchCode(root: string, pattern: unknown, under?: unknown): Promise<string> {
  const pat = typeof pattern === "string" ? pattern.trim() : ""
  if (!pat) return "Give a word or pattern to search for"
  let start = ""
  if (typeof under === "string" && under.trim()) {
    const p = safePath(root, under)
    if (!p.ok) return p.error
    start = p.rel
  }
  const re = searchRegex(pat)
  const files = start && TEXT_EXT.test(start) ? [start] : await allFiles(root, start)
  const hits: string[] = []
  let total = 0
  for (const rel of files) {
    let text: string
    try {
      text = await fs.readFile(path.join(root, rel), "utf8")
    } catch {
      continue
    }
    const lines = text.split("\n")
    for (let i = 0; i < lines.length; i++) {
      if (!re.test(lines[i])) continue
      total++
      if (hits.length < SEARCH_MAX_HITS) {
        const line = lines[i].trim()
        hits.push(`${rel}:${i + 1}: ${line.length > SEARCH_LINE_MAX ? `${line.slice(0, SEARCH_LINE_MAX)}...` : line}`)
      }
    }
  }
  if (!hits.length) return `No matches for "${pat}"${start ? ` under ${start}` : ""}`
  return `${total} match${total === 1 ? "" : "es"} for "${pat}"${total > hits.length ? ` (first ${hits.length} shown; narrow with "under")` : ""}\n${hits.join("\n")}`
}

/** The app's files grouped by folder, one line each, for the system prompt. */
export function fileTree(files: string[]): string {
  const byDir = new Map<string, string[]>()
  for (const f of files) {
    const i = f.lastIndexOf("/")
    const dir = i < 0 ? "." : f.slice(0, i)
    const name = i < 0 ? f : f.slice(i + 1)
    if (!byDir.has(dir)) byDir.set(dir, [])
    byDir.get(dir)!.push(name)
  }
  return [...byDir.entries()].map(([d, names]) => `${d}/: ${names.join(", ")}`).join("\n")
}

/**
 * The schema without its comments or blank lines, for the system prompt
 * (the full file is about 140 KB, mostly notes). Claude reads
 * prisma/schema.prisma itself when it needs the notes on a model.
 */
export function compactSchema(text: string): string {
  return text
    .split("\n")
    .filter((l) => l.trim() && !/^\s*\/\//.test(l))
    .map((l) => l.replace(/\s+\/\/.*$/, "").replace(/\s+/g, " ").trimEnd())
    .join("\n")
}
