import crypto from "node:crypto";

export interface InboundTextMessage {
  messageId: string;
  from: string;
  text: string;
  timestamp: string;
}

export type InboundWhatsAppEvent =
  | {
      kind: "text";
      messageId: string;
      from: string;
      text: string;
      timestamp: string;
    }
  | {
      kind: "interactive";
      messageId: string;
      from: string;
      interactiveType: "button_reply" | "list_reply" | "nfm_reply";
      actionId: string;
      actionTitle: string;
      flowResponse?: Record<string, unknown>;
      flowToken?: string;
      timestamp: string;
    }
  | {
      kind: "audio";
      messageId: string;
      from: string;
      mediaId: string;
      mimeType: string;
      voice: boolean;
      timestamp: string;
    }
  | {
      kind: "image";
      messageId: string;
      from: string;
      mediaId: string;
      mimeType: string;
      caption?: string;
      timestamp: string;
    }
  | {
      kind: "unsupported";
      messageId: string;
      from: string;
      mediaType: string;
      timestamp: string;
    };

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
 * Computes a non-reversible pseudonymous hash for a WhatsApp `wa_id` phone number.
 * Raw phone numbers must NEVER be persisted or logged.
 */
export function hashWaId(waId: string, pepper: string): string {
  const normalized = String(waId || "").replace(/\D+/g, "");
  const cleanPepper = String(pepper || "").trim();
  if (!normalized || !cleanPepper) {
    throw new Error("hashWaId requires non-empty waId and pepper");
  }
  return crypto.createHmac("sha256", cleanPepper).update(normalized, "utf8").digest("hex");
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
 * Extracts text, interactive (button_reply / list_reply), and unsupported media events
 * from Meta's webhook envelope while cleanly ignoring `statuses[]` delivery/read receipts.
 */
export function extractInboundEvents(payload: unknown): InboundWhatsAppEvent[] {
  if (!payload || typeof payload !== "object") return [];
  const entries = (payload as { entry?: unknown }).entry;
  if (!Array.isArray(entries)) return [];

  const out: InboundWhatsAppEvent[] = [];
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
          interactive?: {
            type?: unknown;
            button_reply?: { id?: unknown; title?: unknown };
            list_reply?: { id?: unknown; title?: unknown };
            nfm_reply?: { name?: unknown; response_json?: unknown; body?: unknown };
          };
          audio?: { id?: unknown; mime_type?: unknown; voice?: unknown };
          image?: { id?: unknown; mime_type?: unknown; caption?: unknown };
        };

        const messageId = typeof m.id === "string" ? m.id.trim() : "";
        const from = typeof m.from === "string" ? m.from.trim() : "";
        const timestamp =
          typeof m.timestamp === "string" || typeof m.timestamp === "number"
            ? String(m.timestamp)
            : "";
        if (!messageId || !from) continue;

        if (m.type === "text") {
          const body = typeof m.text?.body === "string" ? m.text.body : "";
          out.push({ kind: "text", messageId, from, text: body, timestamp });
        } else if (m.type === "interactive" && m.interactive) {
          const iType = m.interactive.type;
          if (iType === "button_reply" && m.interactive.button_reply) {
            const actionId =
              typeof m.interactive.button_reply.id === "string"
                ? m.interactive.button_reply.id.trim()
                : "";
            const actionTitle =
              typeof m.interactive.button_reply.title === "string"
                ? m.interactive.button_reply.title.trim()
                : "";
            if (actionId) {
              out.push({
                kind: "interactive",
                messageId,
                from,
                interactiveType: "button_reply",
                actionId,
                actionTitle,
                timestamp,
              });
            }
          } else if (iType === "list_reply" && m.interactive.list_reply) {
            const actionId =
              typeof m.interactive.list_reply.id === "string"
                ? m.interactive.list_reply.id.trim()
                : "";
            const actionTitle =
              typeof m.interactive.list_reply.title === "string"
                ? m.interactive.list_reply.title.trim()
                : "";
            if (actionId) {
              out.push({
                kind: "interactive",
                messageId,
                from,
                interactiveType: "list_reply",
                actionId,
                actionTitle,
                timestamp,
              });
            }
          } else if (iType === "nfm_reply" && m.interactive.nfm_reply) {
            const rawJson =
              typeof m.interactive.nfm_reply.response_json === "string"
                ? m.interactive.nfm_reply.response_json
                : "";
            let parsed: Record<string, unknown> = {};
            try {
              const p = rawJson ? JSON.parse(rawJson) : {};
              if (p && typeof p === "object" && !Array.isArray(p)) {
                parsed = p as Record<string, unknown>;
              }
            } catch {
              parsed = {};
            }
            const flowToken =
              typeof parsed.flow_token === "string" ? parsed.flow_token.trim() : "";
            out.push({
              kind: "interactive",
              messageId,
              from,
              interactiveType: "nfm_reply",
              actionId: flowToken ? `flow_reply:${flowToken}` : "flow_reply",
              actionTitle:
                typeof m.interactive.nfm_reply.name === "string"
                  ? m.interactive.nfm_reply.name
                  : "flow",
              flowResponse: parsed,
              ...(flowToken ? { flowToken } : {}),
              timestamp,
            });
          }
        } else if (m.type === "audio" && m.audio && typeof m.audio.id === "string" && m.audio.id.trim()) {
          const mimeType =
            typeof m.audio.mime_type === "string" && m.audio.mime_type.trim()
              ? m.audio.mime_type.trim()
              : "audio/ogg";
          out.push({
            kind: "audio",
            messageId,
            from,
            mediaId: m.audio.id.trim(),
            mimeType,
            voice: Boolean(m.audio.voice),
            timestamp,
          });
        } else if (m.type === "image" && m.image && typeof m.image.id === "string" && m.image.id.trim()) {
          const mimeType =
            typeof m.image.mime_type === "string" && m.image.mime_type.trim()
              ? m.image.mime_type.trim()
              : "image/jpeg";
          const caption =
            typeof m.image.caption === "string" && m.image.caption.trim()
              ? m.image.caption.trim().slice(0, 500)
              : undefined;
          out.push({
            kind: "image",
            messageId,
            from,
            mediaId: m.image.id.trim(),
            mimeType,
            ...(caption ? { caption } : {}),
            timestamp,
          });
        } else {
          out.push({
            kind: "unsupported",
            messageId,
            from,
            mediaType: typeof m.type === "string" ? m.type : "unknown",
            timestamp,
          });
        }
      }
    }
  }
  return out;
}

/** Backwards-compatible Phase 0 text-only extractor. */
export function extractInboundTextMessages(payload: unknown): InboundTextMessage[] {
  return extractInboundEvents(payload)
    .filter((e): e is Extract<InboundWhatsAppEvent, { kind: "text" }> => e.kind === "text")
    .map(({ messageId, from, text, timestamp }) => ({ messageId, from, text, timestamp }));
}

/** Phase 0 "Beam of Light" reply builder. */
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
