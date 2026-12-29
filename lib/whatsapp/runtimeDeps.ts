import { dispatchOtpEmail } from "@/lib/auth/otpMailerPool";
import { resolveEditorAcls } from "@/lib/auth/sheetAclResolver";
import type { Designation, ResolvedEditorAcl } from "@/lib/auth/types";
import { fromCascadeKpis } from "@/lib/metrics/cascadeMetrics";
import { getEngineCache, getPmSummary, updateFollowUpRow } from "@/lib/sheetsEngine";
import { getLiveTrackerBaselinesWithStatus } from "@/lib/vision/sheetsBaseline";
import type { InmateRecord } from "@/types/hhxr";
import { sendTypingIndicator } from "./client";
import {
  isLlmEnabled as isOpenAiLlmEnabled,
  OpenAICompatibleAgentAdapter,
  readLlmConfigFromEnv,
} from "./llmAgentAdapter";
import type { ResolvedAclIdentity } from "./onboarding";
import { wrapWithReadCache } from "./readCache";
import type { ConversationalAgentRunner, RouterDeps } from "./router";
import { getWhatsAppStore } from "./store";
import { enqueueAgentTurnTask } from "./taskDispatcher";
import {
  readVertexGeminiConfigFromEnv,
  VertexGeminiAgentAdapter,
} from "./vertexGeminiAdapter";
import {
  DIAGNOSED_ATT_DAYS,
  REFERRED_RESULT_DAYS,
  SUSPECTED_REFERRAL_DAYS,
  type BacklogSummary,
  type CaseSnapshot,
  type StateDetailSummary,
  type VisionMissingSummary,
  type WhatsAppDataProvider,
} from "./tools/registry";

const ACTIVE_STATES = ["GA", "GJ", "JK", "MP", "MH", "MN", "MZ", "UK"] as const;

function daysBetweenIso(fromIso: string, nowMs = Date.now()): number {
  if (!fromIso || fromIso.length < 10) return 0;
  const parsed = Date.parse(fromIso.slice(0, 10));
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.floor((nowMs - parsed) / 86_400_000));
}

function classifyOverdue(r: InmateRecord, nowMs = Date.now()): {
  category: "referral" | "test_result" | "att_init" | "none";
  days: number;
} {
  if (r.derivedStatus === "pending_referral") {
    const days = daysBetweenIso(r.cxrDate, nowMs);
    return { category: "referral", days };
  }
  if (r.derivedStatus === "pending_diagnosis") {
    const days = daysBetweenIso(r.referralDate || r.cxrDate, nowMs);
    return { category: "test_result", days };
  }
  if (r.derivedStatus === "pending_treatment" || r.derivedStatus === "pending_art") {
    const days = daysBetweenIso(r.diagnosisDate || r.referralDate || r.cxrDate, nowMs);
    return { category: "att_init", days };
  }
  return { category: "none", days: 0 };
}

function computeBacklogForRecords(records: readonly InmateRecord[], nowMs = Date.now()): BacklogSummary {
  let pendingReferralOverdue = 0;
  let pendingResultOverdue = 0;
  let pendingAttOverdue = 0;
  let totalActionablePending = 0;

  for (const r of records) {
    const c = classifyOverdue(r, nowMs);
    if (c.category === "none") continue;
    totalActionablePending += 1;
    if (c.category === "referral" && c.days >= SUSPECTED_REFERRAL_DAYS) pendingReferralOverdue += 1;
    if (c.category === "test_result" && c.days >= REFERRED_RESULT_DAYS) pendingResultOverdue += 1;
    if (c.category === "att_init" && c.days >= DIAGNOSED_ATT_DAYS) pendingAttOverdue += 1;
  }

  return {
    pendingReferralOverdue,
    pendingResultOverdue,
    pendingAttOverdue,
    totalActionablePending,
  };
}

export async function resolveWhatsAppIdentityByEmail(
  rawEmail: string
): Promise<ResolvedAclIdentity | null> {
  const email = rawEmail.trim().toLowerCase();
  if (!email) return null;

  // 1. Check PM role first (strictly read-only on WhatsApp)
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
  const matchedStates: string[] = [];
  let canWriteAny = false;
  for (const code of ACTIVE_STATES) {
    try {
      const acl = await resolveEditorAcls("SPM", code);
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
      role: "SPM",
      states: matchedStates,
      canWriteSheets: canWriteAny,
    };
  }

  return null;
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
            if (classifyOverdue(r).category !== "none") {
              const fac = (r.prisonFacility || r.district || "Unspecified").trim();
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
            ? computeBacklogForRecords(st.records)
            : { pendingReferralOverdue: 0, pendingResultOverdue: 0, pendingAttOverdue: 0, totalActionablePending: 0 };
        }
        const all: InmateRecord[] = [];
        for (const st of cache.states.values()) {
          all.push(...st.records);
        }
        return computeBacklogForRecords(all);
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
        const c = classifyOverdue(r);
        if (c.category !== category) continue;
        rows.push({
          caseId: r.inmateId,
          facility: (r.prisonFacility || r.district || "Unspecified").trim(),
          daysOverdue: c.days,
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
      const c = classifyOverdue(r);
      return {
        stateCode: st.manifest.code,
        sheetId: st.manifest.spmTracker?.id || "",
        tabName: r.spmTabName || "",
        rowNumber: r.spmSheetRowIndex,
        caseId: r.inmateId,
        facility: (r.prisonFacility || r.district || "Unspecified").trim(),
        screeningDate: r.cxrDate,
        daysSinceLastEvent: c.days,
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
  };
  const wrapped = wrapWithReadCache(base);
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
      const res = await dispatchOtpEmail({
        toEmail: email,
        otp,
        designation,
        stateLabel,
        expiresMinutes: 10,
      });
      return res.ok;
    },
  };
}
