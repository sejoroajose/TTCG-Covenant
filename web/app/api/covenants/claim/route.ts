import { NextResponse } from 'next/server'
import { NoCovenantsAvailableError, claimCovenant, describeDatabase } from '@/lib/db'
import { getOrCreateSessionId } from '@/lib/session'
import type { ClaimResponse } from '@/lib/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * POST /api/covenants/claim  { mode?: 'keep' | 'new' }
 *
 * 'keep' (default) is idempotent: a visitor who already holds a scripture gets
 * the same one back. 'new' releases the current claim and rolls another
 * ("Start Again"). Duplicates across visitors are allowed by design, so this
 * only fails when the pool itself is empty.
 */
export async function POST(request: Request) {
  let mode: 'keep' | 'new' = 'keep'
  try {
    const body = (await request.json().catch(() => ({}))) as { mode?: unknown }
    if (body?.mode === 'new') mode = 'new'
  } catch {
    /* an empty body means the default */
  }

  try {
    const sessionId = await getOrCreateSessionId()
    const result = await claimCovenant(sessionId, mode)
    const body: ClaimResponse = {
      covenant: result.covenant,
      reused: result.reused,
      accepted: result.accepted,
    }
    return NextResponse.json(body)
  } catch (error) {
    if (error instanceof NoCovenantsAvailableError) {
      return NextResponse.json(
        { error: 'No covenant scripture is available yet. Please try again shortly.' },
        { status: 409 }
      )
    }
    console.error('[api/covenants/claim] failed', { db: describeDatabase(), error })
    return NextResponse.json(
      { error: 'We could not assign a covenant scripture. Please try again.' },
      { status: 500 }
    )
  }
}
