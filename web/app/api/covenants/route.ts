import { NextResponse } from 'next/server'
import { describeDatabase, getActiveClaim, getStats, listCovenants } from '@/lib/db'
import { readSessionId } from '@/lib/session'
import type { CovenantListResponse } from '@/lib/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * GET /api/covenants
 *
 * The whole pool, the selection counters, and - when the caller already holds
 * a scripture - that claim, so a refresh restores the reveal instead of
 * re-rolling it. Read-only: no session cookie is minted here.
 */
export async function GET() {
  try {
    const sessionId = await readSessionId()
    const [covenants, stats, mine] = await Promise.all([
      listCovenants(),
      getStats(),
      sessionId ? getActiveClaim(sessionId) : Promise.resolve(null),
    ])

    const body: CovenantListResponse = {
      covenants,
      stats,
      mine: mine ? { ...mine.covenant, accepted: mine.accepted } : null,
    }
    return NextResponse.json(body)
  } catch (error) {
    console.error('[api/covenants] failed', { db: describeDatabase(), error })
    return NextResponse.json(
      { error: 'Unable to load the covenant scriptures right now.' },
      { status: 500 }
    )
  }
}
