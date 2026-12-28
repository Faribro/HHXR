import type { CascadeKpis, InmateRecord } from "../../types/hhxr.ts";
import { normalizeGeographicKey } from "./normalizeGeographicKey.ts";
import { getGisStateConfig } from "./stateRegistry.ts";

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

function pct(num: number, den: number): number {
  if (den <= 0) return 0;
  return Math.round((num / den) * 100);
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
  const screened = k.screened || 0;
  const suspected = k.referred || 0;
  const tbDiagnosed = k.diagnosedTb || 0;
  const hivPositive = k.diagnosedHiv || 0;
  const diagnosedTotal = k.diagnosedTotal || 0;
  return {
    screened,
    suspected,
    suspectedPct: pct(suspected, screened),
    referred: k.documented || 0,
    tbDiagnosed,
    hivPositive,
    tbHivCoinfected: Math.max(0, tbDiagnosed + hivPositive - diagnosedTotal),
    diagnosedTotal,
    tbTreatment: k.tbTreatmentInitiated || 0,
    artInitiated: k.artInitiated || 0,
    pendingFollowUp: k.pendingFollowUp || 0,
    tbLinkagePct: k.tbLinkagePct ?? pct(k.tbTreatmentInitiated || 0, tbDiagnosed),
    artLinkagePct: k.artLinkagePct ?? pct(k.artInitiated || 0, hivPositive),
  };
}

export function aggregateRecordsToGisMetrics(records: readonly InmateRecord[]): GisCascadeMetrics {
  let screened = 0;
  let suspected = 0;
  let referred = 0;
  let tbDiagnosed = 0;
  let hivPositive = 0;
  let tbHivCoinfected = 0;
  let diagnosedTotal = 0;
  let tbTreatment = 0;
  let artInitiated = 0;
  let pendingFollowUp = 0;

  for (const r of records) {
    screened += 1;
    const isSusp = Boolean(r.isPresumptive || r.isReferred);
    if (isSusp) suspected += 1;
    if (r.isReferred && (r.referralDate || r.referralFacility)) referred += 1;
    if (r.isTbDiagnosed) tbDiagnosed += 1;
    if (r.isHivPositive) hivPositive += 1;
    if (r.isTbDiagnosed && r.isHivPositive) tbHivCoinfected += 1;
    if (r.isTbDiagnosed || r.isHivPositive) diagnosedTotal += 1;
    if (r.isTbTreatmentInitiated) tbTreatment += 1;
    if (r.isArtInitiated) artInitiated += 1;
    if (
      r.derivedStatus === "pending_referral" ||
      r.derivedStatus === "pending_diagnosis" ||
      r.derivedStatus === "pending_treatment" ||
      r.derivedStatus === "pending_art"
    ) {
      pendingFollowUp += 1;
    }
  }

  return {
    screened,
    suspected,
    suspectedPct: pct(suspected, screened),
    referred,
    tbDiagnosed,
    hivPositive,
    tbHivCoinfected,
    diagnosedTotal,
    tbTreatment,
    artInitiated,
    pendingFollowUp,
    tbLinkagePct: pct(tbTreatment, tbDiagnosed),
    artLinkagePct: pct(artInitiated, hivPositive),
  };
}

export function filterRecordsByMonth(
  records: readonly InmateRecord[],
  monthParam: string | null | undefined
): InmateRecord[] {
  if (!monthParam) return [...records];
  const ym = monthParam.trim();
  if (!/^\d{4}-\d{2}$/.test(ym)) return [...records];
  return records.filter((r) => typeof r.cxrDate === "string" && r.cxrDate.startsWith(ym));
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
    if (r.cxrDate && /^\d{4}-\d{2}/.test(r.cxrDate)) {
      monthSet.add(r.cxrDate.slice(0, 7));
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
