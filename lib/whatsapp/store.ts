import { getSharedDriveAccessToken } from "../googleDriveAuth.ts";

export type WaRole = "PM" | "SPM" | "ME";

export interface WaBindingRecord {
  waIdHash: string;
  email: string;
  displayName: string;
  role: WaRole;
  states: string[];
  canWriteSheets: boolean;
  boundAt: number;
  lastAclVerifiedAt: number;
  active: boolean;
}

export interface WaOtpChallengeRecord {
  waIdHash: string;
  email: string;
  displayName: string;
  role: WaRole;
  states: string[];
  canWriteSheets: boolean;
  otpHash: string;
  attempts: number;
  maxAttempts: number;
  expiresAt: number;
  createdAt: number;
}

export interface WaPendingBatchItem {
  caseId: string;
  actionType: "UPDATE" | "PROMOTE_FROM_PC";
  sheetId: string;
  tabName: string;
  rowNumber: number;
  expectedRowHash: string;
  fromStage: string;
  toStage: string;
  patch: Record<string, string>;
}

export interface WaPendingWriteRecord {
  token: string;
  waIdHash: string;
  email: string;
  role: WaRole;
  stateCode: string;
  sheetId: string;
  tabName: string;
  rowNumber: number;
  rowKey: string;
  expectedRowHash: string;
  patch: Record<string, string>;
  beforeSnapshot: Record<string, string>;
  afterSnapshot: Record<string, string>;
  batchItems?: WaPendingBatchItem[];
  expiresAt: number;
  consumed: boolean;
}

export interface WaAuditLogRecord {
  id: string;
  waIdHash: string;
  email: string;
  role: WaRole | "UNBOUND";
  action: string;
  stateCode?: string;
  rowKey?: string;
  changedFields?: string[];
  dryRun: boolean;
  ok: boolean;
  errorCode?: string;
  timestamp: number;
}

export interface WaConversationTurn {
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  toolsCalled?: string[];
  statesReferenced?: string[];
}

export interface WaProbeWorkflowItem {
  caseId: string;
  facility: string;
  gapType: "MISSING_FROM_SPM_TRACKER" | "REFERRAL_OVERDUE" | "RESULT_OVERDUE" | "ATT_OVERDUE";
  daysPending: number;
}

export interface WaLinelistCaseRef {
  caseId: string;
  shortId: string;
  facility: string;
  district: string;
  screeningDate: string;
  inSpmTracker: boolean;
  currentStage: string;
  daysElapsed: number | null;
  // Pass 64B: strictly non-PII profile & authorized sheet deep-link coordinates
  age?: string;
  sex?: string;
  inmateType?: string;
  spreadsheetId?: string;
  tabName?: string;
  tabGid?: number | null;
  rowNumber?: number | null;
}

export interface WaActiveWorkflow {
  kind: "FOLLOWUP_PROBE" | "INTERACTIVE_LINELIST";
  stateCode: string;
  queue: WaProbeWorkflowItem[];
  index: number;
  updatedAt: number;
  monthFilter?: string;
  facilityFilter?: string;
  page?: number;
  selectedCaseId?: string;
  pendingAction?: "refer" | "tb_pos_p" | "tb_pos_ep" | "tb_neg" | "att_start" | "complete_tx";
  linelistCases?: WaLinelistCaseRef[];
}

export const CONVERSATION_SCHEMA_VERSION = 2;

export interface WaConversationRecord {
  waIdHash: string;
  memorySchemaVersion?: number;
  turns: WaConversationTurn[];
  activeWorkflow?: WaActiveWorkflow;
  updatedAt: number;
  expiresAt: number;
}

export const CONVERSATION_MAX_TURNS = 6;
export const CONVERSATION_MAX_CHARS = 500;
export const CONVERSATION_TTL_MS = 30 * 60 * 1000; // 30 minutes lazy expiry

export function sanitizeActiveWorkflow(raw: WaActiveWorkflow): WaActiveWorkflow {
  return {
    kind: raw.kind,
    stateCode: raw.stateCode.toUpperCase(),
    queue: raw.queue.slice(0, 5).map((q) => ({
      caseId: String(q.caseId).slice(0, 48),
      facility: String(q.facility).slice(0, 80),
      gapType: q.gapType,
      daysPending: q.daysPending,
    })),
    index: Math.max(0, raw.index),
    updatedAt: raw.updatedAt,
    ...(raw.monthFilter ? { monthFilter: String(raw.monthFilter).slice(0, 16) } : {}),
    ...(raw.facilityFilter ? { facilityFilter: String(raw.facilityFilter).slice(0, 64) } : {}),
    ...(typeof raw.page === "number" ? { page: Math.max(0, raw.page) } : {}),
    ...(raw.selectedCaseId ? { selectedCaseId: String(raw.selectedCaseId).slice(0, 48) } : {}),
    ...(raw.pendingAction ? { pendingAction: raw.pendingAction } : {}),
    ...(Array.isArray(raw.linelistCases) && raw.linelistCases.length > 0
      ? {
          linelistCases: raw.linelistCases.slice(0, 30).map((c) => ({
            caseId: String(c.caseId).slice(0, 48),
            shortId: String(c.shortId).slice(0, 10),
            facility: String(c.facility).slice(0, 64),
            district: String(c.district).slice(0, 48),
            screeningDate: String(c.screeningDate).slice(0, 16),
            inSpmTracker: Boolean(c.inSpmTracker),
            currentStage: String(c.currentStage).slice(0, 40),
            daysElapsed: typeof c.daysElapsed === "number" ? c.daysElapsed : null,
            ...(c.age ? { age: String(c.age).replace(/[^\d]/g, "").slice(0, 3) } : {}),
            ...(c.sex ? { sex: String(c.sex).trim().slice(0, 12) } : {}),
            ...(c.inmateType ? { inmateType: String(c.inmateType).trim().slice(0, 32) } : {}),
            ...(c.spreadsheetId && /^[A-Za-z0-9_-]{10,128}$/.test(c.spreadsheetId)
              ? { spreadsheetId: c.spreadsheetId }
              : {}),
            ...(c.tabName ? { tabName: String(c.tabName).trim().slice(0, 64) } : {}),
            ...(typeof c.tabGid === "number" && Number.isFinite(c.tabGid) && c.tabGid >= 0
              ? { tabGid: Math.floor(c.tabGid) }
              : {}),
            ...(typeof c.rowNumber === "number" && Number.isFinite(c.rowNumber) && c.rowNumber > 0
              ? { rowNumber: Math.floor(c.rowNumber) }
              : {}),
          })),
        }
      : {}),
  };
}

export function sanitizeConversationTurn(turn: WaConversationTurn): WaConversationTurn {
  // Collapse whitespace, strip potential CR/LF spam, and clamp to 500 chars
  const compact = String(turn.content || "").replace(/\s+/g, " ").trim();
  const content =
    compact.length > CONVERSATION_MAX_CHARS
      ? compact.slice(0, CONVERSATION_MAX_CHARS - 1) + "…"
      : compact;
  return {
    role: turn.role === "assistant" ? "assistant" : "user",
    content,
    timestamp: Number.isFinite(turn.timestamp) ? turn.timestamp : Date.now(),
    ...(Array.isArray(turn.toolsCalled) && turn.toolsCalled.length > 0
      ? { toolsCalled: turn.toolsCalled.slice(0, 8) }
      : {}),
    ...(Array.isArray(turn.statesReferenced) && turn.statesReferenced.length > 0
      ? { statesReferenced: turn.statesReferenced.slice(0, 8) }
      : {}),
  };
}

export interface WhatsAppStore {
  getBinding(waIdHash: string): Promise<WaBindingRecord | null>;
  saveBinding(record: WaBindingRecord): Promise<void>;
  deactivateBinding(waIdHash: string): Promise<void>;

  getOtpChallenge(waIdHash: string, nowMs?: number): Promise<WaOtpChallengeRecord | null>;
  saveOtpChallenge(record: WaOtpChallengeRecord): Promise<void>;
  incrementOtpAttempt(waIdHash: string, nowMs?: number): Promise<WaOtpChallengeRecord | null>;
  deleteOtpChallenge(waIdHash: string): Promise<void>;

  getPendingWrite(token: string, nowMs?: number): Promise<WaPendingWriteRecord | null>;
  savePendingWrite(record: WaPendingWriteRecord): Promise<void>;
  markPendingWriteConsumed(token: string): Promise<void>;
  clearPendingWritesForUser(waIdHash: string): Promise<void>;

  checkAndAddDedupe(messageId: string, ttlMs?: number, nowMs?: number): Promise<boolean>;
  checkRateLimit(
    key: string,
    maxHits: number,
    windowMs: number,
    nowMs?: number
  ): Promise<{ allowed: boolean; retryAfterSec: number }>;

  appendAuditLog(record: WaAuditLogRecord): Promise<void>;
  listAuditLogs?(limit?: number): Promise<WaAuditLogRecord[]>;

  getConversation?(waIdHash: string, nowMs?: number): Promise<WaConversationRecord | null>;
  saveConversation?(record: WaConversationRecord): Promise<void>;
  clearConversation?(waIdHash: string): Promise<void>;
}

const MAX_ENTRIES = 5_000;
const DEFAULT_DEDUPE_TTL_MS = 24 * 60 * 60 * 1000;

function trimMapToCap<K, V>(map: Map<K, V>, cap = MAX_ENTRIES): void {
  while (map.size > cap) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

/**
 * Bounded in-memory `WhatsAppStore` for local development and offline unit tests.
 * Enforces lazy expiry on OTPs (10m) and staged writes (5m) with zero unbounded growth.
 */
export class MemoryWhatsAppStore implements WhatsAppStore {
  private bindings = new Map<string, WaBindingRecord>();
  private otps = new Map<string, WaOtpChallengeRecord>();
  private pendingWrites = new Map<string, WaPendingWriteRecord>();
  private dedupe = new Map<string, number>();
  private rateLimits = new Map<string, number[]>();
  private conversations = new Map<string, WaConversationRecord>();
  private audits: WaAuditLogRecord[] = [];

  async getBinding(waIdHash: string): Promise<WaBindingRecord | null> {
    const rec = this.bindings.get(waIdHash);
    return rec ? { ...rec, states: [...rec.states] } : null;
  }

  async saveBinding(record: WaBindingRecord): Promise<void> {
    this.bindings.set(record.waIdHash, { ...record, states: [...record.states] });
    trimMapToCap(this.bindings);
  }

  async deactivateBinding(waIdHash: string): Promise<void> {
    const rec = this.bindings.get(waIdHash);
    if (rec) {
      this.bindings.set(waIdHash, { ...rec, active: false });
    }
  }

  async getOtpChallenge(waIdHash: string, nowMs = Date.now()): Promise<WaOtpChallengeRecord | null> {
    const rec = this.otps.get(waIdHash);
    if (!rec) return null;
    if (nowMs > rec.expiresAt) {
      this.otps.delete(waIdHash);
      return null;
    }
    return { ...rec, states: [...rec.states] };
  }

  async saveOtpChallenge(record: WaOtpChallengeRecord): Promise<void> {
    this.otps.set(record.waIdHash, { ...record, states: [...record.states] });
    trimMapToCap(this.otps);
  }

  async incrementOtpAttempt(
    waIdHash: string,
    nowMs = Date.now()
  ): Promise<WaOtpChallengeRecord | null> {
    const rec = this.otps.get(waIdHash);
    if (!rec || nowMs > rec.expiresAt) {
      this.otps.delete(waIdHash);
      return null;
    }
    const next = { ...rec, attempts: rec.attempts + 1 };
    if (next.attempts >= next.maxAttempts) {
      this.otps.delete(waIdHash);
      return next;
    }
    this.otps.set(waIdHash, next);
    return { ...next, states: [...next.states] };
  }

  async deleteOtpChallenge(waIdHash: string): Promise<void> {
    this.otps.delete(waIdHash);
  }

  async getPendingWrite(token: string, nowMs = Date.now()): Promise<WaPendingWriteRecord | null> {
    const rec = this.pendingWrites.get(token);
    if (!rec) return null;
    if (nowMs > rec.expiresAt) {
      this.pendingWrites.delete(token);
      return null;
    }
    return {
      ...rec,
      patch: { ...rec.patch },
      beforeSnapshot: { ...rec.beforeSnapshot },
      afterSnapshot: { ...rec.afterSnapshot },
    };
  }

  async savePendingWrite(record: WaPendingWriteRecord): Promise<void> {
    this.pendingWrites.set(record.token, {
      ...record,
      patch: { ...record.patch },
      beforeSnapshot: { ...record.beforeSnapshot },
      afterSnapshot: { ...record.afterSnapshot },
    });
    trimMapToCap(this.pendingWrites);
  }

  async markPendingWriteConsumed(token: string): Promise<void> {
    const rec = this.pendingWrites.get(token);
    if (rec) {
      this.pendingWrites.set(token, { ...rec, consumed: true });
    }
  }

  async clearPendingWritesForUser(waIdHash: string): Promise<void> {
    for (const [k, v] of this.pendingWrites.entries()) {
      if (v.waIdHash === waIdHash) {
        this.pendingWrites.delete(k);
      }
    }
  }

  async checkAndAddDedupe(
    messageId: string,
    ttlMs = DEFAULT_DEDUPE_TTL_MS,
    nowMs = Date.now()
  ): Promise<boolean> {
    const key = messageId.trim();
    if (!key) return true;
    for (const [k, exp] of this.dedupe.entries()) {
      if (nowMs > exp) this.dedupe.delete(k);
    }
    const existing = this.dedupe.get(key);
    if (existing !== undefined && nowMs <= existing) return true;
    this.dedupe.set(key, nowMs + ttlMs);
    trimMapToCap(this.dedupe);
    return false;
  }

  async checkRateLimit(
    key: string,
    maxHits: number,
    windowMs: number,
    nowMs = Date.now()
  ): Promise<{ allowed: boolean; retryAfterSec: number }> {
    const cutoff = nowMs - windowMs;
    if (this.rateLimits.size >= 512) {
      for (const [k, arr] of this.rateLimits.entries()) {
        const kept = arr.filter((ts) => ts > cutoff);
        if (kept.length === 0) this.rateLimits.delete(k);
        else this.rateLimits.set(k, kept);
      }
      trimMapToCap(this.rateLimits);
    }

    const hits = (this.rateLimits.get(key) || []).filter((ts) => ts > cutoff);
    if (hits.length >= maxHits) {
      const oldest = hits[0] ?? nowMs;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
      this.rateLimits.set(key, hits);
      return { allowed: false, retryAfterSec };
    }
    hits.push(nowMs);
    this.rateLimits.set(key, hits);
    return { allowed: true, retryAfterSec: 0 };
  }

  async appendAuditLog(record: WaAuditLogRecord): Promise<void> {
    this.audits.push({
      ...record,
      changedFields: record.changedFields ? [...record.changedFields] : undefined,
    });
    if (this.audits.length > MAX_ENTRIES) {
      this.audits.splice(0, this.audits.length - MAX_ENTRIES);
    }
  }

  async listAuditLogs(limit = 100): Promise<WaAuditLogRecord[]> {
    return this.audits.slice(-limit).map((r) => ({ ...r }));
  }

  async getConversation(
    waIdHash: string,
    nowMs = Date.now()
  ): Promise<WaConversationRecord | null> {
    const rec = this.conversations.get(waIdHash);
    if (!rec) return null;
    if (
      rec.memorySchemaVersion !== CONVERSATION_SCHEMA_VERSION ||
      nowMs > rec.expiresAt
    ) {
      this.conversations.delete(waIdHash);
      return null;
    }
    return {
      ...rec,
      turns: rec.turns.map((t) => ({ ...t })),
      ...(rec.activeWorkflow
        ? { activeWorkflow: sanitizeActiveWorkflow(rec.activeWorkflow) }
        : {}),
    };
  }

  async saveConversation(record: WaConversationRecord): Promise<void> {
    const bounded = record.turns
      .slice(-CONVERSATION_MAX_TURNS)
      .map(sanitizeConversationTurn);
    const wf = record.activeWorkflow ? sanitizeActiveWorkflow(record.activeWorkflow) : undefined;
    this.conversations.set(record.waIdHash, {
      waIdHash: record.waIdHash,
      memorySchemaVersion: CONVERSATION_SCHEMA_VERSION,
      turns: bounded,
      ...(wf ? { activeWorkflow: wf } : {}),
      updatedAt: record.updatedAt,
      expiresAt: record.expiresAt,
    });
    trimMapToCap(this.conversations);
  }

  async clearConversation(waIdHash: string): Promise<void> {
    this.conversations.delete(waIdHash);
  }
}

interface FsDoc {
  fields?: Record<string, { stringValue?: string; integerValue?: string }>;
}

/**
 * Zero-dependency Firestore REST v1 adapter using ONLY the free-tier `(default)` database
 * (no named DBs, no TTL policies, no PITR, no backups — lazy expiry enforced in code).
 * Matches `HHXR/lib/auth/firestoreStore.ts`.
 */
export class FirestoreWhatsAppStore implements WhatsAppStore {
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

  private docUrl(collection: string, id: string): string {
    return `https://firestore.googleapis.com/v1/projects/${this.projectId}/databases/(default)/documents/${collection}/${encodeURIComponent(id)}`;
  }

  private async getJson<T>(collection: string, id: string): Promise<T | null> {
    const token = await this.getToken();
    const res = await this.fetchFn(this.docUrl(collection, id), {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Firestore GET ${collection} HTTP ${res.status}`);
    const doc = (await res.json()) as FsDoc;
    const raw = doc.fields?.payloadJson?.stringValue;
    return raw ? (JSON.parse(raw) as T) : null;
  }

  private async putJson(
    collection: string,
    id: string,
    payload: unknown,
    expiresAt?: number
  ): Promise<void> {
    const token = await this.getToken();
    const fields: Record<string, { stringValue?: string; integerValue?: string }> = {
      payloadJson: { stringValue: JSON.stringify(payload) },
    };
    if (typeof expiresAt === "number") {
      fields.expiresAt = { integerValue: String(Math.floor(expiresAt)) };
    }
    const res = await this.fetchFn(this.docUrl(collection, id), {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ fields }),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Firestore PATCH ${collection} HTTP ${res.status}`);
  }

  private async deleteDoc(collection: string, id: string): Promise<void> {
    const token = await this.getToken();
    await this.fetchFn(this.docUrl(collection, id), {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    }).catch(() => undefined);
  }

  async getBinding(waIdHash: string): Promise<WaBindingRecord | null> {
    return this.getJson<WaBindingRecord>("wa_bindings", waIdHash);
  }
  async saveBinding(record: WaBindingRecord): Promise<void> {
    await this.putJson("wa_bindings", record.waIdHash, record);
  }
  async deactivateBinding(waIdHash: string): Promise<void> {
    const cur = await this.getBinding(waIdHash);
    if (cur) await this.saveBinding({ ...cur, active: false });
  }

  async getOtpChallenge(waIdHash: string, nowMs = Date.now()): Promise<WaOtpChallengeRecord | null> {
    const rec = await this.getJson<WaOtpChallengeRecord>("wa_otp_challenges", waIdHash);
    if (!rec || nowMs > rec.expiresAt) return null;
    return rec;
  }
  async saveOtpChallenge(record: WaOtpChallengeRecord): Promise<void> {
    await this.putJson("wa_otp_challenges", record.waIdHash, record, record.expiresAt);
  }
  async incrementOtpAttempt(waIdHash: string, nowMs = Date.now()): Promise<WaOtpChallengeRecord | null> {
    const rec = await this.getOtpChallenge(waIdHash, nowMs);
    if (!rec) return null;
    const next = { ...rec, attempts: rec.attempts + 1 };
    if (next.attempts >= next.maxAttempts) {
      await this.deleteOtpChallenge(waIdHash);
      return next;
    }
    await this.saveOtpChallenge(next);
    return next;
  }
  async deleteOtpChallenge(waIdHash: string): Promise<void> {
    await this.deleteDoc("wa_otp_challenges", waIdHash);
  }

  async getPendingWrite(token: string, nowMs = Date.now()): Promise<WaPendingWriteRecord | null> {
    const rec = await this.getJson<WaPendingWriteRecord>("wa_pending_writes", token);
    if (!rec || nowMs > rec.expiresAt) return null;
    return rec;
  }
  async savePendingWrite(record: WaPendingWriteRecord): Promise<void> {
    await this.putJson("wa_pending_writes", record.token, record, record.expiresAt);
  }
  async markPendingWriteConsumed(token: string): Promise<void> {
    const rec = await this.getPendingWrite(token);
    if (rec) await this.savePendingWrite({ ...rec, consumed: true });
  }
  async clearPendingWritesForUser(_waIdHash: string): Promise<void> {
    // Lazy expiry cleans up staged writes within 5 minutes on free-tier Firestore
  }

  async checkAndAddDedupe(
    messageId: string,
    ttlMs = DEFAULT_DEDUPE_TTL_MS,
    nowMs = Date.now()
  ): Promise<boolean> {
    const existing = await this.getJson<{ expiresAt: number }>("wa_dedupe", messageId);
    if (existing && nowMs <= existing.expiresAt) return true;
    await this.putJson("wa_dedupe", messageId, { expiresAt: nowMs + ttlMs }, nowMs + ttlMs);
    return false;
  }

  async checkRateLimit(
    key: string,
    maxHits: number,
    windowMs: number,
    nowMs = Date.now()
  ): Promise<{ allowed: boolean; retryAfterSec: number }> {
    const cutoff = nowMs - windowMs;
    const existing = await this.getJson<{ hits: number[] }>("wa_rate_limits", key);
    const hits = (existing?.hits || []).filter((ts) => ts > cutoff);
    if (hits.length >= maxHits) {
      const oldest = hits[0] ?? nowMs;
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000)),
      };
    }
    hits.push(nowMs);
    await this.putJson("wa_rate_limits", key, { hits }, nowMs + windowMs);
    return { allowed: true, retryAfterSec: 0 };
  }

  async appendAuditLog(record: WaAuditLogRecord): Promise<void> {
    await this.putJson("wa_audit_logs", record.id, record);
  }

  async getConversation(
    waIdHash: string,
    nowMs = Date.now()
  ): Promise<WaConversationRecord | null> {
    const rec = await this.getJson<WaConversationRecord>("wa_conversations", waIdHash);
    if (
      !rec ||
      rec.memorySchemaVersion !== CONVERSATION_SCHEMA_VERSION ||
      nowMs > rec.expiresAt
    ) {
      return null;
    }
    return rec;
  }

  async saveConversation(record: WaConversationRecord): Promise<void> {
    const bounded = record.turns
      .slice(-CONVERSATION_MAX_TURNS)
      .map(sanitizeConversationTurn);
    const wf = record.activeWorkflow ? sanitizeActiveWorkflow(record.activeWorkflow) : undefined;
    await this.putJson(
      "wa_conversations",
      record.waIdHash,
      {
        waIdHash: record.waIdHash,
        memorySchemaVersion: CONVERSATION_SCHEMA_VERSION,
        turns: bounded,
        ...(wf ? { activeWorkflow: wf } : {}),
        updatedAt: record.updatedAt,
        expiresAt: record.expiresAt,
      },
      record.expiresAt
    );
  }

  async clearConversation(waIdHash: string): Promise<void> {
    await this.deleteDoc("wa_conversations", waIdHash);
  }
}

const g = globalThis as typeof globalThis & { __HHXR_WA_STORE__?: WhatsAppStore };

export function getWhatsAppStore(): WhatsAppStore {
  if (!g.__HHXR_WA_STORE__) {
    const driver = (process.env.WHATSAPP_STORE_DRIVER || "memory").trim().toLowerCase();
    g.__HHXR_WA_STORE__ =
      driver === "firestore" ? new FirestoreWhatsAppStore() : new MemoryWhatsAppStore();
  }
  return g.__HHXR_WA_STORE__;
}
