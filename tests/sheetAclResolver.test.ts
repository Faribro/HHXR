import test from "node:test";
import assert from "node:assert/strict";
import {
  AclResolverError,
  clearSheetAclCache,
  evaluateDualSheetCoincidence,
  getSheetRolesCached,
  isExcludedServiceAccountEmail,
  normalizeDriveRole,
  resolveEditorAcls,
  toEditorDropdownOptions,
} from "../lib/auth/sheetAclResolver.ts";
import type { DriveNormalizedRole } from "../lib/auth/types.ts";

test("normalizeDriveRole maps Drive roles accurately", () => {
  assert.equal(normalizeDriveRole("owner"), "owner");
  assert.equal(normalizeDriveRole("organizer"), "owner");
  assert.equal(normalizeDriveRole("fileOrganizer"), "owner");
  assert.equal(normalizeDriveRole("writer"), "writer");
  assert.equal(normalizeDriveRole("commenter"), "commenter");
  assert.equal(normalizeDriveRole("reader"), "reader");
  assert.equal(normalizeDriveRole("unknown"), "none");
});

test("evaluateDualSheetCoincidence supports editor/viewer tiers, drift fail-closed, and SA exclusion", () => {
  const rolesA = new Map<string, DriveNormalizedRole>([
    ["both@allianceindia.org", "writer"],
    ["viewer@allianceindia.org", "reader"],
    ["only-a@allianceindia.org", "owner"],
    ["only-b@allianceindia.org", "reader"],
    ["medical-migration-sa@medical-migration.iam.gserviceaccount.com", "writer"],
  ]);
  const rolesB = new Map<string, DriveNormalizedRole>([
    ["both@allianceindia.org", "owner"],
    ["viewer@allianceindia.org", "commenter"],
    ["only-a@allianceindia.org", "none"],
    ["only-b@allianceindia.org", "writer"],
    ["medical-migration-sa@medical-migration.iam.gserviceaccount.com", "writer"],
  ]);

  const acls = evaluateDualSheetCoincidence({
    designation: "SPM",
    state: "UP",
    sheetAId: "sheet-a",
    sheetBId: "sheet-b",
    rolesA,
    rolesB,
    fetchedAtMs: 1000,
    allowPartialOtp: false,
  });

  // Service account excluded in-app (Drive ACL untouched)
  assert.equal(
    isExcludedServiceAccountEmail("medical-migration-sa@medical-migration.iam.gserviceaccount.com"),
    true
  );
  assert.equal(
    acls.find((a) => a.email.includes("medical-migration")),
    undefined
  );

  // Editor on both sheets
  const both = acls.find((a) => a.email === "both@allianceindia.org");
  assert.ok(both);
  assert.equal(both.reconciled, true);
  assert.equal(both.coincidenceStatus, "RECONCILED_EDITOR");
  assert.equal(both.accessTier, "EDITOR");
  assert.equal(both.canWriteSheets, true);
  assert.deepEqual(both.allowedSheetIds, ["sheet-a", "sheet-b"]);

  // Viewer on both sheets -> OTP eligible with canWriteSheets: false
  const viewer = acls.find((a) => a.email === "viewer@allianceindia.org");
  assert.ok(viewer);
  assert.equal(viewer.reconciled, true);
  assert.equal(viewer.coincidenceStatus, "RECONCILED_VIEWER");
  assert.equal(viewer.accessTier, "VIEWER");
  assert.equal(viewer.canWriteSheets, false);

  // Missing on Sheet B -> fail-closed when requireDualSheet/strict mode enabled
  const onlyA = acls.find((a) => a.email === "only-a@allianceindia.org");
  assert.ok(onlyA);
  assert.equal(onlyA.reconciled, false);
  assert.equal(onlyA.coincidenceStatus, "MISSING_ON_SHEET_B");
  assert.equal(onlyA.sheetAAccess, "EDITOR");
  assert.equal(onlyA.sheetBAccess, "NONE");
  assert.equal(onlyA.canWriteSheets, false);

  // Pass 39 default: EITHER Sheet A OR Sheet B user is OTP-eligible with scoped allowedSheetIds & drift warning
  const singleSheetAllowed = evaluateDualSheetCoincidence({
    designation: "SPM",
    state: "JK",
    sheetAId: "jk-a",
    sheetBId: "jk-b",
    rolesA: new Map<string, DriveNormalizedRole>([
      ["anilrawat11021982@gmail.com", "writer"],
      ["laxman.bhandari27@gmail.com", "writer"],
    ]),
    rolesB: new Map<string, DriveNormalizedRole>([
      ["soubhagyachakrabarty@gmail.com", "writer"],
    ]),
    fetchedAtMs: 1000,
    requireDualSheet: false,
  });
  assert.equal(singleSheetAllowed.length, 3);
  assert.equal(singleSheetAllowed.every((a) => a.reconciled), true);
  assert.deepEqual(
    singleSheetAllowed.find((a) => a.email === "anilrawat11021982@gmail.com")?.allowedSheetIds,
    ["jk-a"]
  );
  assert.deepEqual(
    singleSheetAllowed.find((a) => a.email === "soubhagyachakrabarty@gmail.com")?.allowedSheetIds,
    ["jk-b"]
  );

  // Reader on Sheet A + Writer on Sheet B -> RECONCILED_VIEWER (at least viewer on both, not editor on both)
  const onlyB = acls.find((a) => a.email === "only-b@allianceindia.org");
  assert.ok(onlyB);
  assert.equal(onlyB.reconciled, true);
  assert.equal(onlyB.coincidenceStatus, "RECONCILED_VIEWER");
  assert.equal(onlyB.canWriteSheets, false);

  // Unmasked by default (Pass 36D)
  const prevMask = process.env.AUTH_MASK_EDITOR_EMAILS;
  delete process.env.AUTH_MASK_EDITOR_EMAILS;
  try {
    const options = toEditorDropdownOptions(acls, { secret: "test-secret", nowMs: 1000 });
    assert.equal(options.some((o) => o.displayEmail === "both@allianceindia.org"), true);
    assert.equal(options.some((o) => o.displayEmail.includes("medical-migration")), false);
    assert.ok(options.some((o) => o.warningMessage && o.warningMessage.includes("Sheet B")));
  } finally {
    if (prevMask !== undefined) process.env.AUTH_MASK_EDITOR_EMAILS = prevMask;
  }
});

test("evaluateDualSheetCoincidence checks PM allowlist when configured", () => {
  const roles = new Map<string, DriveNormalizedRole>([
    ["pm1@allianceindia.org", "writer"],
    ["pm2@allianceindia.org", "owner"],
  ]);
  const acls = evaluateDualSheetCoincidence({
    designation: "PM",
    state: null,
    sheetAId: "pm-sheet",
    sheetBId: null,
    rolesA: roles,
    rolesB: new Map(),
    pmAllowlist: new Set(["pm1@allianceindia.org"]),
    fetchedAtMs: 2000,
  });

  assert.equal(acls.find((a) => a.email === "pm1@allianceindia.org")?.reconciled, true);
  assert.equal(
    acls.find((a) => a.email === "pm2@allianceindia.org")?.coincidenceStatus,
    "MISSING_ON_PM_SHEET"
  );
});

test("getSheetRolesCached paginates, filters deleted/expired/group/domain, and retries 429", async () => {
  clearSheetAclCache();
  let callCount = 0;
  const warnings: string[] = [];

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    callCount += 1;
    assert.ok(url.includes("supportsAllDrives=true"));
    assert.ok(url.includes("fields="));

    if (callCount === 1) {
      return new Response("rate limited", { status: 429 });
    }
    if (!url.includes("pageToken=p2")) {
      return new Response(
        JSON.stringify({
          nextPageToken: "p2",
          permissions: [
            { type: "user", role: "writer", emailAddress: "Alice@Org.in" },
            { type: "user", role: "writer", emailAddress: "deleted@org.in", deleted: true },
            {
              type: "user",
              role: "writer",
              emailAddress: "expired@org.in",
              expirationTime: "2020-01-01T00:00:00.000Z",
            },
            { type: "domain", role: "reader", domain: "org.in" },
            { type: "group", role: "writer", emailAddress: "grp@org.in" },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({
        permissions: [
          { type: "user", role: "owner", emailAddress: "bob@org.in" },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };

  const result = await getSheetRolesCached(
    "sheet-paginated",
    {
      fetchFn: mockFetch,
      getToken: async () => "fake-token",
      nowMs: () => Date.parse("2026-12-28T08:00:00.000Z"),
      sleepMs: async () => {},
      logger: { warn: (m) => warnings.push(m) },
    },
    { forceRefresh: true }
  );

  assert.equal(callCount, 3); // 429 + page1 + page2
  assert.equal(result.roles.get("alice@org.in"), "writer");
  assert.equal(result.roles.get("bob@org.in"), "owner");
  assert.equal(result.roles.has("deleted@org.in"), false);
  assert.equal(result.roles.has("expired@org.in"), false);
  assert.equal(result.roles.has("grp@org.in"), false);
  assert.ok(warnings.length >= 1);
});

test("resolveEditorAcls handles GJ dual-sheet lookup, missing manifest, and upstream 403/503", async () => {
  clearSheetAclCache();

  const gjManifest = {
    code: "GJ",
    name: "Gujarat",
    folderId: "gj-folder",
    folderUrl: "https://drive.google.com/drive/folders/gj-folder",
    spmTracker: { id: "gj-sheet-a", name: "GJ SPM", url: "https://docs.google.com/a" },
    pcTracker: { id: "gj-sheet-b", name: "GJ PC", url: "https://docs.google.com/b" },
    status: "connected" as const,
    lastSyncedAt: null,
  };

  const mockFetchOk: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("gj-sheet-a")) {
      return new Response(
        JSON.stringify({
          permissions: [
            { type: "user", role: "owner", emailAddress: "lead@allianceindia.org" },
            { type: "user", role: "writer", emailAddress: "onlya@allianceindia.org" },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response(
      JSON.stringify({
        permissions: [
          { type: "user", role: "writer", emailAddress: "lead@allianceindia.org" },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };

  const gjRes = await resolveEditorAcls("SPM", "GJ", {
    fetchFn: mockFetchOk,
    getToken: async () => "fake",
    getManifests: async () => [gjManifest],
    sleepMs: async () => {},
  });

  assert.equal(gjRes.state, "GJ");
  assert.equal(gjRes.acls.find((a) => a.email === "lead@allianceindia.org")?.reconciled, true);
  assert.equal(
    gjRes.acls.find((a) => a.email === "onlya@allianceindia.org")?.coincidenceStatus,
    "MISSING_ON_SHEET_B"
  );

  // Missing manifest fails closed with structured AclResolverError
  await assert.rejects(
    () =>
      resolveEditorAcls("SPM", "ZZ", {
        getManifests: async () => [gjManifest],
      }),
    (err: unknown) =>
      err instanceof AclResolverError &&
      err.errorCode === "STATE_MANIFEST_NOT_FOUND" &&
      err.httpStatus === 400
  );

  // Upstream 403 fails closed with 502 ACL_UPSTREAM_FORBIDDEN
  clearSheetAclCache();
  await assert.rejects(
    () =>
      resolveEditorAcls("SPM", "GJ", {
        fetchFn: async () => new Response("forbidden", { status: 403 }),
        getToken: async () => "fake",
        getManifests: async () => [gjManifest],
        sleepMs: async () => {},
      }),
    (err: unknown) =>
      err instanceof AclResolverError &&
      err.errorCode === "ACL_UPSTREAM_FORBIDDEN" &&
      err.httpStatus === 502
  );

  // Upstream 503 retries and fails closed with 503 ACL_UPSTREAM_UNAVAILABLE
  clearSheetAclCache();
  await assert.rejects(
    () =>
      resolveEditorAcls("SPM", "GJ", {
        fetchFn: async () => new Response("unavailable", { status: 503 }),
        getToken: async () => "fake",
        getManifests: async () => [gjManifest],
        sleepMs: async () => {},
      }),
    (err: unknown) =>
      err instanceof AclResolverError &&
      err.errorCode === "ACL_UPSTREAM_UNAVAILABLE" &&
      err.httpStatus === 503
  );
});

test("resolveEditorAcls for PM falls back to AUTH_PM_ALLOWLIST_EMAILS on 404 and fails closed with PM_ACL_EMPTY when unset", async () => {
  clearSheetAclCache();

  // Drive returns 404 (runtime SA not shared on PM sheet), allowlist configured -> returns reconciled PM editor
  const okRes = await resolveEditorAcls("PM", null, {
    getPmSheetId: () => "pm-sheet-id",
    pmAllowlistEmails: ["faridsayyed1010@gmail.com"],
    fetchFn: async () => new Response("not found", { status: 404 }),
    getToken: async () => "fake",
    sleepMs: async () => {},
  });
  assert.equal(okRes.acls.length, 1);
  assert.equal(okRes.acls[0].email, "faridsayyed1010@gmail.com");
  assert.equal(okRes.acls[0].reconciled, true);
  assert.equal(okRes.acls[0].canWriteSheets, false);

  // Pass 52D: Multiple allowlisted PM users all resolve cleanly with canWriteSheets: false
  clearSheetAclCache();
  const multiPmRes = await resolveEditorAcls("PM", null, {
    getPmSheetId: () => "pm-sheet-id",
    pmAllowlistEmails: [
      "faridsayyed1010@gmail.com",
      "soubhagyachakrabarty@gmail.com",
      "schakrabarty@allianceindia.org",
    ],
    fetchFn: async () => new Response("forbidden", { status: 403 }),
    getToken: async () => "fake",
    sleepMs: async () => {},
  });
  const pmEmails = multiPmRes.acls.map((a) => a.email).sort();
  assert.deepEqual(pmEmails, [
    "faridsayyed1010@gmail.com",
    "schakrabarty@allianceindia.org",
    "soubhagyachakrabarty@gmail.com",
  ]);
  assert.equal(multiPmRes.acls.every((a) => a.reconciled === true), true);
  assert.equal(multiPmRes.acls.every((a) => a.canWriteSheets === false), true);

  // Drive returns 404 and allowlist empty -> fails closed with PM_ACL_EMPTY (503)
  clearSheetAclCache();
  await assert.rejects(
    () =>
      resolveEditorAcls("PM", null, {
        getPmSheetId: () => "pm-sheet-id",
        pmAllowlistEmails: [],
        fetchFn: async () => new Response("not found", { status: 404 }),
        getToken: async () => "fake",
        sleepMs: async () => {},
      }),
    (err: unknown) =>
      err instanceof AclResolverError &&
      err.errorCode === "PM_ACL_EMPTY" &&
      err.httpStatus === 503
  );
});
