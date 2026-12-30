export type FollowupStage =
  | "NOT_REFERRED"
  | "REFERRED_AWAITING_DIAGNOSIS"
  | "TB_NEGATIVE_CLOSED"
  | "TB_POSITIVE_AWAITING_ATT"
  | "ATT_INITIATED_ONGOING"
  | "TREATMENT_COMPLETED"
  | "OUTCOME_RECORDED";

export type GapClassification =
  | "DOCUMENTATION_GAP"
  | "PENDING_ACTION"
  | "OVERDUE_CLINICAL_FOLLOWUP"
  | "CLOSED";

export interface LongitudinalCaseFields {
  inSpmTracker: boolean;
  screeningDate?: string; // YYYY-MM-DD
  referralDate?: string; // YYYY-MM-DD
  referralFacility?: string;
  tbDiagnosed?: string; // "Yes" | "No" | "Negative" | "Positive" | ""
  diagnosisDate?: string; // YYYY-MM-DD
  tbType?: string; // "P" | "EP" | ""
  attStartDate?: string; // YYYY-MM-DD
  treatmentCompletionDate?: string; // YYYY-MM-DD
  finalOutcome?: string; // e.g. "Cured", "Treatment Completed", "Died", "LTFU"
}

export interface ComputedFollowupStatus {
  stage: FollowupStage;
  gapClass: GapClassification;
  actionRequired: string;
  daysElapsed: number | null;
  missingColSReferralDate: boolean;
}

export const REFERRAL_SLA_DAYS = 3;
export const RESULT_SLA_DAYS = 7;
export const ATT_SLA_DAYS = 3;

function normalizeDateIso(raw?: string | null): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(s);
  if (dmy) {
    const dd = dmy[1]!.padStart(2, "0");
    const mm = dmy[2]!.padStart(2, "0");
    const yy = dmy[3]!.length === 2 ? `20${dmy[3]}` : dmy[3]!;
    return `${yy}-${mm}-${dd}`;
  }
  return "";
}

function diffDays(fromIso: string, nowMs: number): number | null {
  if (!fromIso || !/^\d{4}-\d{2}-\d{2}$/.test(fromIso)) return null;
  const ms = Date.parse(`${fromIso}T00:00:00Z`);
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.floor((nowMs - ms) / 86_400_000));
}

export function isTbPositiveValue(raw?: string | null): boolean {
  const v = String(raw || "").trim().toLowerCase();
  return v === "yes" || v === "y" || v === "positive" || v === "tb+" || v === "confirmed" || v === "detected";
}

export function isTbNegativeValue(raw?: string | null): boolean {
  const v = String(raw || "").trim().toLowerCase();
  return v === "no" || v === "n" || v === "negative" || v === "tb-" || v === "not detected" || v === "normal";
}

/**
 * Pure, deterministic Longitudinal TB Follow-Up Lifecycle Engine.
 * Computes exact stage, gap class, and next required action strictly from recorded fields.
 */
export function computeFollowupStatus(
  fields: LongitudinalCaseFields,
  nowMs = Date.now()
): ComputedFollowupStatus {
  const scrIso = normalizeDateIso(fields.screeningDate);
  const refIso = normalizeDateIso(fields.referralDate);
  const dxIso = normalizeDateIso(fields.diagnosisDate);
  const attIso = normalizeDateIso(fields.attStartDate);
  const compIso = normalizeDateIso(fields.treatmentCompletionDate);
  const outcome = String(fields.finalOutcome || "").trim();
  const hasRefFacility = Boolean(String(fields.referralFacility || "").trim());
  const isPos = isTbPositiveValue(fields.tbDiagnosed);
  const isNeg = isTbNegativeValue(fields.tbDiagnosed);
  const missingColS = Boolean((isPos || Boolean(dxIso) || Boolean(attIso)) && !refIso);

  // 7. OUTCOME_RECORDED
  if (compIso && outcome) {
    return {
      stage: "OUTCOME_RECORDED",
      gapClass: missingColS ? "DOCUMENTATION_GAP" : "CLOSED",
      actionRequired: missingColS
        ? "Backfill missing referral date (Col S)"
        : "No action required",
      daysElapsed: diffDays(compIso, nowMs),
      missingColSReferralDate: missingColS,
    };
  }

  // 6. TREATMENT_COMPLETED (completion date present, final outcome missing)
  if (compIso && !outcome) {
    return {
      stage: "TREATMENT_COMPLETED",
      gapClass: "DOCUMENTATION_GAP",
      actionRequired: "Treatment status / outcome to be updated",
      daysElapsed: diffDays(compIso, nowMs),
      missingColSReferralDate: missingColS,
    };
  }

  // 5. ATT_INITIATED_ONGOING
  if (attIso) {
    return {
      stage: "ATT_INITIATED_ONGOING",
      gapClass: missingColS ? "DOCUMENTATION_GAP" : "PENDING_ACTION",
      actionRequired: missingColS
        ? "Backfill missing referral date (Col S)"
        : "Treatment status / outcome to be updated",
      daysElapsed: diffDays(attIso, nowMs),
      missingColSReferralDate: missingColS,
    };
  }

  // 4. TB_POSITIVE_AWAITING_ATT
  if (isPos || Boolean(dxIso && !isNeg)) {
    const days = diffDays(dxIso || refIso || scrIso, nowMs);
    if (missingColS) {
      return {
        stage: "TB_POSITIVE_AWAITING_ATT",
        gapClass: "DOCUMENTATION_GAP",
        actionRequired: "Backfill missing referral date (Col S)",
        daysElapsed: days,
        missingColSReferralDate: true,
      };
    }
    return {
      stage: "TB_POSITIVE_AWAITING_ATT",
      gapClass:
        days !== null && days >= ATT_SLA_DAYS
          ? "OVERDUE_CLINICAL_FOLLOWUP"
          : "PENDING_ACTION",
      actionRequired: "ATT initiation to be verified",
      daysElapsed: days,
      missingColSReferralDate: false,
    };
  }

  // 3. TB_NEGATIVE_CLOSED
  if (isNeg) {
    return {
      stage: "TB_NEGATIVE_CLOSED",
      gapClass: "CLOSED",
      actionRequired: "No action required",
      daysElapsed: diffDays(dxIso || refIso || scrIso, nowMs),
      missingColSReferralDate: false,
    };
  }

  // 2. REFERRED_AWAITING_DIAGNOSIS
  if (refIso || hasRefFacility) {
    const days = diffDays(refIso || scrIso, nowMs);
    return {
      stage: "REFERRED_AWAITING_DIAGNOSIS",
      gapClass:
        days !== null && days >= RESULT_SLA_DAYS
          ? "OVERDUE_CLINICAL_FOLLOWUP"
          : "PENDING_ACTION",
      actionRequired: "Diagnostic result to be collected",
      daysElapsed: days,
      missingColSReferralDate: false,
    };
  }

  // 1. NOT_REFERRED (distinguish PC-only vs already in SPM tracker)
  const days = diffDays(scrIso, nowMs);
  return {
    stage: "NOT_REFERRED",
    gapClass:
      days !== null && days >= REFERRAL_SLA_DAYS
        ? "OVERDUE_CLINICAL_FOLLOWUP"
        : "PENDING_ACTION",
    actionRequired: fields.inSpmTracker
      ? "Referral to be initiated"
      : "Promote suspect to SPM tracker & initiate referral",
    daysElapsed: days,
    missingColSReferralDate: false,
  };
}

export interface TransitionPatch {
  referralDate?: string;
  referralFacility?: string;
  tbDiagnosed?: string;
  diagnosisDate?: string;
  tbType?: string;
  attStartDate?: string;
  tbTreatmentDate?: string;
  treatmentCompletionDate?: string;
  outcome?: string;
  nikshayId?: string;
  remarks?: string;
}

export type TransitionValidationResult =
  | { ok: true; normalizedPatch: TransitionPatch }
  | { ok: false; code: string; reason: string };

function getTodayIstIso(nowMs: number): string {
  return new Date(nowMs + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * Strict clinical transition validator preventing logically impossible updates
 * BEFORE staging a `Confirm & Save` card.
 */
export function validateFollowupTransition(
  current: LongitudinalCaseFields,
  patch: TransitionPatch,
  nowMs = Date.now()
): TransitionValidationResult {
  const todayIst = getTodayIstIso(nowMs);
  const scrIso = normalizeDateIso(current.screeningDate);

  const normalized: TransitionPatch = { ...patch };
  const dateEntries: Array<[string, string | undefined]> = [
    ["referralDate", patch.referralDate],
    ["diagnosisDate", patch.diagnosisDate],
    ["attStartDate", patch.attStartDate || patch.tbTreatmentDate],
    ["treatmentCompletionDate", patch.treatmentCompletionDate],
  ];

  for (const [label, raw] of dateEntries) {
    if (!raw) continue;
    const iso = normalizeDateIso(raw);
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      return {
        ok: false,
        code: "INVALID_DATE",
        reason: `Invalid ${label} "${raw}". Please use YYYY-MM-DD or DD/MM/YYYY.`,
      };
    }
    if (iso > todayIst) {
      return {
        ok: false,
        code: "FUTURE_DATE_NOT_ALLOWED",
        reason: `${label} (${iso}) cannot be in the future (today IST is ${todayIst}).`,
      };
    }
    if (scrIso && iso < scrIso) {
      return {
        ok: false,
        code: "DATE_BEFORE_SCREENING",
        reason: `${label} (${iso}) cannot be earlier than screening date (${scrIso}).`,
      };
    }
    if (label === "attStartDate") {
      normalized.attStartDate = iso;
      normalized.tbTreatmentDate = iso;
    } else if (label === "referralDate") {
      normalized.referralDate = iso;
    } else if (label === "diagnosisDate") {
      normalized.diagnosisDate = iso;
    } else if (label === "treatmentCompletionDate") {
      normalized.treatmentCompletionDate = iso;
    }
  }

  const effectiveTbDx =
    patch.tbDiagnosed !== undefined ? patch.tbDiagnosed : current.tbDiagnosed;
  const effectiveAtt =
    normalized.attStartDate || normalizeDateIso(current.attStartDate);
  const effectiveDxDate =
    normalized.diagnosisDate || normalizeDateIso(current.diagnosisDate);
  const effectiveTbType = String(
    patch.tbType !== undefined ? patch.tbType : current.tbType || ""
  )
    .trim()
    .toUpperCase();
  const effectiveComp =
    normalized.treatmentCompletionDate ||
    normalizeDateIso(current.treatmentCompletionDate);
  const effectiveOutcome = String(
    patch.outcome !== undefined ? patch.outcome : current.finalOutcome || ""
  ).trim();

  // Rule 1: Cannot set ATT start date when TB diagnosed = No / Negative
  if (effectiveAtt && isTbNegativeValue(effectiveTbDx)) {
    return {
      ok: false,
      code: "ATT_ON_TB_NEGATIVE",
      reason: "Cannot record an ATT start date when TB diagnosis is Negative (No).",
    };
  }

  // Rule 2: Setting TB diagnosed = Yes requires diagnosisDate AND tbType (P / EP)
  if (patch.tbDiagnosed !== undefined && isTbPositiveValue(patch.tbDiagnosed)) {
    if (!effectiveDxDate) {
      return {
        ok: false,
        code: "MISSING_DIAGNOSIS_DATE",
        reason: "Marking a case TB Positive requires the diagnosis date (YYYY-MM-DD).",
      };
    }
    if (effectiveTbType !== "P" && effectiveTbType !== "EP") {
      return {
        ok: false,
        code: "MISSING_TB_TYPE",
        reason: "Marking a case TB Positive requires TB type: Pulmonary (P) or Extrapulmonary (EP).",
      };
    }
    normalized.tbDiagnosed = "Yes";
    normalized.tbType = effectiveTbType;
  } else if (patch.tbDiagnosed !== undefined && isTbNegativeValue(patch.tbDiagnosed)) {
    normalized.tbDiagnosed = "No";
  }

  // Rule 3: Setting treatment completion requires BOTH completionDate AND outcome
  if (patch.treatmentCompletionDate !== undefined || patch.outcome !== undefined) {
    if (effectiveComp && !effectiveOutcome) {
      return {
        ok: false,
        code: "MISSING_OUTCOME",
        reason: "Recording treatment completion requires a final outcome (e.g. Cured, Treatment Completed, LTFU).",
      };
    }
    if (effectiveOutcome && !effectiveComp) {
      return {
        ok: false,
        code: "MISSING_COMPLETION_DATE",
        reason: "Recording a final outcome requires the treatment completion date.",
      };
    }
  }

  return { ok: true, normalizedPatch: normalized };
}
