import assert from "node:assert/strict";
import test from "node:test";
import type { StateExportBundle } from "../lib/exports/excelCompiler.ts";
import { hydrateGoogleSlidesTemplate } from "../lib/exports/googleSlidesHydrator.ts";
import {
  assertZeroPiiDeck,
  buildExecutivePptx,
} from "../lib/exports/pptxBuilder.ts";
import { computeCascadeMetrics } from "../lib/metrics/cascadeMetrics.ts";
import { MemoryStagedEmailStore } from "../lib/whatsapp/emailStager.ts";
import { classifyTurnIntent } from "../lib/whatsapp/intentGateway.ts";
import { reconcileCrossSheetRows } from "../lib/whatsapp/reconciliationEngine.ts";
import { handleInboundWhatsAppEvent } from "../lib/whatsapp/router.ts";
import {
  MemoryWhatsAppStore,
  type WaBindingRecord,
} from "../lib/whatsapp/store.ts";
import {
  executeRegisteredTool,
  type WhatsAppDataProvider,
} from "../lib/whatsapp/tools/registry.ts";
import { hashWaId } from "../lib/whatsapp/webhook.ts";

const NOW_MS = Date.parse("2026-12-30T04:30:00.000Z");
const TEST_PEPPER = "pass60-pepper";
const PM_PHONE = "919999996001";
const MH_PHONE = "919999996002";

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

const mhSpm: WaBindingRecord = {
  waIdHash: hashWaId(MH_PHONE, TEST_PEPPER),
  email: "spm.mh@allianceindia.org",
  displayName: "MH SPM",
  role: "SPM",
  states: ["MH"],
  canWriteSheets: true,
  boundAt: NOW_MS - 10_000,
  lastAclVerifiedAt: NOW_MS,
  active: true,
};

function makeBundle(sc: string, name: string, screened: number, pending: number): StateExportBundle {
  const m = computeCascadeMetrics([]);
  m.screened = screened;
  m.suspected = pending + 12;
  m.referred = 12;
  m.diagnosedTb = 6;
  m.tbTreatmentInitiated = 5;
  m.pendingFollowUp = pending;
  m.missingReferralDateOnDiagnosedCount = 2;
  return {
    stateCode: sc,
    stateName: name,
    metrics: m,
    reconciliation: reconcileCrossSheetRows(sc, {
      nowMs: NOW_MS,
      pcRows: [{ caseId: `${sc}-1`, district: "Pune", facility: "Yerawada", screeningDate: "2026-12-29", isSuspected: true }],
      spmRows: [],
    }),
    facilities: [
      {
        stateCode: sc,
        district: "Pune",
        facility: "Yerawada Central Jail",
        pendingReferral: pending,
        overdue3d: Math.max(0, pending - 1),
        missingDate: 1,
        topRemarkCategory: "Follow-up pending",
      },
    ],
  };
}

function makeDataProvider(): WhatsAppDataProvider {
  const map: Record<string, StateExportBundle> = {
    MP: makeBundle("MP", "Madhya Pradesh", 1800, 150),
    MH: makeBundle("MH", "Maharashtra", 1400, 80),
  };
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
    async getStateExportBundle(sc) {
      return map[sc.toUpperCase()] ?? makeBundle(sc.toUpperCase(), sc.toUpperCase(), 0, 0);
    },
  };
}

test("Pass 60.1: Native pptxgenjs generates valid OOXML .pptx ZIP with >= 6 slides and zero PII", async () => {
  const built = await buildExecutivePptx({
    deckType: "hhxr_executive",
    scopeStates: ["MP", "MH"],
    states: [
      makeBundle("MP", "Madhya Pradesh", 1800, 150),
      makeBundle("MH", "Maharashtra", 1400, 80),
    ],
    periodLabel: "Dec 2026 Review",
    nowMs: NOW_MS,
  });

  assert.equal(built.slideCount, 6);
  assert.ok(built.buffer.byteLength > 10_000);
  // Valid ZIP/OOXML signature: "PK" (0x50 0x4B)
  assert.equal(built.buffer[0], 0x50);
  assert.equal(built.buffer[1], 0x4b);
  // Verify at least 6 slide XML entries exist in the archive directory
  const rawStr = built.buffer.toString("latin1");
  const slideMatches = rawStr.match(/ppt\/slides\/slide\d+\.xml/g) || [];
  const uniqueSlides = new Set(slideMatches);
  assert.ok(uniqueSlides.size >= 6, `Expected >= 6 slides in zip, got ${uniqueSlides.size}`);
  assert.equal(built.tokens.TOTAL_SCREENED, "3,200");
  assert.equal(built.tokens.TOTAL_PENDING, "230");
});

test("Pass 60.2: Google Slides hydrator copies, replaces tokens, exports pptx/pdf & deletes temp copy", async () => {
  const calls: Array<{ method: string; url: string; body?: string }> = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = init?.method || "GET";
    calls.push({ method, url, body: init?.body ? String(init.body) : undefined });

    if (url.includes("/copy")) {
      return new Response(JSON.stringify({ id: "temp_copy_99" }), { status: 200 });
    }
    if (url.includes(":batchUpdate")) {
      return new Response(JSON.stringify({ replies: [] }), { status: 200 });
    }
    if (url.endsWith("/presentations/temp_copy_99")) {
      return new Response(
        JSON.stringify({
          slides: [
            { pageElements: [{ shape: { text: { textElements: [{ textRun: { content: "Screened: 3,200" } }] } } }] },
          ],
        }),
        { status: 200 }
      );
    }
    if (url.includes("/export?")) {
      return new Response(Buffer.from("PK_FAKE_EXPORT"), { status: 200 });
    }
    if (method === "DELETE" && url.includes("temp_copy_99")) {
      return new Response(null, { status: 204 });
    }
    return new Response("unexpected", { status: 500 });
  };

  const res = await hydrateGoogleSlidesTemplate({
    templateId: "tpl_master_123",
    title: "SAMADHAAN Review",
    format: "pdf",
    tokens: { TOTAL_SCREENED: "3,200", SCOPE_LABEL: "National" },
    getToken: async () => "mock-adc",
    fetchFn: mockFetch,
  });

  assert.equal(res.format, "pdf");
  assert.equal(res.copyId, "temp_copy_99");
  assert.equal(res.replacedTokenCount, 2);
  assert.ok(calls.some((c) => c.method === "POST" && c.url.includes("/copy")));
  assert.ok(calls.some((c) => c.method === "POST" && c.url.includes(":batchUpdate") && (c.body || "").includes("{{TOTAL_SCREENED}}")));
  assert.ok(calls.some((c) => c.method === "GET" && c.url.includes("/export?") && c.url.includes("application%2Fpdf")));
  assert.ok(calls.some((c) => c.method === "DELETE" && c.url.includes("temp_copy_99")));
});

test("Pass 60.3: assertZeroPiiDeck throws DECK_PII_BLOCKED on inmate names, Aadhaar IDs, and phones", () => {
  assert.throws(() => assertZeroPiiDeck(["Inmate Name: Redacted"]), /DECK_PII_BLOCKED/);
  assert.throws(() => assertZeroPiiDeck(["Ref 1234 5678 9012"]), /DECK_PII_BLOCKED/);
  assert.throws(() => assertZeroPiiDeck(["Contact 9876543210"]), /DECK_PII_BLOCKED/);
  assert.doesNotThrow(() => assertZeroPiiDeck(["National (8 States): 3,200 screened, 230 pending"]));
});

test("Pass 60.4: EXPORT_REQUEST intent, RBAC isolation & WhatsApp .pptx document delivery", async () => {
  assert.equal(classifyTurnIntent("Make the monthly HH X-Ray PPT").intent, "EXPORT_REQUEST");
  assert.equal(classifyTurnIntent("Email the national PPT to schakrabarty@allianceindia.org").intent, "EXPORT_REQUEST");

  const store = new MemoryWhatsAppStore();
  const data = makeDataProvider();

  // MH SPM blocked on National & MP
  const rMp = await executeRegisteredTool(
    "generate_presentation_deck",
    { user: mhSpm, store, data, writeMode: "dry-run", nowMs: () => NOW_MS },
    { stateCode: "MP", delivery: "chat" }
  );
  assert.equal(rMp.ok, false);
  assert.equal(rMp.status, 403);

  const rNat = await executeRegisteredTool(
    "generate_presentation_deck",
    { user: mhSpm, store, data, writeMode: "dry-run", nowMs: () => NOW_MS },
    { states: ["ALL"], delivery: "chat" }
  );
  assert.equal(rNat.ok, false);
  assert.equal(rNat.status, 403);

  // MH SPM allowed on MH + document upload check
  const seen: string[] = [];
  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith("/media")) {
      seen.push("upload");
      return new Response(JSON.stringify({ id: "media_pptx_42" }), { status: 200 });
    }
    const body = JSON.parse(String(init?.body));
    assert.equal(body.type, "document");
    assert.doesNotMatch(body.document?.caption || "", /\*/);
    seen.push("document");
    return new Response(JSON.stringify({ messages: [{ id: "wamid.pptx.1" }] }), { status: 200 });
  };

  const rMh = await executeRegisteredTool(
    "generate_presentation_deck",
    {
      user: mhSpm,
      store,
      data,
      writeMode: "dry-run",
      nowMs: () => NOW_MS,
      sendDocumentToUser: async (doc) => {
        const { uploadWhatsAppMedia, sendWhatsAppDocument } = await import("../lib/whatsapp/client.ts");
        const up = await uploadWhatsAppMedia(
          { buffer: doc.buffer, filename: doc.filename, mimeType: doc.mimeType },
          { apiVersion: "v27.0", phoneNumberId: "111", accessToken: "tok", fetchFn: mockFetch }
        );
        if (!up.ok) return { ok: false, errorCode: up.errorCode };
        return sendWhatsAppDocument(
          { to: MH_PHONE, mediaId: up.mediaId, filename: doc.filename, caption: doc.caption },
          { apiVersion: "v27.0", phoneNumberId: "111", accessToken: "tok", fetchFn: mockFetch }
        );
      },
    },
    { stateCode: "MH", format: "pptx", delivery: "chat" }
  );
  assert.equal(rMh.ok, true);
  assert.deepEqual(seen, ["upload", "document"]);
});

test("Pass 60.5: HITL Confirm & Send email attachment for decks sends once and blocks duplicate taps", async () => {
  const store = new MemoryWhatsAppStore();
  await store.saveBinding(pmUser);
  const stagedEmailStore = new MemoryStagedEmailStore();
  const data = makeDataProvider();

  let sentCount = 0;
  let attachBytes = 0;
  const mailerDeps = {
    env: { EMITLO_API_KEY: "emitlo_deck_key" },
    logFn: () => {},
    fetchFn: async (_url: string | URL | Request, init?: RequestInit) => {
      sentCount += 1;
      const body = JSON.parse(String(init?.body));
      attachBytes = Buffer.byteLength(body.attachments?.[0]?.content || "", "base64");
      return new Response("{}", { status: 202 });
    },
  };

  // Stage -> 0 emails sent prior to tap
  const st = await executeRegisteredTool(
    "generate_presentation_deck",
    { user: pmUser, store, data, writeMode: "dry-run", stagedEmailStore, nowMs: () => NOW_MS },
    {
      deckType: "hhxr_executive",
      states: ["ALL"],
      format: "pptx",
      delivery: "email",
      toEmail: "schakrabarty@allianceindia.org",
    }
  );
  assert.equal(st.ok, true);
  assert.equal(st.message.kind, "buttons");
  assert.equal(sentCount, 0);
  const confirmId = st.message.kind === "buttons" ? st.message.buttons[0]!.id : "";

  // First tap -> renders & sends ONCE
  const c1 = await handleInboundWhatsAppEvent(
    {
      kind: "interactive",
      interactiveType: "button_reply",
      messageId: "wamid.p60.1",
      from: PM_PHONE,
      timestamp: "1",
      actionId: confirmId,
      actionTitle: "Confirm & Send",
    },
    {
      store,
      data,
      pepper: TEST_PEPPER,
      writeMode: "dry-run",
      resolveIdentityByEmail: async () => null,
      sendOtpEmail: async () => true,
      stagedEmailStore,
      mailerDeps,
      nowMs: () => NOW_MS + 1000,
    }
  );
  assert.equal(c1.status, 200);
  assert.equal(sentCount, 1);
  assert.ok(attachBytes > 10_000);

  // Duplicate tap -> blocked by wa_email_ledger
  const c2 = await handleInboundWhatsAppEvent(
    {
      kind: "interactive",
      interactiveType: "button_reply",
      messageId: "wamid.p60.2",
      from: PM_PHONE,
      timestamp: "2",
      actionId: confirmId,
      actionTitle: "Confirm & Send",
    },
    {
      store,
      data,
      pepper: TEST_PEPPER,
      writeMode: "dry-run",
      resolveIdentityByEmail: async () => null,
      sendOtpEmail: async () => true,
      stagedEmailStore,
      mailerDeps,
      nowMs: () => NOW_MS + 2000,
    }
  );
  assert.equal(sentCount, 1);
  assert.ok(c2.status === 200 || c2.status === 404);
});
