import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { buildButtonsPayload, buildListPayload, META_LIMITS } from "../lib/whatsapp/client.ts";
import { handleInboundWhatsAppEvent, type RouterDeps } from "../lib/whatsapp/router.ts";
import { buildStateReminderDigest, isAuthorizedCronRequest, WHATSAPP_DEEP_LINK } from "../lib/whatsapp/reminders.ts";
import { MemoryWhatsAppStore } from "../lib/whatsapp/store.ts";
import {
  computeRowHash,
  neutralizeFormulaInjection,
  normalizeClinicalInputDate,
  type CaseSnapshot,
  type WhatsAppDataProvider,
} from "../lib/whatsapp/tools/registry.ts";
import { extractInboundEvents, hashWaId } from "../lib/whatsapp/webhook.ts";
import { emptyCascadeMetrics } from "../lib/metrics/cascadeMetrics.ts";
import type { InmateRecord } from "../types/hhxr.ts";

const PEPPER = "unit-test-pepper-value";
const NOW = Date.parse("2026-12-29T08:00:00Z");

function makeCase(overrides?: Partial<CaseSnapshot>): CaseSnapshot {
  return {
    stateCode: "MH",
    sheetId: "sheet-mh",
    tabName: "SPM Linelist",
    rowNumber: 12,
    caseId: "AI-MH-PU-CJ-00042",
    facility: "Yerawada Central Jail",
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
    ...overrides,
  };
}

function makeDeps(opts?: {
  writeMode?: "dry-run" | "live";
  nowRef?: { value: number };
  caseRef?: { current: CaseSnapshot };
  writes?: Array<Record<string, unknown>>;
  invalidations?: string[];
  aclMap?: Map<string, { email: string; displayName: string; role: "PM" | "SPM" | "ME"; states: string[]; canWriteSheets: boolean }>;
  sentOtps?: Array<{ email: string; otp: string }>;
}) {
  const store = new MemoryWhatsAppStore();
  const nowRef = opts?.nowRef ?? { value: NOW };
  const caseRef = opts?.caseRef ?? { current: makeCase() };
  const writes = opts?.writes ?? [];
  const invalidations = opts?.invalidations ?? [];
  const sentOtps = opts?.sentOtps ?? [];
  const aclMap =
    opts?.aclMap ??
    new Map([
      [
        "pm@allianceindia.org",
        { email: "pm@allianceindia.org", displayName: "PM Lead", role: "PM" as const, states: ["*"], canWriteSheets: false },
      ],
      [
        "spm.mh@allianceindia.org",
        { email: "spm.mh@allianceindia.org", displayName: "SPM MH", role: "SPM" as const, states: ["MH"], canWriteSheets: true },
      ],
      [
        "viewer.mh@allianceindia.org",
        { email: "viewer.mh@allianceindia.org", displayName: "M&E Viewer", role: "ME" as const, states: ["MH"], canWriteSheets: false },
      ],
    ]);

  const data: WhatsAppDataProvider = {
    async getNationalCascade() {
      return { ...emptyCascadeMetrics(), screened: 125751, suspected: 6918, referred: 87, pendingFollowUp: 6832, pendingPct: 98.8 };
    },
    async getAllStatesSummary() {
      return [
        { stateCode: "MP", stateName: "Madhya Pradesh", metrics: { ...emptyCascadeMetrics(), screened: 60517, pendingFollowUp: 3205 }, topFacilities: [] },
        { stateCode: "MH", stateName: "Maharashtra", metrics: { ...emptyCascadeMetrics(), screened: 33152, pendingFollowUp: 1273 }, topFacilities: [] },
      ];
    },
    async getStateDetail(stateCode) {
      return {
        stateCode,
        stateName: stateCode === "MH" ? "Maharashtra" : stateCode,
        metrics: { ...emptyCascadeMetrics(), screened: 33152, suspected: 1298, pendingFollowUp: 1273, pendingPct: 98.1 },
        topFacilities: [{ facility: "Yerawada Central Jail", pending: 210 }],
      };
    },
    async getPendingBacklog() {
      return { pendingReferralOverdue: 120, pendingResultOverdue: 14, pendingAttOverdue: 5, totalActionablePending: 139 };
    },
    async getMissingVisionFiles() {
      return {
        totalConducted: 170457,
        totalReady: 151486,
        totalMissingEncounters: 31813,
        totalMissingDcm: 28697,
        totalMissingPdf: 25309,
        partners: [{ name: "AKROSS", missingEncounters: 23027, missingDcm: 20056, missingPdf: 18356 }],
      };
    },
    async listDueCases(stateCode, _cat, limit) {
      return [{ caseId: caseRef.current.caseId, facility: caseRef.current.facility, daysOverdue: 9 }].slice(0, limit);
    },
    async lookupCaseById(stateCode, caseId) {
      if (stateCode === caseRef.current.stateCode && caseId === caseRef.current.caseId) {
        return { ...caseRef.current, fields: { ...caseRef.current.fields } };
      }
      return null;
    },
    async applySheetWrite(params) {
      writes.push(params as unknown as Record<string, unknown>);
    },
    async invalidateStateCache(code) {
      invalidations.push(code);
    },
  };

  const deps: RouterDeps = {
    store,
    data,
    pepper: PEPPER,
    writeMode: opts?.writeMode ?? "dry-run",
    nowMs: () => nowRef.value,
    generateOtp: () => "482913",
    resolveIdentityByEmail: async (email) => aclMap.get(email.toLowerCase()) ?? null,
    sendOtpEmail: async ({ email, otp }) => {
      sentOtps.push({ email, otp });
      return true;
    },
  };

  return { deps, store, nowRef, caseRef, writes, invalidations, sentOtps, aclMap };
}

test("Pass 51: Onboarding hashes wa_id, denies unknown email, enforces OTP lockout/expiry, logout & ACL revocation", async () => {
  const { deps, store, nowRef, sentOtps, aclMap } = makeDeps();
  const phone = "919876543210";
  const expectedHash = hashWaId(phone, PEPPER);

  // Unbound user ping still returns exact Phase 0 beam
  const ping = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "m-ping", from: phone, text: "ping", timestamp: "1" },
    deps
  );
  assert.equal(ping.reply?.kind, "text");
  if (ping.reply?.kind === "text") {
    assert.equal(ping.reply.body, "SAMADHAAN HHXR beam live. Webhook + HMAC signature verified.");
  }

  // Unauthorized email returns generic safe denial
  const denied = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "m-bad-email", from: phone, text: "stranger@example.com", timestamp: "2" },
    deps
  );
  assert.equal(sentOtps.length, 0);
  assert.match(denied.reply?.kind === "text" ? denied.reply.body : "", /not authorized/i);

  // Valid email sends OTP
  const sendRes = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "m-email", from: phone, text: "spm.mh@allianceindia.org", timestamp: "3" },
    deps
  );
  assert.equal(sentOtps.length, 1);
  assert.equal(sentOtps[0]?.otp, "482913");
  assert.match(sendRes.reply?.kind === "text" ? sendRes.reply.body : "", /6-digit/);

  // 5 wrong OTPs lock out challenge
  for (let i = 1; i <= 5; i += 1) {
    const bad = await handleInboundWhatsAppEvent(
      { kind: "text", messageId: `m-bad-${i}`, from: phone, text: "000000", timestamp: String(3 + i) },
      deps
    );
    if (i === 5) {
      assert.match(bad.reply?.kind === "text" ? bad.reply.body : "", /locked/i);
    }
  }
  assert.equal(await store.getBinding(expectedHash), null);

  // Re-send and test expiry (>10 min)
  await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "m-email-2", from: phone, text: "spm.mh@allianceindia.org", timestamp: "10" },
    deps
  );
  nowRef.value += 11 * 60 * 1000;
  const expired = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "m-exp", from: phone, text: "482913", timestamp: "11" },
    deps
  );
  assert.equal(await store.getBinding(expectedHash), null);
  assert.match(expired.reply?.kind === "text" ? expired.reply.body : "", /email/i);

  // Re-send & verify succeeds — binding keyed strictly by waIdHash (never raw phone)
  await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "m-email-3", from: phone, text: "spm.mh@allianceindia.org", timestamp: "12" },
    deps
  );
  const bound = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "m-ok", from: phone, text: "482913", timestamp: "13" },
    deps
  );
  assert.equal(bound.reply?.kind, "buttons");
  const saved = await store.getBinding(expectedHash);
  assert.ok(saved && saved.active && saved.role === "SPM");
  assert.ok(!JSON.stringify(saved).includes(phone));

  // Stale ACL revocation (>15 min) disables user immediately
  aclMap.delete("spm.mh@allianceindia.org");
  nowRef.value += 16 * 60 * 1000;
  const revoked = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "m-rev", from: phone, text: "summary", timestamp: "14" },
    deps
  );
  assert.equal(revoked.status, 403);
  assert.equal((await store.getBinding(expectedHash))?.active, false);

  // Re-add and verify LOGOUT deactivates cleanly
  aclMap.set("spm.mh@allianceindia.org", {
    email: "spm.mh@allianceindia.org",
    displayName: "SPM MH",
    role: "SPM",
    states: ["MH"],
    canWriteSheets: true,
  });
  await store.saveBinding({ ...saved!, active: true, lastAclVerifiedAt: nowRef.value });
  const logout = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "m-out", from: phone, text: "logout", timestamp: "15" },
    deps
  );
  assert.equal(logout.status, 200);
  assert.equal((await store.getBinding(expectedHash))?.active, false);
});

test("Pass 51: RBAC strictly isolates PM (read-only), SPM/ME cross-state 403, and Viewer write blocks", async () => {
  const { deps, store } = makeDeps();
  const pmPhone = "911111111111";
  const spmPhone = "912222222222";
  const viewerPhone = "913333333333";

  await store.saveBinding({
    waIdHash: hashWaId(pmPhone, PEPPER),
    email: "pm@allianceindia.org",
    displayName: "PM",
    role: "PM",
    states: ["*"],
    canWriteSheets: false,
    boundAt: NOW,
    lastAclVerifiedAt: NOW,
    active: true,
  });
  await store.saveBinding({
    waIdHash: hashWaId(spmPhone, PEPPER),
    email: "spm.mh@allianceindia.org",
    displayName: "SPM MH",
    role: "SPM",
    states: ["MH"],
    canWriteSheets: true,
    boundAt: NOW,
    lastAclVerifiedAt: NOW,
    active: true,
  });
  await store.saveBinding({
    waIdHash: hashWaId(viewerPhone, PEPPER),
    email: "viewer.mh@allianceindia.org",
    displayName: "Viewer",
    role: "ME",
    states: ["MH"],
    canWriteSheets: false,
    boundAt: NOW,
    lastAclVerifiedAt: NOW,
    active: true,
  });

  // PM can read national + missing vision files, hard 403 on write button spoof
  const pmNat = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "pm-1", from: pmPhone, text: "summary", timestamp: "1" },
    deps
  );
  assert.equal(pmNat.status, 200);
  const pmMiss = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "pm-2", from: pmPhone, text: "missing", timestamp: "2" },
    deps
  );
  assert.equal(pmMiss.status, 200);
  const pmSpoofWrite = await handleInboundWhatsAppEvent(
    {
      kind: "interactive",
      messageId: "pm-3",
      from: pmPhone,
      interactiveType: "button_reply",
      actionId: "upd:ref:MH:AI-MH-PU-CJ-00042",
      actionTitle: "Update Referral",
      timestamp: "3",
    },
    deps
  );
  assert.equal(pmSpoofWrite.status, 403);

  // SPM MH gets hard 403 on MP / GJ cross-state access
  const spmCross = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "sp-1", from: spmPhone, text: "state MP", timestamp: "4" },
    deps
  );
  assert.equal(spmCross.status, 403);
  const spmCrossWrite = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "sp-2", from: spmPhone, text: "update AI-GJ-RA-DJ-0001 referralStatus=Referred", timestamp: "5" },
    deps
  );
  assert.equal(spmCrossWrite.status, 403);

  // Viewer ME blocked from staging writes
  const viewerWrite = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "vw-1", from: viewerPhone, text: "update AI-MH-PU-CJ-00042 referralStatus=Referred", timestamp: "6" },
    deps
  );
  assert.equal(viewerWrite.status, 403);
});

test("Pass 51: Two-step write safety, concurrency hash, owner check, formula neutralization & dry-run vs live", async () => {
  const caseRef = { current: makeCase() };
  const writes: Array<Record<string, unknown>> = [];
  const invalidations: string[] = [];
  const { deps: dryDeps, store, nowRef } = makeDeps({ writeMode: "dry-run", caseRef, writes, invalidations });
  const userA = "914444444444";
  const userB = "915555555555";

  for (const [p, e] of [[userA, "a@allianceindia.org"], [userB, "b@allianceindia.org"]] as const) {
    await store.saveBinding({
      waIdHash: hashWaId(p, PEPPER),
      email: e,
      displayName: e,
      role: "SPM",
      states: ["MH"],
      canWriteSheets: true,
      boundAt: NOW,
      lastAclVerifiedAt: NOW,
      active: true,
    });
  }

  // Formula injection neutralization + valid date check
  assert.equal(neutralizeFormulaInjection("=IMPORTXML(url)"), "'IMPORTXML(url)");
  assert.equal(neutralizeFormulaInjection("+cmd|' /C calc'!A0"), "'cmd|' /C calc'!A0");
  assert.equal(neutralizeFormulaInjection("@SUM(A1:A2)"), "'SUM(A1:A2)");
  assert.equal(normalizeClinicalInputDate("2099-01-01", NOW).ok, false);
  assert.equal(normalizeClinicalInputDate("28/12/2026", NOW).ok, true);

  // Stage dry-run update
  const staged = await handleInboundWhatsAppEvent(
    {
      kind: "text",
      messageId: "w-1",
      from: userA,
      text: 'update AI-MH-PU-CJ-00042 referralStatus=Referred referralDate=2026-12-28 remarks="=IMPORTXML(bad)"',
      timestamp: "1",
    },
    dryDeps
  );
  assert.equal(staged.status, 200);
  assert.equal(staged.reply?.kind, "buttons");
  if (staged.reply?.kind !== "buttons") return;
  const confirmBtn = staged.reply.buttons[0]!;
  assert.ok(confirmBtn.title.length <= META_LIMITS.buttonTitleMax);
  const token = confirmBtn.id.slice("confirm:".length);

  // Formula injection already neutralized inside staged patch
  const pending = await store.getPendingWrite(token, NOW);
  assert.equal(pending?.patch.remarks, "'IMPORTXML(bad)");

  // User B trying to confirm User A's token -> 403
  const hijack = await handleInboundWhatsAppEvent(
    {
      kind: "interactive",
      messageId: "w-2",
      from: userB,
      interactiveType: "button_reply",
      actionId: `confirm:${token}`,
      actionTitle: "Confirm & Save",
      timestamp: "2",
    },
    dryDeps
  );
  assert.equal(hijack.status, 403);

  // Dry-run confirm executes ZERO sheet writes & logs dryRun: true
  const dryOk = await handleInboundWhatsAppEvent(
    {
      kind: "interactive",
      messageId: "w-3",
      from: userA,
      interactiveType: "button_reply",
      actionId: `confirm:${token}`,
      actionTitle: "Confirm & Save",
      timestamp: "3",
    },
    dryDeps
  );
  assert.equal(dryOk.status, 200);
  assert.equal(writes.length, 0);
  assert.match(dryOk.reply?.kind === "text" ? dryOk.reply.body : "", /\[DRY RUN\]/);

  // Replayed token rejected
  const replay = await handleInboundWhatsAppEvent(
    {
      kind: "interactive",
      messageId: "w-4",
      from: userA,
      interactiveType: "button_reply",
      actionId: `confirm:${token}`,
      actionTitle: "Confirm & Save",
      timestamp: "4",
    },
    dryDeps
  );
  assert.equal(replay.status, 404);

  // Optimistic concurrency hash mismatch aborts cleanly without mutating
  const { deps: liveDeps } = makeDeps({ writeMode: "live", caseRef, writes, invalidations });
  // Reuse same store and clock for liveDeps
  liveDeps.store = store;
  liveDeps.nowMs = () => nowRef.value;
  const staged2 = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "w-5", from: userA, text: "update AI-MH-PU-CJ-00042 referralStatus=Referred", timestamp: "5" },
    liveDeps
  );
  const tok2 = staged2.reply?.kind === "buttons" ? staged2.reply.buttons[0]!.id.slice("confirm:".length) : "";
  const origHash = computeRowHash(caseRef.current.fields);
  caseRef.current.fields.referralStatus = "Completed"; // concurrent web edit!
  assert.notEqual(computeRowHash(caseRef.current.fields), origHash);

  const conflict = await handleInboundWhatsAppEvent(
    {
      kind: "interactive",
      messageId: "w-6",
      from: userA,
      interactiveType: "button_reply",
      actionId: `confirm:${tok2}`,
      actionTitle: "Confirm & Save",
      timestamp: "6",
    },
    liveDeps
  );
  assert.equal(conflict.status, 409);
  assert.equal(writes.length, 0);

  // Live write succeeds & invalidates state cache
  const staged3 = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "w-7", from: userA, text: "update AI-MH-PU-CJ-00042 referralStatus=Referred", timestamp: "7" },
    liveDeps
  );
  const tok3 = staged3.reply?.kind === "buttons" ? staged3.reply.buttons[0]!.id.slice("confirm:".length) : "";
  const liveOk = await handleInboundWhatsAppEvent(
    {
      kind: "interactive",
      messageId: "w-8",
      from: userA,
      interactiveType: "button_reply",
      actionId: `confirm:${tok3}`,
      actionTitle: "Confirm & Save",
      timestamp: "8",
    },
    liveDeps
  );
  assert.equal(liveOk.status, 200);
  assert.equal(writes.length, 1);
  assert.deepEqual(invalidations, ["MH"]);

  // Expired token (>5 min) rejected
  const staged4 = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "w-9", from: userA, text: "update AI-MH-PU-CJ-00042 referralStatus=Pending", timestamp: "9" },
    liveDeps
  );
  const tok4 = staged4.reply?.kind === "buttons" ? staged4.reply.buttons[0]!.id.slice("confirm:".length) : "";
  nowRef.value += 6 * 60 * 1000;
  const expRes = await handleInboundWhatsAppEvent(
    {
      kind: "interactive",
      messageId: "w-10",
      from: userA,
      interactiveType: "button_reply",
      actionId: `confirm:${tok4}`,
      actionTitle: "Confirm & Save",
      timestamp: "10",
    },
    liveDeps
  );
  assert.equal(expRes.status, 404);
});

test("Pass 51: Interactive payload limits, event extraction & reminder digest cron security/PII", () => {
  const events = extractInboundEvents({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              messages: [
                {
                  id: "ev-1",
                  from: "919999999999",
                  type: "interactive",
                  timestamp: "1",
                  interactive: {
                    type: "button_reply",
                    button_reply: { id: "menu:national", title: "National KPI" },
                  },
                },
                {
                  id: "ev-2",
                  from: "919999999999",
                  type: "interactive",
                  timestamp: "2",
                  interactive: {
                    type: "list_reply",
                    list_reply: { id: "state:MH", title: "Maharashtra (MH)" },
                  },
                },
                { id: "ev-3", from: "919999999999", type: "audio", timestamp: "3" },
              ],
            },
          },
        ],
      },
    ],
  });
  assert.equal(events.length, 3);
  assert.equal(events[0]?.kind, "interactive");
  assert.equal(events[1]?.kind, "interactive");
  assert.equal(events[2]?.kind, "unsupported");

  // Clamping enforces Meta limits strictly
  const btnPayload = buildButtonsPayload("919999999999", {
    body: "x".repeat(1500),
    buttons: [
      { id: "1", title: "A very very long button title exceeding twenty chars" },
      { id: "2", title: "Two" },
      { id: "3", title: "Three" },
      { id: "4", title: "Dropped" },
    ],
  }) as { interactive: { body: { text: string }; action: { buttons: Array<{ reply: { title: string } }> } } };
  assert.equal(btnPayload.interactive.action.buttons.length, 3);
  assert.ok(btnPayload.interactive.body.text.length <= META_LIMITS.interactiveBodyMax);
  assert.ok(btnPayload.interactive.action.buttons[0]!.reply.title.length <= META_LIMITS.buttonTitleMax);

  const listPayload = buildListPayload("919999999999", {
    body: "Pick",
    buttonText: "Open very long list menu button",
    sections: [
      {
        rows: Array.from({ length: 14 }, (_, i) => ({
          id: `r-${i}`,
          title: `Row title very long number ${i}`,
          description: "d".repeat(90),
        })),
      },
    ],
  }) as { interactive: { action: { button: string; sections: Array<{ rows: Array<{ title: string; description: string }> }> } } };
  assert.equal(listPayload.interactive.action.sections[0]!.rows.length, 10);
  assert.ok(listPayload.interactive.action.button.length <= META_LIMITS.listButtonTextMax);
  assert.ok(listPayload.interactive.action.sections[0]!.rows[0]!.title.length <= META_LIMITS.listRowTitleMax);
  assert.ok(listPayload.interactive.action.sections[0]!.rows[0]!.description.length <= META_LIMITS.listRowDescMax);

  // Reminder digest auth + zero PII check
  assert.equal(isAuthorizedCronRequest(null, "cron-secret"), false);
  assert.equal(isAuthorizedCronRequest("Bearer wrong", "cron-secret"), false);
  assert.equal(isAuthorizedCronRequest("Bearer cron-secret", "cron-secret"), true);

  const sampleRecords = [
    {
      inmateId: "AI-MH-PU-CJ-0001",
      patientName: "SECRET NAME SHOULD NEVER APPEAR",
      hivStatus: "HIV+ Reactive",
      prisonFacility: "Pune Central Jail",
      district: "Pune",
      cxrDate: "2026-12-20",
      referralDate: "",
      diagnosisDate: "",
      derivedStatus: "pending_referral",
    } as InmateRecord,
  ];
  const digest = buildStateReminderDigest("MH", sampleRecords, NOW);
  assert.equal(digest.referralOverdue, 1);
  assert.equal(digest.deepLink, WHATSAPP_DEEP_LINK);
  assert.equal(digest.deepLink, "https://wa.me/918851478161?text=pending");
  const digestStr = JSON.stringify(digest);
  assert.ok(!digestStr.includes("SECRET NAME"));
  assert.ok(!digestStr.includes("Reactive"));

  const digestRouteSrc = fs.readFileSync(
    path.join(process.cwd(), "app/api/whatsapp/reminders/digest/route.ts"),
    "utf8"
  );
  assert.match(digestRouteSrc, /private, no-store/);
  assert.match(digestRouteSrc, /nosniff/);
  assert.match(digestRouteSrc, /status: 401/);
  assert.match(digestRouteSrc, /emailsSent:\s*0/);

  const storeSrc = fs.readFileSync(
    path.join(process.cwd(), "lib/whatsapp/store.ts"),
    "utf8"
  );
  assert.match(storeSrc, /process\.env\.WHATSAPP_STORE_DRIVER/);
  assert.ok(!storeSrc.includes("AUTH_STORE_DRIVER"), "store.ts must not couple to AUTH_STORE_DRIVER");
  assert.match(storeSrc, /https:\/\/www\.googleapis\.com\/auth\/datastore/);
  assert.match(storeSrc, /if \(res\.status === 404\) return null;/);

  const mwSrc = fs.readFileSync(path.join(process.cwd(), "middleware.ts"), "utf8");
  assert.ok(
    !mwSrc.includes("/api/whatsapp"),
    "middleware.ts matcher must not block /api/whatsapp/webhook or /api/whatsapp/reminders/digest"
  );
});
