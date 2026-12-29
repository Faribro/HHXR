import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  getVisionIndexStore,
  isVisibleRootPartnerFolder,
} from "../lib/visionDriveIndex.ts";
import {
  buildMissingBreakdown,
  discoverTopLevelPartners,
  getDriveTreeView,
  resetDriveIndexForTests,
  type FolderSummary,
} from "../lib/vision/driveIndex.ts";
import {
  DRIVE_FOLDER_MIME,
  setDriveClientAdapterForTests,
  type DriveClientAdapter,
  type DriveItem,
} from "../lib/vision/driveClient.ts";
import {
  clearSheetsBaselineCache,
  lookupPartnerBaseline,
  type PartnerSheetBaseline,
} from "../lib/vision/sheetsBaseline.ts";

const ROOT_ID = "16w_kpgyo18Q2CyS_-txNXsD9EIlTx6pg";
const AKROSS_FOLDER_ID = "1QSZKIwLjFxDwhdRxxflrMxeStRY35-ae";
const DAVO_FOLDER_ID = "1bJmHRYlEtsMzixBkeYyUkI2AFgFhRYE4";
const AKROSS_SHEET_ID = "1lS44uoBpsGiacVmmSHc-CNau7jFDTN3DnXaskQIA4k4";
const DAVO_SHEET_ID = "14Yays3VMEgaGTelpjzHf3BwLNWbg7ppGiWms75Btm1k";

function makeMockAdapter(handlers: Partial<DriveClientAdapter>): DriveClientAdapter {
  return {
    isConfigured: () => true,
    listChildren: async () => [],
    getFileMetadata: async () => null,
    findFileByName: async () => null,
    getStartPageToken: async () => "token-1",
    getChangesSince: async () => ({ changes: [], newStartPageToken: "token-1" }),
    streamFile: async () => new Response("", { status: 200 }),
    ...handlers,
  };
}

function resetColdStore(): void {
  resetDriveIndexForTests();
  clearSheetsBaselineCache();
  const store = getVisionIndexStore();
  store.loadedFromDisk = true; // isolate unit tests from any on-disk cache
  store.index = null;
  store.inFlightSync = Promise.resolve(null as never); // prevent background live network sync
}

test("isVisibleRootPartnerFolder shows AKROSS/DAVO and hides internal/excluded folders", () => {
  const excluded = new Set(["partner migration schedules"]);
  assert.equal(isVisibleRootPartnerFolder("AKROSS", excluded), true);
  assert.equal(isVisibleRootPartnerFolder("DAVO", excluded), true);
  assert.equal(isVisibleRootPartnerFolder("_ROOT_SWEEP", excluded), false);
  assert.equal(isVisibleRootPartnerFolder("_AUTOMATION_TEST", excluded), false);
  assert.equal(isVisibleRootPartnerFolder("_QUARANTINE_2026", excluded), false);
  assert.equal(isVisibleRootPartnerFolder("Partner Migration Schedules", excluded), false);
  assert.equal(isVisibleRootPartnerFolder("   ", excluded), false);
});

test("discoverTopLevelPartners returns real Drive folder IDs (never sheetId)", async () => {
  resetColdStore();
  const rootChildren: DriveItem[] = [
    { id: AKROSS_FOLDER_ID, name: "AKROSS", mimeType: DRIVE_FOLDER_MIME, parents: [ROOT_ID] },
    { id: DAVO_FOLDER_ID, name: "DAVO", mimeType: DRIVE_FOLDER_MIME, parents: [ROOT_ID] },
    { id: "internal-1", name: "_ROOT_SWEEP", mimeType: DRIVE_FOLDER_MIME, parents: [ROOT_ID] },
    { id: "internal-2", name: "_AUTOMATION_TEST", mimeType: DRIVE_FOLDER_MIME, parents: [ROOT_ID] },
    { id: "sched-1", name: "Partner Migration Schedules", mimeType: DRIVE_FOLDER_MIME, parents: [ROOT_ID] },
    { id: "stray-file", name: "README.pdf", mimeType: "application/pdf", parents: [ROOT_ID] },
  ];
  setDriveClientAdapterForTests(
    makeMockAdapter({
      listChildren: async (fid) => (fid === ROOT_ID ? rootChildren : []),
    })
  );

  try {
    const res = await discoverTopLevelPartners(ROOT_ID, new Set(["partner migration schedules"]));
    assert.equal(res.error, undefined);
    assert.deepEqual(
      res.partners.map((p) => ({ id: p.id, name: p.name })),
      [
        { id: AKROSS_FOLDER_ID, name: "AKROSS" },
        { id: DAVO_FOLDER_ID, name: "DAVO" },
      ]
    );
    assert.ok(!res.partners.some((p) => p.id === AKROSS_SHEET_ID || p.id === DAVO_SHEET_ID));
  } finally {
    setDriveClientAdapterForTests(null);
  }
});

test("getDriveTreeView falls back to live Drive listChildren on cold start for root, AKROSS, and DAVO", async () => {
  const prevRoot = process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID;
  const prevTrackers = process.env.GOOGLE_TRACKER_SHEET_IDS;
  process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID = ROOT_ID;
  process.env.GOOGLE_TRACKER_SHEET_IDS = "";
  resetColdStore();

  const metaById = new Map<string, DriveItem>([
    [AKROSS_FOLDER_ID, { id: AKROSS_FOLDER_ID, name: "AKROSS", mimeType: DRIVE_FOLDER_MIME, parents: [ROOT_ID] }],
    [DAVO_FOLDER_ID, { id: DAVO_FOLDER_ID, name: "DAVO", mimeType: DRIVE_FOLDER_MIME, parents: [ROOT_ID] }],
  ]);

  setDriveClientAdapterForTests(
    makeMockAdapter({
      listChildren: async (fid) => {
        if (fid === ROOT_ID) {
          return [
            { id: AKROSS_FOLDER_ID, name: "AKROSS", mimeType: DRIVE_FOLDER_MIME, parents: [ROOT_ID] },
            { id: DAVO_FOLDER_ID, name: "DAVO", mimeType: DRIVE_FOLDER_MIME, parents: [ROOT_ID] },
            { id: "sweep", name: "_ROOT_SWEEP", mimeType: DRIVE_FOLDER_MIME, parents: [ROOT_ID] },
          ];
        }
        if (fid === AKROSS_FOLDER_ID) {
          return [
            { id: "ak-2026-01", name: "2026-01", mimeType: DRIVE_FOLDER_MIME, parents: [AKROSS_FOLDER_ID] },
            { id: "ak-2026-10", name: "2026-10", mimeType: DRIVE_FOLDER_MIME, parents: [AKROSS_FOLDER_ID] },
          ];
        }
        if (fid === DAVO_FOLDER_ID) {
          return [
            { id: "dv-2027-07", name: "2027-07", mimeType: DRIVE_FOLDER_MIME, parents: [DAVO_FOLDER_ID] },
            { id: "dv-pdf-1", name: "AI-GJ-RA-DJ-000123.pdf", mimeType: "application/pdf", size: 4096, parents: [DAVO_FOLDER_ID] },
          ];
        }
        return [];
      },
      getFileMetadata: async (fid) => metaById.get(fid) ?? null,
    })
  );

  try {
    const rootTree = await getDriveTreeView({ folderId: null });
    assert.equal(rootTree.configured, true);
    assert.equal(rootTree.browseSource, "live_drive");
    assert.deepEqual(
      rootTree.folders.map((f) => ({ id: f.id, name: f.name })),
      [
        { id: AKROSS_FOLDER_ID, name: "AKROSS" },
        { id: DAVO_FOLDER_ID, name: "DAVO" },
      ]
    );
    assert.equal(rootTree.currentFolder.breadcrumbs[0]?.name, "Medical_Files");

    const akrossTree = await getDriveTreeView({ folderId: AKROSS_FOLDER_ID });
    assert.equal(akrossTree.browseSource, "live_drive");
    assert.deepEqual(
      akrossTree.folders.map((f) => f.name),
      ["2026-01", "2026-10"]
    );
    assert.deepEqual(
      akrossTree.currentFolder.breadcrumbs.map((b) => b.name),
      ["Medical_Files", "AKROSS"]
    );

    const davoTree = await getDriveTreeView({ folderId: DAVO_FOLDER_ID });
    assert.equal(davoTree.browseSource, "live_drive");
    assert.deepEqual(
      davoTree.folders.map((f) => f.name),
      ["2027-07"]
    );
    assert.equal(davoTree.files.length, 1);
    assert.equal(davoTree.files[0]?.ext, "pdf");
    assert.deepEqual(
      davoTree.currentFolder.breadcrumbs.map((b) => b.name),
      ["Medical_Files", "DAVO"]
    );
  } finally {
    setDriveClientAdapterForTests(null);
    if (prevRoot === undefined) delete process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID;
    else process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID = prevRoot;
    if (prevTrackers === undefined) delete process.env.GOOGLE_TRACKER_SHEET_IDS;
    else process.env.GOOGLE_TRACKER_SHEET_IDS = prevTrackers;
  }
});

test("getDriveTreeView propagates upstream Drive 403/500 errors instead of returning empty folders", async () => {
  const prevRoot = process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID;
  const prevTrackers = process.env.GOOGLE_TRACKER_SHEET_IDS;
  process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID = ROOT_ID;
  process.env.GOOGLE_TRACKER_SHEET_IDS = "";
  resetColdStore();

  setDriveClientAdapterForTests(
    makeMockAdapter({
      listChildren: async () => {
        throw new Error("Drive listChildren failed: HTTP 403 quota exceeded");
      },
    })
  );

  try {
    await assert.rejects(() => getDriveTreeView({ folderId: AKROSS_FOLDER_ID }), /HTTP 403/);
    await assert.rejects(() => getDriveTreeView({ folderId: null }), /HTTP 403/);
  } finally {
    setDriveClientAdapterForTests(null);
    if (prevRoot === undefined) delete process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID;
    else process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID = prevRoot;
    if (prevTrackers === undefined) delete process.env.GOOGLE_TRACKER_SHEET_IDS;
    else process.env.GOOGLE_TRACKER_SHEET_IDS = prevTrackers;
  }
});

test("lookupPartnerBaseline & buildMissingBreakdown reconcile case-insensitive keys to 31,813 total", () => {
  const akrossBaseline: PartnerSheetBaseline = {
    partnerKey: "AKROSS",
    sheetId: AKROSS_SHEET_ID,
    sheetUrl: `https://docs.google.com/spreadsheets/d/${AKROSS_SHEET_ID}/edit`,
    conducted: 94386,
    ready: 82240,
    matchedReady: 71359,
    extras: 10881,
    missingTotal: 23027,
    missingDcm: 20056,
    missingPdf: 18356,
    tbSuspected: 0,
    tbPositive: 0,
    monthly: [],
  };
  const davoBaseline: PartnerSheetBaseline = {
    partnerKey: "DAVO",
    sheetId: DAVO_SHEET_ID,
    sheetUrl: `https://docs.google.com/spreadsheets/d/${DAVO_SHEET_ID}/edit`,
    conducted: 76071,
    ready: 69246,
    matchedReady: 67285,
    extras: 1961,
    missingTotal: 8786,
    missingDcm: 8641,
    missingPdf: 6953,
    tbSuspected: 0,
    tbPositive: 0,
    monthly: [],
  };

  // Deliberately seed lowercase map keys to prove lookupPartnerBaseline handles legacy casing
  const baselines = new Map<string, PartnerSheetBaseline>([
    ["akross", akrossBaseline],
    ["davo", davoBaseline],
  ]);

  assert.equal(lookupPartnerBaseline(baselines, "AKROSS")?.missingTotal, 23027);
  assert.equal(lookupPartnerBaseline(baselines, "Davo")?.missingTotal, 8786);

  // Even when only AKROSS folder is passed, DAVO baseline is appended so sums match 31,813
  const foldersOnlyAkross: FolderSummary[] = [
    {
      id: AKROSS_FOLDER_ID,
      name: "AKROSS",
      totalFiles: 82240,
      dcmCount: 41120,
      pdfCount: 41120,
      otherFilesCount: 0,
      childFolderCount: 20,
      sizeBytes: 0,
      modifiedTime: "",
      isQuarantine: false,
    },
  ];

  const breakdown = buildMissingBreakdown(foldersOnlyAkross, baselines);
  assert.equal(breakdown.length, 2);
  const totalMissing = breakdown.reduce((s, e) => s + e.missingTotal, 0);
  const totalDcm = breakdown.reduce((s, e) => s + e.missingDcm, 0);
  const totalPdf = breakdown.reduce((s, e) => s + e.missingPdf, 0);
  const shareSum = Math.round(breakdown.reduce((s, e) => s + e.queueSharePercent, 0) * 10) / 10;

  assert.equal(totalMissing, 31813);
  assert.equal(totalDcm, 20056 + 8641);
  assert.equal(totalPdf, 18356 + 6953);
  assert.equal(shareSum, 100);
  assert.equal(breakdown[0]?.hasTargetBaseline, true);
  assert.equal(breakdown[1]?.hasTargetBaseline, true);
});

test("SamadhaanDashboard, MissingFilesCard, and Vision API routes uphold error/auth/cache guarantees", () => {
  const root = process.cwd();
  const dashboardSrc = fs.readFileSync(
    path.join(root, "components/vision/SamadhaanDashboard.tsx"),
    "utf8"
  );
  assert.match(dashboardSrc, /role="alert"/);
  assert.match(dashboardSrc, /Retry/);
  assert.match(dashboardSrc, /if \(!tree \|\| tree\.crawlState !== 'indexing'\) return/);
  assert.ok(!dashboardSrc.includes("tree.indexedNodes > 0"));
  assert.match(dashboardSrc, /!error && sortedFolders\.length === 0/);

  const missingCardSrc = fs.readFileSync(
    path.join(root, "components/vision/MissingFilesCard.tsx"),
    "utf8"
  );
  assert.match(missingCardSrc, /Baseline unavailable/);

  for (const routeRel of [
    "app/api/vision/browse/route.ts",
    "app/api/vision/drive/tree/route.ts",
    "app/api/vision/summary/route.ts",
  ]) {
    const src = fs.readFileSync(path.join(root, routeRel), "utf8");
    assert.match(src, /requirePmSession\(\)/, `${routeRel} must call requirePmSession()`);
    assert.match(
      src,
      /private, no-store/,
      `${routeRel} must set Cache-Control: private, no-store`
    );
  }
});
