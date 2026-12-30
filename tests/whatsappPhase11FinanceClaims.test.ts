import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import {
  calculateClaimTotals,
  formatInr,
  paiseToWordsInr,
  rupeesToPaise,
  type FinanceLineItem,
} from "../lib/finance/claimCalculator.ts";
import {
  MemoryFinanceClaimStore,
} from "../lib/finance/financeWorkflow.ts";
import {
  extractReceiptWithVision,
  sanitizeReceiptText,
} from "../lib/finance/receiptExtractor.ts";
import {
  buildFinanceVoucherPack,
} from "../lib/finance/voucherGenerator.ts";
import { computeCascadeMetrics } from "../lib/metrics/cascadeMetrics.ts";
import { MemoryStagedEmailStore } from "../lib/whatsapp/emailStager.ts";
import { handleInboundWhatsAppEvent } from "../lib/whatsapp/router.ts";
import {
  MemoryWhatsAppStore,
  type WaBindingRecord,
} from "../lib/whatsapp/store.ts";
import type { WhatsAppDataProvider } from "../lib/whatsapp/tools/registry.ts";
import { hashWaId } from "../lib/whatsapp/webhook.ts";

const NOW_MS = Date.parse("2026-12-30T05:00:00.000Z");
const TEST_PEPPER = "pass61-pepper";
const USER_A_PHONE = "919999996101";
const USER_B_PHONE = "919999996102";

const userA: WaBindingRecord = {
  waIdHash: hashWaId(USER_A_PHONE, TEST_PEPPER),
  email: "farid.test@allianceindia.org",
  displayName: "Farid Sayyed",
  role: "PM",
  states: ["GA", "GJ", "JK", "MP", "MH", "MN", "MZ", "UK"],
  canWriteSheets: false,
  boundAt: NOW_MS - 10_000,
  lastAclVerifiedAt: NOW_MS,
  active: true,
};

const userB: WaBindingRecord = {
  waIdHash: hashWaId(USER_B_PHONE, TEST_PEPPER),
  email: "other.spm@allianceindia.org",
  displayName: "Other SPM",
  role: "SPM",
  states: ["MH"],
  canWriteSheets: true,
  boundAt: NOW_MS - 10_000,
  lastAclVerifiedAt: NOW_MS,
  active: true,
};

// Minimal valid 1x1 PNG image (base64)
const TINY_PNG_BUFFER = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

async function makeTinyPdfBuffer(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  page.drawText("Sample Receipt PDF Annexure", { x: 40, y: 200, size: 14 });
  return Buffer.from(await doc.save());
}

function makeUnusedDataProvider(): WhatsAppDataProvider {
  return {
    async getNationalCascade() {
      return computeCascadeMetrics([]);
    },
    async getAllStatesSummary() {
      return [];
    },
    async getStateDetail() {
      return null;
    },
    async getPendingBacklog() {
      return {
        pendingReferralOverdue: 0,
        pendingResultOverdue: 0,
        pendingAttOverdue: 0,
        totalActionablePending: 0,
      };
    },
    async getMissingVisionFiles() {
      return {
        totalConducted: 0,
        totalReady: 0,
        totalMissingEncounters: 0,
        totalMissingDcm: 0,
        totalMissingPdf: 0,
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
      throw new Error("Finance must never touch clinical sheets");
    },
  };
}

test("Pass 61.1: Integer paise arithmetic, category subtotals, and Indian English words", () => {
  const items: FinanceLineItem[] = [
    {
      index: 1,
      vendor: "IndiGo",
      billDate: "2026-12-28",
      billNo: "INV-1",
      category: "TA",
      baseAmountPaise: rupeesToPaise(199.99),
      gstAmountPaise: 0,
      totalAmountPaise: rupeesToPaise(199.99),
      confidence: 0.99,
      needsManualAmount: false,
    },
    {
      index: 2,
      vendor: "City Hotel",
      billDate: "2026-12-28",
      billNo: "INV-2",
      category: "Hotel",
      baseAmountPaise: rupeesToPaise(450.5),
      gstAmountPaise: 0,
      totalAmountPaise: rupeesToPaise(450.5),
      confidence: 0.95,
      needsManualAmount: false,
    },
    {
      index: 3,
      vendor: "Print Mart",
      billDate: "2026-12-29",
      billNo: "INV-3",
      category: "Stationery",
      baseAmountPaise: rupeesToPaise(1234.51),
      gstAmountPaise: 0,
      totalAmountPaise: rupeesToPaise(1234.51),
      confidence: 0.92,
      needsManualAmount: false,
    },
  ];

  const totals = calculateClaimTotals(items);
  assert.equal(totals.grandTotalPaise, 188500);
  assert.equal(totals.byCategoryPaise.TA, 19999);
  assert.equal(totals.byCategoryPaise.Hotel, 45050);
  assert.equal(totals.byCategoryPaise.Stationery, 123451);
  assert.equal(totals.unresolvedCount, 0);
  assert.equal(formatInr(totals.grandTotalPaise), "₹1,885.00");
  assert.equal(
    paiseToWordsInr(totals.grandTotalPaise),
    "Rupees One Thousand Eight Hundred Eighty Five Only"
  );
  assert.equal(
    paiseToWordsInr(12345675),
    "Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Seventy Five Paise Only"
  );
});

test("Pass 61.2: Blurry receipt guard forces manual confirmation & redacts 12-digit IDs/bank runs", async () => {
  const sanitized = sanitizeReceiptText(
    "HDFC A/C 12345678901234 Aadhaar 9876-5432-1098 Mobile 9876543210"
  );
  assert.ok(!/\d{10,}/.test(sanitized), "Should strip 10+ digit runs");
  assert.ok(!sanitized.includes("9876-5432-1098"), "Should strip dashed 12-digit Aadhaar");
  assert.ok(sanitized.includes("[REDACTED]"));

  const ext = await extractReceiptWithVision(
    { buffer: TINY_PNG_BUFFER, mimeType: "image/png" },
    {
      project: "test-proj",
      location: "asia-south1",
      model: "gemini-3.1-flash-lite",
      getAccessToken: async () => "fake-oauth-token",
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        vendor: "Blurred Taxi 999988887777",
                        billDate: "2026-12-28",
                        billNo: "",
                        category: "Local Conveyance",
                        baseAmount: 420,
                        gstAmount: 0,
                        totalAmount: 420,
                        confidence: 0.42,
                        unreadableReason: "Image too blurry to verify total",
                        notes: "Card 4111-2222-3333-4444",
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        ),
    }
  );

  assert.equal(ext.needsManualAmount, true);
  assert.equal(ext.totalAmountPaise, 0, "Must never keep a guessed total when confidence < 0.75");
  assert.equal(ext.baseAmountPaise, 0);
  assert.equal(ext.gstAmountPaise, 0);
  assert.ok(!ext.vendor.includes("999988887777"));
  assert.ok(!String(ext.notes || "").includes("4111-2222-3333-4444"));
});

test("Pass 61.3: Pure-JS pdf-lib stitches cover voucher + PNG + PDF annexures & Excel uses live SUM formulas", async () => {
  const samplePdf = await makeTinyPdfBuffer();
  const items: FinanceLineItem[] = [
    {
      index: 1,
      vendor: "Airport Taxi",
      billDate: "2026-12-28",
      billNo: "CAB-10",
      category: "Local Conveyance",
      baseAmountPaise: 50000,
      gstAmountPaise: 0,
      totalAmountPaise: 50000,
      confidence: 0.96,
      needsManualAmount: false,
      mediaId: "m-png",
      mimeType: "image/png",
    },
    {
      index: 2,
      vendor: "Stationery Hub",
      billDate: "2026-12-29",
      billNo: "ST-22",
      category: "Stationery",
      baseAmountPaise: 100000,
      gstAmountPaise: 18000,
      totalAmountPaise: 118000,
      confidence: 0.98,
      needsManualAmount: false,
      mediaId: "m-pdf",
      mimeType: "application/pdf",
    },
  ];

  const pack = await buildFinanceVoucherPack({
    claimId: "CLM-261230-TEST01",
    claimantName: "Farid Sayyed",
    claimantEmail: "farid.test@allianceindia.org",
    role: "PM",
    meetingName: "National Review Meeting",
    meetingDates: "Dec 28-29, 2026",
    city: "New Delhi",
    items,
    receiptBinaries: [
      { index: 1, buffer: TINY_PNG_BUFFER, mimeType: "image/png" },
      { index: 2, buffer: samplePdf, mimeType: "application/pdf" },
    ],
    nowMs: NOW_MS,
  });

  const loadedPdf = await PDFDocument.load(pack.pdfBuffer);
  assert.ok(loadedPdf.getPageCount() >= 3, `Expected >= 3 pages, got ${loadedPdf.getPageCount()}`);
  assert.equal(pack.pdfPageCount, loadedPdf.getPageCount());
  assert.equal(pack.totalPaise, 168000);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(pack.xlsxBuffer as unknown as ArrayBuffer);
  const wsSum = wb.getWorksheet("Claim Summary");
  const wsItems = wb.getWorksheet("Itemized Bills");
  assert.ok(wsSum);
  assert.ok(wsItems);

  const sumGrandCell = wsSum.getCell("B9").value as { formula?: string; result?: number };
  assert.equal(sumGrandCell.formula, "SUM(B3:B8)");
  assert.equal(sumGrandCell.result, 1680);

  const itemTotalCell = wsItems.getCell("H4").value as { formula?: string; result?: number };
  assert.equal(itemTotalCell.formula, "SUM(H2:H3)");
  assert.equal(itemTotalCell.result, 1680);
});

test("Pass 61.4: End-to-end guided workflow (receipts -> fix bill -> generate PDF+XLSX -> confirm email once)", async () => {
  const waStore = new MemoryWhatsAppStore();
  const fcStore = new MemoryFinanceClaimStore();
  const emailStore = new MemoryStagedEmailStore();
  await waStore.saveBinding(userA);

  const uploadedMedia: string[] = [];
  const sentDocs: Array<{ filename: string; mediaId: string }> = [];
  let emailCalls = 0;
  let lastAttachmentCount = 0;
  let receiptCall = 0;

  const samplePdf = await makeTinyPdfBuffer();
  const deps = {
    store: waStore,
    data: makeUnusedDataProvider(),
    pepper: TEST_PEPPER,
    writeMode: "dry-run" as const,
    resolveIdentityByEmail: async () => null,
    sendOtpEmail: async () => true,
    financeClaimStore: fcStore,
    stagedEmailStore: emailStore,
    mediaDownloaderFn: async (mediaId: string) => {
      if (mediaId === "wa-r1") return { ok: true as const, buffer: TINY_PNG_BUFFER, mimeType: "image/png" };
      if (mediaId === "wa-r2") return { ok: true as const, buffer: samplePdf, mimeType: "application/pdf" };
      return { ok: false as const, reason: "NOT_FOUND" };
    },
    receiptExtractorFn: async () => {
      receiptCall += 1;
      if (receiptCall === 1) {
        return {
          vendor: "Metro Rail",
          billDate: "2026-12-28",
          billNo: "M-01",
          category: "Local Conveyance" as const,
          baseAmountPaise: 12000,
          gstAmountPaise: 0,
          totalAmountPaise: 12000,
          confidence: 0.96,
          needsManualAmount: false,
        };
      }
      return {
        vendor: "Stationery Mart",
        billDate: "2026-12-29",
        billNo: "S-02",
        category: "Stationery" as const,
        baseAmountPaise: 0,
        gstAmountPaise: 0,
        totalAmountPaise: 0,
        confidence: 0.45,
        needsManualAmount: true,
        unreadableReason: "Blurry corner",
      };
    },
    waClientConfig: {
      apiVersion: "v27.0",
      phoneNumberId: "123456",
      accessToken: "mock-token",
      fetchFn: async (url: RequestInfo | URL, init?: RequestInit) => {
        const u = String(url);
        if (u.endsWith("/media")) {
          const mid = `mock-media-${uploadedMedia.length + 1}`;
          uploadedMedia.push(mid);
          return new Response(JSON.stringify({ id: mid }), { status: 200 });
        }
        if (u.endsWith("/messages")) {
          const body = JSON.parse(String(init?.body || "{}")) as {
            type?: string;
            document?: { filename?: string; id?: string };
          };
          if (body.type === "document" && body.document) {
            sentDocs.push({
              filename: body.document.filename || "",
              mediaId: body.document.id || "",
            });
          }
          return new Response(JSON.stringify({ messages: [{ id: "wamid.out" }] }), { status: 200 });
        }
        return new Response("{}", { status: 200 });
      },
    },
    mailerDeps: {
      env: { BREVO_API_KEY: "mock-brevo-key", EMAIL_PROVIDER_ORDER: "brevo" },
      logFn: () => undefined,
      fetchFn: async (_url: RequestInfo | URL, init?: RequestInit) => {
        emailCalls += 1;
        const body = JSON.parse(String(init?.body || "{}")) as {
          attachment?: Array<{ name: string; content: string }>;
        };
        lastAttachmentCount = body.attachment?.length ?? 0;
        return new Response(JSON.stringify({ messageId: "msg-fin-1" }), { status: 201 });
      },
    },
    nowMs: () => NOW_MS,
  };

  // 1. Start finance claim workflow
  const rStart = await handleInboundWhatsAppEvent(
    { kind: "text", from: USER_A_PHONE, messageId: "m1", text: "create meeting bills", timestamp: String(NOW_MS) },
    deps
  );
  assert.equal(rStart.status, 200);
  const claim = await fcStore.get(userA.waIdHash, NOW_MS);
  assert.ok(claim);
  assert.equal(claim.stage, "AWAITING_META");

  // 2. Provide meeting metadata
  const rMeta = await handleInboundWhatsAppEvent(
    {
      kind: "text",
      from: USER_A_PHONE,
      messageId: "m2",
      text: "National Review Meeting, Dec 28-29, New Delhi",
      timestamp: String(NOW_MS),
    },
    deps
  );
  assert.equal(rMeta.status, 200);

  // 3. Upload 2 receipts (1 clear, 1 blurry)
  const rImg1 = await handleInboundWhatsAppEvent(
    { kind: "image", from: USER_A_PHONE, messageId: "m3", mediaId: "wa-r1", mimeType: "image/png", timestamp: String(NOW_MS) },
    deps
  );
  assert.equal(rImg1.status, 200);
  const rImg2 = await handleInboundWhatsAppEvent(
    { kind: "image", from: USER_A_PHONE, messageId: "m4", mediaId: "wa-r2", mimeType: "application/pdf", timestamp: String(NOW_MS) },
    deps
  );
  assert.equal(rImg2.status, 200);
  assert.ok(
    rImg2.reply?.kind === "text" && rImg2.reply.body.includes("fix bill 2"),
    "Blurry receipt should ask user to fix bill 2"
  );

  // 4. User corrects bill 2 to 640
  const rFix = await handleInboundWhatsAppEvent(
    { kind: "text", from: USER_A_PHONE, messageId: "m5", text: "fix bill 2 to 640", timestamp: String(NOW_MS) },
    deps
  );
  assert.equal(rFix.status, 200);
  assert.ok(rFix.reply?.kind === "text" && rFix.reply.body.includes("640.00"));

  // 5. DONE -> review card with Grand Total ₹760.00
  const rDone = await handleInboundWhatsAppEvent(
    { kind: "text", from: USER_A_PHONE, messageId: "m6", text: "DONE", timestamp: String(NOW_MS) },
    deps
  );
  assert.equal(rDone.status, 200);
  assert.equal(rDone.reply?.kind, "buttons");
  if (rDone.reply?.kind === "buttons") {
    assert.ok(rDone.reply.body.includes("₹760.00"));
    assert.equal(rDone.reply.buttons[0]?.id, `finance_generate:${claim.claimId}`);
  }

  // 6. Tap Generate Bills -> uploads & sends BOTH PDF and .xlsx
  const rGen = await handleInboundWhatsAppEvent(
    {
      kind: "interactive",
      from: USER_A_PHONE,
      messageId: "m7",
      interactiveType: "button_reply",
      actionId: `finance_generate:${claim.claimId}`,
      actionTitle: "Generate Bills",
      timestamp: String(NOW_MS),
    },
    deps
  );
  assert.equal(rGen.status, 200);
  assert.equal(uploadedMedia.length, 2, "Should upload PDF and XLSX");
  assert.equal(sentDocs.length, 2, "Should send PDF and XLSX");
  assert.ok(sentDocs.some((d) => d.filename.endsWith(".pdf")));
  assert.ok(sentDocs.some((d) => d.filename.endsWith(".xlsx")));

  // 7. Tap Email to Finance -> stages confirm card
  const rStageEmail = await handleInboundWhatsAppEvent(
    {
      kind: "interactive",
      from: USER_A_PHONE,
      messageId: "m8",
      interactiveType: "button_reply",
      actionId: `finance_email:${claim.claimId}`,
      actionTitle: "Email to Finance",
      timestamp: String(NOW_MS),
    },
    deps
  );
  assert.equal(rStageEmail.status, 200);
  assert.equal(rStageEmail.reply?.kind, "buttons");
  const confirmBtnId =
    rStageEmail.reply?.kind === "buttons" ? rStageEmail.reply.buttons[0]!.id : "";
  assert.ok(confirmBtnId.startsWith("email_confirm:"));

  // 8. Tap Confirm & Send -> sends ONCE with 2 attachments
  const rConfirm1 = await handleInboundWhatsAppEvent(
    {
      kind: "interactive",
      from: USER_A_PHONE,
      messageId: "m9",
      interactiveType: "button_reply",
      actionId: confirmBtnId,
      actionTitle: "Confirm & Send",
      timestamp: String(NOW_MS),
    },
    deps
  );
  assert.equal(rConfirm1.status, 200);
  assert.equal(emailCalls, 1);
  assert.equal(lastAttachmentCount, 2);

  // 9. Duplicate confirm tap -> blocked cleanly by consumed/idempotency ledger
  const rConfirm2 = await handleInboundWhatsAppEvent(
    {
      kind: "interactive",
      from: USER_A_PHONE,
      messageId: "m10",
      interactiveType: "button_reply",
      actionId: confirmBtnId,
      actionTitle: "Confirm & Send",
      timestamp: String(NOW_MS),
    },
    deps
  );
  assert.equal(rConfirm2.status, 404);
  assert.equal(emailCalls, 1, "Must never dispatch duplicate finance email");
});

test("Pass 61.5: Strict cross-user isolation (User B blocked with 403 on User A's claim)", async () => {
  const waStore = new MemoryWhatsAppStore();
  const fcStore = new MemoryFinanceClaimStore();
  await waStore.saveBinding(userA);
  await waStore.saveBinding(userB);

  const deps = {
    store: waStore,
    data: makeUnusedDataProvider(),
    pepper: TEST_PEPPER,
    writeMode: "dry-run" as const,
    resolveIdentityByEmail: async () => null,
    sendOtpEmail: async () => true,
    financeClaimStore: fcStore,
    nowMs: () => NOW_MS,
  };

  await handleInboundWhatsAppEvent(
    { kind: "text", from: USER_A_PHONE, messageId: "iso1", text: "create meeting bills", timestamp: String(NOW_MS) },
    deps
  );
  const claimA = await fcStore.get(userA.waIdHash, NOW_MS);
  assert.ok(claimA);

  const rGenB = await handleInboundWhatsAppEvent(
    {
      kind: "interactive",
      from: USER_B_PHONE,
      messageId: "iso2",
      interactiveType: "button_reply",
      actionId: `finance_generate:${claimA.claimId}`,
      actionTitle: "Generate Bills",
      timestamp: String(NOW_MS),
    },
    deps
  );
  assert.equal(rGenB.status, 403);

  const rCancelB = await handleInboundWhatsAppEvent(
    {
      kind: "interactive",
      from: USER_B_PHONE,
      messageId: "iso3",
      interactiveType: "button_reply",
      actionId: `finance_cancel:${claimA.claimId}`,
      actionTitle: "Cancel Claim",
      timestamp: String(NOW_MS),
    },
    deps
  );
  assert.equal(rCancelB.status, 403);

  const rEmailB = await handleInboundWhatsAppEvent(
    {
      kind: "interactive",
      from: USER_B_PHONE,
      messageId: "iso4",
      interactiveType: "button_reply",
      actionId: `finance_email:${claimA.claimId}`,
      actionTitle: "Email to Finance",
      timestamp: String(NOW_MS),
    },
    deps
  );
  assert.equal(rEmailB.status, 403);

  // Confirm User A's draft is still intact
  const stillThere = await fcStore.get(userA.waIdHash, NOW_MS);
  assert.ok(stillThere);
  assert.equal(stillThere.claimId, claimA.claimId);
});
