#!/usr/bin/env node
/**
 * Database helper: `npm run db:info | db:seed | db:reset`
 *
 * Deliberately standalone - the web app talks to the same SQLite database
 * through lib/db.ts, and this script mirrors that target resolution and the
 * same pool revision so the CLI and the server never disagree.
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createClient } from '@libsql/client'

const SEED = JSON.parse(
  readFileSync(new URL('../lib/covenant-seed.json', import.meta.url), 'utf8')
)
const POOL_VERSION = JSON.parse(
  readFileSync(new URL('../lib/pool-version.json', import.meta.url), 'utf8')
).version

function resolveTarget() {
  for (const candidate of [
    process.env.TURSO_DATABASE_URL,
    process.env.LIBSQL_URL,
    process.env.DATABASE_URL,
  ]) {
    const value = candidate?.trim()
    if (value && /^(libsql|https?|wss?):\/\//i.test(value)) {
      return {
        url: value,
        authToken: process.env.TURSO_AUTH_TOKEN?.trim() || process.env.LIBSQL_AUTH_TOKEN?.trim() || undefined,
      }
    }
  }
  const configured = process.env.SQLITE_PATH?.trim()
  if (configured) {
    return { url: configured.startsWith('file:') ? configured : 'file:' + configured }
  }
  const path = process.env.VERCEL ? '/tmp/ttcg-covenants.db' : resolve(process.cwd(), 'data/covenants.db')
  mkdirSync(dirname(path), { recursive: true })
  return { url: 'file:' + path }
}

const target = resolveTarget()
const client = createClient(target)
console.log('database:', target.url, '| pool', POOL_VERSION)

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

async function ensureSchema() {
  for (const statement of SCHEMA) await client.execute(statement)
  // Databases created before the 2027 pool have `category` instead of `series`;
  // add the column rather than dropping user data.
  const { rows } = await client.execute('PRAGMA table_info(covenants)')
  const columns = new Set(rows.map((row) => String(row.name)))
  if (!columns.has('series')) {
    await client.execute(`ALTER TABLE covenants ADD COLUMN series TEXT NOT NULL DEFAULT ''`)
  }
}

/** Upserts the pool. `clearClaims` also wipes selections (a new covenant year). */
async function syncPool({ clearClaims }) {
  const statements = []
  if (clearClaims) statements.push('DELETE FROM claims')
  statements.push('UPDATE covenants SET claim_count = 0 WHERE claim_count <> 0')
  for (const entry of SEED) {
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
  statements.push(`DELETE FROM covenants WHERE id NOT IN (${SEED.map((entry) => entry.id).join(', ')})`)
  statements.push({
    sql: `INSERT INTO app_meta (key, value) VALUES (?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    args: ['pool_version', POOL_VERSION],
  })
  await client.batch(statements, 'write')
}

async function seed() {
  await ensureSchema()
  await syncPool({ clearClaims: false })
  console.log('pool synced: ' + SEED.length + ' covenant scriptures (' + POOL_VERSION + ')')
}

async function info() {
  await ensureSchema()
  const totals = await client.execute(
    `SELECT
       (SELECT COUNT(*) FROM covenants) AS covenants,
       (SELECT COUNT(*) FROM claims WHERE active = 1) AS active_claims,
       (SELECT COUNT(DISTINCT session_id) FROM claims WHERE active = 1) AS people,
       (SELECT COUNT(*) FROM claims WHERE accepted = 1) AS accepted,
       (SELECT value FROM app_meta WHERE key = 'pool_version') AS pool_version`
  )
  console.table(totals.rows.map((row) => ({ ...row })))
  const series = await client.execute(
    `SELECT series, COUNT(*) AS scriptures, SUM(claim_count) AS holders
       FROM covenants GROUP BY series ORDER BY MIN(id)`
  )
  console.table(series.rows.map((row) => ({ ...row })))
  const top = await client.execute(
    `SELECT c.id, c.reference, c.claim_count AS holders
       FROM covenants c
      WHERE c.claim_count > 0
      ORDER BY c.claim_count DESC, c.id
      LIMIT 10`
  )
  if (top.rows.length > 0) {
    console.log('most received scriptures:')
    console.table(top.rows.map((row) => ({ ...row })))
  }
}

async function reset() {
  await ensureSchema()
  await syncPool({ clearClaims: true })
  console.log('all selections cleared and the pool re-synced (' + SEED.length + ' scriptures)')
}

const command = process.argv[2] ?? 'info'
try {
  if (command === 'seed') await seed()
  else if (command === 'reset') await reset()
  else if (command === 'info') await info()
  else {
    console.log('usage: node scripts/db.mjs [info|seed|reset]')
    process.exitCode = 1
  }
} catch (error) {
  console.error('failed:', error)
  process.exitCode = 1
} finally {
  client.close()
}
