import { Pool, type QueryArrayConfig } from "pg"
import { ROW_LIMIT, STATEMENT_TIMEOUT_MS, checkSql, formatRows } from "@/lib/claude-ask/sql"

/**
 * Runs Ask Claude's query on its own two-connection pool (so a slow look
 * never holds up the app's pool), inside BEGIN READ ONLY with a statement
 * timeout, over the extended protocol (one statement, no "; DELETE"), and
 * always rolls back. Rules and masking in src/lib/claude-ask/sql.ts.
 *
 * The app's database login is a superuser on the droplet, so before the
 * query runs the transaction drops to Postgres' built-in pg_read_all_data
 * role: it can read every table and nothing else (no reading files off the
 * server, no stopping other connections, no password hashes from the
 * catalogue). If that switch fails the query does not run.
 */
const g = globalThis as unknown as { claudeAskPool?: Pool }

function pool(): Pool {
  if (!g.claudeAskPool) {
    const connectionString = process.env.DATABASE_URL
    const needsSsl = connectionString?.includes("sslmode=require")
    g.claudeAskPool = new Pool({ connectionString, ...(needsSsl && { ssl: { rejectUnauthorized: false } }), max: 2, connectionTimeoutMillis: 8_000, idleTimeoutMillis: 60_000 })
    g.claudeAskPool.on("error", (err) => console.error("[claude-ask] idle client error", err.message))
  }
  return g.claudeAskPool
}

export async function runReadOnlyQuery(input: unknown): Promise<{ ok: boolean; text: string }> {
  const check = checkSql(input)
  if (!check.ok) return { ok: false, text: check.error }
  const client = await pool().connect()
  try {
    await client.query("BEGIN TRANSACTION READ ONLY")
    await client.query(`SET LOCAL statement_timeout = ${STATEMENT_TIMEOUT_MS}`)
    const su = await client.query<{ super: boolean }>("SELECT rolsuper AS super FROM pg_roles WHERE rolname = current_user")
    if (su.rows[0]?.super) await client.query("SET LOCAL ROLE pg_read_all_data")
    // queryMode "extended": a prepared statement, which Postgres refuses to hold two commands.
    const config = { text: `SELECT * FROM (${check.sql}) AS ask_q LIMIT ${ROW_LIMIT + 1}`, rowMode: "array", queryMode: "extended" } as QueryArrayConfig
    const res = await client.query(config)
    const rows = (res.rows as unknown[][]) ?? []
    const columns = res.fields.map((f) => f.name)
    const more = rows.length > ROW_LIMIT
    return { ok: true, text: formatRows(columns, more ? rows.slice(0, ROW_LIMIT) : rows, more) }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return { ok: false, text: /statement timeout/i.test(msg) ? `Query took over ${STATEMENT_TIMEOUT_MS / 1000} s. Narrow it down` : `Postgres said: ${msg}` }
  } finally {
    await client.query("ROLLBACK").catch(() => null)
    client.release()
  }
}
