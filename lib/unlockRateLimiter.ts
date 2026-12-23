const MAX_FAILED_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;

interface RateLimitEntry {
  failures: number[];
}

const bucket = new Map<string, RateLimitEntry>();

export interface RateLimitStatus {
  allowed: boolean;
  remainingAttempts: number;
  retryAfterSeconds: number;
}

function prune(entry: RateLimitEntry, now: number): void {
  const cutoff = now - WINDOW_MS;
  entry.failures = entry.failures.filter((ts) => ts > cutoff);
}

export function buildRateLimitKey(clientIp: string, stateCode: string): string {
  return `${(clientIp || "unknown").trim()}::${stateCode.trim().toUpperCase()}`;
}

export function checkUnlockRateLimit(
  key: string,
  now = Date.now()
): RateLimitStatus {
  const entry = bucket.get(key);
  if (!entry) {
    return {
      allowed: true,
      remainingAttempts: MAX_FAILED_ATTEMPTS,
      retryAfterSeconds: 0,
    };
  }
  prune(entry, now);
  if (entry.failures.length >= MAX_FAILED_ATTEMPTS) {
    const oldest = entry.failures[0]!;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000));
    return {
      allowed: false,
      remainingAttempts: 0,
      retryAfterSeconds,
    };
  }
  return {
    allowed: true,
    remainingAttempts: MAX_FAILED_ATTEMPTS - entry.failures.length,
    retryAfterSeconds: 0,
  };
}

export function recordUnlockFailure(
  key: string,
  now = Date.now()
): RateLimitStatus {
  const entry = bucket.get(key) || { failures: [] };
  prune(entry, now);
  entry.failures.push(now);
  bucket.set(key, entry);
  return checkUnlockRateLimit(key, now);
}

export function resetUnlockRateLimit(key: string): void {
  bucket.delete(key);
}
