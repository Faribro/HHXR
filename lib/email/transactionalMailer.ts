import type { CanonicalOtpMailPayload } from "../auth/crypto.ts";
import {
  dispatchOtpEmail,
  type MailerFailureCode,
  type MailerPoolDeps,
} from "../auth/otpMailerPool.ts";

export type EmailProviderId = "emitlo" | "brevo" | "apps-script";
export type EmailCategory = "otp" | "digest";

export interface EmailAttachment {
  filename: string;
  contentBase64: string;
  mimeType: string;
}

export interface TransactionalEmailInput {
  toEmail: string;
  cc?: string[];
  subject: string;
  text: string;
  html: string;
  category: EmailCategory;
  allowOfficialHelpline?: boolean;
  attachments?: EmailAttachment[];
  /** Required when failing over to the legacy Apps Script OTP Web App pool. */
  otpPayload?: CanonicalOtpMailPayload;
}

export interface TransactionalEmailResult {
  ok: boolean;
  provider?: EmailProviderId;
  senderSlotId?: string;
  remainingQuota?: number | null;
  statusCode?: number;
  fallbackDepth: number;
  attemptedProviders: EmailProviderId[];
  reasonCode?: MailerFailureCode | "PII_GUARD_BLOCKED";
  lastContentType?: string;
  message?: string;
}

export interface TransactionalMailerDeps {
  fetchFn?: typeof fetch;
  env?: Record<string, string | undefined>;
  timeoutMs?: number;
  nowMs?: () => number;
  appsScriptDeps?: MailerPoolDeps;
  logFn?: (entry: EmailDispatchLogEntry) => void;
}

export interface EmailDispatchLogEntry {
  event: "hhxr_email_dispatch";
  timestamp: string;
  provider: EmailProviderId | "none";
  category: EmailCategory;
  ok: boolean;
  statusCode: number;
  latencyMs: number;
  fallbackDepth: number;
}

const DEFAULT_PROVIDER_ORDER: readonly EmailProviderId[] = [
  "emitlo",
  "brevo",
  "apps-script",
];
const DEFAULT_EMITLO_URL = "https://api.emitlo.com/api/v1/messages";
const DEFAULT_BREVO_URL = "https://api.brevo.com/v3/smtp/email";
const DEFAULT_FROM_ADDRESS = "no-reply@notify.allianceindia.org";
const DEFAULT_FROM_NAME = "SAMADHAAN HHXR";
const DEFAULT_TIMEOUT_MS = 8_000;

const OFFICIAL_HELPLINE_STRIP_RE = /(?:\+?91[\s-]?)?88514[\s-]?78161/g;
const AADHAAR_RE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b|\b\d{12}\b/;
const INDIAN_MOBILE_RE = /(?:\+91[\s-]?\d{5}[\s-]?\d{5}|\+91[\s-]?\d{10}|\b[6-9]\d{9}\b)/;
const FORBIDDEN_RAW_KEY_RE = /\b(inmateName|patientName|fatherName)\b/i;
const TRACKABLE_LINK_RE = /https?:\/\/|<a\s/i;

function emitDefaultLog(entry: EmailDispatchLogEntry): void {
  try {
    console.log(JSON.stringify(entry));
  } catch {
    // Never break email dispatch on logging error
  }
}

export function parseEmailProviderOrder(
  raw?: string
): EmailProviderId[] {
  const input = (raw || "").trim();
  if (!input) return [...DEFAULT_PROVIDER_ORDER];
  const valid = new Set<EmailProviderId>(["emitlo", "brevo", "apps-script"]);
  const seen = new Set<EmailProviderId>();
  const out: EmailProviderId[] = [];
  for (const part of input.split(",")) {
    const id = part.trim().toLowerCase() as EmailProviderId;
    if (valid.has(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out.length > 0 ? out : [...DEFAULT_PROVIDER_ORDER];
}

/**
 * Deterministic pre-send prison-data PII guard.
 * Blocks Aadhaar-like 12-digit IDs, Indian mobile numbers (optionally allowing the
 * official SAMADHAAN HHXR WhatsApp helpline), forbidden raw-row keys, and any
 * clickable/tracking links inside OTP auth emails.
 */
export function assertSafeOutboundEmail(
  input: Pick<
    TransactionalEmailInput,
    "subject" | "text" | "html" | "category" | "allowOfficialHelpline"
  >
): { ok: true } | { ok: false; reason: string } {
  let combined = `${input.subject}\n${input.text}\n${input.html}`;

  if (FORBIDDEN_RAW_KEY_RE.test(combined)) {
    return { ok: false, reason: "FORBIDDEN_PATIENT_ROW_KEY" };
  }

  if (input.allowOfficialHelpline) {
    combined = combined.replace(OFFICIAL_HELPLINE_STRIP_RE, "[OFFICIAL_HELPLINE]");
  }

  if (AADHAAR_RE.test(combined)) {
    return { ok: false, reason: "AADHAAR_PATTERN_DETECTED" };
  }

  if (INDIAN_MOBILE_RE.test(combined)) {
    return { ok: false, reason: "MOBILE_NUMBER_DETECTED" };
  }

  if (input.category === "otp" && TRACKABLE_LINK_RE.test(`${input.text}\n${input.html}`)) {
    return { ok: false, reason: "LINK_FORBIDDEN_IN_OTP" };
  }

  return { ok: true };
}

function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Generates plain-text + minimal clean HTML for OTP emails with ZERO clickable
 * tracking links so providers never rewrite or wrap auth content.
 */
export function buildOtpEmailContent(payload: CanonicalOtpMailPayload): {
  subject: string;
  text: string;
  html: string;
} {
  const expiresMin = Math.max(1, Math.min(15, payload.expiresMinutes || 5));
  const subject = `SAMADHAAN HHXR Verification Code (${payload.designation})`;
  const safeDesig = payload.designation.trim();
  const safeScope = payload.stateLabel.trim();

  const text = [
    "SAMADHAAN HHXR — One-Time Verification Code",
    "",
    `Your 6-digit verification code is: ${payload.otp}`,
    "",
    `Role: ${safeDesig}`,
    `Scope: ${safeScope}`,
    `Expires in: ${expiresMin} minutes`,
    "",
    "Do not share this code with anyone. If you did not request it, you can safely ignore this email.",
  ].join("\n");

  const html = [
    `<div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:2px solid #0f172a;color:#0f172a;">`,
    `<p style="margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;">SAMADHAAN HHXR</p>`,
    `<h1 style="margin:0 0 16px;font-size:20px;font-weight:700;">Verification Code</h1>`,
    `<div style="font-size:32px;font-weight:700;letter-spacing:0.25em;padding:14px 18px;border:2px solid #0f172a;background:#f8fafc;text-align:center;">${escapeHtml(payload.otp)}</div>`,
    `<p style="margin:16px 0 4px;font-size:14px;">Role: <strong>${escapeHtml(safeDesig)}</strong> &middot; Scope: <strong>${escapeHtml(safeScope)}</strong></p>`,
    `<p style="margin:0 0 16px;font-size:14px;">This code expires in <strong>${expiresMin} minutes</strong>.</p>`,
    `<p style="margin:0;font-size:12px;color:#475569;">Do not share this code with anyone. If you did not request it, you can safely ignore this email.</p>`,
    `</div>`,
  ].join("");

  return { subject, text, html };
}

function classifyHttpFailure(status: number): MailerFailureCode {
  if (status === 401 || status === 403) return "MAILER_AUTH_REQUIRED";
  if (status === 429) return "MAILER_QUOTA";
  return "MAILER_UNREACHABLE";
}

async function fetchWithTimeout(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, {
      ...init,
      signal: controller.signal,
      cache: "no-store",
    });
  } finally {
    clearTimeout(timer);
  }
}

const MAX_TOTAL_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB

export async function sendTransactionalEmail(
  input: TransactionalEmailInput,
  deps?: TransactionalMailerDeps
): Promise<TransactionalEmailResult> {
  const env = deps?.env ?? process.env;
  const fetchFn = deps?.fetchFn ?? fetch;
  const timeoutMs = deps?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const nowMs = deps?.nowMs ?? (() => Date.now());
  const logFn = deps?.logFn ?? emitDefaultLog;

  if (input.attachments && input.attachments.length > 0) {
    const totalBytes = input.attachments.reduce(
      (sum, a) => sum + Buffer.byteLength(a.contentBase64 || "", "base64"),
      0
    );
    if (totalBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
      return {
        ok: false,
        fallbackDepth: 0,
        attemptedProviders: [],
        reasonCode: "MAILER_UNREACHABLE",
        message: "Attachment exceeds 5 MB limit.",
      };
    }
  }

  // 1. Deterministic Pre-Send PII Guard
  const guard = assertSafeOutboundEmail(input);
  if (!guard.ok) {
    logFn({
      event: "hhxr_email_dispatch",
      timestamp: new Date(nowMs()).toISOString(),
      provider: "none",
      category: input.category,
      ok: false,
      statusCode: 0,
      latencyMs: 0,
      fallbackDepth: 0,
    });
    return {
      ok: false,
      fallbackDepth: 0,
      attemptedProviders: [],
      reasonCode: "PII_GUARD_BLOCKED",
      message: `Outbound email blocked by privacy guard (${guard.reason}).`,
    };
  }

  const fromEmail = (env.EMAIL_FROM_ADDRESS || DEFAULT_FROM_ADDRESS).trim();
  const fromName = (env.EMAIL_FROM_NAME || DEFAULT_FROM_NAME).trim();
  const order = parseEmailProviderOrder(env.EMAIL_PROVIDER_ORDER);
  const attemptedProviders: EmailProviderId[] = [];
  let lastReasonCode: MailerFailureCode = "MAILER_NOT_CONFIGURED";
  let lastStatusCode = 0;
  let lastContentType: string | undefined;

  for (const provider of order) {
    const startMs = nowMs();

    if (provider === "emitlo") {
      const apiKey = (env.EMITLO_API_KEY || "").trim();
      if (!apiKey) continue; // Skip cleanly when unset

      attemptedProviders.push("emitlo");
      const fallbackDepth = attemptedProviders.length - 1;
      const endpoint = (env.EMITLO_API_URL || DEFAULT_EMITLO_URL).trim();

      try {
        const res = await fetchWithTimeout(
          fetchFn,
          endpoint,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from: `${fromName} <${fromEmail}>`,
              to: input.toEmail,
              ...(input.cc && input.cc.length > 0 ? { cc: input.cc } : {}),
              ...(input.attachments && input.attachments.length > 0
                ? {
                    attachments: input.attachments.map((a) => ({
                      filename: a.filename,
                      content: a.contentBase64,
                      content_type: a.mimeType,
                    })),
                  }
                : {}),
              subject: input.subject,
              text: input.text,
              html: input.html,
            }),
          },
          timeoutMs
        );
        lastStatusCode = res.status;
        lastContentType = (res.headers.get("content-type") || "").split(";")[0]?.trim() || "unknown";
        const ok = res.ok;
        logFn({
          event: "hhxr_email_dispatch",
          timestamp: new Date(nowMs()).toISOString(),
          provider: "emitlo",
          category: input.category,
          ok,
          statusCode: res.status,
          latencyMs: Math.max(0, nowMs() - startMs),
          fallbackDepth,
        });
        if (ok) {
          return {
            ok: true,
            provider: "emitlo",
            senderSlotId: "emitlo",
            remainingQuota: null,
            statusCode: res.status,
            fallbackDepth,
            attemptedProviders,
          };
        }
        lastReasonCode = classifyHttpFailure(res.status);
      } catch {
        lastStatusCode = 0;
        lastReasonCode = "MAILER_UNREACHABLE";
        logFn({
          event: "hhxr_email_dispatch",
          timestamp: new Date(nowMs()).toISOString(),
          provider: "emitlo",
          category: input.category,
          ok: false,
          statusCode: 0,
          latencyMs: Math.max(0, nowMs() - startMs),
          fallbackDepth,
        });
      }
      continue;
    }

    if (provider === "brevo") {
      const apiKey = (env.BREVO_API_KEY || "").trim();
      if (!apiKey) continue; // Skip cleanly when unset

      attemptedProviders.push("brevo");
      const fallbackDepth = attemptedProviders.length - 1;
      try {
        const res = await fetchWithTimeout(
          fetchFn,
          DEFAULT_BREVO_URL,
          {
            method: "POST",
            headers: {
              "api-key": apiKey,
              "Content-Type": "application/json",
              Accept: "application/json",
            },
            body: JSON.stringify({
              sender: { name: fromName, email: fromEmail },
              to: [{ email: input.toEmail }],
              ...(input.cc && input.cc.length > 0
                ? { cc: input.cc.map((email) => ({ email })) }
                : {}),
              ...(input.attachments && input.attachments.length > 0
                ? {
                    attachment: input.attachments.map((a) => ({
                      name: a.filename,
                      content: a.contentBase64,
                    })),
                  }
                : {}),
              subject: input.subject,
              textContent: input.text,
              htmlContent: input.html,
              tags: [input.category],
            }),
          },
          timeoutMs
        );
        lastStatusCode = res.status;
        lastContentType = (res.headers.get("content-type") || "").split(";")[0]?.trim() || "unknown";
        const ok = res.ok;
        logFn({
          event: "hhxr_email_dispatch",
          timestamp: new Date(nowMs()).toISOString(),
          provider: "brevo",
          category: input.category,
          ok,
          statusCode: res.status,
          latencyMs: Math.max(0, nowMs() - startMs),
          fallbackDepth,
        });
        if (ok) {
          return {
            ok: true,
            provider: "brevo",
            senderSlotId: "brevo",
            remainingQuota: null,
            statusCode: res.status,
            fallbackDepth,
            attemptedProviders,
          };
        }
        lastReasonCode = classifyHttpFailure(res.status);
      } catch {
        lastStatusCode = 0;
        lastReasonCode = "MAILER_UNREACHABLE";
        logFn({
          event: "hhxr_email_dispatch",
          timestamp: new Date(nowMs()).toISOString(),
          provider: "brevo",
          category: input.category,
          ok: false,
          statusCode: 0,
          latencyMs: Math.max(0, nowMs() - startMs),
          fallbackDepth,
        });
      }
      continue;
    }

    if (provider === "apps-script") {
      // Legacy Apps Script pool does not carry binary attachments cleanly.
      if (input.attachments && input.attachments.length > 0) continue;
      const genericEnabled =
        (env.APPS_SCRIPT_GENERIC_EMAIL_ENABLED || "").trim().toLowerCase() === "true";
      if (!input.otpPayload && !genericEnabled) continue;
      attemptedProviders.push("apps-script");
      const fallbackDepth = attemptedProviders.length - 1;

      if (input.otpPayload) {
        const poolRes = await dispatchOtpEmail(input.otpPayload, {
          ...deps?.appsScriptDeps,
          fetchFn: deps?.appsScriptDeps?.fetchFn ?? fetchFn,
          timeoutMs: deps?.appsScriptDeps?.timeoutMs ?? timeoutMs,
          nowMs,
        });

        const ok = poolRes.ok;
        const statusCode = ok ? 200 : poolRes.lastHttpStatus ?? 0;
        lastStatusCode = statusCode;
        if (!ok) {
          lastReasonCode = poolRes.reasonCode;
          lastContentType = poolRes.lastContentType;
        }
        logFn({
          event: "hhxr_email_dispatch",
          timestamp: new Date(nowMs()).toISOString(),
          provider: "apps-script",
          category: input.category,
          ok,
          statusCode,
          latencyMs: Math.max(0, nowMs() - startMs),
          fallbackDepth,
        });
        if (ok) {
          return {
            ok: true,
            provider: "apps-script",
            senderSlotId: poolRes.senderSlotId,
            remainingQuota: poolRes.remainingQuota,
            statusCode: 200,
            fallbackDepth,
            attemptedProviders,
          };
        }
      } else {
        // Generic digest mode gated behind APPS_SCRIPT_GENERIC_EMAIL_ENABLED=true
        const genericUrl = (env.APPS_SCRIPT_GENERIC_EMAIL_URL || "").trim();
        if (!genericUrl) {
          logFn({
            event: "hhxr_email_dispatch",
            timestamp: new Date(nowMs()).toISOString(),
            provider: "apps-script",
            category: input.category,
            ok: false,
            statusCode: 0,
            latencyMs: Math.max(0, nowMs() - startMs),
            fallbackDepth,
          });
          lastReasonCode = "MAILER_NOT_CONFIGURED";
          continue;
        }
        try {
          const res = await fetchWithTimeout(
            fetchFn,
            genericUrl,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                kind: input.category,
                toEmail: input.toEmail,
                cc: input.cc ?? [],
                subject: input.subject,
                text: input.text,
                html: input.html,
              }),
            },
            timeoutMs
          );
          const ok = res.ok;
          lastStatusCode = res.status;
          logFn({
            event: "hhxr_email_dispatch",
            timestamp: new Date(nowMs()).toISOString(),
            provider: "apps-script",
            category: input.category,
            ok,
            statusCode: res.status,
            latencyMs: Math.max(0, nowMs() - startMs),
            fallbackDepth,
          });
          if (ok) {
            return {
              ok: true,
              provider: "apps-script",
              senderSlotId: "apps-script-generic",
              remainingQuota: null,
              statusCode: res.status,
              fallbackDepth,
              attemptedProviders,
            };
          }
          lastReasonCode = classifyHttpFailure(res.status);
        } catch {
          lastStatusCode = 0;
          lastReasonCode = "MAILER_UNREACHABLE";
          logFn({
            event: "hhxr_email_dispatch",
            timestamp: new Date(nowMs()).toISOString(),
            provider: "apps-script",
            category: input.category,
            ok: false,
            statusCode: 0,
            latencyMs: Math.max(0, nowMs() - startMs),
            fallbackDepth,
          });
        }
      }
    }
  }

  return {
    ok: false,
    statusCode: lastStatusCode || undefined,
    fallbackDepth: Math.max(0, attemptedProviders.length - 1),
    attemptedProviders,
    reasonCode: lastReasonCode,
    lastContentType,
    message:
      attemptedProviders.length === 0
        ? "No email provider configured."
        : "Unable to dispatch email across configured providers.",
  };
}

/**
 * Convenience wrapper for Web `/login` OTPs and WhatsApp `START` OTPs.
 */
export async function sendOtpViaTransactionalMailer(
  payload: CanonicalOtpMailPayload,
  deps?: TransactionalMailerDeps
): Promise<TransactionalEmailResult> {
  const { subject, text, html } = buildOtpEmailContent(payload);
  return sendTransactionalEmail(
    {
      toEmail: payload.toEmail,
      subject,
      text,
      html,
      category: "otp",
      otpPayload: payload,
    },
    deps
  );
}
