#!/usr/bin/env node
/**
 * Database helper: `npm run db:info | db:seed | db:reset`
 *
 * Deliberately standalone - the web app talks to the same SQLite database
 * through lib/db.ts, and this script mirrors that target resolution so the CLI
 * and the server never disagree about which database they are pointing at.
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createClient } from '@libsql/client'

const SEED = JSON.parse(
  readFileSync(new URL('../lib/covenant-seed.json', import.meta.url), 'utf8')
)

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
console.log('database:', target.url)

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS covenants (
     id INTEGER PRIMARY KEY,
     scripture TEXT NOT NULL,
     reference TEXT NOT NULL,
     category TEXT NOT NULL DEFAULT 'Promise',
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
]

async function ensureSchema() {
  for (const statement of SCHEMA) await client.execute(statement)
}

async function seed() {
  await ensureSchema()
  await client.batch(
    SEED.map((entry) => ({
      sql: `INSERT INTO covenants (id, scripture, reference, category, claim_count)
            VALUES (?, ?, ?, ?, 0)
            ON CONFLICT(id) DO UPDATE SET
              scripture = excluded.scripture,
              reference = excluded.reference,
              category = excluded.category`,
      args: [entry.id, entry.scripture, entry.reference, entry.category],
    })),
    'write'
  )
  console.log('seeded ' + SEED.length + ' covenant scriptures')
}

async function info() {
  await ensureSchema()
  const totals = await client.execute(
    `SELECT
       (SELECT COUNT(*) FROM covenants) AS covenants,
       (SELECT COUNT(*) FROM claims WHERE active = 1) AS active_claims,
       (SELECT COUNT(DISTINCT session_id) FROM claims WHERE active = 1) AS people,
       (SELECT COUNT(*) FROM claims WHERE accepted = 1) AS accepted`
  )
  console.table(totals.rows.map((row) => ({ ...row })))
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
  await client.batch(
    [
      'DELETE FROM claims',
      'UPDATE covenants SET claim_count = 0',
      `DELETE FROM covenants WHERE id NOT IN (${SEED.map((entry) => entry.id).join(', ')})`,
    ],
    'write'
  )
  await seed()
  console.log('all claims cleared and the pool re-seeded')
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
