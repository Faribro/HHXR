import crypto from "node:crypto";
import { getSharedDriveAccessToken } from "../googleDriveAuth.ts";
import type { FollowupStage } from "../clinical/followupStatusEngine.ts";

export interface FollowupEventRecord {
  eventId: string;
  caseId: string;
  stateCode: string;
  actionType: "UPDATE" | "PROMOTE_FROM_PC";
  fromStage: FollowupStage;
  toStage: FollowupStage;
  updatedFields: string[];
  actorEmailHash: string;
  committedAt: number;
  ledgerKey: string;
}

export interface FollowupEventLedgerStore {
  append(event: FollowupEventRecord): Promise<void>;
  listByCase?(caseId: string): Promise<FollowupEventRecord[]>;
}

export function hashActorEmail(email: string, pepper: string): string {
  return crypto
    .createHmac("sha256", pepper.trim() || "hhxr-default")
    .update(String(email || "").trim().toLowerCase(), "utf8")
    .digest("hex")
    .slice(0, 24);
}

/**
 * In-memory append-only event ledger for local dev and offline unit tests.
 */
export class MemoryFollowupEventLedger implements FollowupEventLedgerStore {
  private events: FollowupEventRecord[] = [];

  async append(event: FollowupEventRecord): Promise<void> {
    this.events.push({
      ...event,
      updatedFields: [...event.updatedFields],
    });
    if (this.events.length > 5_000) {
      this.events.shift();
    }
  }

  async listByCase(caseId: string): Promise<FollowupEventRecord[]> {
    const norm = caseId.trim().toUpperCase();
    return this.events.filter((e) => e.caseId.toUpperCase() === norm);
  }
}

/**
 * Zero-dependency Firestore REST v1 append-only immutable event ledger (`wa_followup_events`).
 * Strictly zero-PII: stores ONLY Case ID, state, actionType, stage transition, field names,
 * HMAC actorEmailHash, timestamp, and ledgerKey.
 */
export class FirestoreFollowupEventLedger implements FollowupEventLedgerStore {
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

  async append(event: FollowupEventRecord): Promise<void> {
    const token = await this.getToken();
    const url = `https://firestore.googleapis.com/v1/projects/${this.projectId}/databases/(default)/documents/wa_followup_events?documentId=${encodeURIComponent(
      event.eventId
    )}`;
    const res = await this.fetchFn(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fields: {
          caseId: { stringValue: event.caseId },
          stateCode: { stringValue: event.stateCode },
          actionType: { stringValue: event.actionType },
          fromStage: { stringValue: event.fromStage },
          toStage: { stringValue: event.toStage },
          updatedFields: {
            arrayValue: {
              values: event.updatedFields.map((f) => ({ stringValue: f })),
            },
          },
          actorEmailHash: { stringValue: event.actorEmailHash },
          committedAt: { integerValue: String(Math.floor(event.committedAt)) },
          ledgerKey: { stringValue: event.ledgerKey },
        },
      }),
      cache: "no-store",
    });
    if (!res.ok && res.status !== 409) {
      throw new Error(`wa_followup_events POST HTTP ${res.status}`);
    }
  }
}

const gFe = globalThis as typeof globalThis & {
  __HHXR_WA_FOLLOWUP_EVENTS__?: FollowupEventLedgerStore;
};

export function getFollowupEventLedger(): FollowupEventLedgerStore {
  if (!gFe.__HHXR_WA_FOLLOWUP_EVENTS__) {
    const driver = (process.env.WHATSAPP_STORE_DRIVER || "memory").trim().toLowerCase();
    gFe.__HHXR_WA_FOLLOWUP_EVENTS__ =
      driver === "firestore"
        ? new FirestoreFollowupEventLedger()
        : new MemoryFollowupEventLedger();
  }
  return gFe.__HHXR_WA_FOLLOWUP_EVENTS__;
}
