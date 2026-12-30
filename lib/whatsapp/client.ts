export interface WhatsAppReplyButton {
  id: string;
  title: string;
}

export interface WhatsAppListRow {
  id: string;
  title: string;
  description?: string;
}

export interface WhatsAppListSection {
  title?: string;
  rows: WhatsAppListRow[];
}

export interface WhatsAppClientConfig {
  apiVersion?: string;
  phoneNumberId?: string;
  accessToken?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export interface WhatsAppSendResult {
  ok: boolean;
  status: number;
  errorCode?: string;
  errorType?: string;
}

export type OutboundWhatsAppMessage =
  | { kind: "text"; body: string }
  | {
      kind: "buttons";
      header?: string;
      body: string;
      footer?: string;
      buttons: WhatsAppReplyButton[];
    }
  | {
      kind: "list";
      header?: string;
      body: string;
      footer?: string;
      buttonText: string;
      sections: WhatsAppListSection[];
    };

export const META_LIMITS = {
  textBodyMax: 4096,
  interactiveBodyMax: 1024,
  interactiveHeaderMax: 60,
  interactiveFooterMax: 60,
  maxButtons: 3,
  buttonIdMax: 256,
  buttonTitleMax: 20,
  maxListRowsTotal: 10,
  listButtonTextMax: 20,
  listSectionTitleMax: 24,
  listRowIdMax: 200,
  listRowTitleMax: 24,
  listRowDescMax: 72,
} as const;

export function clampText(raw: string, maxLen: number): string {
  const s = String(raw ?? "");
  if (s.length <= maxLen) return s;
  if (maxLen <= 1) return s.slice(0, maxLen);
  return `${s.slice(0, maxLen - 1)}…`;
}

const KNOWN_INTERNAL_TOOL_RE =
  /`?\b(get_national_cascade|get_state_breakdown|get_state_detail|get_pending_backlog|get_pending_reasons|get_missing_vision_files|list_due_cases|lookup_case_by_id|stage_followup_update|commit_staged_update)\b`?/gi;

/**
 * Deterministic WhatsApp plain-text & leakage scrubber:
 * - Removes any leaked snake_case internal tool names and backticks
 * - Converts Markdown `* ` / `- ` list bullets to clean `• `
 * - Strips ALL remaining `*` characters (`**bold**` -> `bold`, `*italic*` -> `italic`)
 * - Strips Markdown `#` heading markers cleanly
 * - Collapses repeated spaces and excessive blank lines (`\n{3,}` -> `\n\n`)
 */
export function sanitizeWhatsAppText(raw: string): string {
  let out = String(raw ?? "").replace(/\r\n/g, "\n");

  // Strip leaked internal tool names and backtick-wrapped snake_case identifiers
  out = out.replace(KNOWN_INTERNAL_TOOL_RE, "");
  out = out.replace(/`([a-z]+_[a-z0-9_]+)`/g, "");
  out = out.replace(/`/g, "");

  // Normalize line-start markdown bullets (* or -) to unicode bullets
  out = out.replace(/^[ \t]*[*-][ \t]+/gm, "• ");

  // Strip Markdown heading markers cleanly (plain text, zero asterisks)
  out = out.replace(/^#{1,6}[ \t]+/gm, "");

  // Strip ALL remaining asterisk characters so zero stray * ever reach WhatsApp
  out = out.replace(/\*/g, "");

  // Tidy repeated spaces and excessive blank lines
  out = out.replace(/[ \t]{2,}/g, " ");
  out = out.replace(/^[ \t]+$/gm, "");
  out = out.replace(/\n{3,}/g, "\n\n");

  return out.trim();
}

/**
 * Pure payload builder & clamp validator for Meta Cloud API v27.0 reply buttons.
 * Enforces `1..3` buttons, `id <= 256`, `title <= 20`, `body <= 1024`.
 */
export function buildButtonsPayload(
  to: string,
  input: {
    header?: string;
    body: string;
    footer?: string;
    buttons: WhatsAppReplyButton[];
  }
): Record<string, unknown> {
  const clampedButtons = input.buttons.slice(0, META_LIMITS.maxButtons).map((b) => ({
    type: "reply",
    reply: {
      id: b.id.trim().slice(0, META_LIMITS.buttonIdMax),
      title: clampText(b.title.trim(), META_LIMITS.buttonTitleMax),
    },
  }));
  if (clampedButtons.length === 0) {
    throw new Error("WhatsApp interactive buttons require at least 1 button.");
  }

  const interactive: Record<string, unknown> = {
    type: "button",
    body: { text: clampText(sanitizeWhatsAppText(input.body), META_LIMITS.interactiveBodyMax) },
    action: { buttons: clampedButtons },
  };
  if (input.header?.trim()) {
    interactive.header = {
      type: "text",
      text: clampText(input.header.trim(), META_LIMITS.interactiveHeaderMax),
    };
  }
  if (input.footer?.trim()) {
    interactive.footer = {
      text: clampText(input.footer.trim(), META_LIMITS.interactiveFooterMax),
    };
  }

  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "interactive",
    interactive,
  };
}

/**
 * Pure payload builder & clamp validator for Meta Cloud API v27.0 list messages.
 * Enforces `<= 10` total rows, `title <= 24`, `description <= 72`, `buttonText <= 20`.
 */
export function buildListPayload(
  to: string,
  input: {
    header?: string;
    body: string;
    footer?: string;
    buttonText: string;
    sections: WhatsAppListSection[];
  }
): Record<string, unknown> {
  let remaining = META_LIMITS.maxListRowsTotal;
  const sections: Array<Record<string, unknown>> = [];

  for (const sec of input.sections) {
    if (remaining <= 0) break;
    const rows = sec.rows.slice(0, remaining).map((r) => {
      const row: Record<string, string> = {
        id: r.id.trim().slice(0, META_LIMITS.listRowIdMax),
        title: clampText(r.title.trim(), META_LIMITS.listRowTitleMax),
      };
      if (r.description?.trim()) {
        row.description = clampText(r.description.trim(), META_LIMITS.listRowDescMax);
      }
      return row;
    });
    if (rows.length === 0) continue;
    remaining -= rows.length;
    const outSec: Record<string, unknown> = { rows };
    if (sec.title?.trim()) {
      outSec.title = clampText(sec.title.trim(), META_LIMITS.listSectionTitleMax);
    }
    sections.push(outSec);
  }

  if (sections.length === 0) {
    throw new Error("WhatsApp interactive list requires at least 1 row.");
  }

  const interactive: Record<string, unknown> = {
    type: "list",
    body: { text: clampText(sanitizeWhatsAppText(input.body), META_LIMITS.interactiveBodyMax) },
    action: {
      button: clampText(input.buttonText.trim() || "Open Menu", META_LIMITS.listButtonTextMax),
      sections,
    },
  };
  if (input.header?.trim()) {
    interactive.header = {
      type: "text",
      text: clampText(input.header.trim(), META_LIMITS.interactiveHeaderMax),
    };
  }
  if (input.footer?.trim()) {
    interactive.footer = {
      text: clampText(input.footer.trim(), META_LIMITS.interactiveFooterMax),
    };
  }

  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "interactive",
    interactive,
  };
}

function resolveClientConfig(cfg?: WhatsAppClientConfig) {
  return {
    apiVersion: (cfg?.apiVersion ?? process.env.META_GRAPH_API_VERSION ?? "v27.0").trim(),
    phoneNumberId: (cfg?.phoneNumberId ?? process.env.META_PHONE_NUMBER_ID ?? "").trim(),
    accessToken: (cfg?.accessToken ?? process.env.META_WHATSAPP_TOKEN ?? "").trim(),
    fetchFn: cfg?.fetchFn ?? fetch,
    timeoutMs: cfg?.timeoutMs ?? 4000,
  };
}

async function postGraphMessage(
  body: Record<string, unknown>,
  cfg?: WhatsAppClientConfig
): Promise<WhatsAppSendResult> {
  const { apiVersion, phoneNumberId, accessToken, fetchFn, timeoutMs } = resolveClientConfig(cfg);
  if (!phoneNumberId || !accessToken) {
    return { ok: false, status: 0, errorCode: "UNCONFIGURED", errorType: "ConfigError" };
  }

  const endpoint = `https://graph.facebook.com/${encodeURIComponent(apiVersion)}/${encodeURIComponent(phoneNumberId)}/messages`;

  try {
    const res = await fetchFn(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.ok) {
      return { ok: true, status: res.status };
    }

    let errorCode = "";
    let errorType = "";
    try {
      const errJson = (await res.json()) as {
        error?: { code?: unknown; type?: unknown };
      };
      errorCode = errJson?.error?.code !== undefined ? String(errJson.error.code) : "";
      errorType = typeof errJson?.error?.type === "string" ? errJson.error.type : "";
    } catch {
      // ignore non-JSON body
    }
    // NEVER log phone numbers, message text, or tokens
    console.warn(
      `[whatsapp/client] Graph API HTTP ${res.status} code=${errorCode} type=${errorType}`
    );
    return { ok: false, status: res.status, errorCode, errorType };
  } catch (err) {
    const errorType = err instanceof Error ? err.name : "FetchError";
    console.warn(`[whatsapp/client] Graph API transport error: ${errorType}`);
    return { ok: false, status: 0, errorType };
  }
}

export async function sendWhatsAppText(
  to: string,
  body: string,
  cfg?: WhatsAppClientConfig
): Promise<WhatsAppSendResult> {
  return postGraphMessage(
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "text",
      text: {
        preview_url: false,
        body: clampText(sanitizeWhatsAppText(body), META_LIMITS.textBodyMax),
      },
    },
    cfg
  );
}

export async function sendWhatsAppButtons(
  to: string,
  payload: {
    header?: string;
    body: string;
    footer?: string;
    buttons: WhatsAppReplyButton[];
  },
  cfg?: WhatsAppClientConfig
): Promise<WhatsAppSendResult> {
  return postGraphMessage(buildButtonsPayload(to, payload), cfg);
}

export async function sendWhatsAppList(
  to: string,
  payload: {
    header?: string;
    body: string;
    footer?: string;
    buttonText: string;
    sections: WhatsAppListSection[];
  },
  cfg?: WhatsAppClientConfig
): Promise<WhatsAppSendResult> {
  return postGraphMessage(buildListPayload(to, payload), cfg);
}

export interface WhatsAppFlowPayloadInput {
  header?: string;
  body: string;
  footer?: string;
  flowId: string;
  flowCta: string;
  flowToken: string;
  screen: string;
  data?: Record<string, unknown>;
  mode?: "published" | "draft";
}

export function buildFlowPayload(
  to: string,
  input: WhatsAppFlowPayloadInput
): Record<string, unknown> {
  const interactive: Record<string, unknown> = {
    type: "flow",
    body: { text: clampText(sanitizeWhatsAppText(input.body), META_LIMITS.interactiveBodyMax) },
    action: {
      name: "flow",
      parameters: {
        flow_message_version: "3",
        flow_token: input.flowToken.trim().slice(0, 200),
        flow_id: input.flowId.trim(),
        flow_cta: clampText(input.flowCta.trim() || "Open Form", 20),
        flow_action: "navigate",
        ...(input.mode === "draft" ? { mode: "draft" } : {}),
        flow_action_payload: {
          screen: input.screen.trim(),
          ...(input.data ? { data: input.data } : {}),
        },
      },
    },
  };
  if (input.header?.trim()) {
    interactive.header = {
      type: "text",
      text: clampText(input.header.trim(), META_LIMITS.interactiveHeaderMax),
    };
  }
  if (input.footer?.trim()) {
    interactive.footer = {
      text: clampText(input.footer.trim(), META_LIMITS.interactiveFooterMax),
    };
  }
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "interactive",
    interactive,
  };
}

/**
 * Sends a native WhatsApp Flow (`type: "flow"`, `flow_action: "navigate"`) with
 * pre-injected zero-PII data so true calendar `DatePicker` & `CheckboxGroup` forms
 * run without requiring an encrypted Data Exchange server.
 */
export async function sendWhatsAppFlow(
  to: string,
  payload: WhatsAppFlowPayloadInput,
  cfg?: WhatsAppClientConfig
): Promise<WhatsAppSendResult> {
  return postGraphMessage(buildFlowPayload(to, payload), cfg);
}

export async function dispatchOutboundWhatsApp(
  to: string,
  message: OutboundWhatsAppMessage,
  cfg?: WhatsAppClientConfig
): Promise<WhatsAppSendResult> {
  if (message.kind === "text") return sendWhatsAppText(to, message.body, cfg);
  if (message.kind === "buttons") {
    return sendWhatsAppButtons(
      to,
      {
        header: message.header,
        body: message.body,
        footer: message.footer,
        buttons: message.buttons,
      },
      cfg
    );
  }
  return sendWhatsAppList(
    to,
    {
      header: message.header,
      body: message.body,
      footer: message.footer,
      buttonText: message.buttonText,
      sections: message.sections,
    },
    cfg
  );
}

export async function markMessageRead(
  messageId: string,
  cfg?: WhatsAppClientConfig
): Promise<void> {
  if (!messageId) return;
  await postGraphMessage(
    {
      messaging_product: "whatsapp",
      status: "read",
      message_id: messageId,
    },
    cfg
  ).catch(() => undefined);
}

/**
 * Best-effort native WhatsApp `"typing…"` indicator paired with read receipt.
 * Call ONLY when the bot will actually reply (never on ignored statuses or silent drops).
 */
export async function sendTypingIndicator(
  messageId: string,
  cfg?: WhatsAppClientConfig
): Promise<WhatsAppSendResult> {
  if (!messageId) return { ok: false, status: 0, errorType: "MissingMessageId" };
  return postGraphMessage(
    {
      messaging_product: "whatsapp",
      status: "read",
      message_id: messageId,
      typing_indicator: { type: "text" },
    },
    { ...cfg, timeoutMs: Math.min(cfg?.timeoutMs ?? 3000, 3000) }
  );
}

export const ALLOWED_MEDIA_MIME_TYPES = new Set([
  "audio/ogg",
  "audio/mpeg",
  "audio/mp4",
  "audio/amr",
  "audio/aac",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export const MAX_AUDIO_BYTES = 6 * 1024 * 1024; // 6 MB
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB

export function normalizeMediaMimeType(rawMime: string | undefined | null): string | null {
  const base = String(rawMime || "")
    .split(";")[0]
    ?.trim()
    .toLowerCase();
  if (!base || !ALLOWED_MEDIA_MIME_TYPES.has(base)) return null;
  return base;
}

function isTrustedMetaMediaUrl(rawUrl: string | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === "lookaside.fbsbx.com" ||
      host === "graph.facebook.com" ||
      host.endsWith(".fbsbx.com") ||
      host.endsWith(".fbcdn.net")
    );
  } catch {
    return false;
  }
}

export type MediaDownloadResult =
  | { ok: true; buffer: Buffer; mimeType: string; byteLength: number }
  | { ok: false; reason: string; status?: number };

/**
 * In-memory Meta WhatsApp media downloader with strict size & MIME guardrails.
 * Never persists media bytes to disk/Firestore and never logs URLs or content.
 */
export async function downloadWhatsAppMedia(
  mediaId: string,
  directUrl?: string,
  maxBytes = MAX_AUDIO_BYTES,
  cfg?: WhatsAppClientConfig
): Promise<MediaDownloadResult> {
  const { apiVersion, accessToken, fetchFn } = resolveClientConfig(cfg);
  if (!accessToken) {
    return { ok: false, reason: "UNCONFIGURED" };
  }

  let downloadUrl = "";
  let resolvedMime: string | null = null;

  try {
    const metaEndpoint = `https://graph.facebook.com/${encodeURIComponent(
      apiVersion
    )}/${encodeURIComponent(mediaId)}`;
    const metaRes = await fetchFn(metaEndpoint, {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(5000),
    });
    if (metaRes.ok) {
      const meta = (await metaRes.json()) as { url?: unknown; mime_type?: unknown; file_size?: unknown };
      if (typeof meta.file_size === "number" && meta.file_size > maxBytes) {
        return { ok: false, reason: "MEDIA_TOO_LARGE" };
      }
      if (typeof meta.url === "string" && isTrustedMetaMediaUrl(meta.url)) {
        downloadUrl = meta.url;
      }
      if (typeof meta.mime_type === "string") {
        resolvedMime = normalizeMediaMimeType(meta.mime_type);
      }
    }
  } catch {
    // Fall through to validated directUrl fallback if present
  }

  if (!downloadUrl && isTrustedMetaMediaUrl(directUrl)) {
    downloadUrl = directUrl!;
  }
  if (!downloadUrl) {
    return { ok: false, reason: "MEDIA_URL_UNAVAILABLE" };
  }

  try {
    const binRes = await fetchFn(downloadUrl, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "User-Agent": "SAMADHAAN-HHXR/1.0",
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!binRes.ok) {
      return { ok: false, reason: `MEDIA_HTTP_${binRes.status}`, status: binRes.status };
    }

    const contentLen = Number(binRes.headers.get("content-length") || "0");
    if (Number.isFinite(contentLen) && contentLen > maxBytes) {
      return { ok: false, reason: "MEDIA_TOO_LARGE" };
    }

    const headerMime = normalizeMediaMimeType(binRes.headers.get("content-type"));
    const finalMime = resolvedMime || headerMime;
    if (!finalMime) {
      return { ok: false, reason: "UNSUPPORTED_MEDIA_MIME" };
    }

    // Stream-bound read so chunked responses cannot bypass maxBytes before buffering
    let buffer: Buffer;
    if (binRes.body && typeof binRes.body.getReader === "function") {
      const reader = binRes.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          return { ok: false, reason: "MEDIA_TOO_LARGE" };
        }
        chunks.push(value);
      }
      buffer = Buffer.concat(chunks, total);
    } else {
      const arr = await binRes.arrayBuffer();
      if (arr.byteLength > maxBytes) {
        return { ok: false, reason: "MEDIA_TOO_LARGE" };
      }
      buffer = Buffer.from(arr);
    }

    if (buffer.byteLength === 0) {
      return { ok: false, reason: "EMPTY_MEDIA" };
    }
    return { ok: true, buffer, mimeType: finalMime, byteLength: buffer.byteLength };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.name : "MEDIA_DOWNLOAD_ERROR",
    };
  }
}

export type MediaUploadResult =
  | { ok: true; mediaId: string; status: number }
  | { ok: false; status: number; errorCode?: string };

/**
 * Uploads an in-memory Buffer (e.g. `.xlsx`) to the WhatsApp Business Media API.
 * Uses a 15s timeout and never persists bytes to disk or logs secrets/content.
 */
export async function uploadWhatsAppMedia(
  input: {
    buffer: Buffer;
    filename: string;
    mimeType: string;
  },
  cfg?: WhatsAppClientConfig
): Promise<MediaUploadResult> {
  const { apiVersion, phoneNumberId, accessToken, fetchFn } = resolveClientConfig(cfg);
  if (!phoneNumberId || !accessToken) {
    return { ok: false, status: 0, errorCode: "UNCONFIGURED" };
  }

  const endpoint = `https://graph.facebook.com/${encodeURIComponent(apiVersion)}/${encodeURIComponent(phoneNumberId)}/media`;
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", input.mimeType);
  const blob = new Blob([new Uint8Array(input.buffer)], { type: input.mimeType });
  form.append("file", blob, input.filename);

  try {
    const res = await fetchFn(endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form,
      signal: AbortSignal.timeout(cfg?.timeoutMs ?? 15_000),
    });

    if (!res.ok) {
      return { ok: false, status: res.status, errorCode: `MEDIA_UPLOAD_HTTP_${res.status}` };
    }
    const json = (await res.json()) as { id?: unknown };
    const mediaId = typeof json?.id === "string" ? json.id.trim() : "";
    if (!mediaId) {
      return { ok: false, status: res.status, errorCode: "MISSING_MEDIA_ID" };
    }
    return { ok: true, mediaId, status: res.status };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      errorCode: err instanceof Error ? err.name : "MEDIA_UPLOAD_ERROR",
    };
  }
}

/**
 * Sends a document message (`type: "document"`) referencing a previously uploaded `mediaId`.
 */
export async function sendWhatsAppDocument(
  input: {
    to: string;
    mediaId: string;
    filename: string;
    caption?: string;
  },
  cfg?: WhatsAppClientConfig
): Promise<WhatsAppSendResult> {
  const cleanCaption = input.caption
    ? clampText(sanitizeWhatsAppText(input.caption), 1024)
    : undefined;
  return postGraphMessage(
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: input.to,
      type: "document",
      document: {
        id: input.mediaId,
        filename: input.filename,
        ...(cleanCaption ? { caption: cleanCaption } : {}),
      },
    },
    { ...cfg, timeoutMs: cfg?.timeoutMs ?? 15_000 }
  );
}
