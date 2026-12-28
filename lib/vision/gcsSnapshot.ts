import { gzipSync, gunzipSync } from 'node:zlib'
import { getSharedDriveAccessToken } from '@/lib/googleDriveAuth'
import { getDriveSnapshotGcsUri } from './env'

export interface DriveSnapshotPayload {
  snapshotId: string
  syncedAt: string
  startPageToken: string
  nodes: Array<{
    id: string
    parent_id: string | null
    name: string
    mime_type: string
    file_ext: string
    size_bytes: number
    modified_time: string
    path_segments: string
    is_quarantine: number
  }>
  rollups: Array<{
    id: string
    total: number
    dcm: number
    pdf: number
    other: number
    bytes: number
    child_folders: number
  }>
}

function parseGcsUri(uri: string): { bucket: string; object: string } | null {
  const m = uri.trim().match(/^gs:\/\/([^/]+)\/(.+)$/)
  if (!m) return null
  return { bucket: m[1], object: m[2] }
}

async function getStorageToken(readWrite: boolean): Promise<string> {
  return getSharedDriveAccessToken([
    readWrite
      ? 'https://www.googleapis.com/auth/devstorage.read_write'
      : 'https://www.googleapis.com/auth/devstorage.read_only',
  ])
}

export async function downloadGcsSnapshot(): Promise<DriveSnapshotPayload | null> {
  const uri = getDriveSnapshotGcsUri()
  const parsed = parseGcsUri(uri)
  if (!parsed) return null

  try {
    const token = await getStorageToken(false)
    if (!token) return null
    const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(parsed.bucket)}/o/${encodeURIComponent(parsed.object)}?alt=media`
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    })
    if (res.status === 404 || !res.ok) return null
    const buf = Buffer.from(await res.arrayBuffer())
    const jsonBuf = buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf) : buf
    return JSON.parse(jsonBuf.toString('utf8')) as DriveSnapshotPayload
  } catch (err) {
    console.warn('[gcsSnapshot] download skipped:', err)
    return null
  }
}

export async function uploadGcsSnapshot(payload: DriveSnapshotPayload): Promise<boolean> {
  const uri = getDriveSnapshotGcsUri()
  const parsed = parseGcsUri(uri)
  if (!parsed) return false

  try {
    const token = await getStorageToken(true)
    if (!token) return false
    const gz = gzipSync(Buffer.from(JSON.stringify(payload), 'utf8'))
    const url = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(parsed.bucket)}/o?uploadType=media&name=${encodeURIComponent(parsed.object)}`
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/gzip',
        'Content-Length': String(gz.byteLength),
      },
      body: gz,
    })
    if (!res.ok) {
      console.warn(`[gcsSnapshot] upload failed: HTTP ${res.status}`)
      return false
    }
    return true
  } catch (err) {
    console.warn('[gcsSnapshot] upload skipped:', err)
    return false
  }
}
