import {
  canonicalizeOtpMailPayload,
  computeWebhookSignature,
  generateHexToken,
  type CanonicalOtpMailPayload,
} from "./crypto.ts";

export interface OtpMailerEndpoint {
  slotId: string;
  url: string;
  secret: string;
}

export interface OtpDispatchResult {
  ok: true;
  senderSlotId: string;
  remainingQuota: number | null;
}

export interface OtpDispatchError {
  ok: false;
  errorCode: "NO_ENDPOINTS" | "ALL_ENDPOINTS_FAILED";
  message: string;
  attemptedSlots: string[];
}

export interface MailerPoolDeps {
  fetchFn?: typeof fetch;
  endpoints?: OtpMailerEndpoint[];
  timeoutMs?: number;
  circuitOpenMs?: number;
  nowMs?: () => number;
  devDryRun?: boolean;
}

const DEFAULT_TIMEOUT_MS = 8_000;
const DEFAULT_CIRCUIT_OPEN_MS = 60_000;

const g = globalThis as unknown as {
  __HHXR_MAILER_CIRCUIT__?: Map<string, number>;
};
if (!g.__HHXR_MAILER_CIRCUIT__) {
  g.__HHXR_MAILER_CIRCUIT__ = new Map();
}

export function parseMailerEndpoints(
  raw = process.env.APPS_SCRIPT_OTP_ENDPOINTS_JSON
): OtpMailerEndpoint[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (e): e is OtpMailerEndpoint =>
          Boolean(
            e &&
              typeof e === "object" &&
              typeof (e as OtpMailerEndpoint).slotId === "string" &&
              typeof (e as OtpMailerEndpoint).url === "string" &&
              typeof (e as OtpMailerEndpoint).secret === "string" &&
              (e as OtpMailerEndpoint).url.trim().startsWith("https://") &&
              (e as OtpMailerEndpoint).secret.trim().length > 0
          )
      )
      .map((e) => ({
        slotId: e.slotId.trim(),
        url: e.url.trim(),
        secret: e.secret.trim(),
      }));
  } catch {
    return [];
  }
}

export function resetMailerCircuitBreakers(): void {
  g.__HHXR_MAILER_CIRCUIT__?.clear();
}

function isSlotCircuitOpen(slotId: string, now: number): boolean {
  const openUntil = g.__HHXR_MAILER_CIRCUIT__?.get(slotId) ?? 0;
  return now < openUntil;
}

function tripSlotCircuit(slotId: string, now: number, openMs: number): void {
  g.__HHXR_MAILER_CIRCUIT__?.set(slotId, now + openMs);
}

/**
 * Dispatches an OTP via Apps Script Web App pool using body-signed HMAC-SHA256 JSON.
 * Intentionally sends NO Authorization / X-Signature headers because Google Apps Script
 * `doPost(e)` strips all incoming HTTP headers.
 */
export async function dispatchOtpEmail(
  payload: CanonicalOtpMailPayload,
  deps?: MailerPoolDeps
): Promise<OtpDispatchResult | OtpDispatchError> {
  const isDevDryRun =
    deps?.devDryRun ??
    (process.env.NODE_ENV !== "production" &&
      process.env.AUTH_OTP_DEV_DRY_RUN === "true");

  if (isDevDryRun) {
    // NEVER log or return the OTP plaintext.
    return {
      ok: true,
      senderSlotId: "dev-local-sink",
      remainingQuota: 999,
    };
  }

  const endpoints = deps?.endpoints ?? parseMailerEndpoints();
  if (endpoints.length === 0) {
    return {
      ok: false,
      errorCode: "NO_ENDPOINTS",
      message: "OTP delivery service is not configured.",
      attemptedSlots: [],
    };
  }

  const fetchFn = deps?.fetchFn ?? fetch;
  const timeoutMs = deps?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const circuitOpenMs = deps?.circuitOpenMs ?? DEFAULT_CIRCUIT_OPEN_MS;
  const nowMs = deps?.nowMs ?? (() => Date.now());
  const now = nowMs();
  const attemptedSlots: string[] = [];

  for (const endpoint of endpoints) {
    if (isSlotCircuitOpen(endpoint.slotId, now)) {
      continue;
    }

    attemptedSlots.push(endpoint.slotId);
    const version = "1";
    const requestId = `req_${generateHexToken(8)}`;
    const timestampMs = nowMs();
    const nonce = generateHexToken(16);
    const canonicalPayloadJson = canonicalizeOtpMailPayload(payload);
    const signature = computeWebhookSignature(
      endpoint.secret,
      version,
      requestId,
      timestampMs,
      nonce,
      canonicalPayloadJson
    );

    const bodyJson = JSON.stringify({
      version,
      requestId,
      timestampMs,
      nonce,
      payload: {
        toEmail: payload.toEmail,
        otp: payload.otp,
        designation: payload.designation,
        stateLabel: payload.stateLabel,
        expiresMinutes: payload.expiresMinutes,
      },
      signature,
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetchFn(endpoint.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: bodyJson,
        signal: controller.signal,
        cache: "no-store",
      });

      const contentType = (res.headers.get("content-type") || "").toLowerCase();
      if (!contentType.includes("application/json")) {
        // Reject Google Sign-In HTML 302 traps
        tripSlotCircuit(endpoint.slotId, nowMs(), circuitOpenMs);
        continue;
      }

      if (res.status === 429 || res.status >= 500) {
        tripSlotCircuit(endpoint.slotId, nowMs(), circuitOpenMs);
        continue;
      }

      const data = (await res.json()) as {
        ok?: boolean;
        senderSlotId?: string;
        remainingQuota?: number;
        errorCode?: string;
        retryable?: boolean;
      };

      if (res.ok && data?.ok === true) {
        return {
          ok: true,
          senderSlotId: data.senderSlotId || endpoint.slotId,
          remainingQuota:
            typeof data.remainingQuota === "number" ? data.remainingQuota : null,
        };
      }

      if (
        data?.errorCode === "QUOTA_EXHAUSTED" ||
        data?.errorCode === "MAIL_SEND_FAILED" ||
        data?.retryable === true
      ) {
        tripSlotCircuit(endpoint.slotId, nowMs(), circuitOpenMs);
        continue;
      }

      // Non-retryable signature/skew/replay error: fail over to next slot in case secret rotated
      tripSlotCircuit(endpoint.slotId, nowMs(), Math.min(circuitOpenMs, 15_000));
    } catch {
      tripSlotCircuit(endpoint.slotId, nowMs(), circuitOpenMs);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    errorCode: "ALL_ENDPOINTS_FAILED",
    message: "Unable to dispatch verification code. Please retry shortly.",
    attemptedSlots,
  };
}
