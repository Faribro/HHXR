import test from "node:test";
import assert from "node:assert/strict";
import { evaluateAuthorizedScope } from "../lib/auth/authorization.ts";
import { FirestoreAuthStore } from "../lib/auth/firestoreStore.ts";
import { LocalAuthStore } from "../lib/auth/store.ts";
import { hashOtp } from "../lib/auth/crypto.ts";

test("evaluateAuthorizedScope enforces cross-state 403 and viewer read-only 403", () => {
  // Unauthenticated -> 401
  const unauth = evaluateAuthorizedScope(null, { state: "GJ" });
  assert.equal(unauth.ok, false);
  if (!unauth.ok) assert.equal(unauth.status, 401);

  // SPM scoped to GJ requesting MP -> 403 FORBIDDEN_STATE
  const spmGj = {
    user: {
      role: "SPM",
      states: ["GJ"],
      isApproved: true,
      canWriteSheets: true,
      allowedSheetIds: ["gj-a", "gj-b"],
    },
  };
  const crossState = evaluateAuthorizedScope(spmGj, { state: "MP" });
  assert.equal(crossState.ok, false);
  if (!crossState.ok) {
    assert.equal(crossState.status, 403);
    assert.equal(crossState.code, "FORBIDDEN_STATE");
  }

  // Same state allowed
  assert.equal(evaluateAuthorizedScope(spmGj, { state: "GJ", requireWrite: true }).ok, true);

  // Disallowed sheetId -> 403 FORBIDDEN_SHEET
  const wrongSheet = evaluateAuthorizedScope(spmGj, { state: "GJ", sheetId: "mp-a" });
  assert.equal(wrongSheet.ok, false);
  if (!wrongSheet.ok) {
    assert.equal(wrongSheet.status, 403);
    assert.equal(wrongSheet.code, "FORBIDDEN_SHEET");
  }

  // Viewer-tier (canWriteSheets: false) -> allowed read, 403 on write
  const viewerGj = {
    user: {
      role: "ME",
      states: ["GJ"],
      isApproved: true,
      canWriteSheets: false,
      allowedSheetIds: ["gj-a", "gj-b"],
    },
  };
  assert.equal(evaluateAuthorizedScope(viewerGj, { state: "GJ" }).ok, true);
  const viewerWrite = evaluateAuthorizedScope(viewerGj, { state: "GJ", requireWrite: true });
  assert.equal(viewerWrite.ok, false);
  if (!viewerWrite.ok) {
    assert.equal(viewerWrite.status, 403);
    assert.equal(viewerWrite.code, "FORBIDDEN_READ_ONLY");
  }

  // PM allowed across states
  const pm = {
    user: { role: "PM", states: ["*"], isApproved: true, canWriteSheets: true },
  };
  assert.equal(evaluateAuthorizedScope(pm, { requiredRole: "PM", state: "MP" }).ok, true);

  // Unapproved -> 403
  const pending = {
    user: { role: "PM", states: ["*"], isApproved: false },
  };
  const pendingRes = evaluateAuthorizedScope(pending, { requiredRole: "PM" });
  assert.equal(pendingRes.ok, false);
  if (!pendingRes.ok) assert.equal(pendingRes.code, "NOT_APPROVED");
});

test("LocalAuthStore handles concurrent OTP race (only 1 winner)", async () => {
  const store = new LocalAuthStore({ persistPath: null });
  const cid = "ch_concurrent_40";
  await store.putChallenge({
    challengeId: cid,
    email: "u@org.in",
    emailHash: "eh",
    designation: "SPM",
    state: "GJ",
    allowedSheetIds: ["gj-a"],
    otpSalt: "s1",
    otpHash: hashOtp(cid, "s1", "445566", "pep"),
    attempts: 0,
    maxAttempts: 5,
    createdAtMs: 1000,
    expiresAtMs: 301_000,
    consumedAtMs: null,
    requesterIpHash: "iph",
  });

  const results = await Promise.all([
    store.verifyAndConsumeChallenge(cid, () => true, 2000),
    store.verifyAndConsumeChallenge(cid, () => true, 2000),
    store.verifyAndConsumeChallenge(cid, () => true, 2000),
    store.verifyAndConsumeChallenge(cid, () => true, 2000),
  ]);
  assert.equal(results.filter((r) => r.status === "VERIFIED").length, 1);
  assert.equal(results.filter((r) => r.status === "NOT_FOUND_OR_EXPIRED").length, 3);
});

test("FirestoreAuthStore transactionally enforces single-use consumption & 5-attempt lockout", async () => {
  const docs = new Map<string, Record<string, { stringValue?: string; integerValue?: string }>>();
  let txCounter = 0;

  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = (init?.method || "GET").toUpperCase();

    if (url.includes(":beginTransaction")) {
      txCounter += 1;
      return new Response(JSON.stringify({ transaction: `tx_${txCounter}` }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.includes(":rollback")) {
      return new Response("{}", { status: 200 });
    }
    if (url.includes(":commit")) {
      const body = JSON.parse(String(init?.body)) as {
        writes: Array<{
          delete?: string;
          update?: { name: string; fields: Record<string, { stringValue?: string; integerValue?: string }> };
        }>;
      };
      for (const w of body.writes) {
        if (w.delete) docs.delete(w.delete);
        if (w.update) docs.set(w.update.name, w.update.fields);
      }
      return new Response("{}", { status: 200 });
    }

    const cleanPath = url.replace("https://firestore.googleapis.com/v1/", "").split("?")[0];
    if (method === "PATCH") {
      const body = JSON.parse(String(init?.body)) as {
        fields: Record<string, { stringValue?: string; integerValue?: string }>;
      };
      docs.set(cleanPath, body.fields);
      return new Response(JSON.stringify({ fields: body.fields }), { status: 200 });
    }

    const existing = docs.get(cleanPath);
    if (!existing) return new Response("not found", { status: 404 });
    return new Response(JSON.stringify({ name: cleanPath, fields: existing }), { status: 200 });
  };

  const fsStore = new FirestoreAuthStore({
    projectId: "test-proj",
    collectionPrefix: "test_auth",
    fetchFn: mockFetch,
    getToken: async () => "tok",
    nowMs: () => 2000,
  });

  await fsStore.putChallenge({
    challengeId: "fs_ch1",
    email: "u@org.in",
    emailHash: "eh",
    designation: "PM",
    state: null,
    allowedSheetIds: ["pm"],
    otpSalt: "salt",
    otpHash: hashOtp("fs_ch1", "salt", "123456", "pep"),
    attempts: 0,
    maxAttempts: 5,
    createdAtMs: 1000,
    expiresAtMs: 301_000,
    consumedAtMs: null,
    requesterIpHash: "iph",
  });

  for (let i = 0; i < 4; i++) {
    const r = await fsStore.verifyAndConsumeChallenge("fs_ch1", () => false, 2000);
    assert.equal(r.status, "INVALID");
  }
  const locked = await fsStore.verifyAndConsumeChallenge("fs_ch1", () => false, 2000);
  assert.equal(locked.status, "LOCKED_OUT");

  const after = await fsStore.verifyAndConsumeChallenge("fs_ch1", () => true, 2000);
  assert.equal(after.status, "NOT_FOUND_OR_EXPIRED");
});
