/**
 * Shared year-range bounds & chronological month rollover helpers.
 * Single source of truth across StateMonthsClient, MonthNavBar, and sheetsEngine.
 */
export const AVAILABLE_YEARS: readonly number[] = [2026, 2027];

export const MONTH_ABBRS = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
] as const;

const FULL_MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const YM_REGEX = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function parseYearMonth(
  ym: string
): { year: number; month: number } | null {
  const m = YM_REGEX.exec(ym.trim());
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]) };
}

/**
 * Resolves the chronologically adjacent month across year boundaries.
 * - DEC 2026 + 1 -> JAN 2027 (if 2027 is in allowedYears)
 * - JAN 2026 - 1 -> DEC 2025 (if 2025 is in allowedYears), else null
 * - Never wraps around within the same year.
 * - Returns null on invalid input or when stepping beyond allowedYears.
 */
export function resolveAdjacentMonth(
  currentYm: string,
  delta: -1 | 1,
  allowedYears: readonly number[] = AVAILABLE_YEARS
): string | null {
  const parsed = parseYearMonth(currentYm);
  if (!parsed || allowedYears.length === 0) return null;

  let nextYear = parsed.year;
  let nextMonth = parsed.month + delta;

  if (nextMonth > 12) {
    nextMonth = 1;
    nextYear += 1;
  } else if (nextMonth < 1) {
    nextMonth = 12;
    nextYear -= 1;
  }

  if (!allowedYears.includes(nextYear)) {
    return null;
  }

  return `${nextYear}-${String(nextMonth).padStart(2, "0")}`;
}

/**
 * Switches the year while preserving the currently viewed month slot
 * (e.g., FEB 2026 -> FEB 2027). Returns null if invalid or disallowed.
 */
export function buildYearSwitchMonth(
  currentYm: string,
  targetYear: number,
  allowedYears: readonly number[] = AVAILABLE_YEARS
): string | null {
  const parsed = parseYearMonth(currentYm);
  if (!parsed || !allowedYears.includes(targetYear)) return null;
  return `${targetYear}-${String(parsed.month).padStart(2, "0")}`;
}

/** Formats "2027-01" -> "January 2027" for accessible labels and tooltips. */
export function formatMonthTitle(ym: string): string {
  const parsed = parseYearMonth(ym);
  if (!parsed) return ym;
  return `${FULL_MONTH_NAMES[parsed.month - 1]} ${parsed.year}`;
}

/** Formats "2026-02" -> "FEB 2026" for the command bar stepper. */
export function formatMonthStepperLabel(ym: string): string {
  const parsed = parseYearMonth(ym);
  if (!parsed) return ym.toUpperCase();
  return `${MONTH_ABBRS[parsed.month - 1]} ${parsed.year}`;
}

const ISO_DATE_REGEX = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/**
 * Resolves the chronologically adjacent calendar day across month & year boundaries.
 * - "2026-02-28" + 1 -> "2026-03-01"
 * - "2026-12-31" + 1 -> "2027-01-01" (when 2027 is in allowedYears)
 * - Returns null on invalid input or when stepping outside allowedYears.
 */
export function resolveAdjacentDay(
  currentIso: string,
  delta: -1 | 1,
  allowedYears: readonly number[] = AVAILABLE_YEARS
): string | null {
  const m = ISO_DATE_REGEX.exec(currentIso.trim());
  if (!m || allowedYears.length === 0) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== mo - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  dt.setUTCDate(dt.getUTCDate() + delta);
  const nextY = dt.getUTCFullYear();
  if (!allowedYears.includes(nextY)) return null;
  const nextM = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const nextD = String(dt.getUTCDate()).padStart(2, "0");
  return `${nextY}-${nextM}-${nextD}`;
}

/** Formats "2026-02-18" -> "18 FEB 2026" for the command bar stepper. */
export function formatDayStepperLabel(iso: string): string {
  const m = ISO_DATE_REGEX.exec(iso.trim());
  if (!m) return iso.toUpperCase();
  const d = Number(m[3]);
  const mo = Number(m[2]);
  return `${d} ${MONTH_ABBRS[mo - 1]} ${m[1]}`;
}

/** Formats "2026-02-18" -> "18 Feb 2026" for table date cells. */
export function formatShortDateDmy(iso: string): string {
  const m = ISO_DATE_REGEX.exec((iso || "").trim());
  if (!m) return iso || "";
  const d = Number(m[3]);
  const mo = Number(m[2]);
  const monTitle = FULL_MONTH_NAMES[mo - 1].slice(0, 3);
  return `${d} ${monTitle} ${m[1]}`;
}

export type StageSegmentStatus = "filled" | "pending" | "empty";

export interface StageSegmentInput {
  isPresumptive: boolean;
  isReferred: boolean;
  referralStatus?: string;
  testResult?: string;
  diagnosisResult?: string;
  isTbDiagnosed: boolean;
  isHivPositive: boolean;
  isTbTreatmentInitiated: boolean;
  isArtInitiated: boolean;
  derivedStatus?: string;
}

export interface StageSegment {
  key: "screened" | "referred" | "diagnosed" | "tbTx" | "artTx";
  label: string;
  color: string;
  status: StageSegmentStatus;
}

/**
 * Pure 5-segment cascade micro-bar builder using exact Pass 9 colors.
 */
export function buildInmateStageSegments(row: StageSegmentInput): StageSegment[] {
  const hasDiagnosis =
    row.isTbDiagnosed ||
    row.isHivPositive ||
    Boolean(
      row.diagnosisResult && !/^(pending|awaited|n\/a|-)?$/i.test(row.diagnosisResult.trim())
    );
  const dxPending =
    row.isPresumptive &&
    row.isReferred &&
    !hasDiagnosis &&
    (!row.testResult || /pending|awaited/i.test(row.testResult) || row.derivedStatus === "pending_diagnosis");

  return [
    {
      key: "screened",
      label: "Screened",
      color: "#1E3A8A",
      status: "filled",
    },
    {
      key: "referred",
      label: "Suspected / Referred",
      color: "#D97706",
      status: !row.isPresumptive
        ? "empty"
        : row.isReferred
        ? "filled"
        : "pending",
    },
    {
      key: "diagnosed",
      label: "Diagnosed",
      color: "#DC2626",
      status: hasDiagnosis ? "filled" : dxPending ? "pending" : "empty",
    },
    {
      key: "tbTx",
      label: "TB Treatment",
      color: "#0EA5E9",
      status: row.isTbTreatmentInitiated
        ? "filled"
        : row.isTbDiagnosed
        ? "pending"
        : "empty",
    },
    {
      key: "artTx",
      label: "ART Initiated",
      color: "#4ADE80",
      status: row.isArtInitiated
        ? "filled"
        : row.isHivPositive
        ? "pending"
        : "empty",
    },
  ];
}

/** Preserves the exact incoming [state] route parameter casing. */
export function formatMonthNavUrl(
  routeStateParam: string,
  yearMonth: string
): string {
  return `/dashboard/${encodeURIComponent(routeStateParam)}/${yearMonth}`;
}

export function formatMonthsBackUrl(
  routeStateParam: string,
  year: number
): string {
  return `/dashboard/${encodeURIComponent(routeStateParam)}?year=${year}`;
}

export interface SplinePoint {
  x: number;
  y: number;
}

export interface MonotoneSplineResult {
  linePath: string;
  areaPath: string;
}

/**
 * Fritsch–Carlson monotone cubic spline SVG path builder.
 * Guarantees zero overshoot below baselineY (y <= baselineY in SVG coords)
 * when active months taper to zero-count months.
 */
export function buildMonotoneSpline(
  points: readonly SplinePoint[],
  baselineY: number
): MonotoneSplineResult {
  const n = points.length;
  if (n === 0) return { linePath: "", areaPath: "" };
  if (n === 1) {
    const p = points[0];
    const linePath = `M ${p.x.toFixed(2)} ${p.y.toFixed(2)}`;
    const areaPath = `${linePath} L ${p.x.toFixed(2)} ${baselineY.toFixed(2)} Z`;
    return { linePath, areaPath };
  }

  // Clamp y safely to <= baselineY before computing slopes
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => Math.min(baselineY, p.y));

  // Segment lengths & secant slopes
  const dx: number[] = new Array(n - 1);
  const dy: number[] = new Array(n - 1);
  const m: number[] = new Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    dx[i] = xs[i + 1] - xs[i];
    dy[i] = ys[i + 1] - ys[i];
    m[i] = dx[i] > 0 ? dy[i] / dx[i] : 0;
  }

  // Initial tangents
  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = m[0];
  tangents[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (m[i - 1] + m[i]) / 2;
    }
  }

  // Fritsch–Carlson monotonicity enforcement
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(m[i]) < 1e-9) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / m[i];
      const b = tangents[i + 1] / m[i];
      const sq = a * a + b * b;
      if (sq > 9) {
        const t = 3 / Math.sqrt(sq);
        tangents[i] = t * a * m[i];
        tangents[i + 1] = t * b * m[i];
      }
    }
  }

  // Convert Hermite tangents to cubic Bezier control points
  let linePath = `M ${xs[0].toFixed(2)} ${ys[0].toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i];
    const cp1x = xs[i] + h / 3;
    const cp1y = Math.min(baselineY, ys[i] + (tangents[i] * h) / 3);
    const cp2x = xs[i + 1] - h / 3;
    const cp2y = Math.min(baselineY, ys[i + 1] - (tangents[i + 1] * h) / 3);
    linePath += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${xs[i + 1].toFixed(2)} ${ys[i + 1].toFixed(2)}`;
  }

  const areaPath = `${linePath} L ${xs[n - 1].toFixed(2)} ${baselineY.toFixed(2)} L ${xs[0].toFixed(2)} ${baselineY.toFixed(2)} Z`;
  return { linePath, areaPath };
}

/** Computes edge-clamped sparkline vertices centered beneath 12 equal month columns. */
export function computeSparklineGeometry(
  screenedCounts: readonly number[],
  width: number,
  height: number,
  topPad = 8,
  bottomPad = 4
): {
  baselineY: number;
  maxVal: number;
  colW: number;
  vertices: Array<SplinePoint & { count: number }>;
  spline: MonotoneSplineResult;
} {
  const safeW = Math.max(120, width);
  const safeH = Math.max(24, height);
  const baselineY = Math.max(topPad + 1, safeH - bottomPad);
  const colW = safeW / 12;

  const counts12 = Array.from({ length: 12 }, (_, i) =>
    Math.max(0, screenedCounts[i] ?? 0)
  );
  const maxVal = Math.max(...counts12, 0);

  const usableH = Math.max(1, baselineY - topPad);
  const vertices = counts12.map((count, i) => ({
    x: (i + 0.5) * colW,
    y: maxVal > 0 ? baselineY - (count / maxVal) * usableH : baselineY,
    count,
  }));

  if (maxVal === 0) {
    const linePath = `M 0.00 ${baselineY.toFixed(2)} L ${safeW.toFixed(2)} ${baselineY.toFixed(2)}`;
    const areaPath = `${linePath} L ${safeW.toFixed(2)} ${safeH.toFixed(2)} L 0.00 ${safeH.toFixed(2)} Z`;
    return {
      baselineY,
      maxVal: 0,
      colW,
      vertices,
      spline: { linePath, areaPath },
    };
  }

  // Clamp outer edges flush to x=0 and x=width (repeating edge heights cleanly)
  const paddedPoints: SplinePoint[] = [
    { x: 0, y: vertices[0].y },
    ...vertices.map((v) => ({ x: v.x, y: v.y })),
    { x: safeW, y: vertices[vertices.length - 1].y },
  ];

  return {
    baselineY,
    maxVal,
    colW,
    vertices,
    spline: buildMonotoneSpline(paddedPoints, baselineY),
  };
}

export interface MultiSeriesSparklineEntry {
  screened: number;
  referred: number; // Card 02: Suspected
  diagnosed: number;
  tbTx: number;
  artTx: number;
}

export type SparklineSeriesKey =
  | "screened"
  | "referred"
  | "diagnosed"
  | "tbTx"
  | "artTx";

export interface MultiSeriesSparklineGeometry {
  baselineY: number;
  maxVal: number;
  colW: number;
  series: Record<
    SparklineSeriesKey,
    {
      vertices: Array<SplinePoint & { count: number }>;
      spline: MonotoneSplineResult;
    }
  >;
}

const SPARKLINE_KEYS: readonly SparklineSeriesKey[] = [
  "screened",
  "referred",
  "diagnosed",
  "tbTx",
  "artTx",
];

/**
 * Computes all 5 clinical cascade sparkline paths on a SINGLE shared linear Y-axis.
 * - maxVal uses the global max across all 5 indicators so cross-month follow-ups never clip.
 * - Tied counts share the exact same vertical coordinate.
 * - All curves are flush from x=0 to x=width and never overshoot below baselineY.
 */
export function computeMultiSeriesSparklineGeometry(
  entries: readonly MultiSeriesSparklineEntry[],
  width: number,
  height: number,
  topPad = 8,
  bottomPad = 4
): MultiSeriesSparklineGeometry {
  const safeW = Math.max(120, width);
  const safeH = Math.max(24, height);
  const baselineY = Math.max(topPad + 1, safeH - bottomPad);
  const colW = safeW / 12;

  const normalized = Array.from({ length: 12 }, (_, i) => {
    const e = entries[i];
    return {
      screened: Math.max(0, e?.screened ?? 0),
      referred: Math.max(0, e?.referred ?? 0),
      diagnosed: Math.max(0, e?.diagnosed ?? 0),
      tbTx: Math.max(0, e?.tbTx ?? 0),
      artTx: Math.max(0, e?.artTx ?? 0),
    };
  });

  const maxVal = Math.max(
    ...normalized.flatMap((m) => [
      m.screened,
      m.referred,
      m.diagnosed,
      m.tbTx,
      m.artTx,
    ]),
    0
  );
  const usableH = Math.max(1, baselineY - topPad);

  const flatLine = `M 0.00 ${baselineY.toFixed(2)} L ${safeW.toFixed(2)} ${baselineY.toFixed(2)}`;
  const flatArea = `${flatLine} L ${safeW.toFixed(2)} ${safeH.toFixed(2)} L 0.00 ${safeH.toFixed(2)} Z`;

  const series = {} as MultiSeriesSparklineGeometry["series"];

  for (const key of SPARKLINE_KEYS) {
    const vertices = normalized.map((m, i) => {
      const count = m[key];
      return {
        x: (i + 0.5) * colW,
        y: maxVal > 0 ? baselineY - (count / maxVal) * usableH : baselineY,
        count,
      };
    });

    if (maxVal === 0) {
      series[key] = {
        vertices,
        spline: { linePath: flatLine, areaPath: flatArea },
      };
      continue;
    }

    const paddedPoints: SplinePoint[] = [
      { x: 0, y: vertices[0].y },
      ...vertices.map((v) => ({ x: v.x, y: v.y })),
      { x: safeW, y: vertices[vertices.length - 1].y },
    ];

    series[key] = {
      vertices,
      spline: buildMonotoneSpline(paddedPoints, baselineY),
    };
  }

  return { baselineY, maxVal, colW, series };
}

export type WaveSeriesKey =
  | "screened"
  | "suspected"
  | "referred"
  | "diagnosed"
  | "tbTreatment"
  | "artInitiated";

export interface MonthNavWaveBucket {
  ym: string;
  screened: number;
  suspected: number;
  referred: number;
  diagnosed: number;
  tbTreatment: number;
  artInitiated: number;
}

export interface MonthNavWaveSpec {
  key: WaveSeriesKey;
  label: string;
  color: string;
  strokeWidth: number;
  ceiling: number;
  hasAreaFill: boolean;
  nodeRadius: number;
  activeNodeRadius: number;
}

/**
 * Exact Pass 27C 6-car train palette & tiered ceilings for MonthNavBar wave curves.
 * Render order: bottom -> top so Screened wash sits behind all downstream waves.
 */
export const MONTH_NAV_WAVE_SPECS: readonly MonthNavWaveSpec[] = [
  {
    key: "screened",
    label: "Screened",
    color: "#1E3A8A",
    strokeWidth: 2.2,
    ceiling: 0.92,
    hasAreaFill: true,
    nodeRadius: 3,
    activeNodeRadius: 3.6,
  },
  {
    key: "suspected",
    label: "Suspected",
    color: "#D97706",
    strokeWidth: 1.7,
    ceiling: 0.66,
    hasAreaFill: false,
    nodeRadius: 2.4,
    activeNodeRadius: 3,
  },
  {
    key: "referred",
    label: "Referred",
    color: "#6D28D9",
    strokeWidth: 1.5,
    ceiling: 0.52,
    hasAreaFill: false,
    nodeRadius: 2.4,
    activeNodeRadius: 3,
  },
  {
    key: "diagnosed",
    label: "Diagnosed",
    color: "#DC2626",
    strokeWidth: 1.5,
    ceiling: 0.4,
    hasAreaFill: false,
    nodeRadius: 2.4,
    activeNodeRadius: 3,
  },
  {
    key: "tbTreatment",
    label: "TB Treatment",
    color: "#0284C7",
    strokeWidth: 1.4,
    ceiling: 0.3,
    hasAreaFill: false,
    nodeRadius: 2.4,
    activeNodeRadius: 3,
  },
  {
    key: "artInitiated",
    label: "ART Initiated",
    color: "#16A34A",
    strokeWidth: 1.4,
    ceiling: 0.2,
    hasAreaFill: false,
    nodeRadius: 2.4,
    activeNodeRadius: 3,
  },
];

export interface MonthNavWaveGeometry {
  baselineY: number;
  hasAnyData: boolean;
  colW: number;
  series: Record<
    WaveSeriesKey,
    {
      maxVal: number;
      vertices: Array<SplinePoint & { count: number }>;
      spline: MonotoneSplineResult;
    }
  >;
}

/**
 * Computes all 6 cascade wave curves with independent per-series square-root normalization.
 * - Keeps smaller non-zero downstream series clearly legible inside distinct ceiling tiers.
 * - Honest zero floor: any val <= 0 sits strictly on baselineY.
 * - Uses Fritsch–Carlson monotone cubic splines with flush edges (x = 0..width) and zero overshoot.
 */
export function buildMonthNavWavePaths(
  monthlyBuckets: readonly Partial<MonthNavWaveBucket>[],
  width: number,
  height: number,
  topPad = 6,
  bottomPad = 8
): MonthNavWaveGeometry {
  const safeW = Math.max(120, width);
  const safeH = Math.max(24, height);
  const baselineY = Math.max(topPad + 1, safeH - bottomPad);
  const usableH = Math.max(1, baselineY - topPad);
  const colW = safeW / 12;

  const normalized12: MonthNavWaveBucket[] = Array.from({ length: 12 }, (_, i) => {
    const b = monthlyBuckets[i];
    return {
      ym: b?.ym ?? `month-${i + 1}`,
      screened: Math.max(0, b?.screened ?? 0),
      suspected: Math.max(0, b?.suspected ?? 0),
      referred: Math.max(0, b?.referred ?? 0),
      diagnosed: Math.max(0, b?.diagnosed ?? 0),
      tbTreatment: Math.max(0, b?.tbTreatment ?? 0),
      artInitiated: Math.max(0, b?.artInitiated ?? 0),
    };
  });

  const flatLine = `M 0.00 ${baselineY.toFixed(2)} L ${safeW.toFixed(2)} ${baselineY.toFixed(2)}`;
  const flatArea = `${flatLine} L ${safeW.toFixed(2)} ${baselineY.toFixed(2)} L 0.00 ${baselineY.toFixed(2)} Z`;

  let hasAnyData = false;
  const series = {} as MonthNavWaveGeometry["series"];

  for (const spec of MONTH_NAV_WAVE_SPECS) {
    const seriesMax = Math.max(...normalized12.map((m) => m[spec.key]), 0);
    if (seriesMax > 0) hasAnyData = true;
    const sqrtMax = seriesMax > 0 ? Math.sqrt(seriesMax) : 0;

    const vertices = normalized12.map((m, i) => {
      const count = m[spec.key];
      const y =
        count <= 0 || sqrtMax === 0
          ? baselineY
          : baselineY - (Math.sqrt(count) / sqrtMax) * usableH * spec.ceiling;
      return {
        x: (i + 0.5) * colW,
        y: Math.min(baselineY, y),
        count,
      };
    });

    if (seriesMax === 0) {
      series[spec.key] = {
        maxVal: 0,
        vertices,
        spline: { linePath: flatLine, areaPath: flatArea },
      };
      continue;
    }

    const paddedPoints: SplinePoint[] = [
      { x: 0, y: vertices[0].y },
      ...vertices.map((v) => ({ x: v.x, y: v.y })),
      { x: safeW, y: vertices[vertices.length - 1].y },
    ];

    series[spec.key] = {
      maxVal: seriesMax,
      vertices,
      spline: buildMonotoneSpline(paddedPoints, baselineY),
    };
  }

  return { baselineY, hasAnyData, colW, series };
}

/** Computes unique TB+HIV co-infected client count from totals. */
export function computeCoInfected(
  diagnosedTotal: number,
  tbPositive: number,
  hivPositive: number
): number {
  return Math.max(0, tbPositive + hivPositive - diagnosedTotal);
}

export type NotificationUrgency = "tb_tx" | "art_tx" | "referral";

export interface ScopedNotificationInput {
  stateCode: string;
  yearMonth: string;
  date?: string; // "YYYY-MM-DD" optional
  urgency: NotificationUrgency;
  count: number;
}

export interface ScopedNotificationItem {
  id: string;
  stateCode: string;
  yearMonth: string;
  date?: string;
  urgency: NotificationUrgency;
  count: number;
  label: string;
  href: string;
}

const URGENCY_RANK: Record<NotificationUrgency, number> = {
  tb_tx: 0,
  art_tx: 1,
  referral: 2,
};

const URGENCY_TEXT: Record<NotificationUrgency, string> = {
  tb_tx: "TB Tx Initiation Pending",
  art_tx: "ART Initiation Pending",
  referral: "Referral / Follow-Up Pending",
};

/**
 * Builds urgency-ordered, optionally state-scoped pending-action notifications.
 * Order: TB Tx Pending -> ART Pending -> Referral/Follow-Up Pending, then oldest date first.
 */
export function buildPendingNotifications(
  items: readonly ScopedNotificationInput[],
  stateFilter?: string
): ScopedNotificationItem[] {
  const normalizedFilter = stateFilter?.trim().toUpperCase();
  return items
    .filter(
      (it) =>
        it.count > 0 &&
        (!normalizedFilter || it.stateCode.toUpperCase() === normalizedFilter)
    )
    .slice()
    .sort((a, b) => {
      const rankDiff = URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency];
      if (rankDiff !== 0) return rankDiff;
      const dateA = a.date || `${a.yearMonth}-01`;
      const dateB = b.date || `${b.yearMonth}-01`;
      return dateA.localeCompare(dateB);
    })
    .map((it, idx) => {
      const monthShort = formatMonthTitle(it.yearMonth).replace(
        /^([A-Za-z]{3})[a-z]+\s+/,
        "$1 "
      );
      const href = it.date
        ? `/dashboard/${it.stateCode}/${it.yearMonth}/${it.date}`
        : `/dashboard/${it.stateCode}/${it.yearMonth}`;
      return {
        id: `${it.stateCode}-${it.yearMonth}-${it.date || "m"}-${it.urgency}-${idx}`,
        stateCode: it.stateCode,
        yearMonth: it.yearMonth,
        date: it.date,
        urgency: it.urgency,
        count: it.count,
        label: `${monthShort} · ${it.stateCode} · ${it.count} ${URGENCY_TEXT[it.urgency]}`,
        href,
      };
    });
}
