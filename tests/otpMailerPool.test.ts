import test from "node:test";
import assert from "node:assert/strict";
import {
  dispatchOtpEmail,
  resetMailerCircuitBreakers,
} from "../lib/auth/otpMailerPool.ts";

test("dispatchOtpEmail sends body-signed JSON with zero auth headers and fails over cleanly", async () => {
  resetMailerCircuitBreakers();
  const seenUrls: string[] = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    seenUrls.push(url);
    const headers = new Headers(init?.headers);
    // Crucial Apps Script invariant: no Authorization or X-Signature headers
    assert.equal(headers.get("authorization"), null);
    assert.equal(headers.get("x-signature"), null);

    const body = JSON.parse(String(init?.body));
    assert.equal(body.version, "1");
    assert.ok(typeof body.timestampMs === "number");
    assert.ok(typeof body.nonce === "string" && body.nonce.length >= 16);
    assert.match(body.signature, /^[a-f0-9]{64}$/);

    // Slot 1: Google Sign-In HTML redirect trap
    if (url.includes("slot1")) {
      return new Response("<html>Sign in</html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      });
    }
    // Slot 2: Quota exhausted
    if (url.includes("slot2")) {
      return new Response(
        JSON.stringify({ ok: false, errorCode: "QUOTA_EXHAUSTED", retryable: true }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    // Slot 3: Success
    return new Response(
      JSON.stringify({ ok: true, senderSlotId: "slot3", remainingQuota: 42 }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };

  const res = await dispatchOtpEmail(
    {
      toEmail: "editor@allianceindia.org",
      otp: "123456",
      designation: "SPM",
      stateLabel: "UP",
      expiresMinutes: 5,
    },
    {
      devDryRun: false,
      fetchFn: mockFetch,
      endpoints: [
        { slotId: "slot1", url: "https://example.com/slot1", secret: "s1" },
        { slotId: "slot2", url: "https://example.com/slot2", secret: "s2" },
        { slotId: "slot3", url: "https://example.com/slot3", secret: "s3" },
      ],
    }
  );

  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.senderSlotId, "slot3");
    assert.equal(res.remainingQuota, 42);
  }
  assert.equal(seenUrls.length, 3);
});

test("dispatchOtpEmail devDryRun sink succeeds without leaking OTP", async () => {
  const res = await dispatchOtpEmail(
    {
      toEmail: "editor@allianceindia.org",
      otp: "998877",
      designation: "PM",
      stateLabel: "ALL",
      expiresMinutes: 5,
    },
    { devDryRun: true }
  );

  assert.equal(res.ok, true);
  assert.equal(JSON.stringify(res).includes("998877"), false);
  if (res.ok) {
    assert.equal(res.senderSlotId, "dev-local-sink");
  }
});

test("dispatchOtpEmail classifies non-PII reasonCode for auth, signature, and quota failures", async () => {
  resetMailerCircuitBreakers();
  const basePayload = {
    toEmail: "editor@allianceindia.org",
    otp: "112233",
    designation: "PM" as const,
    stateLabel: "ALL",
    expiresMinutes: 5,
  };

  // 403 HTML -> MAILER_AUTH_REQUIRED
  const authFail = await dispatchOtpEmail(basePayload, {
    devDryRun: false,
    endpoints: [{ slotId: "a1", url: "https://example.com/a1", secret: "s1" }],
    fetchFn: async () =>
      new Response("<html>forbidden</html>", {
        status: 403,
        headers: { "content-type": "text/html" },
      }),
  });
  assert.equal(authFail.ok, false);
  if (!authFail.ok) {
    assert.equal(authFail.reasonCode, "MAILER_AUTH_REQUIRED");
  }

  // INVALID_SIGNATURE -> MAILER_SIGNATURE_MISMATCH
  const sigFail = await dispatchOtpEmail(basePayload, {
    devDryRun: false,
    endpoints: [{ slotId: "a2", url: "https://example.com/a2", secret: "s2" }],
    fetchFn: async () =>
      new Response(
        JSON.stringify({ ok: false, errorCode: "INVALID_SIGNATURE", retryable: false }),
        { status: 200, headers: { "content-type": "application/json" } }
      ),
  });
  assert.equal(sigFail.ok, false);
  if (!sigFail.ok) {
    assert.equal(sigFail.reasonCode, "MAILER_SIGNATURE_MISMATCH");
  }

  // QUOTA_EXHAUSTED -> MAILER_QUOTA
  const quotaFail = await dispatchOtpEmail(basePayload, {
    devDryRun: false,
    endpoints: [{ slotId: "a3", url: "https://example.com/a3", secret: "s3" }],
    fetchFn: async () =>
      new Response(
        JSON.stringify({ ok: false, errorCode: "QUOTA_EXHAUSTED", retryable: true }),
        { status: 200, headers: { "content-type": "application/json" } }
      ),
  });
  assert.equal(quotaFail.ok, false);
  if (!quotaFail.ok) {
    assert.equal(quotaFail.reasonCode, "MAILER_QUOTA");
  }
});
