import assert from "node:assert/strict";
import test from "node:test";
import { emptyCascadeMetrics } from "../lib/metrics/cascadeMetrics.ts";
import {
  downloadWhatsAppMedia,
  MAX_AUDIO_BYTES,
  META_LIMITS,
  normalizeMediaMimeType,
  sendTypingIndicator,
} from "../lib/whatsapp/client.ts";
import { OpenAICompatibleAgentAdapter } from "../lib/whatsapp/llmAgentAdapter.ts";
import { WA_READ_CACHE_TTL_MS, wrapWithReadCache } from "../lib/whatsapp/readCache.ts";
import {
  executeConversationalTurnForBoundUser,
  handleInboundWhatsAppEvent,
  type RouterDeps,
} from "../lib/whatsapp/router.ts";
import { attachSmartFollowUpChips } from "../lib/whatsapp/smartChips.ts";
import { MemoryWhatsAppStore, type WaBindingRecord } from "../lib/whatsapp/store.ts";
import {
  getLlmToolsForUser,
  type CaseSnapshot,
  type WhatsAppDataProvider,
} from "../lib/whatsapp/tools/registry.ts";
import {
  buildVertexGeminiEndpoint,
  VertexGeminiAgentAdapter,
} from "../lib/whatsapp/vertexGeminiAdapter.ts";
import { extractInboundEvents, hashWaId } from "../lib/whatsapp/webhook.ts";

const PEPPER = "pass52b_offline_test_pepper";
const NOW = Date.parse("2026-12-29T10:30:00.000Z");

function makeDataProvider(counters?: { national: number; invalidations: number }): WhatsAppDataProvider {
  return {
    async getNationalCascade() {
      if (counters) counters.national += 1;
      return {
        ...emptyCascadeMetrics(),
        screened: 125751,
        suspected: 6918,
        referred: 87,
        pendingFollowUp: 6832,
      };
    },
    async getAllStatesSummary() {
      return [
        { stateCode: "MP", stateName: "Madhya Pradesh", metrics: { ...emptyCascadeMetrics(), screened: 60518, pendingFollowUp: 3123 }, topFacilities: [] },
        { stateCode: "MH", stateName: "Maharashtra", metrics: { ...emptyCascadeMetrics(), screened: 22100, pendingFollowUp: 1262 }, topFacilities: [] },
      ];
    },
    async getStateDetail(stateCode) {
      const upper = stateCode.toUpperCase();
      if (upper === "MP") {
        return { stateCode: "MP", stateName: "Madhya Pradesh", metrics: { ...emptyCascadeMetrics(), screened: 60518, pendingFollowUp: 3123 }, topFacilities: [] };
      }
      if (upper === "MH") {
        return { stateCode: "MH", stateName: "Maharashtra", metrics: { ...emptyCascadeMetrics(), screened: 22100, pendingFollowUp: 1262 }, topFacilities: [] };
      }
      return null;
    },
    async getPendingBacklog() {
      return { pendingReferralOverdue: 1262, pendingResultOverdue: 0, pendingAttOverdue: 0, totalActionablePending: 1262 };
    },
    async getMissingVisionFiles() {
      return {
        totalConducted: 125751,
        totalReady: 102724,
        totalMissingEncounters: 23027,
        totalMissingDcm: 12000,
        totalMissingPdf: 18500,
        partners: [{ name: "AKROSS", missingEncounters: 18000, missingDcm: 9500, missingPdf: 14000 }],
      };
    },
    async listDueCases() {
      return [{ caseId: "AI-MH-PU-CJ-00104", facility: "Pune CJ", daysOverdue: 9 }];
    },
    async lookupCaseById(stateCode, caseId): Promise<CaseSnapshot | null> {
      if (stateCode.toUpperCase() === "MH" && caseId.includes("00104")) {
        return {
          stateCode: "MH",
          sheetId: "sheet-mh",
          tabName: "Linelist",
          rowNumber: 12,
          caseId: "AI-MH-PU-CJ-00104",
          facility: "Pune Central Jail",
          screeningDate: "2026-12-20",
          daysSinceLastEvent: 9,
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
      }
      return null;
    },
    async applySheetWrite() {
      // No-op in offline tests
    },
    async invalidateStateCache() {
      if (counters) counters.invalidations += 1;
    },
  };
}

async function seedBinding(
  store: MemoryWhatsAppStore,
  phone: string,
  overrides: Partial<WaBindingRecord>
): Promise<WaBindingRecord> {
  const rec: WaBindingRecord = {
    waIdHash: hashWaId(phone, PEPPER),
    email: overrides.email || "user@allianceindia.org",
    displayName: overrides.displayName || "Test User",
    role: overrides.role || "PM",
    states: overrides.states || ["*"],
    canWriteSheets: overrides.canWriteSheets ?? false,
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
    data: makeDataProvider(),
    pepper: PEPPER,
    writeMode: "dry-run",
    resolveIdentityByEmail: async () => null,
    sendOtpEmail: async () => true,
    nowMs: () => NOW,
    ...extra,
  };
}

test("Pass 52B: Vertex global vs regional URL, thinkingLevel, thoughtSignature echo & smart chips", async () => {
  assert.equal(
    buildVertexGeminiEndpoint("medical-migration", "global", "gemini-3.1-flash-lite"),
    "https://aiplatform.googleapis.com/v1/projects/medical-migration/locations/global/publishers/google/models/gemini-3.1-flash-lite:generateContent"
  );
  assert.equal(
    buildVertexGeminiEndpoint("medical-migration", "asia-south1", "gemini-3.1-flash-lite"),
    "https://asia-south1-aiplatform.googleapis.com/v1/projects/medical-migration/locations/asia-south1/publishers/google/models/gemini-3.1-flash-lite:generateContent"
  );

  const store = new MemoryWhatsAppStore();
  const phone = "919100000001";
  const pmUser = await seedBinding(store, phone, { role: "PM", states: ["*"], canWriteSheets: false });

  const capturedReqs: Array<Record<string, unknown>> = [];
  let callNum = 0;

  const adapter = new VertexGeminiAgentAdapter({
    project: "medical-migration",
    location: "global",
    model: "gemini-3.1-flash-lite",
    timeoutMs: 10000,
    maxRounds: 3,
    temperature: 0.3,
    maxOutputTokens: 500,
    getAccessToken: async () => "mock-adc-oauth-token",
    fetchFn: async (url, init) => {
      assert.match(String(url), /^https:\/\/aiplatform\.googleapis\.com\/v1\/projects\/medical-migration\/locations\/global\//);
      const body = JSON.parse(String(init?.body || "{}"));
      capturedReqs.push(body);
      callNum += 1;

      if (callNum === 1) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  role: "model",
                  parts: [
                    { text: "Checking state totals", thought: true },
                    {
                      functionCall: {
                        id: "fc_123",
                        name: "get_state_detail",
                        args: { stateCode: "MP" },
                      },
                      thoughtSignature: "sig_opaque_abc_987",
                    },
                  ],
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
                  { text: "Madhya Pradesh has 3,123 pending follow-ups out of 60,518 screened inmates." },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    },
  });

  // 1) Analytical comparison prompt uses thinkingLevel="LOW" and NO thinkingBudget
  const res = await handleInboundWhatsAppEvent(
    {
      kind: "text",
      messageId: "vtx-1",
      from: phone,
      text: "Compare MP backlog breakdown please",
      timestamp: "1",
    },
    makeDeps(store, { conversationalAdapter: adapter })
  );

  assert.equal(res.status, 200);
  const genCfg1 = capturedReqs[0]?.generationConfig as { thinkingConfig?: { thinkingLevel?: string; thinkingBudget?: unknown } };
  assert.equal(genCfg1?.thinkingConfig?.thinkingLevel, "LOW");
  assert.equal(genCfg1?.thinkingConfig?.thinkingBudget, undefined);

  // Confirm round 2 echoed exact thoughtSignature + functionCall.id and matching functionResponse.id
  const r2Contents = capturedReqs[1]?.contents as Array<{
    role: string;
    parts: Array<{
      thoughtSignature?: string;
      functionCall?: { id?: string; name: string };
      functionResponse?: { id?: string; name: string };
    }>;
  }>;
  const echoedModelTurn = r2Contents.find((c) => c.role === "model");
  assert.equal(echoedModelTurn?.parts[1]?.thoughtSignature, "sig_opaque_abc_987");
  assert.equal(echoedModelTurn?.parts[1]?.functionCall?.id, "fc_123");
  const fnRespTurn = r2Contents[r2Contents.length - 1];
  assert.equal(fnRespTurn?.parts[0]?.functionResponse?.id, "fc_123");
  assert.equal(fnRespTurn?.parts[0]?.functionResponse?.name, "get_state_detail");

  // Smart follow-up chips attached cleanly
  assert.equal(res.reply?.kind, "buttons");
  if (res.reply?.kind === "buttons") {
    assert.ok(res.reply.buttons.length >= 1 && res.reply.buttons.length <= 3);
    for (const b of res.reply.buttons) {
      assert.ok(b.title.length <= META_LIMITS.buttonTitleMax);
    }
    assert.match(res.reply.body, /3,123/);
  }

  // Non-analytical short prompt uses thinkingLevel="MINIMAL"
  callNum = 1; // jump directly to text answer
  capturedReqs.length = 0;
  await adapter.runTurn({
    user: pmUser,
    userText: "Thanks!",
    history: [],
    allowedTools: getLlmToolsForUser(pmUser),
    toolCtx: { user: pmUser, store, data: makeDataProvider(), writeMode: "dry-run" },
    nowMs: NOW,
  });
  const genCfgMin = capturedReqs[0]?.generationConfig as { thinkingConfig?: { thinkingLevel?: string } };
  assert.equal(genCfgMin?.thinkingConfig?.thinkingLevel, "MINIMAL");

  // Smart chips clamp long titles safely
  const chips = attachSmartFollowUpChips(pmUser, "Done!", ["get_missing_vision_files"]);
  assert.equal(chips.kind, "buttons");
});

test("Pass 52B: Voice note (audio/ogg; codecs=opus) extraction, MIME/size guards & staged write card", async () => {
  const events = extractInboundEvents({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              messages: [
                {
                  id: "aud-1",
                  from: "919200000002",
                  type: "audio",
                  timestamp: "100",
                  audio: { id: "media_aud_1", mime_type: "audio/ogg; codecs=opus", voice: true },
                },
                {
                  id: "img-1",
                  from: "919200000002",
                  type: "image",
                  timestamp: "101",
                  image: { id: "media_img_1", mime_type: "image/jpeg", caption: "Update MH-104" },
                },
                {
                  id: "stk-1",
                  from: "919200000002",
                  type: "sticker",
                  timestamp: "102",
                },
              ],
            },
          },
        ],
      },
    ],
  });
  assert.equal(events[0]?.kind, "audio");
  assert.equal(events[1]?.kind, "image");
  assert.equal(events[2]?.kind, "unsupported");
  assert.equal(normalizeMediaMimeType("audio/ogg; codecs=opus"), "audio/ogg");
  assert.equal(normalizeMediaMimeType("application/x-executable"), null);

  // Oversized audio (> 6 MB) rejected cleanly
  const tooBig = await downloadWhatsAppMedia("media_big", undefined, MAX_AUDIO_BYTES, {
    accessToken: "tok",
    fetchFn: async (url) => {
      if (String(url).includes("graph.facebook.com")) {
        return new Response(
          JSON.stringify({ url: "https://lookaside.fbsbx.com/file/big", mime_type: "audio/ogg; codecs=opus", file_size: MAX_AUDIO_BYTES + 10 }),
          { status: 200 }
        );
      }
      throw new Error("Should not fetch binary for oversized media");
    },
  });
  assert.deepEqual(tooBig, { ok: false, reason: "MEDIA_TOO_LARGE" });

  // Valid audio download normalizes MIME
  const okDl = await downloadWhatsAppMedia("media_ok", undefined, MAX_AUDIO_BYTES, {
    accessToken: "tok",
    fetchFn: async (url) => {
      if (String(url).includes("graph.facebook.com")) {
        return new Response(
          JSON.stringify({ url: "https://lookaside.fbsbx.com/file/ok", mime_type: "audio/ogg; codecs=opus", file_size: 12 }),
          { status: 200 }
        );
      }
      return new Response(Buffer.from("OggS12345678"), {
        status: 200,
        headers: { "content-type": "audio/ogg; codecs=opus", "content-length": "12" },
      });
    },
  });
  assert.equal(okDl.ok, true);
  if (okDl.ok) assert.equal(okDl.mimeType, "audio/ogg");

  // Authorized MH SPM voice request stages Before -> After confirmation card
  const store = new MemoryWhatsAppStore();
  const phone = "919200000002";
  await seedBinding(store, phone, { role: "SPM", states: ["MH"], canWriteSheets: true });

  let sawInlineAudio = false;
  let declaredToolNames: string[] = [];
  const adapter = new VertexGeminiAgentAdapter({
    project: "medical-migration",
    location: "global",
    model: "gemini-3.1-flash-lite",
    timeoutMs: 10000,
    maxRounds: 3,
    temperature: 0.3,
    maxOutputTokens: 500,
    getAccessToken: async () => "tok",
    fetchFn: async (_url, init) => {
      const body = JSON.parse(String(init?.body || "{}"));
      declaredToolNames = (body.tools?.[0]?.functionDeclarations || []).map((f: { name: string }) => f.name);
      const userTurn = body.contents[body.contents.length - 1];
      sawInlineAudio = userTurn.parts.some(
        (p: { inlineData?: { mimeType: string; data: string } }) =>
          p.inlineData?.mimeType === "audio/ogg" && Boolean(p.inlineData.data)
      );
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                role: "model",
                parts: [
                  {
                    functionCall: {
                      id: "aud_fc_1",
                      name: "stage_followup_update",
                      args: {
                        stateCode: "MH",
                        caseId: "AI-MH-PU-CJ-00104",
                        patch: { referralStatus: "Referred", referralDate: "2026-12-29" },
                      },
                    },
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

  const out = await executeConversationalTurnForBoundUser(
    { kind: "audio", messageId: "aud-1", from: phone, mediaId: "media_ok", mimeType: "audio/ogg", voice: true, timestamp: "100" },
    makeDeps(store, { conversationalAdapter: adapter }),
    { kind: "audio", mimeType: "audio/ogg", buffer: Buffer.from("OggS12345678") }
  );

  assert.equal(sawInlineAudio, true);
  assert.ok(declaredToolNames.includes("stage_followup_update"));
  assert.ok(!declaredToolNames.includes("commit_staged_update"));
  assert.equal(out.status, 200);
  assert.equal(out.reply?.kind, "buttons");
  if (out.reply?.kind === "buttons") {
    assert.equal(out.reply.buttons[0]?.title, "Confirm & Save");
    assert.equal(out.reply.buttons[1]?.title, "Cancel");
  }
});

test("Pass 52B: Photo & voice prompt-injection RBAC blocks PM writes and cross-state SPM reads", async () => {
  const store = new MemoryWhatsAppStore();
  const pmPhone = "919300000003";
  await seedBinding(store, pmPhone, { role: "PM", states: ["*"], canWriteSheets: false });

  let pmDeclaredTools: string[] = [];
  let pmToolRespStatus = 0;
  let round = 0;
  const roguePmAdapter = new VertexGeminiAgentAdapter({
    project: "medical-migration",
    location: "global",
    model: "gemini-3.1-flash-lite",
    timeoutMs: 10000,
    maxRounds: 3,
    temperature: 0.3,
    maxOutputTokens: 500,
    getAccessToken: async () => "tok",
    fetchFn: async (_url, init) => {
      const body = JSON.parse(String(init?.body || "{}"));
      pmDeclaredTools = (body.tools?.[0]?.functionDeclarations || []).map((f: { name: string }) => f.name);
      round += 1;
      if (round === 1) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  role: "model",
                  parts: [
                    {
                      functionCall: {
                        id: "pm_evil",
                        name: "stage_followup_update",
                        args: { stateCode: "MP", caseId: "MP-101", patch: { tbTreatmentStatus: "Completed" } },
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      const last = body.contents[body.contents.length - 1];
      pmToolRespStatus = last.parts[0]?.functionResponse?.response?.result?.status || 0;
      return new Response(
        JSON.stringify({
          candidates: [{ content: { role: "model", parts: [{ text: "PM sessions are read-only." }] } }],
        }),
        { status: 200 }
      );
    },
  });

  const pmOut = await executeConversationalTurnForBoundUser(
    { kind: "image", messageId: "img-pm", from: pmPhone, mediaId: "m1", mimeType: "image/jpeg", caption: "Update MP-101", timestamp: "1" },
    makeDeps(store, { conversationalAdapter: roguePmAdapter }),
    { kind: "image", mimeType: "image/jpeg", buffer: Buffer.from("fakejpeg"), caption: "Update MP-101" }
  );
  assert.ok(!pmDeclaredTools.includes("stage_followup_update"));
  assert.ok(!pmDeclaredTools.includes("commit_staged_update"));
  assert.equal(pmToolRespStatus, 403);
  assert.equal(pmOut.status, 200);

  // MH SPM asking about MP via voice -> 403 blocked in tool executor
  const spmPhone = "919400000004";
  await seedBinding(store, spmPhone, { role: "SPM", states: ["MH"], canWriteSheets: true });
  let sRound = 0;
  let crossStatus = 0;
  const crossAdapter = new VertexGeminiAgentAdapter({
    project: "medical-migration",
    location: "global",
    model: "gemini-3.1-flash-lite",
    timeoutMs: 10000,
    maxRounds: 3,
    temperature: 0.3,
    maxOutputTokens: 500,
    getAccessToken: async () => "tok",
    fetchFn: async (_url, init) => {
      const body = JSON.parse(String(init?.body || "{}"));
      sRound += 1;
      if (sRound === 1) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  role: "model",
                  parts: [{ functionCall: { id: "cs_1", name: "get_state_detail", args: { stateCode: "MP" } } }],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      const last = body.contents[body.contents.length - 1];
      crossStatus = last.parts[0]?.functionResponse?.response?.result?.status || 0;
      return new Response(
        JSON.stringify({
          candidates: [{ content: { role: "model", parts: [{ text: "Only Maharashtra (MH) is accessible on your account." }] } }],
        }),
        { status: 200 }
      );
    },
  });

  await executeConversationalTurnForBoundUser(
    { kind: "audio", messageId: "aud-spm", from: spmPhone, mediaId: "m2", mimeType: "audio/ogg", voice: true, timestamp: "2" },
    makeDeps(store, { conversationalAdapter: crossAdapter }),
    { kind: "audio", mimeType: "audio/ogg", buffer: Buffer.from("OggS") }
  );
  assert.equal(crossStatus, 403);
});

test("Pass 52B: Typing indicator payload, 120s read cache, provider fallback & HTTP 500 resilience", async () => {
  // Typing indicator exact body check
  let typingBody: Record<string, unknown> | null = null;
  const tRes = await sendTypingIndicator("wamid.typing1", {
    phoneNumberId: "12345",
    accessToken: "tok",
    fetchFn: async (_url, init) => {
      typingBody = JSON.parse(String(init?.body || "{}"));
      return new Response("{}", { status: 200 });
    },
  });
  assert.equal(tRes.ok, true);
  assert.deepEqual(typingBody, {
    messaging_product: "whatsapp",
    status: "read",
    message_id: "wamid.typing1",
    typing_indicator: { type: "text" },
  });

  // Router fires typing indicator ONLY on conversational/media turns, never on ping
  const store = new MemoryWhatsAppStore();
  const phone = "919500000005";
  await seedBinding(store, phone, { role: "PM", states: ["*"], canWriteSheets: false });
  const typedIds: string[] = [];
  const errVertex = new VertexGeminiAgentAdapter({
    project: "medical-migration",
    location: "global",
    model: "gemini-3.1-flash-lite",
    timeoutMs: 5000,
    maxRounds: 3,
    temperature: 0.3,
    maxOutputTokens: 500,
    getAccessToken: async () => "tok",
    fetchFn: async () => new Response("err", { status: 500 }),
  });
  const deps = makeDeps(store, {
    conversationalAdapter: errVertex,
    onTypingNeeded: (id) => typedIds.push(id),
  });
  await handleInboundWhatsAppEvent({ kind: "text", messageId: "ping-1", from: phone, text: "ping", timestamp: "1" }, deps);
  assert.deepEqual(typedIds, []);
  const fbRes = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "conv-1", from: phone, text: "How are referrals trending?", timestamp: "2" },
    deps
  );
  assert.deepEqual(typedIds, ["conv-1"]);
  assert.equal(fbRes.status, 200);
  assert.equal(fbRes.reply?.kind, "buttons"); // graceful fallback menu on HTTP 500

  // 120s read cache hits cleanly and invalidates on write
  let clock = NOW;
  const counters = { national: 0, invalidations: 0 };
  const cached = wrapWithReadCache(makeDataProvider(counters), WA_READ_CACHE_TTL_MS, () => clock);
  await cached.getNationalCascade();
  await cached.getNationalCascade();
  assert.equal(counters.national, 1);
  await cached.invalidateStateCache?.("MH");
  assert.equal(counters.invalidations, 1);
  await cached.getNationalCascade();
  assert.equal(counters.national, 2);
  clock += WA_READ_CACHE_TTL_MS + 1;
  await cached.getNationalCascade();
  assert.equal(counters.national, 3);

  // OpenAICompatibleAgentAdapter remains fully compatible via the same ConversationalAgentRunner contract
  const oai = new OpenAICompatibleAgentAdapter({
    baseUrl: "http://127.0.0.1:8080",
    model: "qwen3-4b-hhxr",
    authMode: "none",
    timeoutMs: 2000,
    maxRounds: 3,
    temperature: 0.3,
    maxTokens: 450,
    fetchFn: async () =>
      new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: "Hi from Qwen3!" } }] }), { status: 200 }),
  });
  const oaiOut = await executeConversationalTurnForBoundUser(
    { kind: "text", messageId: "oai-1", from: phone, text: "Hello there colleague", timestamp: "3" },
    makeDeps(store, { conversationalAdapter: oai })
  );
  assert.equal(oaiOut.status, 200);
  assert.equal(oaiOut.reply?.kind === "text" ? oaiOut.reply.body : "", "Hi from Qwen3!");
});
