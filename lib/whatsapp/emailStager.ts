import crypto from "node:crypto";
import { getSharedDriveAccessToken } from "../googleDriveAuth.ts";
import type { ExcelReportType } from "../exports/excelCompiler.ts";
import type { DeckExportFormat } from "../exports/googleSlidesHydrator.ts";
import type { DeckType } from "../exports/pptxBuilder.ts";

export type StagedArtifactKind = "excel" | "deck" | "finance_claim";

export interface StagedEmailRecord {
  token: string;
  waIdHash: string;
  actorEmail: string;
  role: "PM" | "SPM" | "ME";
  artifactKind?: StagedArtifactKind;
  reportType: ExcelReportType;
  deckType?: DeckType;
  format?: DeckExportFormat;
  periodLabel?: string;
  financeClaimId?: string;
  scopeStates: string[];
  dateFrom?: string;
  dateTo?: string;
  toEmail: string;
  ccEmails: string[];
  subject: string;
  filename: string;
  createdAt: number;
  expiresAt: number;
  consumed: boolean;
}

export interface EmailLedgerRecord {
  idempotencyKey: string;
  status: "PENDING" | "SENT" | "FAILED";
  waIdHashPrefix: string;
  reportType: ExcelReportType;
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
  errorCode?: string;
}

export const STAGED_EMAIL_TTL_MS = 15 * 60 * 1000; // 15 min
export const EMAIL_LEDGER_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface StagedEmailStore {
  save(rec: StagedEmailRecord): Promise<void>;
  get(token: string, nowMs?: number): Promise<StagedEmailRecord | null>;
  markConsumed(token: string): Promise<void>;
  acquireLedger(
    idempotencyKey: string,
    waIdHashPrefix: string,
    reportType: ExcelReportType,
    nowMs?: number
  ): Promise<{ acquired: true } | { acquired: false; existing: EmailLedgerRecord }>;
  markLedgerSent(idempotencyKey: string, nowMs?: number): Promise<void>;
  markLedgerFailed(idempotencyKey: string, errorCode: string, nowMs?: number): Promise<void>;
}

export function buildEmailIdempotencyKey(token: string, waIdHash: string): string {
  return crypto
    .createHash("sha256")
    .update(`email:${token.trim()}:${waIdHash.trim()}`, "utf8")
    .digest("hex")
    .slice(0, 48);
}

export class MemoryStagedEmailStore implements StagedEmailStore {
  private staged = new Map<string, StagedEmailRecord>();
  private ledger = new Map<string, EmailLedgerRecord>();

  async save(rec: StagedEmailRecord): Promise<void> {
    this.staged.set(rec.token, { ...rec, scopeStates: [...rec.scopeStates], ccEmails: [...rec.ccEmails] });
  }

  async get(token: string, nowMs = Date.now()): Promise<StagedEmailRecord | null> {
    const rec = this.staged.get(token);
    if (!rec || rec.consumed || nowMs > rec.expiresAt) return null;
    return { ...rec, scopeStates: [...rec.scopeStates], ccEmails: [...rec.ccEmails] };
  }

  async markConsumed(token: string): Promise<void> {
    const rec = this.staged.get(token);
    if (rec) this.staged.set(token, { ...rec, consumed: true });
  }

  async acquireLedger(
    idempotencyKey: string,
    waIdHashPrefix: string,
    reportType: ExcelReportType,
    nowMs = Date.now()
  ): Promise<{ acquired: true } | { acquired: false; existing: EmailLedgerRecord }> {
    const existing = this.ledger.get(idempotencyKey);
    if (existing && (existing.status === "SENT" || existing.status === "PENDING")) {
      return { acquired: false, existing: { ...existing } };
    }
    this.ledger.set(idempotencyKey, {
      idempotencyKey,
      status: "PENDING",
      waIdHashPrefix,
      reportType,
      createdAt: nowMs,
      updatedAt: nowMs,
      expiresAt: nowMs + EMAIL_LEDGER_TTL_MS,
    });
    return { acquired: true };
  }

  async markLedgerSent(idempotencyKey: string, nowMs = Date.now()): Promise<void> {
    const cur = this.ledger.get(idempotencyKey);
    if (cur) this.ledger.set(idempotencyKey, { ...cur, status: "SENT", updatedAt: nowMs });
  }

  async markLedgerFailed(idempotencyKey: string, errorCode: string, nowMs = Date.now()): Promise<void> {
    const cur = this.ledger.get(idempotencyKey);
    if (cur) this.ledger.set(idempotencyKey, { ...cur, status: "FAILED", errorCode, updatedAt: nowMs });
  }
}

export class FirestoreStagedEmailStore implements StagedEmailStore {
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

  private baseUrl(collection: string): string {
    return `https://firestore.googleapis.com/v1/projects/${this.projectId}/databases/(default)/documents/${collection}`;
  }

  async save(rec: StagedEmailRecord): Promise<void> {
    const token = await this.getToken();
    const res = await this.fetchFn(
      `${this.baseUrl("wa_staged_emails")}/${encodeURIComponent(rec.token)}`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          fields: {
            payloadJson: { stringValue: JSON.stringify(rec) },
            expiresAt: { integerValue: String(Math.floor(rec.expiresAt)) },
          },
        }),
        cache: "no-store",
      }
    );
    if (!res.ok) throw new Error(`wa_staged_emails save HTTP ${res.status}`);
  }

  async get(stagedToken: string, nowMs = Date.now()): Promise<StagedEmailRecord | null> {
    const token = await this.getToken();
    const res = await this.fetchFn(
      `${this.baseUrl("wa_staged_emails")}/${encodeURIComponent(stagedToken)}`,
      { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }
    );
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`wa_staged_emails get HTTP ${res.status}`);
    const doc = (await res.json()) as { fields?: Record<string, { stringValue?: string }> };
    const raw = doc.fields?.payloadJson?.stringValue;
    if (!raw) return null;
    const rec = JSON.parse(raw) as StagedEmailRecord;
    if (rec.consumed || nowMs > rec.expiresAt) return null;
    return rec;
  }

  async markConsumed(stagedToken: string): Promise<void> {
    const rec = await this.get(stagedToken, 0);
    if (!rec) return;
    await this.save({ ...rec, consumed: true });
  }

  async acquireLedger(
    idempotencyKey: string,
    waIdHashPrefix: string,
    reportType: ExcelReportType,
    nowMs = Date.now()
  ): Promise<{ acquired: true } | { acquired: false; existing: EmailLedgerRecord }> {
    const token = await this.getToken();
    const rec: EmailLedgerRecord = {
      idempotencyKey,
      status: "PENDING",
      waIdHashPrefix,
      reportType,
      createdAt: nowMs,
      updatedAt: nowMs,
      expiresAt: nowMs + EMAIL_LEDGER_TTL_MS,
    };
    const res = await this.fetchFn(
      `${this.baseUrl("wa_email_ledger")}?documentId=${encodeURIComponent(idempotencyKey)}`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          fields: {
            payloadJson: { stringValue: JSON.stringify(rec) },
            status: { stringValue: rec.status },
            expiresAt: { integerValue: String(Math.floor(rec.expiresAt)) },
          },
        }),
        cache: "no-store",
      }
    );
    if (res.ok) return { acquired: true };
    if (res.status === 409) {
      const getRes = await this.fetchFn(
        `${this.baseUrl("wa_email_ledger")}/${encodeURIComponent(idempotencyKey)}`,
        { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }
      );
      if (getRes.ok) {
        const doc = (await getRes.json()) as { fields?: Record<string, { stringValue?: string }> };
        const raw = doc.fields?.payloadJson?.stringValue;
        if (raw) {
          return { acquired: false, existing: JSON.parse(raw) as EmailLedgerRecord };
        }
      }
      return { acquired: false, existing: { ...rec, status: "SENT" } };
    }
    throw new Error(`wa_email_ledger acquire HTTP ${res.status}`);
  }

  async markLedgerSent(idempotencyKey: string, nowMs = Date.now()): Promise<void> {
    const token = await this.getToken();
    await this.fetchFn(
      `${this.baseUrl("wa_email_ledger")}/${encodeURIComponent(idempotencyKey)}?updateMask.fieldPaths=status&updateMask.fieldPaths=updatedAt`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          fields: {
            status: { stringValue: "SENT" },
            updatedAt: { integerValue: String(Math.floor(nowMs)) },
          },
        }),
        cache: "no-store",
      }
    );
  }

  async markLedgerFailed(idempotencyKey: string, errorCode: string, nowMs = Date.now()): Promise<void> {
    const token = await this.getToken();
    await this.fetchFn(
      `${this.baseUrl("wa_email_ledger")}/${encodeURIComponent(idempotencyKey)}?updateMask.fieldPaths=status&updateMask.fieldPaths=errorCode&updateMask.fieldPaths=updatedAt`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          fields: {
            status: { stringValue: "FAILED" },
            errorCode: { stringValue: errorCode.slice(0, 64) },
            updatedAt: { integerValue: String(Math.floor(nowMs)) },
          },
        }),
        cache: "no-store",
      }
    );
  }
}

const gEs = globalThis as typeof globalThis & { __HHXR_WA_STAGED_EMAILS__?: StagedEmailStore };

export function getStagedEmailStore(): StagedEmailStore {
  if (!gEs.__HHXR_WA_STAGED_EMAILS__) {
    const driver = (process.env.WHATSAPP_STORE_DRIVER || "memory").trim().toLowerCase();
    gEs.__HHXR_WA_STAGED_EMAILS__ =
      driver === "firestore" ? new FirestoreStagedEmailStore() : new MemoryStagedEmailStore();
  }
  return gEs.__HHXR_WA_STAGED_EMAILS__;
}
