import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createClient, type Client, type InStatement } from '@libsql/client'
import covenantSeed from './covenant-seed.json'
import poolVersion from './pool-version.json'
import type { Covenant, CovenantStats } from './types'

export type SeedCovenant = {
  id: number
  series: string
  scripture: string
  reference: string
}

/**
 * The year's covenant scriptures (lib/covenant-seed.json, King James text):
 * positive prophetic promises a member can carry as their anchor for the year.
 * Each is tagged with the stream of the teaching calendar it belongs to, but
 * the pool is not a verse-per-topic map.
 */
const COVENANT_SEED = covenantSeed as SeedCovenant[]

/**
 * The pool revision (lib/pool-version.json - also read by scripts/db.mjs, so the
 * app and the CLI can never disagree). Bump it whenever the pool changes: a
 * mismatch re-syncs the whole table and clears existing selections, because a
 * new covenant year starts fresh - see `migrate()`.
 */
export const POOL_VERSION = poolVersion.version

/**
 * SQLite data layer.
 *
 * libSQL is SQLite: the same code talks to a local SQLite file in development
 * and to a hosted libSQL (Turso) database in production, which is what makes
 * one Vercel deployment enough for UI + API + data.
 *
 * Resolution order for the target database:
 *   1. TURSO_DATABASE_URL / LIBSQL_URL / DATABASE_URL, when it looks like a
 *      libSQL or HTTP(S) endpoint.
 *   2. SQLITE_PATH, when set.
 *   3. Local file: ./data/covenants.db normally, /tmp/ttcg-covenants.db on
 *      Vercel (the only writable path in a serverless filesystem - ephemeral).
 */

const LOCAL_FALLBACK = 'data/covenants.db'
const VERCEL_FALLBACK = '/tmp/ttcg-covenants.db'

type RemoteTarget = { url: string; authToken?: string }

function remoteTarget(): RemoteTarget | null {
  const raw = [
    process.env.TURSO_DATABASE_URL,
    process.env.LIBSQL_URL,
    process.env.DATABASE_URL,
  ]
  for (const candidate of raw) {
    const value = candidate?.trim()
    // Ignore anything that is not a libSQL endpoint (a postgres:// URL, a bare
    // hostname, ...) so a stray DATABASE_URL cannot silently break the app.
    if (value && /^(libsql|https?|wss?):\/\//i.test(value)) {
      return {
        url: value,
        authToken:
          process.env.TURSO_AUTH_TOKEN?.trim() ||
          process.env.LIBSQL_AUTH_TOKEN?.trim() ||
          undefined,
      }
    }
  }
  return null
}

function localTarget(): string {
  const configured = process.env.SQLITE_PATH?.trim()
  let file: string
  if (configured) {
    file = configured.startsWith('file:') ? configured : `file:${configured}`
    const bare = file.slice('file:'.length)
    if (!bare.startsWith('/')) {
      try {
        mkdirSync(dirname(resolve(process.cwd(), bare)), { recursive: true })
      } catch {
        /* the driver reports a clearer error if the path is unusable */
      }
    }
    return file
  }
  const path = process.env.VERCEL ? VERCEL_FALLBACK : resolve(process.cwd(), LOCAL_FALLBACK)
  try {
    mkdirSync(dirname(path), { recursive: true })
  } catch {
    /* ignore */
  }
  return `file:${path}`
}

/** Human-readable description of where data is being stored. */
export function describeDatabase(): { kind: 'remote' | 'file'; target: string } {
  const remote = remoteTarget()
  if (remote) return { kind: 'remote', target: remote.url }
  return { kind: 'file', target: localTarget().replace(/^file:/, '') }
}

const globalForDb = globalThis as typeof globalThis & {
  __ttcgClient?: Client
  __ttcgMigration?: Promise<void>
}

function getClient(): Client {
  if (!globalForDb.__ttcgClient) {
    const remote = remoteTarget()
    globalForDb.__ttcgClient = remote
      ? createClient({ url: remote.url, authToken: remote.authToken })
      : createClient({ url: localTarget() })
  }
  return globalForDb.__ttcgClient
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS covenants (
     id INTEGER PRIMARY KEY,
     scripture TEXT NOT NULL,
     reference TEXT NOT NULL,
     series TEXT NOT NULL DEFAULT '',
     claim_count INTEGER NOT NULL DEFAULT 0
   )`,
  `CREATE TABLE IF NOT EXISTS claims (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     covenant_id INTEGER NOT NULL,
     session_id TEXT NOT NULL,
     active INTEGER NOT NULL DEFAULT 1,
     accepted INTEGER NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     released_at TEXT
   )`,
  `CREATE INDEX IF NOT EXISTS claims_session_idx ON claims (session_id, active)`,
  `CREATE INDEX IF NOT EXISTS claims_covenant_idx ON claims (covenant_id, active)`,
  `CREATE TABLE IF NOT EXISTS app_meta (
     key TEXT PRIMARY KEY,
     value TEXT NOT NULL
   )`,
]

type Row = Record<string, unknown>

async function tableColumns(client: Client, table: string): Promise<Set<string>> {
  const { rows } = await client.execute(`PRAGMA table_info(${table})`)
  return new Set(rows.map((row) => String((row as Row).name)))
}

/**
 * Brings the covenants table in line with the seed file: upsert every entry and
 * remove rows that are no longer part of the pool. With `clearClaims` the
 * selections and counters are reset too, which is what a new covenant year
 * means.
 */
async function syncPool(
  client: Client,
  { clearClaims }: { clearClaims: boolean }
): Promise<void> {
  const ids = COVENANT_SEED.map((entry) => entry.id).join(', ')
  const statements: InStatement[] = []
  if (clearClaims) {
    statements.push('DELETE FROM claims')
  }
  statements.push('UPDATE covenants SET claim_count = 0 WHERE claim_count <> 0')
  for (const entry of COVENANT_SEED) {
    statements.push({
      sql: `INSERT INTO covenants (id, scripture, reference, series, claim_count)
            VALUES (?, ?, ?, ?, 0)
            ON CONFLICT(id) DO UPDATE SET
              scripture = excluded.scripture,
              reference = excluded.reference,
              series = excluded.series`,
      args: [entry.id, entry.scripture, entry.reference, entry.series],
    })
  }
  statements.push(`DELETE FROM covenants WHERE id NOT IN (${ids})`)
  await client.batch(statements, 'write')
}

async function migrate(client: Client): Promise<void> {
  for (const statement of SCHEMA) {
    await client.execute(statement)
  }

  // Databases created before the 2027 pool have a `category` column instead of
  // `series`; add it rather than dropping user data.
  const columns = await tableColumns(client, 'covenants')
  if (!columns.has('series')) {
    await client.execute(`ALTER TABLE covenants ADD COLUMN series TEXT NOT NULL DEFAULT ''`)
  }

  const stored = await client.execute({
    sql: 'SELECT value FROM app_meta WHERE key = ?',
    args: ['pool_version'],
  })
  const current = stored.rows.length > 0 ? String((stored.rows[0] as Row).value) : null
  if (current === POOL_VERSION) return

  await syncPool(client, { clearClaims: true })
  await client.execute({
    sql: `INSERT INTO app_meta (key, value) VALUES (?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    args: ['pool_version', POOL_VERSION],
  })
}

/** Resolves once the client exists and the schema + pool are in place. */
export function ready(): Promise<Client> {
  if (!globalForDb.__ttcgMigration) {
    const client = getClient()
    globalForDb.__ttcgMigration = migrate(client).catch((error) => {
      globalForDb.__ttcgMigration = undefined
      throw error
    })
  }
  return globalForDb.__ttcgMigration.then(() => getClient())
}

/** Drops the memoised client/migration (used by the CLI helper scripts). */
export function resetConnection(): void {
  globalForDb.__ttcgClient = undefined
  globalForDb.__ttcgMigration = undefined
}

function toCovenant(row: Row): Covenant {
  return {
    id: Number(row.id),
    scripture: String(row.scripture),
    reference: String(row.reference),
    series: String(row.series ?? ''),
    claimCount: Number(row.claim_count ?? 0),
  }
}

export async function listCovenants(): Promise<Covenant[]> {
  const client = await ready()
  const { rows } = await client.execute(
    'SELECT id, scripture, reference, series, claim_count FROM covenants ORDER BY id'
  )
  return rows.map((row) => toCovenant(row as Row))
}

export async function getStats(): Promise<CovenantStats> {
  const client = await ready()
  const { rows } = await client.execute(
    `SELECT
       (SELECT COUNT(*) FROM covenants) AS total,
       (SELECT COUNT(*) FROM claims WHERE active = 1) AS claimed,
       (SELECT COUNT(DISTINCT session_id) FROM claims WHERE active = 1) AS people`
  )
  const row = (rows[0] ?? {}) as Row
  return {
    total: Number(row.total ?? 0),
    claimed: Number(row.claimed ?? 0),
    people: Number(row.people ?? 0),
  }
}

export type ActiveClaim = { covenant: Covenant; accepted: boolean }

export async function getActiveClaim(sessionId: string): Promise<ActiveClaim | null> {
  const client = await ready()
  const { rows } = await client.execute({
    sql: `SELECT c.id, c.scripture, c.reference, c.series, c.claim_count, cl.accepted
          FROM claims cl
          JOIN covenants c ON c.id = cl.covenant_id
          WHERE cl.session_id = ? AND cl.active = 1
          ORDER BY cl.id DESC
          LIMIT 1`,
    args: [sessionId],
  })
  if (rows.length === 0) return null
  const row = rows[0] as Row
  return { covenant: toCovenant(row), accepted: Number(row.accepted ?? 0) === 1 }
}

/**
 * Releases every active claim held by this visitor and decrements the counters
 * so `claim_count` keeps meaning "how many people hold this right now".
 */
export async function releaseClaims(sessionId: string): Promise<number> {
  const client = await ready()
  const { rows } = await client.execute({
    sql: 'SELECT id, covenant_id FROM claims WHERE session_id = ? AND active = 1',
    args: [sessionId],
  })
  if (rows.length === 0) return 0
  const statements = rows.flatMap((row) => [
    {
      sql: `UPDATE claims SET active = 0, released_at = datetime('now') WHERE id = ?`,
      args: [Number((row as Row).id)],
    },
    {
      sql: `UPDATE covenants
            SET claim_count = CASE WHEN claim_count > 0 THEN claim_count - 1 ELSE 0 END
            WHERE id = ?`,
      args: [Number((row as Row).covenant_id)],
    },
  ])
  await client.batch(statements, 'write')
  return rows.length
}

export class NoCovenantsAvailableError extends Error {
  constructor() {
    super('No covenant scriptures are available')
    this.name = 'NoCovenantsAvailableError'
  }
}

/**
 * Claims a scripture for this visitor.
 *
 * `mode: 'keep'` is idempotent - a visitor who already holds a scripture gets
 * that same one back, so a page refresh never re-rolls the reveal.
 * `mode: 'new'` releases the current claim first ("Start Again").
 *
 * Duplicates across visitors are allowed by design (the church wants everyone
 * to receive a scripture for the year, and no one should be locked out once the
 * whole pool has been handed out).
 */
export async function claimCovenant(
  sessionId: string,
  mode: 'keep' | 'new' = 'keep'
): Promise<{ covenant: Covenant; reused: boolean; accepted: boolean }> {
  const client = await ready()
  const current = await getActiveClaim(sessionId)

  if (current && mode === 'keep') {
    return { covenant: current.covenant, reused: true, accepted: current.accepted }
  }
  if (current) {
    await releaseClaims(sessionId)
  }

  const picked = await client.execute(
    'SELECT id FROM covenants ORDER BY RANDOM() LIMIT 1'
  )
  if (picked.rows.length === 0) throw new NoCovenantsAvailableError()

  const covenantId = Number((picked.rows[0] as Row).id)
  await client.batch(
    [
      {
        sql: 'INSERT INTO claims (covenant_id, session_id, active, accepted) VALUES (?, ?, 1, 0)',
        args: [covenantId, sessionId],
      },
      {
        sql: 'UPDATE covenants SET claim_count = claim_count + 1 WHERE id = ?',
        args: [covenantId],
      },
    ],
    'write'
  )

  const covenant = (await listCovenants()).find((item) => item.id === covenantId)
  if (!covenant) throw new NoCovenantsAvailableError()
  return { covenant, reused: false, accepted: false }
}

/** Marks the visitor's own claim as accepted ("Accept This Covenant Scripture"). */
export async function acceptCovenant(
  sessionId: string,
  covenantId: number
): Promise<boolean> {
  const client = await ready()
  const { rowsAffected } = await client.execute({
    sql: `UPDATE claims SET accepted = 1
          WHERE session_id = ? AND covenant_id = ? AND active = 1`,
    args: [sessionId, covenantId],
  })
  return Number(rowsAffected) > 0
}

/** Clears every selection and re-syncs the pool (npm run db:reset). */
export async function resetDatabase(): Promise<void> {
  const client = await ready()
  await syncPool(client, { clearClaims: true })
}

export { COVENANT_SEED }
