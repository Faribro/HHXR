/**
 * Pass 48 Hardened Drive Index & Live Browse Adapter (`HHXR/lib/vision/driveIndex.ts`)
 * ----------------------------------------------------------------------------------
 * - Serves instant children/counts from `globalThis.__HHXR_VISION_INDEX__` when indexed.
 * - Immediately discovers real top-level partner folders (`AKROSS`, `DAVO`) from Drive
 *   on cold start (NEVER substituting Google Sheet IDs as folder IDs!).
 * - Falls back to live Drive API v3 `listChildren(folderId)` while background indexing
 *   is still running so clicking `AKROSS` or `DAVO` always renders real subfolders/files.
 * - Reconciles `MISSING FILES BREAKDOWN` case-insensitively across all partners.
 */

import {
  DRIVE_FOLDER_MIME,
  getDriveStorageQuota,
  getFileMetadata,
  isDriveConfigured,
  listChildren,
  type DriveItem,
} from "./driveClient.ts";
import {
  getDriveExcludedFolders,
  getDriveRootFolderId,
  getMasterRegisterSheetConfigs,
  getTrackerSheetConfigs,
} from "./env.ts";
import {
  getLiveTrackerBaselinesWithStatus,
  lookupPartnerBaseline,
  type PartnerSheetBaseline,
} from "./sheetsBaseline.ts";
import {
  ensureVisionIndexLoaded,
  isVisibleRootPartnerFolder,
  type VisionDriveIndex,
  type VisionDriveNode,
} from "../visionDriveIndex.ts";
import {
  resolveVisionCrawlState,
  runVisionDeltaSync,
  runVisionFullBaselineScan,
  triggerBackgroundVisionSyncIfNeeded,
} from "../visionDriveSync.ts";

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
  missingEncounters: number;
  totalMissingFiles: number;
  missingDcm: number;
  missingPdf: number;
  queueSharePercent: number;
  hasTargetBaseline: boolean;
}

export interface ReconciledEncounterMath {
  conductedEncounters: number;
  readyEncounters: number;
  missingEncounters: number;
  availableDcmFiles: number | null;
  availablePdfFiles: number | null;
  missingDcmFiles: number;
  missingPdfFiles: number;
  totalMissingFiles: number;
}

/**
 * Pure Pass 64D mathematical invariant enforcer:
 * - Strictly separates Encounters from Files (never fabricates Math.floor(ready / 2)!).
 * - Guarantees `conductedEncounters - readyEncounters === missingEncounters`.
 */
export function reconcilePartnerEncounterMath(input: {
  conducted: number;
  readyInDrive: number;
  missingEncounters?: number;
  missingDcmFiles?: number;
  missingPdfFiles?: number;
  indexedDcmFiles?: number | null;
  indexedPdfFiles?: number | null;
}): ReconciledEncounterMath {
  const conductedEncounters = Math.max(0, Math.round(input.conducted || 0));
  const rawMissing =
    typeof input.missingEncounters === "number" && input.missingEncounters > 0
      ? Math.round(input.missingEncounters)
      : Math.max(0, conductedEncounters - Math.max(0, Math.round(input.readyInDrive || 0)));
  const missingEncounters = Math.min(conductedEncounters, Math.max(0, rawMissing));
  const readyEncounters = Math.max(0, conductedEncounters - missingEncounters);

  const missingDcmFiles = Math.max(0, Math.round(input.missingDcmFiles || 0));
  const missingPdfFiles = Math.max(0, Math.round(input.missingPdfFiles || 0));
  const totalMissingFiles = missingDcmFiles + missingPdfFiles;

  const availableDcmFiles =
    typeof input.indexedDcmFiles === "number" && input.indexedDcmFiles >= 0
      ? Math.round(input.indexedDcmFiles)
      : null;
  const availablePdfFiles =
    typeof input.indexedPdfFiles === "number" && input.indexedPdfFiles >= 0
      ? Math.round(input.indexedPdfFiles)
      : null;

  return {
    conductedEncounters,
    readyEncounters,
    missingEncounters,
    availableDcmFiles,
    availablePdfFiles,
    missingDcmFiles,
    missingPdfFiles,
    totalMissingFiles,
  };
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
  warnings?: string[];
  snapshotId: string;
  syncedAt: string | null;
  isPartial: boolean;
  browseSource?: "ram" | "live_drive";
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
    readyEncounters?: number;
    matchedReady: number;
    extrasCount: number;
    pdfCount: number;
    dcmCount: number;
    availableDcmFiles?: number | null;
    availablePdfFiles?: number | null;
    totalMissingFiles?: number;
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
    storageUsedBytes?: number;
    storageLimitBytes?: number;
    quotaPercent?: number | null;
    lastSyncedAt: string | null;
    syncDurationMs: number;
    streamRateMbps: number;
    brokenLinksCount: number;
    apiVersion: string;
    indexedNodeCount: number;
  };
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const PARTNER_DISCOVERY_TTL_MS = 60_000;
const LIVE_CHILDREN_TTL_MS = 25_000;
const MAX_CACHE_ENTRIES = 500;

export function isQuarantineName(name: string): boolean {
  return /^_QUARANTINE/i.test((name || "").trim());
}

function pruneTtlMap<V extends { fetchedAt: number }>(
  map: Map<string, V>,
  ttlMs: number,
  maxEntries = MAX_CACHE_ENTRIES
): void {
  const now = Date.now();
  for (const [k, v] of map.entries()) {
    if (now - v.fetchedAt >= ttlMs) map.delete(k);
  }
  if (map.size >= maxEntries) {
    const overflow = map.size - maxEntries + 1;
    let removed = 0;
    for (const k of map.keys()) {
      map.delete(k);
      removed += 1;
      if (removed >= overflow) break;
    }
  }
}

let cachedRootPartners: {
  rootId: string;
  fetchedAt: number;
  items: DriveItem[];
} | null = null;
const cachedLiveChildren = new Map<string, { fetchedAt: number; items: DriveItem[] }>();
const cachedMeta = new Map<string, { fetchedAt: number; item: DriveItem | null }>();

export function clearDriveDiscoveryCaches(): void {
  cachedRootPartners = null;
  cachedLiveChildren.clear();
  cachedMeta.clear();
}

function sheetUrl(id?: string): string | undefined {
  return id ? `https://docs.google.com/spreadsheets/d/${id}/edit` : undefined;
}

function classifyExtFromItem(name: string, mimeType: string): "dcm" | "pdf" | "folder" | "other" {
  if (mimeType === DRIVE_FOLDER_MIME) return "folder";
  const lower = (name || "").toLowerCase();
  if (lower.endsWith(".dcm") || lower.endsWith(".dicom")) return "dcm";
  if (lower.endsWith(".pdf") || mimeType === "application/pdf") return "pdf";
  return "other";
}

async function listLiveChildrenCached(folderId: string, ttlMs = LIVE_CHILDREN_TTL_MS): Promise<DriveItem[]> {
  const hit = cachedLiveChildren.get(folderId);
  if (hit && Date.now() - hit.fetchedAt < ttlMs) return hit.items;
  const items = await listChildren(folderId);
  pruneTtlMap(cachedLiveChildren, ttlMs);
  cachedLiveChildren.set(folderId, { fetchedAt: Date.now(), items });
  return items;
}

async function getMetaCached(fileId: string): Promise<DriveItem | null> {
  const hit = cachedMeta.get(fileId);
  if (hit && Date.now() - hit.fetchedAt < 120_000) return hit.item;
  const item = await getFileMetadata(fileId).catch(() => null);
  pruneTtlMap(cachedMeta, 120_000);
  cachedMeta.set(fileId, { fetchedAt: Date.now(), item });
  return item;
}

/**
 * IDOR / ancestor boundary guard verifying a requested Drive folder or file ID
 * sits inside the configured `Medical_Files` archive root.
 */
export async function verifyFolderInMedicalRoot(
  targetId: string,
  rootId: string = getDriveRootFolderId()
): Promise<boolean> {
  const cleanTarget = (targetId || "").trim();
  const cleanRoot = (rootId || "").trim();
  if (!cleanTarget || !cleanRoot) return false;
  if (cleanTarget === cleanRoot) return true;

  const store = ensureVisionIndexLoaded();
  if (store.index) {
    let cur: string | null = cleanTarget;
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      if (cur === cleanRoot) return true;
      const node = store.index.nodesById.get(cur);
      if (!node) break;
      cur = node.parentId;
    }
    // If target was present in index without reaching root, deny immediately
    if (store.index.nodesById.has(cleanTarget)) return false;
  }

  // Fallback for cold-start or freshly added Drive nodes: walk parent metadata up to 8 hops
  let cur: string | null = cleanTarget;
  const seen = new Set<string>();
  for (let depth = 0; depth < 8 && cur && !seen.has(cur); depth += 1) {
    seen.add(cur);
    if (cur === cleanRoot) return true;
    const meta = await getMetaCached(cur);
    if (!meta) return false;
    cur = meta.parents?.[0] ?? null;
  }
  return false;
}

/**
 * Discovers immediate top-level partner folders (`AKROSS`, `DAVO`) directly from Google Drive
 * with real Drive folder IDs before deep recursive indexing completes.
 */
export async function discoverTopLevelPartners(
  rootId: string,
  excluded: ReadonlySet<string> = getDriveExcludedFolders()
): Promise<{ partners: DriveItem[]; error?: string }> {
  if (
    cachedRootPartners &&
    cachedRootPartners.rootId === rootId &&
    Date.now() - cachedRootPartners.fetchedAt < PARTNER_DISCOVERY_TTL_MS
  ) {
    return {
      partners: cachedRootPartners.items.filter(
        (f) => f.mimeType === DRIVE_FOLDER_MIME && isVisibleRootPartnerFolder(f.name, excluded)
      ),
    };
  }

  try {
    const raw = await listChildren(rootId);
    cachedRootPartners = { rootId, fetchedAt: Date.now(), items: raw };
    const partners = raw.filter(
      (f) => f.mimeType === DRIVE_FOLDER_MIME && isVisibleRootPartnerFolder(f.name, excluded)
    );
    return { partners };
  } catch (err) {
    return {
      partners: [],
      error: err instanceof Error ? err.message : "Failed to list root Drive folders.",
    };
  }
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

async function buildLiveBreadcrumbs(rootId: string, targetId: string): Promise<BreadcrumbItem[]> {
  if (targetId === rootId) return [{ id: rootId, name: "Medical_Files" }];
  const chain: BreadcrumbItem[] = [];
  let cur: string | null = targetId;
  const seen = new Set<string>();
  for (let depth = 0; depth < 6 && cur && !seen.has(cur); depth += 1) {
    seen.add(cur);
    if (cur === rootId) {
      chain.push({ id: rootId, name: "Medical_Files" });
      break;
    }
    const meta = await getMetaCached(cur);
    if (!meta) {
      chain.push({ id: cur, name: "Folder" });
      break;
    }
    chain.push({ id: meta.id, name: meta.name });
    cur = meta.parents?.[0] ?? null;
  }
  if (!chain.some((c) => c.id === rootId)) {
    chain.push({ id: rootId, name: "Medical_Files" });
  }
  chain.reverse();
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

/**
 * Pure reconciled Missing Files Breakdown builder.
 * Ensures case-insensitive matching against `baselines` and guarantees that
 * `sum(missingTotal)` matches the `PENDING` badge across both `AKROSS` and `DAVO`.
 */
export function buildMissingBreakdown(
  folders: FolderSummary[],
  baselines: ReadonlyMap<string, PartnerSheetBaseline>
): MissingBreakdownEntry[] {
  const seenKeys = new Set<string>();
  const raw: Array<Omit<MissingBreakdownEntry, "queueSharePercent">> = [];

  for (const f of folders) {
    const b = lookupPartnerBaseline(baselines, f.name);
    if (b) {
      seenKeys.add(b.partnerKey.toUpperCase());
      const math = reconcilePartnerEncounterMath({
        conducted: b.conducted,
        readyInDrive: b.ready,
        missingEncounters: b.missingTotal,
        missingDcmFiles: b.missingDcm,
        missingPdfFiles: b.missingPdf,
      });
      raw.push({
        id: f.id,
        name: f.name,
        conducted: math.conductedEncounters,
        ready: math.readyEncounters,
        missingTotal: math.missingEncounters,
        missingEncounters: math.missingEncounters,
        totalMissingFiles: math.totalMissingFiles,
        missingDcm: math.missingDcmFiles,
        missingPdf: math.missingPdfFiles,
        hasTargetBaseline: true,
      });
    } else {
      raw.push({
        id: f.id,
        name: f.name,
        conducted: f.totalFiles,
        ready: f.totalFiles,
        missingTotal: 0,
        missingEncounters: 0,
        totalMissingFiles: 0,
        missingDcm: 0,
        missingPdf: 0,
        hasTargetBaseline: false,
      });
    }
  }

  // Ensure configured partners with a baseline never disappear from the breakdown math
  for (const b of baselines.values()) {
    if (seenKeys.has(b.partnerKey.toUpperCase())) continue;
    const math = reconcilePartnerEncounterMath({
      conducted: b.conducted,
      readyInDrive: b.ready,
      missingEncounters: b.missingTotal,
      missingDcmFiles: b.missingDcm,
      missingPdfFiles: b.missingPdf,
    });
    raw.push({
      id: `baseline-${b.partnerKey}`,
      name: b.partnerKey,
      conducted: math.conductedEncounters,
      ready: math.readyEncounters,
      missingTotal: math.missingEncounters,
      missingEncounters: math.missingEncounters,
      totalMissingFiles: math.totalMissingFiles,
      missingDcm: math.missingDcmFiles,
      missingPdf: math.missingPdfFiles,
      hasTargetBaseline: true,
    });
  }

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
  const excluded = getDriveExcludedFolders();
  const { baselines, warnings: baselineWarnings } = await getLiveTrackerBaselinesWithStatus().catch(
    () => ({ baselines: new Map<string, PartnerSheetBaseline>(), warnings: ["Tracker Sheets baseline lookup failed."] })
  );
  const warnings: string[] = [...baselineWarnings];
  const masterCfgs = getMasterRegisterSheetConfigs();
  const trackerCfgs = getTrackerSheetConfigs();
  const trackerByName = new Map(
    trackerCfgs.filter((c) => c.name).map((c) => [c.name!.toUpperCase(), c.id])
  );
  const masterByName = new Map(
    masterCfgs.filter((c) => c.name).map((c) => [c.name!.toUpperCase(), c.id])
  );

  // Start flat bulk scan in the background ONLY if no snapshot exists yet
  if (!store.index) {
    triggerBackgroundVisionSyncIfNeeded();
  }

  const index = store.index;
  const targetId = options.folderId || rootId;
  const isRoot = !options.folderId || options.folderId === rootId;
  const includeQuarantine = Boolean(options.includeQuarantine);

  if (!isRoot) {
    const allowed = await verifyFolderInMedicalRoot(targetId, rootId);
    if (!allowed) {
      throw new Error("Drive folder access denied: HTTP 403 outside Medical_Files archive.");
    }
  }

  let browseSource: "ram" | "live_drive" = "ram";
  let folders: FolderSummary[] = [];
  let files: DriveFileSummary[] = [];
  let breadcrumbs: BreadcrumbItem[] = [{ id: rootId, name: "Medical_Files" }];

  const indexedChildren: VisionDriveNode[] | undefined = index
    ? index.childrenByParentId.get(targetId)
    : undefined;

  if (index && indexedChildren && indexedChildren.length > 0) {
    browseSource = "ram";
    const visibleRaw = indexedChildren.filter((ch) => {
      if (!ch.isFolder) return true;
      if (isRoot && !isVisibleRootPartnerFolder(ch.name, excluded)) return false;
      if (!includeQuarantine && isQuarantineName(ch.name)) return false;
      return true;
    });

    const nameCounts = new Map<string, number>();
    for (const ch of visibleRaw) {
      if (ch.isFolder) {
        const k = ch.name.toLowerCase();
        nameCounts.set(k, (nameCounts.get(k) || 0) + 1);
      }
    }

    folders = visibleRaw
      .filter((ch) => ch.isFolder)
      .map((ch) => {
        const r = index.folderRollups.get(ch.id);
        const b = isRoot ? lookupPartnerBaseline(baselines, ch.name) : undefined;
        const totalFiles = r && r.totalFiles > 0 ? r.totalFiles : b?.ready ?? 0;
        // Pass 64D: NEVER fabricate a 50/50 split when real Drive file counts aren't indexed yet
        const dcmCount = r && r.totalFiles > 0 ? r.dcmCount : 0;
        const pdfCount = r && r.totalFiles > 0 ? r.pdfCount : 0;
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
          isQuarantine: ch.name.startsWith("_QUARANTINE"),
          isPendingRollup: !(r && r.totalFiles > 0),
          isDuplicateName: (nameCounts.get(ch.name.toLowerCase()) || 0) > 1,
          trackerSheetUrl: isRoot
            ? sheetUrl(b?.sheetId || trackerByName.get(ch.name.toUpperCase()))
            : undefined,
          masterRegisterSheetUrl: isRoot
            ? sheetUrl(masterByName.get(ch.name.toUpperCase()))
            : undefined,
        };
      });

    files = visibleRaw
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

    breadcrumbs = buildBreadcrumbs(index, targetId);
  } else {
    // Live Drive API fallback (cold start, still INDEXING, or folder absent from partial cache)
    browseSource = "live_drive";
    if (isRoot) {
      const { partners, error: rootErr } = await discoverTopLevelPartners(rootId, excluded);
      if (rootErr) {
        throw new Error(rootErr);
      }
      folders = partners.map((ch) => {
        const b = lookupPartnerBaseline(baselines, ch.name);
        return {
          id: ch.id, // ALWAYS real Google Drive folder ID (never b.sheetId!)
          name: ch.name,
          totalFiles: b?.ready ?? 0,
          dcmCount: 0,
          pdfCount: 0,
          otherFilesCount: 0,
          childFolderCount: 0,
          sizeBytes: 0,
          modifiedTime: ch.modifiedTime || "",
          isQuarantine: false,
          isPendingRollup: !index,
          trackerSheetUrl: sheetUrl(b?.sheetId || trackerByName.get(ch.name.toUpperCase())),
          masterRegisterSheetUrl: sheetUrl(masterByName.get(ch.name.toUpperCase())),
        };
      });
      breadcrumbs = [{ id: rootId, name: index?.rootName || "Medical_Files" }];
    } else {
      // Throw upstream Drive errors (401/403/404/5xx) so UI shows Error + Retry instead of empty folder
      const liveItems = await listLiveChildrenCached(targetId);
      const nameCounts = new Map<string, number>();
      for (const ch of liveItems) {
        if (ch.mimeType === DRIVE_FOLDER_MIME) {
          const k = ch.name.toLowerCase();
          nameCounts.set(k, (nameCounts.get(k) || 0) + 1);
        }
      }

      folders = liveItems
        .filter(
          (ch) =>
            ch.mimeType === DRIVE_FOLDER_MIME &&
            (includeQuarantine || !isQuarantineName(ch.name))
        )
        .map((ch) => {
          const r = index?.folderRollups.get(ch.id);
          return {
            id: ch.id,
            name: ch.name,
            totalFiles: r?.totalFiles ?? 0,
            dcmCount: r?.dcmCount ?? 0,
            pdfCount: r?.pdfCount ?? 0,
            otherFilesCount: 0,
            childFolderCount: r?.directChildCount ?? 0,
            sizeBytes: r?.totalBytes ?? 0,
            modifiedTime: ch.modifiedTime || "",
            isQuarantine: ch.name.startsWith("_QUARANTINE"),
            isPendingRollup: !r,
            isDuplicateName: (nameCounts.get(ch.name.toLowerCase()) || 0) > 1,
          };
        });

      files = liveItems
        .filter((ch) => {
          const ext = classifyExtFromItem(ch.name, ch.mimeType);
          return ext === "dcm" || ext === "pdf";
        })
        .map((ch) => {
          const ext = classifyExtFromItem(ch.name, ch.mimeType);
          const endpoint = ext === "pdf" ? "pdf" : "dicom";
          return {
            id: ch.id,
            name: ch.name,
            ext,
            mimeType: ch.mimeType,
            sizeBytes: ch.size || 0,
            modifiedTime: ch.modifiedTime || "",
            viewUrl: `/api/vision/files/${endpoint}?driveFileId=${encodeURIComponent(ch.id)}`,
            downloadUrl: `/api/vision/files/${endpoint}?driveFileId=${encodeURIComponent(ch.id)}&download=1`,
          };
        });

      breadcrumbs = index
        ? buildBreadcrumbs(index, targetId)
        : await buildLiveBreadcrumbs(rootId, targetId);
    }
  }

  // Flag any expected partner configured in Tracker Sheets that is missing from Drive root
  if (isRoot) {
    const folderNameSet = new Set(folders.map((f) => f.name.toUpperCase()));
    for (const b of baselines.values()) {
      if (!folderNameSet.has(b.partnerKey.toUpperCase())) {
        warnings.push(`Partner folder "${b.partnerKey}" was not found under Medical_Files.`);
      }
    }
  }

  const hasBaselines = baselines.size > 0;
  let totalConducted = 0;
  let readyInDrive = 0;
  let readyEncounters = 0;
  let matchedReady = 0;
  let extrasCount = 0;
  let pdfCount = 0;
  let dcmCount = 0;
  let availableDcmFiles: number | null = null;
  let availablePdfFiles: number | null = null;
  let totalMissingFiles = 0;
  let missingTotal = 0;

  if (isRoot && hasBaselines) {
    for (const b of baselines.values()) {
      const m = reconcilePartnerEncounterMath({
        conducted: b.conducted,
        readyInDrive: b.ready,
        missingEncounters: b.missingTotal,
        missingDcmFiles: b.missingDcm,
        missingPdfFiles: b.missingPdf,
      });
      totalConducted += m.conductedEncounters;
      readyInDrive += b.ready;
      readyEncounters += m.readyEncounters;
      matchedReady += b.matchedReady;
      extrasCount += b.extras;
      missingTotal += m.missingEncounters;
      totalMissingFiles += m.totalMissingFiles;
    }
    if (index && index.compiledSummary.totalFiles > 0) {
      availableDcmFiles = index.compiledSummary.dcmCount;
      availablePdfFiles = index.compiledSummary.pdfCount;
      dcmCount = availableDcmFiles;
      pdfCount = availablePdfFiles;
    }
  } else if (index) {
    const r = index.folderRollups.get(targetId);
    readyInDrive = r?.totalFiles ?? files.length;
    readyEncounters = readyInDrive;
    totalConducted = readyInDrive;
    matchedReady = readyInDrive;
    pdfCount = r?.pdfCount ?? files.filter((f) => f.ext === "pdf").length;
    dcmCount = r?.dcmCount ?? files.filter((f) => f.ext === "dcm").length;
    availablePdfFiles = pdfCount;
    availableDcmFiles = dcmCount;
  } else {
    readyInDrive = files.length;
    readyEncounters = readyInDrive;
    totalConducted = readyInDrive;
    matchedReady = readyInDrive;
    pdfCount = files.filter((f) => f.ext === "pdf").length;
    dcmCount = files.filter((f) => f.ext === "dcm").length;
    availablePdfFiles = files.length > 0 ? pdfCount : null;
    availableDcmFiles = files.length > 0 ? dcmCount : null;
  }

  const syncPercent =
    totalConducted > 0
      ? Math.round((Math.min(readyEncounters, totalConducted) / totalConducted) * 1000) / 10
      : 0;

  const pdfBreakdownLabel =
    availablePdfFiles !== null && index
      ? `AKROSS: ${index.compiledSummary.byPartner.AKROSS.pdfCount.toLocaleString("en-IN")} | DAVO: ${index.compiledSummary.byPartner.DAVO.pdfCount.toLocaleString("en-IN")}`
      : "Awaiting live Drive file index";

  const dcmBreakdownLabel =
    availableDcmFiles !== null && index
      ? `AKROSS: ${index.compiledSummary.byPartner.AKROSS.dcmCount.toLocaleString("en-IN")} | DAVO: ${index.compiledSummary.byPartner.DAVO.dcmCount.toLocaleString("en-IN")}`
      : "Awaiting live Drive file index";

  const crawl = resolveVisionCrawlState(store);
  const quota = isRoot ? await getDriveStorageQuota().catch(() => null) : null;
  const indexedNodeCount = index ? index.nodesById.size : store.progress.nodesFetched;
  const storageUsedBytes = quota?.usageBytes ?? index?.compiledSummary.totalBytes ?? 0;
  const storageLimitBytes = quota?.limitBytes ?? 0;
  const quotaPercent =
    storageLimitBytes > 0
      ? Math.min(100, Math.round((storageUsedBytes / storageLimitBytes) * 1000) / 10)
      : null;

  return {
    configured: true,
    warnings: warnings.length > 0 ? warnings : undefined,
    snapshotId: index ? `v2-${index.nodesById.size}` : "warming",
    syncedAt: index?.lastSyncedAt ?? null,
    isPartial: !index,
    browseSource,
    crawlState: crawl.crawlState,
    crawlError: crawl.crawlError,
    indexedNodes: indexedNodeCount,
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
      readyEncounters,
      matchedReady,
      extrasCount,
      pdfCount,
      dcmCount,
      availableDcmFiles,
      availablePdfFiles,
      totalMissingFiles,
      missingTotal,
      syncPercent,
      hasTargetBaseline: hasBaselines,
      childBreakdownLabel: hasBaselines
        ? `Complete: ${readyEncounters.toLocaleString("en-IN")} | Missing: ${missingTotal.toLocaleString("en-IN")}`
        : `Live Drive Index (${readyInDrive.toLocaleString("en-IN")} files)`,
      pdfBreakdownLabel,
      dcmBreakdownLabel,
    },
    folders,
    files,
    missingBreakdown: isRoot ? buildMissingBreakdown(folders, baselines) : [],
    heatmap: isRoot ? buildHeatmapFromBaselinesAndIndex(baselines, index) : [],
    telemetry: {
      totalStorageBytes: index?.compiledSummary.totalBytes ?? storageUsedBytes,
      storageUsedBytes,
      storageLimitBytes,
      quotaPercent,
      lastSyncedAt: index?.lastSyncedAt ?? null,
      syncDurationMs: index?.lastSyncDurationMs ?? store.progress.elapsedMs,
      streamRateMbps: 0,
      brokenLinksCount: 0,
      apiVersion: "Drive API v3",
      indexedNodeCount,
    },
  };
}

export async function runDriveSync(options?: { forceFull?: boolean }): Promise<{
  mode: "full" | "incremental" | "skipped";
  durationMs: number;
  indexedNodes: number;
  lastSyncedAt: string;
}> {
  clearDriveDiscoveryCaches();
  if (options?.forceFull) {
    const store = ensureVisionIndexLoaded();
    if (store.inFlightSync) {
      const idx = await store.inFlightSync;
      return {
        mode: "full",
        durationMs: idx.lastSyncDurationMs,
        indexedNodes: idx.nodesById.size,
        lastSyncedAt: idx.lastSyncedAt || new Date().toISOString(),
      };
    }
    const p = runVisionFullBaselineScan().then((r) => r.index);
    store.inFlightSync = p;
    try {
      const idx = await p;
      return {
        mode: "full",
        durationMs: idx.lastSyncDurationMs,
        indexedNodes: idx.nodesById.size,
        lastSyncedAt: idx.lastSyncedAt || new Date().toISOString(),
      };
    } finally {
      store.inFlightSync = null;
    }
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

export function listIndexedFilesUnderFolder(
  folderId: string,
  options?: { includeQuarantine?: boolean }
): Array<{
  id: string;
  name: string;
  mimeType: string;
  relativePath: string;
}> {
  const store = ensureVisionIndexLoaded();
  if (!store.index) return [];
  const includeQuarantine = Boolean(options?.includeQuarantine);
  const out: Array<{ id: string; name: string; mimeType: string; relativePath: string }> = [];
  const walk = (fid: string, prefix: string) => {
    const children = store.index!.childrenByParentId.get(fid) || [];
    for (const ch of children) {
      if (ch.isFolder && !includeQuarantine && isQuarantineName(ch.name)) continue;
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
  clearDriveDiscoveryCaches();
}
