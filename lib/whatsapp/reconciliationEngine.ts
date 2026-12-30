import type { InmateRecord } from "../../types/hhxr.ts";
import {
  ATT_OVERDUE_DAYS,
  classifyRecordOverdue,
  formatRealFacilityName,
  REFERRAL_OVERDUE_DAYS,
  RESULT_OVERDUE_DAYS,
} from "./metricsHelpers.ts";

export type PcUpdateStatus =
  | "UPDATED_THIS_WEEK"
  | "MISSING_IN_PC_SHEET"
  | "NO_SCREENING_LOGGED_THIS_WEEK";

export type SuspectedParityStatus =
  | "MISSING_FROM_SPM_TRACKER"
  | "PRESENT_BUT_STATUS_UNUPDATED"
  | "RECONCILED_UP_TO_DATE";

export interface IstWeekWindow {
  startIso: string; // YYYY-MM-DD (Monday IST)
  endIso: string; // YYYY-MM-DD (Sunday IST)
  label: string;
}

export interface PcSheetAuditRow {
  caseId?: string;
  district?: string;
  facility?: string;
  screeningDate?: string; // YYYY-MM-DD
  isSuspected?: boolean;
}

export interface SpmTrackerAuditRow {
  caseId?: string;
  district?: string;
  facility?: string;
  screeningDate?: string; // YYYY-MM-DD
  referralStatus?: string;
  referralDate?: string;
  testResult?: string;
  diagnosisDate?: string;
  tbTreatmentStatus?: string;
  artStatus?: string;
  isStalePastSla?: boolean;
}

export interface GapFacilitySummary {
  facility: string;
  missingInSpm: number;
  staleInSpm: number;
}

export interface StateReconciliationSummary {
  stateCode: string;
  weekWindow: IstWeekWindow;
  pcStatus: PcUpdateStatus;
  screeningDatesThisWeek: string[];
  missingPcDates: string[];
  lastScreeningDate: string | null;
  daysSinceLastScreening: number | null;
  weeklyScreened: number;
  weeklySuspected: number;
  suspectedMissingInSpmCount: number;
  suspectedStaleInSpmCount: number;
  reconciledCount: number;
  topGapFacilities: GapFacilitySummary[];
  hasActionableGap: boolean;
}

export interface FollowUpProbeItem {
  caseId: string;
  facility: string;
  gapType: "MISSING_FROM_SPM_TRACKER" | "REFERRAL_OVERDUE" | "RESULT_OVERDUE" | "ATT_OVERDUE";
  daysPending: number;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(raw: string | undefined | null): raw is string {
  if (!raw) return false;
  const s = String(raw).trim().slice(0, 10);
  if (!ISO_DATE_RE.test(s)) return false;
  const ms = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(ms);
}

/**
 * Computes the Asia/Kolkata Monday 00:00 -> Sunday 23:59 week window.
 * `weekOffset = 0` -> current week; `weekOffset = -1` -> previous completed week.
 */
export function getIstWeekWindow(nowMs = Date.now(), weekOffset = 0): IstWeekWindow {
  const istDate = new Date(nowMs + IST_OFFSET_MS);
  const utcDay = istDate.getUTCDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const daysFromMonday = utcDay === 0 ? 6 : utcDay - 1;
  const mondayUtcMs =
    Date.UTC(istDate.getUTCFullYear(), istDate.getUTCMonth(), istDate.getUTCDate()) -
    daysFromMonday * DAY_MS +
    weekOffset * 7 * DAY_MS;
  const sundayUtcMs = mondayUtcMs + 6 * DAY_MS;
  const startIso = new Date(mondayUtcMs).toISOString().slice(0, 10);
  const endIso = new Date(sundayUtcMs).toISOString().slice(0, 10);
  return {
    startIso,
    endIso,
    label: `${startIso} to ${endIso} (IST)`,
  };
}

export function normalizeCaseIdKey(raw: string | undefined | null): string {
  return String(raw || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .trim();
}

/**
 * Normalizes district/facility tokens so `"Gir-Somnath"` == `"Gir Somnath"`.
 */
export function normalizeGeoToken(raw: string | undefined | null): string {
  return String(raw || "")
    .toLowerCase()
    .replace(/[-_/.,()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildCompositeJoinKey(
  district: string | undefined | null,
  facility: string | undefined | null,
  screeningDate: string | undefined | null
): string {
  const d = normalizeGeoToken(district);
  const f = normalizeGeoToken(facility);
  const dt = isValidIsoDate(screeningDate) ? screeningDate.slice(0, 10) : "";
  if (!dt || (!d && !f)) return "";
  return `${d}|${f}|${dt}`;
}

function daysBetweenIso(fromIso: string | null, nowMs: number): number | null {
  if (!fromIso || !isValidIsoDate(fromIso)) return null;
  const istToday = new Date(nowMs + IST_OFFSET_MS);
  const todayMidnightMs = Date.UTC(
    istToday.getUTCFullYear(),
    istToday.getUTCMonth(),
    istToday.getUTCDate()
  );
  const fromMs = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
  return Math.max(0, Math.floor((todayMidnightMs - fromMs) / DAY_MS));
}

function isSpmRowUnupdated(row: SpmTrackerAuditRow, nowMs: number): boolean {
  if (typeof row.isStalePastSla === "boolean") return row.isStalePastSla;

  const refStatus = String(row.referralStatus || "").trim().toLowerCase();
  const testRes = String(row.testResult || "").trim().toLowerCase();
  const txStatus = String(row.tbTreatmentStatus || "").trim().toLowerCase();
  const artStatus = String(row.artStatus || "").trim().toLowerCase();

  const allBlank = !refStatus && !testRes && !txStatus && !artStatus;
  if (allBlank) return true;

  if (refStatus === "pending" || !refStatus) {
    const d = daysBetweenIso(row.screeningDate || null, nowMs);
    if (d !== null && d >= REFERRAL_OVERDUE_DAYS) return true;
  }
  if ((refStatus === "referred" || refStatus === "completed") && (!testRes || testRes === "pending")) {
    const d = daysBetweenIso(row.referralDate || row.screeningDate || null, nowMs);
    if (d !== null && d >= RESULT_OVERDUE_DAYS) return true;
  }
  if (
    (testRes === "positive" || testRes === "tb detected" || testRes === "diagnosed") &&
    (!txStatus || txStatus === "pending")
  ) {
    const d = daysBetweenIso(row.diagnosisDate || row.referralDate || row.screeningDate || null, nowMs);
    if (d !== null && d >= ATT_OVERDUE_DAYS) return true;
  }
  return false;
}

/**
 * Pure cross-sheet reconciliation & screening-date audit engine (zero PII output).
 * Works directly on separate PC Sheet (Sheet B) and SPM Tracker (Sheet A) rows.
 */
export function reconcileCrossSheetRows(
  stateCode: string,
  input: {
    pcRows: readonly PcSheetAuditRow[];
    spmRows: readonly SpmTrackerAuditRow[];
    visionDates?: readonly string[];
    weekWindow?: IstWeekWindow;
    nowMs?: number;
  }
): StateReconciliationSummary {
  const nowMs = input.nowMs ?? Date.now();
  const weekWindow = input.weekWindow ?? getIstWeekWindow(nowMs, 0);
  const { startIso, endIso } = weekWindow;

  const pcDatesThisWeek = new Set<string>();
  const allPcDates: string[] = [];
  let weeklyScreened = 0;
  let weeklySuspected = 0;

  for (const r of input.pcRows) {
    const dt = r.screeningDate ? r.screeningDate.trim().slice(0, 10) : "";
    if (!isValidIsoDate(dt)) continue;
    allPcDates.push(dt);
    if (dt >= startIso && dt <= endIso) {
      pcDatesThisWeek.add(dt);
      weeklyScreened += 1;
      if (r.isSuspected) weeklySuspected += 1;
    }
  }

  const externalWeekDates = new Set<string>();
  for (const r of input.spmRows) {
    const dt = r.screeningDate ? r.screeningDate.trim().slice(0, 10) : "";
    if (isValidIsoDate(dt) && dt >= startIso && dt <= endIso) {
      externalWeekDates.add(dt);
    }
  }
  for (const rawDt of input.visionDates || []) {
    const dt = rawDt ? rawDt.trim().slice(0, 10) : "";
    if (isValidIsoDate(dt) && dt >= startIso && dt <= endIso) {
      externalWeekDates.add(dt);
    }
  }

  const missingPcDates = [...externalWeekDates]
    .filter((d) => !pcDatesThisWeek.has(d))
    .sort();
  const screeningDatesThisWeek = [...pcDatesThisWeek].sort();

  const lastScreeningDate =
    allPcDates.length > 0 ? [...allPcDates].sort()[allPcDates.length - 1]! : null;
  const daysSinceLastScreening = daysBetweenIso(lastScreeningDate, nowMs);

  let pcStatus: PcUpdateStatus;
  if (missingPcDates.length > 0) {
    pcStatus = "MISSING_IN_PC_SHEET";
  } else if (screeningDatesThisWeek.length > 0) {
    pcStatus = "UPDATED_THIS_WEEK";
  } else {
    pcStatus = "NO_SCREENING_LOGGED_THIS_WEEK";
  }

  // Build normalized lookup maps on SPM Tracker rows
  const spmByCaseId = new Map<string, SpmTrackerAuditRow>();
  const spmByComposite = new Map<string, SpmTrackerAuditRow[]>();
  for (const sRow of input.spmRows) {
    const cid = normalizeCaseIdKey(sRow.caseId);
    if (cid) spmByCaseId.set(cid, sRow);
    const comp = buildCompositeJoinKey(sRow.district, sRow.facility, sRow.screeningDate);
    if (comp) {
      const arr = spmByComposite.get(comp) ?? [];
      arr.push(sRow);
      spmByComposite.set(comp, arr);
    }
  }

  let suspectedMissingInSpmCount = 0;
  let suspectedStaleInSpmCount = 0;
  let reconciledCount = 0;
  const gapFacMap = new Map<string, { missingInSpm: number; staleInSpm: number }>();

  for (const pRow of input.pcRows) {
    if (!pRow.isSuspected) continue;

    const cid = normalizeCaseIdKey(pRow.caseId);
    const comp = buildCompositeJoinKey(pRow.district, pRow.facility, pRow.screeningDate);
    let matched: SpmTrackerAuditRow | undefined;
    if (cid && spmByCaseId.has(cid)) {
      matched = spmByCaseId.get(cid);
    } else if (comp && spmByComposite.has(comp)) {
      const bucket = spmByComposite.get(comp)!;
      matched = bucket.shift() ?? undefined;
      if (bucket.length === 0) spmByComposite.delete(comp);
    }

    const facName = formatRealFacilityName(pRow.facility, pRow.district);
    if (!matched) {
      suspectedMissingInSpmCount += 1;
      const cur = gapFacMap.get(facName) ?? { missingInSpm: 0, staleInSpm: 0 };
      cur.missingInSpm += 1;
      gapFacMap.set(facName, cur);
    } else if (isSpmRowUnupdated(matched, nowMs)) {
      suspectedStaleInSpmCount += 1;
      const cur = gapFacMap.get(facName) ?? { missingInSpm: 0, staleInSpm: 0 };
      cur.staleInSpm += 1;
      gapFacMap.set(facName, cur);
    } else {
      reconciledCount += 1;
    }
  }

  const topGapFacilities: GapFacilitySummary[] = Array.from(gapFacMap.entries())
    .map(([facility, v]) => ({
      facility,
      missingInSpm: v.missingInSpm,
      staleInSpm: v.staleInSpm,
    }))
    .sort((a, b) => b.missingInSpm + b.staleInSpm - (a.missingInSpm + a.staleInSpm))
    .slice(0, 5);

  const hasActionableGap =
    pcStatus === "MISSING_IN_PC_SHEET" ||
    suspectedMissingInSpmCount > 0 ||
    suspectedStaleInSpmCount > 0;

  return {
    stateCode: stateCode.toUpperCase(),
    weekWindow,
    pcStatus,
    screeningDatesThisWeek,
    missingPcDates,
    lastScreeningDate,
    daysSinceLastScreening,
    weeklyScreened,
    weeklySuspected,
    suspectedMissingInSpmCount,
    suspectedStaleInSpmCount,
    reconciledCount,
    topGapFacilities,
    hasActionableGap,
  };
}

/**
 * Production adapter converting merged `sheetsEngine` `InmateRecord[]` into PC/SPM audit rows.
 * Uses `spmSheetRowIndex !== null` to verify exact presence in the state's SPM Tracker (Sheet A).
 */
export function buildStateReconciliationFromRecords(
  stateCode: string,
  records: readonly InmateRecord[],
  opts?: {
    visionDates?: readonly string[];
    weekWindow?: IstWeekWindow;
    nowMs?: number;
  }
): StateReconciliationSummary {
  const nowMs = opts?.nowMs ?? Date.now();
  const pcRows: PcSheetAuditRow[] = [];
  const spmRows: SpmTrackerAuditRow[] = [];

  for (const r of records) {
    const isSuspected = Boolean(r.isPresumptive || r.isReferred || r.isTbDiagnosed);
    pcRows.push({
      caseId: r.inmateId,
      district: r.district,
      facility: r.prisonFacility,
      screeningDate: r.cxrDate,
      isSuspected,
    });

    if (r.spmSheetRowIndex !== null) {
      const ov = classifyRecordOverdue(r, nowMs);
      const stale =
        (ov.category === "referral" && (ov.missingDate || (ov.days ?? 0) >= REFERRAL_OVERDUE_DAYS)) ||
        (ov.category === "test_result" && (ov.missingDate || (ov.days ?? 0) >= RESULT_OVERDUE_DAYS)) ||
        (ov.category === "att_init" && (ov.missingDate || (ov.days ?? 0) >= ATT_OVERDUE_DAYS));

      spmRows.push({
        caseId: r.inmateId,
        district: r.district,
        facility: r.prisonFacility,
        screeningDate: r.cxrDate,
        referralStatus: r.referralStatus,
        referralDate: r.referralDate,
        testResult: r.testResult,
        diagnosisDate: r.diagnosisDate,
        tbTreatmentStatus: r.tbTreatmentStatus,
        artStatus: r.artStatus,
        isStalePastSla: stale,
      });
    }
  }

  return reconcileCrossSheetRows(stateCode, {
    pcRows,
    spmRows,
    visionDates: opts?.visionDates,
    weekWindow: opts?.weekWindow,
    nowMs,
  });
}

/**
 * Selects up to `limit` highest-priority de-identified cases for guided WhatsApp probing.
 * Prioritizes `MISSING_FROM_SPM_TRACKER` first, then oldest overdue pending cases.
 */
export function buildFollowUpProbeQueue(
  records: readonly InmateRecord[],
  limit = 5,
  nowMs = Date.now()
): FollowUpProbeItem[] {
  const items: FollowUpProbeItem[] = [];
  for (const r of records) {
    const isSuspected = Boolean(r.isPresumptive || r.isReferred || r.isTbDiagnosed);
    if (!isSuspected) continue;
    const fac = formatRealFacilityName(r.prisonFacility, r.district);

    if (r.spmSheetRowIndex === null) {
      const ov = classifyRecordOverdue(r, nowMs);
      items.push({
        caseId: r.inmateId,
        facility: fac,
        gapType: "MISSING_FROM_SPM_TRACKER",
        daysPending: ov.days ?? 0,
      });
      continue;
    }

    const ov = classifyRecordOverdue(r, nowMs);
    if (ov.category === "referral") {
      items.push({
        caseId: r.inmateId,
        facility: fac,
        gapType: "REFERRAL_OVERDUE",
        daysPending: ov.days ?? 0,
      });
    } else if (ov.category === "test_result") {
      items.push({
        caseId: r.inmateId,
        facility: fac,
        gapType: "RESULT_OVERDUE",
        daysPending: ov.days ?? 0,
      });
    } else if (ov.category === "att_init") {
      items.push({
        caseId: r.inmateId,
        facility: fac,
        gapType: "ATT_OVERDUE",
        daysPending: ov.days ?? 0,
      });
    }
  }

  items.sort((a, b) => {
    const aRank = a.gapType === "MISSING_FROM_SPM_TRACKER" ? 0 : 1;
    const bRank = b.gapType === "MISSING_FROM_SPM_TRACKER" ? 0 : 1;
    if (aRank !== bRank) return aRank - bRank;
    return b.daysPending - a.daysPending;
  });

  return items.slice(0, Math.max(1, Math.min(5, limit)));
}

/**
 * Formats a concise, zero-asterisk, zero-PII WhatsApp summary from reconciliation output.
 */
export function formatReconciliationSummaryText(
  summary: StateReconciliationSummary
): string {
  const statusLabel =
    summary.pcStatus === "UPDATED_THIS_WEEK"
      ? `PC sheet updated (${summary.screeningDatesThisWeek.length} date(s): ${summary.screeningDatesThisWeek.slice(-4).join(", ")})`
      : summary.pcStatus === "MISSING_IN_PC_SHEET"
      ? `Missing in PC sheet: ${summary.missingPcDates.slice(0, 5).join(", ")}`
      : `No screening logged this week (last: ${summary.lastScreeningDate || "none"}${summary.daysSinceLastScreening !== null ? `, ${summary.daysSinceLastScreening}d ago` : ""})`;

  const lines = [
    `${summary.stateCode} PC vs SPM Reconciliation (${summary.weekWindow.startIso} to ${summary.weekWindow.endIso})`,
    `• Screening status: ${statusLabel}`,
    `• This week: ${summary.weeklyScreened} screened, ${summary.weeklySuspected} suspected`,
    `• Missing from SPM tracker: ${summary.suspectedMissingInSpmCount}`,
    `• Present but stale/un-updated: ${summary.suspectedStaleInSpmCount}`,
    `• Reconciled up-to-date: ${summary.reconciledCount}`,
  ];

  if (summary.topGapFacilities.length > 0) {
    lines.push("Top gap facilities:");
    for (const f of summary.topGapFacilities.slice(0, 3)) {
      lines.push(`• ${f.facility}: ${f.missingInSpm} missing, ${f.staleInSpm} stale`);
    }
  }

  return lines.join("\n");
}
