import { NextResponse } from 'next/server'
import { getStats } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** GET /api/stats - small, cacheable-nowhere counters for the UI. */
export async function GET() {
  try {
    return NextResponse.json(await getStats())
  } catch (error) {
    console.error('[api/stats] failed', error)
    return NextResponse.json({ error: 'Unable to read the counters.' }, { status: 500 })
  }
}
