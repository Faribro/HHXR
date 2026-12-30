import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import {
  assertZeroPiiExport,
  compileExcelReport,
  type StateExportBundle,
} from "../lib/exports/excelCompiler.ts";
import { computeCascadeMetrics } from "../lib/metrics/cascadeMetrics.ts";
import { MemoryStagedEmailStore } from "../lib/whatsapp/emailStager.ts";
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
const TEST_PEPPER = "pass59-pepper";
const PM_PHONE = "919999995901";
const MH_PHONE = "919999995902";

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

function makeBundle(stateCode: string, stateName: string, screened: number, pending: number): StateExportBundle {
  const m = computeCascadeMetrics([]);
  m.screened = screened;
  m.suspected = pending + 10;
  m.referred = 10;
  m.diagnosedTb = 5;
  m.tbTreatmentInitiated = 4;
  m.pendingFollowUp = pending;
  return {
    stateCode,
    stateName,
    metrics: m,
    reconciliation: reconcileCrossSheetRows(stateCode, {
      nowMs: NOW_MS,
      pcRows: [
        { caseId: `${stateCode}-1`, district: "Gir-Somnath", facility: "District Jail", screeningDate: "2026-12-29", isSuspected: true },
      ],
      spmRows: [],
    }),
    facilities: [
      {
        stateCode,
        district: "Gir-Somnath",
        facility: "District Jail",
        pendingReferral: pending,
        overdue3d: Math.max(0, pending - 2),
        missingDate: Math.min(2, pending),
        topRemarkCategory: "No remarks recorded",
      },
    ],
  };
}

function makeDataProvider(): WhatsAppDataProvider {
  const map: Record<string, StateExportBundle> = {
    MP: makeBundle("MP", "Madhya Pradesh", 1000, 120),
    MH: makeBundle("MH", "Maharashtra", 800, 60),
    GJ: makeBundle("GJ", "Gujarat", 500, 40),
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

test("Pass 59.1: hhxr_cascade compiles 4 styled tabs with live SUM formulas & normalized districts; pocs_compilation builds 5 tabs", async () => {
  const res = await compileExcelReport({
    reportType: "hhxr_cascade",
    scopeStates: ["MP", "MH"],
    states: [
      makeBundle("MP", "Madhya Pradesh", 1000, 120),
      makeBundle("MH", "Maharashtra", 800, 60),
    ],
    nowMs: NOW_MS,
  });

  assert.ok(res.buffer.byteLength > 2000);
  assert.deepEqual(res.sheets, [
    "Executive Summary",
    "State Cascade",
    "Facility Distribution",
    "PC vs SPM Gaps",
  ]);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(new Uint8Array(res.buffer).buffer);

  // Verify normalized district ("Gir-Somnath" -> "Gir Somnath")
  const wsFac = wb.getWorksheet("Facility Distribution")!;
  assert.equal(wsFac.getCell("B4").value, "Gir Somnath");

  // Verify genuine live SUM formulas on State Cascade total row (row 6)
  const wsState = wb.getWorksheet("State Cascade")!;
  const screenedTotal = wsState.getCell("C6").value as { formula?: string; result?: number };
  assert.equal(screenedTotal.formula, "SUM(C4:C5)");
  assert.equal(screenedTotal.result, 1800);

  const pendTotal = wsState.getCell("M6").value as { formula?: string; result?: number };
  assert.equal(pendTotal.formula, "SUM(M4:M5)");
  assert.equal(pendTotal.result, 180);

  // Verify 5-tab P&OCS compilation
  const pocs = await compileExcelReport({
    reportType: "pocs_compilation",
    scopeStates: ["MP", "MH"],
    bySetting: {
      Prison: [{ stateCode: "MH", district: "gir-somnath", indicators: [10, 5, ...new Array(16).fill(0)] }],
    },
    nowMs: NOW_MS,
  });
  assert.deepEqual(pocs.sheets, ["Combined", "Prison", "OCS", "JH_CCI", "DRC"]);
});

test("Pass 59.2: assertZeroPiiExport blocks forbidden headers, Aadhaar IDs, and mobile numbers", () => {
  const wb1 = new ExcelJS.Workbook();
  wb1.addWorksheet("Bad").addRow(["Inmate Name", "Screened"]);
  assert.throws(() => assertZeroPiiExport(wb1), /EXPORT_PII_BLOCKED/);

  const wb2 = new ExcelJS.Workbook();
  wb2.addWorksheet("Bad2").addRow(["Notes", "ID 1234 5678 9012"]);
  assert.throws(() => assertZeroPiiExport(wb2), /EXPORT_PII_BLOCKED/);

  const wb3 = new ExcelJS.Workbook();
  wb3.addWorksheet("Bad3").addRow(["Notes", "Call 9876543210"]);
  assert.throws(() => assertZeroPiiExport(wb3), /EXPORT_PII_BLOCKED/);
});

test("Pass 59.3: RBAC locks SPM to assigned states while allowing PM National exports", async () => {
  const store = new MemoryWhatsAppStore();
  const data = makeDataProvider();

  // MH SPM requesting MP -> 403
  const rMp = await executeRegisteredTool(
    "generate_excel_report",
    { user: mhSpm, store, data, writeMode: "dry-run", nowMs: () => NOW_MS },
    { reportType: "hhxr_cascade", stateCode: "MP", delivery: "chat" }
  );
  assert.equal(rMp.ok, false);
  assert.equal(rMp.status, 403);

  // MH SPM requesting National -> 403
  const rNat = await executeRegisteredTool(
    "generate_excel_report",
    { user: mhSpm, store, data, writeMode: "dry-run", nowMs: () => NOW_MS },
    { reportType: "hhxr_cascade", stateCodes: ["ALL"], delivery: "chat" }
  );
  assert.equal(rNat.ok, false);
  assert.equal(rNat.status, 403);

  // MH SPM requesting MH -> 200
  const rMh = await executeRegisteredTool(
    "generate_excel_report",
    { user: mhSpm, store, data, writeMode: "dry-run", nowMs: () => NOW_MS },
    { reportType: "hhxr_cascade", stateCode: "MH", delivery: "chat" }
  );
  assert.equal(rMh.ok, true);
  assert.equal(rMh.status, 200);

  // PM requesting National -> 200
  const rPm = await executeRegisteredTool(
    "generate_excel_report",
    { user: pmUser, store, data, writeMode: "dry-run", nowMs: () => NOW_MS },
    { reportType: "hhxr_cascade", delivery: "chat" }
  );
  assert.equal(rPm.ok, true);
  assert.equal(rPm.status, 200);
});

test("Pass 59.4: WhatsApp document delivery uploads .xlsx via POST /media and sends type=document with zero-asterisk caption", async () => {
  const store = new MemoryWhatsAppStore();
  await store.saveBinding(pmUser);
  const data = makeDataProvider();
  const seenCalls: Array<{ url: string; bodyType: string; caption?: string }> = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith("/media")) {
      seenCalls.push({ url, bodyType: "multipart" });
      return new Response(JSON.stringify({ id: "media_xlsx_123" }), { status: 200 });
    }
    const parsed = JSON.parse(String(init?.body));
    seenCalls.push({
      url,
      bodyType: parsed.type,
      caption: parsed.document?.caption,
    });
    return new Response(JSON.stringify({ messages: [{ id: "wamid.doc.1" }] }), { status: 200 });
  };

  const sentDocs: Array<{ ok: boolean; errorCode?: string }> = [];
  const res = await executeRegisteredTool(
    "generate_excel_report",
    {
      user: pmUser,
      store,
      data,
      writeMode: "dry-run",
      nowMs: () => NOW_MS,
      sendDocumentToUser: async (doc) => {
        const { sendWhatsAppDocument, uploadWhatsAppMedia } = await import("../lib/whatsapp/client.ts");
        const up = await uploadWhatsAppMedia(
          { buffer: doc.buffer, filename: doc.filename, mimeType: doc.mimeType },
          { apiVersion: "v27.0", phoneNumberId: "12345", accessToken: "tok", fetchFn: mockFetch }
        );
        if (!up.ok) return { ok: false, errorCode: up.errorCode };
        const s = await sendWhatsAppDocument(
          { to: PM_PHONE, mediaId: up.mediaId, filename: doc.filename, caption: doc.caption },
          { apiVersion: "v27.0", phoneNumberId: "12345", accessToken: "tok", fetchFn: mockFetch }
        );
        sentDocs.push(s);
        return s;
      },
    },
    { reportType: "hhxr_cascade", stateCode: "MP", delivery: "chat" }
  );

  assert.equal(res.ok, true);
  assert.equal(seenCalls.length, 2);
  assert.equal(seenCalls[0]?.bodyType, "multipart");
  assert.equal(seenCalls[1]?.bodyType, "document");
  assert.doesNotMatch(seenCalls[1]?.caption || "", /\*/);
  assert.equal(sentDocs[0]?.ok, true);
});

test("Pass 59.5: HITL Confirm & Send email attachment sends once and blocks duplicate taps via wa_email_ledger", async () => {
  const store = new MemoryWhatsAppStore();
  await store.saveBinding(pmUser);
  const stagedEmailStore = new MemoryStagedEmailStore();
  const data = makeDataProvider();

  let emailsSentCount = 0;
  let attachmentBytes = 0;
  const mailerDeps = {
    env: { BREVO_API_KEY: "brevo_test_key" },
    logFn: () => {},
    fetchFn: async (_url: string | URL | Request, init?: RequestInit) => {
      emailsSentCount += 1;
      const body = JSON.parse(String(init?.body));
      attachmentBytes = Buffer.byteLength(body.attachment?.[0]?.content || "", "base64");
      return new Response("{}", { status: 201 });
    },
  };

  // Step 1: stage email -> 0 emails sent prior to tap!
  const stagedRes = await executeRegisteredTool(
    "generate_excel_report",
    { user: pmUser, store, data, writeMode: "dry-run", stagedEmailStore, nowMs: () => NOW_MS },
    {
      reportType: "hhxr_cascade",
      stateCodes: ["ALL"],
      delivery: "email",
      toEmail: "schakrabarty@allianceindia.org",
    }
  );
  assert.equal(stagedRes.ok, true);
  assert.equal(stagedRes.message.kind, "buttons");
  assert.equal(emailsSentCount, 0);
  const confirmId =
    stagedRes.message.kind === "buttons" ? stagedRes.message.buttons[0]!.id : "";
  assert.ok(confirmId.startsWith("email_confirm:"));

  // Step 2: tap Confirm & Send -> compiles & sends ONCE with base64 .xlsx attachment
  const c1 = await handleInboundWhatsAppEvent(
    {
      kind: "interactive",
      interactiveType: "button_reply",
      messageId: "wamid.p59.c1",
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
  assert.equal(emailsSentCount, 1);
  assert.ok(attachmentBytes > 2000);

  // Step 3: duplicate tap -> blocked cleanly, 0 duplicate emails!
  const c2 = await handleInboundWhatsAppEvent(
    {
      kind: "interactive",
      interactiveType: "button_reply",
      messageId: "wamid.p59.c2",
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
  assert.equal(emailsSentCount, 1);
  assert.ok(c2.status === 200 || c2.status === 404);
});
