import { getSharedDriveAccessToken } from "./googleDriveAuth.ts";
import { getDriveExcludedFolders, getDriveRootFolderId } from "./vision/env.ts";
import {
  applyDriveChangesDelta,
  canTriggerManualDelta,
  ensureVisionIndexLoaded,
  getVisionIndexStore,
  persistVisionSnapshot,
  runFlatBulkScan,
  type FlatDriveListPage,
  type VisionDriveChange,
  type VisionDriveIndex,
  type VisionIndexStore,
} from "./visionDriveIndex.ts";

const DRIVE_API_BASE = "https://www.googleapis.com/drive/v3";
const DRIVE_SCOPE = ["https://www.googleapis.com/auth/drive.readonly"];

async function fetchDriveJson<T>(url: string, maxRetries = 3): Promise<{
  status: number;
  data?: T;
  retryAfterSec?: number;
}> {
  const token = await getSharedDriveAccessToken(DRIVE_SCOPE);
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (res.ok) {
      return { status: res.status, data: (await res.json()) as T };
    }
    const retryAfter = Number(res.headers.get("retry-after") || "0");
    const retryAfterSec =
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined;
    if ((res.status === 429 || res.status === 503) && attempt < maxRetries) {
      const waitMs = Math.min(5000, retryAfterSec ? retryAfterSec * 1000 : 350 * Math.pow(2, attempt));
      await new Promise((r) => setTimeout(r, waitMs));
      continue;
    }
    return { status: res.status, retryAfterSec };
  }
  return { status: 503 };
}

async function getRootMetadata(rootFolderId: string): Promise<{
  name: string;
  driveId: string | null;
}> {
  const qs = new URLSearchParams({
    supportsAllDrives: "true",
    fields: "id,name,driveId",
  });
  const res = await fetchDriveJson<{ id?: string; name?: string; driveId?: string }>(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(rootFolderId)}?${qs.toString()}`
  );
  if (res.status >= 200 && res.status < 300 && res.data) {
    return {
      name: res.data.name || "Medical_Files",
      driveId: res.data.driveId || null,
    };
  }
  return { name: "Medical_Files", driveId: null };
}

async function getStartPageToken(driveId: string | null): Promise<string | null> {
  const qs = new URLSearchParams({ supportsAllDrives: "true" });
  if (driveId) qs.set("driveId", driveId);
  const res = await fetchDriveJson<{ startPageToken?: string }>(
    `${DRIVE_API_BASE}/changes/startPageToken?${qs.toString()}`
  );
  return res.data?.startPageToken || null;
}

/**
 * Runs ONE sequential flat bulk baseline scan (`q: "trashed = false"` only).
 * Persists compact v2 gzipped snapshot immediately to `.hhxr-cache/vision-drive-index.v2.json.gz`.
 */
export async function runVisionFullBaselineScan(): Promise<{
  index: VisionDriveIndex;
  pagesFetched: number;
  nodesFetched: number;
  http403Count: number;
  http429Count: number;
  snapshotBytes: number;
  elapsedMs: number;
}> {
  const rootFolderId = getDriveRootFolderId();
  if (!rootFolderId) {
    throw new Error("GOOGLE_DRIVE_ROOT_FOLDER_ID is not configured.");
  }

  const store = getVisionIndexStore();
  const t0 = performance.now();
  const meta = await getRootMetadata(rootFolderId);
  const startToken = await getStartPageToken(meta.driveId);

  const result = await runFlatBulkScan({
    rootFolderId,
    rootName: meta.name,
    driveId: meta.driveId,
    changePageToken: startToken,
    fetchPage: async (params) => {
      const qs = new URLSearchParams(params);
      return fetchDriveJson<FlatDriveListPage>(`${DRIVE_API_BASE}/files?${qs.toString()}`);
    },
    onProgress: (p) => {
      store.progress = { ...store.progress, ...p };
    },
  });

  // Drop excluded top-level folders (e.g. Partner Migration Schedules)
  const excluded = getDriveExcludedFolders();
  if (excluded.size > 0) {
    const removeIds: string[] = [];
    for (const [id, n] of result.index.nodesById) {
      if (n.isFolder && excluded.has(n.name.toLowerCase())) {
        removeIds.push(id);
      }
    }
    if (removeIds.length > 0) {
      applyDriveChangesDelta(
        result.index,
        removeIds.map((fileId) => ({ fileId, removed: true })),
        startToken
      );
    }
  }

  store.index = result.index;
  store.loadedFromDisk = true;
  const snapshotBytes = persistVisionSnapshot(result.index);

  return {
    index: result.index,
    pagesFetched: result.pagesFetched,
    nodesFetched: result.nodesFetched,
    http403Count: result.http403Count,
    http429Count: result.http429Count,
    snapshotBytes,
    elapsedMs: Math.round(performance.now() - t0),
  };
}

/**
 * Single-flight incremental delta sync via `drive.changes.list`.
 * Never re-crawls the whole Drive when `changePageToken` is present.
 */
export async function runVisionDeltaSync(force = false): Promise<{
  mode: "delta" | "bulk" | "skipped";
  applied: number;
  removed: number;
  durationMs: number;
  indexedNodes: number;
  lastSyncedAt: string;
}> {
  const store: VisionIndexStore = ensureVisionIndexLoaded();
  if (!store.index || !store.index.changePageToken) {
    if (store.inFlightSync) {
      const idx = await store.inFlightSync;
      return {
        mode: "bulk",
        applied: 0,
        removed: 0,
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
        mode: "bulk",
        applied: idx.nodesById.size,
        removed: 0,
        durationMs: idx.lastSyncDurationMs,
        indexedNodes: idx.nodesById.size,
        lastSyncedAt: idx.lastSyncedAt || new Date().toISOString(),
      };
    } finally {
      store.inFlightSync = null;
    }
  }

  const index = store.index;
  if (!force && !canTriggerManualDelta(index)) {
    return {
      mode: "skipped",
      applied: 0,
      removed: 0,
      durationMs: 0,
      indexedNodes: index.nodesById.size,
      lastSyncedAt: index.lastSyncedAt || new Date().toISOString(),
    };
  }

  if (store.inFlightSync) {
    const idx = await store.inFlightSync;
    return {
      mode: "delta",
      applied: 0,
      removed: 0,
      durationMs: idx.lastSyncDurationMs,
      indexedNodes: idx.nodesById.size,
      lastSyncedAt: idx.lastSyncedAt || new Date().toISOString(),
    };
  }

  const run = async (): Promise<VisionDriveIndex> => {
    const t0 = performance.now();
    let pageToken = index.changePageToken!;
    let newStartToken: string | null = null;
    const allChanges: VisionDriveChange[] = [];

    for (let page = 0; page < 20; page += 1) {
      const qs = new URLSearchParams({
        pageToken,
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true",
        includeRemoved: "true",
        pageSize: "1000",
        fields:
          "nextPageToken,newStartPageToken,changes(fileId,removed,file(id,name,mimeType,parents,trashed,modifiedTime,size))",
      });
      if (index.driveId) qs.set("driveId", index.driveId);

      const res = await fetchDriveJson<{
        nextPageToken?: string;
        newStartPageToken?: string;
        changes?: VisionDriveChange[];
      }>(`${DRIVE_API_BASE}/changes?${qs.toString()}`);

      if (res.status < 200 || res.status >= 300 || !res.data) {
        throw new Error(`drive.changes.list failed with HTTP ${res.status}`);
      }
      if (res.data.changes) allChanges.push(...res.data.changes);
      if (res.data.newStartPageToken) newStartToken = res.data.newStartPageToken;
      if (!res.data.nextPageToken) break;
      pageToken = res.data.nextPageToken;
    }

    applyDriveChangesDelta(index, allChanges, newStartToken);
    index.lastSyncDurationMs = Math.round((performance.now() - t0) * 100) / 100;
    persistVisionSnapshot(index);
    return index;
  };

  const promise = run();
  store.inFlightSync = promise;
  try {
    const idx = await promise;
    return {
      mode: "delta",
      applied: 0,
      removed: 0,
      durationMs: idx.lastSyncDurationMs,
      indexedNodes: idx.nodesById.size,
      lastSyncedAt: idx.lastSyncedAt || new Date().toISOString(),
    };
  } finally {
    store.inFlightSync = null;
  }
}

export const STALE_INDEXING_TIMEOUT_MS = 25_000;

export function resolveVisionCrawlState(
  store: VisionIndexStore,
  nowMs = Date.now()
): { crawlState: "idle" | "indexing" | "ready" | "error"; crawlError?: string } {
  if (store.index) return { crawlState: "ready" };
  if (store.progress.phase === "error") {
    return { crawlState: "error", crawlError: store.progress.error || "Drive indexing failed." };
  }
  if (store.progress.phase === "scanning" || store.progress.phase === "rolling_up") {
    const started = store.progress.startedAtMs || 0;
    if (started > 0 && nowMs - started > STALE_INDEXING_TIMEOUT_MS) {
      store.progress = {
        ...store.progress,
        phase: "error",
        error: "Drive indexing paused/timed out. Click Retry Index to run inside an active request.",
      };
      store.inFlightSync = null;
      return { crawlState: "error", crawlError: store.progress.error };
    }
    return { crawlState: "indexing" };
  }
  return { crawlState: "idle" };
}

export function triggerBackgroundVisionSyncIfNeeded(): void {
  const store = ensureVisionIndexLoaded();
  if (store.index) return;
  // On Cloud Run with --cpu-throttling, unawaited background promises freeze between requests.
  // Never spawn an unawaited crawl in managed K_SERVICE runtime; let Retry Index run synchronously.
  if (process.env.K_SERVICE) {
    if (store.progress.phase !== "error") {
      resolveVisionCrawlState(store);
    }
    return;
  }
  if (store.inFlightSync) return;
  if (getDriveRootFolderId()) {
    store.progress = {
      ...store.progress,
      phase: "scanning",
      startedAtMs: Date.now(),
      error: undefined,
    };
    const p = runVisionFullBaselineScan()
      .then((r) => r.index)
      .catch((err) => {
        store.progress = {
          ...store.progress,
          phase: "error",
          error: err instanceof Error ? err.message : String(err),
        };
        throw err;
      })
      .finally(() => {
        store.inFlightSync = null;
      });
    store.inFlightSync = p;
    void p.catch(() => undefined);
  }
}
