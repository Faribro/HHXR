import fs from "fs";
import { GoogleAuth, UserRefreshClient } from "google-auth-library";

const SCOPES = [
  "https://www.googleapis.com/auth/drive.readonly",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/devstorage.read_write",
];

let cachedAuth: GoogleAuth | null = null;
let cachedOAuthClient: UserRefreshClient | null = null;

function getGoogleAuth(): GoogleAuth {
  if (!cachedAuth) {
    cachedAuth = new GoogleAuth({ scopes: SCOPES });
  }
  return cachedAuth;
}

export async function getAccessToken(): Promise<string> {
  // Support local authorized_user OAuth credential JSON (even when missing "type" field)
  const credPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (credPath && fs.existsSync(credPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(credPath, "utf8")) as Record<string, unknown>;
      if (
        !parsed.client_email &&
        typeof parsed.client_id === "string" &&
        typeof parsed.client_secret === "string" &&
        typeof parsed.refresh_token === "string"
      ) {
        if (!cachedOAuthClient) {
          cachedOAuthClient = new UserRefreshClient(
            parsed.client_id,
            parsed.client_secret,
            parsed.refresh_token
          );
        }
        const tokenResponse = await cachedOAuthClient.getAccessToken();
        const token = typeof tokenResponse === "string" ? tokenResponse : tokenResponse?.token;
        if (token) return token;
      }
    } catch {
      // Fall through to standard ADC
    }
  }

  const client = await getGoogleAuth().getClient();
  const tokenResponse = await client.getAccessToken();
  const token = typeof tokenResponse === "string" ? tokenResponse : tokenResponse?.token;
  if (!token) {
    throw new Error("Unable to acquire Google Cloud ADC access token.");
  }
  return token;
}

export type GoogleErrorCode =
  | "QUOTA_429"
  | "TIMEOUT"
  | "PARSE_ERROR"
  | "DISCOVERY_FAILED";

/**
 * Classifies an upstream Google Sheets/Drive failure into a stable non-PII errorCode.
 */
export function classifyGoogleFetchError(err: unknown): GoogleErrorCode {
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  if (/\b429\b|quota|rateLimitExceeded|userRateLimitExceeded/i.test(msg)) {
    return "QUOTA_429";
  }
  if (/timeout|timed out|abort|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT/i.test(msg)) {
    return "TIMEOUT";
  }
  if (/json|syntax|unexpected token|parse|incomplete/i.test(msg)) {
    return "PARSE_ERROR";
  }
  return "DISCOVERY_FAILED";
}

/**
 * Parses HTTP `Retry-After` (numeric seconds or HTTP date) into milliseconds, capped safely.
 */
export function parseRetryAfterMs(headerValue: string | null | undefined, nowMs = Date.now()): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;
  const sec = Number(trimmed);
  if (Number.isFinite(sec) && sec > 0) {
    return Math.min(15_000, Math.round(sec * 1000));
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs) && dateMs > nowMs) {
    return Math.min(15_000, dateMs - nowMs);
  }
  return null;
}

export function isRetryableGoogleError(err: unknown): boolean {
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  return /429|500|502|503|504|quota|rate|timeout|timed out|abort|fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|UND_ERR_SOCKET|socket hang up/i.test(
    msg
  );
}

// Lightweight process-wide semaphore keeping Google Sheets reads well inside 60 req/min
let sheetsInFlight = 0;
const sheetsQueue: Array<() => void> = [];
const MAX_SHEETS_CONCURRENT = 2;

export async function withSheetsConcurrencyLimit<T>(
  fn: () => Promise<T>,
  maxConcurrent = MAX_SHEETS_CONCURRENT
): Promise<T> {
  if (sheetsInFlight >= maxConcurrent) {
    await new Promise<void>((resolve) => sheetsQueue.push(resolve));
  }
  sheetsInFlight += 1;
  try {
    return await fn();
  } finally {
    sheetsInFlight -= 1;
    const next = sheetsQueue.shift();
    if (next) next();
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface GoogleApiFetchOptions {
  maxRetries?: number;
  fetchFn?: typeof fetch;
  tokenOverride?: string;
  baseBackoffMs?: number;
  timeoutMs?: number;
}

/**
 * Hardened Google API JSON client:
 * - Honors `Retry-After` on HTTP 429/503
 * - Retries HTTP 429/500/502/503/504 AND transient network errors (`fetch failed`, `ECONNRESET`, `AbortError`)
 * - Exponential backoff + jitter (1s, 2s, 4s, 8s)
 * - Caps concurrent `sheets.googleapis.com` reads to prevent quota bursts
 */
export async function googleApiFetch<T = unknown>(
  url: string,
  init: RequestInit = {},
  maxRetriesOrOpts: number | GoogleApiFetchOptions = 4
): Promise<T> {
  const opts: GoogleApiFetchOptions =
    typeof maxRetriesOrOpts === "number"
      ? { maxRetries: maxRetriesOrOpts }
      : maxRetriesOrOpts;
  const maxRetries = opts.maxRetries ?? 4;
  const fetchFn = opts.fetchFn ?? fetch;
  const baseBackoffMs = opts.baseBackoffMs ?? 1000;
  const timeoutMs = opts.timeoutMs ?? 30_000;

  const token = opts.tokenOverride ?? (await getAccessToken());
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const execute = async (): Promise<T> => {
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      let res: Response;
      try {
        const signal =
          init.signal ??
          (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
            ? AbortSignal.timeout(timeoutMs)
            : undefined);
        res = await fetchFn(url, {
          ...init,
          headers,
          signal,
          cache: "no-store",
        });
      } catch (networkErr) {
        if (attempt < maxRetries && isRetryableGoogleError(networkErr)) {
          const jitter = Math.floor(Math.random() * 350);
          const waitMs = Math.min(8000, baseBackoffMs * Math.pow(2, attempt)) + jitter;
          await sleep(waitMs);
          continue;
        }
        const msg = networkErr instanceof Error ? networkErr.message : String(networkErr);
        throw new Error(`Google API network error on ${url.split("?")[0]}: ${msg}`);
      }

      if (res.ok) {
        if (res.status === 204) {
          return undefined as T;
        }
        return (await res.json()) as T;
      }

      const retryableStatus =
        res.status === 429 ||
        res.status === 500 ||
        res.status === 502 ||
        res.status === 503 ||
        res.status === 504;

      if (retryableStatus && attempt < maxRetries) {
        const retryAfterMs = parseRetryAfterMs(res.headers.get("retry-after"));
        const jitter = Math.floor(Math.random() * 350);
        const waitMs =
          retryAfterMs ?? Math.min(8000, baseBackoffMs * Math.pow(2, attempt)) + jitter;
        await sleep(waitMs);
        continue;
      }

      const errText = await res.text().catch(() => "");
      throw new Error(`Google API error ${res.status} on ${url.split("?")[0]}: ${errText.slice(0, 300)}`);
    }

    throw new Error(`Google API retry budget exhausted on ${url.split("?")[0]}`);
  };

  if (url.includes("sheets.googleapis.com")) {
    return withSheetsConcurrencyLimit(execute);
  }
  return execute();
}
