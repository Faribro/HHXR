/**
 * Pass 34 Thin Read-Only Adapter (`HHXR/lib/vision/driveIndex.ts`)
 * ----------------------------------------------------------------
 * All recursive per-folder SQLite `listChildren` crawling has been permanently removed.
 * Every read serves directly from `globalThis.__HHXR_VISION_INDEX__` (`visionDriveIndex.ts`)
 * in RAM (< 10ms) with compact v2 gzipped snapshot persistence + `drive.changes.list` delta sync.
 */

import { isDriveConfigured } from "./driveClient";
import { getDriveRootFolderId, getMasterRegisterSheetConfigs } from "./env";
import { getLiveTrackerBaselines, type PartnerSheetBaseline } from "./sheetsBaseline";
import {
  ensureVisionIndexLoaded,
  type VisionDriveIndex,
  type VisionDriveNode,
} from "@/lib/visionDriveIndex";
import {
  runVisionDeltaSync,
  runVisionFullBaselineScan,
  triggerBackgroundVisionSyncIfNeeded,
} from "@/lib/visionDriveSync";

export interface FolderRollup {
  id: string;
  total: number;
  dcm: number;
  pdf: number;
  other: number;
  bytes: number;
  child_folders: number;
}

export interface BreadcrumbItem {
  id: string;
  name: string;
}

export interface FolderSummary {
  id: string;
  name: string;
  totalFiles: number;
  dcmCount: number;
  pdfCount: number;
  otherFilesCount: number;
  childFolderCount: number;
  sizeBytes: number;
  modifiedTime: string;
  isQuarantine: boolean;
  isPendingRollup?: boolean;
  isDuplicateName?: boolean;
  trackerSheetUrl?: string;
  masterRegisterSheetUrl?: string;
}

export interface DriveFileSummary {
  id: string;
  name: string;
  ext: string;
  mimeType: string;
  sizeBytes: number;
  modifiedTime: string;
  viewUrl: string;
  downloadUrl: string;
}

export interface MissingBreakdownEntry {
  id: string;
  name: string;
  conducted: number;
  ready: number;
  missingTotal: number;
  missingDcm: number;
  missingPdf: number;
  queueSharePercent: number;
  hasTargetBaseline: boolean;
}

export interface HeatmapBucket {
  key: string;
  label: string;
  totalFiles: number;
  dcmCount: number;
  pdfCount: number;
  days: Array<{ date: string; count: number; intensity: 0 | 1 | 2 | 3 | 4 }>;
}

export interface DriveTreeResponse {
  configured: boolean;
  message?: string;
  snapshotId: string;
  syncedAt: string | null;
  isPartial: boolean;
  crawlState: "idle" | "indexing" | "ready" | "error";
  crawlError?: string;
  indexedNodes: number;
  baselineSource: "sheets" | "drive_only";
  currentFolder: {
    id: string;
    name: string;
    depth: number;
    isRoot: boolean;
    breadcrumbs: BreadcrumbItem[];
  };
  kpis: {
    totalConducted: number;
    readyInDrive: number;
    matchedReady: number;
    extrasCount: number;
    pdfCount: number;
    dcmCount: number;
    missingTotal: number;
    syncPercent: number;
    hasTargetBaseline: boolean;
    childBreakdownLabel: string;
    pdfBreakdownLabel: string;
    dcmBreakdownLabel: string;
  };
  folders: FolderSummary[];
  files: DriveFileSummary[];
  missingBreakdown: MissingBreakdownEntry[];
  heatmap: HeatmapBucket[];
  telemetry: {
    totalStorageBytes: number;
    lastSyncedAt: string | null;
    syncDurationMs: number;
    streamRateMbps: number;
    brokenLinksCount: number;
    apiVersion: string;
    indexedNodeCount: number;
  };
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function sheetUrl(id?: string): string | undefined {
  return id ? `https://docs.google.com/spreadsheets/d/${id}/edit` : undefined;
}

function buildBreadcrumbs(
  index: VisionDriveIndex,
  targetId: string
): BreadcrumbItem[] {
  const chain: BreadcrumbItem[] = [];
  let cur: string | null = targetId;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    if (cur === index.rootFolderId) {
      chain.push({ id: index.rootFolderId, name: index.rootName || "Medical_Files" });
      break;
    }
    const n = index.nodesById.get(cur);
    if (!n) break;
    chain.push({ id: n.id, name: n.name });
    cur = n.parentId;
  }
  chain.reverse();
  if (chain.length === 0) {
    chain.push({ id: index.rootFolderId, name: index.rootName || "Medical_Files" });
  }
  return chain;
}

function buildHeatmapFromBaselinesAndIndex(
  baselines: Map<string, PartnerSheetBaseline>,
  index: VisionDriveIndex | null
): HeatmapBucket[] {
  const byMonth = new Map<string, { label: string; total: number; dcm: number; pdf: number }>();

  for (const b of baselines.values()) {
    for (const m of b.monthly || []) {
      const prev = byMonth.get(m.key) || {
        label: m.label,
        total: 0,
        dcm: 0,
        pdf: 0,
      };
      const half = Math.floor(m.ready / 2);
      prev.total += m.ready;
      prev.dcm += half;
      prev.pdf += m.ready - half;
      byMonth.set(m.key, prev);
    }
  }

  if (byMonth.size === 0 && index) {
    for (const [key, cnt] of Object.entries(index.compiledSummary.monthlyCounts)) {
      const [y, m] = key.split("-");
      const mi = Number(m) - 1;
      byMonth.set(key, {
        label: `${MONTH_NAMES[mi] || m} ${y.slice(-2)}`,
        total: cnt,
        dcm: Math.floor(cnt / 2),
        pdf: cnt - Math.floor(cnt / 2),
      });
    }
  }

  return Array.from(byMonth.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([key, v]) => ({
      key,
      label: v.label,
      totalFiles: v.total,
      dcmCount: v.dcm,
      pdfCount: v.pdf,
      days: [],
    }));
}

function buildMissingBreakdown(
  folders: FolderSummary[],
  baselines: Map<string, PartnerSheetBaseline>
): MissingBreakdownEntry[] {
  const raw = folders.map((f) => {
    const b = baselines.get(f.name.toUpperCase());
    if (b) {
      return {
        id: f.id,
        name: f.name,
        conducted: b.conducted,
        ready: b.ready,
        missingTotal: Math.max(0, b.missingTotal),
        missingDcm: Math.max(0, b.missingDcm),
        missingPdf: Math.max(0, b.missingPdf),
        hasTargetBaseline: true,
      };
    }
    return {
      id: f.id,
      name: f.name,
      conducted: f.totalFiles,
      ready: f.totalFiles,
      missingTotal: 0,
      missingDcm: 0,
      missingPdf: 0,
      hasTargetBaseline: false,
    };
  });

  const sumMissing = raw.reduce((acc, r) => acc + r.missingTotal, 0);
  return raw.map((r) => ({
    ...r,
    queueSharePercent:
      sumMissing > 0 ? Math.round((r.missingTotal / sumMissing) * 1000) / 10 : 0,
  }));
}

export async function getDriveTreeView(options: {
  folderId?: string | null;
  includeQuarantine?: boolean;
}): Promise<DriveTreeResponse> {
  const rootId = getDriveRootFolderId();
  if (!isDriveConfigured() || !rootId) {
    return {
      configured: false,
      message:
        "Google Drive is not configured. Set GOOGLE_DRIVE_ROOT_FOLDER_ID and service account credentials (or Cloud Run ADC) to load live Drive data.",
      snapshotId: "unconfigured",
      syncedAt: null,
      isPartial: false,
      crawlState: "idle",
      indexedNodes: 0,
      baselineSource: "drive_only",
      currentFolder: {
        id: rootId,
        name: "Archive Root",
        depth: 0,
        isRoot: true,
        breadcrumbs: [{ id: rootId, name: "Archive Root" }],
      },
      kpis: {
        totalConducted: 0,
        readyInDrive: 0,
        matchedReady: 0,
        extrasCount: 0,
        pdfCount: 0,
        dcmCount: 0,
        missingTotal: 0,
        syncPercent: 0,
        hasTargetBaseline: false,
        childBreakdownLabel: "Configure Drive credentials to view live counts",
        pdfBreakdownLabel: "Awaiting Drive connection",
        dcmBreakdownLabel: "Awaiting Drive connection",
      },
      folders: [],
      files: [],
      missingBreakdown: [],
      heatmap: [],
      telemetry: {
        totalStorageBytes: 0,
        lastSyncedAt: null,
        syncDurationMs: 0,
        streamRateMbps: 0,
        brokenLinksCount: 0,
        apiVersion: "Drive API v3",
        indexedNodeCount: 0,
      },
    };
  }

  const store = ensureVisionIndexLoaded();
  const baselines = await getLiveTrackerBaselines().catch(
    () => new Map<string, PartnerSheetBaseline>()
  );
  const masterCfgs = getMasterRegisterSheetConfigs();
  const masterByName = new Map(
    masterCfgs.filter((c) => c.name).map((c) => [c.name!.toUpperCase(), c.id])
  );

  // Trigger ONE flat bulk scan in the background only if no snapshot exists yet
  if (!store.index) {
    triggerBackgroundVisionSyncIfNeeded();
  }

  const index = store.index;
  const targetId = options.folderId || rootId;
  const isRoot = !options.folderId || options.folderId === rootId;

  const rawChildren: VisionDriveNode[] = index
    ? index.childrenByParentId.get(targetId) || []
    : [];

  // Detect duplicate folder names (e.g., two Aug' 26 folders with different IDs) — keep BOTH visible
  const nameCounts = new Map<string, number>();
  for (const ch of rawChildren) {
    if (ch.isFolder) {
      const k = ch.name.toLowerCase();
      nameCounts.set(k, (nameCounts.get(k) || 0) + 1);
    }
  }

  const folders: FolderSummary[] = rawChildren
    .filter((ch) => ch.isFolder)
    .map((ch) => {
      const r = index?.folderRollups.get(ch.id);
      const b = isRoot ? baselines.get(ch.name.toUpperCase()) : undefined;
      const totalFiles = b && !r ? b.ready : r?.totalFiles ?? 0;
      const dcmCount = b && !r ? Math.floor(b.ready / 2) : r?.dcmCount ?? 0;
      const pdfCount = b && !r ? b.ready - Math.floor(b.ready / 2) : r?.pdfCount ?? 0;
      return {
        id: ch.id,
        name: ch.name,
        totalFiles,
        dcmCount,
        pdfCount,
        otherFilesCount: 0,
        childFolderCount: r?.directChildCount ?? 0,
        sizeBytes: r?.totalBytes ?? 0,
        modifiedTime: ch.modifiedTime,
        isQuarantine: false,
        isPendingRollup: !index,
        isDuplicateName: (nameCounts.get(ch.name.toLowerCase()) || 0) > 1,
        trackerSheetUrl: isRoot ? sheetUrl(b?.sheetId) : undefined,
        masterRegisterSheetUrl: isRoot
          ? sheetUrl(masterByName.get(ch.name.toUpperCase()))
          : undefined,
      };
    });

  // If cold (no snapshot yet), synthesize root partner tiles straight from live Sheet baselines (zero `listChildren`!)
  if (!index && isRoot && folders.length === 0 && baselines.size > 0) {
    for (const b of baselines.values()) {
      const half = Math.floor(b.ready / 2);
      folders.push({
        id: b.sheetId,
        name: b.partnerKey,
        totalFiles: b.ready,
        dcmCount: half,
        pdfCount: b.ready - half,
        otherFilesCount: 0,
        childFolderCount: 0,
        sizeBytes: 0,
        modifiedTime: "",
        isQuarantine: false,
        isPendingRollup: true,
        trackerSheetUrl: sheetUrl(b.sheetId),
        masterRegisterSheetUrl: sheetUrl(masterByName.get(b.partnerKey.toUpperCase())),
      });
    }
  }

  const files: DriveFileSummary[] = rawChildren
    .filter((ch) => !ch.isFolder && (ch.ext === "dcm" || ch.ext === "pdf"))
    .map((ch) => {
      const endpoint = ch.ext === "pdf" ? "pdf" : "dicom";
      return {
        id: ch.id,
        name: ch.name,
        ext: ch.ext,
        mimeType: ch.mimeType,
        sizeBytes: ch.size,
        modifiedTime: ch.modifiedTime,
        viewUrl: `/api/vision/files/${endpoint}?driveFileId=${encodeURIComponent(ch.id)}`,
        downloadUrl: `/api/vision/files/${endpoint}?driveFileId=${encodeURIComponent(ch.id)}&download=1`,
      };
    });

  const hasBaselines = baselines.size > 0;
  let totalConducted = 0;
  let readyInDrive = 0;
  let matchedReady = 0;
  let extrasCount = 0;
  let pdfCount = 0;
  let dcmCount = 0;
  let missingTotal = 0;

  if (isRoot && hasBaselines) {
    for (const b of baselines.values()) {
      totalConducted += b.conducted;
      readyInDrive += b.ready;
      matchedReady += b.matchedReady;
      extrasCount += b.extras;
      const half = Math.floor(b.ready / 2);
      pdfCount += b.ready - half;
      dcmCount += half;
      missingTotal += b.missingTotal;
    }
  } else if (index) {
    const r = index.folderRollups.get(targetId);
    readyInDrive = r?.totalFiles ?? 0;
    totalConducted = readyInDrive;
    matchedReady = readyInDrive;
    pdfCount = r?.pdfCount ?? 0;
    dcmCount = r?.dcmCount ?? 0;
  }

  const syncPercent =
    totalConducted > 0
      ? Math.round((Math.min(matchedReady || readyInDrive, totalConducted) / totalConducted) * 1000) / 10
      : 0;

  const pdfBreakdownLabel = hasBaselines
    ? Array.from(baselines.values())
        .map((b) => `${b.partnerKey}: ${(b.ready - Math.floor(b.ready / 2)).toLocaleString("en-IN")}`)
        .join(" | ")
    : index
    ? `AKROSS: ${index.compiledSummary.byPartner.AKROSS.pdfCount.toLocaleString("en-IN")} | DAVO: ${index.compiledSummary.byPartner.DAVO.pdfCount.toLocaleString("en-IN")}`
    : "";

  const dcmBreakdownLabel = hasBaselines
    ? Array.from(baselines.values())
        .map((b) => `${b.partnerKey}: ${Math.floor(b.ready / 2).toLocaleString("en-IN")}`)
        .join(" | ")
    : index
    ? `AKROSS: ${index.compiledSummary.byPartner.AKROSS.dcmCount.toLocaleString("en-IN")} | DAVO: ${index.compiledSummary.byPartner.DAVO.dcmCount.toLocaleString("en-IN")}`
    : "";

  const breadcrumbs = index
    ? buildBreadcrumbs(index, targetId)
    : [{ id: rootId, name: "Medical_Files" }];

  return {
    configured: true,
    snapshotId: index ? `v2-${index.nodesById.size}` : "warming",
    syncedAt: index?.lastSyncedAt ?? null,
    isPartial: !index,
    crawlState: index ? "ready" : store.progress.phase === "error" ? "error" : "indexing",
    crawlError: store.progress.error,
    indexedNodes: index ? index.nodesById.size : store.progress.nodesFetched,
    baselineSource: hasBaselines ? "sheets" : "drive_only",
    currentFolder: {
      id: targetId,
      name: breadcrumbs[breadcrumbs.length - 1]?.name || "Medical_Files",
      depth: Math.max(0, breadcrumbs.length - 1),
      isRoot,
      breadcrumbs,
    },
    kpis: {
      totalConducted,
      readyInDrive,
      matchedReady,
      extrasCount,
      pdfCount,
      dcmCount,
      missingTotal,
      syncPercent,
      hasTargetBaseline: hasBaselines,
      childBreakdownLabel: hasBaselines
        ? `Matched: ${matchedReady.toLocaleString("en-IN")} | Extras: ${extrasCount.toLocaleString("en-IN")}`
        : `Live Drive Index (${readyInDrive.toLocaleString("en-IN")} files)`,
      pdfBreakdownLabel,
      dcmBreakdownLabel,
    },
    folders,
    files,
    missingBreakdown: isRoot ? buildMissingBreakdown(folders, baselines) : [],
    heatmap: isRoot ? buildHeatmapFromBaselinesAndIndex(baselines, index) : [],
    telemetry: {
      totalStorageBytes: index?.compiledSummary.totalBytes ?? 0,
      lastSyncedAt: index?.lastSyncedAt ?? null,
      syncDurationMs: index?.lastSyncDurationMs ?? store.progress.elapsedMs,
      streamRateMbps: 0,
      brokenLinksCount: 0,
      apiVersion: "Drive API v3",
      indexedNodeCount: index ? index.nodesById.size : store.progress.nodesFetched,
    },
  };
}

export async function runDriveSync(options?: { forceFull?: boolean }): Promise<{
  mode: "full" | "incremental" | "skipped";
  durationMs: number;
  indexedNodes: number;
  lastSyncedAt: string;
}> {
  if (options?.forceFull) {
    const res = await runVisionFullBaselineScan();
    return {
      mode: "full",
      durationMs: res.elapsedMs,
      indexedNodes: res.index.nodesById.size,
      lastSyncedAt: res.index.lastSyncedAt || new Date().toISOString(),
    };
  }
  const delta = await runVisionDeltaSync(true);
  return {
    mode: delta.mode === "bulk" ? "full" : delta.mode === "delta" ? "incremental" : "skipped",
    durationMs: delta.durationMs,
    indexedNodes: delta.indexedNodes,
    lastSyncedAt: delta.lastSyncedAt,
  };
}

export function getIndexedFileRows(folderId?: string): Array<{
  id: string;
  name: string;
  ext: string;
  sizeBytes: number;
  modifiedTime: string;
}> {
  const store = ensureVisionIndexLoaded();
  if (!store.index) return [];
  const list = folderId
    ? store.index.childrenByParentId.get(folderId) || []
    : Array.from(store.index.nodesById.values());
  return list
    .filter((n) => !n.isFolder && (n.ext === "dcm" || n.ext === "pdf"))
    .map((n) => ({
      id: n.id,
      name: n.name,
      ext: n.ext,
      sizeBytes: n.size,
      modifiedTime: n.modifiedTime,
    }));
}

export function listIndexedFilesUnderFolder(folderId: string): Array<{
  id: string;
  name: string;
  mimeType: string;
  relativePath: string;
}> {
  const store = ensureVisionIndexLoaded();
  if (!store.index) return [];
  const out: Array<{ id: string; name: string; mimeType: string; relativePath: string }> = [];
  const walk = (fid: string, prefix: string) => {
    const children = store.index!.childrenByParentId.get(fid) || [];
    for (const ch of children) {
      const rel = prefix ? `${prefix}/${ch.name}` : ch.name;
      if (ch.isFolder) walk(ch.id, rel);
      else if (ch.ext === "dcm" || ch.ext === "pdf") {
        out.push({ id: ch.id, name: ch.name, mimeType: ch.mimeType, relativePath: rel });
      }
    }
  };
  walk(folderId, "");
  return out;
}

export function getDriveIndexStatus(): {
  crawlState: "idle" | "indexing" | "ready" | "error";
  indexedNodes: number;
  syncedAt: string | null;
  lastMode: string;
  progress: ReturnType<typeof ensureVisionIndexLoaded>["progress"];
} {
  const store = ensureVisionIndexLoaded();
  return {
    crawlState: store.index ? "ready" : store.progress.phase === "error" ? "error" : "indexing",
    indexedNodes: store.index ? store.index.nodesById.size : store.progress.nodesFetched,
    syncedAt: store.index?.lastSyncedAt ?? null,
    lastMode: store.index?.lastMode ?? "empty",
    progress: store.progress,
  };
}

export function findIndexedFileByName(
  token: string,
  ext?: "pdf" | "dcm"
): { id: string; name: string; mime_type: string } | null {
  const store = ensureVisionIndexLoaded();
  if (!store.index) return null;
  const upper = token.trim().toUpperCase();
  const bucket = store.index.byNormalizedInmateId.get(upper);
  if (bucket) {
    const match = ext === "pdf" ? bucket.pdf[0] : ext === "dcm" ? bucket.dcm[0] : bucket.dcm[0] || bucket.pdf[0];
    if (match) return { id: match.id, name: match.name, mime_type: match.mimeType };
  }
  return null;
}

export async function syncDriveIndex(options?: { full?: boolean }): Promise<{
  mode: "full" | "incremental" | "skipped";
  durationMs: number;
  indexedNodes: number;
  lastSyncedAt: string;
}> {
  return runDriveSync({ forceFull: options?.full });
}

export async function listDriveFolderFilesRecursive(folderId: string): Promise<
  Array<{
    id: string;
    name: string;
    mimeType: string;
    relativePath: string;
  }>
> {
  return listIndexedFilesUnderFolder(folderId);
}

export interface DriveNodeRow {
  id: string;
  parent_id: string | null;
  name: string;
  mime_type: string;
  file_ext: string;
  size_bytes: number;
  modified_time: string;
  path_segments: string;
  is_quarantine: number;
}

export function listIndexedDriveFiles(options?: {
  facility?: string;
  month?: string;
  date?: string;
  fileTypes?: ("all" | "dcm" | "pdf")[];
  limit?: number;
  offset?: number;
}): DriveNodeRow[] {
  const store = ensureVisionIndexLoaded();
  if (!store.index) return [];
  const wantsAll = !options?.fileTypes || options.fileTypes.includes("all");
  const out: DriveNodeRow[] = [];
  for (const n of store.index.nodesById.values()) {
    if (n.isFolder || (n.ext !== "dcm" && n.ext !== "pdf")) continue;
    if (!wantsAll && !options!.fileTypes!.includes(n.ext)) continue;
    if (options?.facility && n.partner.toUpperCase() !== options.facility.toUpperCase()) continue;
    out.push({
      id: n.id,
      parent_id: n.parentId,
      name: n.name,
      mime_type: n.mimeType,
      file_ext: n.ext,
      size_bytes: n.size,
      modified_time: n.modifiedTime,
      path_segments: JSON.stringify([n.partner, n.name]),
      is_quarantine: 0,
    });
  }
  const start = Math.max(0, options?.offset || 0);
  const lim = options?.limit ? Math.max(1, options.limit) : out.length;
  return out.slice(start, start + lim);
}

export async function resolveDriveFileNode(params: {
  driveFileId?: string | null;
  patientId?: string | null;
  filename?: string | null;
  kind: "dicom" | "pdf";
}): Promise<{ id: string; name: string; mime_type: string } | null> {
  const store = ensureVisionIndexLoaded();
  const ext = params.kind === "pdf" ? "pdf" : "dcm";
  if (params.driveFileId && store.index) {
    const node = store.index.nodesById.get(params.driveFileId);
    if (node) return { id: node.id, name: node.name, mime_type: node.mimeType };
  }
  if (params.driveFileId) {
    return {
      id: params.driveFileId,
      name: params.filename || `${params.driveFileId}.${ext}`,
      mime_type: ext === "pdf" ? "application/pdf" : "application/dicom",
    };
  }
  const token = params.patientId || params.filename || "";
  return token ? findIndexedFileByName(token, ext) : null;
}

export function resetDriveIndexForTests(): void {
  const store = ensureVisionIndexLoaded();
  store.index = null;
  store.inFlightSync = null;
  store.loadedFromDisk = false;
}
