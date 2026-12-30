import type { InmateRecord } from "../../types/hhxr.ts";

export const REFERRAL_OVERDUE_DAYS = 3;
export const RESULT_OVERDUE_DAYS = 7;
export const ATT_OVERDUE_DAYS = 3;

const GENERIC_FACILITY_RE =
  /^(district|central|sub|special|open|women|female|circle|model|modern|borstal|observation|camp|temporary)\s+(jail|prison|home|correctional)$/i;

/**
 * Resolves a human-meaningful prison/facility name instead of lumping unrelated prisons
 * under generic categories like "District Jail" or "Central Jail".
 */
export function formatRealFacilityName(
  prisonFacility: string | null | undefined,
  district: string | null | undefined
): string {
  const fac = String(prisonFacility || "").replace(/\s+/g, " ").trim();
  const dist = String(district || "").replace(/\s+/g, " ").trim();

  if (!fac && dist) return dist;
  if (!fac && !dist) return "Unspecified Facility";

  if (dist && GENERIC_FACILITY_RE.test(fac)) {
    return `${dist} ${fac}`;
  }
  if (
    dist &&
    !fac.toLowerCase().includes(dist.toLowerCase()) &&
    /^(jail|prison|dj|cj|sj)$/i.test(fac)
  ) {
    return `${dist} ${fac}`;
  }
  return fac;
}

export interface ReconciledBacklog {
  totalActionablePending: number;
  totalPendingReferral: number;
  totalPendingResult: number;
  totalPendingAtt: number;
  pendingReferralOverdue: number;
  pendingResultOverdue: number;
  pendingAttOverdue: number;
  withinSlaReferral: number;
  withinSlaResult: number;
  withinSlaAtt: number;
  missingDateReferral: number;
  missingDateResult: number;
  missingDateAtt: number;
  totalMissingDates: number;
  missingReferralDateOnDiagnosedCount: number;
}

function parseIsoDateDays(rawIso: string | undefined, nowMs: number): number | null {
  const s = String(rawIso || "").trim();
  if (s.length < 10) return null;
  const iso = s.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const ms = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.floor((nowMs - ms) / 86_400_000));
}

export function classifyRecordOverdue(
  r: Pick<InmateRecord, "derivedStatus" | "cxrDate" | "referralDate" | "diagnosisDate">,
  nowMs = Date.now()
): {
  category: "referral" | "test_result" | "att_init" | "none";
  days: number | null;
  missingDate: boolean;
} {
  if (r.derivedStatus === "pending_referral") {
    const days = parseIsoDateDays(r.cxrDate, nowMs);
    return { category: "referral", days, missingDate: days === null };
  }
  if (r.derivedStatus === "pending_diagnosis") {
    const days = parseIsoDateDays(r.referralDate || r.cxrDate, nowMs);
    return { category: "test_result", days, missingDate: days === null };
  }
  if (r.derivedStatus === "pending_treatment" || r.derivedStatus === "pending_art") {
    const days = parseIsoDateDays(r.diagnosisDate || r.referralDate || r.cxrDate, nowMs);
    return { category: "att_init", days, missingDate: days === null };
  }
  return { category: "none", days: null, missingDate: false };
}

/**
 * Computes mutually exclusive pending partitions so for every bucket:
 *   `overdue + withinSla + missingDate === totalPending` (zero off-by-1).
 */
export function computeReconciledBacklog(
  records: readonly InmateRecord[],
  nowMs = Date.now()
): ReconciledBacklog {
  let totalActionablePending = 0;
  let totalPendingReferral = 0;
  let totalPendingResult = 0;
  let totalPendingAtt = 0;
  let pendingReferralOverdue = 0;
  let pendingResultOverdue = 0;
  let pendingAttOverdue = 0;
  let withinSlaReferral = 0;
  let withinSlaResult = 0;
  let withinSlaAtt = 0;
  let missingDateReferral = 0;
  let missingDateResult = 0;
  let missingDateAtt = 0;
  let missingReferralDateOnDiagnosedCount = 0;

  for (const r of records) {
    if (
      (r.isTbDiagnosed || r.isTbTreatmentInitiated || Boolean(r.diagnosisDate?.trim()) || Boolean(r.nikshayId?.trim())) &&
      !(r.referralDate && r.referralDate.trim())
    ) {
      missingReferralDateOnDiagnosedCount += 1;
    }

    const c = classifyRecordOverdue(r, nowMs);
    if (c.category === "none") continue;
    totalActionablePending += 1;

    if (c.category === "referral") {
      totalPendingReferral += 1;
      if (c.days === null) missingDateReferral += 1;
      else if (c.days >= REFERRAL_OVERDUE_DAYS) pendingReferralOverdue += 1;
      else withinSlaReferral += 1;
    } else if (c.category === "test_result") {
      totalPendingResult += 1;
      if (c.days === null) missingDateResult += 1;
      else if (c.days >= RESULT_OVERDUE_DAYS) pendingResultOverdue += 1;
      else withinSlaResult += 1;
    } else if (c.category === "att_init") {
      totalPendingAtt += 1;
      if (c.days === null) missingDateAtt += 1;
      else if (c.days >= ATT_OVERDUE_DAYS) pendingAttOverdue += 1;
      else withinSlaAtt += 1;
    }
  }

  return {
    totalActionablePending,
    totalPendingReferral,
    totalPendingResult,
    totalPendingAtt,
    pendingReferralOverdue,
    pendingResultOverdue,
    pendingAttOverdue,
    withinSlaReferral,
    withinSlaResult,
    withinSlaAtt,
    missingDateReferral,
    missingDateResult,
    missingDateAtt,
    totalMissingDates: missingDateReferral + missingDateResult + missingDateAtt,
    missingReferralDateOnDiagnosedCount,
  };
}

/**
 * Classifies free-text sheet `remarks` / `clinicalNotes` into strictly non-PII operational
 * buckets so inmate names, phone numbers, or sensitive identifiers can NEVER leak.
 */
export function normalizePendingReasonBucket(
  rawRemarks: string | null | undefined,
  rawNotes?: string | null | undefined
): string {
  const txt = `${rawRemarks || ""} ${rawNotes || ""}`.replace(/\s+/g, " ").trim().toLowerCase();
  if (!txt) return "No remarks recorded";

  if (/\b(bail|releas|discharg|free|acquitt)\b/.test(txt)) return "Released / On bail";
  if (/\b(transfer|shift|moved|relocat)\b/.test(txt)) return "Transferred to another facility";
  if (/\b(refus|declin|unwilling|not willing|denied)\b/.test(txt)) return "Patient declined / refused";
  if (/\b(death|died|expir|deceased)\b/.test(txt)) return "Deceased";
  if (/\b(sputum|cbnaat|truenat|sample|culture|lab|report await|test pending|result pending)\b/.test(txt)) {
    return "Sputum / lab test pending";
  }
  if (/\b(escort|police|guard|transport|vehicle|ambulance|security)\b/.test(txt)) {
    return "Escort / transport constraint";
  }
  if (/\b(doctor|mo\b|medical officer|clinic|opd|holiday|strike|closed)\b/.test(txt)) {
    return "Medical officer / clinic unavailable";
  }
  if (/\b(symptom|asymptomatic|old case|already on|past tb|completed)\b/.test(txt)) {
    return "Clinical review / prior TB history";
  }
  if (/\b(refer|sent to|nikshay|hospital|dmc|phi|art centre|ictc)\b/.test(txt)) {
    return "Referral / linkage in progress";
  }
  if (/\b(follow\s*-?\s*up|await|pending|trace|untraceable|abscond|missing|call)\b/.test(txt)) {
    return "Follow-up pending";
  }
  return "Other operational remark";
}

export interface PendingReasonsSummary {
  scope: string;
  totalPending: number;
  withRemarks: number;
  withoutRemarks: number;
  reasons: Array<{ reason: string; count: number }>;
}

export function summarizePendingReasons(
  scope: string,
  records: readonly InmateRecord[],
  nowMs = Date.now()
): PendingReasonsSummary {
  const counts = new Map<string, number>();
  let totalPending = 0;
  let withRemarks = 0;
  let withoutRemarks = 0;

  for (const r of records) {
    const c = classifyRecordOverdue(r, nowMs);
    if (c.category === "none") continue;
    totalPending += 1;

    const bucket = normalizePendingReasonBucket(r.remarks, r.clinicalNotes);
    if (bucket === "No remarks recorded") withoutRemarks += 1;
    else withRemarks += 1;

    counts.set(bucket, (counts.get(bucket) || 0) + 1);
  }

  const reasons = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 7)
    .map(([reason, count]) => ({ reason, count }));

  return {
    scope: scope.toUpperCase(),
    totalPending,
    withRemarks,
    withoutRemarks,
    reasons,
  };
}
