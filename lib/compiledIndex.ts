/**
 * Precomputed O(1) Dashboard Index (`CompiledDashboardIndex`).
 * Built ONCE per background sync in a single pass over parsed records.
 * Strictly PII-FREE aggregates only (zero inmate names, phones, addresses, or PINs)
 * so snapshots can be safely persisted to `.hhxr-cache/compiled-index.json` (local)
 * or `/tmp/hhxr-compiled-index.json` (Cloud Run).
 */
import type {
  CascadeKpis,
  DayMilestoneBucket,
  HeatmapBucket,
  InmateRecord,
  MonthlySeriesPoint,
  MonthSummaryCard,
  PmSummaryPayload,
  StateManifest,
  StateMonthsPayload,
  StateSummaryRow,
  UndatedRecordsSummary,
  VertexCalendarPayload,
} from "../types/hhxr.ts";
import {
  clampPct,
  isDiagnosedRecord,
  isDocumentedReferralRecord,
  isLinkedRecord,
  isPendingFollowUpRecord,
  isSuspectedRecord,
} from "./metrics/cascadeMetrics.ts";
import { AVAILABLE_YEARS } from "./monthNav.ts";
import {
  formatMonthFull,
  formatMonthShort,
  formatOrdinalDate,
  getDaysInMonth,
  normalizeClinicalDateToIST,
} from "./dateUtils.ts";

export interface CompiledStateInput {
  manifest: StateManifest;
  records: InmateRecord[];
}

export interface CompiledDashboardIndex {
  version: 1;
  dataSource: "sheets" | "snapshot" | "demo";
  lastSyncedAt: string | null;
  builtAt: string;
  compileDurationMs: number;
  totalRecords: number;
  stateCount: number;
  availableYears: number[];
  pmByYear: Record<string, PmSummaryPayload>;
  stateMonthsByKey: Record<string, StateMonthsPayload>; // "${CODE}:${YEAR}"
  calendarByKey: Record<string, VertexCalendarPayload>; // "${CODE}:${YYYY-MM}"
}

interface RawAgg {
  screened: number;
  readyInDrive: number;
  referred: number; // Suspected pool (isPresumptive || isReferred)
  documented: number; // Documented referred (isReferred && (referralDate || referralFacility))
  diagnosedTb: number;
  diagnosedHiv: number;
  diagnosedTotal: number;
  tbTreatmentInitiated: number;
  artInitiated: number;
  pendingFollowUp: number;
  completed: number;
  linkageDaysSum: number;
  linkageDaysCount: number;
}

interface DayHeatmapAgg {
  total: number;
  screened: number;
  followUps: number;
  suspected: number;
  documented: number;
  diagnosed: number;
  linked: number;
  pendingFollowUp: number;
}

function emptyAgg(): RawAgg {
  return {
    screened: 0,
    readyInDrive: 0,
    referred: 0,
    documented: 0,
    diagnosedTb: 0,
    diagnosedHiv: 0,
    diagnosedTotal: 0,
    tbTreatmentInitiated: 0,
    artInitiated: 0,
    pendingFollowUp: 0,
    completed: 0,
    linkageDaysSum: 0,
    linkageDaysCount: 0,
  };
}

function emptyHeat(): DayHeatmapAgg {
  return {
    total: 0,
    screened: 0,
    followUps: 0,
    suspected: 0,
    documented: 0,
    diagnosed: 0,
    linked: 0,
    pendingFollowUp: 0,
  };
}

function emptyUndated(): UndatedRecordsSummary {
  return {
    screened: 0,
    suspected: 0,
    referred: 0,
    diagnosed: 0,
    diagnosedTb: 0,
    diagnosedHiv: 0,
    tbTreatmentInitiated: 0,
    artInitiated: 0,
    linked: 0,
    pendingFollowUp: 0,
  };
}

function finalizeKpis(a: RawAgg): CascadeKpis {
  const tbPending = Math.max(0, a.diagnosedTb - a.tbTreatmentInitiated);
  const artPending = Math.max(0, a.diagnosedHiv - a.artInitiated);
  return {
    screened: a.screened,
    readyInDrive: a.readyInDrive,
    readyPct: clampPct(a.readyInDrive, a.screened, 1),
    referred: a.referred,
    referredPct: clampPct(a.referred, a.screened, 1),
    documented: a.documented,
    diagnosedTotal: a.diagnosedTotal,
    diagnosedPct: clampPct(a.diagnosedTotal, a.referred, 1),
    diagnosedTb: a.diagnosedTb,
    diagnosedHiv: a.diagnosedHiv,
    tbTreatmentInitiated: a.tbTreatmentInitiated,
    tbLinkagePct: clampPct(a.tbTreatmentInitiated, a.diagnosedTb, 1),
    tbPending,
    artInitiated: a.artInitiated,
    artLinkagePct: clampPct(a.artInitiated, a.diagnosedHiv, 1),
    artPending,
    pendingFollowUp: a.pendingFollowUp,
    completed: a.completed,
    avgLinkageDays:
      a.linkageDaysCount > 0
        ? Math.round((a.linkageDaysSum / a.linkageDaysCount) * 10) / 10
        : 0,
  };
}

function diffDaysFast(fromIso: string, toIso: string): number | null {
  if (!fromIso || !toIso || fromIso.length < 10 || toIso.length < 10) return null;
  const f = Date.parse(fromIso.slice(0, 10));
  const t = Date.parse(toIso.slice(0, 10));
  if (!Number.isFinite(f) || !Number.isFinite(t)) return null;
  const d = Math.round((t - f) / 86_400_000);
  return d >= 0 && d <= 365 ? d : null;
}

function addRecordToAgg(a: RawAgg, r: InmateRecord, isoDate: string) {
  a.screened += 1;
  if (r.hasDriveReady) a.readyInDrive += 1;
  if (isSuspectedRecord(r)) a.referred += 1;
  if (isDocumentedReferralRecord(r)) a.documented += 1;
  if (r.isTbDiagnosed) a.diagnosedTb += 1;
  if (r.isHivPositive) a.diagnosedHiv += 1;
  if (isDiagnosedRecord(r)) a.diagnosedTotal += 1;
  if (r.isTbTreatmentInitiated) {
    a.tbTreatmentInitiated += 1;
    const d = diffDaysFast(isoDate, r.tbTreatmentDate);
    if (d !== null) {
      a.linkageDaysSum += d;
      a.linkageDaysCount += 1;
    }
  }
  if (r.isArtInitiated) a.artInitiated += 1;
  if (isPendingFollowUpRecord(r)) a.pendingFollowUp += 1;
  else a.completed += 1;
}

function finalizeHeatmap(map: Map<string, DayHeatmapAgg>): HeatmapBucket[] {
  let maxVal = 0;
  for (const e of map.values()) {
    if (e.total > maxVal) maxVal = e.total;
  }
  const out: HeatmapBucket[] = [];
  for (const [date, e] of map.entries()) {
    const ratio = maxVal > 0 ? e.total / maxVal : 0;
    const level: 0 | 1 | 2 | 3 | 4 =
      e.total === 0 ? 0 : ratio >= 0.75 ? 4 : ratio >= 0.5 ? 3 : ratio >= 0.25 ? 2 : 1;
    out.push({
      date,
      count: e.total,
      level,
      screened: e.screened,
      followUps: e.followUps,
      suspected: e.suspected,
      documented: e.documented,
      referred: e.documented,
      diagnosed: e.diagnosed,
      linked: e.linked,
      pendingFollowUp: e.pendingFollowUp,
    });
  }
  out.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

const ISO_YM_FAST = /^\d{4}-\d{2}-\d{2}/;

function fastIsoDate(raw: string): string {
  if (!raw) return "";
  if (ISO_YM_FAST.test(raw)) return raw.slice(0, 10);
  return normalizeClinicalDateToIST(raw) ?? "";
}

/**
 * Single-pass compiler: builds the entire O(1) dashboard index in < 400ms for 125k+ rows.
 */
export function buildCompiledDashboardIndex(
  states: Iterable<CompiledStateInput>,
  dataSource: "sheets" | "snapshot" | "demo",
  lastSyncedAt: string | null,
  availableYears: readonly number[] = AVAILABLE_YEARS
): CompiledDashboardIndex {
  const t0 = performance.now();
  const years = [...availableYears];
  const yearSet = new Set(years);

  const pmYearAgg = new Map<number, RawAgg>();
  const pmYearHeat = new Map<number, Map<string, DayHeatmapAgg>>();
  const pmStateRowsByYear = new Map<number, StateSummaryRow[]>();
  const undatedSummary = emptyUndated();
  const datedCountByYear = new Map<number, number>();
  let totalDatedRecords = 0;

  for (const y of years) {
    pmYearAgg.set(y, emptyAgg());
    pmYearHeat.set(y, new Map());
    pmStateRowsByYear.set(y, []);
    datedCountByYear.set(y, 0);
  }

  const stateMonthsByKey: Record<string, StateMonthsPayload> = {};
  const calendarByKey: Record<string, VertexCalendarPayload> = {};

  let totalRecords = 0;
  let stateCount = 0;

  for (const state of states) {
    stateCount += 1;
    const code = state.manifest.code.toUpperCase();
    totalRecords += state.records.length;

    const stYearAgg = new Map<number, RawAgg>();
    const stYearHeat = new Map<number, Map<string, DayHeatmapAgg>>();
    const stMonthAgg = new Map<string, RawAgg>(); // "YYYY-MM"
    const stDayAgg = new Map<string, RawAgg>(); // "YYYY-MM-DD"
    const stMonthFacilities = new Map<string, Set<string>>(); // "YYYY-MM"

    for (const y of years) {
      stYearAgg.set(y, emptyAgg());
      stYearHeat.set(y, new Map());
    }

    const getHeat = (map: Map<string, DayHeatmapAgg>, iso: string): DayHeatmapAgg => {
      let h = map.get(iso);
      if (!h) {
        h = emptyHeat();
        map.set(iso, h);
      }
      return h;
    };

    // Single pass over this state's records
    for (let i = 0; i < state.records.length; i++) {
      const r = state.records[i];
      const iso = fastIsoDate(r.cxrDate);
      const isSusp = isSuspectedRecord(r);
      const isDocRef = isDocumentedReferralRecord(r);
      const isDiag = isDiagnosedRecord(r);
      const isLinked = isLinkedRecord(r);
      const isPending = isPendingFollowUpRecord(r);

      if (!iso) {
        // Undated record rolls into all configured years to match canonical Cascade Train totals
        undatedSummary.screened += 1;
        if (isSusp) undatedSummary.suspected += 1;
        if (isDocRef) undatedSummary.referred += 1;
        if (isDiag) undatedSummary.diagnosed += 1;
        if (r.isTbDiagnosed) undatedSummary.diagnosedTb += 1;
        if (r.isHivPositive) undatedSummary.diagnosedHiv += 1;
        if (r.isTbTreatmentInitiated) undatedSummary.tbTreatmentInitiated += 1;
        if (r.isArtInitiated) undatedSummary.artInitiated += 1;
        if (isLinked) undatedSummary.linked += 1;
        if (isPending) undatedSummary.pendingFollowUp += 1;

        for (const y of years) {
          addRecordToAgg(pmYearAgg.get(y)!, r, "");
          addRecordToAgg(stYearAgg.get(y)!, r, "");
        }
        continue;
      }

      totalDatedRecords += 1;
      const year = Number(iso.slice(0, 4));
      if (!yearSet.has(year)) continue;
      datedCountByYear.set(year, (datedCountByYear.get(year) || 0) + 1);

      const ym = iso.slice(0, 7);

      // National & State year rollups
      addRecordToAgg(pmYearAgg.get(year)!, r, iso);
      addRecordToAgg(stYearAgg.get(year)!, r, iso);

      // Month rollup
      let mAgg = stMonthAgg.get(ym);
      if (!mAgg) {
        mAgg = emptyAgg();
        stMonthAgg.set(ym, mAgg);
      }
      addRecordToAgg(mAgg, r, iso);

      // Day rollup
      let dAgg = stDayAgg.get(iso);
      if (!dAgg) {
        dAgg = emptyAgg();
        stDayAgg.set(iso, dAgg);
      }
      addRecordToAgg(dAgg, r, iso);

      // Facility set per month
      const fac = r.prisonFacility ? r.prisonFacility.trim() : "";
      if (fac) {
        let fset = stMonthFacilities.get(ym);
        if (!fset) {
          fset = new Set();
          stMonthFacilities.set(ym, fset);
        }
        fset.add(fac);
      }

      // Heatmap updates (screening date)
      const pmH = getHeat(pmYearHeat.get(year)!, iso);
      pmH.total += 1;
      pmH.screened += 1;
      if (isSusp) pmH.suspected += 1;
      if (isDocRef) pmH.documented += 1;
      if (isDiag) pmH.diagnosed += 1;
      if (isLinked) pmH.linked += 1;
      if (isPending) pmH.pendingFollowUp += 1;

      const stH = getHeat(stYearHeat.get(year)!, iso);
      stH.total += 1;
      stH.screened += 1;
      if (isSusp) stH.suspected += 1;
      if (isDocRef) stH.documented += 1;
      if (isDiag) stH.diagnosed += 1;
      if (isLinked) stH.linked += 1;
      if (isPending) stH.pendingFollowUp += 1;

      // Follow-up activity dates
      const bumpFollowUp = (rawDate: string) => {
        if (!rawDate) return;
        const fIso = fastIsoDate(rawDate);
        if (!fIso || Number(fIso.slice(0, 4)) !== year) return;
        const ph = getHeat(pmYearHeat.get(year)!, fIso);
        ph.total += 1;
        ph.followUps += 1;
        const sh = getHeat(stYearHeat.get(year)!, fIso);
        sh.total += 1;
        sh.followUps += 1;
      };
      if (r.tbTreatmentDate) bumpFollowUp(r.tbTreatmentDate);
      if (r.artDate) bumpFollowUp(r.artDate);
    }

    // Build per-year StateMonthsPayload & Calendar payloads for this state
    for (const y of years) {
      const yearKpis = finalizeKpis(stYearAgg.get(y)!);
      const stateHeatmap = finalizeHeatmap(stYearHeat.get(y)!);

      pmStateRowsByYear.get(y)!.push({
        code: state.manifest.code,
        name: state.manifest.name,
        folderUrl: state.manifest.folderUrl,
        pcTrackerUrl: state.manifest.pcTracker?.url || null,
        spmTrackerUrl: state.manifest.spmTracker?.url || null,
        status: state.manifest.status,
        kpis: yearKpis,
        lastSyncedAt: state.manifest.lastSyncedAt,
        ...(state.manifest.errorCode ? { errorCode: state.manifest.errorCode } : {}),
        ...(state.manifest.stale ? { stale: true } : {}),
      });

      const monthlySeries: MonthlySeriesPoint[] = [];
      const monthCards: MonthSummaryCard[] = [];

      for (let m = 0; m < 12; m++) {
        const ym = `${y}-${String(m + 1).padStart(2, "0")}`;
        const mAgg = stMonthAgg.get(ym) ?? emptyAgg();
        const mk = finalizeKpis(mAgg);
        monthCards.push({
          yearMonth: ym,
          label: formatMonthShort(ym),
          monthIndex: m,
          kpis: mk,
          hasData: mAgg.screened > 0,
        });
        monthlySeries.push({
          ym,
          screened: mk.screened,
          suspected: mk.referred,
          referred: mk.documented,
          diagnosed: mk.diagnosedTotal,
          tbTx: mk.tbTreatmentInitiated,
          artTx: mk.artInitiated,
        });
      }

      stateMonthsByKey[`${code}:${y}`] = {
        stateCode: state.manifest.code,
        stateName: state.manifest.name,
        year: y,
        availableYears: years,
        kpis: yearKpis,
        months: monthCards,
        heatmap: stateHeatmap,
        pcTrackerUrl: state.manifest.pcTracker?.url || null,
        spmTrackerUrl: state.manifest.spmTracker?.url || null,
        dataSource,
        lastSyncedAt,
      };

      // Build tiny (< 5 KB) PII-free calendar payload for every month
      for (let m = 0; m < 12; m++) {
        const ym = `${y}-${String(m + 1).padStart(2, "0")}`;
        const daysInMonth = getDaysInMonth(ym);
        const days: DayMilestoneBucket[] = [];
        for (let d = 1; d <= daysInMonth; d++) {
          const iso = `${ym}-${String(d).padStart(2, "0")}`;
          const dAgg = stDayAgg.get(iso);
          if (!dAgg) {
            days.push({
              date: iso,
              day: d,
              label: formatOrdinalDate(iso),
              screened: 0,
              referred: 0,
              diagnosed: 0,
              tbInitiated: 0,
              artInitiated: 0,
              pending: 0,
            });
          } else {
            days.push({
              date: iso,
              day: d,
              label: formatOrdinalDate(iso),
              screened: dAgg.screened,
              referred: dAgg.referred,
              diagnosed: dAgg.diagnosedTotal,
              tbInitiated: dAgg.tbTreatmentInitiated,
              artInitiated: dAgg.artInitiated,
              pending: dAgg.pendingFollowUp,
            });
          }
        }

        calendarByKey[`${code}:${ym}`] = {
          stateCode: state.manifest.code,
          stateName: state.manifest.name,
          yearMonth: ym,
          monthLabel: formatMonthFull(ym),
          monthShortLabel: formatMonthShort(ym),
          kpis: finalizeKpis(stMonthAgg.get(ym) ?? emptyAgg()),
          facilityCount: stMonthFacilities.get(ym)?.size ?? 0,
          days,
          monthlySeries,
          pendingActions: [], // Kept PII-free in precomputed index
          pcTrackerUrl: state.manifest.pcTracker?.url || null,
          spmTrackerUrl: state.manifest.spmTracker?.url || null,
          lastSyncedAt,
        };
      }
    }
  }

  // Finalize National PM summaries sorted by state name
  const pmByYear: Record<string, PmSummaryPayload> = {};
  for (const y of years) {
    const rows = pmStateRowsByYear.get(y)!;
    rows.sort((a, b) => a.name.localeCompare(b.name));
    pmByYear[String(y)] = {
      nationalKpis: finalizeKpis(pmYearAgg.get(y)!),
      states: rows,
      heatmap: finalizeHeatmap(pmYearHeat.get(y)!),
      year: y,
      availableYears: years,
      undatedSummary,
      otherYearCount: Math.max(0, totalDatedRecords - (datedCountByYear.get(y) || 0)),
      dataSource,
      lastSyncedAt,
    };
  }

  const compileDurationMs = Math.round((performance.now() - t0) * 100) / 100;

  return {
    version: 1,
    dataSource,
    lastSyncedAt,
    builtAt: new Date().toISOString(),
    compileDurationMs,
    totalRecords,
    stateCount,
    availableYears: years,
    pmByYear,
    stateMonthsByKey,
    calendarByKey,
  };
}
