import assert from "node:assert/strict";
import test from "node:test";
import { computeCascadeMetrics } from "../lib/metrics/cascadeMetrics.ts";
import {
  buildFlowPayload,
  buildListPayload,
  META_LIMITS,
} from "../lib/whatsapp/client.ts";
import {
  buildCaseLinelistList,
  buildFollowupFlowJsonTemplate,
  buildQuickDatePickerList,
  buildScopePickerList,
  buildSheetRowDeepLink,
  buildStageActionButtons,
  detectIdPrefixMismatch,
  extractShortCaseId,
  formatCaseRowDescription,
  formatCaseRowTitle,
  resolveCaseIdFromShortOrPosition,
} from "../lib/whatsapp/interactiveLinelist.ts";
import { handleInboundWhatsAppEvent } from "../lib/whatsapp/router.ts";
import { buildStarterGreetingMessage } from "../lib/whatsapp/smartChips.ts";
import {
  MemoryWhatsAppStore,
  type WaBindingRecord,
  type WaLinelistCaseRef,
} from "../lib/whatsapp/store.ts";
import type { CaseSnapshot, WhatsAppDataProvider } from "../lib/whatsapp/tools/registry.ts";
import { extractInboundEvents, hashWaId } from "../lib/whatsapp/webhook.ts";

const NOW_MS = Date.parse("2026-01-25T10:00:00.000Z");
const TEST_PEPPER = "pass64-pepper";
const JK_PHONE = "919999996401";
const PM_PHONE = "919999996402";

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
  email: "pm@allianceindia.org",
  displayName: "PM",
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

function makeSampleCases(): WaLinelistCaseRef[] {
  return Array.from({ length: 12 }, (_, i) => {
    const num = 90005 + i;
    const isPcOnly = i >= 3;
    return {
      caseId: `AI-JK-DM-CJ-${num}`,
      shortId: String(num),
      facility: i % 2 === 0 ? "Central Jail Jammu" : "District Jail Kathua",
      district: i % 2 === 0 ? "Jammu" : "Kathua",
      screeningDate: `2026-01-${String(6 + (i % 15)).padStart(2, "0")}`,
      inSpmTracker: !isPcOnly,
      currentStage:
        i === 0
          ? "TB_POSITIVE_AWAITING_ATT"
          : i === 1
          ? "REFERRED_AWAITING_DIAGNOSIS"
          : "NOT_REFERRED",
      daysElapsed: 10 + i,
    };
  });
}

function makeDataProvider(): WhatsAppDataProvider {
  const sample = makeSampleCases();
  const snapMap: Record<string, CaseSnapshot> = {};
  for (const c of sample) {
    snapMap[c.caseId] = {
      stateCode: "JK",
      sheetId: "jk-spm",
      tabName: c.inSpmTracker ? "SPM Linelist" : "",
      rowNumber: c.inSpmTracker ? 15 : 0,
      caseId: c.caseId,
      facility: c.facility,
      screeningDate: c.screeningDate,
      daysSinceLastEvent: c.daysElapsed ?? 0,
      dueCategory: "referral",
      inSpmTracker: c.inSpmTracker,
      fields: {
        ...makeEmptyFields(),
        ...(c.currentStage === "REFERRED_AWAITING_DIAGNOSIS"
          ? { referralDate: "2026-01-09", referralFacility: "DTC Kotbhalwal" }
          : {}),
      },
    };
  }
  return {
    async getNationalCascade() { return computeCascadeMetrics([]); },
    async getAllStatesSummary() { return []; },
    async getStateDetail() { return null; },
    async getPendingBacklog() { return { pendingReferralOverdue: 0, pendingResultOverdue: 0, pendingAttOverdue: 0, totalActionablePending: 0 }; },
    async getMissingVisionFiles() { return { totalConducted: 0, totalReady: 0, totalMissingEncounters: 0, totalMissingDcm: 0, totalMissingPdf: 0, partners: [] }; },
    async listDueCases() { return []; },
    async lookupCaseById(sc, cid) { return sc === "JK" ? snapMap[cid] || null : null; },
    async lookupCaseSnapshotIncludingPc(sc, cid) { return sc === "JK" ? snapMap[cid] || null : null; },
    async applySheetWrite() {},
    async listSuspectedCasesByMonth(sc, month) {
      return {
        stateCode: sc,
        month,
        screened: 16,
        normal: 4,
        suspected: sample.length,
        inSpmTrackerCount: 3,
        missingFromSpmCount: 9,
        stageCounts: { NOT_REFERRED: 10, REFERRED_AWAITING_DIAGNOSIS: 1, TB_POSITIVE_AWAITING_ATT: 1 },
        cases: sample.map((c) => ({
          caseId: c.caseId,
          facility: c.facility,
          district: c.district,
          screeningDate: c.screeningDate,
          inSpmTracker: c.inSpmTracker,
          currentStage: c.currentStage as "NOT_REFERRED",
          gapClass: "OVERDUE_CLINICAL_FOLLOWUP",
          actionRequired: "Follow up",
          daysElapsed: c.daysElapsed,
        })),
      };
    },
  };
}

test("Pass 64.1: Native List Drawer pagination, Meta hard limits & zero-PII enforcement + short-code resolver", () => {
  const cases = makeSampleCases();
  assert.equal(extractShortCaseId("AI-JK-DM-CJ-90006"), "90006");
  assert.equal(resolveCaseIdFromShortOrPosition("90006", cases)?.caseId, "AI-JK-DM-CJ-90006");
  assert.equal(resolveCaseIdFromShortOrPosition("#2", cases)?.caseId, "AI-JK-DM-CJ-90006");

  // Scope picker clamps
  const scopeMsg = buildScopePickerList("JK", cases, "2026-01");
  assert.equal(scopeMsg.kind, "list");
  if (scopeMsg.kind === "list") {
    const payload = buildListPayload(JK_PHONE, scopeMsg) as {
      interactive: { action: { button: string; sections: Array<{ title?: string; rows: Array<{ title: string; description?: string }> }> } };
    };
    assert.ok(payload.interactive.action.button.length <= META_LIMITS.listButtonTextMax);
    const totalRows = payload.interactive.action.sections.reduce((s, sec) => s + sec.rows.length, 0);
    assert.ok(totalRows <= 10);
  }

  // Case linelist drawer pagination (12 cases -> 9 cases + 1 Next Page row = EXACTLY 10 rows total!)
  const page0 = buildCaseLinelistList("JK", cases, 0, 9);
  assert.equal(page0.kind, "list");
  if (page0.kind === "list") {
    const totalRows = page0.sections.reduce((s, sec) => s + sec.rows.length, 0);
    assert.equal(totalRows, 10);
    assert.ok(page0.sections.some((s) => s.title === "Missing in SPM (PC)"));
    assert.ok(page0.sections.some((s) => s.title === "In SPM Tracker"));
    const json = JSON.stringify(page0);
    assert.ok(!/inmate|father|aadhaar|guardian|sandbox entry/i.test(json), "Zero PII allowed in list drawer");
    for (const sec of page0.sections) {
      assert.ok((sec.title || "").length <= 24);
      for (const r of sec.rows) {
        assert.ok(r.title.length <= 24);
        assert.ok((r.description || "").length <= 72);
      }
    }
  }

  // Stage-aware smart buttons (max 3 buttons, <= 20 chars)
  const btnRef = buildStageActionButtons(cases[1]!);
  assert.equal(btnRef.kind, "buttons");
  if (btnRef.kind === "buttons") {
    assert.equal(btnRef.buttons[0]?.title, "TB Positive (P)");
    assert.ok(btnRef.buttons.every((b) => b.title.length <= 20));
  }

  // Quick date picker <= 10 rows
  const dp = buildQuickDatePickerList("tb_pos_p", "AI-JK-DM-CJ-90006", NOW_MS);
  assert.equal(dp.kind, "list");
  if (dp.kind === "list") {
    assert.ok(dp.sections[0]!.rows.length <= 10);
  }

  // Starter greeting includes Update Cases ONLY for write-capable SPM/ME
  const spmGreet = buildStarterGreetingMessage(jkSpm, "Hi", [], NOW_MS);
  assert.equal(spmGreet.kind, "buttons");
  if (spmGreet.kind === "buttons") {
    assert.equal(spmGreet.buttons[0]?.id, "linelist:open");
    assert.equal(spmGreet.buttons[0]?.title, "Update Cases");
  }
  const pmGreet = buildStarterGreetingMessage(pmUser, "Hi", [], NOW_MS);
  assert.equal(pmGreet.kind, "buttons");
  if (pmGreet.kind === "buttons") {
    assert.ok(!pmGreet.buttons.some((b) => b.id === "linelist:open"));
  }
});

test("Pass 64.2: Native WhatsApp Flow payload & nfm_reply parser + full wizard & PM 403 isolation", async () => {
  const tpl = buildFollowupFlowJsonTemplate();
  assert.equal(tpl.version, "6.0");

  const flowPayload = buildFlowPayload(JK_PHONE, {
    header: "HHXR Update",
    body: "Select cases and event date.",
    flowId: "1234567890",
    flowCta: "Open Form",
    flowToken: "tok_jk_01",
    screen: "CASE_UPDATE_SCREEN",
    data: { state_code: "JK" },
    mode: "published",
  }) as { interactive: { type: string; action: { parameters: { flow_action: string } } } };
  assert.equal(flowPayload.interactive.type, "flow");
  assert.equal(flowPayload.interactive.action.parameters.flow_action, "navigate");

  // Parse inbound nfm_reply from Meta envelope
  const parsed = extractInboundEvents({
    entry: [
      {
        changes: [
          {
            value: {
              messages: [
                {
                  id: "wamid.flow.1",
                  from: JK_PHONE,
                  timestamp: "1700000000",
                  type: "interactive",
                  interactive: {
                    type: "nfm_reply",
                    nfm_reply: {
                      name: "flow",
                      response_json: JSON.stringify({
                        flow_token: "tok_jk_01",
                        state_code: "JK",
                        case_ids: ["AI-JK-DM-CJ-90006", "AI-JK-DM-CJ-90008"],
                        update_action: "tb_pos_p",
                        milestone_date: "2026-01-18",
                      }),
                    },
                  },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0]?.kind, "interactive");
  if (parsed[0]?.kind === "interactive") {
    assert.equal(parsed[0].interactiveType, "nfm_reply");
    assert.equal(parsed[0].flowToken, "tok_jk_01");
  }

  // End-to-end router test: wizard + short code + date pick + Flow nfm_reply + PM 403
  const store = new MemoryWhatsAppStore();
  await store.saveBinding(jkSpm);
  await store.saveBinding(pmUser);
  const deps = {
    store,
    data: makeDataProvider(),
    pepper: TEST_PEPPER,
    writeMode: "dry-run" as const,
    resolveIdentityByEmail: async () => null,
    sendOtpEmail: async () => true,
    nowMs: () => NOW_MS,
  };

  // PM blocked with 403 on update cases
  const rPm = await handleInboundWhatsAppEvent(
    { kind: "text", from: PM_PHONE, messageId: "p64_pm", text: "update cases", timestamp: "1" },
    deps
  );
  assert.equal(rPm.status, 403);

  // SPM "update January cases" jumps straight to Step 2 Case Linelist Drawer
  const rJan = await handleInboundWhatsAppEvent(
    { kind: "text", from: JK_PHONE, messageId: "p64_jan", text: "update January cases", timestamp: "2" },
    deps
  );
  assert.equal(rJan.status, 200);
  assert.equal(rJan.reply?.kind, "list");

  // User types short code "90006" -> Step 3 stage-aware smart buttons
  const rShort = await handleInboundWhatsAppEvent(
    { kind: "text", from: JK_PHONE, messageId: "p64_sc", text: "90006", timestamp: "3" },
    deps
  );
  assert.equal(rShort.status, 200);
  assert.equal(rShort.reply?.kind, "buttons");

  // Tap action -> Step 4 Date Picker
  const rAct = await handleInboundWhatsAppEvent(
    { kind: "interactive", interactiveType: "button_reply", from: JK_PHONE, messageId: "p64_act", actionId: "linelist:act:tb_pos_p:AI-JK-DM-CJ-90006", actionTitle: "TB Positive (P)", timestamp: "4" },
    deps
  );
  assert.equal(rAct.status, 200);
  assert.equal(rAct.reply?.kind, "list");

  // Pick date -> Step 5 Confirm & Save card
  const rDate = await handleInboundWhatsAppEvent(
    { kind: "interactive", interactiveType: "list_reply", from: JK_PHONE, messageId: "p64_dt", actionId: "linelist:date:tb_pos_p:2026-01-18:AI-JK-DM-CJ-90006", actionTitle: "18 Jan", timestamp: "5" },
    deps
  );
  assert.equal(rDate.status, 200);
  assert.equal(rDate.reply?.kind, "buttons");
  if (rDate.reply?.kind === "buttons") {
    assert.ok(rDate.reply.buttons[0]?.id.startsWith("confirm:"));
  }

  // Native Flow nfm_reply -> stages combined Confirm & Save card for BOTH 90006 and 90008
  const rFlow = await handleInboundWhatsAppEvent(parsed[0]!, deps);
  assert.equal(rFlow.status, 200);
  assert.equal(rFlow.reply?.kind, "buttons");
  if (rFlow.reply?.kind === "buttons") {
    assert.ok(rFlow.reply.body.includes("AI-JK-DM-CJ-90006"));
    assert.ok(rFlow.reply.body.includes("AI-JK-DM-CJ-90008"));
    assert.ok(rFlow.reply.buttons[0]?.id.startsWith("confirm:"));
  }
});

test("Pass 64B: Rich Select Case drawer (Age/Sex + DD MMM title, Full Unique ID + smart truncate desc, Zero-PII & Sheet deep-link)", () => {
  const richCase: WaLinelistCaseRef = {
    caseId: "AI-JK-DM-CJ-00008",
    shortId: "00008",
    facility: "Central Jail Jammu Very Long Complex Wing Name",
    district: "Jammu",
    screeningDate: "2026-01-16",
    inSpmTracker: true,
    currentStage: "REFERRED_AWAITING_DIAGNOSIS",
    daysElapsed: 14,
    age: "34",
    sex: "Male",
    inmateType: "Under Trial",
    spreadsheetId: "1ZAgpHYZv5D1Dojzn9IB7EjPseY9joopLlRs7pMdA3wo",
    tabName: "SPM Linelist",
    tabGid: 123456,
    rowNumber: 15,
  };

  // Title: <shortId> · <age><sex> · <DD MMM>, strictly <= 24 chars
  const title = formatCaseRowTitle(richCase);
  assert.equal(title, "00008 · 34M · 16 Jan");
  assert.ok(title.length <= META_LIMITS.listRowTitleMax);

  // Missing age/sex omits cleanly with NO trailing or double dots
  const noDemoTitle = formatCaseRowTitle({ ...richCase, age: "", sex: "" });
  assert.equal(noDemoTitle, "00008 · 16 Jan");
  assert.ok(!noDemoTitle.includes("· ·"));
  assert.ok(!noDemoTitle.endsWith("·"));

  // Description: preserves full Unique ID prefix AND stageShort · days suffix even when facility truncates
  const desc = formatCaseRowDescription(richCase);
  assert.ok(desc.length <= META_LIMITS.listRowDescMax, `Expected <=72 got ${desc.length}: ${desc}`);
  assert.ok(desc.startsWith("AI-JK-DM-CJ-00008 · "), `Missing full ID prefix: ${desc}`);
  assert.ok(desc.endsWith(" · Await dx · 14d"), `Missing stage/days suffix: ${desc}`);
  assert.ok(desc.includes("…"), `Expected middle truncation ellipsis: ${desc}`);

  // Short facility keeps district + facility without truncation
  const shortDesc = formatCaseRowDescription({
    ...richCase,
    facility: "District Jail Kathua",
    district: "Kathua",
    inSpmTracker: false,
    daysElapsed: 9,
  });
  assert.ok(shortDesc.length <= META_LIMITS.listRowDescMax);
  assert.ok(shortDesc.startsWith("AI-JK-DM-CJ-00008 · Kathua · District Jail Kathua"));
  assert.ok(shortDesc.endsWith("Missing SPM · 9d"));

  // Authorized Google Sheet row deep-link
  const link = buildSheetRowDeepLink(richCase.spreadsheetId, richCase.tabGid, richCase.rowNumber);
  assert.equal(
    link,
    "https://docs.google.com/spreadsheets/d/1ZAgpHYZv5D1Dojzn9IB7EjPseY9joopLlRs7pMdA3wo/edit#gid=123456&range=A15"
  );
  assert.equal(buildSheetRowDeepLink("bad", 0, 5), null);
  assert.equal(buildSheetRowDeepLink(richCase.spreadsheetId, 0, 0), null);

  // Prefix mismatch detection (e.g. AI-JK-* inside MN state)
  assert.equal(detectIdPrefixMismatch("AI-JK-DM-CJ-00008", "MN"), true);
  assert.equal(detectIdPrefixMismatch("AI-JK-DM-CJ-00008", "JK"), false);

  // Enhanced Case Detail Card includes Profile, Location, Days Overdue, Deep-Link & prefix note
  const card = buildStageActionButtons(richCase, "MN");
  assert.equal(card.kind, "buttons");
  if (card.kind === "buttons") {
    assert.ok(card.body.length <= META_LIMITS.interactiveBodyMax);
    assert.ok(card.body.includes("Case ID: AI-JK-DM-CJ-00008 (note: ID prefix mismatch)"));
    assert.ok(card.body.includes("Profile: 34y / M · Under Trial"));
    assert.ok(card.body.includes("Location: Jammu — Central Jail Jammu"));
    assert.ok(card.body.includes("Days Overdue: 14d"));
    assert.ok(card.body.includes("Verify Name (Authorized Sheet): https://docs.google.com/spreadsheets/d/1ZAgpHYZv5D1Dojzn9IB7EjPseY9joopLlRs7pMdA3wo/edit#gid=123456&range=A15"));
    assert.ok(!/inmate name|father|aadhaar|mobile|phone/i.test(card.body));
    assert.ok(card.buttons.every((b) => b.title.length <= 20));
  }

  // Full list drawer carries zero PII and respects caps
  const drawer = buildCaseLinelistList("JK", [richCase], 0, 9);
  assert.equal(drawer.kind, "list");
  if (drawer.kind === "list") {
    const serialized = JSON.stringify(drawer);
    assert.ok(serialized.includes("AI-JK-DM-CJ-00008"));
    assert.ok(serialized.includes("00008 · 34M · 16 Jan"));
    assert.ok(!/father|aadhaar|guardian|9876543210|john doe/i.test(serialized));
  }
});
