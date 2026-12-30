import assert from "node:assert/strict";
import test from "node:test";
import { emptyCascadeMetrics } from "../lib/metrics/cascadeMetrics.ts";
import { verifyGroundedResponse } from "../lib/whatsapp/groundingGuard.ts";
import { classifyTurnIntent } from "../lib/whatsapp/intentGateway.ts";
import { OpenAICompatibleAgentAdapter } from "../lib/whatsapp/llmAgentAdapter.ts";
import { handleInboundWhatsAppEvent, type RouterDeps } from "../lib/whatsapp/router.ts";
import {
  CONVERSATION_SCHEMA_VERSION,
  CONVERSATION_TTL_MS,
  MemoryWhatsAppStore,
  type WaBindingRecord,
} from "../lib/whatsapp/store.ts";
import type { WhatsAppDataProvider } from "../lib/whatsapp/tools/registry.ts";
import { VertexGeminiAgentAdapter } from "../lib/whatsapp/vertexGeminiAdapter.ts";
import { hashWaId } from "../lib/whatsapp/webhook.ts";

const PEPPER = "pass53_eval_pepper";
const NOW = Date.parse("2026-12-30T05:30:00.000Z");

function makeEvalDataProvider(): WhatsAppDataProvider {
  return {
    async getNationalCascade() {
      return { ...emptyCascadeMetrics(), screened: 125751, suspected: 6918, pendingFollowUp: 6832 };
    },
    async getAllStatesSummary() {
      return [
        { stateCode: "MN", stateName: "Manipur", metrics: { ...emptyCascadeMetrics(), screened: 1850, pendingFollowUp: 77 }, topFacilities: [] },
        { stateCode: "MZ", stateName: "Mizoram", metrics: { ...emptyCascadeMetrics(), screened: 4200, pendingFollowUp: 977 }, topFacilities: [] },
      ];
    },
    async getStateDetail(stateCode) {
      const upper = stateCode.toUpperCase();
      if (upper === "MN") {
        return {
          stateCode: "MN",
          stateName: "Manipur",
          metrics: { ...emptyCascadeMetrics(), screened: 1850, suspected: 77, pendingFollowUp: 77 },
          topFacilities: [
            { facility: "Relief Camp", pending: 57 },
            { facility: "DDRC/DDAC/Pvt. DAC", pending: 20 },
          ],
        };
      }
      if (upper === "MZ") {
        return {
          stateCode: "MZ",
          stateName: "Mizoram",
          metrics: { ...emptyCascadeMetrics(), screened: 4200, suspected: 977, pendingFollowUp: 977 },
          topFacilities: [
            { facility: "Aizawl Central Jail", pending: 747 },
            { facility: "Lunglei District Jail", pending: 148 },
          ],
        };
      }
      return null;
    },
    async getPendingBacklog() {
      return { pendingReferralOverdue: 1054, pendingResultOverdue: 0, pendingAttOverdue: 0, totalActionablePending: 1054 };
    },
    async getMissingVisionFiles() {
      return { totalConducted: 0, totalReady: 0, totalMissingEncounters: 0, totalMissingDcm: 0, totalMissingPdf: 0, partners: [] };
    },
    async listDueCases() {
      return [];
    },
    async lookupCaseById() {
      return null;
    },
    async applySheetWrite() {},
  };
}

async function seedPm(store: MemoryWhatsAppStore, phone: string): Promise<WaBindingRecord> {
  const rec: WaBindingRecord = {
    waIdHash: hashWaId(phone, PEPPER),
    email: "pm@allianceindia.org",
    displayName: "PM",
    role: "PM",
    states: ["*"],
    canWriteSheets: false,
    boundAt: NOW,
    lastAclVerifiedAt: NOW,
    active: true,
  };
  await store.saveBinding(rec);
  return rec;
}

function makeDeps(store: MemoryWhatsAppStore, extra?: Partial<RouterDeps>): RouterDeps {
  return {
    store,
    data: makeEvalDataProvider(),
    pepper: PEPPER,
    writeMode: "dry-run",
    resolveIdentityByEmail: async () => null,
    sendOtpEmail: async () => true,
    nowMs: () => NOW,
    ...extra,
  };
}

test("Pass 53 Eval 1: Exact screenshot replay (West Bengal zero-LLM + Manipur/Mizoram forced ANY & anti-hallucination)", async () => {
  const store = new MemoryWhatsAppStore();
  const phone = "919800000001";
  const pm = await seedPm(store, phone);

  // Ensure "follow up" does NOT false-positive as UP inactive state
  assert.equal(classifyTurnIntent("check pending follow up counts").intent, "DATA_QUERY");
  assert.equal(classifyTurnIntent("We aren't conducting screening in west bengal").intent, "INACTIVE_STATE");

  let llmHitCount = 0;
  let round = 0;
  const capturedBodies: Array<Record<string, unknown>> = [];

  const hallucinatingVertex = new VertexGeminiAgentAdapter({
    project: "medical-migration",
    location: "global",
    model: "gemini-3.1-flash-lite",
    timeoutMs: 5000,
    maxRounds: 3,
    temperature: 0.3,
    maxOutputTokens: 500,
    getAccessToken: async () => "mock-tok",
    fetchFn: async (_url, init) => {
      llmHitCount += 1;
      const body = JSON.parse(String(init?.body || "{}"));
      capturedBodies.push(body);
      round += 1;
      if (round === 1) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  role: "model",
                  parts: [
                    { functionCall: { id: "mn1", name: "get_state_detail", args: { stateCode: "MN" } } },
                    { functionCall: { id: "mz1", name: "get_state_detail", args: { stateCode: "MZ" } } },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      // Broken LLM tries to hallucinate counts (82, 22, 66) and fake facility code (MN-IMP-01)
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                role: "model",
                parts: [{ text: "Manipur: 82 pending, MN-IMP-01 (22). Mizoram: 66 pending." }],
              },
            },
          ],
        }),
        { status: 200 }
      );
    },
  });

  const deps = makeDeps(store, { conversationalAdapter: hallucinatingVertex });

  // A) West Bengal correction -> handled deterministically with ZERO LLM call
  const wbRes = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "ev-wb", from: phone, text: "We aren't conducting screening in west bengal", timestamp: "1" },
    deps
  );
  assert.equal(wbRes.status, 200);
  assert.equal(llmHitCount, 0);
  const wbText = wbRes.reply?.kind === "text" ? wbRes.reply.body : "";
  assert.match(wbText, /does not run screening in West Bengal/i);
  assert.match(wbText, /8 active states/);
  assert.ok(!/flagged|7 active states/i.test(wbText));

  // B) Manipur & Mizoram follow-up -> Round 1 forces mode="ANY" & thinkingLevel="LOW"
  const mmRes = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "ev-mm", from: phone, text: "How about manipur and mizoram", timestamp: "2" },
    deps
  );
  assert.equal(mmRes.status, 200);
  const tc1 = capturedBodies[0]?.toolConfig as { functionCallingConfig?: { mode?: string } };
  const gc1 = capturedBodies[0]?.generationConfig as { thinkingConfig?: { thinkingLevel?: string } };
  assert.equal(tc1?.functionCallingConfig?.mode, "ANY");
  assert.equal(gc1?.thinkingConfig?.thinkingLevel, "LOW");

  // Hallucinated prose BLOCKED -> exact verified deterministic Sheets summary emitted instead!
  const out = mmRes.reply?.kind === "text" ? mmRes.reply.body : "";
  assert.ok(!out.includes("MN-IMP-01"));
  assert.ok(!out.includes("82"));
  assert.ok(!out.includes("66"));
  assert.match(out, /77/);
  assert.match(out, /977/);
  assert.match(out, /Relief Camp/);
  assert.match(out, /Aizawl Central Jail/);

  // Blocked hallucinated reply was NOT persisted to wa_conversations
  assert.equal(await store.getConversation(pm.waIdHash, NOW), null);
});

test("Pass 53 Eval 2: Fake mutation claims & fabricated codes blocked; OpenAI fallback forces tool_choice=required", async () => {
  const flagRes = verifyGroundedResponse({
    draftText: "I have flagged West Bengal as inactive and excluded it from future updates.",
    intent: "GREETING_OR_META",
    toolCalls: [],
    toolResults: [],
    writeCommitted: false,
  });
  assert.equal(flagRes.passed, false);
  assert.equal(flagRes.reason, "FAKE_MUTATION_CLAIM");

  const editRes = verifyGroundedResponse({
    draftText: "I have updated MP-101 in Google Sheets.",
    intent: "WRITE_REQUEST",
    toolCalls: [],
    toolResults: [],
    writeCommitted: false,
  });
  assert.equal(editRes.passed, false);
  assert.equal(editRes.reason, "FAKE_MUTATION_CLAIM");

  const codeRes = verifyGroundedResponse({
    draftText: "Top backlog is WB-KOL-04 with 12 cases.",
    intent: "DATA_QUERY",
    toolCalls: ["get_state_detail"],
    toolResults: [{ name: "get_state_detail", ok: true, status: 200, summary: "Maharashtra pending: 1262" }],
  });
  assert.equal(codeRes.passed, false);
  assert.equal(codeRes.reason, "FABRICATED_FACILITY_CODE");

  // OpenAICompatibleAgentAdapter forces tool_choice="required" on Round 1 of DATA_QUERY
  const store = new MemoryWhatsAppStore();
  const phone = "919800000002";
  await seedPm(store, phone);
  let seenToolChoice = "";
  let step = 0;
  const oai = new OpenAICompatibleAgentAdapter({
    baseUrl: "http://127.0.0.1:8080",
    model: "qwen3-4b-hhxr",
    authMode: "none",
    timeoutMs: 3000,
    maxRounds: 3,
    temperature: 0.3,
    maxTokens: 400,
    fetchFn: async (_url, init) => {
      const body = JSON.parse(String(init?.body || "{}"));
      step += 1;
      if (step === 1) {
        seenToolChoice = body.tool_choice;
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: "assistant",
                  content: null,
                  tool_calls: [{ id: "c1", type: "function", function: { name: "get_state_detail", arguments: '{"stateCode":"MN"}' } }],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { role: "assistant", content: "Manipur has 77 pending cases (Relief Camp: 57, DDRC/DDAC/Pvt. DAC: 20)." } }],
        }),
        { status: 200 }
      );
    },
  });
  const oaiRes = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "oai-mn", from: phone, text: "Check Manipur pending", timestamp: "1" },
    makeDeps(store, { conversationalAdapter: oai })
  );
  assert.equal(seenToolChoice, "required");
  assert.equal(oaiRes.status, 200);
  assert.match(oaiRes.reply?.kind === "text" ? oaiRes.reply.body : "", /77/);
});

test("Pass 53 Eval 3: Numeric sum tolerance passes (77 + 977 = 1,054) while wrong counts fail", () => {
  const toolResults = [
    { name: "get_state_detail", ok: true, status: 200, summary: "Manipur (MN) pending: 77. Relief Camp: 57." },
    { name: "get_state_detail", ok: true, status: 200, summary: "Mizoram (MZ) pending: 977. Aizawl Central Jail: 747." },
  ];

  const validSum = verifyGroundedResponse({
    draftText: "Manipur and Mizoram have 1,054 pending cases combined (77 in Manipur, 977 in Mizoram).",
    intent: "DATA_QUERY",
    toolCalls: ["get_state_detail", "get_state_detail"],
    toolResults,
  });
  assert.equal(validSum.passed, true);

  const badCount = verifyGroundedResponse({
    draftText: "Manipur and Mizoram have 1,299 pending cases combined.",
    intent: "DATA_QUERY",
    toolCalls: ["get_state_detail", "get_state_detail"],
    toolResults,
  });
  assert.equal(badCount.passed, false);
  assert.equal(badCount.reason, "UNGROUNDED_NUMBER");
});

test("Pass 53 Eval 4: Memory de-contamination ignores stale pre-v2 conversations", async () => {
  const store = new MemoryWhatsAppStore();
  const waIdHash = hashWaId("919800000003", PEPPER);

  // Inject legacy schema v1 (no memorySchemaVersion) contaminated with West Bengal hallucination
  await (store as unknown as { conversations: Map<string, unknown> }).conversations.set(waIdHash, {
    waIdHash,
    turns: [{ role: "assistant", content: "West Bengal WB-KOL-04 has 99 cases", timestamp: NOW }],
    updatedAt: NOW,
    expiresAt: NOW + CONVERSATION_TTL_MS,
  });

  // Automatically ignored on read!
  assert.equal(await store.getConversation(waIdHash, NOW), null);

  // Saving new verified conversation tags schema v2 and reads cleanly
  await store.saveConversation({
    waIdHash,
    memorySchemaVersion: CONVERSATION_SCHEMA_VERSION,
    turns: [{ role: "user", content: "Manipur pending", timestamp: NOW, statesReferenced: ["MN"] }],
    updatedAt: NOW,
    expiresAt: NOW + CONVERSATION_TTL_MS,
  });
  const loaded = await store.getConversation(waIdHash, NOW);
  assert.equal(loaded?.memorySchemaVersion, 2);
  assert.equal(loaded?.turns.length, 1);
});
