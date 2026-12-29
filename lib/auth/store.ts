import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { FirestoreAuthStore } from "./firestoreStore.ts";
import type {
  AuthStore,
  OtpChallengeRecord,
  SignupAuditRecord,
} from "./types.ts";

interface RateLimitBucket {
  hits: number[];
}

interface SerializedState {
  challenges: Record<string, OtpChallengeRecord>;
  rateLimits: Record<string, RateLimitBucket>;
  signups: SignupAuditRecord[];
}

const DEFAULT_PERSIST_PATH = path.join(process.cwd(), ".hhxr-auth-dev.json");
const MAX_RATE_LIMIT_KEYS = 10_000;
const MAX_CHALLENGE_KEYS = 10_000;

/**
 * Localhost-safe AuthStore anchored on `globalThis` (survives Next.js HMR).
 * Serializes `verifyAndConsumeChallenge` per `challengeId` using an in-process
 * promise mutex so concurrent brute-force / replay calls cannot race.
 *
 * Production Cloud Run deployments should swap in a Firestore/Redis implementation
 * conforming to the exact same `AuthStore` interface.
 */
export class LocalAuthStore implements AuthStore {
  private challenges = new Map<string, OtpChallengeRecord>();
  private rateLimits = new Map<string, RateLimitBucket>();
  private signups: SignupAuditRecord[] = [];
  private mutexes = new Map<string, Promise<unknown>>();
  private persistPath: string | null;

  constructor(options?: { persistPath?: string | null }) {
    this.persistPath =
      options?.persistPath !== undefined
        ? options.persistPath
        : process.env.NODE_ENV === "production"
        ? null
        : DEFAULT_PERSIST_PATH;
    this.hydrate();
  }

  private hydrate(): void {
    if (!this.persistPath || !existsSync(this.persistPath)) return;
    try {
      const raw = readFileSync(this.persistPath, "utf8");
      const parsed = JSON.parse(raw) as Partial<SerializedState>;
      const now = Date.now();
      if (parsed.challenges && typeof parsed.challenges === "object") {
        for (const [id, rec] of Object.entries(parsed.challenges)) {
          if (rec && rec.expiresAtMs > now && rec.consumedAtMs === null) {
            this.challenges.set(id, rec);
          }
        }
      }
      if (Array.isArray(parsed.signups)) {
        this.signups = parsed.signups;
      }
    } catch {
      // Ignore corrupt dev snapshot; start clean
    }
  }

  private persist(): void {
    if (!this.persistPath) return;
    try {
      const dir = path.dirname(this.persistPath);
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
      const data: SerializedState = {
        challenges: Object.fromEntries(this.challenges.entries()),
        rateLimits: {},
        signups: this.signups.slice(-200),
      };
      const tmp = `${this.persistPath}.tmp`;
      writeFileSync(tmp, JSON.stringify(data), "utf8");
      renameSync(tmp, this.persistPath);
    } catch {
      // Best-effort dev persistence
    }
  }

  private withChallengeLock<T>(challengeId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.mutexes.get(challengeId) || Promise.resolve();
    const next = prev.catch(() => undefined).then(fn);
    this.mutexes.set(
      challengeId,
      next.finally(() => {
        if (this.mutexes.get(challengeId) === next) {
          this.mutexes.delete(challengeId);
        }
      })
    );
    return next;
  }

  private pruneChallenges(nowMs: number): void {
    for (const [id, rec] of this.challenges.entries()) {
      if (rec.consumedAtMs !== null || nowMs > rec.expiresAtMs) {
        this.challenges.delete(id);
      }
    }
    if (this.challenges.size >= MAX_CHALLENGE_KEYS) {
      const overflow = this.challenges.size - MAX_CHALLENGE_KEYS + 1;
      let removed = 0;
      for (const k of this.challenges.keys()) {
        this.challenges.delete(k);
        removed += 1;
        if (removed >= overflow) break;
      }
    }
  }

  private pruneRateLimits(nowMs: number, maxWindowMs: number): void {
    const cutoff = nowMs - maxWindowMs;
    for (const [k, b] of this.rateLimits.entries()) {
      b.hits = b.hits.filter((ts) => ts > cutoff);
      if (b.hits.length === 0) this.rateLimits.delete(k);
    }
    if (this.rateLimits.size >= MAX_RATE_LIMIT_KEYS) {
      const overflow = this.rateLimits.size - MAX_RATE_LIMIT_KEYS + 1;
      let removed = 0;
      for (const k of this.rateLimits.keys()) {
        this.rateLimits.delete(k);
        removed += 1;
        if (removed >= overflow) break;
      }
    }
  }

  async putChallenge(record: OtpChallengeRecord): Promise<void> {
    this.pruneChallenges(Date.now());
    this.challenges.set(record.challengeId, { ...record });
    this.persist();
  }

  async getChallenge(challengeId: string): Promise<OtpChallengeRecord | null> {
    const rec = this.challenges.get(challengeId);
    if (!rec) return null;
    if (Date.now() > rec.expiresAtMs || rec.consumedAtMs !== null) {
      return null;
    }
    return { ...rec };
  }

  async verifyAndConsumeChallenge(
    challengeId: string,
    verifyFn: (record: OtpChallengeRecord) => boolean,
    nowMs = Date.now()
  ): Promise<
    | { status: "VERIFIED"; record: OtpChallengeRecord }
    | { status: "INVALID"; attemptsRemaining: number }
    | { status: "LOCKED_OUT" }
    | { status: "NOT_FOUND_OR_EXPIRED" }
  > {
    return this.withChallengeLock(challengeId, async () => {
      const rec = this.challenges.get(challengeId);
      if (!rec || rec.consumedAtMs !== null || nowMs > rec.expiresAtMs) {
        return { status: "NOT_FOUND_OR_EXPIRED" };
      }

      if (rec.attempts >= rec.maxAttempts) {
        this.challenges.delete(challengeId);
        this.persist();
        return { status: "LOCKED_OUT" };
      }

      const matched = verifyFn(rec);
      if (matched) {
        const consumed: OtpChallengeRecord = { ...rec, consumedAtMs: nowMs };
        this.challenges.delete(challengeId);
        this.persist();
        return { status: "VERIFIED", record: consumed };
      }

      rec.attempts += 1;
      if (rec.attempts >= rec.maxAttempts) {
        this.challenges.delete(challengeId);
        this.persist();
        return { status: "LOCKED_OUT" };
      }

      this.challenges.set(challengeId, rec);
      this.persist();
      return {
        status: "INVALID",
        attemptsRemaining: Math.max(0, rec.maxAttempts - rec.attempts),
      };
    });
  }

  async checkAndIncrementRateLimit(
    key: string,
    maxHits: number,
    windowMs: number,
    nowMs = Date.now()
  ): Promise<{ allowed: boolean; retryAfterSec: number }> {
    if (this.rateLimits.size >= 512 || this.rateLimits.size >= MAX_RATE_LIMIT_KEYS) {
      this.pruneRateLimits(nowMs, Math.max(windowMs, 3_600_000));
    }
    const cutoff = nowMs - windowMs;
    const bucket = this.rateLimits.get(key) || { hits: [] };
    bucket.hits = bucket.hits.filter((ts) => ts > cutoff);

    if (bucket.hits.length >= maxHits) {
      const oldest = bucket.hits[0] ?? nowMs;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
      this.rateLimits.set(key, bucket);
      return { allowed: false, retryAfterSec };
    }

    bucket.hits.push(nowMs);
    this.rateLimits.set(key, bucket);
    return { allowed: true, retryAfterSec: 0 };
  }

  async saveSignupRequest(req: SignupAuditRecord): Promise<void> {
    this.signups.push({ ...req });
    this.persist();
  }

  async listSignupRequests(): Promise<SignupAuditRecord[]> {
    return this.signups.map((s) => ({ ...s }));
  }
}

const g = globalThis as unknown as { __HHXR_AUTH_STORE__?: AuthStore };

export function getAuthStore(): AuthStore {
  if (!g.__HHXR_AUTH_STORE__) {
    const driver = (process.env.AUTH_STORE_DRIVER || "memory").trim().toLowerCase();
    g.__HHXR_AUTH_STORE__ =
      driver === "firestore" ? new FirestoreAuthStore() : new LocalAuthStore();
  }
  return g.__HHXR_AUTH_STORE__;
}
