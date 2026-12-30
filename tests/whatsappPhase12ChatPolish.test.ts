import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import {
  compileExcelReport,
  fetchPocsCompilationDataFromSheet,
  type StateExportBundle,
} from "../lib/exports/excelCompiler.ts";
import { computeCascadeMetrics } from "../lib/metrics/cascadeMetrics.ts";
import { MemoryStagedEmailStore } from "../lib/whatsapp/emailStager.ts";
import { verifyGroundedResponse } from "../lib/whatsapp/groundingGuard.ts";
import {
  buildSmallTalkOrSupportText,
  classifyTurnIntent,
} from "../lib/whatsapp/intentGateway.ts";
import { buildSystemPrompt } from "../lib/whatsapp/llmAgentAdapter.ts";
import { reconcileCrossSheetRows } from "../lib/whatsapp/reconciliationEngine.ts";
import { handleInboundWhatsAppEvent } from "../lib/whatsapp/router.ts";
import {
  MemoryWhatsAppStore,
  type WaBindingRecord,
} from "../lib/whatsapp/store.ts";
import {
  executeRegisteredTool,
  getLlmToolsForUser,
  type WhatsAppDataProvider,
} from "../lib/whatsapp/tools/registry.ts";
import {
  readVertexGeminiConfigFromEnv,
  VertexGeminiAgentAdapter,
} from "../lib/whatsapp/vertexGeminiAdapter.ts";
import { hashWaId } from "../lib/whatsapp/webhook.ts";

const NOW_MS = Date.parse("2026-12-30T10:00:00.000Z");
const TEST_PEPPER = "pass62-pepper";
const PM_PHONE = "919999996201";

const pmUser: WaBindingRecord = {
  waIdHash: hashWaId(PM_PHONE, TEST_PEPPER),
  email: "faridsayyed1010@gmail.com",
  displayName: "Farid Sayyed",
  role: "PM",
  states: ["GA", "GJ", "JK", "MP", "MH", "MN", "MZ", "UK"],
  canWriteSheets: false,
  boundAt: NOW_MS - 10_000,
  lastAclVerifiedAt: NOW_MS,
  active: true,
};

function makeBundle(sc: string, name: string, screened: number, pending: number): StateExportBundle {
  const m = computeCascadeMetrics([]);
  m.screened = screened;
  m.suspected = pending + 10;
  m.referred = 10;
  m.diagnosedTb = 5;
  m.tbTreatmentInitiated = 4;
  m.pendingFollowUp = pending;
  return {
    stateCode: sc,
    stateName: name,
    metrics: m,
    reconciliation: reconcileCrossSheetRows(sc, {
      nowMs: NOW_MS,
      pcRows: [{ caseId: `${sc}-1`, district: "Gir-Somnath", facility: "District Jail", screeningDate: "2026-12-29", isSuspected: true }],
      spmRows: [],
    }),
    facilities: [
      {
        stateCode: sc,
        district: "Gir-Somnath",
        facility: "District Jail",
        pendingReferral: pending,
        overdue3d: Math.max(0, pending - 1),
        missingDate: 1,
        topRemarkCategory: "Follow-up pending",
      },
    ],
  };
}

function makeDataProvider(overrides?: Partial<WhatsAppDataProvider>): WhatsAppDataProvider {
  return {
    async getNationalCascade() { return computeCascadeMetrics([]); },
    async getAllStatesSummary() { return []; },
    async getStateDetail() { return null; },
    async getPendingBacklog() {
      return { pendingReferralOverdue: 0, pendingResultOverdue: 0, pendingAttOverdue: 0, totalActionablePending: 0 };
    },
    async getMissingVisionFiles() {
      return { totalConducted: 0, totalReady: 0, totalMissingEncounters: 0, totalMissingDcm: 0, totalMissingPdf: 0, partners: [] };
    },
    async listDueCases() { return []; },
    async lookupCaseById() { return null; },
    async applySheetWrite() { throw new Error("unused"); },
    async getStateExportBundle(sc, dateFrom, dateTo) {
      // Simulate date filter excluding 2,799 older/undated rows
      const screened = dateFrom || dateTo ? 1000 : 3799;
      return makeBundle(sc.toUpperCase(), sc.toUpperCase(), screened, 50);
    },
    ...overrides,
  };
}

test("Pass 62.1: Signout logs out for real; role-switch phrases return deterministic re-auth & groundingGuard blocks FAKE_AUTH_CHANGE", async () => {
  const store = new MemoryWhatsAppStore();
  await store.saveBinding(pmUser);
  let llmCalls = 0;

  const deps = {
    store,
    data: makeDataProvider(),
    pepper: TEST_PEPPER,
    writeMode: "dry-run" as const,
    resolveIdentityByEmail: async () => null,
    sendOtpEmail: async () => true,
    conversationalAdapter: {
      async runTurn() {
        llmCalls += 1;
        return {
          status: 200 as const,
          reply: { kind: "text" as const, body: "SHOULD_NOT_BE_CALLED" },
          toolCallsExecuted: [],
          rounds: 1,
          updatedTurns: [],
        };
      },
    },
    nowMs: () => NOW_MS,
  };

  // Role switch phrase -> deterministic zero-LLM reply with Sign Out Now button
  const rSwitch = await handleInboundWhatsAppEvent(
    { kind: "text", from: PM_PHONE, messageId: "p62_sw1", text: "Switch to SPM Maharashtra", timestamp: String(NOW_MS) },
    deps
  );
  assert.equal(rSwitch.status, 200);
  assert.equal(llmCalls, 0);
  assert.equal(rSwitch.reply?.kind, "buttons");
  if (rSwitch.reply?.kind === "buttons") {
    assert.ok(!/access confirmed/i.test(rSwitch.reply.body));
    assert.equal(rSwitch.reply.buttons[0]?.id, "auth:logout");
  }

  // How-to signout & signin back phrase -> deterministic zero-LLM reply
  const rHow = await handleInboundWhatsAppEvent(
    {
      kind: "text",
      from: PM_PHONE,
      messageId: "p62_sw2",
      text: "How can I signout and signin back as SPM Maharashtra?",
      timestamp: String(NOW_MS),
    },
    deps
  );
  assert.equal(rHow.status, 200);
  assert.equal(llmCalls, 0);
  assert.equal(rHow.reply?.kind, "buttons");

  // Direct "Signout" -> real session logout
  const rOut = await handleInboundWhatsAppEvent(
    { kind: "text", from: PM_PHONE, messageId: "p62_out", text: "Signout", timestamp: String(NOW_MS) },
    deps
  );
  assert.equal(rOut.status, 200);
  assert.equal(llmCalls, 0);
  const after = await store.getBinding(pmUser.waIdHash);
  assert.equal(after?.active, false);

  // groundingGuard blocks FAKE_AUTH_CHANGE phrases from any LLM output
  for (const bad of [
    "Maharashtra SPM access confirmed!",
    "There is no formal sign-out here — just ask me as SPM.",
    "I have updated your role to SPM Maharashtra.",
    "Switched to SPM Maharashtra.",
  ]) {
    const chk = verifyGroundedResponse({
      draftText: bad,
      intent: "GREETING_OR_META",
      toolCalls: [],
      toolResults: [],
    });
    assert.equal(chk.passed, false, `Should block fake auth text: ${bad}`);
    assert.equal(chk.reason, "FAKE_AUTH_CHANGE");
  }
});

test("Pass 62.2: 'How can you help me' passes cleanly with full capabilities, static phrases pass guard, maxOutputTokens >= 1024", () => {
  const cls = classifyTurnIntent("How can you help me");
  assert.equal(cls.intent, "SMALL_TALK_OR_SUPPORT");

  const helpText = buildSmallTalkOrSupportText("How can you help me", "PM", pmUser.states);
  assert.ok(helpText.includes("8-state"));
  assert.ok(/reconciliation/i.test(helpText));
  assert.ok(/Excel/i.test(helpText) && /6-slide PPT/i.test(helpText));
  assert.ok(/Finance|meeting bills/i.test(helpText));

  const capCheck = verifyGroundedResponse({
    draftText:
      "I cover all 8 states with 4 tabs or 5-tab Excel workbooks, 6-slide deck exports, and 15 min confirmation windows.",
    intent: "SMALL_TALK_OR_SUPPORT",
    toolCalls: [],
    toolResults: [],
  });
  assert.equal(capCheck.passed, true, `Unexpected block: ${capCheck.reason} ${capCheck.detail}`);

  // Real clinical metric WITHOUT tool must STILL be blocked!
  const leakCheck = verifyGroundedResponse({
    draftText: "There are 42 pending cases in Maharashtra right now.",
    intent: "SMALL_TALK_OR_SUPPORT",
    toolCalls: [],
    toolResults: [],
  });
  assert.equal(leakCheck.passed, false);
  assert.equal(leakCheck.reason, "UNGROUNDED_METRIC_WITHOUT_TOOL");

  const cfg = readVertexGeminiConfigFromEnv({});
  assert.ok(cfg.maxOutputTokens >= 1024, `Expected maxOutputTokens >= 1024, got ${cfg.maxOutputTokens}`);
});

test("Pass 62.3: Identity queries & self-introductions succeed warmly & system prompt carries user identity", async () => {
  const store = new MemoryWhatsAppStore();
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

  const rWho = await handleInboundWhatsAppEvent(
    { kind: "text", from: PM_PHONE, messageId: "p62_id1", text: "What's my name?", timestamp: String(NOW_MS) },
    deps
  );
  assert.equal(rWho.status, 200);
  assert.ok(rWho.reply?.kind === "text");
  if (rWho.reply?.kind === "text") {
    assert.ok(rWho.reply.body.includes("Farid Sayyed"));
    assert.ok(rWho.reply.body.includes("faridsayyed1010@gmail.com"));
    assert.ok(rWho.reply.body.includes("read-only"));
  }

  const rIntro = await handleInboundWhatsAppEvent(
    { kind: "text", from: PM_PHONE, messageId: "p62_id2", text: "My name is Farid Sayyed", timestamp: String(NOW_MS) },
    deps
  );
  assert.equal(rIntro.status, 200);
  assert.ok(rIntro.reply?.kind === "text");
  if (rIntro.reply?.kind === "text") {
    assert.ok(rIntro.reply.body.includes("Farid Sayyed"));
    assert.ok(!/couldn't reach the assistant/i.test(rIntro.reply.body));
  }

  const sysPrompt = buildSystemPrompt(pmUser);
  assert.ok(sysPrompt.includes("Farid Sayyed (faridsayyed1010@gmail.com)"));
  assert.ok(sysPrompt.includes("Role: PM"));
});

test("Pass 62.4: Unconfigured POCS sheet refuses all-zero file; configured sheet hydrates real rows & SUM formulas; facility_distribution adds 5th tab", async () => {
  const store = new MemoryWhatsAppStore();
  let sentCount = 0;

  // Unconfigured / empty P&OCS sheet -> honest refusal, ZERO document sent
  const rEmpty = await executeRegisteredTool(
    "generate_excel_report",
    {
      user: pmUser,
      store,
      data: makeDataProvider({
        getPocsCompilationData: async () => ({
          ok: false,
          code: "POCS_SHEET_UNCONFIGURED_OR_EMPTY",
        }),
      }),
      writeMode: "dry-run",
      sendDocumentToUser: async () => {
        sentCount += 1;
        return { ok: true };
      },
      nowMs: () => NOW_MS,
    },
    { reportType: "pocs_compilation", delivery: "chat" }
  );
  assert.equal(rEmpty.ok, false);
  assert.equal(rEmpty.errorCode, "POCS_SHEET_UNCONFIGURED_OR_EMPTY");
  assert.equal(sentCount, 0);
  assert.equal(rEmpty.skipLlmFollowup, true);
  assert.ok(rEmpty.message.kind === "text" && /didn't send a blank file/i.test(rEmpty.message.body));

  // Configured P&OCS sheet hydration via Sheets v4 API mock
  const fetched = await fetchPocsCompilationDataFromSheet("mock_sheet_id", ["GJ", "MH"], {
    getAccessToken: async () => "fake-token",
    fetchFn: async (url) => {
      const u = String(url);
      if (u.includes("fields=sheets")) {
        return new Response(
          JSON.stringify({ sheets: [{ properties: { title: "Prison" } }, { properties: { title: "OCS" } }] }),
          { status: 200 }
        );
      }
      if (u.includes("Prison")) {
        return new Response(
          JSON.stringify({
            values: [
              ["State", "District", "IPC Reached", "STI Screened"],
              ["Gujarat", "Gir-Somnath", 120, 45],
              ["TOTAL", "", 120, 45],
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ values: [] }), { status: 200 });
    },
  });
  assert.equal(fetched.ok, true);
  if (fetched.ok) {
    assert.equal(fetched.bySetting.Prison?.[0]?.district, "Gir Somnath");
    const compiled = await compileExcelReport({
      reportType: "pocs_compilation",
      scopeStates: ["GJ"],
      bySetting: fetched.bySetting,
      nowMs: NOW_MS,
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(new Uint8Array(compiled.buffer).buffer);
    const prison = wb.getWorksheet("Prison")!;
    const totCell = prison.getCell("C5").value as { formula?: string; result?: number };
    assert.equal(totCell.formula, "SUM(C4:C4)");
    assert.equal(totCell.result, 120);
  }

  // facility_distribution produces clean 4-tab layout with full Facility Distribution tab (zero duplicate tab)
  const distWb = await compileExcelReport({
    reportType: "hhxr_cascade",
    scopeStates: ["MP"],
    view: "facility_distribution",
    states: [makeBundle("MP", "Madhya Pradesh", 500, 30)],
    nowMs: NOW_MS,
  });
  assert.deepEqual(distWb.sheets, [
    "Executive Summary",
    "State Cascade",
    "Facility Distribution",
    "PC vs SPM Gaps",
  ]);
});

test("Pass 62.5: No raw MAILER_NOT_CONFIGURED copy + Send in Chat button + no duplicate post-doc LLM bubble + date-filter footnote", async () => {
  const store = new MemoryWhatsAppStore();
  await store.saveBinding(pmUser);
  const emailStore = new MemoryStagedEmailStore();
  const data = makeDataProvider();

  // Stage email report -> confirm when mailer unconfigured -> friendly copy + Send in Chat button
  await emailStore.save({
    token: "tok_mail_62",
    waIdHash: pmUser.waIdHash,
    actorEmail: pmUser.email,
    role: pmUser.role,
    artifactKind: "excel",
    reportType: "hhxr_cascade",
    scopeStates: ["MP"],
    dateFrom: "2026-01-01",
    dateTo: "2026-12-31",
    toEmail: "pm@allianceindia.org",
    ccEmails: [],
    subject: "Test",
    filename: "test.xlsx",
    createdAt: NOW_MS,
    expiresAt: NOW_MS + 60_000,
    consumed: false,
  });

  const rConfirm = await handleInboundWhatsAppEvent(
    {
      kind: "interactive",
      from: PM_PHONE,
      messageId: "p62_mc1",
      interactiveType: "button_reply",
      actionId: "email_confirm:tok_mail_62",
      actionTitle: "Confirm & Send",
      timestamp: String(NOW_MS),
    },
    {
      store,
      data,
      pepper: TEST_PEPPER,
      writeMode: "dry-run",
      resolveIdentityByEmail: async () => null,
      sendOtpEmail: async () => true,
      stagedEmailStore: emailStore,
      mailerDeps: { env: {}, logFn: () => undefined },
      nowMs: () => NOW_MS,
    }
  );
  assert.equal(rConfirm.status, 200);
  assert.equal(rConfirm.reply?.kind, "buttons");
  if (rConfirm.reply?.kind === "buttons") {
    assert.ok(!rConfirm.reply.body.includes("MAILER_NOT_CONFIGURED"));
    assert.equal(rConfirm.reply.buttons[0]?.id, "export_chat:tok_mail_62");
  }

  // Date-filter footnote & skipLlmFollowup via VertexGeminiAgentAdapter (single round, no duplicate prose!)
  let vertexCalls = 0;
  const adapter = new VertexGeminiAgentAdapter({
    project: "test-proj",
    location: "global",
    model: "gemini-3.1-flash-lite",
    timeoutMs: 5000,
    maxRounds: 3,
    temperature: 0.2,
    maxOutputTokens: 1200,
    getAccessToken: async () => "fake-token",
    fetchFn: async () => {
      vertexCalls += 1;
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                role: "model",
                parts: [
                  {
                    functionCall: {
                      name: "generate_excel_report",
                      args: {
                        reportType: "hhxr_cascade",
                        stateCode: "MP",
                        dateFrom: "2026-01-01",
                        dateTo: "2026-12-31",
                        delivery: "chat",
                      },
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    },
  });

  const turn = await adapter.runTurn({
    user: pmUser,
    userText: "Send me MP Excel for Jan to Dec 2026",
    history: [],
    allowedTools: getLlmToolsForUser(pmUser),
    toolCtx: {
      user: pmUser,
      store,
      data,
      writeMode: "dry-run",
      sendDocumentToUser: async () => ({ ok: true }),
      nowMs: () => NOW_MS,
    },
    nowMs: NOW_MS,
  });

  assert.equal(vertexCalls, 1, "Must short-circuit after chat document send with zero 2nd LLM summary round");
  assert.equal(turn.reply.kind, "text");
  if (turn.reply.kind === "text") {
    assert.ok(turn.reply.body.includes("2,799 older/undated rows"), `Expected date caveat, got: ${turn.reply.body}`);
  }
});
