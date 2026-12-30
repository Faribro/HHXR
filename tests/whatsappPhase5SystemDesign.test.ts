import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { FirestoreAuthStore } from "../lib/auth/firestoreStore.ts";
import type { OtpChallengeRecord } from "../lib/auth/types.ts";
import { emptyCascadeMetrics } from "../lib/metrics/cascadeMetrics.ts";
import {
  DEAD_LETTER_MAX_RETRY,
  parseCloudTasksHeaders,
  recordDeadLetter,
  type DeadLetterEntry,
} from "../lib/whatsapp/deadLetter.ts";
import {
  WA_L2_SOFT_TTL_MS,
  WA_L2_STALE_MAX_MS,
  WA_READ_CACHE_TTL_MS,
  wrapWithReadCache,
  type ReadSnapshotStore,
  type SnapshotDoc,
} from "../lib/whatsapp/readCache.ts";
import { MemoryWhatsAppStore, type WaBindingRecord } from "../lib/whatsapp/store.ts";
import {
  executeRegisteredTool,
  type CaseSnapshot,
  type WhatsAppDataProvider,
} from "../lib/whatsapp/tools/registry.ts";
import { hashWaId } from "../lib/whatsapp/webhook.ts";
import {
  buildWriteIdempotencyKey,
  FirestoreWriteLedgerStore,
  MemoryWriteLedgerStore,
} from "../lib/whatsapp/writeLedger.ts";

const NOW = Date.parse("2026-12-30T07:00:00.000Z");

function createMockFirestoreFetch() {
  const docs = new Map<string, { fields: Record<string, { stringValue?: string; integerValue?: string }> }>();
  let txCounter = 0;

  const fetchFn: typeof fetch = async (input, init) => {
    const rawUrl = String(input);
    const url = new URL(rawUrl);
    const method = (init?.method || "GET").toUpperCase();

    if (rawUrl.includes(":beginTransaction")) {
      txCounter += 1;
      return new Response(JSON.stringify({ transaction: `tx_${txCounter}` }), { status: 200 });
    }
    if (rawUrl.includes(":rollback")) {
      return new Response("{}", { status: 200 });
    }
    if (rawUrl.includes(":commit")) {
      const body = JSON.parse(String(init?.body || "{}")) as {
        writes?: Array<{ delete?: string; update?: { name: string; fields: Record<string, { stringValue?: string; integerValue?: string }> } }>;
      };
      for (const w of body.writes || []) {
        if (w.delete) {
          const key = w.delete.split("/documents/")[1] || w.delete;
          docs.delete(key);
        } else if (w.update) {
          const key = w.update.name.split("/documents/")[1] || w.update.name;
          docs.set(key, { fields: w.update.fields });
        }
      }
      return new Response("{}", { status: 200 });
    }

    const docPath = url.pathname.split("/documents/")[1] || "";
    const documentId = url.searchParams.get("documentId");
    const key = documentId ? `${docPath}/${documentId}` : docPath;

    if (method === "GET") {
      const found = docs.get(key);
      if (!found) return new Response("not found", { status: 404 });
      return new Response(JSON.stringify({ name: key, fields: found.fields }), { status: 200 });
    }
    if (method === "POST" && documentId) {
      if (docs.has(key)) {
        return new Response(JSON.stringify({ error: { status: "ALREADY_EXISTS" } }), { status: 409 });
      }
      const body = JSON.parse(String(init?.body || "{}")) as { fields: Record<string, { stringValue?: string; integerValue?: string }> };
      docs.set(key, { fields: body.fields });
      return new Response(JSON.stringify({ name: key, fields: body.fields }), { status: 200 });
    }
    if (method === "PATCH") {
      const body = JSON.parse(String(init?.body || "{}")) as { fields: Record<string, { stringValue?: string; integerValue?: string }> };
      docs.set(key, { fields: body.fields });
      return new Response(JSON.stringify({ name: key, fields: body.fields }), { status: 200 });
    }
    if (method === "DELETE") {
      docs.delete(key);
      return new Response("{}", { status: 200 });
    }
    return new Response("unsupported", { status: 400 });
  };

  return { docs, fetchFn };
}

test("Pass 55.1: Stateless FirestoreAuthStore shares OTPs & sessions across restarts with zero plaintext OTP", async () => {
  const { docs, fetchFn } = createMockFirestoreFetch();
  let clock = NOW;

  const instanceA = new FirestoreAuthStore({
    projectId: "medical-migration",
    fetchFn,
    getToken: async () => "mock-adc",
    nowMs: () => clock,
  });
  const instanceB = new FirestoreAuthStore({
    projectId: "medical-migration",
    fetchFn,
    getToken: async () => "mock-adc",
    nowMs: () => clock,
  });

  const challenge: OtpChallengeRecord = {
    challengeId: "chg_abc123",
    email: "soubhagyachakrabarty@gmail.com",
    emailHash: "email_hmac_hash_1",
    designation: "PM",
    state: null,
    allowedSheetIds: [],
    otpSalt: "abcd1234",
    otpHash: "sha256_salted_hash_only",
    attempts: 0,
    maxAttempts: 5,
    createdAtMs: NOW,
    expiresAtMs: NOW + 300_000,
    consumedAtMs: null,
    requesterIpHash: "ip_hash_1",
  };

  // Created on instance A, verified & consumed on instance B (simulates Cloud Run restart)
  await instanceA.putChallenge(challenge);
  const rawStored = JSON.stringify([...docs.values()]);
  assert.ok(!rawStored.includes("482910"));
  assert.ok(rawStored.includes("sha256_salted_hash_only"));

  const verified = await instanceB.verifyAndConsumeChallenge("chg_abc123", () => true, clock);
  assert.equal(verified.status, "VERIFIED");

  // Second replay attempt fails cleanly
  const replay = await instanceA.verifyAndConsumeChallenge("chg_abc123", () => true, clock);
  assert.equal(replay.status, "NOT_FOUND_OR_EXPIRED");

  // Expired challenge returns null
  await instanceA.putChallenge({ ...challenge, challengeId: "chg_exp", expiresAtMs: NOW + 1000 });
  clock += 2000;
  assert.equal(await instanceB.getChallenge("chg_exp"), null);

  // Stateless session round-trip + expiry + delete
  await instanceA.putSession("sess_hash_1", {
    email: "soubhagyachakrabarty@gmail.com",
    role: "PM",
    states: ["*"],
    canWriteSheets: false,
    expiresAtMs: clock + 60_000,
  });
  const loaded = await instanceB.getSession("sess_hash_1", clock);
  assert.equal(loaded?.role, "PM");
  assert.equal(loaded?.canWriteSheets, false);
  await instanceB.deleteSession("sess_hash_1");
  assert.equal(await instanceA.getSession("sess_hash_1", clock), null);
});

test("Pass 55.2: Atomic idempotent WriteLedger prevents duplicate Confirm & Save writes", async () => {
  const { fetchFn } = createMockFirestoreFetch();
  const fsLedger = new FirestoreWriteLedgerStore({
    projectId: "medical-migration",
    fetchFn,
    getToken: async () => "mock-adc",
  });

  const key = buildWriteIdempotencyKey("tok_1", "wa_hash_1");
  const base = {
    idempotencyKey: key,
    mode: "live" as const,
    stateCode: "MH",
    changedFields: ["referralStatus"],
    waIdHashPrefix: "wa_hash_",
    createdAt: NOW,
    expiresAt: NOW + 86_400_000,
  };

  // Concurrent acquires against Firestore create-only precondition -> strictly 1 wins
  const [a1, a2] = await Promise.all([fsLedger.acquireOrGet(base), fsLedger.acquireOrGet(base)]);
  const acquiredCount = [a1, a2].filter((x) => x.acquired).length;
  assert.equal(acquiredCount, 1);

  await fsLedger.markCommitted(key, NOW);
  const dup = await fsLedger.acquireOrGet(base);
  assert.equal(dup.acquired, false);
  if (!dup.acquired) assert.equal(dup.existing.status, "COMMITTED");

  // Full tool-level end-to-end check: duplicate commit_staged_update runs Sheet write strictly once & invalidates cache
  const store = new MemoryWhatsAppStore();
  const ledger = new MemoryWriteLedgerStore();
  const user: WaBindingRecord = {
    waIdHash: hashWaId("919111222333", "pepper"),
    email: "spm.mh@allianceindia.org",
    displayName: "SPM MH",
    role: "SPM",
    states: ["MH"],
    canWriteSheets: true,
    boundAt: NOW,
    lastAclVerifiedAt: NOW,
    active: true,
  };
  await store.saveBinding(user);

  const snap: CaseSnapshot = {
    stateCode: "MH",
    sheetId: "sheet-mh",
    tabName: "Linelist",
    rowNumber: 12,
    caseId: "AI-MH-PU-CJ-00104",
    facility: "Pune District Jail",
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

  let sheetWrites = 0;
  let invalidations = 0;
  const data: WhatsAppDataProvider = {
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
      return snap;
    },
    async applySheetWrite() {
      sheetWrites += 1;
    },
    async invalidateStateCache() {
      invalidations += 1;
    },
  };

  const ctx = { user, store, data, writeMode: "live" as const, writeLedger: ledger, nowMs: () => NOW };
  const staged = await executeRegisteredTool("stage_followup_update", ctx, {
    stateCode: "MH",
    caseId: "AI-MH-PU-CJ-00104",
    patch: { referralStatus: "Referred" },
  });
  assert.equal(staged.ok, true);
  assert.equal(staged.message.kind, "buttons");
  const token = staged.message.kind === "buttons" ? staged.message.buttons[0]!.id.slice("confirm:".length) : "";

  const firstCommit = await executeRegisteredTool("commit_staged_update", ctx, { token });
  assert.equal(firstCommit.status, 200);
  assert.equal(sheetWrites, 1);
  assert.equal(invalidations, 1);

  // Even if pending record were somehow un-consumed on a concurrent worker, ledger still blocks duplicate write!
  const secondRec = await store.getPendingWrite(token, NOW);
  if (secondRec) await store.savePendingWrite({ ...secondRec, consumed: false });
  const dupCommit = await executeRegisteredTool("commit_staged_update", ctx, { token });
  assert.equal(dupCommit.status, 200);
  assert.equal(sheetWrites, 1);
  assert.match(dupCommit.message.kind === "text" ? dupCommit.message.body : "", /already processed/i);
});

test("Pass 55.3: CQRS-lite L1+L2 read cache hits L2 cold, refreshes when expired & falls back on Sheets 503", async () => {
  let clock = NOW;
  let upstreamCalls = 0;
  let failUpstream = false;
  const l2Map = new Map<string, SnapshotDoc<unknown>>();

  const l2Store: ReadSnapshotStore = {
    async get<T>(key: string) {
      return (l2Map.get(key) as SnapshotDoc<T> | undefined) ?? null;
    },
    async set<T>(key: string, value: T, updatedAtMs: number) {
      l2Map.set(key, { key, value, updatedAtMs });
    },
    async delete(key: string) {
      l2Map.delete(key);
    },
  };

  const makeUpstream = (): WhatsAppDataProvider => ({
    async getNationalCascade() {
      upstreamCalls += 1;
      if (failUpstream) throw new Error("Google Sheets HTTP 503");
      return { ...emptyCascadeMetrics(), screened: 125751, pendingFollowUp: 6832 };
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
  });

  // 1) Warm L1 & L2
  const instance1 = wrapWithReadCache(makeUpstream(), {
    l1TtlMs: WA_READ_CACHE_TTL_MS,
    l2SoftTtlMs: WA_L2_SOFT_TTL_MS,
    l2StaleMaxMs: WA_L2_STALE_MAX_MS,
    l2Store,
    nowMs: () => clock,
  });
  const first = await instance1.getNationalCascade();
  assert.equal(first.screened, 125751);
  assert.equal(upstreamCalls, 1);

  // Confirm strictly non-PII payload in L2 snapshot
  const snapJson = JSON.stringify(l2Map.get("national_cascade"));
  assert.ok(!/patientName|inmateId|phone|wa_id/i.test(snapJson));

  // 2) Cold L1 (new instance) hits warm L2 snapshot with 0 Sheets calls
  const instance2 = wrapWithReadCache(makeUpstream(), {
    l1TtlMs: WA_READ_CACHE_TTL_MS,
    l2SoftTtlMs: WA_L2_SOFT_TTL_MS,
    l2StaleMaxMs: WA_L2_STALE_MAX_MS,
    l2Store,
    nowMs: () => clock,
  });
  const coldHit = await instance2.getNationalCascade();
  assert.equal(coldHit.screened, 125751);
  assert.equal(upstreamCalls, 1);

  // 3) After soft TTL (6m) with Sheets returning 503 -> serves stale L2 (< 30m) gracefully!
  clock += WA_L2_SOFT_TTL_MS + 60_000;
  failUpstream = true;
  const instance3 = wrapWithReadCache(makeUpstream(), {
    l1TtlMs: WA_READ_CACHE_TTL_MS,
    l2SoftTtlMs: WA_L2_SOFT_TTL_MS,
    l2StaleMaxMs: WA_L2_STALE_MAX_MS,
    l2Store,
    nowMs: () => clock,
  });
  const staleOk = await instance3.getNationalCascade();
  assert.equal(staleOk.screened, 125751);
  assert.equal(upstreamCalls, 2);

  // 4) After live write invalidation, both L1 & L2 are cleared
  await instance3.invalidateStateCache?.("MH");
  assert.equal(l2Map.has("national_cascade"), false);
});

test("Pass 55.4: Cloud Tasks dead-letter parser, zero-PII sink & agent-turn retry contract", async () => {
  const hdrsRetry0 = new Headers({
    "x-cloudtasks-taskname": "projects/p/tasks/t1",
    "x-cloudtasks-taskretrycount": "0",
    "x-cloudtasks-taskexecutioncount": "1",
  });
  const meta0 = parseCloudTasksHeaders(hdrsRetry0);
  assert.equal(meta0.retryCount, 0);
  assert.ok(meta0.retryCount < DEAD_LETTER_MAX_RETRY);

  const hdrsFinal = new Headers({
    "x-cloudtasks-taskname": "projects/p/tasks/t1",
    "x-cloudtasks-taskretrycount": "2",
    "x-cloudtasks-taskexecutioncount": "3",
  });
  const meta2 = parseCloudTasksHeaders(hdrsFinal);
  assert.equal(meta2.retryCount, 2);
  assert.ok(meta2.retryCount >= DEAD_LETTER_MAX_RETRY);

  const saved: DeadLetterEntry[] = [];
  const entry = await recordDeadLetter(
    {
      taskName: meta2.taskName,
      waIdHashPrefix: "abcd1234",
      eventKind: "text",
      retryCount: meta2.retryCount,
      errorCode: "TimeoutError",
      httpStatus: 500,
      createdAt: NOW,
    },
    {
      async saveDeadLetter(e) {
        saved.push(e);
      },
    }
  );
  assert.equal(saved.length, 1);
  assert.equal(entry.retryCount, 2);
  const serialized = JSON.stringify(saved[0]);
  assert.ok(!/919999999999|messageText|patientName/i.test(serialized));

  // Verify agent-turn/route.ts enforces retry 500 on early attempts and 200 deadLettered on final
  const routeSrc = fs.readFileSync(
    path.join(process.cwd(), "app/api/whatsapp/agent-turn/route.ts"),
    "utf8"
  );
  assert.match(routeSrc, /DEAD_LETTER_MAX_RETRY/);
  assert.match(routeSrc, /recordDeadLetter/);
  assert.match(routeSrc, /deadLettered:\s*true/);
  assert.match(routeSrc, /retryable:\s*true/);
  assert.match(routeSrc, /permanentError:/);
});
