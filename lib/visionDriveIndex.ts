import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

export type VisionPartner = "AKROSS" | "DAVO" | "OTHER";

export interface VisionDriveNode {
  id: string;
  name: string;
  mimeType: string;
  parentId: string | null;
  isFolder: boolean;
  ext: "dcm" | "pdf" | "folder" | "other";
  size: number;
  modifiedTime: string;
  partner: VisionPartner;
}

export interface VisionFolderRollup {
  totalFiles: number;
  dcmCount: number;
  pdfCount: number;
  totalBytes: number;
  directChildCount: number;
}

export interface VisionDriveChange {
  fileId: string;
  removed?: boolean;
  file?: {
    id: string;
    name?: string;
    mimeType?: string;
    parents?: string[];
    trashed?: boolean;
    modifiedTime?: string;
    size?: string | number;
  } | null;
}

export interface VisionPartnerStats {
  partner: "AKROSS" | "DAVO";
  totalFiles: number;
  dcmCount: number;
  pdfCount: number;
  bytes: number;
}

export interface VisionCompiledSummary {
  totalFiles: number;
  dcmCount: number;
  pdfCount: number;
  totalBytes: number;
  folderCount: number;
  byPartner: {
    AKROSS: VisionPartnerStats;
    DAVO: VisionPartnerStats;
  };
  monthlyCounts: Record<string, number>;
  updatedAt: string;
}

export interface VisionScanProgress {
  phase: "idle" | "scanning" | "rolling_up" | "ready" | "error";
  pagesFetched: number;
  nodesFetched: number;
  keptNodes: number;
  http403Count: number;
  http429Count: number;
  elapsedMs: number;
  startedAtMs?: number;
  error?: string;
}

export interface VisionDriveIndex {
  version: 2;
  rootFolderId: string;
  rootName: string;
  driveId: string | null;
  partnerRootIds: Partial<Record<"AKROSS" | "DAVO", string>>;
  changePageToken: string | null;
  nodesById: Map<string, VisionDriveNode>;
  childrenByParentId: Map<string, VisionDriveNode[]>;
  folderRollups: Map<string, VisionFolderRollup>;
  byNormalizedInmateId: Map<string, { dcm: VisionDriveNode[]; pdf: VisionDriveNode[] }>;
  compiledSummary: VisionCompiledSummary;
  lastSyncedAt: string | null;
  lastMode: "snapshot" | "delta" | "bulk" | "empty";
  lastSyncDurationMs: number;
  lastSyncAtMs: number;
}

export interface VisionBrowseOptions {
  folderId?: string | null;
  sort?: "name_asc" | "name_desc" | "files_desc";
  q?: string;
  limit?: number;
  offset?: number;
}

export interface VisionBrowseResult {
  folderId: string | null;
  total: number;
  items: VisionDriveNode[];
  elapsedMs: number;
}

export interface VisionIndexStore {
  index: VisionDriveIndex | null;
  inFlightSync: Promise<VisionDriveIndex> | null;
  loadedFromDisk: boolean;
  bootMs: number;
  progress: VisionScanProgress;
}

export interface FlatDriveApiFile {
  id: string;
  name?: string;
  mimeType?: string;
  parents?: string[];
  modifiedTime?: string;
  size?: string | number;
  trashed?: boolean;
}

export interface FlatDriveListPage {
  files?: FlatDriveApiFile[];
  nextPageToken?: string;
}

export const DRIVE_FOLDER_MIME = "application/vnd.google-apps.folder";
export const DELTA_SYNC_COOLDOWN_MS = 15_000;
const SOFT_TTL_MS = 5 * 60_000;
const RETRY_DELAYS_MS = [3000, 6000, 12_000, 24_000, 60_000] as const;

/**
 * Pure filter hiding internal/housekeeping top-level folders (`_ROOT_SWEEP`,
 * `_AUTOMATION_TEST`, and configured `GOOGLE_DRIVE_EXCLUDED_FOLDERS` entries)
 * so the root Medical Files archive always presents clean partner folders (`AKROSS`, `DAVO`).
 */
export function isVisibleRootPartnerFolder(
  name: string,
  excludedFolders: ReadonlySet<string> = new Set()
): boolean {
  const trimmed = (name || "").trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("_")) return false;
  if (excludedFolders.has(trimmed.toLowerCase())) return false;
  return true;
}

const INMATE_ID_REGEX = /\b([A-Z]{2}-[A-Z]{2}-[A-Z0-9]{2,6}-[A-Z0-9]{2,6}-\d{3,6})\b/i;

export function normalizeVisionInmateId(nameOrId: string): string | null {
  const m = nameOrId.match(INMATE_ID_REGEX);
  if (m) return m[1].toUpperCase();
  const stem = nameOrId.replace(/\.(dcm|dicom|pdf)$/i, "").trim();
  if (/^[A-Z0-9_-]{6,32}$/i.test(stem) && /\d{3,}/.test(stem)) {
    return stem.toUpperCase();
  }
  return null;
}

function classifyExt(name: string, mimeType: string): VisionDriveNode["ext"] {
  if (mimeType === DRIVE_FOLDER_MIME) return "folder";
  const lower = name.toLowerCase();
  if (lower.endsWith(".dcm") || lower.endsWith(".dicom")) return "dcm";
  if (lower.endsWith(".pdf") || mimeType === "application/pdf") return "pdf";
  return "other";
}

function emptyPartnerStats(partner: "AKROSS" | "DAVO"): VisionPartnerStats {
  return { partner, totalFiles: 0, dcmCount: 0, pdfCount: 0, bytes: 0 };
}

function createEmptySummary(): VisionCompiledSummary {
  return {
    totalFiles: 0,
    dcmCount: 0,
    pdfCount: 0,
    totalBytes: 0,
    folderCount: 0,
    byPartner: {
      AKROSS: emptyPartnerStats("AKROSS"),
      DAVO: emptyPartnerStats("DAVO"),
    },
    monthlyCounts: {},
    updatedAt: new Date().toISOString(),
  };
}

function extractMonthKey(modifiedTime: string): string | null {
  const m = modifiedTime.match(/^(\d{4}-\d{2})/);
  return m ? m[1] : null;
}

/**
 * Lowest possible Google Drive `Total Query Cost` parameters:
 * - Strictly `q: "trashed = false"` (zero `in parents`, zero `name contains`, zero `or`, zero `orderBy`).
 */
export function buildFlatScanParams(
  pageToken?: string | null,
  driveId?: string | null
): Record<string, string> {
  const params: Record<string, string> = {
    q: "trashed = false",
    pageSize: "1000",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
    corpora: driveId ? "drive" : "allDrives",
    fields: "nextPageToken,files(id,name,mimeType,parents,modifiedTime,size)",
  };
  if (driveId) params.driveId = driveId;
  if (pageToken) params.pageToken = pageToken;
  return params;
}

/**
 * Single-pass bottom-up rollup computing exact `{ totalFiles, dcmCount, pdfCount, totalBytes, directChildCount }`
 * for every folder at every nesting depth in RAM (`< 30ms` for 150k+ nodes).
 */
export function rollupFolderCounts(
  index: Pick<VisionDriveIndex, "nodesById" | "childrenByParentId" | "rootFolderId">
): Map<string, VisionFolderRollup> {
  const rollups = new Map<string, VisionFolderRollup>();

  const compute = (folderId: string, visiting: Set<string>): VisionFolderRollup => {
    const cached = rollups.get(folderId);
    if (cached) return cached;
    if (visiting.has(folderId)) {
      return { totalFiles: 0, dcmCount: 0, pdfCount: 0, totalBytes: 0, directChildCount: 0 };
    }
    visiting.add(folderId);

    const children = index.childrenByParentId.get(folderId) || [];
    let totalFiles = 0;
    let dcmCount = 0;
    let pdfCount = 0;
    let totalBytes = 0;

    for (let i = 0; i < children.length; i += 1) {
      const ch = children[i];
      if (ch.isFolder) {
        const sub = compute(ch.id, visiting);
        totalFiles += sub.totalFiles;
        dcmCount += sub.dcmCount;
        pdfCount += sub.pdfCount;
        totalBytes += sub.totalBytes;
      } else if (ch.ext === "dcm" || ch.ext === "pdf") {
        totalFiles += 1;
        totalBytes += ch.size;
        if (ch.ext === "dcm") dcmCount += 1;
        else pdfCount += 1;
      }
    }

    visiting.delete(folderId);
    const out: VisionFolderRollup = {
      totalFiles,
      dcmCount,
      pdfCount,
      totalBytes,
      directChildCount: children.length,
    };
    rollups.set(folderId, out);
    return out;
  };

  if (index.rootFolderId) {
    compute(index.rootFolderId, new Set());
  }
  for (const [id, node] of index.nodesById) {
    if (node.isFolder && !rollups.has(id)) {
      compute(id, new Set());
    }
  }
  return rollups;
}

function addToParentMap(map: Map<string, VisionDriveNode[]>, node: VisionDriveNode): void {
  const key = node.parentId || "__ROOT__";
  let list = map.get(key);
  if (!list) {
    list = [];
    map.set(key, list);
  }
  list.push(node);
}

function removeFromParentMap(
  map: Map<string, VisionDriveNode[]>,
  parentId: string | null,
  nodeId: string
): void {
  const key = parentId || "__ROOT__";
  const list = map.get(key);
  if (!list) return;
  const idx = list.findIndex((n) => n.id === nodeId);
  if (idx >= 0) list.splice(idx, 1);
  if (list.length === 0) map.delete(key);
}

function addToInmateMap(
  map: Map<string, { dcm: VisionDriveNode[]; pdf: VisionDriveNode[] }>,
  node: VisionDriveNode
): void {
  if (node.isFolder || (node.ext !== "dcm" && node.ext !== "pdf")) return;
  const key = normalizeVisionInmateId(node.name);
  if (!key) return;
  let bucket = map.get(key);
  if (!bucket) {
    bucket = { dcm: [], pdf: [] };
    map.set(key, bucket);
  }
  if (node.ext === "dcm") bucket.dcm.push(node);
  else bucket.pdf.push(node);
}

function removeFromInmateMap(
  map: Map<string, { dcm: VisionDriveNode[]; pdf: VisionDriveNode[] }>,
  node: VisionDriveNode
): void {
  if (node.isFolder || (node.ext !== "dcm" && node.ext !== "pdf")) return;
  const key = normalizeVisionInmateId(node.name);
  if (!key) return;
  const bucket = map.get(key);
  if (!bucket) return;
  if (node.ext === "dcm") bucket.dcm = bucket.dcm.filter((n) => n.id !== node.id);
  else bucket.pdf = bucket.pdf.filter((n) => n.id !== node.id);
  if (bucket.dcm.length === 0 && bucket.pdf.length === 0) map.delete(key);
}

function adjustSummary(
  summary: VisionCompiledSummary,
  node: VisionDriveNode,
  delta: 1 | -1
): void {
  if (node.isFolder) {
    summary.folderCount += delta;
    return;
  }
  if (node.ext !== "dcm" && node.ext !== "pdf") return;

  summary.totalFiles += delta;
  summary.totalBytes += delta * node.size;
  if (node.ext === "dcm") summary.dcmCount += delta;
  else summary.pdfCount += delta;

  if (node.partner === "AKROSS" || node.partner === "DAVO") {
    const p = summary.byPartner[node.partner];
    p.totalFiles += delta;
    p.bytes += delta * node.size;
    if (node.ext === "dcm") p.dcmCount += delta;
    else p.pdfCount += delta;
  }

  const mk = extractMonthKey(node.modifiedTime);
  if (mk) {
    const next = (summary.monthlyCounts[mk] || 0) + delta;
    if (next <= 0) delete summary.monthlyCounts[mk];
    else summary.monthlyCounts[mk] = next;
  }
}

export function buildVisionDriveIndexFromFlatList(
  nodes: readonly VisionDriveNode[],
  meta: {
    rootFolderId: string;
    rootName?: string;
    driveId?: string | null;
    partnerRootIds?: Partial<Record<"AKROSS" | "DAVO", string>>;
    changePageToken?: string | null;
    lastMode?: VisionDriveIndex["lastMode"];
    lastSyncDurationMs?: number;
  }
): VisionDriveIndex {
  const nodesById = new Map<string, VisionDriveNode>();
  const childrenByParentId = new Map<string, VisionDriveNode[]>();
  const byNormalizedInmateId = new Map<
    string,
    { dcm: VisionDriveNode[]; pdf: VisionDriveNode[] }
  >();
  const compiledSummary = createEmptySummary();

  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    nodesById.set(node.id, node);
    addToParentMap(childrenByParentId, node);
    addToInmateMap(byNormalizedInmateId, node);
    adjustSummary(compiledSummary, node, 1);
  }

  const now = new Date().toISOString();
  compiledSummary.updatedAt = now;

  const index: VisionDriveIndex = {
    version: 2,
    rootFolderId: meta.rootFolderId,
    rootName: meta.rootName || "Medical_Files",
    driveId: meta.driveId ?? null,
    partnerRootIds: meta.partnerRootIds ? { ...meta.partnerRootIds } : {},
    changePageToken: meta.changePageToken ?? null,
    nodesById,
    childrenByParentId,
    folderRollups: new Map(),
    byNormalizedInmateId,
    compiledSummary,
    lastSyncedAt: now,
    lastMode: meta.lastMode ?? "bulk",
    lastSyncDurationMs: meta.lastSyncDurationMs ?? 0,
    lastSyncAtMs: Date.now(),
  };

  index.folderRollups = rollupFolderCounts(index);
  return index;
}

function inferPartner(
  nodeParentId: string | null,
  nodeName: string,
  index: VisionDriveIndex
): VisionPartner {
  const upper = nodeName.toUpperCase();
  if (upper === "AKROSS") return "AKROSS";
  if (upper === "DAVO") return "DAVO";
  let cur = nodeParentId;
  for (let depth = 0; depth < 12 && cur; depth += 1) {
    if (index.partnerRootIds.AKROSS && cur === index.partnerRootIds.AKROSS) return "AKROSS";
    if (index.partnerRootIds.DAVO && cur === index.partnerRootIds.DAVO) return "DAVO";
    const parentNode = index.nodesById.get(cur);
    if (!parentNode) break;
    if (parentNode.partner === "AKROSS" || parentNode.partner === "DAVO") {
      return parentNode.partner;
    }
    cur = parentNode.parentId;
  }
  return "OTHER";
}

function isDescendantOfRoot(
  parentId: string | null,
  rootFolderId: string,
  nodesById: Map<string, VisionDriveNode>
): boolean {
  let cur = parentId;
  for (let depth = 0; depth < 20 && cur; depth += 1) {
    if (cur === rootFolderId) return true;
    const p = nodesById.get(cur);
    if (!p) return false;
    cur = p.parentId;
  }
  return false;
}

export function applyDriveChangesDelta(
  index: VisionDriveIndex,
  changes: readonly VisionDriveChange[],
  newStartPageToken?: string | null
): { applied: number; removed: number; elapsedMs: number } {
  const t0 = performance.now();
  let applied = 0;
  let removed = 0;

  for (const ch of changes) {
    const existing = index.nodesById.get(ch.fileId);
    const shouldRemove = Boolean(ch.removed || !ch.file || ch.file.trashed);

    if (shouldRemove) {
      if (existing) {
        removeFromParentMap(index.childrenByParentId, existing.parentId, existing.id);
        removeFromInmateMap(index.byNormalizedInmateId, existing);
        adjustSummary(index.compiledSummary, existing, -1);
        index.nodesById.delete(existing.id);
        removed += 1;
      }
      continue;
    }

    const f = ch.file!;
    const parentId =
      Array.isArray(f.parents) && f.parents.length > 0
        ? f.parents[0]
        : existing?.parentId ?? null;

    if (
      index.rootFolderId &&
      !existing &&
      !isDescendantOfRoot(parentId, index.rootFolderId, index.nodesById)
    ) {
      continue;
    }

    const name = f.name || existing?.name || ch.fileId;
    const mimeType = f.mimeType || existing?.mimeType || "application/octet-stream";
    const ext = classifyExt(name, mimeType);
    const size = f.size !== undefined ? Number(f.size) || 0 : existing?.size ?? 0;
    const modifiedTime = f.modifiedTime || existing?.modifiedTime || new Date().toISOString();
    const partner = inferPartner(parentId, name, index);

    const nextNode: VisionDriveNode = {
      id: ch.fileId,
      name,
      mimeType,
      parentId,
      isFolder: ext === "folder",
      ext,
      size,
      modifiedTime,
      partner,
    };

    if (existing) {
      removeFromParentMap(index.childrenByParentId, existing.parentId, existing.id);
      removeFromInmateMap(index.byNormalizedInmateId, existing);
      adjustSummary(index.compiledSummary, existing, -1);
    }

    index.nodesById.set(nextNode.id, nextNode);
    addToParentMap(index.childrenByParentId, nextNode);
    addToInmateMap(index.byNormalizedInmateId, nextNode);
    adjustSummary(index.compiledSummary, nextNode, 1);
    applied += 1;
  }

  if (newStartPageToken) {
    index.changePageToken = newStartPageToken;
  }

  index.folderRollups = rollupFolderCounts(index);
  const elapsedMs = Math.max(0.01, performance.now() - t0);
  index.lastSyncedAt = new Date().toISOString();
  index.compiledSummary.updatedAt = index.lastSyncedAt;
  index.lastMode = "delta";
  index.lastSyncDurationMs = Math.round(elapsedMs * 100) / 100;
  index.lastSyncAtMs = Date.now();

  return { applied, removed, elapsedMs };
}

/**
 * Pure, injectable sequential flat bulk scan (`q: "trashed = false"` only).
 * Automatically retries `403`/`429`/`5xx` resuming from the exact `nextPageToken`.
 */
export async function runFlatBulkScan(opts: {
  rootFolderId: string;
  rootName?: string;
  driveId?: string | null;
  changePageToken?: string | null;
  fetchPage: (params: Record<string, string>) => Promise<{
    status: number;
    data?: FlatDriveListPage;
    retryAfterSec?: number;
  }>;
  sleep?: (ms: number) => Promise<void>;
  onProgress?: (p: Partial<VisionScanProgress>) => void;
}): Promise<{
  index: VisionDriveIndex;
  pagesFetched: number;
  nodesFetched: number;
  http403Count: number;
  http429Count: number;
}> {
  const sleep = opts.sleep || ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const t0 = performance.now();
  const rawNodes: FlatDriveApiFile[] = [];
  let pageToken: string | null = null;
  let pagesFetched = 0;
  let http403Count = 0;
  let http429Count = 0;

  while (true) {
    const params = buildFlatScanParams(pageToken, opts.driveId);
    let pageData: FlatDriveListPage | undefined;

    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
      const res = await opts.fetchPage(params);
      if (res.status >= 200 && res.status < 300 && res.data) {
        pageData = res.data;
        break;
      }
      if (res.status === 403) http403Count += 1;
      if (res.status === 429) http429Count += 1;
      if (
        (res.status === 403 || res.status === 429 || res.status >= 500) &&
        attempt < RETRY_DELAYS_MS.length
      ) {
        const waitMs =
          res.retryAfterSec && res.retryAfterSec > 0
            ? res.retryAfterSec * 1000
            : RETRY_DELAYS_MS[attempt];
        await sleep(waitMs);
        continue;
      }
      throw new Error(`Drive flat scan failed with HTTP ${res.status} on page ${pagesFetched + 1}`);
    }

    pagesFetched += 1;
    const files = pageData?.files || [];
    for (let i = 0; i < files.length; i += 1) {
      if (files[i]?.id) rawNodes.push(files[i]);
    }

    opts.onProgress?.({
      phase: "scanning",
      pagesFetched,
      nodesFetched: rawNodes.length,
      http403Count,
      http429Count,
      elapsedMs: Math.round(performance.now() - t0),
    });

    if (!pageData?.nextPageToken) break;
    pageToken = pageData.nextPageToken;
  }

  // Build parent map for all folders to filter strictly to ROOT_FOLDER_ID subtree
  const folderParentById = new Map<string, string | null>();
  const folderNameById = new Map<string, string>();
  for (let i = 0; i < rawNodes.length; i += 1) {
    const f = rawNodes[i];
    if (f.mimeType === DRIVE_FOLDER_MIME) {
      folderParentById.set(f.id, f.parents?.[0] ?? null);
      folderNameById.set(f.id, f.name || f.id);
    }
  }

  const inRootMemo = new Map<string, boolean>();
  const isFolderInRoot = (fid: string): boolean => {
    if (fid === opts.rootFolderId) return true;
    const cached = inRootMemo.get(fid);
    if (cached !== undefined) return cached;
    let cur: string | null = fid;
    const chain: string[] = [];
    let ok = false;
    for (let d = 0; d < 24 && cur; d += 1) {
      if (cur === opts.rootFolderId) {
        ok = true;
        break;
      }
      const memo = inRootMemo.get(cur);
      if (memo !== undefined) {
        ok = memo;
        break;
      }
      chain.push(cur);
      cur = folderParentById.get(cur) ?? null;
    }
    for (const c of chain) inRootMemo.set(c, ok);
    return ok;
  };

  const partnerRootIds: Partial<Record<"AKROSS" | "DAVO", string>> = {};
  for (const [fid, parentId] of folderParentById) {
    if (parentId === opts.rootFolderId) {
      const upper = (folderNameById.get(fid) || "").toUpperCase();
      if (upper === "AKROSS") partnerRootIds.AKROSS = fid;
      if (upper === "DAVO") partnerRootIds.DAVO = fid;
    }
  }

  const partnerMemo = new Map<string, VisionPartner>();
  const getFolderPartner = (fid: string | null): VisionPartner => {
    if (!fid) return "OTHER";
    if (partnerRootIds.AKROSS && fid === partnerRootIds.AKROSS) return "AKROSS";
    if (partnerRootIds.DAVO && fid === partnerRootIds.DAVO) return "DAVO";
    const cached = partnerMemo.get(fid);
    if (cached) return cached;
    let cur: string | null = fid;
    let res: VisionPartner = "OTHER";
    const chain: string[] = [];
    for (let d = 0; d < 24 && cur; d += 1) {
      if (partnerRootIds.AKROSS && cur === partnerRootIds.AKROSS) {
        res = "AKROSS";
        break;
      }
      if (partnerRootIds.DAVO && cur === partnerRootIds.DAVO) {
        res = "DAVO";
        break;
      }
      const memo = partnerMemo.get(cur);
      if (memo) {
        res = memo;
        break;
      }
      chain.push(cur);
      cur = folderParentById.get(cur) ?? null;
    }
    for (const c of chain) partnerMemo.set(c, res);
    return res;
  };

  const kept: VisionDriveNode[] = [];
  for (let i = 0; i < rawNodes.length; i += 1) {
    const f = rawNodes[i];
    if (f.id === opts.rootFolderId) continue;
    const parentId = f.parents?.[0] ?? null;
    const isFolder = f.mimeType === DRIVE_FOLDER_MIME;

    if (isFolder) {
      if (!isFolderInRoot(f.id)) continue;
    } else {
      if (!parentId || !isFolderInRoot(parentId)) continue;
    }

    const name = f.name || f.id;
    const mimeType = f.mimeType || "application/octet-stream";
    const ext = classifyExt(name, mimeType);
    if (!isFolder && ext !== "dcm" && ext !== "pdf") continue;

    kept.push({
      id: f.id,
      name,
      mimeType,
      parentId,
      isFolder,
      ext,
      size: f.size !== undefined ? Number(f.size) || 0 : 0,
      modifiedTime: f.modifiedTime || "",
      partner: getFolderPartner(isFolder ? f.id : parentId),
    });
  }

  opts.onProgress?.({ phase: "rolling_up", keptNodes: kept.length });
  const index = buildVisionDriveIndexFromFlatList(kept, {
    rootFolderId: opts.rootFolderId,
    rootName: opts.rootName || "Medical_Files",
    driveId: opts.driveId ?? null,
    partnerRootIds,
    changePageToken: opts.changePageToken ?? null,
    lastMode: "bulk",
    lastSyncDurationMs: Math.round(performance.now() - t0),
  });

  opts.onProgress?.({
    phase: "ready",
    pagesFetched,
    nodesFetched: rawNodes.length,
    keptNodes: kept.length,
    http403Count,
    http429Count,
    elapsedMs: Math.round(performance.now() - t0),
  });

  return { index, pagesFetched, nodesFetched: rawNodes.length, http403Count, http429Count };
}

export function browseVisionFolder(
  index: VisionDriveIndex,
  options: VisionBrowseOptions = {}
): VisionBrowseResult {
  const t0 = performance.now();
  const folderKey = options.folderId || index.rootFolderId || "__ROOT__";
  let list = index.childrenByParentId.get(folderKey) || [];

  const q = (options.q || "").trim().toLowerCase();
  if (q) {
    list = list.filter((n) => n.name.toLowerCase().includes(q));
  } else if (options.sort) {
    list = [...list];
  }

  const sort = options.sort || "name_asc";
  if (sort === "name_asc") {
    list.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  } else if (sort === "name_desc") {
    list.sort((a, b) => (b.name < a.name ? -1 : b.name > a.name ? 1 : 0));
  } else if (sort === "files_desc") {
    list.sort((a, b) => {
      const ra = a.isFolder ? index.folderRollups.get(a.id)?.totalFiles ?? 0 : a.size;
      const rb = b.isFolder ? index.folderRollups.get(b.id)?.totalFiles ?? 0 : b.size;
      return rb - ra || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    });
  }

  const total = list.length;
  const offset = Math.max(0, options.offset || 0);
  const limit = Math.max(1, Math.min(500, options.limit || 200));
  const items = offset === 0 && total <= limit ? list : list.slice(offset, offset + limit);

  return {
    folderId: options.folderId || index.rootFolderId || null,
    total,
    items,
    elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
  };
}

export function resolveInmateMedia(
  index: VisionDriveIndex,
  inmateId: string
): { dcm: VisionDriveNode[]; pdf: VisionDriveNode[] } {
  const key = normalizeVisionInmateId(inmateId) || inmateId.trim().toUpperCase();
  return index.byNormalizedInmateId.get(key) || { dcm: [], pdf: [] };
}

// Compact v2 tuple serialization: [id, parentId, name, kind (0=folder|1=dcm|2=pdf), sizeBytes, modifiedMs]
type CompactNodeTuple = [string, string | null, string, 0 | 1 | 2, number, number];

interface CompactSnapshotV2 {
  version: 2;
  rootId: string;
  rootName: string;
  driveId: string | null;
  partnerRootIds: Partial<Record<"AKROSS" | "DAVO", string>>;
  changePageToken: string | null;
  builtAt: string | null;
  nodes: CompactNodeTuple[];
}

export function serializeVisionSnapshot(index: VisionDriveIndex): Buffer {
  const nodes: CompactNodeTuple[] = [];
  for (const n of index.nodesById.values()) {
    const kind: 0 | 1 | 2 = n.isFolder ? 0 : n.ext === "dcm" ? 1 : 2;
    const modMs = n.modifiedTime ? Date.parse(n.modifiedTime) || 0 : 0;
    nodes.push([n.id, n.parentId, n.name, kind, n.size, modMs]);
  }
  const payload: CompactSnapshotV2 = {
    version: 2,
    rootId: index.rootFolderId,
    rootName: index.rootName,
    driveId: index.driveId,
    partnerRootIds: index.partnerRootIds,
    changePageToken: index.changePageToken,
    builtAt: index.lastSyncedAt,
    nodes,
  };
  return zlib.gzipSync(Buffer.from(JSON.stringify(payload), "utf8"), { level: 6 });
}

export function deserializeVisionSnapshot(gzBuffer: Buffer): VisionDriveIndex {
  const t0 = performance.now();
  const raw = zlib.gunzipSync(gzBuffer).toString("utf8");
  const parsed = JSON.parse(raw) as CompactSnapshotV2;
  const partnerRootIds = parsed.partnerRootIds || {};

  const nodes: VisionDriveNode[] = new Array(parsed.nodes.length);
  const parentLookup = new Map<string, string | null>();
  for (let i = 0; i < parsed.nodes.length; i += 1) {
    const t = parsed.nodes[i];
    if (t[3] === 0) parentLookup.set(t[0], t[1]);
  }

  const resolvePartner = (id: string, parentId: string | null, isFolder: boolean): VisionPartner => {
    let cur: string | null = isFolder ? id : parentId;
    for (let d = 0; d < 20 && cur; d += 1) {
      if (partnerRootIds.AKROSS && cur === partnerRootIds.AKROSS) return "AKROSS";
      if (partnerRootIds.DAVO && cur === partnerRootIds.DAVO) return "DAVO";
      cur = parentLookup.get(cur) ?? null;
    }
    return "OTHER";
  };

  for (let i = 0; i < parsed.nodes.length; i += 1) {
    const [id, parentId, name, kind, size, modMs] = parsed.nodes[i];
    const isFolder = kind === 0;
    nodes[i] = {
      id,
      parentId,
      name,
      isFolder,
      ext: isFolder ? "folder" : kind === 1 ? "dcm" : "pdf",
      mimeType: isFolder
        ? DRIVE_FOLDER_MIME
        : kind === 1
        ? "application/dicom"
        : "application/pdf",
      size,
      modifiedTime: modMs > 0 ? new Date(modMs).toISOString() : "",
      partner: resolvePartner(id, parentId, isFolder),
    };
  }

  const index = buildVisionDriveIndexFromFlatList(nodes, {
    rootFolderId: parsed.rootId,
    rootName: parsed.rootName || "Medical_Files",
    driveId: parsed.driveId ?? null,
    partnerRootIds,
    changePageToken: parsed.changePageToken ?? null,
    lastMode: "snapshot",
    lastSyncDurationMs: Math.round((performance.now() - t0) * 100) / 100,
  });
  index.lastSyncedAt = parsed.builtAt;
  return index;
}

export function getVisionSnapshotPath(): string {
  if (process.env.K_SERVICE) {
    return "/tmp/vision-drive-index.v2.json.gz";
  }
  return path.join(process.cwd(), ".hhxr-cache", "vision-drive-index.v2.json.gz");
}

const g = globalThis as typeof globalThis & { __HHXR_VISION_INDEX__?: VisionIndexStore };

export function getVisionIndexStore(): VisionIndexStore {
  if (!g.__HHXR_VISION_INDEX__) {
    g.__HHXR_VISION_INDEX__ = {
      index: null,
      inFlightSync: null,
      loadedFromDisk: false,
      bootMs: 0,
      progress: {
        phase: "idle",
        pagesFetched: 0,
        nodesFetched: 0,
        keptNodes: 0,
        http403Count: 0,
        http429Count: 0,
        elapsedMs: 0,
      },
    };
  }
  return g.__HHXR_VISION_INDEX__;
}

export function ensureVisionIndexLoaded(): VisionIndexStore {
  const store = getVisionIndexStore();
  if (store.loadedFromDisk && store.index) return store;

  const snapPath = getVisionSnapshotPath();
  if (fs.existsSync(snapPath)) {
    try {
      const t0 = performance.now();
      const buf = fs.readFileSync(snapPath);
      store.index = deserializeVisionSnapshot(buf);
      store.bootMs = Math.round((performance.now() - t0) * 100) / 100;
      store.loadedFromDisk = true;
      store.progress = {
        phase: "ready",
        pagesFetched: 0,
        nodesFetched: store.index.nodesById.size,
        keptNodes: store.index.nodesById.size,
        http403Count: 0,
        http429Count: 0,
        elapsedMs: store.bootMs,
      };
    } catch {
      store.loadedFromDisk = true;
    }
  } else {
    store.loadedFromDisk = true;
  }
  return store;
}

export function persistVisionSnapshot(index: VisionDriveIndex): number {
  const snapPath = getVisionSnapshotPath();
  const gz = serializeVisionSnapshot(index);
  fs.mkdirSync(path.dirname(snapPath), { recursive: true });
  fs.writeFileSync(snapPath, gz);
  return gz.byteLength;
}

export function shouldRunSoftTtlDelta(index: VisionDriveIndex): boolean {
  return Date.now() - index.lastSyncAtMs >= SOFT_TTL_MS;
}

export function canTriggerManualDelta(index: VisionDriveIndex): boolean {
  return Date.now() - index.lastSyncAtMs >= DELTA_SYNC_COOLDOWN_MS;
}
