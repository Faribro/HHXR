import type { HeatmapBucket } from "../types/hhxr.ts";
import { clampPct } from "./metrics/cascadeMetrics.ts";

export type HeatmapMetric = "all" | "screened" | "followUps";

export const WEEKDAY_LABELS = [
  "MON",
  "TUE",
  "WED",
  "THU",
  "FRI",
  "SAT",
  "SUN",
] as const;

export const MONTH_SHORT_UPPER = [
  "JAN", "FEB", "MAR", "APR", "MAY", "JUN",
  "JUL", "AUG", "SEP", "OCT", "NOV", "DEC",
] as const;

const MONTH_TITLE = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

const WEEKDAY_TITLE = [
  "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun",
] as const;

export interface CalendarGridCell {
  date: string;
  inYear: boolean;
  colIndex: number;
  rowIndex: number; // 0=MON .. 6=SUN
  dayOfMonth: number;
  monthIndex: number;
}

export interface YearCalendarGrid {
  year: number;
  weeks: CalendarGridCell[][];
  colCount: number;
  dayCount: number;
  firstDayRow: number;
  lastDayRow: number;
  monthPositions: Array<{ label: string; colIndex: number }>;
  monthStartCols: Set<number>;
}

/**
 * Returns today's ISO date in IST (`Asia/Kolkata`) without local TZ drift.
 */
export function getCurrentIstDateIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  return `${map.year}-${map.month}-${map.day}`;
}

/**
 * Pure UTC-safe Monday-indexed calendar grid builder (never uses `new Date("YYYY-MM-DD").getDay()`).
 * - 2026: 2026-01-01 = row 3 (THU), 2026-12-31 = row 3 (THU), 53 cols, 365 days
 * - 2027: 2027-01-01 = row 4 (FRI), 2027-12-31 = row 4 (FRI), 53 cols, 365 days
 */
export function buildYearCalendarGrid(year: number): YearCalendarGrid {
  const startUtc = Date.UTC(year, 0, 1);
  const endUtc = Date.UTC(year, 11, 31);
  const startDow = new Date(startUtc).getUTCDay(); // 0=Sun..6=Sat
  const firstDayRow = (startDow + 6) % 7; // 0=Mon..6=Sun
  const endDow = new Date(endUtc).getUTCDay();
  const lastDayRow = (endDow + 6) % 7;

  let cursorMs = startUtc - firstDayRow * 86_400_000;
  const weeks: CalendarGridCell[][] = [];
  const monthPositions: Array<{ label: string; colIndex: number }> = [];
  const monthStartCols = new Set<number>();
  let dayCount = 0;
  let colIndex = 0;

  while (cursorMs <= endUtc || colIndex === 0) {
    const col: CalendarGridCell[] = [];
    for (let rowIndex = 0; rowIndex < 7; rowIndex++) {
      const d = new Date(cursorMs);
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth();
      const dom = d.getUTCDate();
      const iso = `${y}-${String(m + 1).padStart(2, "0")}-${String(dom).padStart(2, "0")}`;
      const inYear = y === year;

      if (inYear) {
        dayCount += 1;
        if (dom === 1) {
          monthPositions.push({ label: MONTH_SHORT_UPPER[m]!, colIndex });
          if (m > 0) monthStartCols.add(colIndex);
        }
      }

      col.push({
        date: iso,
        inYear,
        colIndex,
        rowIndex,
        dayOfMonth: dom,
        monthIndex: m,
      });
      cursorMs += 86_400_000;
    }
    weeks.push(col);
    colIndex += 1;
    if (cursorMs > endUtc && weeks.length > 0) break;
    if (colIndex > 54) break;
  }

  return {
    year,
    weeks,
    colCount: weeks.length,
    dayCount,
    firstDayRow,
    lastDayRow,
    monthPositions,
    monthStartCols,
  };
}

export function getMetricValue(bucket: HeatmapBucket | undefined, metric: HeatmapMetric): number {
  if (!bucket) return 0;
  if (metric === "screened") {
    return typeof bucket.screened === "number" ? bucket.screened : bucket.count;
  }
  if (metric === "followUps") {
    return typeof bucket.followUps === "number" ? bucket.followUps : 0;
  }
  return bucket.count;
}

export interface QuartileScale {
  p25: number;
  p50: number;
  p75: number;
  max: number;
  levelFor: (count: number) => 0 | 1 | 2 | 3 | 4;
  labels: [string, string, string, string, string];
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
  return sorted[idx]!;
}

export function computeQuartileScale(counts: readonly number[]): QuartileScale {
  const positive = counts.filter((c) => c > 0).sort((a, b) => a - b);
  if (positive.length === 0) {
    return {
      p25: 0,
      p50: 0,
      p75: 0,
      max: 0,
      levelFor: () => 0,
      labels: ["0", "No data", "No data", "No data", "No data"],
    };
  }

  const p25 = percentile(positive, 0.25);
  const p50 = percentile(positive, 0.5);
  const p75 = percentile(positive, 0.75);
  const max = positive[positive.length - 1]!;

  return {
    p25,
    p50,
    p75,
    max,
    levelFor: (count: number) => {
      if (count <= 0) return 0;
      if (count <= p25) return 1;
      if (count <= p50) return 2;
      if (count <= p75) return 3;
      return 4;
    },
    labels: [
      "0 records",
      `1–${p25}`,
      `${p25 + 1 > p50 ? p50 : `${p25 + 1}–${p50}`}`,
      `${p50 + 1 > p75 ? p75 : `${p50 + 1}–${p75}`}`,
      `${p75 + 1 > max ? max : `${p75 + 1}–${max}`}`,
    ],
  };
}

export interface HeatmapKpis {
  totalRecords: number;
  activeCampDays: number;
  peakDay: { date: string; count: number; shortLabel: string } | null;
  longestStreak: number;
}

export function formatShortDayMonth(isoDate: string): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoDate;
  return `${m[3]} ${MONTH_SHORT_UPPER[Number(m[2]) - 1] || ""}`;
}

export function formatIstTooltipDate(isoDate: string): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoDate;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const utc = Date.UTC(y, mo - 1, d);
  const dow = (new Date(utc).getUTCDay() + 6) % 7;
  return `${WEEKDAY_TITLE[dow]}, ${String(d).padStart(2, "0")} ${MONTH_TITLE[mo - 1]} ${y}`;
}

export function computeHeatmapKpis(
  buckets: readonly HeatmapBucket[],
  year: number,
  metric: HeatmapMetric
): HeatmapKpis {
  const prefix = `${year}-`;
  const activeDates: string[] = [];
  let totalRecords = 0;
  let peak: { date: string; count: number; shortLabel: string } | null = null;

  for (const b of buckets) {
    if (!b.date.startsWith(prefix)) continue;
    const val = getMetricValue(b, metric);
    if (val <= 0) continue;
    totalRecords += val;
    activeDates.push(b.date);
    if (!peak || val > peak.count || (val === peak.count && b.date < peak.date)) {
      peak = {
        date: b.date,
        count: val,
        shortLabel: formatShortDayMonth(b.date),
      };
    }
  }

  // Compute longest consecutive calendar day streak using UTC day numbers
  const uniqueSorted = Array.from(new Set(activeDates)).sort();
  let longestStreak = 0;
  let currentStreak = 0;
  let prevDayNum: number | null = null;

  for (const iso of uniqueSorted) {
    const [y, m, d] = iso.split("-").map(Number);
    const dayNum = Math.floor(Date.UTC(y!, m! - 1, d!) / 86_400_000);
    if (prevDayNum !== null && dayNum === prevDayNum + 1) {
      currentStreak += 1;
    } else {
      currentStreak = 1;
    }
    if (currentStreak > longestStreak) longestStreak = currentStreak;
    prevDayNum = dayNum;
  }

  return {
    totalRecords,
    activeCampDays: uniqueSorted.length,
    peakDay: peak,
    longestStreak,
  };
}

export interface CascadeFunnelCounts {
  screened: number;
  suspected: number; // Canonical Card 02: isPresumptive || isReferred
  referred: number; // Canonical Card 03: documented referrals (isReferred && (referralDate || referralFacility))
  diagnosed: number;
  linked: number;
  pendingFollowUp: number;
  hasCascadeFields: boolean;
}

export interface HeatmapPalette {
  swatches: Record<0 | 1 | 2 | 3 | 4, { bg: string; border: string }>;
  todayBorder: string;
  tooltipAccentText: string;
  tooltipAccentBg: string;
}

export const EMERALD_HEATMAP_PALETTE: HeatmapPalette = {
  swatches: {
    0: { bg: "#F1F5F9", border: "#CBD5E1" },
    1: { bg: "#A7F3D0", border: "#0F172A" },
    2: { bg: "#34D399", border: "#0F172A" },
    3: { bg: "#10B981", border: "#0F172A" },
    4: { bg: "#047857", border: "#0F172A" },
  },
  todayBorder: "#E11D48",
  tooltipAccentText: "#065F46",
  tooltipAccentBg: "#ECFDF5",
};

export const RED_HEATMAP_PALETTE: HeatmapPalette = {
  swatches: {
    0: { bg: "#F1F5F9", border: "#CBD5E1" },
    1: { bg: "#FECDD3", border: "#0F172A" },
    2: { bg: "#FB7185", border: "#0F172A" },
    3: { bg: "#E11D48", border: "#0F172A" },
    4: { bg: "#9F1239", border: "#0F172A" },
  },
  todayBorder: "#1D4ED8",
  tooltipAccentText: "#9F1239",
  tooltipAccentBg: "#FFE4E6",
};

export function getHeatmapPalette(metric: HeatmapMetric): HeatmapPalette {
  return metric === "followUps" ? RED_HEATMAP_PALETTE : EMERALD_HEATMAP_PALETTE;
}

export function formatDmySlash(isoDate: string): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoDate;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function formatIstUpperDate(isoDate: string): string {
  return formatIstTooltipDate(isoDate).toUpperCase();
}

export function formatPercentLabel(
  num: number,
  denom: number,
  options?: { clamp?: boolean }
): string {
  if (!Number.isFinite(num) || !Number.isFinite(denom) || denom <= 0) {
    return "0%";
  }
  const shouldClamp = options?.clamp !== false;
  const pct = shouldClamp ? clampPct(num, denom, 1) : (num / denom) * 100;
  return `${pct >= 100 || Number.isInteger(pct) ? Math.round(pct) : pct.toFixed(1)}%`;
}

/**
 * Square-root perceptual bar scaling clamped safely so small percentages stay readable.
 */
export function computeSqrtBarWidth(count: number, baseline: number): number {
  if (!Number.isFinite(count) || count <= 0) return 0;
  const denom = Math.max(baseline, count, 1);
  return Math.max(6, Math.min(100, Math.round(Math.sqrt(count / denom) * 100)));
}

export function computeCascadeFunnel(
  buckets: readonly HeatmapBucket[],
  year: number | "all",
  selectedDate: string | null,
  fallbackFullYear?: Partial<CascadeFunnelCounts>
): CascadeFunnelCounts {
  // When viewing canonical "All" scope with no single day clicked, use canonical KPI totals directly
  // so Cascade Train, State Table, Heatmap, and 3D Map always agree to the exact patient count.
  if (year === "all" && !selectedDate && fallbackFullYear) {
    return {
      screened: fallbackFullYear.screened ?? 0,
      suspected: fallbackFullYear.suspected ?? fallbackFullYear.referred ?? 0,
      referred: fallbackFullYear.referred ?? 0,
      diagnosed: fallbackFullYear.diagnosed ?? 0,
      linked: fallbackFullYear.linked ?? 0,
      pendingFollowUp: fallbackFullYear.pendingFollowUp ?? 0,
      hasCascadeFields: true,
    };
  }

  const prefix = year === "all" ? "" : `${year}-`;
  let screened = 0;
  let suspected = 0;
  let referred = 0;
  let diagnosed = 0;
  let linked = 0;
  let pendingFollowUp = 0;
  let hasCascadeFields = false;

  for (const b of buckets) {
    if (prefix && !b.date.startsWith(prefix)) continue;
    if (selectedDate && b.date !== selectedDate) continue;

    if (
      typeof b.suspected === "number" ||
      typeof b.documented === "number" ||
      typeof b.referred === "number" ||
      typeof b.diagnosed === "number" ||
      typeof b.linked === "number" ||
      typeof b.pendingFollowUp === "number"
    ) {
      hasCascadeFields = true;
    }

    screened += typeof b.screened === "number" ? b.screened : b.count;
    // Support both new canonical buckets (`suspected` / `documented`) and legacy cached buckets (`referred` = suspected pool)
    if (typeof b.suspected === "number") {
      suspected += b.suspected;
      referred += typeof b.documented === "number" ? b.documented : 0;
    } else {
      suspected += typeof b.referred === "number" ? b.referred : 0;
      referred += typeof b.documented === "number" ? b.documented : 0;
    }
    diagnosed += typeof b.diagnosed === "number" ? b.diagnosed : 0;
    linked += typeof b.linked === "number" ? b.linked : 0;
    pendingFollowUp += typeof b.pendingFollowUp === "number" ? b.pendingFollowUp : 0;
  }

  // Only fall back to full-year live KPIs when unfiltered and buckets lack cascade fields
  if (!selectedDate && !hasCascadeFields && fallbackFullYear) {
    return {
      screened: fallbackFullYear.screened ?? screened,
      suspected: fallbackFullYear.suspected ?? 0,
      referred: fallbackFullYear.referred ?? 0,
      diagnosed: fallbackFullYear.diagnosed ?? 0,
      linked: fallbackFullYear.linked ?? 0,
      pendingFollowUp: fallbackFullYear.pendingFollowUp ?? 0,
      hasCascadeFields: true,
    };
  }

  return {
    screened,
    suspected,
    referred,
    diagnosed,
    linked,
    pendingFollowUp,
    hasCascadeFields,
  };
}
