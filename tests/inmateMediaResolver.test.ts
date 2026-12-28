import test from "node:test";
import assert from "node:assert/strict";
import {
  generateInmateIdCandidates,
  isFileIdOwnedByInmate,
  resolveInmateMediaFromIndex,
} from "../lib/inmateMediaResolver.ts";
import { buildVisionDriveIndexFromFlatList } from "../lib/visionDriveIndex.ts";

test("generateInmateIdCandidates includes exact, stripped, no-AI prefix, and numeric tail variants", () => {
  const cands = generateInmateIdCandidates("AI-GJ-RA-DJ-00284");
  assert.ok(cands.includes("AI-GJ-RA-DJ-00284"));
  assert.ok(cands.includes("AIGJRADJ00284"));
  assert.ok(cands.includes("GJ-RA-DJ-00284"));
  assert.ok(cands.includes("GJRADJ00284"));
  assert.ok(cands.includes("AI-GJ-RA-DJ-284"));
});

test("resolveInmateMediaFromIndex matches exact, stripped AI- prefix, encounter folders, and ranks DDMMYYYY date folder highest", () => {
  const idx = buildVisionDriveIndexFromFlatList(
    [
      { id: "akross", name: "AKROSS", mimeType: "application/vnd.google-apps.folder", parentId: "root", isFolder: true, ext: "folder", size: 0, modifiedTime: "2026-01-01T00:00:00Z", partner: "AKROSS" },
      { id: "m-04", name: "2026-04", mimeType: "application/vnd.google-apps.folder", parentId: "akross", isFolder: true, ext: "folder", size: 0, modifiedTime: "2026-04-01T00:00:00Z", partner: "AKROSS" },
      { id: "d-09", name: "09042026", mimeType: "application/vnd.google-apps.folder", parentId: "m-04", isFolder: true, ext: "folder", size: 0, modifiedTime: "2026-04-09T00:00:00Z", partner: "AKROSS" },
      { id: "m-03", name: "2026-03", mimeType: "application/vnd.google-apps.folder", parentId: "akross", isFolder: true, ext: "folder", size: 0, modifiedTime: "2026-03-01T00:00:00Z", partner: "AKROSS" },
      // Wrong date match
      { id: "dcm-old", name: "GJ-RA-DJ-00284.dcm", mimeType: "application/dicom", parentId: "m-03", isFolder: false, ext: "dcm", size: 1000, modifiedTime: "2026-03-01T00:00:00Z", partner: "AKROSS" },
      // Preferred date match inside 09042026
      { id: "enc-284", name: "AI-GJ-RA-DJ-00284", mimeType: "application/vnd.google-apps.folder", parentId: "d-09", isFolder: true, ext: "folder", size: 0, modifiedTime: "2026-04-09T00:00:00Z", partner: "AKROSS" },
      { id: "dcm-hit", name: "IM0001.dcm", mimeType: "application/dicom", parentId: "enc-284", isFolder: false, ext: "dcm", size: 2048, modifiedTime: "2026-04-09T00:00:00Z", partner: "AKROSS" },
      { id: "pdf-hit", name: "Report.pdf", mimeType: "application/pdf", parentId: "enc-284", isFolder: false, ext: "pdf", size: 4096, modifiedTime: "2026-04-09T00:00:00Z", partner: "AKROSS" },
    ],
    { rootFolderId: "root", partnerRootIds: { AKROSS: "akross" } }
  );

  const res = resolveInmateMediaFromIndex(idx, {
    inmateId: "AI-GJ-RA-DJ-00284",
    state: "GJ",
    date: "2026-04-09",
  });

  assert.equal(res.dcm.length, 2);
  assert.equal(res.dcm[0].fileId, "dcm-hit");
  assert.equal(res.dcm[0].fileName, "IM0001.dcm");
  assert.ok(res.dcm[0].folderPath.includes("09042026"));

  assert.equal(res.pdf.length, 1);
  assert.equal(res.pdf[0].fileId, "pdf-hit");
  assert.equal(res.pdf[0].fileName, "Report.pdf");

  assert.equal(isFileIdOwnedByInmate(res.dcm, "dcm-hit"), true);
  assert.equal(isFileIdOwnedByInmate(res.dcm, "foreign-file-id"), false);
  assert.equal(isFileIdOwnedByInmate(res.dcm, null), true);
});
