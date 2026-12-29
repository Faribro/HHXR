import assert from "node:assert/strict";
import test from "node:test";
import { emptyCascadeMetrics } from "../lib/metrics/cascadeMetrics.ts";
import { buildButtonsPayload, sanitizeWhatsAppText } from "../lib/whatsapp/client.ts";
import {
  computeReconciledBacklog,
  formatRealFacilityName,
  normalizePendingReasonBucket,
  summarizePendingReasons,
} from "../lib/whatsapp/metricsHelpers.ts";
import { handleInboundWhatsAppEvent } from "../lib/whatsapp/router.ts";
import { attachSmartFollowUpChips } from "../lib/whatsapp/smartChips.ts";
import { MemoryWhatsAppStore, type WaBindingRecord } from "../lib/whatsapp/store.ts";
import { executeRegisteredTool, type WhatsAppDataProvider } from "../lib/whatsapp/tools/registry.ts";
import { hashWaId } from "../lib/whatsapp/webhook.ts";
import type { InmateRecord } from "../types/hhxr.ts";

const NOW = Date.parse("2026-12-29T12:00:00.000Z");

function makeRec(overrides: Partial<InmateRecord>): InmateRecord {
  return {
    inmateId: "AI-JK-SR-DJ-0001",
    patientName: "CONFIDENTIAL INMATE NAME",
    prisonFacility: "District Jail",
    district: "Srinagar",
    cxrDate: "2026-12-20",
    referralDate: "",
    diagnosisDate: "",
    derivedStatus: "pending_referral",
    remarks: "",
    clinicalNotes: "",
    ...overrides,
  } as InmateRecord;
}

test("Pass 52C: sanitizeWhatsAppText strips ALL asterisks, backticks & leaked tool names", () => {
  const dirty = [
    "# Summary",
    "* *Suspected:* 104",
    "- **Pending:** 92",
    "*6,737 cases* need follow-up.",
    "Used `get_state_breakdown` and `stage_followup_update` to fetch.",
    "Also `custom_internal_tool` should be stripped.",
  ].join("\n");

  const clean = sanitizeWhatsAppText(dirty);
  assert.ok(!clean.includes("*"), `Expected zero asterisks, got:\n${clean}`);
  assert.ok(!clean.includes("`"), `Expected zero backticks, got:\n${clean}`);
  assert.ok(!clean.includes("# "), `Expected zero markdown headings, got:\n${clean}`);
  assert.match(clean, /Summary/);
  assert.match(clean, /• Suspected: 104/);
  assert.match(clean, /• Pending: 92/);
  assert.match(clean, /6,737 cases need follow-up\./);
  assert.ok(!clean.includes("get_state_breakdown"));
  assert.ok(!clean.includes("stage_followup_update"));
  assert.ok(!clean.includes("custom_internal_tool"));

  // Outbound button payload body also passes through sanitizeWhatsAppText
  const payload = buildButtonsPayload("919999999999", {
    body: "*Bold* **Double**\n- bullet",
    buttons: [{ id: "b1", title: "Menu" }],
  }) as { interactive: { body: { text: string } } };
  assert.ok(!payload.interactive.body.text.includes("*"));
  assert.equal(payload.interactive.body.text, "Bold Double\n• bullet");
});

test("Pass 52C: formatRealFacilityName avoids generic jail categories when district is present", () => {
  assert.equal(formatRealFacilityName("District Jail", "Srinagar"), "Srinagar District Jail");
  assert.equal(formatRealFacilityName("Central Jail", "Jammu"), "Jammu Central Jail");
  assert.equal(formatRealFacilityName("Sub Jail", "Udhampur"), "Udhampur Sub Jail");
  assert.equal(formatRealFacilityName("Yerawada Central Jail", "Pune"), "Yerawada Central Jail");
  assert.equal(formatRealFacilityName("", "Rajkot"), "Rajkot");
  assert.equal(formatRealFacilityName("Special Jail", ""), "Special Jail");
  assert.equal(formatRealFacilityName("", ""), "Unspecified Facility");
});

test("Pass 52C: Reconciled overdue vs missing dates & non-PII get_pending_reasons RBAC", async () => {
  const records: InmateRecord[] = [
    // Referral overdue (>=3d)
    makeRec({ inmateId: "R1", derivedStatus: "pending_referral", cxrDate: "2026-12-20", remarks: "Released on bail last week" }),
    // Referral missing date (counts in total pending, NOT overdue)
    makeRec({ inmateId: "R2", derivedStatus: "pending_referral", cxrDate: "", remarks: "Transferred to Jammu CJ" }),
    // ATT pending with missing diagnosis/referral/cxr date
    makeRec({ inmateId: "A1", derivedStatus: "pending_treatment", cxrDate: "", referralDate: "", diagnosisDate: "", remarks: "Sputum CBNAAT pending" }),
    // ATT overdue (>=3d)
    makeRec({ inmateId: "A2", derivedStatus: "pending_treatment", diagnosisDate: "2026-12-22", remarks: "" }),
    // Completed row ignored
    makeRec({ inmateId: "C1", derivedStatus: "completed", remarks: "Completed" }),
  ];

  const b = computeReconciledBacklog(records, NOW);
  assert.equal(b.totalActionablePending, 4);
  assert.equal(b.totalPendingReferral, 2);
  assert.equal(b.pendingReferralOverdue, 1);
  assert.equal(b.missingDateReferral, 1);
  assert.equal(b.totalPendingAtt, 2);
  assert.equal(b.pendingAttOverdue, 1);
  assert.equal(b.missingDateAtt, 1);
  assert.equal(b.totalMissingDates, 2);

  assert.equal(normalizePendingReasonBucket("Patient Ramesh released on bail"), "Released / On bail");
  assert.equal(normalizePendingReasonBucket(""), "No remarks recorded");

  const summary = summarizePendingReasons("JK", records, NOW);
  assert.equal(summary.totalPending, 4);
  assert.equal(summary.withRemarks, 3);
  assert.equal(summary.withoutRemarks, 1);
  const serialized = JSON.stringify(summary);
  assert.ok(!serialized.includes("CONFIDENTIAL INMATE NAME"));
  assert.ok(!serialized.includes("Ramesh"));

  // Tool RBAC: SPM MH blocked (403) from reading MP reasons; PM allowed nationwide
  const provider: WhatsAppDataProvider = {
    async getNationalCascade() {
      return emptyCascadeMetrics();
    },
    async getAllStatesSummary() {
      return [];
    },
    async getStateDetail() {
      return null;
    },
    async getPendingBacklog() {
      return b;
    },
    async getPendingReasons(sc) {
      return summarizePendingReasons(sc || "ALL", records, NOW);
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

  const store = new MemoryWhatsAppStore();
  const spmMh: WaBindingRecord = {
    waIdHash: "h1",
    email: "spm.mh@allianceindia.org",
    displayName: "SPM MH",
    role: "SPM",
    states: ["MH"],
    canWriteSheets: true,
    boundAt: NOW,
    lastAclVerifiedAt: NOW,
    active: true,
  };
  const pm: WaBindingRecord = { ...spmMh, role: "PM", states: ["*"], canWriteSheets: false };

  const denied = await executeRegisteredTool(
    "get_pending_reasons",
    { user: spmMh, store, data: provider, writeMode: "dry-run" },
    { stateCode: "MP" }
  );
  assert.equal(denied.status, 403);

  const okPm = await executeRegisteredTool(
    "get_pending_reasons",
    { user: pm, store, data: provider, writeMode: "dry-run" },
    { stateCode: "JK" }
  );
  assert.equal(okPm.status, 200);
  assert.match(okPm.message.kind === "buttons" ? okPm.message.body : "", /Released \/ On bail/);

  const okBacklog = await executeRegisteredTool(
    "get_pending_backlog",
    { user: pm, store, data: provider, writeMode: "dry-run" },
    { stateCode: "JK" }
  );
  assert.equal(okBacklog.status, 200);
  assert.match(
    okBacklog.message.kind === "buttons" ? okBacklog.message.body : "",
    /2 pending rows have missing\/unparsed dates/
  );
});

test("Pass 52C: Conversational replies default to 0-button plain text while menu & staged writes keep buttons", async () => {
  const pepper = "pass52c_pepper";
  const phone = "919888888888";
  const store = new MemoryWhatsAppStore();
  const pm: WaBindingRecord = {
    waIdHash: hashWaId(phone, pepper),
    email: "pm@allianceindia.org",
    displayName: "PM",
    role: "PM",
    states: ["*"],
    canWriteSheets: false,
    boundAt: NOW,
    lastAclVerifiedAt: NOW,
    active: true,
  };
  await store.saveBinding(pm);

  // Even when data tools ran, normal conversational AI replies return 0 buttons & zero asterisks
  const convMeta = attachSmartFollowUpChips(pm, "Data comes from P&OCS_HHXR_P2.", []);
  assert.equal(convMeta.kind, "text");
  const convData = attachSmartFollowUpChips(pm, "*J&K* has 92 pending referrals.", ["get_state_detail"], "JK");
  assert.equal(convData.kind, "text");
  if (convData.kind === "text") {
    assert.ok(!convData.body.includes("*"));
  }

  // Explicit `menu` command still returns interactive buttons
  const emptyProvider: WhatsAppDataProvider = {
    async getNationalCascade() {
      return emptyCascadeMetrics();
    },
    async getAllStatesSummary() {
      return [];
    },
    async getStateDetail() {
      return null;
    },
    async getPendingBacklog() {
      return { pendingReferralOverdue: 0, pendingResultOverdue: 0, pendingAttOverdue: 0, totalActionablePending: 0 };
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
  const menuRes = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "m-menu-1", from: phone, text: "menu", timestamp: "1" },
    {
      store,
      data: emptyProvider,
      pepper,
      writeMode: "dry-run",
      resolveIdentityByEmail: async () => null,
      sendOtpEmail: async () => true,
      nowMs: () => NOW,
    }
  );
  assert.equal(menuRes.status, 200);
  assert.equal(menuRes.reply?.kind, "buttons");
});
