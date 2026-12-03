/**
 * Ask Claude's look at the live data: one SELECT at a time, checked here and
 * then run (src/lib/claude-ask/sql-run.ts) on its own Postgres login,
 * claude_ask, which is not a superuser, can only SELECT, cannot see the
 * private columns at all (column grants, migration
 * 20261203110000_claude_ask_reader) and runs inside a READ ONLY transaction
 * with a short timeout, over the extended protocol so a second statement can
 * never ride along. The checks below are the second wall, and they keep the
 * answers tidy: Postgres is the first.
 *
 * Chloe and Shawna can see almost everything in the app anyway. What never
 * reaches an answer (Chloe, 18 Nov 2026 and 3 Dec 2026):
 *   - credentials: passwords and their hashes, PINs, tokens, API keys,
 *     cookies, push keys and anything encrypted. Blocked by column name in
 *     the query, masked by column name in what comes back (inside JSON too),
 *     and any long key-like string or bcrypt hash in any cell is masked
 *     whatever its column is called;
 *   - profit: the P&L, net profit and margins are Chloe's alone. Columns
 *     named for profit or margin (a dish's gross profit, say) are blocked
 *     and masked the same way; food cost and food cost % stay open;
 *   - signatures and photos (huge, and not words);
 *   - the database's own insides (pg_ functions and tables, settings,
 *     functions that run a query held in a string).
 */

export const SQL_MAX = 4000
export const ROW_LIMIT = 200
export const RESULT_MAX_CHARS = 24_000
export const CELL_MAX = 400
export const STATEMENT_TIMEOUT_MS = 8000

/// Columns never sent to Claude, by name. Matched on the column a query
/// asks for and on every column (or JSON key) that comes back.
export const PRIVATE_COLUMNS = [
  "hashedPassword",
  "passwordHash",
  "accessToken",
  "refreshToken",
  "replyToken",
  "token",
  "cookie",
  "endpoint",
  "p256dh",
  "auth",
  "pin",
  "textHash",
  "signature",
  "signatureImg",
  "guardianSignatureImg",
  "dataUrl",
  "grossProfit",
]
const PRIVATE_SET = new Set(PRIVATE_COLUMNS.map((c) => c.toLowerCase()))
/// "profit" but not "profiterole" (a pastry, Chloe would want those found).
const PROFIT_RE = /profit(?!erole)|margin/i
const PRIVATE_RE = /(hash|token|secret|password|passcode|apikey|api_key|cookie|cipher|encrypted|dataurl|signatureimg|sensitive)$/i

/** Whether a column's value stays out of an answer. */
export function isPrivateColumn(name: string): boolean {
  return PRIVATE_SET.has(name.toLowerCase()) || PRIVATE_RE.test(name) || PROFIT_RE.test(name)
}

/// A private column named in the query itself, quoted or not ("pin", e."accessToken").
const NAMED_PRIVATE_RE = new RegExp(`(^|[^A-Za-z0-9_])"?(${PRIVATE_COLUMNS.join("|")})"?(?![A-Za-z0-9_])`, "i")
/// Any identifier in the query that looks like a private column ("netProfit", "apiSecret").
const IDENT_RE = /"([^"]+)"|\b([A-Za-z_][A-Za-z0-9_]*)\b/g

/// The database's insides and anything that runs a query held in a string:
/// pg_read_file, pg_terminate_backend, current_setting, query_to_xml, ts_stat,
/// dblink, lo_import ... Quoted or not, straight after a keyword or not.
const SYSTEM_RE = /(?<![A-Za-z0-9_$])((pg_[a-z0-9_]*)|lo_[a-z0-9_]+|dblink[a-z0-9_]*|set_config|current_setting|(query|table|cursor|schema|database)_to_xml[a-z_]*|xpath[a-z_]*|ts_stat|ts_rewrite|information_schema)/i
/// Unicode-escaped names (U&"pg\005fauthid") hide any name from the checks,
/// and dollar quotes or E'' strings fool the strip of text in quotes below.
const ESCAPED_NAME_RE = /\bu&\s*["']|\buescape\b|\$[A-Za-z0-9_]*\$|(^|[^A-Za-z0-9_'])[eE]'/i
/// Writes, even where Postgres would refuse them anyway (WITH ... DELETE, SELECT INTO).
const WRITE_RE = /\b(insert|update|delete|merge|truncate|alter|drop|create|grant|revoke|into)\b/i
/// Text in single quotes, so a word inside a search ('%hash brown%') is not taken for a column.
const STRING_RE = /'(?:[^']|'')*'/g

/**
 * The query, cleaned, or why it can't run. One statement, SELECT or WITH,
 * no semicolons inside, no comments (they hide what a query does), none of
 * the private columns by name and nothing from the database's insides.
 */
export function checkSql(input: unknown): { ok: true; sql: string } | { ok: false; error: string } {
  let sql = typeof input === "string" ? input.trim() : ""
  sql = sql.replace(/;\s*$/, "").trim()
  if (!sql) return { ok: false, error: "Empty query" }
  if (sql.length > SQL_MAX) return { ok: false, error: `Query over ${SQL_MAX} characters. Ask for less at once` }
  if (sql.includes(";")) return { ok: false, error: "One statement only, no semicolons" }
  if (/--|\/\*/.test(sql)) return { ok: false, error: "No comments in the query" }
  if (!/^(select|with)\b/i.test(sql)) return { ok: false, error: "Read-only: SELECT (or WITH ... SELECT) only" }
  if (ESCAPED_NAME_RE.test(sql)) return { ok: false, error: "Write names and text plainly: no U& names, $$ quotes or E'' strings" }
  const sys = SYSTEM_RE.exec(sql)
  if (sys) return { ok: false, error: `"${sys[1]}" is not available here. Ask about the app's own tables` }
  const outsideStrings = sql.replace(STRING_RE, "''")
  const write = WRITE_RE.exec(outsideStrings)
  if (write) return { ok: false, error: `Read-only: no ${write[1].toUpperCase()} anywhere in the query` }
  const named = NAMED_PRIVATE_RE.exec(sql)
  if (named) return { ok: false, error: privateRefusal(named[2]) }
  for (const m of sql.matchAll(IDENT_RE)) {
    const ident = m[1] ?? m[2]
    if (ident && PROFIT_RE.test(ident)) return { ok: false, error: privateRefusal(ident) }
  }
  for (const m of outsideStrings.matchAll(IDENT_RE)) {
    const ident = m[1] ?? m[2]
    if (ident && isPrivateColumn(ident)) return { ok: false, error: privateRefusal(ident) }
  }
  return { ok: true, sql }
}

function privateRefusal(name: string): string {
  if (PROFIT_RE.test(name)) return `"${name}" is profit, which only Chloe sees. Leave it out and say so`
  return `"${name}" is private and never shown here. Point her to the screen in the app instead`
}

// ----------------------------------------------------------------------
// Masking what comes back
// ----------------------------------------------------------------------

/// A bcrypt hash ($2b$10$...), wherever it sits.
const BCRYPT_RE = /\$2[abxy]?\$\d{2}\$[./A-Za-z0-9]{40,}/g
/// A long run of key-like characters with letters and digits mixed: an API
/// key, an encrypted token, a hex digest. Web links are left alone.
const KEYLIKE_RE = /[A-Za-z0-9+/=_\-.:$]{40,}/g
const SECRET_PREFIX_RE = /\b(sk-ant-[A-Za-z0-9_-]+|ya29\.[A-Za-z0-9_.-]+|Bearer\s+[A-Za-z0-9._~+/=-]{16,})/g

function keyLike(run: string): boolean {
  if (run.includes("://")) return false
  return /[0-9]/.test(run) && /[A-Za-z]/.test(run)
}

/** A string with every hash, key or token in it replaced by [private]. */
export function maskSecrets(s: string): string {
  return s
    .replace(BCRYPT_RE, "[private]")
    .replace(SECRET_PREFIX_RE, "[private]")
    .replace(KEYLIKE_RE, (run) => (keyLike(run) ? "[private]" : run))
}

/** JSON with private keys masked at any depth. */
function maskJson(v: unknown, depth = 0): unknown {
  if (v == null) return v
  if (depth > 8) return typeof v === "object" ? "[cut]" : v
  if (Array.isArray(v)) return v.map((x) => maskJson(x, depth + 1))
  if (typeof v === "object") {
    const out: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = isPrivateColumn(k) ? (x == null ? null : "[private]") : maskJson(x, depth + 1)
    return out
  }
  return v
}

/** One value as text for Claude: dates as ISO, long text cut, private columns and secrets hidden. */
export function cellText(column: string, value: unknown): string | number | boolean | null {
  if (isPrivateColumn(column)) return value == null ? null : "[private]"
  if (value == null) return null
  if (typeof value === "number" || typeof value === "boolean") return value
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString()
  if (typeof value === "bigint") return value.toString()
  let s: string
  if (typeof value === "string") {
    s = value
    const t = s.trimStart()
    if (t.startsWith("{") || t.startsWith("[")) {
      try {
        s = JSON.stringify(maskJson(JSON.parse(s)))
      } catch {
        /* not JSON after all */
      }
    }
  } else if (Buffer.isBuffer(value)) {
    return `[${value.length} bytes]`
  } else {
    s = JSON.stringify(maskJson(value))
  }
  if (s.startsWith("data:")) return `[file, ${s.length} chars]`
  s = maskSecrets(s.replace(/data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, "[file]"))
  return s.length > CELL_MAX ? `${s.slice(0, CELL_MAX)}... (${s.length} chars)` : s
}

/**
 * Rows as compact JSON lines for Claude, column names once at the top.
 * Stops at RESULT_MAX_CHARS and says how many rows it left out.
 */
export function formatRows(columns: string[], rows: unknown[][], more: boolean): string {
  if (!rows.length) return `columns: ${JSON.stringify(columns)}\n(no rows)`
  const out: string[] = [`columns: ${JSON.stringify(columns)}`]
  let size = out[0].length
  let shown = 0
  for (const r of rows) {
    const line = JSON.stringify(columns.map((c, i) => cellText(c, r[i])))
    if (size + line.length + 1 > RESULT_MAX_CHARS) break
    out.push(line)
    size += line.length + 1
    shown++
  }
  const left = rows.length - shown
  if (left > 0) out.push(`(${left} more rows not shown: ask for fewer columns or rows)`)
  else if (more) out.push(`(stopped at ${ROW_LIMIT} rows: add a WHERE or an aggregate)`)
  return out.join("\n")
}
