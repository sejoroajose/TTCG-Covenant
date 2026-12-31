import { NextResponse } from 'next/server'
import { acceptCovenant, describeDatabase } from '@/lib/db'
import { readSessionId } from '@/lib/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * POST /api/covenants/accept  { covenantId: number }
 *
 * Records that the visitor accepted this scripture. Only their own active
 * claim can be marked, so the id in the payload cannot touch anyone else.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { covenantId?: unknown }
    const covenantId = Number(body?.covenantId)
    if (!Number.isInteger(covenantId) || covenantId <= 0) {
      return NextResponse.json({ error: 'A valid covenantId is required.' }, { status: 400 })
    }

    const sessionId = await readSessionId()
    if (!sessionId) {
      return NextResponse.json({ error: 'No covenant has been received yet.' }, { status: 409 })
    }

    const accepted = await acceptCovenant(sessionId, covenantId)
    if (!accepted) {
      return NextResponse.json({ error: 'No covenant has been received yet.' }, { status: 409 })
    }
    return NextResponse.json({ accepted: true })
  } catch (error) {
    console.error('[api/covenants/accept] failed', { db: describeDatabase(), error })
    return NextResponse.json({ error: 'Unable to save that right now.' }, { status: 500 })
  }
}
