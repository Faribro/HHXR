import { getSharedDriveAccessToken } from "../googleDriveAuth.ts";
import type { WhatsAppDataProvider } from "./tools/registry.ts";

export const WA_READ_CACHE_TTL_MS = 120_000; // L1 in-memory: 2 minutes
export const WA_L2_SOFT_TTL_MS = 5 * 60 * 1000; // L2 Firestore fresh window: 5 minutes
export const WA_L2_STALE_MAX_MS = 30 * 60 * 1000; // L2 stale circuit-breaker window: 30 minutes
export const WA_L2_MAX_BYTES = 200 * 1024; // Hard cap: < 200 KB per snapshot doc

interface CachedEntry<T> {
  value: T;
  fetchedAtMs: number;
}

export interface SnapshotDoc<T> {
  key: string;
  value: T;
  updatedAtMs: number;
}

export interface ReadSnapshotStore {
  get<T>(key: string): Promise<SnapshotDoc<T> | null>;
  set<T>(key: string, value: T, updatedAtMs: number): Promise<void>;
  delete(key: string): Promise<void>;
}

/**
 * Zero-dependency Firestore REST L2 non-PII snapshot store (`hhxr_read_snapshots`).
 * Strictly stores ONLY aggregated counts/metrics (< 200 KB), zero inmate rows or PII.
 */
export class FirestoreReadSnapshotStore implements ReadSnapshotStore {
  private projectId: string;
  private fetchFn: typeof fetch;
  private getToken: () => Promise<string>;

  constructor(opts?: {
    projectId?: string;
    fetchFn?: typeof fetch;
    getToken?: () => Promise<string>;
  }) {
    this.projectId =
      opts?.projectId ||
      process.env.GOOGLE_CLOUD_PROJECT ||
      process.env.GCLOUD_PROJECT ||
      "medical-migration";
    this.fetchFn = opts?.fetchFn ?? fetch;
    this.getToken =
      opts?.getToken ??
      (() => getSharedDriveAccessToken(["https://www.googleapis.com/auth/datastore"]));
  }

  private docUrl(key: string): string {
    return `https://firestore.googleapis.com/v1/projects/${this.projectId}/databases/(default)/documents/hhxr_read_snapshots/${encodeURIComponent(
      key
    )}`;
  }

  async get<T>(key: string): Promise<SnapshotDoc<T> | null> {
    try {
      const token = await this.getToken();
      const res = await this.fetchFn(this.docUrl(key), {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (res.status === 404 || !res.ok) return null;
      const doc = (await res.json()) as {
        fields?: {
          payloadJson?: { stringValue?: string };
          updatedAtMs?: { integerValue?: string };
        };
      };
      const raw = doc.fields?.payloadJson?.stringValue;
      if (!raw) return null;
      const updatedAtMs = Number(doc.fields?.updatedAtMs?.integerValue || "0");
      return { key, value: JSON.parse(raw) as T, updatedAtMs };
    } catch {
      return null;
    }
  }

  async set<T>(key: string, value: T, updatedAtMs: number): Promise<void> {
    const raw = JSON.stringify(value);
    if (Buffer.byteLength(raw, "utf8") > WA_L2_MAX_BYTES) return; // Refuse oversized snapshots
    try {
      const token = await this.getToken();
      await this.fetchFn(this.docUrl(key), {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          fields: {
            payloadJson: { stringValue: raw },
            updatedAtMs: { integerValue: String(Math.floor(updatedAtMs)) },
          },
        }),
        cache: "no-store",
      });
    } catch {
      // Best-effort L2 write; never break user reads
    }
  }

  async delete(key: string): Promise<void> {
    try {
      const token = await this.getToken();
      await this.fetchFn(this.docUrl(key), {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
    } catch {
      // Best-effort L2 invalidation
    }
  }
}

export interface ReadCacheOptions {
  l1TtlMs?: number;
  l2SoftTtlMs?: number;
  l2StaleMaxMs?: number;
  l2Store?: ReadSnapshotStore | null;
  nowMs?: () => number;
}

/**
 * Two-tier CQRS-lite read cache (L1 RAM 120s + L2 Firestore 5m fresh / 30m stale fallback).
 * - Cold L1 reads hit warm L2 snapshot (<150ms) with 0 Google Sheets API calls.
 * - Transient Sheets 429/503/timeout falls back cleanly to stale L2 (<=30 min).
 * - Live writes immediately invalidate both L1 and L2.
 */
export function wrapWithReadCache(
  inner: WhatsAppDataProvider,
  ttlMsOrOpts: number | ReadCacheOptions = WA_READ_CACHE_TTL_MS,
  legacyNowMs?: () => number
): WhatsAppDataProvider {
  const opts: ReadCacheOptions =
    typeof ttlMsOrOpts === "number"
      ? { l1TtlMs: ttlMsOrOpts, nowMs: legacyNowMs }
      : ttlMsOrOpts;

  const l1TtlMs = opts.l1TtlMs ?? WA_READ_CACHE_TTL_MS;
  const l2SoftTtlMs = opts.l2SoftTtlMs ?? WA_L2_SOFT_TTL_MS;
  const l2StaleMaxMs = opts.l2StaleMaxMs ?? WA_L2_STALE_MAX_MS;
  const nowMs = opts.nowMs ?? (() => Date.now());
  const l2 = opts.l2Store ?? null;

  const l1 = new Map<string, CachedEntry<unknown>>();

  const readThrough = async <T>(key: string, fetcher: () => Promise<T>): Promise<T> => {
    const now = nowMs();
    const hitL1 = l1.get(key) as CachedEntry<T> | undefined;
    if (hitL1 && now - hitL1.fetchedAtMs < l1TtlMs) {
      return hitL1.value;
    }

    let staleL2: SnapshotDoc<T> | null = null;
    if (l2) {
      const snap = await l2.get<T>(key);
      if (snap) {
        const age = now - snap.updatedAtMs;
        if (age >= 0 && age < l2SoftTtlMs) {
          l1.set(key, { value: snap.value, fetchedAtMs: now });
          return snap.value;
        }
        if (age >= 0 && age <= l2StaleMaxMs) {
          staleL2 = snap;
        }
      }
    }

    try {
      const fresh = await fetcher();
      l1.set(key, { value: fresh, fetchedAtMs: now });
      if (l2) {
        await l2.set(key, fresh, now);
      }
      return fresh;
    } catch (err) {
      if (staleL2) {
        l1.set(key, { value: staleL2.value, fetchedAtMs: now });
        return staleL2.value;
      }
      throw err;
    }
  };

  const invalidateAll = async () => {
    l1.clear();
    if (l2) {
      await Promise.all([
        l2.delete("national_cascade"),
        l2.delete("all_states_summary"),
        l2.delete("missing_vision_files"),
      ]);
    }
  };

  return {
    ...inner,
    getNationalCascade: () => readThrough("national_cascade", () => inner.getNationalCascade()),
    getAllStatesSummary: () =>
      readThrough("all_states_summary", () => inner.getAllStatesSummary()),
    getMissingVisionFiles: () =>
      readThrough("missing_vision_files", () => inner.getMissingVisionFiles()),
    async invalidateStateCache(stateCode: string) {
      await invalidateAll();
      if (inner.invalidateStateCache) {
        await inner.invalidateStateCache(stateCode);
      }
    },
  };
}
