import { pmGuardResponse, requirePmSession } from "@/lib/requirePmSession";
import crypto from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { getDriveTreeView } from '@/lib/vision/driveIndex'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const __pmGuard = await requirePmSession();
  if (!__pmGuard.ok) return pmGuardResponse(__pmGuard);

  try {
    const { searchParams } = request.nextUrl
    const folderId = searchParams.get('folderId')
    const includeQuarantine = searchParams.get('includeQuarantine') === 'true'
    const data = await getDriveTreeView({ folderId, includeQuarantine })

    const body = JSON.stringify(data)
    const etag = `"${crypto.createHash('sha1').update(`${data.snapshotId}:${data.currentFolder.id}:${data.indexedNodes}:${data.kpis.readyInDrive}`).digest('hex').slice(0, 16)}"`

    if (request.headers.get('if-none-match') === etag) {
      return new NextResponse(null, {
        status: 304,
        headers: {
          ETag: etag,
          'Cache-Control': 'private, max-age=5, stale-while-revalidate=30',
        },
      })
    }

    return new NextResponse(body, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        ETag: etag,
        'Cache-Control': 'private, max-age=5, stale-while-revalidate=30',
      },
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load Drive tree'
    console.error('[api/v1/drive/tree]', err)
    return NextResponse.json({ configured: false, error: message }, { status: 500 })
  }
}
