import { randomUUID } from 'node:crypto'
import { cookies } from 'next/headers'

/**
 * A visitor is identified by an opaque, http-only cookie. That is what makes a
 * claim sticky: refreshing the page shows the scripture already received
 * instead of rolling a new one, without anyone signing in.
 */
export const SESSION_COOKIE = 'ttcg_sid'

const SESSION_PATTERN = /^[0-9a-f]{32}$/
const ONE_YEAR = 60 * 60 * 24 * 365

/** Reads the visitor id without ever creating one (safe on read-only routes). */
export async function readSessionId(): Promise<string | null> {
  const store = await cookies()
  const value = store.get(SESSION_COOKIE)?.value
  return value && SESSION_PATTERN.test(value) ? value : null
}

/** Reads the visitor id, minting and setting one when absent. */
export async function getOrCreateSessionId(): Promise<string> {
  const store = await cookies()
  const existing = store.get(SESSION_COOKIE)?.value
  if (existing && SESSION_PATTERN.test(existing)) {
    return existing
  }

  const id = randomUUID().replace(/-/g, '')
  store.set(SESSION_COOKIE, id, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: ONE_YEAR,
  })
  return id
}
