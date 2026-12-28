import test from "node:test";
import assert from "node:assert/strict";
import {
  formatDisplayEmail,
  generateOtpCode,
  hashOtp,
  maskEmail,
  signSelectorToken,
  verifyOtpHash,
  verifySelectorToken,
} from "../lib/auth/crypto.ts";
import { LocalAuthStore } from "../lib/auth/store.ts";

test("generateOtpCode always produces a 6-digit string", () => {
  for (let i = 0; i < 25; i++) {
    const code = generateOtpCode();
    assert.match(code, /^\d{6}$/);
  }
});

test("maskEmail hides local-part PII while keeping domain", () => {
  assert.equal(maskEmail("rahul.k@allianceindia.org"), "r***k@allianceindia.org");
  assert.equal(maskEmail("ab@org.in"), "a***@org.in");
});

test("hashOtp & verifyOtpHash use salted+peppered timing-safe HMAC", () => {
  const hash = hashOtp("ch_1", "salt_a", "482913", "pepper_1");
  assert.equal(verifyOtpHash("ch_1", "salt_a", "482913", hash, "pepper_1"), true);
  assert.equal(verifyOtpHash("ch_1", "salt_a", "482914", hash, "pepper_1"), false);
  assert.equal(verifyOtpHash("ch_1", "salt_b", "482913", hash, "pepper_1"), false);
  assert.equal(verifyOtpHash("ch_1", "salt_a", "482913", hash, "pepper_2"), false);
});

test("signSelectorToken binds claims and rejects tampering or expiry", () => {
  const token = signSelectorToken(
    { email: "editor@allianceindia.org", designation: "SPM", state: "UP" },
    { secret: "sel-secret", nowMs: 10_000, ttlMs: 300_000 }
  );

  const ok = verifySelectorToken(token, { secret: "sel-secret", nowMs: 20_000 });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.claims.email, "editor@allianceindia.org");
    assert.equal(ok.claims.designation, "SPM");
    assert.equal(ok.claims.state, "UP");
  }

  const tampered = `${token.slice(0, -1)}${token.endsWith("a") ? "b" : "a"}`;
  const tamperedRes = verifySelectorToken(tampered, { secret: "sel-secret", nowMs: 20_000 });
  assert.equal(tamperedRes.ok, false);
  if (!tamperedRes.ok) {
    assert.equal(tamperedRes.reason, "INVALID_SIGNATURE");
  }

  // Within 5s clock-skew tolerance -> still valid
  assert.equal(
    verifySelectorToken(token, { secret: "sel-secret", nowMs: 312_000 }).ok,
    true
  );

  // Past TTL + skew -> EXPIRED
  const expiredRes = verifySelectorToken(token, { secret: "sel-secret", nowMs: 400_000 });
  assert.equal(expiredRes.ok, false);
  if (!expiredRes.ok) {
    assert.equal(expiredRes.reason, "EXPIRED");
  }
});

test("LocalAuthStore enforces 5-attempt lockout, TTL expiry, and atomic TOCTOU safety", async () => {
  const store = new LocalAuthStore({ persistPath: null });
  const hash = hashOtp("ch_lock", "s1", "123456", "pep");
  await store.putChallenge({
    challengeId: "ch_lock",
    email: "a@org.in",
    emailHash: "eh",
    designation: "SPM",
    state: "UP",
    allowedSheetIds: ["sa", "sb"],
    otpSalt: "s1",
    otpHash: hash,
    attempts: 0,
    maxAttempts: 5,
    createdAtMs: 1000,
    expiresAtMs: 301_000,
    consumedAtMs: null,
    requesterIpHash: "iph",
  });

  // 4 invalid attempts
  for (let i = 0; i < 4; i++) {
    const res = await store.verifyAndConsumeChallenge("ch_lock", () => false, 2000);
    assert.equal(res.status, "INVALID");
  }
  // 5th invalid attempt locks out immediately
  const fifth = await store.verifyAndConsumeChallenge("ch_lock", () => false, 2000);
  assert.equal(fifth.status, "LOCKED_OUT");

  // Even the valid code now fails
  const afterLock = await store.verifyAndConsumeChallenge("ch_lock", () => true, 2000);
  assert.equal(afterLock.status, "NOT_FOUND_OR_EXPIRED");

  // Concurrent TOCTOU verify test: only ONE winner allowed
  await store.putChallenge({
    challengeId: "ch_race",
    email: "a@org.in",
    emailHash: "eh",
    designation: "PM",
    state: null,
    allowedSheetIds: ["pm"],
    otpSalt: "s2",
    otpHash: hashOtp("ch_race", "s2", "654321", "pep"),
    attempts: 0,
    maxAttempts: 5,
    createdAtMs: 1000,
    expiresAtMs: 301_000,
    consumedAtMs: null,
    requesterIpHash: "iph",
  });

  const parallel = await Promise.all([
    store.verifyAndConsumeChallenge("ch_race", () => true, 2000),
    store.verifyAndConsumeChallenge("ch_race", () => true, 2000),
    store.verifyAndConsumeChallenge("ch_race", () => true, 2000),
  ]);
  const winners = parallel.filter((r) => r.status === "VERIFIED");
  assert.equal(winners.length, 1);

  // Rate limit test
  const r1 = await store.checkAndIncrementRateLimit("ip:1", 2, 60_000, 1000);
  const r2 = await store.checkAndIncrementRateLimit("ip:1", 2, 60_000, 2000);
  const r3 = await store.checkAndIncrementRateLimit("ip:1", 2, 60_000, 3000);
  assert.equal(r1.allowed, true);
  assert.equal(r2.allowed, true);
  assert.equal(r3.allowed, false);
  assert.ok(r3.retryAfterSec >= 1);
});

test("formatDisplayEmail returns unmasked emails by default and masks only when AUTH_MASK_EDITOR_EMAILS=true", () => {
  const prev = process.env.AUTH_MASK_EDITOR_EMAILS;
  try {
    delete process.env.AUTH_MASK_EDITOR_EMAILS;
    assert.equal(formatDisplayEmail("Rahul.K@AllianceIndia.org"), "rahul.k@allianceindia.org");

    process.env.AUTH_MASK_EDITOR_EMAILS = "false";
    assert.equal(formatDisplayEmail("Rahul.K@AllianceIndia.org"), "rahul.k@allianceindia.org");

    process.env.AUTH_MASK_EDITOR_EMAILS = "true";
    assert.equal(formatDisplayEmail("Rahul.K@AllianceIndia.org"), "r***k@allianceindia.org");
  } finally {
    if (prev === undefined) delete process.env.AUTH_MASK_EDITOR_EMAILS;
    else process.env.AUTH_MASK_EDITOR_EMAILS = prev;
  }
});
