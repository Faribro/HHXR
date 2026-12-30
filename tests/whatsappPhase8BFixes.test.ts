import assert from "node:assert/strict";
import test from "node:test";
import { deriveClinicalStatus } from "../lib/clinicalMapper.ts";
import {
  isDummyTestRow,
  isMonthlyTabName,
  isSpmLinelistTabName,
} from "../lib/driveDiscovery.ts";
import {
  computeCascadeMetrics,
  isDocumentedReferralRecord,
} from "../lib/metrics/cascadeMetrics.ts";
import { verifyGroundedResponse } from "../lib/whatsapp/groundingGuard.ts";
import { classifyTurnIntent } from "../lib/whatsapp/intentGateway.ts";
import { computeReconciledBacklog } from "../lib/whatsapp/metricsHelpers.ts";
import {
  MemoryWhatsAppStore,
  type WaBindingRecord,
} from "../lib/whatsapp/store.ts";
import {
  getLlmToolsForUser,
  type WhatsAppDataProvider,
} from "../lib/whatsapp/tools/registry.ts";
import { VertexGeminiAgentAdapter } from "../lib/whatsapp/vertexGeminiAdapter.ts";
import type { InmateRecord } from "../types/hhxr.ts";

const NOW_MS = Date.parse("2026-12-30T04:30:00.000Z"); // 2026-12-30 10:00 IST

function makeRecord(overrides: Partial<InmateRecord>): InmateRecord {
  return {
    inmateId: "MP-001",
    normalizedId: "MP001",
    stateCode: "MP",
    stateName: "Madhya Pradesh",
    patientName: "Redacted",
    age: "30",
    sex: "M",
    prisonFacility: "Bhopal Central Jail",
    district: "Bhopal",
    cxrDate: "2026-12-20",
    cxrDateDisplay: "20th Dec'26",
    cxrResult: "Presumptive",
    hasDriveReady: true,
    referralStatus: "",
    referralFacility: "",
    referralDate: "",
    testMethod: "",
    testResult: "",
    tbDiagnosed: "",
    tbType: "",
    diagnosisResult: "",
    diagnosisDate: "",
    hivStatus: "",
    labNumber: "",
    tbTreatmentStatus: "",
    tbTreatmentDate: "",
    tbTreatmentFacility: "",
    tbRegimen: "",
    weightBand: "",
    dotsProvider: "",
    nikshayId: "",
    artStatus: "",
    artDate: "",
    artFacility: "",
    artRegimen: "",
    clinicalNotes: "",
    updatedBy: "",
    updatedAt: "",
    spmSheetRowIndex: 2,
    spmTabName: "SPM Linelist",
    isPresumptive: true,
    isReferred: false,
    isTbDiagnosed: false,
    isHivPositive: false,
    isTbTreatmentInitiated: false,
    isArtInitiated: false,
    derivedStatus: "pending_referral",
    derivedStatusLabel: "Pending Referral",
    nextStep: "referral",
    ...overrides,
  };
}

test("Pass 58B.1: Diagnosed TB+ row with blank referral date/facility counts as implicitly referred & partitions stay exact", () => {
  const derived = deriveClinicalStatus({
    cxrResult: "Suspected TB Case",
    referralStatus: "",
    referralFacility: "",
    referralDate: "",
    testResult: "Yes",
    diagnosisDate: "2026-12-22",
    nikshayId: "NIK-9991",
    hivStatus: "Negative",
    tbTreatmentStatus: "Initiated",
    tbTreatmentDate: "2026-12-24",
    artStatus: "",
    artDate: "",
  });

  assert.equal(derived.isTbDiagnosed, true);
  assert.equal(derived.isReferred, true);
  assert.notEqual(derived.derivedStatus, "pending_referral");
  assert.equal(derived.derivedStatus, "completed");

  const diagnosedBlankRef = makeRecord({
    inmateId: "MP-DX-1",
    tbDiagnosed: "Yes",
    testResult: "Yes",
    diagnosisDate: "2026-12-22",
    nikshayId: "NIK-1",
    tbTreatmentStatus: "Initiated",
    tbTreatmentDate: "2026-12-24",
    ...derived,
  });
  assert.equal(isDocumentedReferralRecord(diagnosedBlankRef), true);

  // Mix of overdue, within-SLA, and missing/invalid date pending referrals
  const overdueRef = makeRecord({
    inmateId: "MP-REF-OLD",
    cxrDate: "2026-12-20", // 10d ago (>=3d overdue)
    derivedStatus: "pending_referral",
  });
  const freshRef = makeRecord({
    inmateId: "MP-REF-NEW",
    cxrDate: "2026-12-29", // 1d ago (within SLA)
    derivedStatus: "pending_referral",
  });
  const badDateRef = makeRecord({
    inmateId: "MP-REF-BAD",
    cxrDate: "invalid-dt", // missing/unparsed date
    derivedStatus: "pending_referral",
  });

  const rows = [diagnosedBlankRef, overdueRef, freshRef, badDateRef];
  const cascade = computeCascadeMetrics(rows);
  assert.equal(cascade.referred, 1);
  assert.equal(cascade.missingReferralDateOnDiagnosedCount, 1);

  const backlog = computeReconciledBacklog(rows, NOW_MS);
  assert.equal(backlog.missingReferralDateOnDiagnosedCount, 1);
  assert.equal(backlog.totalPendingReferral, 3);
  assert.equal(backlog.pendingReferralOverdue, 1);
  assert.equal(backlog.withinSlaReferral, 1);
  assert.equal(backlog.missingDateReferral, 1);
  // Strict mutually exclusive partition check (zero off-by-1)
  assert.equal(
    backlog.pendingReferralOverdue + backlog.withinSlaReferral + backlog.missingDateReferral,
    backlog.totalPendingReferral
  );
  assert.equal(
    backlog.pendingResultOverdue + backlog.withinSlaResult + backlog.missingDateResult,
    backlog.totalPendingResult
  );
  assert.equal(
    backlog.pendingAttOverdue + backlog.withinSlaAtt + backlog.missingDateAtt,
    backlog.totalPendingAtt
  );
});

test("Pass 58B.2: Tab matcher discovers OCT 26 UK + Phase 2nd SPM Linelist New & filters Ref_Symptoms and dummy rows", () => {
  // Monthly PC tabs with trailing spaces & state suffixes
  assert.equal(isMonthlyTabName("OCT 26 UK "), true);
  assert.equal(isMonthlyTabName("NOV 26 MH"), true);
  assert.equal(isMonthlyTabName("Feb' 26"), true);
  assert.equal(isMonthlyTabName("Jan 2026"), true);
  assert.equal(isMonthlyTabName("Ref_Symptoms"), false);
  assert.equal(isMonthlyTabName("OCT 26 Summary"), false);
  assert.equal(isMonthlyTabName("Template"), false);

  // Multiple SPM linelist tabs (skip raw screening tabs)
  assert.equal(isSpmLinelistTabName("Phase 1st SPM Linelist"), true);
  assert.equal(isSpmLinelistTabName("Phase 2nd SPM Linelist New"), true);
  assert.equal(isSpmLinelistTabName("Phase 1 data"), false);
  assert.equal(isSpmLinelistTabName("Phase 2 data"), false);
  assert.equal(isSpmLinelistTabName("Ref_Symptoms"), false);

  // Dummy test rows filtered cleanly
  assert.equal(isDummyTestRow("Test", "UK-1"), true);
  assert.equal(isDummyTestRow("Text", "UK-2"), true);
  assert.equal(isDummyTestRow("  test  ", "123"), true);
  assert.equal(isDummyTestRow("Real Case", "UK-001"), false);
});

test("Pass 58B.3: DRAFT_MESSAGE forces live MP tool, allows numbered points & facility counts, retries once on ungrounded number", async () => {
  const prompt = "For MP write a short message for Monu to get this resolved immediately";
  assert.equal(classifyTurnIntent(prompt).intent, "DRAFT_MESSAGE");

  // Direct grounding check on valid draft with numbered points, 24 hours, and 4 facilities
  const toolSummary = [
    "Madhya Pradesh (MP)",
    "Screened: 18,450 | Pending Follow-Up: 3,206",
    "• Bhopal Central Jail: 1,200 pending",
    "• Indore Central Jail: 900 pending",
    "• Gwalior Central Jail: 600 pending",
    "• Jabalpur Central Jail: 506 pending",
  ].join("\n");

  const validDraft = [
    "Hi Monu, urgent follow-up needed on MP's 3,206 pending cases across these 4 facilities:",
    "1. Bhopal Central Jail (1,200 pending)",
    "2. Indore Central Jail (900 pending)",
    "3. Gwalior Central Jail (600 pending)",
    "4. Jabalpur Central Jail (506 pending)",
    "Please share updated statuses within 24 hours.",
  ].join("\n");

  const okCheck = verifyGroundedResponse({
    draftText: validDraft,
    intent: "DRAFT_MESSAGE",
    toolCalls: ["get_state_detail"],
    toolResults: [{ name: "get_state_detail", ok: true, status: 200, summary: toolSummary }],
  });
  assert.equal(okCheck.passed, true);

  // End-to-end Vertex adapter test with 1-shot retry after an ungrounded number
  const pmUser: WaBindingRecord = {
    waIdHash: "pm_pass58b_hash",
    email: "pm@allianceindia.org",
    displayName: "PM",
    role: "PM",
    states: ["GA", "GJ", "JK", "MP", "MH", "MN", "MZ", "UK"],
    canWriteSheets: false,
    boundAt: NOW_MS - 10_000,
    lastAclVerifiedAt: NOW_MS,
    active: true,
  };
  const store = new MemoryWhatsAppStore();
  await store.saveBinding(pmUser);

  const data: WhatsAppDataProvider = {
    async getNationalCascade() { throw new Error("unused"); },
    async getAllStatesSummary() { return []; },
    async getStateDetail(sc) {
      if (sc !== "MP") return null;
      return {
        stateCode: "MP",
        stateName: "Madhya Pradesh",
        metrics: computeCascadeMetrics([]),
        topFacilities: [
          { facility: "Bhopal Central Jail", pending: 1200 },
          { facility: "Indore Central Jail", pending: 900 },
          { facility: "Gwalior Central Jail", pending: 600 },
          { facility: "Jabalpur Central Jail", pending: 506 },
        ],
      };
    },
    async getPendingBacklog() {
      return {
        pendingReferralOverdue: 0,
        pendingResultOverdue: 0,
        pendingAttOverdue: 0,
        totalActionablePending: 3206,
      };
    },
    async getMissingVisionFiles() {
      return { totalConducted: 0, totalReady: 0, totalMissingEncounters: 0, totalMissingDcm: 0, totalMissingPdf: 0, partners: [] };
    },
    async listDueCases() { return []; },
    async lookupCaseById() { return null; },
    async applySheetWrite() { throw new Error("read-only"); },
  };

  let callStep = 0;
  let round1Mode = "";
  const adapter = new VertexGeminiAgentAdapter({
    project: "medical-migration",
    location: "global",
    model: "gemini-3.1-flash-lite",
    timeoutMs: 5000,
    maxRounds: 3,
    temperature: 0.2,
    maxOutputTokens: 400,
    getAccessToken: async () => "mock-tok",
    fetchFn: async (_url, init) => {
      callStep += 1;
      const body = JSON.parse(String(init?.body));
      if (callStep === 1) {
        round1Mode = body.toolConfig?.functionCallingConfig?.mode || "";
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  role: "model",
                  parts: [{ functionCall: { name: "get_state_detail", args: { stateCode: "MP" } } }],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (callStep === 2) {
        // First draft hallucinates 9,999 -> triggers 1-shot retry with explicit feedback
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  role: "model",
                  parts: [{ text: "Hi Monu, please clear 9,999 pending MP cases today." }],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      // Retry draft uses only verified tool counts & 4 facilities
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                role: "model",
                parts: [
                  {
                    text: "Hi Monu, urgent action needed across these 4 facilities in MP:\n1. Bhopal Central Jail: 1,200 pending\n2. Indore Central Jail: 900 pending\n3. Gwalior Central Jail: 600 pending\n4. Jabalpur Central Jail: 506 pending\nPlease update statuses within 24 hours.",
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    },
  });

  const out = await adapter.runTurn({
    user: pmUser,
    userText: prompt,
    history: [],
    allowedTools: getLlmToolsForUser(pmUser),
    toolCtx: { user: pmUser, store, data, writeMode: "dry-run", nowMs: () => NOW_MS },
    nowMs: NOW_MS,
  });

  assert.equal(round1Mode, "ANY");
  assert.equal(callStep, 3);
  assert.equal(out.usedFallback, undefined);
  assert.equal(out.reply.kind, "text");
  if (out.reply.kind === "text") {
    assert.match(out.reply.body, /Hi Monu/i);
    assert.doesNotMatch(out.reply.body, /9,999/);
  }
});
