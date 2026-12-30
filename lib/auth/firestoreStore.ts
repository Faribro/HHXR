import { getSharedDriveAccessToken } from "../googleDriveAuth.ts";
import type {
  AuthStore,
  OtpChallengeRecord,
  SignupAuditRecord,
} from "./types.ts";

export interface FirestoreStoreDeps {
  projectId?: string;
  collectionPrefix?: string;
  fetchFn?: typeof fetch;
  getToken?: () => Promise<string>;
  nowMs?: () => number;
}

interface FsValue {
  stringValue?: string;
  integerValue?: string;
  nullValue?: null;
}

interface FsDocument {
  name?: string;
  fields?: Record<string, FsValue>;
  updateTime?: string;
}

function encodeJsonDoc(obj: unknown, expiresAtMs?: number): Record<string, FsValue> {
  const fields: Record<string, FsValue> = {
    payloadJson: { stringValue: JSON.stringify(obj) },
  };
  if (typeof expiresAtMs === "number") {
    fields.expiresAtMs = { integerValue: String(Math.floor(expiresAtMs)) };
  }
  return fields;
}

function decodeJsonDoc<T>(doc: FsDocument | null): T | null {
  const raw = doc?.fields?.payloadJson?.stringValue;
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/**
 * Multi-instance-safe Firestore REST `AuthStore` adapter for Cloud Run.
 * Uses Firestore transactions (`beginTransaction` + `commit`) for atomic
 * OTP single-use consumption, attempt counting, and sliding-window rate limits.
 */
export class FirestoreAuthStore implements AuthStore {
  private projectId: string;
  private prefix: string;
  private fetchFn: typeof fetch;
  private getToken: () => Promise<string>;
  private nowMs: () => number;

  constructor(deps: FirestoreStoreDeps = {}) {
    this.projectId =
      deps.projectId ||
      process.env.GOOGLE_CLOUD_PROJECT ||
      process.env.GCLOUD_PROJECT ||
      "medical-migration";
    this.prefix = deps.collectionPrefix || process.env.AUTH_FIRESTORE_PREFIX || "hhxr_auth";
    this.fetchFn = deps.fetchFn ?? fetch;
    this.getToken =
      deps.getToken ??
      (() => getSharedDriveAccessToken(["https://www.googleapis.com/auth/datastore"]));
    this.nowMs = deps.nowMs ?? (() => Date.now());
  }

  private docPath(collection: string, id: string): string {
    return `projects/${this.projectId}/databases/(default)/documents/${this.prefix}_${collection}/${encodeURIComponent(id)}`;
  }

  private baseUrl(): string {
    return `https://firestore.googleapis.com/v1`;
  }

  private async getDoc(
    token: string,
    collection: string,
    id: string,
    transaction?: string
  ): Promise<FsDocument | null> {
    const qs = transaction ? `?transaction=${encodeURIComponent(transaction)}` : "";
    const res = await this.fetchFn(`${this.baseUrl()}/${this.docPath(collection, id)}${qs}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`Firestore GET HTTP ${res.status}`);
    }
    return (await res.json()) as FsDocument;
  }

  async putChallenge(record: OtpChallengeRecord): Promise<void> {
    const token = await this.getToken();
    const res = await this.fetchFn(
      `${this.baseUrl()}/${this.docPath("challenges", record.challengeId)}`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          fields: encodeJsonDoc(record, record.expiresAtMs),
        }),
        cache: "no-store",
      }
    );
    if (!res.ok) {
      throw new Error(`Firestore putChallenge HTTP ${res.status}`);
    }
  }

  async getChallenge(challengeId: string): Promise<OtpChallengeRecord | null> {
    const token = await this.getToken();
    const doc = await this.getDoc(token, "challenges", challengeId);
    const rec = decodeJsonDoc<OtpChallengeRecord>(doc);
    if (!rec) return null;
    if (this.nowMs() > rec.expiresAtMs || rec.consumedAtMs !== null) return null;
    return rec;
  }

  async verifyAndConsumeChallenge(
    challengeId: string,
    verifyFn: (record: OtpChallengeRecord) => boolean,
    nowMs = this.nowMs()
  ): Promise<
    | { status: "VERIFIED"; record: OtpChallengeRecord }
    | { status: "INVALID"; attemptsRemaining: number }
    | { status: "LOCKED_OUT" }
    | { status: "NOT_FOUND_OR_EXPIRED" }
  > {
    const token = await this.getToken();
    const dbRoot = `projects/${this.projectId}/databases/(default)`;

    const txRes = await this.fetchFn(`${this.baseUrl()}/${dbRoot}/documents:beginTransaction`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ options: { readWrite: {} } }),
      cache: "no-store",
    });
    if (!txRes.ok) {
      throw new Error(`Firestore beginTransaction HTTP ${txRes.status}`);
    }
    const { transaction } = (await txRes.json()) as { transaction: string };
    const docName = this.docPath("challenges", challengeId);

    const rollback = async () => {
      await this.fetchFn(`${this.baseUrl()}/${dbRoot}/documents:rollback`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ transaction }),
      }).catch(() => {});
    };

    try {
      const doc = await this.getDoc(token, "challenges", challengeId, transaction);
      const rec = decodeJsonDoc<OtpChallengeRecord>(doc);
      if (!rec || rec.consumedAtMs !== null || nowMs > rec.expiresAtMs) {
        await rollback();
        return { status: "NOT_FOUND_OR_EXPIRED" };
      }

      if (rec.attempts >= rec.maxAttempts) {
        await this.commitWrites(token, dbRoot, transaction, [{ delete: docName }]);
        return { status: "LOCKED_OUT" };
      }

      if (verifyFn(rec)) {
        const consumed: OtpChallengeRecord = { ...rec, consumedAtMs: nowMs };
        await this.commitWrites(token, dbRoot, transaction, [{ delete: docName }]);
        return { status: "VERIFIED", record: consumed };
      }

      rec.attempts += 1;
      if (rec.attempts >= rec.maxAttempts) {
        await this.commitWrites(token, dbRoot, transaction, [{ delete: docName }]);
        return { status: "LOCKED_OUT" };
      }

      await this.commitWrites(token, dbRoot, transaction, [
        {
          update: {
            name: docName,
            fields: encodeJsonDoc(rec, rec.expiresAtMs),
          },
        },
      ]);
      return {
        status: "INVALID",
        attemptsRemaining: Math.max(0, rec.maxAttempts - rec.attempts),
      };
    } catch (err) {
      await rollback();
      throw err;
    }
  }

  private async commitWrites(
    token: string,
    dbRoot: string,
    transaction: string,
    writes: unknown[]
  ): Promise<void> {
    const res = await this.fetchFn(`${this.baseUrl()}/${dbRoot}/documents:commit`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ transaction, writes }),
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error(`Firestore commit HTTP ${res.status}`);
    }
  }

  async checkAndIncrementRateLimit(
    key: string,
    maxHits: number,
    windowMs: number,
    nowMs = this.nowMs()
  ): Promise<{ allowed: boolean; retryAfterSec: number }> {
    const token = await this.getToken();
    const safeId = Buffer.from(key, "utf8").toString("base64url").slice(0, 120);
    const doc = await this.getDoc(token, "ratelimits", safeId);
    const prev = decodeJsonDoc<{ hits: number[] }>(doc) || { hits: [] };
    const cutoff = nowMs - windowMs;
    const activeHits = prev.hits.filter((t) => t > cutoff);

    if (activeHits.length >= maxHits) {
      const oldest = activeHits[0] ?? nowMs;
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000)),
      };
    }

    activeHits.push(nowMs);
    await this.fetchFn(`${this.baseUrl()}/${this.docPath("ratelimits", safeId)}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fields: encodeJsonDoc({ hits: activeHits }, nowMs + windowMs),
      }),
      cache: "no-store",
    });
    return { allowed: true, retryAfterSec: 0 };
  }

  async saveSignupRequest(req: SignupAuditRecord): Promise<void> {
    const token = await this.getToken();
    const res = await this.fetchFn(
      `${this.baseUrl()}/${this.docPath("signups", req.requestId)}`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ fields: encodeJsonDoc(req) }),
        cache: "no-store",
      }
    );
    if (!res.ok) {
      throw new Error(`Firestore saveSignupRequest HTTP ${res.status}`);
    }
  }

  async listSignupRequests(): Promise<SignupAuditRecord[]> {
    return [];
  }

  /**
   * Optional stateless web session persistence (`hhxr_auth_sessions/{sessionHash}`).
   * Stores strictly hashed session keys and non-secret claims with lazy expiry.
   */
  async putSession(
    sessionHash: string,
    claims: { email: string; role: string; states: string[]; canWriteSheets: boolean; expiresAtMs: number }
  ): Promise<void> {
    const token = await this.getToken();
    const res = await this.fetchFn(
      `${this.baseUrl()}/${this.docPath("sessions", sessionHash)}`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ fields: encodeJsonDoc(claims, claims.expiresAtMs) }),
        cache: "no-store",
      }
    );
    if (!res.ok) {
      throw new Error(`Firestore putSession HTTP ${res.status}`);
    }
  }

  async getSession(
    sessionHash: string,
    nowMs = this.nowMs()
  ): Promise<{ email: string; role: string; states: string[]; canWriteSheets: boolean; expiresAtMs: number } | null> {
    const token = await this.getToken();
    const doc = await this.getDoc(token, "sessions", sessionHash);
    const rec = decodeJsonDoc<{
      email: string;
      role: string;
      states: string[];
      canWriteSheets: boolean;
      expiresAtMs: number;
    }>(doc);
    if (!rec || nowMs > rec.expiresAtMs) return null;
    return rec;
  }

  async deleteSession(sessionHash: string): Promise<void> {
    const token = await this.getToken();
    await this.fetchFn(`${this.baseUrl()}/${this.docPath("sessions", sessionHash)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    }).catch(() => undefined);
  }
}
