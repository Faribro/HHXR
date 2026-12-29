import type { CascadeKpis, InmateRecord } from "../../types/hhxr.ts";
import {
  clampPct,
  computeCascadeMetrics,
  fromCascadeKpis as fromCanonicalCascadeKpis,
  isPendingFollowUpRecord,
  isSuspectedRecord,
} from "../metrics/cascadeMetrics.ts";
import { normalizeGeographicKey } from "./normalizeGeographicKey.ts";
import { getGisStateConfig } from "./stateRegistry.ts";

export const PROGRAM_MIN_DATE = "2024-01-01";

export interface GisCascadeMetrics {
  screened: number;
  suspected: number;
  suspectedPct: number;
  referred: number;
  tbDiagnosed: number;
  hivPositive: number;
  tbHivCoinfected: number;
  diagnosedTotal: number;
  tbTreatment: number;
  artInitiated: number;
  pendingFollowUp: number;
  tbLinkagePct: number;
  artLinkagePct: number;
}

export interface GisStateSummaryNode extends GisCascadeMetrics {
  code: string;
  name: string;
  center: [number, number];
  bbox: [number, number, number, number];
  geojsonFile: string;
  defaultZoom: number;
  facilityCount: number;
  districtCount: number;
}

export interface GisDistrictMetricNode extends GisCascadeMetrics {
  districtKey: string;
  districtName: string;
  facilityCount: number;
  facilities: Array<{
    name: string;
    screened: number;
    pendingFollowUp: number;
    diagnosedTotal: number;
  }>;
}

export interface GisDistrictHotspot extends GisCascadeMetrics {
  stateCode: string;
  districtKey: string;
  districtName: string;
  lng: number;
  lat: number;
  facilityCount: number;
}

export interface GisTimelineBounds {
  minDate: string | null;
  maxDate: string | null;
  outlierCount: number;
}

export interface GisTimelineBucket {
  month: string; // YYYY-MM
  screened: number;
  pendingFollowUp: number;
  diagnosedTotal: number;
  suspected: number;
  tbTreatment: number;
  artInitiated: number;
}

function pct(num: number, den: number): number {
  return clampPct(num, den, 0);
}

export function isValidIsoDate(val: string | null | undefined): val is string {
  if (!val || !/^\d{4}-\d{2}-\d{2}$/.test(val.trim())) return false;
  const s = val.trim();
  const [y, m, d] = s.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Parses heterogeneous sheet date formats (ISO, ISO timestamp, DD/MM/YYYY, DD-MM-YYYY,
 * DD/MM/YY, MM/DD/YYYY fallback, or Excel serial numbers) into canonical `YYYY-MM-DD`.
 * Never throws; returns `null` when missing or unparseable.
 */
export function extractIsoDate(rawDate: string | null | undefined): string | null {
  if (!rawDate) return null;
  const s = String(rawDate).trim();
  if (!s) return null;

  // 1. ISO date or timestamp: 2026-04-09 / 2026-04-09T12:00:00Z
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const candidate = s.slice(0, 10);
    return isValidIsoDate(candidate) ? candidate : null;
  }

  // 2. Numeric Excel serial date (roughly 1990..2050 -> 32874..54789)
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Math.floor(Number(s));
    if (serial >= 32874 && serial <= 54789) {
      const utcMs = Date.UTC(1899, 11, 30) + serial * 86_400_000;
      const iso = new Date(utcMs).toISOString().slice(0, 10);
      return isValidIsoDate(iso) ? iso : null;
    }
  }

  // 3. Slash/dash numeric dates: DD/MM/YYYY, DD-MM-YYYY, DD/MM/YY, or MM/DD/YYYY
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  if (m) {
    const p1 = Number(m[1]);
    const p2 = Number(m[2]);
    let y = Number(m[3]);
    if (y < 100) y += y >= 70 ? 1900 : 2000;

    // Prefer DD/MM/YYYY (MoHFW Indian register convention)
    const dmy = `${y}-${String(p2).padStart(2, "0")}-${String(p1).padStart(2, "0")}`;
    if (isValidIsoDate(dmy)) return dmy;

    // Fallback to MM/DD/YYYY if first part <= 12
    if (p1 <= 12) {
      const mdy = `${y}-${String(p1).padStart(2, "0")}-${String(p2).padStart(2, "0")}`;
      if (isValidIsoDate(mdy)) return mdy;
    }
  }

  return null;
}

export function getProgramMaxDate(refDate: Date = new Date()): string {
  const d = new Date(refDate.getTime() + 30 * 24 * 60 * 60 * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function isRecordDateOutlier(
  isoDate: string | null,
  maxDate: string = getProgramMaxDate()
): boolean {
  if (!isoDate) return false;
  return isoDate < PROGRAM_MIN_DATE || isoDate > maxDate;
}

export function emptyGisMetrics(): GisCascadeMetrics {
  return {
    screened: 0,
    suspected: 0,
    suspectedPct: 0,
    referred: 0,
    tbDiagnosed: 0,
    hivPositive: 0,
    tbHivCoinfected: 0,
    diagnosedTotal: 0,
    tbTreatment: 0,
    artInitiated: 0,
    pendingFollowUp: 0,
    tbLinkagePct: 0,
    artLinkagePct: 0,
  };
}

export function fromCascadeKpis(k: CascadeKpis): GisCascadeMetrics {
  const m = fromCanonicalCascadeKpis(k);
  return {
    screened: m.screened,
    suspected: m.suspected,
    suspectedPct: Math.round(m.suspectedPct),
    referred: m.referred,
    tbDiagnosed: m.diagnosedTb,
    hivPositive: m.diagnosedHiv,
    tbHivCoinfected: m.tbHivCoinfected,
    diagnosedTotal: m.diagnosedTotal,
    tbTreatment: m.tbTreatmentInitiated,
    artInitiated: m.artInitiated,
    pendingFollowUp: m.pendingFollowUp,
    tbLinkagePct: Math.round(m.tbLinkagePct),
    artLinkagePct: Math.round(m.artLinkagePct),
  };
}

export function isPendingRecord(r: InmateRecord): boolean {
  return isPendingFollowUpRecord(r);
}

export function aggregateRecordsToGisMetrics(records: readonly InmateRecord[]): GisCascadeMetrics {
  const m = computeCascadeMetrics(records);
  return {
    screened: m.screened,
    suspected: m.suspected,
    suspectedPct: Math.round(m.suspectedPct),
    referred: m.referred,
    tbDiagnosed: m.diagnosedTb,
    hivPositive: m.diagnosedHiv,
    tbHivCoinfected: m.tbHivCoinfected,
    diagnosedTotal: m.diagnosedTotal,
    tbTreatment: m.tbTreatmentInitiated,
    artInitiated: m.artInitiated,
    pendingFollowUp: m.pendingFollowUp,
    tbLinkagePct: Math.round(m.tbLinkagePct),
    artLinkagePct: Math.round(m.artLinkagePct),
  };
}

export function filterRecordsByMonth(
  records: readonly InmateRecord[],
  monthParam: string | null | undefined
): InmateRecord[] {
  if (!monthParam) return [...records];
  const ym = monthParam.trim();
  if (!/^\d{4}-\d{2}$/.test(ym)) return [...records];
  return records.filter((r) => {
    const iso = extractIsoDate(r.cxrDate);
    return iso ? iso.startsWith(ym) : false;
  });
}

export interface DateFilterOptions {
  month?: string | null;
  from?: string | null;
  to?: string | null;
  includeOutliers?: boolean;
  maxDate?: string;
}

/**
 * Partitions records against the valid program date window (`2024-01-01` .. `today + 30d`).
 * CRITICAL: Rows with missing or unparseable screening dates are ALWAYS preserved in default
 * totals so states with partial date formatting (e.g. MP) never silently drop to 0.
 */
export function partitionRecordsByDateHygiene(
  records: readonly InmateRecord[],
  options?: { includeOutliers?: boolean; maxDate?: string }
): {
  hygieneRecords: InmateRecord[];
  outlierCount: number;
  minDate: string | null;
  maxDate: string | null;
} {
  const includeOutliers = Boolean(options?.includeOutliers);
  const ceiling = options?.maxDate || getProgramMaxDate();

  let outlierCount = 0;
  let minDate: string | null = null;
  let maxDate: string | null = null;
  const hygieneRecords: InmateRecord[] = [];

  for (const r of records) {
    const iso = extractIsoDate(r.cxrDate);
    const outlier = isRecordDateOutlier(iso, ceiling);
    if (outlier) outlierCount += 1;
    if (outlier && !includeOutliers) continue;

    hygieneRecords.push(r);
    if (iso) {
      if (!minDate || iso < minDate) minDate = iso;
      if (!maxDate || iso > maxDate) maxDate = iso;
    }
  }

  return { hygieneRecords, outlierCount, minDate, maxDate };
}

export function buildTimelineBuckets(records: readonly InmateRecord[]): GisTimelineBucket[] {
  const map = new Map<string, GisTimelineBucket>();
  for (const r of records) {
    const iso = extractIsoDate(r.cxrDate);
    if (!iso) continue;
    const month = iso.slice(0, 7);
    let b = map.get(month);
    if (!b) {
      b = {
        month,
        screened: 0,
        pendingFollowUp: 0,
        diagnosedTotal: 0,
        suspected: 0,
        tbTreatment: 0,
        artInitiated: 0,
      };
      map.set(month, b);
    }
    b.screened += 1;
    if (isPendingRecord(r)) b.pendingFollowUp += 1;
    if (r.isTbDiagnosed || r.isHivPositive) b.diagnosedTotal += 1;
    if (isSuspectedRecord(r)) b.suspected += 1;
    if (r.isTbTreatmentInitiated) b.tbTreatment += 1;
    if (r.isArtInitiated) b.artInitiated += 1;
  }
  return Array.from(map.values()).sort((a, b) => a.month.localeCompare(b.month));
}

export function filterRecordsByDateRange(
  records: readonly InmateRecord[],
  options: DateFilterOptions
): {
  records: InmateRecord[];
  timelineBounds: GisTimelineBounds;
  timelineBuckets: GisTimelineBucket[];
  availableMonths: string[];
} {
  const validFrom = isValidIsoDate(options.from) ? options.from.trim() : null;
  const validTo = isValidIsoDate(options.to) ? options.to.trim() : null;
  const validMonth =
    options.month && /^\d{4}-\d{2}$/.test(options.month.trim())
      ? options.month.trim()
      : null;

  const { hygieneRecords, outlierCount, minDate, maxDate } = partitionRecordsByDateHygiene(
    records,
    { includeOutliers: options.includeOutliers, maxDate: options.maxDate }
  );

  const timelineBuckets = buildTimelineBuckets(hygieneRecords);
  const availableMonths = timelineBuckets.map((b) => b.month);

  let filtered = hygieneRecords;
  if (validFrom || validTo) {
    filtered = hygieneRecords.filter((r) => {
      const iso = extractIsoDate(r.cxrDate);
      if (!iso) return false;
      if (validFrom && iso < validFrom) return false;
      if (validTo && iso > validTo) return false;
      return true;
    });
  } else if (validMonth) {
    filtered = filterRecordsByMonth(hygieneRecords, validMonth);
  }

  return {
    records: filtered,
    timelineBounds: { minDate, maxDate, outlierCount },
    timelineBuckets,
    availableMonths,
  };
}

/** Aggregates PII-free district & facility metrics for a single state. */
export function buildStateDistrictBreakdown(
  records: readonly InmateRecord[]
): {
  totals: GisCascadeMetrics;
  districts: GisDistrictMetricNode[];
  months: string[];
} {
  const monthSet = new Set<string>();
  const byDistrict = new Map<
    string,
    {
      displayName: string;
      records: InmateRecord[];
      facilities: Map<string, InmateRecord[]>;
    }
  >();

  for (const r of records) {
    const iso = extractIsoDate(r.cxrDate);
    if (iso) {
      monthSet.add(iso.slice(0, 7));
    }
    const rawDist = (r.district || "").trim() || (r.prisonFacility || "").trim() || "Unspecified";
    const key = normalizeGeographicKey(rawDist) || "unspecified";
    let bucket = byDistrict.get(key);
    if (!bucket) {
      bucket = { displayName: rawDist, records: [], facilities: new Map() };
      byDistrict.set(key, bucket);
    }
    bucket.records.push(r);

    const facName = (r.prisonFacility || "").trim() || rawDist;
    const facArr = bucket.facilities.get(facName) || [];
    facArr.push(r);
    bucket.facilities.set(facName, facArr);
  }

  const districts: GisDistrictMetricNode[] = [];
  for (const [districtKey, bucket] of byDistrict.entries()) {
    const metrics = aggregateRecordsToGisMetrics(bucket.records);
    const facilities = Array.from(bucket.facilities.entries())
      .map(([name, list]) => {
        const fm = aggregateRecordsToGisMetrics(list);
        return {
          name,
          screened: fm.screened,
          pendingFollowUp: fm.pendingFollowUp,
          diagnosedTotal: fm.diagnosedTotal,
        };
      })
      .sort((a, b) => b.pendingFollowUp - a.pendingFollowUp || b.screened - a.screened);

    districts.push({
      districtKey,
      districtName: bucket.displayName,
      facilityCount: facilities.length,
      facilities,
      ...metrics,
    });
  }

  districts.sort((a, b) => b.pendingFollowUp - a.pendingFollowUp || b.screened - a.screened);

  return {
    totals: aggregateRecordsToGisMetrics(records),
    districts,
    months: Array.from(monthSet).sort(),
  };
}

export function buildAuthorizedStateNode(
  stateCode: string,
  stateName: string,
  metrics: GisCascadeMetrics,
  facilityCount: number,
  districtCount: number
): GisStateSummaryNode | null {
  const cfg = getGisStateConfig(stateCode);
  if (!cfg) return null;
  return {
    code: cfg.code,
    name: stateName || cfg.name,
    center: cfg.center,
    bbox: cfg.bbox,
    geojsonFile: cfg.geojsonFile,
    defaultZoom: cfg.defaultZoom,
    facilityCount,
    districtCount,
    ...metrics,
  };
}

/**
 * Pure role-scoped helper producing lightweight, PII-free district hotspot points
 * preserving ALL 6 cascade metrics so optimistic district hydration never drops counts.
 */
export function buildDistrictHotspots(params: {
  stateCode: string;
  districts: readonly GisDistrictMetricNode[];
  centroids: ReadonlyMap<string, [number, number]>;
  resolveKey?: (districtName: string, fallbackFacility?: string) => string | null;
  fallbackCenter: [number, number];
}): GisDistrictHotspot[] {
  const { stateCode, districts, centroids, resolveKey, fallbackCenter } = params;
  const merged = new Map<string, GisDistrictHotspot>();

  for (const d of districts) {
    if (d.screened <= 0) continue;
    const matchedKey =
      (resolveKey ? resolveKey(d.districtName, d.facilities[0]?.name) : null) || d.districtKey;
    const coord = centroids.get(matchedKey) || centroids.get(d.districtKey) || fallbackCenter;
    const key = matchedKey || d.districtKey;
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, {
        stateCode,
        districtKey: key,
        districtName: d.districtName,
        lng: Number(coord[0].toFixed(4)),
        lat: Number(coord[1].toFixed(4)),
        screened: d.screened,
        suspected: d.suspected,
        suspectedPct: d.suspectedPct,
        referred: d.referred,
        tbDiagnosed: d.tbDiagnosed,
        hivPositive: d.hivPositive,
        tbHivCoinfected: d.tbHivCoinfected,
        diagnosedTotal: d.diagnosedTotal,
        tbTreatment: d.tbTreatment,
        artInitiated: d.artInitiated,
        pendingFollowUp: d.pendingFollowUp,
        tbLinkagePct: d.tbLinkagePct,
        artLinkagePct: d.artLinkagePct,
        facilityCount: d.facilityCount,
      });
    } else {
      const screened = existing.screened + d.screened;
      const suspected = existing.suspected + d.suspected;
      const tbDiagnosed = existing.tbDiagnosed + d.tbDiagnosed;
      const hivPositive = existing.hivPositive + d.hivPositive;
      const tbTreatment = existing.tbTreatment + d.tbTreatment;
      const artInitiated = existing.artInitiated + d.artInitiated;
      merged.set(key, {
        ...existing,
        screened,
        suspected,
        suspectedPct: pct(suspected, screened),
        referred: existing.referred + d.referred,
        tbDiagnosed,
        hivPositive,
        tbHivCoinfected: existing.tbHivCoinfected + d.tbHivCoinfected,
        diagnosedTotal: existing.diagnosedTotal + d.diagnosedTotal,
        tbTreatment,
        artInitiated,
        pendingFollowUp: existing.pendingFollowUp + d.pendingFollowUp,
        tbLinkagePct: pct(tbTreatment, tbDiagnosed),
        artLinkagePct: pct(artInitiated, hivPositive),
        facilityCount: existing.facilityCount + d.facilityCount,
      });
    }
  }

  return Array.from(merged.values());
}
