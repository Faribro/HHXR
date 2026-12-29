import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  applyDriveChangesDelta,
  browseVisionFolder,
  buildFlatScanParams,
  buildVisionDriveIndexFromFlatList,
  deserializeVisionSnapshot,
  resolveInmateMedia,
  rollupFolderCounts,
  runFlatBulkScan,
  serializeVisionSnapshot,
  type VisionDriveNode,
} from "../lib/visionDriveIndex.ts";

test("buildFlatScanParams uses strictly q: 'trashed = false' with zero expensive clauses", () => {
  const params = buildFlatScanParams("pg-2", "drive-123");
  assert.equal(params.q, "trashed = false");
  assert.equal(params.pageSize, "1000");
  assert.equal(params.supportsAllDrives, "true");
  assert.equal(params.includeItemsFromAllDrives, "true");
  assert.equal(params.corpora, "drive");
  assert.equal(params.driveId, "drive-123");
  assert.equal(params.orderBy, undefined);
  assert.ok(!params.q.includes("in parents"));
  assert.ok(!params.q.includes("name contains"));
  assert.ok(!params.q.includes(" or "));

  const allDrives = buildFlatScanParams(null, null);
  assert.equal(allDrives.corpora, "allDrives");
  assert.equal(allDrives.driveId, undefined);
});

test("runFlatBulkScan retries 403/429 and resumes cleanly from nextPageToken", async () => {
  const seenTokens: Array<string | undefined> = [];
  let attemptsOnP2 = 0;

  const result = await runFlatBulkScan({
    rootFolderId: "root",
    changePageToken: "chg-100",
    sleep: async () => undefined,
    fetchPage: async (params) => {
      seenTokens.push(params.pageToken);
      if (!params.pageToken) {
        return {
          status: 200,
          data: {
            nextPageToken: "p2",
            files: [
              { id: "akross", name: "AKROSS", mimeType: "application/vnd.google-apps.folder", parents: ["root"] },
            ],
          },
        };
      }
      if (params.pageToken === "p2" && attemptsOnP2 === 0) {
        attemptsOnP2 += 1;
        return { status: 403, retryAfterSec: 0 };
      }
      return {
        status: 200,
        data: {
          files: [
            { id: "f1", name: "AI-GA-PJ-CJ-000001.dcm", mimeType: "application/dicom", parents: ["akross"], size: 1024 },
            { id: "f2", name: "AI-GA-PJ-CJ-000001.pdf", mimeType: "application/pdf", parents: ["akross"], size: 2048 },
            { id: "outside", name: "outside.pdf", mimeType: "application/pdf", parents: ["other-root"], size: 9999 },
          ],
        },
      };
    },
  });

  assert.equal(result.pagesFetched, 2);
  assert.equal(result.http403Count, 1);
  assert.equal(result.index.compiledSummary.totalFiles, 2);
  assert.equal(result.index.nodesById.has("outside"), false);
  assert.equal(result.index.folderRollups.get("akross")?.totalFiles, 2);
  assert.equal(result.index.folderRollups.get("root")?.totalFiles, 2);
  assert.equal(result.index.folderRollups.get("root")?.totalBytes, 3072);
  assert.deepEqual(seenTokens, [undefined, "p2", "p2"]);
});

test("150,000 synthetic Drive records roll up across 4 nested levels in <50ms", () => {
  const nodes: VisionDriveNode[] = [
    { id: "akross", name: "AKROSS", mimeType: "application/vnd.google-apps.folder", parentId: "root", isFolder: true, ext: "folder", size: 0, modifiedTime: "2026-01-01T00:00:00Z", partner: "AKROSS" },
    { id: "m-08", name: "2026-08", mimeType: "application/vnd.google-apps.folder", parentId: "akross", isFolder: true, ext: "folder", size: 0, modifiedTime: "2026-08-01T00:00:00Z", partner: "AKROSS" },
    { id: "d-01", name: "01082026", mimeType: "application/vnd.google-apps.folder", parentId: "m-08", isFolder: true, ext: "folder", size: 0, modifiedTime: "2026-08-01T00:00:00Z", partner: "AKROSS" },
  ];

  for (let i = 0; i < 150_000; i += 1) {
    const isDcm = i % 2 === 0;
    const inmateNum = String(Math.floor(i / 2)).padStart(6, "0");
    nodes.push({
      id: `f-${i}`,
      name: `AI-MP-BP-CJ-${inmateNum}.${isDcm ? "dcm" : "pdf"}`,
      mimeType: isDcm ? "application/dicom" : "application/pdf",
      parentId: "d-01",
      isFolder: false,
      ext: isDcm ? "dcm" : "pdf",
      size: 1000,
      modifiedTime: "2026-08-01T10:00:00Z",
      partner: "AKROSS",
    });
  }

  const idx = buildVisionDriveIndexFromFlatList(nodes, {
    rootFolderId: "root",
    partnerRootIds: { AKROSS: "akross" },
    changePageToken: "tok-150k",
  });

  const tr0 = performance.now();
  const rollups = rollupFolderCounts(idx);
  const rollupMs = performance.now() - tr0;
  assert.ok(rollupMs < 50, `Expected 4-level rollup < 50ms, got ${rollupMs.toFixed(1)}ms`);
  assert.equal(rollups.get("root")?.totalFiles, 150_000);
  assert.equal(rollups.get("akross")?.totalFiles, 150_000);
  assert.equal(rollups.get("m-08")?.dcmCount, 75_000);
  assert.equal(rollups.get("d-01")?.pdfCount, 75_000);

  const tb0 = performance.now();
  const rootBrowse = browseVisionFolder(idx, { folderId: "root", sort: "name_asc" });
  assert.equal(rootBrowse.total, 1);
  assert.ok(performance.now() - tb0 < 50, "Expected O(1) root browse < 50ms");

  const tl0 = performance.now();
  const media = resolveInmateMedia(idx, "AI-MP-BP-CJ-000123");
  assert.equal(media.dcm.length, 1);
  assert.equal(media.pdf.length, 1);
  assert.ok(performance.now() - tl0 < 20, "Expected O(1) media lookup < 20ms");
});

test("compact v2 gzipped snapshot round-trip preserves changePageToken and rollups", () => {
  const idx = buildVisionDriveIndexFromFlatList(
    [
      { id: "akross", name: "AKROSS", mimeType: "application/vnd.google-apps.folder", parentId: "root", isFolder: true, ext: "folder", size: 0, modifiedTime: "2026-01-01T00:00:00Z", partner: "AKROSS" },
      { id: "f-a", name: "AI-MH-MU-CJ-000555.dcm", mimeType: "application/dicom", parentId: "akross", isFolder: false, ext: "dcm", size: 5120, modifiedTime: "2026-09-12T00:00:00Z", partner: "AKROSS" },
    ],
    {
      rootFolderId: "root",
      partnerRootIds: { AKROSS: "akross" },
      changePageToken: "tok-v2-roundtrip",
    }
  );

  const gz = serializeVisionSnapshot(idx);
  const restored = deserializeVisionSnapshot(gz);
  assert.equal(restored.version, 2);
  assert.equal(restored.changePageToken, "tok-v2-roundtrip");
  assert.equal(restored.folderRollups.get("root")?.totalFiles, 1);
  assert.equal(restored.folderRollups.get("akross")?.totalBytes, 5120);
  assert.equal(resolveInmateMedia(restored, "AI-MH-MU-CJ-000555").dcm.length, 1);

  applyDriveChangesDelta(restored, [{ fileId: "f-a", removed: true }], "tok-v2-after-del");
  assert.equal(restored.changePageToken, "tok-v2-after-del");
  assert.equal(restored.folderRollups.get("root")?.totalFiles, 0);
});

test("Vision UI components contain zero visible CXR strings", () => {
  const files = [
    "components/vision/KpiSummaryBar.tsx",
    "components/vision/MissingFilesCard.tsx",
    "components/vision/UploadHeatmapCard.tsx",
    "components/vision/TelemetryCard.tsx",
    "components/vision/TopHeader.tsx",
    "app/vision/layout.tsx",
  ];
  for (const rel of files) {
    const src = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
    assert.doesNotMatch(src, /\bCXR\b/, `Unexpected CXR string found in ${rel}`);
  }
});
