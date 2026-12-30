import crypto from "node:crypto";
import { getSharedDriveAccessToken } from "../googleDriveAuth.ts";

export type LedgerStatus = "PENDING" | "COMMITTED" | "FAILED";

export interface WriteLedgerRecord {
  idempotencyKey: string;
  status: LedgerStatus;
  mode: "dry-run" | "live";
  stateCode: string;
  changedFields: string[];
  waIdHashPrefix: string;
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
  errorCode?: string;
}

export interface WriteLedgerStore {
  acquireOrGet(
    record: Omit<WriteLedgerRecord, "status" | "updatedAt">
  ): Promise<
    | { acquired: true; record: WriteLedgerRecord }
    | { acquired: false; existing: WriteLedgerRecord }
  >;
  markCommitted(idempotencyKey: string, nowMs?: number): Promise<void>;
  markFailed(idempotencyKey: string, errorCode: string, nowMs?: number): Promise<void>;
  get(idempotencyKey: string): Promise<WriteLedgerRecord | null>;
}

const LEDGER_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days lazy expiry
const MAX_MEMORY_LEDGER = 5_000;

export function buildWriteIdempotencyKey(stagedToken: string, waIdHash: string): string {
  return crypto
    .createHash("sha256")
    .update(`${stagedToken.trim()}:${waIdHash.trim()}`, "utf8")
    .digest("hex")
    .slice(0, 48);
}

/**
 * In-memory atomic write ledger mirroring Firestore `currentDocument.exists=false`
 * semantics for localhost dev and offline unit tests.
 */
export class MemoryWriteLedgerStore implements WriteLedgerStore {
  private map = new Map<string, WriteLedgerRecord>();

  async acquireOrGet(
    input: Omit<WriteLedgerRecord, "status" | "updatedAt">
  ): Promise<
    | { acquired: true; record: WriteLedgerRecord }
    | { acquired: false; existing: WriteLedgerRecord }
  > {
    const existing = this.map.get(input.idempotencyKey);
    if (existing && (existing.status === "COMMITTED" || existing.status === "PENDING")) {
      return { acquired: false, existing: { ...existing } };
    }
    const created: WriteLedgerRecord = {
      ...input,
      changedFields: [...input.changedFields],
      status: "PENDING",
      updatedAt: input.createdAt,
    };
    this.map.set(input.idempotencyKey, created);
    while (this.map.size > MAX_MEMORY_LEDGER) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
    return { acquired: true, record: { ...created } };
  }

  async markCommitted(idempotencyKey: string, nowMs = Date.now()): Promise<void> {
    const cur = this.map.get(idempotencyKey);
    if (cur) {
      this.map.set(idempotencyKey, { ...cur, status: "COMMITTED", updatedAt: nowMs });
    }
  }

  async markFailed(idempotencyKey: string, errorCode: string, nowMs = Date.now()): Promise<void> {
    const cur = this.map.get(idempotencyKey);
    if (cur) {
      this.map.set(idempotencyKey, { ...cur, status: "FAILED", errorCode, updatedAt: nowMs });
    }
  }

  async get(idempotencyKey: string): Promise<WriteLedgerRecord | null> {
    const cur = this.map.get(idempotencyKey);
    return cur ? { ...cur } : null;
  }
}

/**
 * Zero-dependency Firestore REST v1 atomic idempotency ledger (`wa_write_ledger`).
 * Uses `POST ...?documentId=<key>` which Firestore guarantees fails with `409 ALREADY_EXISTS`
 * on concurrent duplicate confirms, preventing double-writes to Google Sheets.
 * Stores strictly sanitized non-PII metadata (no patient names, phone numbers, or cell values).
 */
export class FirestoreWriteLedgerStore implements WriteLedgerStore {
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

  private collectionUrl(): string {
    return `https://firestore.googleapis.com/v1/projects/${this.projectId}/databases/(default)/documents/wa_write_ledger`;
  }

  private docUrl(key: string): string {
    return `${this.collectionUrl()}/${encodeURIComponent(key)}`;
  }

  async get(key: string): Promise<WriteLedgerRecord | null> {
    const token = await this.getToken();
    const res = await this.fetchFn(this.docUrl(key), {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Ledger GET HTTP ${res.status}`);
    const doc = (await res.json()) as { fields?: Record<string, { stringValue?: string }> };
    const raw = doc.fields?.payloadJson?.stringValue;
    return raw ? (JSON.parse(raw) as WriteLedgerRecord) : null;
  }

  private async put(record: WriteLedgerRecord, createOnly: boolean): Promise<Response> {
    const token = await this.getToken();
    const url = createOnly
      ? `${this.collectionUrl()}?documentId=${encodeURIComponent(record.idempotencyKey)}`
      : this.docUrl(record.idempotencyKey);
    return this.fetchFn(url, {
      method: createOnly ? "POST" : "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fields: {
          payloadJson: { stringValue: JSON.stringify(record) },
          status: { stringValue: record.status },
          expiresAt: { integerValue: String(Math.floor(record.expiresAt)) },
        },
      }),
      cache: "no-store",
    });
  }

  async acquireOrGet(
    input: Omit<WriteLedgerRecord, "status" | "updatedAt">
  ): Promise<
    | { acquired: true; record: WriteLedgerRecord }
    | { acquired: false; existing: WriteLedgerRecord }
  > {
    const candidate: WriteLedgerRecord = {
      ...input,
      changedFields: [...input.changedFields],
      status: "PENDING",
      updatedAt: input.createdAt,
      expiresAt: input.expiresAt || input.createdAt + LEDGER_TTL_MS,
    };

    const res = await this.put(candidate, true);
    if (res.ok) {
      return { acquired: true, record: candidate };
    }
    if (res.status === 409) {
      const existing = await this.get(input.idempotencyKey);
      if (existing && existing.status === "FAILED") {
        // Allow retry after a previous transient failure
        const retryRec: WriteLedgerRecord = { ...candidate, errorCode: undefined };
        const patchRes = await this.put(retryRec, false);
        if (!patchRes.ok) throw new Error(`Ledger retry PATCH HTTP ${patchRes.status}`);
        return { acquired: true, record: retryRec };
      }
      if (existing) {
        return { acquired: false, existing };
      }
    }
    throw new Error(`Ledger acquire HTTP ${res.status}`);
  }

  async markCommitted(idempotencyKey: string, nowMs = Date.now()): Promise<void> {
    const cur = await this.get(idempotencyKey);
    if (!cur) return;
    const next: WriteLedgerRecord = { ...cur, status: "COMMITTED", updatedAt: nowMs };
    const res = await this.put(next, false);
    if (!res.ok) throw new Error(`Ledger commit PATCH HTTP ${res.status}`);
  }

  async markFailed(idempotencyKey: string, errorCode: string, nowMs = Date.now()): Promise<void> {
    const cur = await this.get(idempotencyKey);
    if (!cur) return;
    const next: WriteLedgerRecord = { ...cur, status: "FAILED", errorCode, updatedAt: nowMs };
    const res = await this.put(next, false);
    if (!res.ok) throw new Error(`Ledger fail PATCH HTTP ${res.status}`);
  }
}

const gLedger = globalThis as typeof globalThis & { __HHXR_WA_LEDGER__?: WriteLedgerStore };

export function getWriteLedgerStore(): WriteLedgerStore {
  if (!gLedger.__HHXR_WA_LEDGER__) {
    const driver = (process.env.WHATSAPP_STORE_DRIVER || "memory").trim().toLowerCase();
    gLedger.__HHXR_WA_LEDGER__ =
      driver === "firestore" ? new FirestoreWriteLedgerStore() : new MemoryWriteLedgerStore();
  }
  return gLedger.__HHXR_WA_LEDGER__;
}

export { LEDGER_TTL_MS };
