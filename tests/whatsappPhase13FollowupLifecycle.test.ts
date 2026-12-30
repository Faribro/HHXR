import assert from "node:assert/strict";
import test from "node:test";
import { resolveEditorAcls } from "../lib/auth/sheetAclResolver.ts";
import {
  computeFollowupStatus,
  validateFollowupTransition,
} from "../lib/clinical/followupStatusEngine.ts";
import { computeCascadeMetrics } from "../lib/metrics/cascadeMetrics.ts";
import { MemoryFollowupEventLedger } from "../lib/whatsapp/followupEventLedger.ts";
import { MemoryWhatsAppStore, type WaBindingRecord } from "../lib/whatsapp/store.ts";
import {
  executeRegisteredTool,
  getLlmToolsForUser,
  parseMonthToIsoPrefix,
  type CaseSnapshot,
  type WhatsAppDataProvider,
} from "../lib/whatsapp/tools/registry.ts";
import { hashWaId } from "../lib/whatsapp/webhook.ts";
import { MemoryWriteLedgerStore } from "../lib/whatsapp/writeLedger.ts";

const NOW_MS = Date.parse("2026-01-25T10:00:00.000Z");
const TEST_PEPPER = "pass63-pepper";
const JK_PHONE = "919999996301";
const PM_PHONE = "919999996302";

const jkSpm: WaBindingRecord = {
  waIdHash: hashWaId(JK_PHONE, TEST_PEPPER),
  email: "faridsayyed1010@gmail.com",
  displayName: "Farid Test SPM",
  role: "SPM",
  states: ["JK"],
  canWriteSheets: true,
  boundAt: NOW_MS - 10_000,
  lastAclVerifiedAt: NOW_MS,
  active: true,
};

const pmUser: WaBindingRecord = {
  waIdHash: hashWaId(PM_PHONE, TEST_PEPPER),
  email: "faridsayyed1010@gmail.com",
  displayName: "Farid PM",
  role: "PM",
  states: ["GA", "GJ", "JK", "MP", "MH", "MN", "MZ", "UK"],
  canWriteSheets: false,
  boundAt: NOW_MS - 10_000,
  lastAclVerifiedAt: NOW_MS,
  active: true,
};

function makeEmptyFields() {
  return {
    referralStatus: "",
    referralDate: "",
    referralFacility: "",
    testResult: "",
    tbDiagnosed: "",
    diagnosisDate: "",
    tbTreatmentStatus: "",
    tbTreatmentDate: "",
    artStatus: "",
    artDate: "",
    remarks: "",
  };
}

test("Pass 63.1: Follow-Up Lifecycle Engine computes all 7 stages, gap classes, actionRequired & validates transitions", () => {
  // 1. NOT_REFERRED (PC-only vs SPM tracker)
  const s1Pc = computeFollowupStatus({ inSpmTracker: false, screeningDate: "2026-01-10" }, NOW_MS);
  assert.equal(s1Pc.stage, "NOT_REFERRED");
  assert.equal(s1Pc.gapClass, "OVERDUE_CLINICAL_FOLLOWUP");
  assert.equal(s1Pc.actionRequired, "Promote suspect to SPM tracker & initiate referral");

  const s1Spm = computeFollowupStatus({ inSpmTracker: true, screeningDate: "2026-01-24" }, NOW_MS);
  assert.equal(s1Spm.stage, "NOT_REFERRED");
  assert.equal(s1Spm.gapClass, "PENDING_ACTION");
  assert.equal(s1Spm.actionRequired, "Referral to be initiated");

  // 2. REFERRED_AWAITING_DIAGNOSIS
  const s2 = computeFollowupStatus({ inSpmTracker: true, screeningDate: "2026-01-07", referralDate: "2026-01-09" }, NOW_MS);
  assert.equal(s2.stage, "REFERRED_AWAITING_DIAGNOSIS");
  assert.equal(s2.gapClass, "OVERDUE_CLINICAL_FOLLOWUP");
  assert.equal(s2.actionRequired, "Diagnostic result to be collected");

  // 3. TB_NEGATIVE_CLOSED
  const s3 = computeFollowupStatus({ inSpmTracker: true, screeningDate: "2026-01-07", referralDate: "2026-01-09", tbDiagnosed: "No" }, NOW_MS);
  assert.equal(s3.stage, "TB_NEGATIVE_CLOSED");
  assert.equal(s3.gapClass, "CLOSED");
  assert.equal(s3.actionRequired, "No action required");

  // 4. TB_POSITIVE_AWAITING_ATT (normal vs DOCUMENTATION_GAP when Col S missing)
  const s4 = computeFollowupStatus({ inSpmTracker: true, screeningDate: "2026-01-06", referralDate: "2026-01-08", tbDiagnosed: "Yes", diagnosisDate: "2026-01-12" }, NOW_MS);
  assert.equal(s4.stage, "TB_POSITIVE_AWAITING_ATT");
  assert.equal(s4.gapClass, "OVERDUE_CLINICAL_FOLLOWUP");
  assert.equal(s4.actionRequired, "ATT initiation to be verified");

  const s4Gap = computeFollowupStatus({ inSpmTracker: true, screeningDate: "2026-01-06", tbDiagnosed: "Yes", diagnosisDate: "2026-01-12" }, NOW_MS);
  assert.equal(s4Gap.stage, "TB_POSITIVE_AWAITING_ATT");
  assert.equal(s4Gap.gapClass, "DOCUMENTATION_GAP");
  assert.equal(s4Gap.actionRequired, "Backfill missing referral date (Col S)");

  // 5. ATT_INITIATED_ONGOING
  const s5 = computeFollowupStatus({ inSpmTracker: true, screeningDate: "2026-01-06", referralDate: "2026-01-08", tbDiagnosed: "Yes", diagnosisDate: "2026-01-12", attStartDate: "2026-01-15" }, NOW_MS);
  assert.equal(s5.stage, "ATT_INITIATED_ONGOING");
  assert.equal(s5.gapClass, "PENDING_ACTION");

  // 6. TREATMENT_COMPLETED (missing final outcome -> DOCUMENTATION_GAP)
  const s6 = computeFollowupStatus({ inSpmTracker: true, screeningDate: "2025-07-01", referralDate: "2025-07-03", tbDiagnosed: "Yes", diagnosisDate: "2025-07-05", attStartDate: "2025-07-07", treatmentCompletionDate: "2026-01-10" }, NOW_MS);
  assert.equal(s6.stage, "TREATMENT_COMPLETED");
  assert.equal(s6.gapClass, "DOCUMENTATION_GAP");

  // 7. OUTCOME_RECORDED
  const s7 = computeFollowupStatus({ inSpmTracker: true, screeningDate: "2025-07-01", referralDate: "2025-07-03", tbDiagnosed: "Yes", diagnosisDate: "2025-07-05", attStartDate: "2025-07-07", treatmentCompletionDate: "2026-01-10", finalOutcome: "Cured" }, NOW_MS);
  assert.equal(s7.stage, "OUTCOME_RECORDED");
  assert.equal(s7.gapClass, "CLOSED");
  assert.equal(s7.actionRequired, "No action required");

  // Validation guards
  const vNegAtt = validateFollowupTransition({ inSpmTracker: true, screeningDate: "2026-01-06", tbDiagnosed: "No" }, { attStartDate: "2026-01-15" }, NOW_MS);
  assert.equal(vNegAtt.ok, false);
  if (!vNegAtt.ok) assert.equal(vNegAtt.code, "ATT_ON_TB_NEGATIVE");

  const vBeforeScr = validateFollowupTransition({ inSpmTracker: true, screeningDate: "2026-01-10" }, { referralDate: "2026-01-05" }, NOW_MS);
  assert.equal(vBeforeScr.ok, false);
  if (!vBeforeScr.ok) assert.equal(vBeforeScr.code, "DATE_BEFORE_SCREENING");

  const vFuture = validateFollowupTransition({ inSpmTracker: true, screeningDate: "2026-01-10" }, { referralDate: "2026-02-01" }, NOW_MS);
  assert.equal(vFuture.ok, false);
  if (!vFuture.ok) assert.equal(vFuture.code, "FUTURE_DATE_NOT_ALLOWED");

  const vMissingType = validateFollowupTransition({ inSpmTracker: true, screeningDate: "2026-01-10" }, { tbDiagnosed: "Yes", diagnosisDate: "2026-01-15" }, NOW_MS);
  assert.equal(vMissingType.ok, false);
  if (!vMissingType.ok) assert.equal(vMissingType.code, "MISSING_TB_TYPE");

  const vValid = validateFollowupTransition({ inSpmTracker: true, screeningDate: "2026-01-10" }, { tbDiagnosed: "Yes", diagnosisDate: "2026-01-15", tbType: "P" }, NOW_MS);
  assert.equal(vValid.ok, true);
});

test("Pass 63.2: list_suspected_cases_by_month reports 10 screened / 4 normal / 6 suspected / 3 SPM / 3 PC-only with ZERO PII", async () => {
  assert.equal(parseMonthToIsoPrefix("January", NOW_MS), "2026-01");
  assert.equal(parseMonthToIsoPrefix("Jan 26", NOW_MS), "2026-01");
  assert.equal(parseMonthToIsoPrefix("2026-01", NOW_MS), "2026-01");

  const store = new MemoryWhatsAppStore();
  const data: WhatsAppDataProvider = {
    async getNationalCascade() { return computeCascadeMetrics([]); },
    async getAllStatesSummary() { return []; },
    async getStateDetail() { return null; },
    async getPendingBacklog() { return { pendingReferralOverdue: 0, pendingResultOverdue: 0, pendingAttOverdue: 0, totalActionablePending: 0 }; },
    async getMissingVisionFiles() { return { totalConducted: 0, totalReady: 0, totalMissingEncounters: 0, totalMissingDcm: 0, totalMissingPdf: 0, partners: [] }; },
    async listDueCases() { return []; },
    async lookupCaseById() { return null; },
    async applySheetWrite() {},
    async listSuspectedCasesByMonth(sc, month) {
      assert.equal(sc, "JK");
      assert.equal(month, "2026-01");
      return {
        stateCode: "JK",
        month: "2026-01",
        screened: 10,
        normal: 4,
        suspected: 6,
        inSpmTrackerCount: 3,
        missingFromSpmCount: 3,
        stageCounts: { TB_POSITIVE_AWAITING_ATT: 1, REFERRED_AWAITING_DIAGNOSIS: 1, NOT_REFERRED: 4 },
        cases: [
          { caseId: "AI-JK-DM-CJ-90005", facility: "Central Jail", district: "Jammu", screeningDate: "2026-01-06", inSpmTracker: true, currentStage: "TB_POSITIVE_AWAITING_ATT", gapClass: "OVERDUE_CLINICAL_FOLLOWUP", actionRequired: "ATT initiation to be verified", daysElapsed: 13 },
          { caseId: "AI-JK-DM-CJ-90006", facility: "Central Jail", district: "Jammu", screeningDate: "2026-01-07", inSpmTracker: true, currentStage: "REFERRED_AWAITING_DIAGNOSIS", gapClass: "OVERDUE_CLINICAL_FOLLOWUP", actionRequired: "Diagnostic result to be collected", daysElapsed: 16 },
          { caseId: "AI-JK-DM-CJ-90007", facility: "Central Jail", district: "Jammu", screeningDate: "2026-01-08", inSpmTracker: true, currentStage: "NOT_REFERRED", gapClass: "OVERDUE_CLINICAL_FOLLOWUP", actionRequired: "Referral to be initiated", daysElapsed: 17 },
          { caseId: "AI-JK-DM-CJ-90008", facility: "Central Jail", district: "Jammu", screeningDate: "2026-01-09", inSpmTracker: false, currentStage: "NOT_REFERRED", gapClass: "OVERDUE_CLINICAL_FOLLOWUP", actionRequired: "Promote suspect to SPM tracker & initiate referral", daysElapsed: 16 },
          { caseId: "AI-JK-DM-UD-90009", facility: "Udhampur Jail", district: "Udhampur", screeningDate: "2026-01-10", inSpmTracker: false, currentStage: "NOT_REFERRED", gapClass: "OVERDUE_CLINICAL_FOLLOWUP", actionRequired: "Promote suspect to SPM tracker & initiate referral", daysElapsed: 15 },
          { caseId: "AI-JK-DM-UD-90010", facility: "Udhampur Jail", district: "Udhampur", screeningDate: "2026-01-11", inSpmTracker: false, currentStage: "NOT_REFERRED", gapClass: "OVERDUE_CLINICAL_FOLLOWUP", actionRequired: "Promote suspect to SPM tracker & initiate referral", daysElapsed: 14 },
        ],
      };
    },
  };

  // JK SPM allowed for JK, denied for MP
  const ok = await executeRegisteredTool(
    "list_suspected_cases_by_month",
    { user: jkSpm, store, data, writeMode: "dry-run", nowMs: () => NOW_MS },
    { stateCode: "JK", month: "January" }
  );
  assert.equal(ok.ok, true);
  assert.equal(ok.message.kind, "text");
  if (ok.message.kind === "text") {
    assert.ok(ok.message.body.includes("Screened: 10 | Normal: 4 | Suspected TB: 6"));
    assert.ok(ok.message.body.includes("In SPM Tracker: 3 | Missing in SPM (PC only): 3"));
    assert.ok(ok.message.body.includes("AI-JK-DM-CJ-90005"));
    assert.ok(ok.message.body.includes("AI-JK-DM-CJ-90008"));
    assert.ok(!/Sandbox Entry|Guardian JK/i.test(ok.message.body), "Must never leak inmate/guardian names");
  }

  const denied = await executeRegisteredTool(
    "list_suspected_cases_by_month",
    { user: jkSpm, store, data, writeMode: "dry-run", nowMs: () => NOW_MS },
    { stateCode: "MP", month: "January" }
  );
  assert.equal(denied.ok, false);
  assert.equal(denied.status, 403);
});

test("Pass 63.3: Batch update (90006 in-place + 90008 promoted from PC) writes 2 wa_followup_events, invalidates JK cache & blocks duplicates", async () => {
  const store = new MemoryWhatsAppStore();
  const writeLedger = new MemoryWriteLedgerStore();
  const eventLedger = new MemoryFollowupEventLedger();

  const updatedCases: string[] = [];
  const promotedCases: string[] = [];
  const invalidatedStates: string[] = [];

  const casesMap: Record<string, CaseSnapshot> = {
    "AI-JK-DM-CJ-90006": {
      stateCode: "JK",
      sheetId: "jk-spm",
      tabName: "SPM Linelist",
      rowNumber: 16,
      caseId: "AI-JK-DM-CJ-90006",
      facility: "Central Jail",
      screeningDate: "2026-01-07",
      daysSinceLastEvent: 16,
      dueCategory: "test_result",
      inSpmTracker: true,
      fields: { ...makeEmptyFields(), referralDate: "2026-01-09", referralFacility: "DTC Kotbhalwal" },
    },
    "AI-JK-DM-CJ-90008": {
      stateCode: "JK",
      sheetId: "jk-spm",
      tabName: "",
      rowNumber: 0,
      caseId: "AI-JK-DM-CJ-90008",
      facility: "Central Jail",
      screeningDate: "2026-01-09",
      daysSinceLastEvent: 16,
      dueCategory: "referral",
      inSpmTracker: false,
      fields: makeEmptyFields(),
    },
  };

  const data: WhatsAppDataProvider = {
    async getNationalCascade() { return computeCascadeMetrics([]); },
    async getAllStatesSummary() { return []; },
    async getStateDetail() { return null; },
    async getPendingBacklog() { return { pendingReferralOverdue: 0, pendingResultOverdue: 0, pendingAttOverdue: 0, totalActionablePending: 0 }; },
    async getMissingVisionFiles() { return { totalConducted: 0, totalReady: 0, totalMissingEncounters: 0, totalMissingDcm: 0, totalMissingPdf: 0, partners: [] }; },
    async listDueCases() { return []; },
    async lookupCaseById(sc, cid) { return sc === "JK" ? casesMap[cid] || null : null; },
    async lookupCaseSnapshotIncludingPc(sc, cid) { return sc === "JK" ? casesMap[cid] || null : null; },
    async applySheetWrite(p) { updatedCases.push(p.caseId); },
    async promotePcCaseToSpm(p) {
      promotedCases.push(p.caseId);
      return { success: true, mode: "sheets", rowNumber: 18, stateCode: p.stateCode, caseId: p.caseId };
    },
    invalidateStateCache(sc) { invalidatedStates.push(sc); },
  };

  const ctx = {
    user: jkSpm,
    store,
    data,
    writeMode: "live" as const,
    writeLedger,
    followupEventLedger: eventLedger,
    pepper: TEST_PEPPER,
    nowMs: () => NOW_MS,
  };

  // PM must NOT see stage_batch_case_updates in LLM tool list
  assert.ok(!getLlmToolsForUser(pmUser).some((t) => t.name === "stage_batch_case_updates"));
  assert.ok(getLlmToolsForUser(jkSpm).some((t) => t.name === "stage_batch_case_updates"));

  const staged = await executeRegisteredTool("stage_batch_case_updates", ctx, {
    stateCode: "JK",
    updates: [
      { caseId: "AI-JK-DM-CJ-90006", tbDiagnosed: "Yes", diagnosisDate: "2026-01-18", tbType: "P" },
      { caseId: "AI-JK-DM-CJ-90008", referralDate: "2026-01-12", referralFacility: "DTC Kotbhalwal", tbDiagnosed: "Yes", diagnosisDate: "2026-01-19", tbType: "EP" },
    ],
  });
  assert.equal(staged.ok, true);
  assert.equal(staged.skipLlmFollowup, true);
  assert.equal(staged.message.kind, "buttons");
  const token = staged.message.kind === "buttons" ? staged.message.buttons[0]!.id.replace("confirm:", "") : "";
  assert.ok(token.length > 0);
  assert.equal(updatedCases.length, 0);
  assert.equal(promotedCases.length, 0);

  // Confirm commit
  const committed = await executeRegisteredTool("commit_staged_update", ctx, { token });
  assert.equal(committed.ok, true);
  assert.deepEqual(updatedCases, ["AI-JK-DM-CJ-90006"]);
  assert.deepEqual(promotedCases, ["AI-JK-DM-CJ-90008"]);
  assert.deepEqual(invalidatedStates, ["JK"]);

  const ev6 = await eventLedger.listByCase("AI-JK-DM-CJ-90006");
  const ev8 = await eventLedger.listByCase("AI-JK-DM-CJ-90008");
  assert.equal(ev6.length, 1);
  assert.equal(ev6[0]?.actionType, "UPDATE");
  assert.equal(ev6[0]?.fromStage, "REFERRED_AWAITING_DIAGNOSIS");
  assert.equal(ev6[0]?.toStage, "TB_POSITIVE_AWAITING_ATT");
  assert.equal(ev8.length, 1);
  assert.equal(ev8[0]?.actionType, "PROMOTE_FROM_PC");
  assert.equal(ev8[0]?.fromStage, "NOT_REFERRED");
  assert.equal(ev8[0]?.toStage, "TB_POSITIVE_AWAITING_ATT");

  // Duplicate tap blocked cleanly
  const dup = await executeRegisteredTool("commit_staged_update", ctx, { token });
  assert.equal(dup.status, 404);
  assert.equal(updatedCases.length, 1);
  assert.equal(promotedCases.length, 1);
});

test("Pass 63.4: AUTH_TEST_SPM_MAP_JSON grants SPM write access strictly to mapped JK state while PM remains read-only", async () => {
  const mockManifests = [
    {
      code: "JK",
      name: "Jammu & Kashmir",
      folderId: "f-jk",
      folderUrl: "",
      spmTracker: { id: "jk-a", name: "JK SPM", url: "" },
      pcTracker: { id: "jk-b", name: "JK PC", url: "" },
      status: "connected" as const,
      lastSyncedAt: null,
    },
    {
      code: "MP",
      name: "Madhya Pradesh",
      folderId: "f-mp",
      folderUrl: "",
      spmTracker: { id: "mp-a", name: "MP SPM", url: "" },
      pcTracker: { id: "mp-b", name: "MP PC", url: "" },
      status: "connected" as const,
      lastSyncedAt: null,
    },
  ];
  const emptyPermsFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ permissions: [] }), { status: 200 });

  const jkAcls = await resolveEditorAcls("SPM", "JK", {
    fetchFn: emptyPermsFetch,
    getToken: async () => "fake",
    getManifests: async () => mockManifests,
    testSpmMap: { "faridsayyed1010@gmail.com": ["JK"] },
  });
  const faridJk = jkAcls.acls.find((a) => a.email === "faridsayyed1010@gmail.com");
  assert.ok(faridJk);
  assert.equal(faridJk.designation, "SPM");
  assert.equal(faridJk.state, "JK");
  assert.equal(faridJk.canWriteSheets, true);

  const mpAcls = await resolveEditorAcls("SPM", "MP", {
    fetchFn: emptyPermsFetch,
    getToken: async () => "fake",
    getManifests: async () => mockManifests,
    testSpmMap: { "faridsayyed1010@gmail.com": ["JK"] },
  });
  assert.equal(mpAcls.acls.find((a) => a.email === "faridsayyed1010@gmail.com"), undefined);

  const pmAcls = await resolveEditorAcls("PM", null, {
    fetchFn: emptyPermsFetch,
    getToken: async () => "fake",
    getPmSheetId: () => "pm-sheet",
    pmAllowlistEmails: ["faridsayyed1010@gmail.com"],
    testSpmMap: { "faridsayyed1010@gmail.com": ["JK"] },
  });
  const faridPm = pmAcls.acls.find((a) => a.email === "faridsayyed1010@gmail.com");
  assert.ok(faridPm);
  assert.equal(faridPm.canWriteSheets, false, "PM must stay strictly read-only");
});
