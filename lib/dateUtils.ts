const SHORT_MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

const FULL_MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function isValidYmd(year: number, month: number, day: number): boolean {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

/**
 * Parses DDMMYYYY, YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, or Excel serial numbers
 * into a canonical YYYY-MM-DD string. Returns "" when unparseable.
 */
export function parseToIsoDate(raw?: string | number | null): string {
  if (raw === null || raw === undefined) return "";
  const s = String(raw).trim();
  if (!s) return "";

  // Excel serial number (e.g. 46071)
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Math.floor(Number(s));
    if (serial > 36526 && serial < 73415) {
      const epochMs = Date.UTC(1899, 11, 30) + serial * 86_400_000;
      const d = new Date(epochMs);
      return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
    }
  }

  // Canonical DDMMYYYY (8 consecutive digits)
  if (/^\d{8}$/.test(s)) {
    const dd = Number(s.slice(0, 2));
    const mm = Number(s.slice(2, 4));
    const yyyy = Number(s.slice(4, 8));
    if (isValidYmd(yyyy, mm, dd)) {
      return `${yyyy}-${pad2(mm)}-${pad2(dd)}`;
    }
    // Fallback if stored as YYYYMMDD
    const y2 = Number(s.slice(0, 4));
    const m2 = Number(s.slice(4, 6));
    const d2 = Number(s.slice(6, 8));
    if (isValidYmd(y2, m2, d2)) {
      return `${y2}-${pad2(m2)}-${pad2(d2)}`;
    }
  }

  // ISO YYYY-MM-DD (optionally with time component)
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const yyyy = Number(isoMatch[1]);
    const mm = Number(isoMatch[2]);
    const dd = Number(isoMatch[3]);
    if (isValidYmd(yyyy, mm, dd)) {
      return `${yyyy}-${pad2(mm)}-${pad2(dd)}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD/MM/YY (00-49 -> 2000-2049, 50-99 -> 1950-1999)
  const dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (dmyMatch) {
    const dd = Number(dmyMatch[1]);
    const mm = Number(dmyMatch[2]);
    let yyyy = Number(dmyMatch[3]);
    if (yyyy < 100) {
      yyyy = yyyy <= 49 ? 2000 + yyyy : 1900 + yyyy;
    }
    if (isValidYmd(yyyy, mm, dd)) {
      return `${yyyy}-${pad2(mm)}-${pad2(dd)}`;
    }
  }

  return "";
}

/**
 * Strictly day-first Indian clinical date normalizer (never calls `new Date(raw)`).
 * Handles:
 * - Google Sheets / Excel serial numbers (UTC epoch math, zero local TZ shift)
 * - DD/MM/YYYY, DD.MM.YYYY, DD-MM-YYYY, and mixed separators like `30/7-2026`
 * - ISO `YYYY-MM-DD`, repairing swapped `YYYY-DD-MM` when `expectedTabMonth` is known
 * - Rejects impossible dates (e.g. Feb 30, month > 12, day > 31)
 */
export function normalizeClinicalDateToISTWithDiag(
  raw?: string | number | null,
  expectedTabMonth?: number
): { iso: string | null; swapped: boolean } {
  if (raw === null || raw === undefined) return { iso: null, swapped: false };
  const s = String(raw).trim();
  if (!s) return { iso: null, swapped: false };

  // Google Sheets / Excel serial date number (e.g. 46071)
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Math.floor(Number(s));
    if (serial > 36526 && serial < 73415) {
      const epochMs = Date.UTC(1899, 11, 30) + serial * 86_400_000;
      const d = new Date(epochMs);
      return {
        iso: `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`,
        swapped: false,
      };
    }
    return { iso: null, swapped: false };
  }

  // Canonical 8-digit DDMMYYYY
  if (/^\d{8}$/.test(s)) {
    const dd = Number(s.slice(0, 2));
    const mm = Number(s.slice(2, 4));
    const yyyy = Number(s.slice(4, 8));
    if (isValidYmd(yyyy, mm, dd)) {
      return { iso: `${yyyy}-${pad2(mm)}-${pad2(dd)}`, swapped: false };
    }
    return { iso: null, swapped: false };
  }

  // ISO YYYY-MM-DD (optionally with time component or swapped YYYY-DD-MM)
  const isoMatch = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:\b|$)/);
  if (isoMatch) {
    const yyyy = Number(isoMatch[1]);
    let mm = Number(isoMatch[2]);
    let dd = Number(isoMatch[3]);
    let swapped = false;

    if (
      expectedTabMonth &&
      expectedTabMonth >= 1 &&
      expectedTabMonth <= 12 &&
      mm !== expectedTabMonth &&
      dd === expectedTabMonth &&
      mm >= 1 &&
      mm <= 12 &&
      isValidYmd(yyyy, dd, mm)
    ) {
      const tmp = mm;
      mm = dd;
      dd = tmp;
      swapped = true;
    }

    if (isValidYmd(yyyy, mm, dd)) {
      return { iso: `${yyyy}-${pad2(mm)}-${pad2(dd)}`, swapped };
    }
    return { iso: null, swapped: false };
  }

  // Strictly day-first DD/MM/YYYY, DD.MM.YYYY, DD-MM-YYYY, or mixed `30/7-2026`
  const dmyMatch = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:\b|$)/);
  if (dmyMatch) {
    const dd = Number(dmyMatch[1]);
    const mm = Number(dmyMatch[2]);
    let yyyy = Number(dmyMatch[3]);
    if (yyyy < 100) {
      yyyy = yyyy <= 49 ? 2000 + yyyy : 1900 + yyyy;
    }
    if (isValidYmd(yyyy, mm, dd)) {
      return { iso: `${yyyy}-${pad2(mm)}-${pad2(dd)}`, swapped: false };
    }
  }

  return { iso: null, swapped: false };
}

export function normalizeClinicalDateToIST(
  raw?: string | number | null,
  expectedTabMonth?: number
): string | null {
  return normalizeClinicalDateToISTWithDiag(raw, expectedTabMonth).iso;
}

export function getOrdinalSuffix(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return "th";
  switch (day % 10) {
    case 1:
      return "st";
    case 2:
      return "nd";
    case 3:
      return "rd";
    default:
      return "th";
  }
}

/** Formats "2026-02-18" -> "18th Feb'26" */
export function formatOrdinalDate(isoDate?: string | null): string {
  const normalized = parseToIsoDate(isoDate);
  if (!normalized) return isoDate ? String(isoDate) : "";
  const [yyyy, mm, dd] = normalized.split("-").map(Number);
  const mon = SHORT_MONTHS[mm - 1] || "";
  const yy = String(yyyy).slice(-2);
  return `${dd}${getOrdinalSuffix(dd)} ${mon}'${yy}`;
}

/** Formats "2026-02" -> "Feb' 26" */
export function formatMonthShort(yearMonth: string): string {
  const match = yearMonth.match(/^(\d{4})-(\d{2})$/);
  if (!match) return yearMonth;
  const yy = match[1].slice(-2);
  const mIdx = Number(match[2]) - 1;
  return `${SHORT_MONTHS[mIdx] || match[2]}' ${yy}`;
}

/** Formats "2026-02" -> "February 2026" */
export function formatMonthFull(yearMonth: string): string {
  const match = yearMonth.match(/^(\d{4})-(\d{2})$/);
  if (!match) return yearMonth;
  const mIdx = Number(match[2]) - 1;
  return `${FULL_MONTHS[mIdx] || match[2]} ${match[1]}`;
}

/** Returns current IST timestamp string, e.g. "2026-12-22 17:05:12 IST" */
export function formatIstTimestamp(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  return `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}:${map.second} IST`;
}

/** Returns IST audit timestamp string, e.g. "22/12/2026 17:15 IST" */
export function formatAuditTimestampIst(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  return `${map.day}/${map.month}/${map.year} ${map.hour}:${map.minute} IST`;
}

export function diffDaysIso(startIso: string, endIso: string): number | null {
  const a = parseToIsoDate(startIso);
  const b = parseToIsoDate(endIso);
  if (!a || !b) return null;
  const msA = Date.parse(`${a}T00:00:00Z`);
  const msB = Date.parse(`${b}T00:00:00Z`);
  const diff = Math.round((msB - msA) / 86_400_000);
  return diff >= 0 && diff <= 365 ? diff : null;
}

export function getDaysInMonth(yearMonth: string): number {
  const match = yearMonth.match(/^(\d{4})-(\d{2})$/);
  if (!match) return 30;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]), 0)).getUTCDate();
}

export function getRelativeMinutesLabel(isoTimestamp: string | null): string {
  if (!isoTimestamp) return "Not synced";
  const ms = Date.parse(isoTimestamp);
  if (!Number.isFinite(ms)) return "Synced";
  const mins = Math.max(0, Math.floor((Date.now() - ms) / 60_000));
  if (mins === 0) return "just now";
  if (mins === 1) return "1m ago";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ago`;
}
