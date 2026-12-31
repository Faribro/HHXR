import { sendOtpViaTransactionalMailer } from "@/lib/email/transactionalMailer";
import { resolveEditorAcls } from "@/lib/auth/sheetAclResolver";
import type { Designation, ResolvedEditorAcl } from "@/lib/auth/types";
import {
  classifyFacilitySetting,
  type FacilitySetting,
} from "@/lib/exports/settingClassifier";
import { computeCascadeMetrics } from "@/lib/metrics/cascadeMetrics";
import { fromCascadeKpis } from "@/lib/metrics/cascadeMetrics";
import {
  computeFollowupStatus,
  type FollowupStage,
} from "@/lib/clinical/followupStatusEngine";
import {
  getEngineCache,
  getPmSummary,
  invalidateStateCache as invalidateSheetsEngineCache,
  promotePcCaseToSpmRow,
  updateFollowUpRow,
} from "@/lib/sheetsEngine";
import { getLiveTrackerBaselinesWithStatus } from "@/lib/vision/sheetsBaseline";
import type { InmateRecord } from "@/types/hhxr";
import { sendTypingIndicator } from "./client";
import {
  isLlmEnabled as isOpenAiLlmEnabled,
  OpenAICompatibleAgentAdapter,
  readLlmConfigFromEnv,
} from "./llmAgentAdapter";
import {
  classifyRecordOverdue,
  computeReconciledBacklog,
  formatRealFacilityName,
  normalizePendingReasonBucket,
  summarizePendingReasons,
} from "./metricsHelpers";
import {
  buildFollowUpProbeQueue,
  buildStateReconciliationFromRecords,
  getIstWeekWindow,
  type StateReconciliationSummary,
} from "./reconciliationEngine";
import type { ResolvedAclIdentity } from "./onboarding";
import { FirestoreReadSnapshotStore, wrapWithReadCache } from "./readCache";
import type { ConversationalAgentRunner, RouterDeps } from "./router";
import { getWhatsAppStore } from "./store";
import { enqueueAgentTurnTask } from "./taskDispatcher";
import {
  readVertexGeminiConfigFromEnv,
  VertexGeminiAgentAdapter,
} from "./vertexGeminiAdapter";
import {
  type BacklogSummary,
  type CaseSnapshot,
  type StateDetailSummary,
  type VisionMissingSummary,
  type WhatsAppDataProvider,
} from "./tools/registry";

const ACTIVE_STATES = ["GA", "GJ", "JK", "MP", "MH", "MN", "MZ", "UK"] as const;

export async function resolveWhatsAppIdentityByEmail(
  rawEmail: string,
  preferredRole?: "PM" | "SPM" | "ME",
  preferredState?: string
): Promise<ResolvedAclIdentity | null> {
  const email = rawEmail.trim().toLowerCase();
  if (!email) return null;

  const trySpm = async (targetState?: string): Promise<ResolvedAclIdentity | null> => {
    const statesToCheck = targetState
      ? [targetState.toUpperCase()].filter((s) => (ACTIVE_STATES as readonly string[]).includes(s))
      : [...ACTIVE_STATES];
    const matchedStates: string[] = [];
    let canWriteAny = false;
    for (const code of statesToCheck) {
      try {
        const acl = await resolveEditorAcls(preferredRole === "ME" ? "M&E" : "SPM", code);
        const found = acl.acls.find((a: ResolvedEditorAcl) => a.email.toLowerCase() === email);
        if (found) {
          matchedStates.push(code);
          if (found.canWriteSheets) canWriteAny = true;
        }
      } catch {
        // Ignore individual state ACL lookup hiccup
      }
    }
    if (matchedStates.length > 0) {
      return {
        email,
        displayName: email.split("@")[0] || "State User",
        role: preferredRole === "ME" ? "ME" : "SPM",
        states: matchedStates,
        canWriteSheets: canWriteAny,
      };
    }
    return null;
  };

  // Explicit SPM / M&E sign-in checks state ACLs (incl. AUTH_TEST_SPM_MAP_JSON) FIRST
  if (preferredRole === "SPM" || preferredRole === "ME") {
    const spm = await trySpm(preferredState);
    if (spm) return spm;
    return null;
  }

  // 1. Default: check PM role first (strictly read-only on WhatsApp)
  try {
    const pm = await resolveEditorAcls("PM", null);
    const match = pm.acls.find((a: ResolvedEditorAcl) => a.email.toLowerCase() === email);
    if (match) {
      return {
        email: match.email,
        displayName: match.email.split("@")[0] || "Program Manager",
        role: "PM",
        states: ["*"],
        canWriteSheets: false, // PM is strictly read-only on WhatsApp
      };
    }
  } catch {
    // Continue checking state scopes
  }

  // 2. Check all 8 state dual-sheet ACLs
  return trySpm(preferredState);
}

const gWa = globalThis as typeof globalThis & { __HHXR_WA_DATA_PROVIDER__?: WhatsAppDataProvider };

export function createProductionWhatsAppDataProvider(): WhatsAppDataProvider {
  if (gWa.__HHXR_WA_DATA_PROVIDER__) return gWa.__HHXR_WA_DATA_PROVIDER__;
  const base: WhatsAppDataProvider = {
    async getNationalCascade() {
      const pm = await getPmSummary(2026);
      return fromCascadeKpis(pm.nationalKpis);
    },

    async getAllStatesSummary(): Promise<StateDetailSummary[]> {
      const pm = await getPmSummary(2026);
      return (pm.states || []).map((s) => ({
        stateCode: s.code,
        stateName: s.name,
        metrics: fromCascadeKpis(s.kpis),
        topFacilities: [],
      }));
    },

    async getStateDetail(stateCode: string): Promise<StateDetailSummary | null> {
      const upper = stateCode.toUpperCase();
      const pm = await getPmSummary(2026);
      const row = (pm.states || []).find((s) => s.code.toUpperCase() === upper);
      if (!row) return null;

      const facCounts = new Map<string, number>();
      try {
        const cache = await getEngineCache();
        const st = cache.states.get(upper);
        if (st) {
          for (const r of st.records) {
            if (classifyRecordOverdue(r).category !== "none") {
              const fac = formatRealFacilityName(r.prisonFacility, r.district);
              facCounts.set(fac, (facCounts.get(fac) || 0) + 1);
            }
          }
        }
      } catch {
        // Fallback cleanly to aggregate state totals without facility breakdown
      }

      const topFacilities = Array.from(facCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([facility, pending]) => ({ facility, pending }));

      return {
        stateCode: row.code,
        stateName: row.name,
        metrics: fromCascadeKpis(row.kpis),
        topFacilities,
      };
    },

    async getPendingBacklog(stateCode?: string): Promise<BacklogSummary> {
      try {
        const cache = await getEngineCache();
        if (stateCode) {
          const st = cache.states.get(stateCode.toUpperCase());
          return st
            ? computeReconciledBacklog(st.records)
            : {
                pendingReferralOverdue: 0,
                pendingResultOverdue: 0,
                pendingAttOverdue: 0,
                totalActionablePending: 0,
                totalPendingReferral: 0,
                totalPendingResult: 0,
                totalPendingAtt: 0,
                missingDateReferral: 0,
                missingDateResult: 0,
                missingDateAtt: 0,
                totalMissingDates: 0,
              };
        }
        const all: InmateRecord[] = [];
        for (const st of cache.states.values()) {
          all.push(...st.records);
        }
        return computeReconciledBacklog(all);
      } catch {
        const pm = await getPmSummary(2026);
        const total = stateCode
          ? pm.states.find((s) => s.code.toUpperCase() === stateCode.toUpperCase())?.kpis
              .pendingFollowUp ?? 0
          : pm.nationalKpis.pendingFollowUp;
        return {
          pendingReferralOverdue: 0,
          pendingResultOverdue: 0,
          pendingAttOverdue: 0,
          totalActionablePending: total,
        };
      }
    },

    async getPendingReasons(stateCode?: string) {
      const cache = await getEngineCache();
      if (stateCode && stateCode.toUpperCase() !== "ALL") {
        const st = cache.states.get(stateCode.toUpperCase());
        return summarizePendingReasons(stateCode, st?.records || []);
      }
      const all: InmateRecord[] = [];
      for (const st of cache.states.values()) {
        all.push(...st.records);
      }
      return summarizePendingReasons("ALL", all);
    },

    async getWeeklyReconciliation(
      stateCode?: string,
      mode: "friday-recap" | "monday-gaps" = "friday-recap"
    ): Promise<StateReconciliationSummary[]> {
      const cache = await getEngineCache();
      const nowMs = Date.now();
      const weekWindow = getIstWeekWindow(nowMs, mode === "monday-gaps" ? -1 : 0);
      const targets =
        stateCode && stateCode.toUpperCase() !== "ALL"
          ? [stateCode.toUpperCase()]
          : [...ACTIVE_STATES];
      return targets.map((code) =>
        buildStateReconciliationFromRecords(code, cache.states.get(code)?.records ?? [], {
          weekWindow,
          nowMs,
        })
      );
    },

    async getFollowUpProbeQueue(stateCode: string, limit = 5) {
      const cache = await getEngineCache();
      const st = cache.states.get(stateCode.toUpperCase());
      return buildFollowUpProbeQueue(st?.records ?? [], limit);
    },

    async getStateExportBundle(stateCode: string, dateFrom?: string, dateTo?: string) {
      const upper = stateCode.toUpperCase();
      const cache = await getEngineCache();
      const st = cache.states.get(upper);
      if (!st) return null;
      const filtered =
        dateFrom || dateTo
          ? st.records.filter((r) => {
              if (!r.cxrDate) return false;
              if (dateFrom && r.cxrDate < dateFrom) return false;
              if (dateTo && r.cxrDate > dateTo) return false;
              return true;
            })
          : st.records;
      const nowMs = Date.now();
      const weekWindow = getIstWeekWindow(nowMs, 0);
      const metrics = computeCascadeMetrics(filtered);
      const reconciliation = buildStateReconciliationFromRecords(upper, filtered, {
        weekWindow,
        nowMs,
      });

      const facMap = new Map<
        string,
        {
          district: string;
          facility: string;
          setting: FacilitySetting;
          screened: number;
          suspected: number;
          referred: number;
          missingColSDates: number;
          diagnosedTb: number;
          attInitiated: number;
          pendingReferral: number;
          overdue3d: number;
          missingDate: number;
          pendingAtt: number;
          remarks: Map<string, number>;
        }
      >();
      for (const r of filtered) {
        const fac = formatRealFacilityName(r.prisonFacility, r.district);
        const setting = classifyFacilitySetting(r.prisonFacility || fac, r.district);
        const key = `${r.district}|${fac}`;
        let entry = facMap.get(key);
        if (!entry) {
          entry = {
            district: r.district || "Unspecified",
            facility: fac,
            setting,
            screened: 0,
            suspected: 0,
            referred: 0,
            missingColSDates: 0,
            diagnosedTb: 0,
            attInitiated: 0,
            pendingReferral: 0,
            overdue3d: 0,
            missingDate: 0,
            pendingAtt: 0,
            remarks: new Map(),
          };
          facMap.set(key, entry);
        }
        entry.screened += 1;
        if (r.isPresumptive || r.isReferred) entry.suspected += 1;
        const isImpliedRef =
          r.isTbDiagnosed ||
          Boolean(r.diagnosisDate?.trim()) ||
          r.isTbTreatmentInitiated ||
          Boolean(r.tbTreatmentDate?.trim()) ||
          Boolean(r.nikshayId?.trim());
        if (isImpliedRef && !(r.referralDate && r.referralDate.trim())) {
          entry.missingColSDates += 1;
        }
        if (r.isReferred && (r.referralDate?.trim() || r.referralFacility?.trim() || isImpliedRef)) {
          entry.referred += 1;
        }
        if (r.isTbDiagnosed) entry.diagnosedTb += 1;
        if (r.isTbTreatmentInitiated) entry.attInitiated += 1;

        const c = classifyRecordOverdue(r, nowMs);
        if (c.category === "referral") {
          entry.pendingReferral += 1;
          if (c.days === null) entry.missingDate += 1;
          else if (c.days >= 3) entry.overdue3d += 1;
          const bucket = normalizePendingReasonBucket(r.remarks, r.clinicalNotes);
          if (bucket && bucket !== "No remarks recorded") {
            entry.remarks.set(bucket, (entry.remarks.get(bucket) || 0) + 1);
          }
        } else if (c.category === "test_result" || c.category === "att_init") {
          entry.pendingAtt += 1;
          const bucket = normalizePendingReasonBucket(r.remarks, r.clinicalNotes);
          if (bucket && bucket !== "No remarks recorded") {
            entry.remarks.set(bucket, (entry.remarks.get(bucket) || 0) + 1);
          }
        }
      }

      const facilities = Array.from(facMap.values())
        .sort((a, b) => {
          const aTot = a.pendingReferral + a.pendingAtt;
          const bTot = b.pendingReferral + b.pendingAtt;
          if (bTot !== aTot) return bTot - aTot;
          return b.screened - a.screened;
        })
        .slice(0, 5000)
        .map((e) => {
          const topRemark =
            Array.from(e.remarks.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ||
            "No remarks recorded";
          return {
            stateCode: upper,
            district: e.district,
            facility: e.facility,
            setting: e.setting,
            screened: e.screened,
            suspected: e.suspected,
            referred: e.referred,
            missingColSDates: e.missingColSDates,
            diagnosedTb: e.diagnosedTb,
            attInitiated: e.attInitiated,
            pendingReferral: e.pendingReferral,
            overdue3d: e.overdue3d,
            missingDate: e.missingDate,
            pendingAtt: e.pendingAtt,
            topRemarkCategory: topRemark,
          };
        });

      return {
        stateCode: upper,
        stateName: st.manifest.name,
        metrics,
        reconciliation,
        facilities,
      };
    },

    async getMissingVisionFiles(): Promise<VisionMissingSummary> {
      const { baselines } = await getLiveTrackerBaselinesWithStatus();
      let totalConducted = 0;
      let totalReady = 0;
      let totalMissingEncounters = 0;
      let totalMissingDcm = 0;
      let totalMissingPdf = 0;
      const partners: VisionMissingSummary["partners"] = [];

      for (const b of baselines.values()) {
        totalConducted += b.conducted;
        totalReady += b.ready;
        totalMissingEncounters += Math.max(0, b.missingTotal);
        totalMissingDcm += Math.max(0, b.missingDcm);
        totalMissingPdf += Math.max(0, b.missingPdf);
        partners.push({
          name: b.partnerKey,
          missingEncounters: Math.max(0, b.missingTotal),
          missingDcm: Math.max(0, b.missingDcm),
          missingPdf: Math.max(0, b.missingPdf),
        });
      }

      return {
        totalConducted,
        totalReady,
        totalMissingEncounters,
        totalMissingDcm,
        totalMissingPdf,
        partners,
      };
    },

    async listDueCases(stateCode, category, limit) {
      const cache = await getEngineCache();
      const st = cache.states.get(stateCode.toUpperCase());
      if (!st) return [];
      const rows: Array<{ caseId: string; facility: string; daysOverdue: number }> = [];
      for (const r of st.records) {
        const c = classifyRecordOverdue(r);
        if (c.category !== category) continue;
        rows.push({
          caseId: r.inmateId,
          facility: formatRealFacilityName(r.prisonFacility, r.district),
          daysOverdue: c.days ?? 0,
        });
      }
      rows.sort((a, b) => b.daysOverdue - a.daysOverdue);
      return rows.slice(0, limit);
    },

    async lookupCaseById(stateCode, caseId): Promise<CaseSnapshot | null> {
      const cache = await getEngineCache();
      const st = cache.states.get(stateCode.toUpperCase());
      if (!st) return null;
      const norm = caseId.trim().toUpperCase();
      const r = st.records.find(
        (x) => x.inmateId.toUpperCase() === norm || x.normalizedId === norm
      );
      if (!r || !r.spmSheetRowIndex) return null;
      const c = classifyRecordOverdue(r);
      return {
        stateCode: st.manifest.code,
        sheetId: st.manifest.spmTracker?.id || "",
        tabName: r.spmTabName || "",
        rowNumber: r.spmSheetRowIndex,
        caseId: r.inmateId,
        facility: formatRealFacilityName(r.prisonFacility, r.district),
        screeningDate: r.cxrDate,
        daysSinceLastEvent: c.days ?? 0,
        dueCategory: c.category,
        fields: {
          referralStatus: r.referralStatus || "",
          referralDate: r.referralDate || "",
          referralFacility: r.referralFacility || "",
          testResult: r.testResult || "",
          tbDiagnosed: r.tbDiagnosed || "",
          diagnosisDate: r.diagnosisDate || "",
          tbTreatmentStatus: r.tbTreatmentStatus || "",
          tbTreatmentDate: r.tbTreatmentDate || "",
          artStatus: r.artStatus || "",
          artDate: r.artDate || "",
          remarks: r.remarks || "",
        },
      };
    },

    async applySheetWrite(params) {
      await updateFollowUpRow(
        {
          stateCode: params.stateCode,
          inmateId: params.caseId,
          spmSheetRowIndex: params.rowNumber,
          spmTabName: params.tabName || undefined,
          ...params.patch,
        },
        params.actorEmail
      );
    },

    async promotePcCaseToSpm(params) {
      return promotePcCaseToSpmRow(params, params.actorEmail);
    },

    invalidateStateCache(stateCode) {
      invalidateSheetsEngineCache(stateCode);
    },

    async listSuspectedCasesByMonth(stateCode, monthIsoPrefix, stageFilter) {
      const cache = await getEngineCache();
      const upper = stateCode.toUpperCase();
      const st = cache.states.get(upper);
      if (!st) return null;
      const nowMs = Date.now();
      const monthRows = st.records.filter((r) =>
        (r.cxrDate || "").startsWith(monthIsoPrefix)
      );
      let normal = 0;
      let suspected = 0;
      let inSpmTrackerCount = 0;
      let missingFromSpmCount = 0;
      const stageCounts: Record<string, number> = {};
      const cases: Array<{
        caseId: string;
        facility: string;
        district: string;
        screeningDate: string;
        inSpmTracker: boolean;
        currentStage: FollowupStage;
        gapClass: string;
        actionRequired: string;
        daysElapsed: number | null;
        age?: string;
        sex?: string;
        inmateType?: string;
        spreadsheetId?: string;
        tabName?: string;
        tabGid?: number | null;
        rowNumber?: number | null;
      }> = [];

      for (const r of monthRows) {
        const isSusp = Boolean(r.isPresumptive || r.isReferred);
        if (!isSusp) {
          normal += 1;
          continue;
        }
        suspected += 1;
        const inSpm = r.spmSheetRowIndex !== null;
        if (inSpm) inSpmTrackerCount += 1;
        else missingFromSpmCount += 1;

        const status = computeFollowupStatus(
          {
            inSpmTracker: inSpm,
            screeningDate: r.cxrDate,
            referralDate: r.referralDate,
            referralFacility: r.referralFacility,
            tbDiagnosed: r.tbDiagnosed,
            diagnosisDate: r.diagnosisDate,
            tbType: r.tbType,
            attStartDate: r.tbTreatmentDate,
            treatmentCompletionDate: r.treatmentCompletionDate,
            finalOutcome: "",
          },
          nowMs
        );
        stageCounts[status.stage] = (stageCounts[status.stage] || 0) + 1;
        if (stageFilter && status.stage !== stageFilter) continue;
        const targetSheetId = inSpm
          ? st.manifest.spmTracker?.id || st.manifest.pcTracker?.id || ""
          : st.manifest.pcTracker?.id || st.manifest.spmTracker?.id || "";
        const targetTabName = inSpm
          ? r.spmTabName || st.spmTabName || undefined
          : r.pcTabName || undefined;
        const targetTabGid = inSpm ? (r.spmTabGid ?? null) : (r.pcTabGid ?? null);
        const targetRowNumber = inSpm ? (r.spmSheetRowIndex ?? null) : (r.pcSheetRowIndex ?? null);
        cases.push({
          caseId: r.inmateId,
          facility: formatRealFacilityName(r.prisonFacility, r.district),
          district: r.district || "Unspecified",
          screeningDate: r.cxrDate || "",
          inSpmTracker: inSpm,
          currentStage: status.stage,
          gapClass: status.gapClass,
          actionRequired: status.actionRequired,
          daysElapsed: status.daysElapsed,
          ...(r.age ? { age: String(r.age).replace(/[^\d]/g, "").slice(0, 3) } : {}),
          ...(r.sex ? { sex: String(r.sex).trim().slice(0, 12) } : {}),
          ...(r.inmateType ? { inmateType: String(r.inmateType).trim().slice(0, 32) } : {}),
          ...(targetSheetId ? { spreadsheetId: targetSheetId } : {}),
          ...(targetTabName ? { tabName: targetTabName } : {}),
          tabGid: targetTabGid,
          rowNumber: targetRowNumber,
        });
      }

      return {
        stateCode: upper,
        month: monthIsoPrefix,
        screened: monthRows.length,
        normal,
        suspected,
        inSpmTrackerCount,
        missingFromSpmCount,
        stageCounts,
        cases: cases.slice(0, 15),
      };
    },

    async lookupCaseSnapshotIncludingPc(stateCode, caseId) {
      const cache = await getEngineCache();
      const upper = stateCode.toUpperCase();
      const st = cache.states.get(upper);
      if (!st) return null;
      const norm = caseId.trim().toUpperCase();
      const r = st.records.find(
        (x) => x.inmateId.toUpperCase() === norm || x.normalizedId === norm
      );
      if (!r) return null;
      const inSpm = r.spmSheetRowIndex !== null;
      const c = classifyRecordOverdue(r);
      return {
        stateCode: st.manifest.code,
        sheetId: st.manifest.spmTracker?.id || "",
        tabName: r.spmTabName || "",
        rowNumber: r.spmSheetRowIndex ?? 0,
        caseId: r.inmateId,
        facility: formatRealFacilityName(r.prisonFacility, r.district),
        screeningDate: r.cxrDate,
        daysSinceLastEvent: c.days ?? 0,
        dueCategory: c.category,
        inSpmTracker: inSpm,
        fields: {
          referralStatus: r.referralStatus || "",
          referralDate: r.referralDate || "",
          referralFacility: r.referralFacility || "",
          testResult: r.testResult || "",
          tbDiagnosed: r.tbDiagnosed || "",
          diagnosisDate: r.diagnosisDate || "",
          tbTreatmentStatus: r.tbTreatmentStatus || "",
          tbTreatmentDate: r.tbTreatmentDate || "",
          artStatus: r.artStatus || "",
          artDate: r.artDate || "",
          remarks: r.remarks || "",
        },
      };
    },
  };
  const useL2 =
    (process.env.WHATSAPP_STORE_DRIVER || "memory").trim().toLowerCase() === "firestore";
  const wrapped = wrapWithReadCache(base, {
    l2Store: useL2 ? new FirestoreReadSnapshotStore() : null,
  });
  gWa.__HHXR_WA_DATA_PROVIDER__ = wrapped;
  return wrapped;
}

export function resolveConversationalAdapterFromEnv(
  env: Record<string, string | undefined> = process.env
): ConversationalAgentRunner | undefined {
  if ((env.WHATSAPP_LLM_ENABLED || "").trim().toLowerCase() !== "true") {
    return undefined;
  }
  const provider = (env.WHATSAPP_LLM_PROVIDER || "vertex-gemini").trim().toLowerCase();
  if (provider === "openai-compatible") {
    return isOpenAiLlmEnabled(env)
      ? new OpenAICompatibleAgentAdapter(readLlmConfigFromEnv(env))
      : undefined;
  }
  return new VertexGeminiAgentAdapter(readVertexGeminiConfigFromEnv(env));
}

export function getProductionRouterDeps(): RouterDeps {
  const writeMode =
    (process.env.WHATSAPP_WRITE_MODE || "dry-run").trim().toLowerCase() === "live"
      ? "live"
      : "dry-run";
  const pepper =
    (process.env.AUTH_OTP_PEPPER || "").trim() ||
    (process.env.NEXTAUTH_SECRET || "").trim() ||
    "dev-only-hhxr-wa-pepper";

  const tasksMode =
    (process.env.WHATSAPP_TASKS_MODE || "inline").trim().toLowerCase() === "cloud-tasks"
      ? "cloud-tasks"
      : "inline";
  const conversationalAdapter = resolveConversationalAdapterFromEnv();

  return {
    store: getWhatsAppStore(),
    data: createProductionWhatsAppDataProvider(),
    pepper,
    writeMode,
    conversationalAdapter,
    tasksMode,
    enqueueConversationalTurn:
      tasksMode === "cloud-tasks"
        ? async (event) => enqueueAgentTurnTask({ event })
        : undefined,
    onTypingNeeded: (messageId) => {
      void sendTypingIndicator(messageId);
    },
    resolveIdentityByEmail: resolveWhatsAppIdentityByEmail,
    sendOtpEmail: async ({ email, otp, role, stateLabel }) => {
      const designation: Designation = role === "ME" ? "M&E" : role;
      const res = await sendOtpViaTransactionalMailer({
        toEmail: email,
        otp,
        designation,
        stateLabel,
        expiresMinutes: 5,
      });
      return res.ok;
    },
  };
}
