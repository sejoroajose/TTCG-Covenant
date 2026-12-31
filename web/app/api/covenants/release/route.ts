import { NextResponse } from 'next/server'
import { describeDatabase, getStats, releaseClaims } from '@/lib/db'
import { readSessionId } from '@/lib/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * POST /api/covenants/release
 *
 * Gives back every scripture this visitor holds ("Choose Another Covenant
 * Scripture") and returns the refreshed counters.
 */
export async function POST() {
  try {
    const sessionId = await readSessionId()
    const released = sessionId ? await releaseClaims(sessionId) : 0
    const stats = await getStats()
    return NextResponse.json({ released, stats })
  } catch (error) {
    console.error('[api/covenants/release] failed', { db: describeDatabase(), error })
    return NextResponse.json({ error: 'Unable to release that right now.' }, { status: 500 })
  }
}
