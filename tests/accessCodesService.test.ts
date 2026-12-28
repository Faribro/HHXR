import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  buildPublicLockOptions,
  parseAccessCodesSheetRows,
  resolveSessionRole,
  sha256Hex,
  validateRoleScope,
  verifyAccessCodeAgainstRecords,
  type AccessCodeRecord,
} from "../lib/accessCodesService.ts";
import {
  DEFAULT_DESIGNATION_CODE,
  filterWorkspaceStates,
  getRoleDesignations,
  getWorkspaceStates,
  isPmDesignation,
} from "../lib/lockTerminalModel.ts";
import {
  buildRateLimitKey,
  checkUnlockRateLimit,
  recordUnlockFailure,
  resetUnlockRateLimit,
} from "../lib/unlockRateLimiter.ts";

const SAMPLE_9_ROWS: AccessCodeRecord[] = [
  { stateCode: "GA", stateName: "Goa", accessScope: "STATE_WORKSPACE", codeHashSha256: sha256Hex("111111"), status: "ACTIVE", inputMode: "numeric", expectedLength: 6 },
  { stateCode: "GJ", stateName: "Gujarat", accessScope: "STATE_WORKSPACE", codeHashSha256: sha256Hex("222222"), status: "ACTIVE", inputMode: "numeric", expectedLength: 6 },
  { stateCode: "JK", stateName: "Jammu and Kashmir", accessScope: "STATE_WORKSPACE", codeHashSha256: sha256Hex("333333"), status: "ACTIVE", inputMode: "numeric", expectedLength: 6 },
  { stateCode: "MP", stateName: "Madhya Pradesh", accessScope: "STATE_WORKSPACE", codeHashSha256: sha256Hex("444444"), status: "ACTIVE", inputMode: "numeric", expectedLength: 6 },
  { stateCode: "MH", stateName: "Maharashtra", accessScope: "STATE_WORKSPACE", codeHashSha256: sha256Hex("555555"), status: "INACTIVE", inputMode: "numeric", expectedLength: 6 },
  { stateCode: "MN", stateName: "Manipur", accessScope: "STATE_WORKSPACE", codeHashSha256: sha256Hex("666666"), status: "ACTIVE", inputMode: "numeric", expectedLength: 6 },
  { stateCode: "MZ", stateName: "Mizoram", accessScope: "STATE_WORKSPACE", codeHashSha256: sha256Hex("777777"), status: "ACTIVE", inputMode: "numeric", expectedLength: 6 },
  { stateCode: "UK", stateName: "Uttarakhand", accessScope: "STATE_WORKSPACE", codeHashSha256: sha256Hex("888888"), status: "ACTIVE", inputMode: "numeric", expectedLength: 6 },
  { stateCode: "ALL", stateName: "All States (National PM)", accessScope: "PM_CONSOLIDATED", codeHashSha256: sha256Hex("999999"), status: "ACTIVE", inputMode: "numeric", expectedLength: 6 },
];

test("parseAccessCodesSheetRows dynamically parses 9+ state rows and shifted Designation_Options", () => {
  const sheetValues: unknown[][] = [
    ["SAMADHAAN OS HHXR Access Codes"],
    ["Generated for 6-digit numeric lock"],
    [],
    ["State_Code", "State_Name", "Access_Scope", "Secret_State_Code", "Code_Hash_SHA256", "Status"],
    ["GA", "Goa", "STATE_WORKSPACE", "", sha256Hex("111111"), "ACTIVE"],
    ["GJ", "Gujarat", "STATE_WORKSPACE", "", sha256Hex("222222"), "ACTIVE"],
    ["JK", "Jammu and Kashmir", "STATE_WORKSPACE", "", sha256Hex("333333"), "ACTIVE"],
    ["MP", "Madhya Pradesh", "STATE_WORKSPACE", "", sha256Hex("444444"), "ACTIVE"],
    ["MH", "Maharashtra", "STATE_WORKSPACE", "", sha256Hex("555555"), "ACTIVE"],
    ["MN", "Manipur", "STATE_WORKSPACE", "", sha256Hex("666666"), "ACTIVE"],
    ["MZ", "Mizoram", "STATE_WORKSPACE", "", sha256Hex("777777"), "ACTIVE"],
    ["UK", "Uttarakhand", "STATE_WORKSPACE", "", sha256Hex("888888"), "ACTIVE"],
    ["TR", "Tripura", "STATE_WORKSPACE", "", sha256Hex("123456"), "ACTIVE"], // 10th state row
    ["ALL", "All States (National PM)", "PM_CONSOLIDATED", "", sha256Hex("999999"), "ACTIVE"],
    [],
    [],
    ["Designation_Code", "Designation_Label", "Default_Scope"],
    ["PM", "Program Manager (PM)", "PM_CONSOLIDATED"],
    ["SPM", "State Programme Manager (SPM)", "STATE_WORKSPACE"],
    ["ME", "M&E Officer (ME)", "STATE_WORKSPACE"],
    ["MO", "Medical Officer (MO)", "STATE_WORKSPACE"],
  ];

  const parsed = parseAccessCodesSheetRows(sheetValues);
  assert.equal(parsed.records.length, 10);
  assert.equal(parsed.records[8]?.stateCode, "TR");
  assert.equal(parsed.records[9]?.stateCode, "ALL");
  assert.equal(parsed.records[0]?.inputMode, "numeric");
  assert.equal(parsed.records[0]?.expectedLength, 6);
  assert.deepEqual(
    parsed.designations.map((d) => d.code),
    ["PM", "SPM", "ME"]
  );
});

test("validateRoleScope & verifyAccessCodeAgainstRecords enforce strict role-to-scope binding", () => {
  assert.equal(validateRoleScope("PM", "ALL").ok, true);
  assert.equal(validateRoleScope("PM", "MP").ok, false);
  assert.equal(validateRoleScope("SPM", "MP").ok, true);
  assert.equal(validateRoleScope("ME", "GA").ok, true);
  assert.equal(validateRoleScope("SPM", "ALL").ok, false);
  assert.equal(validateRoleScope("ME", "ALL").ok, false);

  assert.equal(
    verifyAccessCodeAgainstRecords(SAMPLE_9_ROWS, "ALL", " 999 999 ", "PM").valid,
    true
  );
  assert.equal(
    verifyAccessCodeAgainstRecords(SAMPLE_9_ROWS, "MP", "444444", "SPM").valid,
    true
  );
  // PM rejected on single state even with right PIN
  const pmSingle = verifyAccessCodeAgainstRecords(SAMPLE_9_ROWS, "MP", "444444", "PM");
  assert.equal(pmSingle.valid, false);
  // SPM rejected on ALL even with right PIN
  const spmAll = verifyAccessCodeAgainstRecords(SAMPLE_9_ROWS, "ALL", "999999", "SPM");
  assert.equal(spmAll.valid, false);
  // Inactive state rejected
  const inactiveRes = verifyAccessCodeAgainstRecords(SAMPLE_9_ROWS, "MH", "555555", "SPM");
  assert.equal(inactiveRes.valid, false);
  if (!inactiveRes.valid) {
    assert.equal(inactiveRes.reason, "STATE_INACTIVE");
  }
});

test("buildPublicLockOptions strips secrets, sorts states A-Z, and defaults to numeric 6-digit", () => {
  const pub = buildPublicLockOptions(
    SAMPLE_9_ROWS,
    [
      { code: "PM", label: "Program Manager (PM)", defaultScope: "PM_CONSOLIDATED" },
      { code: "SPM", label: "State Programme Manager (SPM)", defaultScope: "STATE_WORKSPACE" },
      { code: "ME", label: "M&E Officer (ME)", defaultScope: "STATE_WORKSPACE" },
    ],
    "dev_fallback"
  );
  assert.equal(pub.states.length, 8); // 7 active states + ALL (MH is inactive)
  assert.equal(pub.states[0]?.stateCode, "GA");
  assert.equal(pub.states[pub.states.length - 1]?.stateCode, "ALL");
  assert.equal(pub.states[0]?.inputMode, "numeric");
  assert.equal(pub.states[0]?.expectedLength, 6);
  const serialized = JSON.stringify(pub);
  assert.equal(serialized.includes("codeHashSha256"), false);
  assert.equal(serialized.includes("secretStateCode"), false);
  assert.equal(serialized.includes("999999"), false);
});

test("lockTerminalModel excludes ALL from state dropdown, filters by name or code, and defaults to SPM", () => {
  assert.equal(DEFAULT_DESIGNATION_CODE, "SPM");
  assert.equal(isPmDesignation("PM"), true);
  assert.equal(isPmDesignation("SPM"), false);

  const pub = buildPublicLockOptions(SAMPLE_9_ROWS.map((r) => ({ ...r, status: "ACTIVE" })), [], "dev_fallback");
  const workspace = getWorkspaceStates(pub.states);
  assert.equal(workspace.length, 8);
  assert.equal(workspace.some((s) => s.stateCode === "ALL"), false);
  assert.deepEqual(
    filterWorkspaceStates(pub.states, "mah").map((s) => s.stateCode),
    ["MH"]
  );
  assert.deepEqual(
    filterWorkspaceStates(pub.states, "jk").map((s) => s.stateCode),
    ["JK"]
  );
  assert.deepEqual(
    filterWorkspaceStates(pub.states, "guj").map((s) => s.stateCode),
    ["GJ"]
  );
  assert.equal(filterWorkspaceStates(pub.states, "zzzz").length, 0);
  assert.deepEqual(
    getRoleDesignations(pub.designations).map((d) => d.code),
    ["PM", "SPM", "ME"]
  );
});

test("Default for State string does not appear in lock terminal files", () => {
  const files = [
    "components/hhxr/DiegeticLockTerminal.tsx",
    "components/hhxr/LockupGateExperience.tsx",
    "lib/accessCodesService.ts",
    "lib/lockTerminalModel.ts",
  ];
  for (const rel of files) {
    const content = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
    assert.equal(
      content.toLowerCase().includes("default for state"),
      false,
      `Found prohibited "Default for State" in ${rel}`
    );
  }
});

test("unlockRateLimiter enforces 5-attempt lockout and resets on success", () => {
  const key = buildRateLimitKey("127.0.0.99", "SPM:MP");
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
  const pm = resolveSessionRole(SAMPLE_9_ROWS[8]!, "PM");
  assert.equal(pm.role, "PM");
  assert.equal(pm.roleLabel, "PROGRAM MANAGER");
  assert.equal(pm.redirectUrl, "/dashboard/pm");

  const mp = resolveSessionRole(SAMPLE_9_ROWS[3]!, "ME");
  assert.equal(mp.role, "ME");
  assert.equal(mp.roleLabel, "MP · ME");
  assert.equal(mp.redirectUrl, "/dashboard/MP");
});
