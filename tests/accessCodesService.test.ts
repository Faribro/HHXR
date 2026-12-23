import assert from "node:assert/strict";
import test from "node:test";
import {
  buildPublicLockOptions,
  resolveSessionRole,
  sha256Hex,
  verifyAccessCodeAgainstRecords,
  type AccessCodeRecord,
} from "../lib/accessCodesService.ts";
import {
  buildRateLimitKey,
  checkUnlockRateLimit,
  recordUnlockFailure,
  resetUnlockRateLimit,
} from "../lib/unlockRateLimiter.ts";

const SAMPLE_RECORDS: AccessCodeRecord[] = [
  {
    stateCode: "MP",
    stateName: "Madhya Pradesh",
    accessScope: "STATE_WORKSPACE",
    secretStateCode: "HHXR-MP-7K4M",
    codeHashSha256: sha256Hex("HHXR-MP-7K4M"),
    status: "ACTIVE",
  },
  {
    stateCode: "MH",
    stateName: "Maharashtra",
    accessScope: "STATE_WORKSPACE",
    secretStateCode: "482910",
    codeHashSha256: sha256Hex("482910"),
    status: "INACTIVE",
  },
  {
    stateCode: "ALL",
    stateName: "All States (National PM)",
    accessScope: "PM_CONSOLIDATED",
    secretStateCode: "HHXR-ALL-9900",
    codeHashSha256: sha256Hex("HHXR-ALL-9900"),
    status: "ACTIVE",
  },
];

test("verifyAccessCodeAgainstRecords validates exact, lowercase, prefix-stripped, and rejects inactive", () => {
  assert.equal(
    verifyAccessCodeAgainstRecords(SAMPLE_RECORDS, "MP", "HHXR-MP-7K4M").valid,
    true
  );
  assert.equal(
    verifyAccessCodeAgainstRecords(SAMPLE_RECORDS, "mp", "  hhxr-mp-7k4m  ").valid,
    true
  );
  // Prefix-stripped suffix entered on keypad
  assert.equal(
    verifyAccessCodeAgainstRecords(SAMPLE_RECORDS, "MP", "7K4M").valid,
    true
  );
  assert.equal(
    verifyAccessCodeAgainstRecords(SAMPLE_RECORDS, "MP", "WRONG").valid,
    false
  );
  // Inactive state rejected even with valid code
  const inactiveRes = verifyAccessCodeAgainstRecords(SAMPLE_RECORDS, "MH", "482910");
  assert.equal(inactiveRes.valid, false);
  if (!inactiveRes.valid) {
    assert.equal(inactiveRes.reason, "STATE_INACTIVE");
  }
});

test("buildPublicLockOptions strips all secret codes, hashes, and pruned designations", () => {
  const pub = buildPublicLockOptions(
    SAMPLE_RECORDS,
    [
      { code: "PM", label: "Project Manager (PM)", defaultScope: "PM_CONSOLIDATED" },
      { code: "SPM", label: "State Programme Manager (SPM)", defaultScope: "STATE_WORKSPACE" },
      { code: "ME", label: "M&E Officer (ME)", defaultScope: "STATE_WORKSPACE" },
      { code: "MO", label: "Medical Officer (MO)", defaultScope: "STATE_WORKSPACE" },
      { code: "ORW", label: "Outreach Worker (ORW)", defaultScope: "STATE_WORKSPACE" },
      { code: "LEAD", label: "Program Lead (LEAD)", defaultScope: "PM_CONSOLIDATED" },
      { code: "OTHER", label: "Authorized Personnel (OTHER)", defaultScope: "STATE_WORKSPACE" },
    ],
    "dev_fallback"
  );
  // Only ACTIVE rows returned
  assert.equal(pub.states.length, 2);
  assert.deepEqual(
    pub.designations.map((d) => d.code),
    ["PM", "SPM", "ME"]
  );
  const serialized = JSON.stringify(pub);
  assert.equal(serialized.includes("7K4M"), false);
  assert.equal(serialized.includes("9900"), false);
  assert.equal(serialized.includes("codeHashSha256"), false);
  assert.equal(serialized.includes("secretStateCode"), false);
});

test("unlockRateLimiter enforces 5-attempt lockout and resets on success", () => {
  const key = buildRateLimitKey("127.0.0.99", "MP");
  resetUnlockRateLimit(key);
  const t0 = 1_700_000_000_000;

  assert.equal(checkUnlockRateLimit(key, t0).allowed, true);
  for (let i = 1; i <= 4; i++) {
    const r = recordUnlockFailure(key, t0 + i * 1000);
    assert.equal(r.allowed, true);
    assert.equal(r.remainingAttempts, 5 - i);
  }
  const locked = recordUnlockFailure(key, t0 + 5000);
  assert.equal(locked.allowed, false);
  assert.equal(locked.remainingAttempts, 0);
  assert.ok(locked.retryAfterSeconds > 0);

  resetUnlockRateLimit(key);
  assert.equal(checkUnlockRateLimit(key, t0 + 6000).allowed, true);
});

test("resolveSessionRole routes PM_CONSOLIDATED to /dashboard/pm and states to /dashboard/[code]", () => {
  const pm = resolveSessionRole(SAMPLE_RECORDS[2]!, "PM");
  assert.equal(pm.role, "PM");
  assert.equal(pm.roleLabel, "PM · NATIONAL");
  assert.equal(pm.redirectUrl, "/dashboard/pm");

  const mp = resolveSessionRole(SAMPLE_RECORDS[0]!, "ME");
  assert.equal(mp.role, "ME");
  assert.equal(mp.roleLabel, "MP · ME");
  assert.equal(mp.redirectUrl, "/dashboard/MP");
});
