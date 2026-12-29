import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { sanitizeRelativeRedirectPath } from "../lib/auth/redirects.ts";
import { LocalAuthStore } from "../lib/auth/store.ts";
import {
  buildRateLimitKey,
  checkUnlockRateLimit,
  recordUnlockFailure,
  resetUnlockRateLimit,
} from "../lib/unlockRateLimiter.ts";
import { formatHeaderRouteContext } from "../lib/useScrollHeader.ts";
import {
  isQuarantineName,
  listIndexedFilesUnderFolder,
  resetDriveIndexForTests,
  verifyFolderInMedicalRoot,
} from "../lib/vision/driveIndex.ts";
import {
  DRIVE_FOLDER_MIME,
  setDriveClientAdapterForTests,
} from "../lib/vision/driveClient.ts";
import {
  buildVisionDriveIndexFromFlatList,
  getVisionIndexStore,
} from "../lib/visionDriveIndex.ts";
import { clampPct } from "../lib/metrics/cascadeMetrics.ts";
import { extractIsoDate } from "../lib/gis/mapAggregation.ts";
import { HHXR_GIS_STATES } from "../lib/gis/stateRegistry.ts";

const ROOT = process.cwd();

test("Pass 49: sanitizeRelativeRedirectPath blocks open redirects", () => {
  assert.equal(sanitizeRelativeRedirectPath("/dashboard/pm"), "/dashboard/pm");
  assert.equal(sanitizeRelativeRedirectPath("/vision?folderId=abc"), "/vision?folderId=abc");
  assert.equal(sanitizeRelativeRedirectPath("https://evil.example/phish", "/dashboard/pm"), "/dashboard/pm");
  assert.equal(sanitizeRelativeRedirectPath("//evil.example/phish", "/dashboard/pm"), "/dashboard/pm");
  assert.equal(sanitizeRelativeRedirectPath("/\\evil.example", "/dashboard/pm"), "/dashboard/pm");
  assert.equal(sanitizeRelativeRedirectPath("javascript:alert(1)", "/dashboard/pm"), "/dashboard/pm");
  assert.equal(sanitizeRelativeRedirectPath("/ok\r\nSet-Cookie: bad", "/dashboard/pm"), "/dashboard/pm");
  assert.equal(sanitizeRelativeRedirectPath("", "/login"), "/login");
  assert.equal(sanitizeRelativeRedirectPath(null, "/login"), "/login");
});

test("Pass 49: middleware, requirePmSession, and dicom/pdf HEAD enforce security headers & auth", () => {
  const mw = fs.readFileSync(path.join(ROOT, "middleware.ts"), "utf8");
  assert.match(mw, /Cache-Control": "private, no-store"/);
  assert.match(mw, /X-Content-Type-Options": "nosniff"/);
  assert.match(mw, /sanitizeRelativeRedirectPath/);

  const pmGuard = fs.readFileSync(path.join(ROOT, "lib/requirePmSession.ts"), "utf8");
  assert.match(pmGuard, /Cache-Control": "private, no-store"/);
  assert.match(pmGuard, /X-Content-Type-Options": "nosniff"/);

  for (const rel of [
    "app/api/vision/files/dicom/route.ts",
    "app/api/vision/files/pdf/route.ts",
  ]) {
    const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    const headIdx = src.indexOf("export async function HEAD");
    assert.ok(headIdx > 0, `${rel} must define HEAD`);
    assert.match(src.slice(headIdx), /requirePmSession\(\)/, `${rel} HEAD must call requirePmSession()`);
  }

  const nextCfg = fs.readFileSync(path.join(ROOT, "next.config.mjs"), "utf8");
  assert.match(nextCfg, /X-Content-Type-Options/);
  assert.match(nextCfg, /Referrer-Policy/);
});

test("Pass 49: LocalAuthStore and unlockRateLimiter enforce bounded eviction", async () => {
  const store = new LocalAuthStore({ persistPath: null });
  const now = 1_700_000_000_000;
  for (let i = 0; i < 600; i += 1) {
    const res = await store.checkAndIncrementRateLimit(`ip-${i}`, 5, 60_000, now - 120_000);
    assert.equal(res.allowed, true);
  }
  // Subsequent call triggers prune of expired keys and succeeds cleanly
  const fresh = await store.checkAndIncrementRateLimit("ip-fresh", 2, 60_000, now);
  assert.equal(fresh.allowed, true);

  const key = buildRateLimitKey("127.0.0.1", "GA");
  resetUnlockRateLimit(key);
  for (let i = 0; i < 5; i += 1) {
    recordUnlockFailure(key, now);
  }
  assert.equal(checkUnlockRateLimit(key, now).allowed, false);
  resetUnlockRateLimit(key);
  assert.equal(checkUnlockRateLimit(key, now).allowed, true);
});

test("Pass 49: Vision Drive ancestor/IDOR guard, quarantine hiding, and Batch ZIP caps", async () => {
  resetDriveIndexForTests();
  const store = getVisionIndexStore();
  store.loadedFromDisk = true;
  store.index = buildVisionDriveIndexFromFlatList(
    [
      { id: "akross", name: "AKROSS", mimeType: DRIVE_FOLDER_MIME, parentId: "root-med", isFolder: true, ext: "folder", size: 0, modifiedTime: "2026-01-01T00:00:00Z", partner: "AKROSS" },
      { id: "m-2026-01", name: "2026-01", mimeType: DRIVE_FOLDER_MIME, parentId: "akross", isFolder: true, ext: "folder", size: 0, modifiedTime: "2026-01-01T00:00:00Z", partner: "AKROSS" },
      { id: "q-dir", name: "_QUARANTINE_DUPLICATES_2026", mimeType: DRIVE_FOLDER_MIME, parentId: "akross", isFolder: true, ext: "folder", size: 0, modifiedTime: "2026-01-01T00:00:00Z", partner: "AKROSS" },
      { id: "ok-pdf", name: "AI-GA-PJ-CJ-0001.pdf", mimeType: "application/pdf", parentId: "m-2026-01", isFolder: false, ext: "pdf", size: 1024, modifiedTime: "2026-01-01T00:00:00Z", partner: "AKROSS" },
      { id: "bad-pdf", name: "AI-GA-PJ-CJ-9999.pdf", mimeType: "application/pdf", parentId: "q-dir", isFolder: false, ext: "pdf", size: 1024, modifiedTime: "2026-01-01T00:00:00Z", partner: "AKROSS" },
    ],
    { rootFolderId: "root-med", partnerRootIds: { AKROSS: "akross" }, changePageToken: "t1" }
  );

  setDriveClientAdapterForTests({
    isConfigured: () => true,
    listChildren: async () => [],
    getFileMetadata: async (fid) =>
      fid === "outside-folder"
        ? { id: "outside-folder", name: "Secret", mimeType: DRIVE_FOLDER_MIME, parents: ["other-drive"] }
        : null,
    findFileByName: async () => null,
    getStartPageToken: async () => "t1",
    getChangesSince: async () => ({ changes: [], newStartPageToken: "t1" }),
    streamFile: async () => new Response("", { status: 200 }),
  });

  try {
    assert.equal(isQuarantineName("_QUARANTINE_COLLISIONS_2026"), true);
    assert.equal(isQuarantineName("2026-01"), false);
    assert.equal(await verifyFolderInMedicalRoot("m-2026-01", "root-med"), true);
    assert.equal(await verifyFolderInMedicalRoot("outside-folder", "root-med"), false);

    // Default recursive listing skips _QUARANTINE_* files
    const safeFiles = listIndexedFilesUnderFolder("akross");
    assert.deepEqual(safeFiles.map((f) => f.id), ["ok-pdf"]);

    const zipSrc = fs.readFileSync(
      path.join(ROOT, "app/api/vision/files/download-batch/route.ts"),
      "utf8"
    );
    assert.match(zipSrc, /MAX_BATCH_ZIP_FILES = 500/);
    assert.match(zipSrc, /verifyFolderInMedicalRoot/);
    assert.match(zipSrc, /includeQuarantine: false/);
    assert.match(zipSrc, /BATCH_ZIP_TOO_LARGE/);
    assert.match(zipSrc, /private, no-store/);

    const resolverSrc = fs.readFileSync(
      path.join(ROOT, "lib/vision/serverFileResolver.ts"),
      "utf8"
    );
    assert.match(resolverSrc, /verifyFolderInMedicalRoot/);
  } finally {
    setDriveClientAdapterForTests(null);
    resetDriveIndexForTests();
  }
});

test("Pass 49: /vision header label, MissingFilesCard copy, WebGL recovery, and Docker assets", () => {
  assert.equal(formatHeaderRouteContext("/vision"), "MEDICAL FILES · ARCHIVE");
  assert.equal(formatHeaderRouteContext("/vision/akross"), "MEDICAL FILES · ARCHIVE");

  const missingCard = fs.readFileSync(
    path.join(ROOT, "components/vision/MissingFilesCard.tsx"),
    "utf8"
  );
  assert.match(missingCard, /encounters missing/);
  assert.match(missingCard, /an encounter may be missing both/);

  const gisCanvas = fs.readFileSync(
    path.join(ROOT, "components/hhxr/GisAtlasCanvas.tsx"),
    "utf8"
  );
  assert.match(gisCanvas, /webglcontextlost/);
  assert.match(gisCanvas, /webglcontextrestored/);
  assert.match(gisCanvas, /Graphics Context Interrupted/);

  const docker = fs.readFileSync(path.join(ROOT, "Dockerfile"), "utf8");
  assert.match(docker, /COPY --from=builder \/app\/public \.\/public/);

  // Zero-denominator / mixed date / all 8 states framing sanity
  assert.equal(clampPct(0, 0), 0);
  assert.equal(clampPct(999, 5), 100);
  assert.equal(extractIsoDate("09/04/2026"), "2026-04-09");
  assert.equal(extractIsoDate("2026-04-09T12:00:00Z"), "2026-04-09");
  assert.equal(extractIsoDate("invalid-date"), null);
  assert.equal(HHXR_GIS_STATES.length, 8);
  for (const s of HHXR_GIS_STATES) {
    assert.ok(s.bbox.length === 4 && s.center.length === 2, `Invalid geometry bounds for ${s.code}`);
  }
});
