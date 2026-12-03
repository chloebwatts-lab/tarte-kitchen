import { Pool, type QueryArrayConfig } from "pg"
import { ROW_LIMIT, STATEMENT_TIMEOUT_MS, checkSql, formatRows } from "@/lib/claude-ask/sql"

/**
 * Runs Ask Claude's query on its own Postgres login (ASK_DATABASE_URL, the
 * claude_ask role from migration 20261203110000_claude_ask_reader): not a
 * superuser, SELECT only, the private columns not granted at all, read only
 * by default. Its own two-connection pool, so a slow look never holds up the
 * app's pool; BEGIN READ ONLY with a statement timeout; the extended
 * protocol (one statement, no "; DELETE"); always rolled back.
 *
 * The app's own login is a superuser on the droplet, so it is never used
 * here: no ASK_DATABASE_URL, or a login that turns out to be a superuser,
 * means no query runs at all. Rules and masking in src/lib/claude-ask/sql.ts.
 */
const g = globalThis as unknown as { claudeAskPool?: Pool }

export const NOT_SET_UP = "The live data is not set up for Ask Claude on this copy of Tarte Kitchen (no read-only login). Answer from the code, and say the data could not be checked"

function pool(): Pool | null {
  const connectionString = process.env.ASK_DATABASE_URL
  if (!connectionString) return null
  if (!g.claudeAskPool) {
    const needsSsl = connectionString.includes("sslmode=require")
    g.claudeAskPool = new Pool({ connectionString, ...(needsSsl && { ssl: { rejectUnauthorized: false } }), max: 2, connectionTimeoutMillis: 8_000, idleTimeoutMillis: 60_000 })
    g.claudeAskPool.on("error", (err) => console.error("[claude-ask] idle client error", err.message))
  }
  return g.claudeAskPool
}

export async function runReadOnlyQuery(input: unknown): Promise<{ ok: boolean; text: string }> {
  const check = checkSql(input)
  if (!check.ok) return { ok: false, text: check.error }
  const p = pool()
  if (!p) return { ok: false, text: NOT_SET_UP }
  const client = await p.connect()
  try {
    await client.query("BEGIN TRANSACTION READ ONLY")
    await client.query(`SET LOCAL statement_timeout = ${STATEMENT_TIMEOUT_MS}`)
    const who = await client.query<{ super: boolean }>("SELECT rolsuper AS super FROM pg_roles WHERE rolname = session_user")
    if (who.rows[0]?.super !== false) return { ok: false, text: NOT_SET_UP }
    // queryMode "extended": a prepared statement, which Postgres refuses to hold two commands.
    const config = { text: `SELECT * FROM (${check.sql}) AS ask_q LIMIT ${ROW_LIMIT + 1}`, rowMode: "array", queryMode: "extended" } as QueryArrayConfig
    const res = await client.query(config)
    const rows = (res.rows as unknown[][]) ?? []
    const columns = res.fields.map((f) => f.name)
    const more = rows.length > ROW_LIMIT
    return { ok: true, text: formatRows(columns, more ? rows.slice(0, ROW_LIMIT) : rows, more) }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (/statement timeout/i.test(msg)) return { ok: false, text: `Query took over ${STATEMENT_TIMEOUT_MS / 1000} s. Narrow it down` }
    if (/permission denied/i.test(msg)) return { ok: false, text: `Postgres said: ${msg}. That table or column is private here: name only the columns you need (SELECT * and whole rows fail on tables with private columns), or leave it out and say so` }
    return { ok: false, text: `Postgres said: ${msg}` }
  } finally {
    await client.query("ROLLBACK").catch(() => null)
    client.release()
  }
}
