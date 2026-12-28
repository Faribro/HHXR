import { getSharedDriveAccessToken } from '@/lib/googleDriveAuth'
import { getDriveSyncIntervalMs, getTrackerSheetConfigs } from './env'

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

let cachedBaselines: { fetchedAt: number; data: Map<string, PartnerSheetBaseline> } | null = null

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

/**
 * Fetches live `Overall Summary` Row 5 baselines + Rows 6..16 monthly buckets from GOOGLE_TRACKER_SHEET_IDS.
 * Never throws: gracefully skips inaccessible or unconfigured sheets so Drive-only mode keeps working.
 */
export async function getLiveTrackerBaselines(): Promise<Map<string, PartnerSheetBaseline>> {
  const configs = getTrackerSheetConfigs()
  if (configs.length === 0) return new Map()

  const ttl = getDriveSyncIntervalMs()
  if (cachedBaselines && Date.now() - cachedBaselines.fetchedAt < ttl) {
    return cachedBaselines.data
  }

  const out = new Map<string, PartnerSheetBaseline>()
  let token = ''
  try {
    token = await getSharedDriveAccessToken(['https://www.googleapis.com/auth/spreadsheets.readonly'])
  } catch (err) {
    console.warn('[sheetsBaseline] Unable to acquire Sheets OAuth token:', err)
    return out
  }
  if (!token) return out

  await Promise.all(
    configs.map(async (cfg) => {
      try {
        const range = encodeURIComponent("'Overall Summary'!A5:S16")
        const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cfg.id)}/values/${range}?valueRenderOption=UNFORMATTED_VALUE`
        const res = await fetch(url, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        })
        if (!res.ok) {
          console.warn(`[sheetsBaseline] Sheet ${cfg.id} returned HTTP ${res.status}`)
          return
        }
        const json = (await res.json()) as { values?: unknown[][] }
        const rows = json.values || []
        const row = rows[0]
        if (!row || row.length < 12) return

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

        const key = (cfg.name || cfg.id).toLowerCase()
        out.set(key, {
          partnerKey: cfg.name || cfg.id,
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
        console.warn(`[sheetsBaseline] Failed reading sheet ${cfg.id}:`, err)
      }
    })
  )

  cachedBaselines = { fetchedAt: Date.now(), data: out }
  return out
}

export function clearSheetsBaselineCache(): void {
  cachedBaselines = null
}
