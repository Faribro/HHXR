import assert from "node:assert/strict";
import test from "node:test";
import { resetMailerCircuitBreakers } from "../lib/auth/otpMailerPool.ts";
import {
  assertSafeOutboundEmail,
  buildOtpEmailContent,
  sendOtpViaTransactionalMailer,
  sendTransactionalEmail,
  type EmailDispatchLogEntry,
} from "../lib/email/transactionalMailer.ts";
import { sendReminderDigestEmail } from "../lib/whatsapp/reminders.ts";

const BASE_OTP = {
  toEmail: "editor@allianceindia.org",
  otp: "482910",
  designation: "SPM" as const,
  stateLabel: "MP",
  expiresMinutes: 5,
};

test("Pass 57.1: Primary Emitlo sends exact Bearer auth & payload and stops without calling Brevo or Apps Script", async () => {
  resetMailerCircuitBreakers();
  const seen: string[] = [];
  const logs: EmailDispatchLogEntry[] = [];

  const res = await sendOtpViaTransactionalMailer(BASE_OTP, {
    env: {
      EMITLO_API_KEY: "emitlo_test_secret_xyz",
      BREVO_API_KEY: "brevo_test_secret_abc",
      EMAIL_FROM_ADDRESS: "no-reply@notify.allianceindia.org",
      EMAIL_FROM_NAME: "SAMADHAAN HHXR",
    },
    logFn: (e) => logs.push(e),
    fetchFn: async (input, init) => {
      const url = String(input);
      seen.push(url);
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("authorization"), "Bearer emitlo_test_secret_xyz");
      const body = JSON.parse(String(init?.body));
      assert.equal(body.to, "editor@allianceindia.org");
      assert.match(body.text, /482910/);
      assert.match(body.text, /5 minutes/);
      return new Response(JSON.stringify({ id: "msg_1" }), { status: 202 });
    },
  });

  assert.equal(res.ok, true);
  assert.equal(res.provider, "emitlo");
  assert.equal(res.fallbackDepth, 0);
  assert.deepEqual(seen, ["https://api.emitlo.com/api/v1/messages"]);
  assert.equal(logs.length, 1);
  assert.equal(logs[0]?.provider, "emitlo");
  assert.equal(logs[0]?.category, "otp");
  assert.equal(logs[0]?.ok, true);
});

test("Pass 57.2: Emitlo 503 fails over to Brevo (api-key) and Brevo 429 fails over to Apps Script", async () => {
  resetMailerCircuitBreakers();
  const seen: string[] = [];
  const logs: EmailDispatchLogEntry[] = [];

  const res = await sendOtpViaTransactionalMailer(BASE_OTP, {
    env: {
      EMITLO_API_KEY: "emitlo_key_123",
      BREVO_API_KEY: "brevo_key_456",
      EMAIL_PROVIDER_ORDER: "emitlo,brevo,apps-script",
    },
    logFn: (e) => logs.push(e),
    appsScriptDeps: {
      devDryRun: false,
      endpoints: [
        { slotId: "as-slot-1", url: "https://script.example/slot1", secret: "hmac_sec" },
      ],
    },
    fetchFn: async (input, init) => {
      const url = String(input);
      seen.push(url);
      if (url.includes("emitlo")) {
        return new Response("down", { status: 503 });
      }
      if (url.includes("brevo")) {
        const headers = new Headers(init?.headers);
        assert.equal(headers.get("api-key"), "brevo_key_456");
        return new Response("rate limited", { status: 429 });
      }
      return new Response(
        JSON.stringify({ ok: true, senderSlotId: "as-slot-1", remainingQuota: 90 }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    },
  });

  assert.equal(res.ok, true);
  assert.equal(res.provider, "apps-script");
  assert.equal(res.senderSlotId, "as-slot-1");
  assert.equal(res.fallbackDepth, 2);
  assert.equal(seen.length, 3);
  assert.deepEqual(
    logs.map((l) => `${l.provider}:${l.ok}:${l.fallbackDepth}`),
    ["emitlo:false:0", "brevo:false:1", "apps-script:true:2"]
  );
});

test("Pass 57.3: Unset Emitlo & Brevo keys skip cleanly straight to Apps Script with zero errors", async () => {
  resetMailerCircuitBreakers();
  const seen: string[] = [];

  const res = await sendOtpViaTransactionalMailer(BASE_OTP, {
    env: {},
    logFn: () => {},
    appsScriptDeps: {
      devDryRun: false,
      endpoints: [
        { slotId: "as-only", url: "https://script.example/only", secret: "hmac_sec" },
      ],
    },
    fetchFn: async (input) => {
      seen.push(String(input));
      return new Response(
        JSON.stringify({ ok: true, senderSlotId: "as-only", remainingQuota: 50 }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    },
  });

  assert.equal(res.ok, true);
  assert.equal(res.provider, "apps-script");
  assert.equal(res.fallbackDepth, 0);
  assert.deepEqual(seen, ["https://script.example/only"]);
});

test("Pass 57.4: Pre-send PII guard blocks Aadhaar, mobile numbers, patient keys, and OTP tracking links", async () => {
  const aadhaar = assertSafeOutboundEmail({
    subject: "Summary",
    text: "Ref 1234 5678 9012 pending",
    html: "<p>test</p>",
    category: "digest",
  });
  assert.equal(aadhaar.ok, false);

  const mobile = assertSafeOutboundEmail({
    subject: "Alert",
    text: "Call 9876543210 now",
    html: "<p>test</p>",
    category: "digest",
  });
  assert.equal(mobile.ok, false);

  const keyLeak = assertSafeOutboundEmail({
    subject: "Dump",
    text: "inmateName: redacted",
    html: "<p>test</p>",
    category: "digest",
  });
  assert.equal(keyLeak.ok, false);

  const otpLink = assertSafeOutboundEmail({
    subject: "OTP",
    text: "Code 123456 https://track.example.com/click",
    html: "<p>Code 123456</p>",
    category: "otp",
  });
  assert.equal(otpLink.ok, false);

  const tpl = buildOtpEmailContent(BASE_OTP);
  assert.doesNotMatch(tpl.text, /https?:\/\/|<a\s/i);
  assert.doesNotMatch(tpl.html, /https?:\/\/|<a\s/i);

  // Official helpline allowed in morning digest
  const digestRes = await sendReminderDigestEmail(
    "spm@allianceindia.org",
    [
      {
        stateCode: "MP",
        referralOverdue: 5,
        resultOverdue: 2,
        attOverdue: 1,
        sampleCaseIds: ["MP-001"],
        topFacilities: [{ facility: "Bhopal Central Jail", overdue: 8 }],
        deepLink: "https://wa.me/918851478161?text=pending",
      },
    ],
    {
      env: { BREVO_API_KEY: "brevo_digest_key" },
      logFn: () => {},
      fetchFn: async () => new Response("{}", { status: 201 }),
    }
  );
  assert.equal(digestRes.ok, true);
  assert.equal(digestRes.provider, "brevo");

  // Guard blocks sendTransactionalEmail before calling fetch
  let fetchCalled = false;
  const blocked = await sendTransactionalEmail(
    {
      toEmail: "editor@allianceindia.org",
      subject: "Bad",
      text: "Aadhaar 123456789012",
      html: "<p>bad</p>",
      category: "digest",
    },
    {
      env: { EMITLO_API_KEY: "secret_should_never_send" },
      logFn: () => {},
      fetchFn: async () => {
        fetchCalled = true;
        return new Response("{}", { status: 200 });
      },
    }
  );
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reasonCode, "PII_GUARD_BLOCKED");
  assert.equal(fetchCalled, false);
});

test("Pass 57.5: Structured dispatch log leaks zero OTP digits, zero API keys, and zero recipient emails", async () => {
  resetMailerCircuitBreakers();
  const logs: EmailDispatchLogEntry[] = [];

  await sendOtpViaTransactionalMailer(BASE_OTP, {
    env: { EMITLO_API_KEY: "emitlo_ultra_secret_token_999" },
    logFn: (e) => logs.push(e),
    fetchFn: async () => new Response("{}", { status: 200 }),
  });

  const raw = JSON.stringify(logs);
  assert.doesNotMatch(raw, /482910/);
  assert.doesNotMatch(raw, /emitlo_ultra_secret_token_999/);
  assert.doesNotMatch(raw, /editor@allianceindia\.org/);
  assert.deepEqual(Object.keys(logs[0]!).sort(), [
    "category",
    "event",
    "fallbackDepth",
    "latencyMs",
    "ok",
    "provider",
    "statusCode",
    "timestamp",
  ]);
});
