import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { sendTransactionalEmail } from "../lib/email/transactionalMailer.ts";
import {
  getIstWeekWindow,
  reconcileCrossSheetRows,
} from "../lib/whatsapp/reconciliationEngine.ts";
import { handleInboundWhatsAppEvent } from "../lib/whatsapp/router.ts";
import {
  MemoryWhatsAppStore,
  type WaBindingRecord,
} from "../lib/whatsapp/store.ts";
import type {
  CaseSnapshot,
  WhatsAppDataProvider,
} from "../lib/whatsapp/tools/registry.ts";
import { hashWaId } from "../lib/whatsapp/webhook.ts";
import {
  buildWeeklyEmailPlan,
  dispatchWeeklyComplianceEmails,
} from "../lib/whatsapp/weeklyCompliance.ts";

// Wednesday 2026-12-30 10:00 IST (04:30 UTC)
const WED_IST_MS = Date.parse("2026-12-30T04:30:00.000Z");
const WEEK = getIstWeekWindow(WED_IST_MS, 0); // 2026-12-28 (Mon) to 2027-01-03 (Sun)

const TEST_PEPPER = "pass58-pepper";
const SPM_PHONE = "919999995801";
const PM_PHONE = "919999995802";

const gjSpm: WaBindingRecord = {
  waIdHash: hashWaId(SPM_PHONE, TEST_PEPPER),
  email: "spm.gj@example.org",
  displayName: "GJ SPM",
  role: "SPM",
  states: ["GJ"],
  canWriteSheets: true,
  boundAt: WED_IST_MS - 86_400_000,
  lastAclVerifiedAt: WED_IST_MS,
  active: true,
};

const pmUser: WaBindingRecord = {
  waIdHash: hashWaId(PM_PHONE, TEST_PEPPER),
  email: "pm@allianceindia.org",
  displayName: "PM",
  role: "PM",
  states: ["GA", "GJ", "JK", "MP", "MH", "MN", "MZ", "UK"],
  canWriteSheets: false,
  boundAt: WED_IST_MS - 86_400_000,
  lastAclVerifiedAt: WED_IST_MS,
  active: true,
};

test("Pass 58.1: Screening-date detection classifies UPDATED_THIS_WEEK, MISSING_IN_PC_SHEET & NO_SCREENING_LOGGED_THIS_WEEK", () => {
  assert.equal(WEEK.startIso, "2026-12-28");
  assert.equal(WEEK.endIso, "2027-01-03");

  const updated = reconcileCrossSheetRows("GJ", {
    weekWindow: WEEK,
    nowMs: WED_IST_MS,
    pcRows: [
      { caseId: "GJ-1", district: "Gir Somnath", facility: "Sub Jail", screeningDate: "2026-12-29", isSuspected: true },
    ],
    spmRows: [
      { caseId: "GJ-1", district: "Gir-Somnath", facility: "Sub Jail", screeningDate: "2026-12-29", referralStatus: "Referred", testResult: "Negative" },
    ],
  });
  assert.equal(updated.pcStatus, "UPDATED_THIS_WEEK");
  assert.deepEqual(updated.screeningDatesThisWeek, ["2026-12-29"]);
  assert.equal(updated.weeklyScreened, 1);
  assert.equal(updated.weeklySuspected, 1);
  assert.equal(updated.hasActionableGap, false);

  const missingInPc = reconcileCrossSheetRows("MH", {
    weekWindow: WEEK,
    nowMs: WED_IST_MS,
    pcRows: [
      { caseId: "MH-OLD", district: "Pune", facility: "Yerawada", screeningDate: "2026-12-20", isSuspected: false },
    ],
    spmRows: [],
    visionDates: ["2026-12-28", "2026-12-29"],
  });
  assert.equal(missingInPc.pcStatus, "MISSING_IN_PC_SHEET");
  assert.deepEqual(missingInPc.missingPcDates, ["2026-12-28", "2026-12-29"]);
  assert.equal(missingInPc.hasActionableGap, true);

  const noneThisWeek = reconcileCrossSheetRows("GA", {
    weekWindow: WEEK,
    nowMs: WED_IST_MS,
    pcRows: [
      { caseId: "GA-1", district: "North Goa", facility: "Colvale", screeningDate: "2026-12-20", isSuspected: false },
    ],
    spmRows: [],
  });
  assert.equal(noneThisWeek.pcStatus, "NO_SCREENING_LOGGED_THIS_WEEK");
  assert.equal(noneThisWeek.lastScreeningDate, "2026-12-20");
  assert.equal(noneThisWeek.daysSinceLastScreening, 10);
  assert.equal(noneThisWeek.hasActionableGap, false);
});

test("Pass 58.2: PC <-> SPM suspected reconciliation normalizes Gir-Somnath vs Gir Somnath with zero PII", () => {
  const res = reconcileCrossSheetRows("GJ", {
    weekWindow: WEEK,
    nowMs: WED_IST_MS,
    pcRows: [
      // Matched by normalized composite key (no caseId on SPM row!) & reconciled
      { caseId: "PC-101", district: "Gir-Somnath", facility: "District Jail", screeningDate: "2026-12-29", isSuspected: true },
      // Matched by caseId but stale/un-updated
      { caseId: "PC-102", district: "Rajkot", facility: "Central Jail", screeningDate: "2026-12-20", isSuspected: true },
      // Completely missing from SPM tracker
      { caseId: "PC-103", district: "Surat", facility: "Lajpore", screeningDate: "2026-12-29", isSuspected: true },
      // Non-suspected row ignored in parity count
      { caseId: "PC-104", district: "Surat", facility: "Lajpore", screeningDate: "2026-12-29", isSuspected: false },
    ],
    spmRows: [
      { district: "Gir Somnath", facility: "District Jail", screeningDate: "2026-12-29", referralStatus: "Referred", referralDate: "2026-12-29", testResult: "Negative" },
      { caseId: "PC-102", district: "Rajkot", facility: "Central Jail", screeningDate: "2026-12-20", referralStatus: "Pending" },
    ],
  });

  assert.equal(res.reconciledCount, 1);
  assert.equal(res.suspectedStaleInSpmCount, 1);
  assert.equal(res.suspectedMissingInSpmCount, 1);
  assert.equal(res.hasActionableGap, true);
  assert.equal(res.topGapFacilities.length, 2);
  // Zero PII keys in serialized output
  const json = JSON.stringify(res);
  assert.doesNotMatch(json, /patientName|inmateName|fatherName|aadhaar/i);
});

test("Pass 58.3: Friday recap omits CC, Monday escalates CC ONLY on gap, soak override & mailer CC work", async () => {
  const gapSummary = reconcileCrossSheetRows("GJ", {
    weekWindow: WEEK,
    nowMs: WED_IST_MS,
    pcRows: [
      { caseId: "GJ-M1", district: "Surat", facility: "Lajpore", screeningDate: "2026-12-29", isSuspected: true },
    ],
    spmRows: [],
  });
  const cleanSummary = reconcileCrossSheetRows("GA", {
    weekWindow: WEEK,
    nowMs: WED_IST_MS,
    pcRows: [
      { caseId: "GA-C1", district: "North Goa", facility: "Colvale", screeningDate: "2026-12-29", isSuspected: true },
    ],
    spmRows: [
      { caseId: "GA-C1", district: "North Goa", facility: "Colvale", screeningDate: "2026-12-29", referralStatus: "Referred", testResult: "Negative" },
    ],
  });

  const envBase = {
    WEEKLY_STATE_RECIPIENTS_JSON: JSON.stringify({
      GJ: ["gj.spm@allianceindia.org"],
      GA: ["ga.spm@allianceindia.org"],
    }),
    WEEKLY_GAP_CC_EMAILS: "lead@allianceindia.org",
    BREVO_API_KEY: "brevo_test_key",
  };

  // Friday recap: NO leadership CC even when gap exists
  const fri = buildWeeklyEmailPlan({
    mode: "friday-recap",
    summary: gapSummary,
    stateRecipientsMap: { GJ: ["gj.spm@allianceindia.org"] },
    escalationCcEmails: ["lead@allianceindia.org"],
  });
  assert.deepEqual(fri.intendedCc, []);

  // Monday gaps: CC attached for gap state, omitted for clean state
  const monGap = buildWeeklyEmailPlan({
    mode: "monday-gaps",
    summary: gapSummary,
    stateRecipientsMap: { GJ: ["gj.spm@allianceindia.org"] },
    escalationCcEmails: ["lead@allianceindia.org"],
  });
  assert.deepEqual(monGap.intendedCc, ["lead@allianceindia.org"]);

  const monClean = buildWeeklyEmailPlan({
    mode: "monday-gaps",
    summary: cleanSummary,
    stateRecipientsMap: { GA: ["ga.spm@allianceindia.org"] },
    escalationCcEmails: ["lead@allianceindia.org"],
  });
  assert.deepEqual(monClean.intendedCc, []);

  // Dry run sends 0 emails
  const dry = await dispatchWeeklyComplianceEmails([gapSummary, cleanSummary], {
    mode: "monday-gaps",
    dryRun: true,
    env: envBase,
  });
  assert.equal(dry.emailsSent, 0);

  // Soak override redirects live sends safely to Farid while preserving intended counts
  const sentTo: Array<{ to: string; cc: unknown }> = [];
  const soak = await dispatchWeeklyComplianceEmails([gapSummary, cleanSummary], {
    mode: "monday-gaps",
    dryRun: false,
    env: { ...envBase, WEEKLY_REPORT_SOAK_OVERRIDE_EMAIL: "faridsayyed1010@gmail.com" },
    mailerDeps: {
      logFn: () => {},
      fetchFn: async (_url, init) => {
        const b = JSON.parse(String(init?.body));
        sentTo.push({ to: b.to[0].email, cc: b.cc });
        return new Response("{}", { status: 201 });
      },
    },
  });
  assert.equal(soak.emailsSent, 2);
  assert.equal(sentTo[0]?.to, "faridsayyed1010@gmail.com");
  assert.equal(sentTo[0]?.cc, undefined);
  assert.equal(soak.stateSummaries[0]?.intendedCcCount, 1);
  assert.equal(soak.stateSummaries[0]?.soakOverrideApplied, true);

  // Verify Emitlo CC field passes cleanly
  let emitloCc: string[] | undefined;
  const emitloRes = await sendTransactionalEmail(
    {
      toEmail: "gj@allianceindia.org",
      cc: ["lead@allianceindia.org"],
      subject: "Test",
      text: "Clean non-PII summary",
      html: "<p>Clean</p>",
      category: "digest",
    },
    {
      env: { EMITLO_API_KEY: "emitlo_cc_key" },
      logFn: () => {},
      fetchFn: async (_url, init) => {
        emitloCc = JSON.parse(String(init?.body)).cc;
        return new Response("{}", { status: 202 });
      },
    }
  );
  assert.equal(emitloRes.ok, true);
  assert.deepEqual(emitloCc, ["lead@allianceindia.org"]);
});

test("Pass 58.4: Guided FOLLOWUP_PROBE walks SPM step-by-step (skip -> stage HITL card) while keeping PM read-only", async () => {
  const store = new MemoryWhatsAppStore();
  await store.saveBinding(gjSpm);
  await store.saveBinding(pmUser);

  const mockCase: CaseSnapshot = {
    stateCode: "GJ",
    sheetId: "sheet_gj",
    tabName: "SPM",
    rowNumber: 12,
    caseId: "GJ-002",
    facility: "Rajkot Central Jail",
    screeningDate: "2026-12-20",
    daysSinceLastEvent: 10,
    dueCategory: "referral",
    fields: {
      referralStatus: "Pending",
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
    },
  };

  const data: WhatsAppDataProvider = {
    async getNationalCascade() { throw new Error("unused"); },
    async getAllStatesSummary() { return []; },
    async getStateDetail() { return null; },
    async getPendingBacklog() {
      return {
        pendingReferralOverdue: 1,
        pendingResultOverdue: 0,
        pendingAttOverdue: 0,
        totalActionablePending: 1,
      };
    },
    async getMissingVisionFiles() {
      return { totalConducted: 0, totalReady: 0, totalMissingEncounters: 0, totalMissingDcm: 0, totalMissingPdf: 0, partners: [] };
    },
    async listDueCases() { return []; },
    async lookupCaseById(sc, id) {
      return sc === "GJ" && id === "GJ-002" ? mockCase : null;
    },
    async applySheetWrite() {
      throw new Error("Never auto-write without HITL Confirm & Save");
    },
    async getWeeklyReconciliation() {
      return [
        reconcileCrossSheetRows("GJ", {
          weekWindow: WEEK,
          nowMs: WED_IST_MS,
          pcRows: [{ caseId: "GJ-001", district: "Surat", facility: "Lajpore", screeningDate: "2026-12-29", isSuspected: true }],
          spmRows: [],
        }),
      ];
    },
    async getFollowUpProbeQueue() {
      return [
        { caseId: "GJ-001", facility: "Surat Lajpore", gapType: "MISSING_FROM_SPM_TRACKER", daysPending: 1 },
        { caseId: "GJ-002", facility: "Rajkot Central Jail", gapType: "REFERRAL_OVERDUE", daysPending: 10 },
      ];
    },
  };

  const deps = {
    store,
    data,
    pepper: TEST_PEPPER,
    writeMode: "dry-run" as const,
    resolveIdentityByEmail: async () => null,
    sendOtpEmail: async () => true,
    nowMs: () => WED_IST_MS,
  };

  // PM gets read-only summary, no write probe
  const pmRes = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "wamid.p58.pm", from: PM_PHONE, timestamp: "1", text: "walk me through my pending cases" },
    deps
  );
  assert.equal(pmRes.reply?.kind, "text");
  if (pmRes.reply?.kind === "text") {
    assert.match(pmRes.reply.body, /read-only/i);
  }

  // SPM starts guided probe -> Case 1/2
  const s1 = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "wamid.p58.1", from: SPM_PHONE, timestamp: "2", text: "walk me through my pending cases" },
    deps
  );
  assert.equal(s1.reply?.kind, "text");
  if (s1.reply?.kind === "text") {
    assert.match(s1.reply.body, /Case 1\/2: GJ-001/);
  }

  // SPM says skip -> advances to Case 2/2
  const s2 = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "wamid.p58.2", from: SPM_PHONE, timestamp: "3", text: "skip" },
    deps
  );
  assert.equal(s2.reply?.kind, "text");
  if (s2.reply?.kind === "text") {
    assert.match(s2.reply.body, /Case 2\/2: GJ-002/);
  }

  // SPM replies with status/date -> stages HITL Confirm & Save buttons!
  const s3 = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "wamid.p58.3", from: SPM_PHONE, timestamp: "4", text: "referred 2026-12-28" },
    deps
  );
  assert.equal(s3.reply?.kind, "buttons");
  if (s3.reply?.kind === "buttons") {
    assert.deepEqual(
      s3.reply.buttons.map((b) => b.title),
      ["Confirm & Save", "Cancel"]
    );
  }
});

test("Pass 58.5: Weekly reminders route enforces timing-safe Bearer auth, no-store, nosniff & dryRun default", () => {
  const routePath = path.join(
    process.cwd(),
    "app",
    "api",
    "whatsapp",
    "reminders",
    "weekly",
    "route.ts"
  );
  const src = fs.readFileSync(routePath, "utf8");
  assert.match(src, /isAuthorizedCronRequest/);
  assert.match(src, /Cache-Control":\s*"private, no-store"/);
  assert.match(src, /X-Content-Type-Options":\s*"nosniff"/);
  assert.match(src, /sp\.get\("dryRun"\)\s*!==\s*"false"/);
  assert.match(src, /status:\s*401/);
});
