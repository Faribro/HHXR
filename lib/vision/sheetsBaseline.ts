import { getSharedDriveAccessToken } from '../googleDriveAuth.ts'
import { getDriveSyncIntervalMs, getTrackerSheetConfigs } from './env.ts'

export interface MonthlyBaselineBucket {
  key: string
  label: string
  conducted: number
  ready: number
}

export interface PartnerSheetBaseline {
  partnerKey: string
  sheetId: string
  sheetUrl: string
  conducted: number
  ready: number
  matchedReady: number
  extras: number
  missingTotal: number
  missingDcm: number
  missingPdf: number
  tbSuspected: number
  tbPositive: number
  monthly: MonthlyBaselineBucket[]
}

export interface BaselinesFetchResult {
  baselines: Map<string, PartnerSheetBaseline>
  warnings: string[]
}

let cachedBaselines: { fetchedAt: number; partial: boolean; data: BaselinesFetchResult } | null = null
const PARTIAL_RETRY_TTL_MS = 15_000

function parseNum(raw: unknown): number {
  const cleaned = String(raw ?? '').replace(/[^0-9.-]/g, '')
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : 0
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function parseSheetMonth(raw: unknown): { key: string; label: string } | null {
  if (typeof raw === 'number' && raw > 40000) {
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(raw) * 86_400_000)
    const y = dt.getUTCFullYear()
    const m = dt.getUTCMonth()
    return { key: `${y}-${String(m + 1).padStart(2, '0')}`, label: `${SHORT_MONTHS[m]} ${String(y).slice(-2)}` }
  }
  const s = String(raw || '').trim()
  const match = s.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s*(\d{4})/i)
  if (!match) return null
  const idx = SHORT_MONTHS.findIndex((m) => match[1].toLowerCase().startsWith(m.toLowerCase()))
  if (idx < 0) return null
  return { key: `${match[2]}-${String(idx + 1).padStart(2, '0')}`, label: `${SHORT_MONTHS[idx]} ${match[2].slice(-2)}` }
}

/** Case-insensitive lookup helper so partner keys never mismatch between Sheets and Drive. */
export function lookupPartnerBaseline(
  baselines: ReadonlyMap<string, PartnerSheetBaseline>,
  partnerName: string
): PartnerSheetBaseline | undefined {
  const target = (partnerName || '').trim().toUpperCase()
  if (!target) return undefined
  const direct = baselines.get(target)
  if (direct) return direct
  for (const [k, v] of baselines.entries()) {
    if (k.toUpperCase() === target || v.partnerKey.toUpperCase() === target) {
      return v
    }
  }
  return undefined
}

/**
 * Fetches live `Overall Summary` Row 5 baselines + Rows 6..16 monthly buckets from GOOGLE_TRACKER_SHEET_IDS.
 * - Normalizes all map keys to UPPERCASE (`AKROSS`, `DAVO`).
 * - Never caches a partial failure for 15 minutes (retries in 15s if any configured sheet failed).
 * - Never throws: returns non-secret `warnings` for any inaccessible sheet.
 */
export async function getLiveTrackerBaselinesWithStatus(): Promise<BaselinesFetchResult> {
  const configs = getTrackerSheetConfigs()
  if (configs.length === 0) return { baselines: new Map(), warnings: [] }

  const ttl = cachedBaselines?.partial ? PARTIAL_RETRY_TTL_MS : getDriveSyncIntervalMs()
  if (cachedBaselines && Date.now() - cachedBaselines.fetchedAt < ttl) {
    return cachedBaselines.data
  }

  const out = new Map<string, PartnerSheetBaseline>()
  const warnings: string[] = []
  let token = ''
  try {
    token = await getSharedDriveAccessToken(['https://www.googleapis.com/auth/spreadsheets.readonly'])
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'OAuth error'
    warnings.push(`Tracker Sheets auth unavailable: ${msg}`)
    return { baselines: out, warnings }
  }
  if (!token) {
    warnings.push('Tracker Sheets OAuth token missing.')
    return { baselines: out, warnings }
  }

  // Fetch sequentially with retry/backoff to stay well under Google Sheets 60 reads/min quota
  const SUMMARY_TABS = ['Overall Summary', 'Summary']
  for (const cfg of configs) {
    const label = (cfg.name || cfg.id).trim()
    try {
      let rows: unknown[][] = []
      let lastStatus = 0
      for (const tab of SUMMARY_TABS) {
        const range = encodeURIComponent(`'${tab}'!A5:S16`)
        const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cfg.id)}/values/${range}?valueRenderOption=UNFORMATTED_VALUE`
        let res: Response | null = null
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            res = await fetch(url, {
              headers: { Authorization: `Bearer ${token}` },
              cache: 'no-store',
              signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(20_000) : undefined,
            })
          } catch {
            if (attempt < 2) {
              await new Promise((r) => setTimeout(r, 800 * Math.pow(2, attempt)))
              continue
            }
            res = null
          }
          if (res && (res.status === 429 || res.status >= 500) && attempt < 2) {
            const retryAfter = Number(res.headers.get('retry-after') || '0')
            const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(10_000, retryAfter * 1000) : 1000 * Math.pow(2, attempt)
            await new Promise((r) => setTimeout(r, waitMs))
            continue
          }
          break
        }
        if (!res) {
          lastStatus = 0
          continue
        }
        lastStatus = res.status
        if (res.ok) {
          const json = (await res.json()) as { values?: unknown[][] }
          rows = json.values || []
          break
        }
        if (res.status !== 400) break
      }

      if (rows.length === 0) {
        warnings.push(`${label.toUpperCase()} tracker sheet returned ${lastStatus ? `HTTP ${lastStatus}` : 'network error'}.`)
        continue
      }
      const row = rows[0]
      if (!row || row.length < 12) {
        warnings.push(`${label.toUpperCase()} tracker sheet Overall Summary Row 5 is incomplete.`)
        continue
      }

      // Overall Summary Row 5 schema (0-indexed):
      // 4: Conducted | 5: Suspected | 6: TB Positive | 9: Ready in Drive
      // 10: Cannot Find Anywhere (Missing) | 11: Extra Records in Drive
      // 17: Total Missing X-Rays (DCM) | 18: Total Missing Reports (PDF)
      const conducted = parseNum(row[4])
      const tbSuspected = parseNum(row[5])
      const tbPositive = parseNum(row[6])
      const ready = parseNum(row[9])
      const missingTotal = parseNum(row[10])
      const extras = parseNum(row[11])
      const missingDcm = row.length > 17 ? parseNum(row[17]) : 0
      const missingPdf = row.length > 18 ? parseNum(row[18]) : 0
      const matchedReady = Math.max(0, ready - extras)

      const monthly: MonthlyBaselineBucket[] = []
      for (const mRow of rows.slice(1)) {
        const parsedM = parseSheetMonth(mRow?.[0])
        if (!parsedM) continue
        monthly.push({
          key: parsedM.key,
          label: parsedM.label,
          conducted: parseNum(mRow?.[4]),
          ready: parseNum(mRow?.[9]),
        })
      }

      const key = label.toUpperCase()
      out.set(key, {
        partnerKey: key,
        sheetId: cfg.id,
        sheetUrl: `https://docs.google.com/spreadsheets/d/${encodeURIComponent(cfg.id)}/edit`,
        conducted,
        ready,
        matchedReady,
        extras,
        missingTotal,
        missingDcm,
        missingPdf,
        tbSuspected,
        tbPositive,
        monthly,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'fetch error'
      warnings.push(`${label.toUpperCase()} tracker sheet failed: ${msg}`)
    }
  }

  const data: BaselinesFetchResult = { baselines: out, warnings }
  cachedBaselines = {
    fetchedAt: Date.now(),
    partial: out.size < configs.length,
    data,
  }
  return data
}

export async function getLiveTrackerBaselines(): Promise<Map<string, PartnerSheetBaseline>> {
  const res = await getLiveTrackerBaselinesWithStatus()
  return res.baselines
}

export function clearSheetsBaselineCache(): void {
  cachedBaselines = null
}
