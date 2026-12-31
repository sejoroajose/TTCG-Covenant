import { NextResponse } from 'next/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Dependency-free healthcheck: it must answer 200 even while the database is
 * unreachable, so a probe can tell "app alive" apart from "downstream broken".
 */
export async function GET() {
  return NextResponse.json({
    status: 'ok',
    app: 'ttcg-covenant-web',
    time: new Date().toISOString(),
  })
}
