import crypto from "node:crypto";
import { getSharedDriveAccessToken } from "../googleDriveAuth.ts";

export const DEAD_LETTER_MAX_RETRY = 2; // 0-indexed: retry 2 = 3rd/final attempt for maxAttempts=3
export const DEAD_LETTER_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days lazy expiry

export interface CloudTasksHeaders {
  taskName: string;
  retryCount: number;
  executionCount: number;
}

export interface DeadLetterEntry {
  taskIdHash: string;
  taskName: string;
  waIdHashPrefix: string;
  eventKind: string;
  retryCount: number;
  errorCode: string;
  httpStatus: number;
  createdAt: number;
  expiresAt: number;
}

export interface DeadLetterStore {
  saveDeadLetter(entry: DeadLetterEntry): Promise<void>;
}

export function parseCloudTasksHeaders(headers: {
  get(name: string): string | null;
}): CloudTasksHeaders {
  const taskName = (headers.get("x-cloudtasks-taskname") || "unknown").trim().slice(0, 120);
  const rc = Number(headers.get("x-cloudtasks-taskretrycount") || "0");
  const ec = Number(headers.get("x-cloudtasks-taskexecutioncount") || "1");
  return {
    taskName,
    retryCount: Number.isFinite(rc) && rc >= 0 ? Math.floor(rc) : 0,
    executionCount: Number.isFinite(ec) && ec >= 1 ? Math.floor(ec) : 1,
  };
}

export function hashTaskId(taskName: string): string {
  return crypto.createHash("sha256").update(taskName, "utf8").digest("hex").slice(0, 32);
}

/**
 * Zero-dependency Firestore REST dead-letter sink (`wa_dead_letters`).
 * NEVER stores user message text, phone numbers, media, or PII.
 */
export class FirestoreDeadLetterStore implements DeadLetterStore {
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

  async saveDeadLetter(entry: DeadLetterEntry): Promise<void> {
    const token = await this.getToken();
    const url = `https://firestore.googleapis.com/v1/projects/${this.projectId}/databases/(default)/documents/wa_dead_letters/${encodeURIComponent(
      entry.taskIdHash
    )}`;
    const res = await this.fetchFn(url, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fields: {
          payloadJson: { stringValue: JSON.stringify(entry) },
          expiresAt: { integerValue: String(Math.floor(entry.expiresAt)) },
        },
      }),
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error(`DeadLetter PATCH HTTP ${res.status}`);
    }
  }
}

export async function recordDeadLetter(
  entry: Omit<DeadLetterEntry, "taskIdHash" | "expiresAt">,
  store?: DeadLetterStore
): Promise<DeadLetterEntry> {
  const full: DeadLetterEntry = {
    ...entry,
    taskIdHash: hashTaskId(`${entry.taskName}:${entry.createdAt}`),
    expiresAt: entry.createdAt + DEAD_LETTER_TTL_MS,
  };

  try {
    console.log(
      JSON.stringify({
        event: "hhxr_wa_dead_letter",
        timestamp: new Date(full.createdAt).toISOString(),
        taskIdHash: full.taskIdHash,
        taskName: full.taskName,
        waIdHashPrefix: full.waIdHashPrefix,
        eventKind: full.eventKind,
        retryCount: full.retryCount,
        errorCode: full.errorCode,
        httpStatus: full.httpStatus,
      })
    );
  } catch {
    // ignore log error
  }

  const target =
    store ??
    ((process.env.WHATSAPP_STORE_DRIVER || "memory").trim().toLowerCase() === "firestore"
      ? new FirestoreDeadLetterStore()
      : null);

  if (target) {
    await target.saveDeadLetter(full).catch(() => undefined);
  }
  return full;
}
