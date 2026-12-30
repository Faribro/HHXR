import assert from "node:assert/strict";
import test from "node:test";
import { verifyGroundedResponse } from "../lib/whatsapp/groundingGuard.ts";
import {
  classifyTurnIntent,
  GREETING_FRESH_GAP_MS,
} from "../lib/whatsapp/intentGateway.ts";
import { OpenAICompatibleAgentAdapter } from "../lib/whatsapp/llmAgentAdapter.ts";
import { handleInboundWhatsAppEvent } from "../lib/whatsapp/router.ts";
import {
  MemoryWhatsAppStore,
  type WaBindingRecord,
} from "../lib/whatsapp/store.ts";
import {
  getLlmToolsForUser,
  type WhatsAppDataProvider,
} from "../lib/whatsapp/tools/registry.ts";
import { hashWaId } from "../lib/whatsapp/webhook.ts";
import { VertexGeminiAgentAdapter } from "../lib/whatsapp/vertexGeminiAdapter.ts";

// 2026-12-30T04:30:00Z = 2026-12-30T10:00:00+05:30 (IST morning)
const MORNING_IST_MS = Date.parse("2026-12-30T04:30:00.000Z");

const TEST_PEPPER = "test-pepper";
const PM_PHONE = "919999999901";
const SPM_PHONE = "919999999902";

const pmUser: WaBindingRecord = {
  waIdHash: hashWaId(PM_PHONE, TEST_PEPPER),
  email: "soubhagyachakrabarty@gmail.com",
  displayName: "Soubhagya",
  role: "PM",
  states: ["GA", "GJ", "JK", "MP", "MH", "MN", "MZ", "UK"],
  canWriteSheets: false,
  boundAt: MORNING_IST_MS - 86_400_000,
  lastAclVerifiedAt: MORNING_IST_MS,
  active: true,
};

const mpSpmUser: WaBindingRecord = {
  waIdHash: hashWaId(SPM_PHONE, TEST_PEPPER),
  email: "spm.mp@example.org",
  displayName: "MP SPM",
  role: "SPM",
  states: ["MP"],
  canWriteSheets: true,
  boundAt: MORNING_IST_MS - 86_400_000,
  lastAclVerifiedAt: MORNING_IST_MS,
  active: true,
};

function makeEmptyMetrics(): import("../lib/metrics/cascadeMetrics.ts").CanonicalCascadeMetrics {
  return {
    screened: 1200,
    readyInDrive: 1200,
    readyPct: 100,
    suspected: 80,
    suspectedPct: 6.7,
    referred: 40,
    referredPct: 50,
    pendingReferral: 20,
    diagnosedTb: 12,
    diagnosedHiv: 2,
    tbHivCoinfected: 1,
    tbOnly: 11,
    hivOnly: 1,
    diagnosedTotal: 13,
    diagnosedPct: 32.5,
    tbTreatmentInitiated: 10,
    tbLinkagePct: 83.3,
    tbPending: 2,
    artInitiated: 2,
    artLinkagePct: 100,
    artPending: 0,
    linkedPatients: 11,
    linkedPct: 84.6,
    pendingFollowUp: 28,
    pendingPct: 35,
    completed: 52,
    avgLinkageDays: 4.2,
  };
}

function makeMockData(): WhatsAppDataProvider {
  const m = makeEmptyMetrics();
  return {
    async getNationalCascade() {
      return m;
    },
    async getAllStatesSummary() {
      return [
        {
          stateCode: "MP",
          stateName: "Madhya Pradesh",
          metrics: m,
          topFacilities: [{ facility: "Bhopal Central Jail", pending: 28 }],
        },
      ];
    },
    async getStateDetail(code) {
      if (code !== "MP") return null;
      return {
        stateCode: "MP",
        stateName: "Madhya Pradesh",
        metrics: m,
        topFacilities: [{ facility: "Bhopal Central Jail", pending: 28 }],
      };
    },
    async getPendingBacklog() {
      return {
        pendingReferralOverdue: 12,
        pendingResultOverdue: 4,
        pendingAttOverdue: 1,
        totalActionablePending: 28,
        totalPendingReferral: 20,
        totalPendingResult: 6,
        totalPendingAtt: 2,
        missingDateReferral: 8,
        missingDateResult: 2,
        missingDateAtt: 1,
        totalMissingDates: 11,
      };
    },
    async getMissingVisionFiles() {
      return {
        totalConducted: 100,
        totalReady: 80,
        totalMissingEncounters: 20,
        totalMissingDcm: 12,
        totalMissingPdf: 8,
        partners: [],
      };
    },
    async listDueCases() {
      return [];
    },
    async lookupCaseById() {
      return null;
    },
    async applySheetWrite() {
      throw new Error("Should not write in Pass 56 UX tests");
    },
  };
}

test("Pass 56.1: Exact screenshot replay ('Hi there, good morning') returns warm IST greeting + 3 starter buttons on fresh session, 0 buttons on follow-up DATA_QUERY", async () => {
  const classified = classifyTurnIntent("Hi there, good morning");
  assert.equal(classified.intent, "PURE_GREETING");

  const store = new MemoryWhatsAppStore();
  await store.saveBinding(pmUser);
  let llmCalls = 0;

  const adapter = new VertexGeminiAgentAdapter({
    project: "medical-migration",
    location: "global",
    model: "gemini-3.1-flash-lite",
    timeoutMs: 5000,
    maxRounds: 3,
    temperature: 0.2,
    maxOutputTokens: 300,
    getAccessToken: async () => "mock-tok",
    fetchFn: async () => {
      llmCalls += 1;
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                role: "model",
                parts: [
                  {
                    text: "MP has 28 total pending follow-ups, concentrated at Bhopal Central Jail (28 pending).",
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

  // Turn 1: fresh session PM greeting
  const res1 = await handleInboundWhatsAppEvent(
    {
      kind: "text",
      messageId: "wamid.p56.1",
      from: "919999999901",
      timestamp: String(Math.floor(MORNING_IST_MS / 1000)),
      text: "Hi there, good morning",
    },
    {
      store,
      data: makeMockData(),
      pepper: "test-pepper",
      writeMode: "dry-run",
      resolveIdentityByEmail: async () => null,
      sendOtpEmail: async () => true,
      conversationalAdapter: adapter,
      nowMs: () => MORNING_IST_MS,
    }
  );

  assert.equal(res1.status, 200);
  assert.equal(llmCalls, 0);
  assert.equal(res1.reply?.kind, "buttons");
  if (res1.reply?.kind === "buttons") {
    assert.match(res1.reply.body, /^Good morning!/i);
    assert.doesNotMatch(res1.reply.body, /namaste/i);
    assert.doesNotMatch(res1.reply.body, /1,240|412|\*/);
    assert.deepEqual(
      res1.reply.buttons.map((b) => b.title),
      ["8-State Rank", "Pending Backlog", "Missing Files"]
    );
  }

  // Turn 2: mid-conversation greeting (<4h gap) -> brief warm text, 0 buttons
  const res2 = await handleInboundWhatsAppEvent(
    {
      kind: "text",
      messageId: "wamid.p56.2",
      from: "919999999901",
      timestamp: String(Math.floor((MORNING_IST_MS + 60_000) / 1000)),
      text: "hey",
    },
    {
      store,
      data: makeMockData(),
      pepper: "test-pepper",
      writeMode: "dry-run",
      resolveIdentityByEmail: async () => null,
      sendOtpEmail: async () => true,
      conversationalAdapter: adapter,
      nowMs: () => MORNING_IST_MS + 60_000,
    }
  );
  assert.equal(res2.reply?.kind, "text");
  assert.equal(llmCalls, 0);

  // Turn 3: SPM fresh greeting -> role-aware 3 starter buttons (all <=20 chars, no PM-only button)
  const spmNow = MORNING_IST_MS + GREETING_FRESH_GAP_MS + 10_000;
  const spmStore = new MemoryWhatsAppStore();
  await spmStore.saveBinding({ ...mpSpmUser, lastAclVerifiedAt: spmNow });
  const resSpm = await handleInboundWhatsAppEvent(
    {
      kind: "text",
      messageId: "wamid.p56.spm",
      from: SPM_PHONE,
      timestamp: String(Math.floor(spmNow / 1000)),
      text: "hello fraddy",
    },
    {
      store: spmStore,
      data: makeMockData(),
      pepper: TEST_PEPPER,
      writeMode: "dry-run",
      resolveIdentityByEmail: async () => null,
      sendOtpEmail: async () => true,
      conversationalAdapter: adapter,
      nowMs: () => spmNow,
    }
  );
  assert.equal(resSpm.reply?.kind, "buttons");
  if (resSpm.reply?.kind === "buttons") {
    assert.deepEqual(
      resSpm.reply.buttons.map((b) => b.title),
      ["Update Cases", "MP Summary", "Pending Backlog"]
    );
    for (const b of resSpm.reply.buttons) assert.ok(b.title.length <= 20);
  }

  // Turn 4: follow-up DATA_QUERY returns 0 buttons (clean text only)
  const dataAdapter = new VertexGeminiAgentAdapter({
    project: "medical-migration",
    location: "global",
    model: "gemini-3.1-flash-lite",
    timeoutMs: 5000,
    maxRounds: 3,
    temperature: 0.2,
    maxOutputTokens: 300,
    getAccessToken: async () => "mock-tok",
    fetchFn: (() => {
      let step = 0;
      return async () => {
        step += 1;
        if (step === 1) {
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
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  role: "model",
                  parts: [
                    {
                      text: "MP currently has 28 pending follow-ups, all at Bhopal Central Jail.",
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        );
      };
    })(),
  });

  const resData = await dataAdapter.runTurn({
    user: pmUser,
    userText: "How is MP doing on pending?",
    history: [],
    allowedTools: getLlmToolsForUser(pmUser),
    toolCtx: {
      user: pmUser,
      store,
      data: makeMockData(),
      writeMode: "dry-run",
      nowMs: () => MORNING_IST_MS + 120_000,
    },
    nowMs: MORNING_IST_MS + 120_000,
  });
  assert.equal(resData.status, 200);
  assert.equal(resData.reply.kind, "text");
});

test("Pass 56.2: Universal zero-tool hallucination blocker catches fake counts on GREETING_OR_META & SMALL_TALK_OR_SUPPORT without saving to memory", async () => {
  const hallucination =
    "Namaste. The national cascade shows 1,240 total pending follow-ups and 412 confirmed overdue.";

  const r1 = verifyGroundedResponse({
    draftText: hallucination,
    intent: "GREETING_OR_META",
    toolCalls: [],
    toolResults: [],
  });
  assert.equal(r1.passed, false);
  assert.equal(r1.reason, "UNGROUNDED_METRIC_WITHOUT_TOOL");

  const r2 = verifyGroundedResponse({
    draftText: "Doing great! We currently have 35 missing DICOM files.",
    intent: "SMALL_TALK_OR_SUPPORT",
    toolCalls: [],
    toolResults: [],
  });
  assert.equal(r2.passed, false);
  assert.equal(r2.reason, "UNGROUNDED_METRIC_WITHOUT_TOOL");

  // Static policy constants remain allowed with zero tools
  const rPolicy = verifyGroundedResponse({
    draftText: "SAMADHAAN HHXR covers 8 active states with 3 days referral follow-up and 7 days test SLA.",
    intent: "SMALL_TALK_OR_SUPPORT",
    toolCalls: [],
    toolResults: [],
  });
  assert.equal(rPolicy.passed, true);

  // Verify Vertex adapter blocks and refuses to persist hallucinated draft
  const store = new MemoryWhatsAppStore();
  await store.saveBinding(pmUser);
  const vtx = new VertexGeminiAgentAdapter({
    project: "medical-migration",
    location: "global",
    model: "gemini-3.1-flash-lite",
    timeoutMs: 5000,
    maxRounds: 3,
    temperature: 0.2,
    maxOutputTokens: 300,
    getAccessToken: async () => "mock-tok",
    fetchFn: async () =>
      new Response(
        JSON.stringify({
          candidates: [
            { content: { role: "model", parts: [{ text: hallucination }] } },
          ],
        }),
        { status: 200 }
      ),
  });

  const outVtx = await vtx.runTurn({
    user: pmUser,
    userText: "just checking in today",
    history: [],
    allowedTools: getLlmToolsForUser(pmUser),
    toolCtx: { user: pmUser, store, data: makeMockData(), writeMode: "dry-run", nowMs: () => MORNING_IST_MS },
    nowMs: MORNING_IST_MS,
  });
  assert.equal(outVtx.usedFallback, true);
  assert.equal(outVtx.reply.kind, "text");
  if (outVtx.reply.kind === "text") {
    assert.doesNotMatch(outVtx.reply.body, /1,240|412/);
  }
  assert.equal(await store.getConversation(pmUser.waIdHash, MORNING_IST_MS), null);

  // Verify OpenAI-compatible fallback blocks identically
  const oai = new OpenAICompatibleAgentAdapter({
    baseUrl: "https://mock-qwen.local",
    model: "qwen3-4b-hhxr",
    authMode: "none",
    timeoutMs: 5000,
    maxRounds: 3,
    temperature: 0.2,
    maxTokens: 300,
    fetchFn: async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { role: "assistant", content: hallucination } }],
        }),
        { status: 200 }
      ),
  });
  const outOai = await oai.runTurn({
    user: pmUser,
    userText: "just checking in today",
    history: [],
    allowedTools: getLlmToolsForUser(pmUser),
    toolCtx: { user: pmUser, store, data: makeMockData(), writeMode: "dry-run", nowMs: () => MORNING_IST_MS },
    nowMs: MORNING_IST_MS,
  });
  assert.equal(outOai.usedFallback, true);
  assert.equal(outOai.reply.kind, "text");
  assert.equal(await store.getConversation(pmUser.waIdHash, MORNING_IST_MS), null);
});

test("Pass 56.3: Small talk & support turns return concise human replies with zero fabricated metrics and zero asterisks", async () => {
  const store = new MemoryWhatsAppStore();
  await store.saveBinding(pmUser);

  for (const [idx, prompt] of ["thanks", "what can you do?", "how are you?"].entries()) {
    assert.equal(classifyTurnIntent(prompt).intent, "SMALL_TALK_OR_SUPPORT");
    const res = await handleInboundWhatsAppEvent(
      {
        kind: "text",
        messageId: `wamid.p56.st.${idx}`,
        from: "919999999901",
        timestamp: String(Math.floor((MORNING_IST_MS + idx * 1000) / 1000)),
        text: prompt,
      },
      {
        store,
        data: makeMockData(),
        pepper: "test-pepper",
        writeMode: "dry-run",
        resolveIdentityByEmail: async () => null,
        sendOtpEmail: async () => true,
        nowMs: () => MORNING_IST_MS + idx * 1000,
      }
    );
    assert.equal(res.status, 200);
    assert.equal(res.reply?.kind, "text");
    if (res.reply?.kind === "text") {
      assert.doesNotMatch(res.reply.body, /\*/);
      assert.doesNotMatch(res.reply.body, /\d{2,}/);
      assert.doesNotMatch(res.reply.body, /namaste/i);
    }
  }
});
