import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  buildBeamReplyText,
  createBoundedDedupeSet,
  extractInboundTextMessages,
  verifyMetaSignature,
  verifyMetaWebhookChallenge,
} from "../lib/whatsapp/webhook.ts";

function signBody(body: string, secret: string): string {
  return (
    "sha256=" +
    crypto.createHmac("sha256", secret.trim()).update(body, "utf8").digest("hex")
  );
}

test("verifyMetaWebhookChallenge validates subscribe mode, exact token, and trims whitespace", () => {
  const okParams = new URLSearchParams({
    "hub.mode": "subscribe",
    "hub.verify_token": "abc123verify",
    "hub.challenge": "beam_test_20261229",
  });
  assert.deepEqual(verifyMetaWebhookChallenge(okParams, "  abc123verify\r\n"), {
    ok: true,
    challenge: "beam_test_20261229",
  });

  const wrongToken = new URLSearchParams({
    "hub.mode": "subscribe",
    "hub.verify_token": "wrong",
    "hub.challenge": "beam_test_20261229",
  });
  assert.deepEqual(verifyMetaWebhookChallenge(wrongToken, "abc123verify"), { ok: false });

  const wrongMode = new URLSearchParams({
    "hub.mode": "unsubscribe",
    "hub.verify_token": "abc123verify",
    "hub.challenge": "beam_test_20261229",
  });
  assert.deepEqual(verifyMetaWebhookChallenge(wrongMode, "abc123verify"), { ok: false });

  assert.deepEqual(verifyMetaWebhookChallenge(okParams, ""), { ok: false });
});

test("verifyMetaSignature enforces exact HMAC-SHA256 over unmodified raw bytes", () => {
  const secret = "meta_app_secret_sample_value";
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [] });
  const validSig = signBody(body, secret);

  assert.equal(verifyMetaSignature(body, validSig, secret), true);
  assert.equal(verifyMetaSignature(body, validSig, `  ${secret}\r\n`), true);
  assert.equal(verifyMetaSignature(body, null, secret), false);
  assert.equal(verifyMetaSignature(body, "", secret), false);
  assert.equal(verifyMetaSignature(body, `sha1=${validSig.slice(7)}`, secret), false);
  assert.equal(verifyMetaSignature(`${body} `, validSig, secret), false);
  assert.equal(verifyMetaSignature(body, validSig, "different_secret"), false);
  assert.equal(verifyMetaSignature(body, validSig, ""), false);
});

test("extractInboundTextMessages ignores statuses[] and non-text messages cleanly", () => {
  const statusOnly = {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "waba-1",
        changes: [
          {
            field: "messages",
            value: {
              statuses: [{ id: "wamid.status1", status: "delivered" }],
            },
          },
        ],
      },
    ],
  };
  assert.deepEqual(extractInboundTextMessages(statusOnly), []);

  const mixed = {
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              messages: [
                {
                  id: "wamid.img1",
                  from: "919999999999",
                  type: "image",
                  timestamp: "1700000000",
                },
                {
                  id: "wamid.txt1",
                  from: "919999999999",
                  type: "text",
                  timestamp: "1700000001",
                  text: { body: "  PING  " },
                },
              ],
            },
          },
        ],
      },
    ],
  };
  assert.deepEqual(extractInboundTextMessages(mixed), [
    {
      messageId: "wamid.txt1",
      from: "919999999999",
      text: "  PING  ",
      timestamp: "1700000001",
    },
  ]);
});

test("createBoundedDedupeSet suppresses duplicates and evicts oldest past cap", () => {
  const dedupe = createBoundedDedupeSet(3);
  assert.equal(dedupe.hasAndAdd("m1"), false);
  assert.equal(dedupe.hasAndAdd("m1"), true); // duplicate suppressed
  assert.equal(dedupe.hasAndAdd("m2"), false);
  assert.equal(dedupe.hasAndAdd("m3"), false);
  assert.equal(dedupe.size(), 3);
  assert.equal(dedupe.hasAndAdd("m4"), false); // evicts m1
  assert.equal(dedupe.size(), 3);
  assert.equal(dedupe.hasAndAdd("m1"), false); // evicted m1 is treated as new
});

test("buildBeamReplyText returns exact Phase 0 replies and route upholds security rules", () => {
  const live = "SAMADHAAN HHXR beam live. Webhook + HMAC signature verified.";
  const fallback =
    "SAMADHAAN HHXR webhook received your message. Reply 'ping' to test the live beam.";
  assert.equal(buildBeamReplyText("ping"), live);
  assert.equal(buildBeamReplyText("  Hi "), live);
  assert.equal(buildBeamReplyText("HELLO"), live);
  assert.equal(buildBeamReplyText("test"), live);
  assert.equal(buildBeamReplyText("status please"), fallback);

  const routeSrc = fs.readFileSync(
    path.join(process.cwd(), "app/api/whatsapp/webhook/route.ts"),
    "utf8"
  );
  assert.match(routeSrc, /runtime = "nodejs"/);
  assert.match(routeSrc, /dynamic = "force-dynamic"/);
  assert.match(routeSrc, /private, no-store/);
  assert.match(routeSrc, /nosniff/);
  assert.match(routeSrc, /await req\.text\(\)/);

  const clientSrc = fs.readFileSync(
    path.join(process.cwd(), "lib/whatsapp/client.ts"),
    "utf8"
  );
  assert.match(clientSrc, /timeoutMs:\s*cfg\?\.timeoutMs\s*\?\?\s*4000/);
  assert.match(clientSrc, /AbortSignal\.timeout\(timeoutMs\)/);

  const mwSrc = fs.readFileSync(path.join(process.cwd(), "middleware.ts"), "utf8");
  assert.ok(
    !mwSrc.includes("/api/whatsapp"),
    "middleware.ts matcher must not block /api/whatsapp/webhook behind NextAuth"
  );
});
