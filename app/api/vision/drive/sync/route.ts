import { pmGuardResponse, requirePmSession } from "@/lib/requirePmSession";
import { NextRequest, NextResponse } from 'next/server'
import { syncDriveIndex } from '@/lib/vision/driveIndex'

export const dynamic = 'force-dynamic'

const SEC_HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
} as const

export async function POST(request: NextRequest) {
  const __pmGuard = await requirePmSession();
  if (!__pmGuard.ok) return pmGuardResponse(__pmGuard);

  try {
    const full = request.nextUrl.searchParams.get('full') === 'true'
    const result = await syncDriveIndex({ full })
    return NextResponse.json(result, {
      headers: SEC_HEADERS,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Drive sync failed'
    console.error('[api/vision/drive/sync]', err)
    return NextResponse.json({ error: message }, { status: 500, headers: SEC_HEADERS })
  }
}
