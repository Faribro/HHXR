import type { CascadeKpis, InmateRecord } from "../../types/hhxr.ts";

/**
 * Canonical Single-Source-of-Truth Cascade Metrics (`HHXR/lib/metrics/cascadeMetrics.ts`)
 * --------------------------------------------------------------------------------------
 * Exact NTEP-aligned clinical definitions matching `CascadeKpiStrip` (the top train):
 * - Screened: all intake records
 * - Suspected: `isPresumptive || isReferred` (Cascade Train Car 02; legacy `kpis.referred`)
 * - Referred: `isReferred && (referralDate || referralFacility)` (Cascade Train Car 03; legacy `kpis.documented`)
 * - Diagnosed: `isTbDiagnosed || isHivPositive` (unique patients; with exact TB-only / HIV-only / TB-HIV breakdown)
 * - TB Treatment Initiated: `isTbTreatmentInitiated` (Car 05; denom = `diagnosedTb`)
 * - ART Initiated: `isArtInitiated` (Car 06; denom = `diagnosedHiv`)
 * - Linked / Initiated: `isTbTreatmentInitiated || isArtInitiated` (unique patients; denom = `diagnosedTotal`)
 * - Pending Follow-Up: actionable pending clinical milestones (`pending_referral | pending_diagnosis | pending_treatment | pending_art`)
 *   with percentage computed strictly against the `suspected` pool (NEVER `diagnosedTotal`), clamped to `[0, 100]`.
 */

export interface CanonicalCascadeMetrics {
  screened: number;
  readyInDrive: number;
  readyPct: number;
  suspected: number;
  suspectedPct: number;
  referred: number;
  referredPct: number;
  pendingReferral: number;
  diagnosedTb: number;
  diagnosedHiv: number;
  tbHivCoinfected: number;
  tbOnly: number;
  hivOnly: number;
  diagnosedTotal: number;
  diagnosedPct: number;
  tbTreatmentInitiated: number;
  tbLinkagePct: number;
  tbPending: number;
  artInitiated: number;
  artLinkagePct: number;
  artPending: number;
  linkedPatients: number;
  linkedPct: number;
  pendingFollowUp: number;
  pendingPct: number;
  completed: number;
  avgLinkageDays: number;
  missingReferralDateOnDiagnosedCount?: number;
}

export function clampPct(
  numerator: number,
  denominator: number,
  decimals: 0 | 1 = 1
): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return 0;
  }
  const raw = Math.max(0, Math.min(100, (numerator / denominator) * 100));
  if (decimals === 0) return Math.round(raw);
  return Math.round(raw * 10) / 10;
}

export function isSuspectedRecord(r: Pick<InmateRecord, "isPresumptive" | "isReferred">): boolean {
  return Boolean(r.isPresumptive || r.isReferred);
}

export function isImpliedReferralRecord(
  r: Partial<
    Pick<
      InmateRecord,
      "isTbDiagnosed" | "diagnosisDate" | "isTbTreatmentInitiated" | "tbTreatmentDate" | "nikshayId"
    >
  >
): boolean {
  return Boolean(
    r.isTbDiagnosed ||
      (r.diagnosisDate && r.diagnosisDate.trim()) ||
      r.isTbTreatmentInitiated ||
      (r.tbTreatmentDate && r.tbTreatmentDate.trim()) ||
      (r.nikshayId && r.nikshayId.trim())
  );
}

export function isDocumentedReferralRecord(
  r: Pick<InmateRecord, "isReferred" | "referralDate" | "referralFacility"> &
    Partial<
      Pick<
        InmateRecord,
        "isTbDiagnosed" | "diagnosisDate" | "isTbTreatmentInitiated" | "tbTreatmentDate" | "nikshayId"
      >
    >
): boolean {
  return Boolean(
    r.isReferred &&
      ((r.referralDate && r.referralDate.trim()) ||
        (r.referralFacility && r.referralFacility.trim()) ||
        isImpliedReferralRecord(r))
  );
}

export function isDiagnosedRecord(r: Pick<InmateRecord, "isTbDiagnosed" | "isHivPositive">): boolean {
  return Boolean(r.isTbDiagnosed || r.isHivPositive);
}

export function isLinkedRecord(
  r: Pick<InmateRecord, "isTbTreatmentInitiated" | "isArtInitiated">
): boolean {
  return Boolean(r.isTbTreatmentInitiated || r.isArtInitiated);
}

export function isPendingFollowUpRecord(r: Pick<InmateRecord, "derivedStatus">): boolean {
  return (
    r.derivedStatus === "pending_referral" ||
    r.derivedStatus === "pending_diagnosis" ||
    r.derivedStatus === "pending_treatment" ||
    r.derivedStatus === "pending_art"
  );
}

export function emptyCascadeMetrics(): CanonicalCascadeMetrics {
  return {
    screened: 0,
    readyInDrive: 0,
    readyPct: 0,
    suspected: 0,
    suspectedPct: 0,
    referred: 0,
    referredPct: 0,
    pendingReferral: 0,
    diagnosedTb: 0,
    diagnosedHiv: 0,
    tbHivCoinfected: 0,
    tbOnly: 0,
    hivOnly: 0,
    diagnosedTotal: 0,
    diagnosedPct: 0,
    tbTreatmentInitiated: 0,
    tbLinkagePct: 0,
    tbPending: 0,
    artInitiated: 0,
    artLinkagePct: 0,
    artPending: 0,
    linkedPatients: 0,
    linkedPct: 0,
    pendingFollowUp: 0,
    pendingPct: 0,
    completed: 0,
    avgLinkageDays: 0,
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

export function computeCascadeMetrics(
  records: readonly InmateRecord[]
): CanonicalCascadeMetrics {
  let readyInDrive = 0;
  let suspected = 0;
  let referred = 0;
  let diagnosedTb = 0;
  let diagnosedHiv = 0;
  let tbHivCoinfected = 0;
  let diagnosedTotal = 0;
  let tbTreatmentInitiated = 0;
  let artInitiated = 0;
  let linkedPatients = 0;
  let pendingFollowUp = 0;
  let completed = 0;
  let linkageDaysSum = 0;
  let linkageDaysCount = 0;
  let missingReferralDateOnDiagnosedCount = 0;

  for (let i = 0; i < records.length; i += 1) {
    const r = records[i]!;
    if (r.hasDriveReady) readyInDrive += 1;
    if (isSuspectedRecord(r)) suspected += 1;
    if (isDocumentedReferralRecord(r)) referred += 1;
    if (
      isImpliedReferralRecord(r) &&
      !(r.referralDate && r.referralDate.trim())
    ) {
      missingReferralDateOnDiagnosedCount += 1;
    }
    if (r.isTbDiagnosed) diagnosedTb += 1;
    if (r.isHivPositive) diagnosedHiv += 1;
    if (r.isTbDiagnosed && r.isHivPositive) tbHivCoinfected += 1;
    if (isDiagnosedRecord(r)) diagnosedTotal += 1;
    if (r.isTbTreatmentInitiated) {
      tbTreatmentInitiated += 1;
      const d = diffDaysFast(r.cxrDate, r.tbTreatmentDate);
      if (d !== null) {
        linkageDaysSum += d;
        linkageDaysCount += 1;
      }
    }
    if (r.isArtInitiated) artInitiated += 1;
    if (isLinkedRecord(r)) linkedPatients += 1;
    if (isPendingFollowUpRecord(r)) {
      pendingFollowUp += 1;
    } else {
      completed += 1;
    }
  }

  const screened = records.length;
  const tbOnly = Math.max(0, diagnosedTb - tbHivCoinfected);
  const hivOnly = Math.max(0, diagnosedHiv - tbHivCoinfected);
  const tbPending = Math.max(0, diagnosedTb - tbTreatmentInitiated);
  const artPending = Math.max(0, diagnosedHiv - artInitiated);

  return {
    screened,
    readyInDrive,
    readyPct: clampPct(readyInDrive, screened, 1),
    suspected,
    suspectedPct: clampPct(suspected, screened, 1),
    referred,
    referredPct: clampPct(referred, suspected, 1),
    pendingReferral: Math.max(0, suspected - referred),
    diagnosedTb,
    diagnosedHiv,
    tbHivCoinfected,
    tbOnly,
    hivOnly,
    diagnosedTotal,
    diagnosedPct: clampPct(diagnosedTotal, suspected, 1),
    tbTreatmentInitiated,
    tbLinkagePct: clampPct(tbTreatmentInitiated, diagnosedTb, 1),
    tbPending,
    artInitiated,
    artLinkagePct: clampPct(artInitiated, diagnosedHiv, 1),
    artPending,
    linkedPatients,
    linkedPct: clampPct(linkedPatients, diagnosedTotal, 1),
    pendingFollowUp,
    pendingPct: clampPct(pendingFollowUp, suspected, 1),
    completed,
    avgLinkageDays:
      linkageDaysCount > 0
        ? Math.round((linkageDaysSum / linkageDaysCount) * 10) / 10
        : 0,
    missingReferralDateOnDiagnosedCount,
  };
}

/**
 * Converts canonical metrics into the existing `CascadeKpis` contract consumed by `CascadeKpiStrip`
 * (keeping `CascadeKpiStrip` visuals and props 100% untouched):
 * - `kpis.referred` holds the `suspected` pool (Car 02)
 * - `kpis.documented` holds documented referrals (Car 03)
 */
export function toCascadeKpis(m: CanonicalCascadeMetrics): CascadeKpis {
  return {
    screened: m.screened,
    readyInDrive: m.readyInDrive,
    readyPct: m.readyPct,
    referred: m.suspected,
    referredPct: m.suspectedPct,
    documented: m.referred,
    diagnosedTotal: m.diagnosedTotal,
    diagnosedPct: m.diagnosedPct,
    diagnosedTb: m.diagnosedTb,
    diagnosedHiv: m.diagnosedHiv,
    tbTreatmentInitiated: m.tbTreatmentInitiated,
    tbLinkagePct: m.tbLinkagePct,
    tbPending: m.tbPending,
    artInitiated: m.artInitiated,
    artLinkagePct: m.artLinkagePct,
    artPending: m.artPending,
    pendingFollowUp: m.pendingFollowUp,
    completed: m.completed,
    avgLinkageDays: m.avgLinkageDays,
  };
}

/**
 * Reconstructs canonical metrics from a `CascadeKpis` snapshot (e.g. compiled PM/state summary),
 * clamping every percentage to `[0, 100]` and dividing `pendingFollowUp` by `suspected`.
 */
export function fromCascadeKpis(k: CascadeKpis): CanonicalCascadeMetrics {
  const screened = k.screened || 0;
  const suspected = k.referred || 0;
  const referred = k.documented || 0;
  const diagnosedTb = k.diagnosedTb || 0;
  const diagnosedHiv = k.diagnosedHiv || 0;
  const diagnosedTotal = k.diagnosedTotal || 0;
  const tbHivCoinfected = Math.max(0, diagnosedTb + diagnosedHiv - diagnosedTotal);
  const tbTreatmentInitiated = k.tbTreatmentInitiated || 0;
  const artInitiated = k.artInitiated || 0;
  const linkedPatients = Math.min(
    diagnosedTotal,
    Math.max(0, tbTreatmentInitiated + artInitiated - Math.min(tbHivCoinfected, tbTreatmentInitiated, artInitiated))
  );
  const pendingFollowUp = k.pendingFollowUp || 0;

  return {
    screened,
    readyInDrive: k.readyInDrive || 0,
    readyPct: clampPct(k.readyInDrive || 0, screened, 1),
    suspected,
    suspectedPct: clampPct(suspected, screened, 1),
    referred,
    referredPct: clampPct(referred, suspected, 1),
    pendingReferral: Math.max(0, suspected - referred),
    diagnosedTb,
    diagnosedHiv,
    tbHivCoinfected,
    tbOnly: Math.max(0, diagnosedTb - tbHivCoinfected),
    hivOnly: Math.max(0, diagnosedHiv - tbHivCoinfected),
    diagnosedTotal,
    diagnosedPct: clampPct(diagnosedTotal, suspected, 1),
    tbTreatmentInitiated,
    tbLinkagePct: clampPct(tbTreatmentInitiated, diagnosedTb, 1),
    tbPending: Math.max(0, diagnosedTb - tbTreatmentInitiated),
    artInitiated,
    artLinkagePct: clampPct(artInitiated, diagnosedHiv, 1),
    artPending: Math.max(0, diagnosedHiv - artInitiated),
    linkedPatients,
    linkedPct: clampPct(linkedPatients, diagnosedTotal, 1),
    pendingFollowUp,
    pendingPct: clampPct(pendingFollowUp, suspected, 1),
    completed: k.completed || 0,
    avgLinkageDays: k.avgLinkageDays || 0,
  };
}

export function sumCascadeMetrics(
  items: readonly CanonicalCascadeMetrics[]
): CanonicalCascadeMetrics {
  let screened = 0;
  let readyInDrive = 0;
  let suspected = 0;
  let referred = 0;
  let diagnosedTb = 0;
  let diagnosedHiv = 0;
  let tbHivCoinfected = 0;
  let diagnosedTotal = 0;
  let tbTreatmentInitiated = 0;
  let artInitiated = 0;
  let linkedPatients = 0;
  let pendingFollowUp = 0;
  let completed = 0;

  for (const m of items) {
    screened += m.screened;
    readyInDrive += m.readyInDrive;
    suspected += m.suspected;
    referred += m.referred;
    diagnosedTb += m.diagnosedTb;
    diagnosedHiv += m.diagnosedHiv;
    tbHivCoinfected += m.tbHivCoinfected;
    diagnosedTotal += m.diagnosedTotal;
    tbTreatmentInitiated += m.tbTreatmentInitiated;
    artInitiated += m.artInitiated;
    linkedPatients += m.linkedPatients;
    pendingFollowUp += m.pendingFollowUp;
    completed += m.completed;
  }

  return {
    screened,
    readyInDrive,
    readyPct: clampPct(readyInDrive, screened, 1),
    suspected,
    suspectedPct: clampPct(suspected, screened, 1),
    referred,
    referredPct: clampPct(referred, suspected, 1),
    pendingReferral: Math.max(0, suspected - referred),
    diagnosedTb,
    diagnosedHiv,
    tbHivCoinfected,
    tbOnly: Math.max(0, diagnosedTb - tbHivCoinfected),
    hivOnly: Math.max(0, diagnosedHiv - tbHivCoinfected),
    diagnosedTotal,
    diagnosedPct: clampPct(diagnosedTotal, suspected, 1),
    tbTreatmentInitiated,
    tbLinkagePct: clampPct(tbTreatmentInitiated, diagnosedTb, 1),
    tbPending: Math.max(0, diagnosedTb - tbTreatmentInitiated),
    artInitiated,
    artLinkagePct: clampPct(artInitiated, diagnosedHiv, 1),
    artPending: Math.max(0, diagnosedHiv - artInitiated),
    linkedPatients,
    linkedPct: clampPct(linkedPatients, diagnosedTotal, 1),
    pendingFollowUp,
    pendingPct: clampPct(pendingFollowUp, suspected, 1),
    completed,
    avgLinkageDays: 0,
  };
}
