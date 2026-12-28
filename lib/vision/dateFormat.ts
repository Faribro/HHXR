const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function getOrdinalSuffix(day: number): string {
  const v = day % 100
  if (v >= 11 && v <= 13) return 'th'
  switch (day % 10) {
    case 1:
      return 'st'
    case 2:
      return 'nd'
    case 3:
      return 'rd'
    default:
      return 'th'
  }
}

/**
 * Formats:
 * - YYYY-MM-DD (e.g., 2026-01-25) -> "25th Jan'26"
 * - DDMMYYYY   (e.g., 25012026)   -> "25th Jan'26"
 * - YYYY-MM    (e.g., 2026-01)    -> "Jan' 26"
 * - Non-date names (AKROSS, DAVO, Extra - Unmatched Dates, patient IDs) -> untouched
 */
export function formatFolderDisplayName(rawName: string): string {
  const s = (rawName || '').trim()

  // Canonical DDMMYYYY
  const dmy = s.match(/^(\d{2})(\d{2})(20\d{2})$/)
  if (dmy) {
    const dd = Number(dmy[1])
    const mm = Number(dmy[2])
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      return `${dd}${getOrdinalSuffix(dd)} ${SHORT_MONTHS[mm - 1]}'${dmy[3].slice(-2)}`
    }
  }

  // Legacy YYYY-MM-DD
  const iso = s.match(/^(20\d{2})-(\d{2})-(\d{2})$/)
  if (iso) {
    const mm = Number(iso[2])
    const dd = Number(iso[3])
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      return `${dd}${getOrdinalSuffix(dd)} ${SHORT_MONTHS[mm - 1]}'${iso[1].slice(-2)}`
    }
  }

  // Month YYYY-MM
  const ym = s.match(/^(20\d{2})-(\d{2})$/)
  if (ym) {
    const mm = Number(ym[2])
    if (mm >= 1 && mm <= 12) {
      return `${SHORT_MONTHS[mm - 1]}' ${ym[1].slice(-2)}`
    }
  }

  return rawName
}
