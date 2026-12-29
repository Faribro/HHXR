import crypto from "node:crypto";

export interface InboundTextMessage {
  messageId: string;
  from: string;
  text: string;
  timestamp: string;
}

export interface BoundedDedupeSet {
  hasAndAdd: (id: string) => boolean;
  size: () => number;
}

function safeTimingEqualUtf8(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Validates Meta WhatsApp Cloud API webhook GET subscription challenge.
 * Defensively trims `expectedToken` so trailing newlines/spaces in Secret Manager cannot break checks.
 */
export function verifyMetaWebhookChallenge(
  searchParams: URLSearchParams,
  expectedToken: string | null | undefined
): { ok: true; challenge: string } | { ok: false } {
  const expected = (expectedToken ?? "").trim();
  const mode = searchParams.get("hub.mode") ?? "";
  const challenge = searchParams.get("hub.challenge") ?? "";
  const provided = (searchParams.get("hub.verify_token") ?? "").trim();

  if (mode !== "subscribe") return { ok: false };
  if (!challenge || !expected || !provided) return { ok: false };
  if (!safeTimingEqualUtf8(provided, expected)) return { ok: false };

  return { ok: true, challenge };
}

/**
 * Validates Meta `X-Hub-Signature-256` HMAC-SHA256 over the exact unmodified wire body.
 * Legacy SHA-1 `X-Hub-Signature` is intentionally ignored.
 */
export function verifyMetaSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  appSecret: string | null | undefined
): boolean {
  const secret = (appSecret ?? "").trim();
  const header = (signatureHeader ?? "").trim();
  if (!secret || !header.startsWith("sha256=")) return false;

  const providedHex = header.slice("sha256=".length).trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(providedHex)) return false;

  const expectedHex = crypto
    .createHmac("sha256", secret)
    .update(rawBody, "utf8")
    .digest("hex")
    .toLowerCase();

  return safeTimingEqualUtf8(providedHex, expectedHex);
}

/**
 * Extracts inbound `type === "text"` messages from Meta's webhook envelope.
 * Safely ignores `statuses[]` delivery/read receipts and non-text media events.
 */
export function extractInboundTextMessages(payload: unknown): InboundTextMessage[] {
  if (!payload || typeof payload !== "object") return [];
  const entries = (payload as { entry?: unknown }).entry;
  if (!Array.isArray(entries)) return [];

  const out: InboundTextMessage[] = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== "object") continue;
    const changes = (entry as { changes?: unknown }).changes;
    if (!Array.isArray(changes)) continue;

    for (const change of changes) {
      if (!change || typeof change !== "object") continue;
      const value = (change as { value?: unknown }).value;
      if (!value || typeof value !== "object") continue;
      const messages = (value as { messages?: unknown }).messages;
      if (!Array.isArray(messages)) continue;

      for (const msg of messages) {
        if (!msg || typeof msg !== "object") continue;
        const m = msg as {
          id?: unknown;
          from?: unknown;
          type?: unknown;
          timestamp?: unknown;
          text?: { body?: unknown };
        };
        if (m.type !== "text") continue;
        const messageId = typeof m.id === "string" ? m.id.trim() : "";
        const from = typeof m.from === "string" ? m.from.trim() : "";
        const body = typeof m.text?.body === "string" ? m.text.body : "";
        const timestamp =
          typeof m.timestamp === "string" || typeof m.timestamp === "number"
            ? String(m.timestamp)
            : "";
        if (!messageId || !from) continue;
        out.push({ messageId, from, text: body, timestamp });
      }
    }
  }
  return out;
}

/**
 * Phase 0 "Beam of Light" reply builder.
 */
export function buildBeamReplyText(inboundText: string): string {
  const normalized = (inboundText ?? "").trim().toLowerCase();
  if (
    normalized === "ping" ||
    normalized === "hi" ||
    normalized === "hello" ||
    normalized === "test"
  ) {
    return "SAMADHAAN HHXR beam live. Webhook + HMAC signature verified.";
  }
  return "SAMADHAAN HHXR webhook received your message. Reply 'ping' to test the live beam.";
}

/**
 * Bounded insertion-order deduplication set preventing duplicate replies on Meta retries
 * and capping memory growth on long-lived Cloud Run instances.
 */
export function createBoundedDedupeSet(maxSize = 500): BoundedDedupeSet {
  const cap = Math.max(1, Math.floor(maxSize));
  const seen = new Set<string>();

  return {
    hasAndAdd(id: string): boolean {
      const key = (id ?? "").trim();
      if (!key) return true;
      if (seen.has(key)) return true;
      seen.add(key);
      while (seen.size > cap) {
        const oldest = seen.values().next().value;
        if (oldest === undefined) break;
        seen.delete(oldest);
      }
      return false;
    },
    size(): number {
      return seen.size;
    },
  };
}
