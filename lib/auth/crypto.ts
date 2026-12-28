import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import type { Designation } from "./types.ts";

export const OTP_TTL_MS = 300_000; // 5 minutes
export const SELECTOR_TTL_MS = 300_000; // 5 minutes
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_SEC = 45;

const DEV_FALLBACK_SECRET = "dev-only-hhxr-auth-secret-change-in-production";

const gCrypto = globalThis as unknown as { __HHXR_DEV_AUTH_SECRET__?: string };
if (!gCrypto.__HHXR_DEV_AUTH_SECRET__) {
  gCrypto.__HHXR_DEV_AUTH_SECRET__ = DEV_FALLBACK_SECRET;
}

function getEnvSecret(primaryVar: string, fallbackVar?: string): string {
  const primary = process.env[primaryVar]?.trim();
  if (primary) return primary;
  if (fallbackVar) {
    const fb = process.env[fallbackVar]?.trim();
    if (fb) return fb;
  }
  const nextAuth = process.env.NEXTAUTH_SECRET?.trim() || process.env.AUTH_SECRET?.trim();
  if (nextAuth) return nextAuth;
  if (process.env.NODE_ENV === "production") {
    throw new Error(`Missing required security secret: ${primaryVar}`);
  }
  // Shared deterministic dev-only secret across Next.js route bundles / workers
  return gCrypto.__HHXR_DEV_AUTH_SECRET__!;
}

export function getOtpPepper(): string {
  return getEnvSecret("AUTH_OTP_PEPPER");
}

export function getSelectorSecret(): string {
  return getEnvSecret("AUTH_SELECTOR_SECRET", "AUTH_OTP_PEPPER");
}

/** Cryptographically secure 6-digit numeric OTP. */
export function generateOtpCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

/** 16-byte random hex salt or nonce. */
export function generateHexToken(bytes = 16): string {
  return randomBytes(bytes).toString("hex");
}

/** SHA-256 hex digest (for non-secret keys, rate-limit indexes, fingerprints). */
export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** HMAC-SHA256 hex signature. */
export function hmacSha256Hex(secret: string, message: string): string {
  return createHmac("sha256", secret).update(message, "utf8").digest("hex");
}

/** Constant-time string comparison for fixed-length hex digests / signatures. */
export function safeEqualHex(a: string, b: string): boolean {
  const cleanA = a.trim().toLowerCase();
  const cleanB = b.trim().toLowerCase();
  if (!/^[a-f0-9]+$/.test(cleanA) || !/^[a-f0-9]+$/.test(cleanB)) {
    return false;
  }
  if (cleanA.length !== cleanB.length) return false;
  return timingSafeEqual(Buffer.from(cleanA, "hex"), Buffer.from(cleanB, "hex"));
}

/** Salted + peppered HMAC-SHA256 OTP hash. Never store plaintext OTP. */
export function hashOtp(
  challengeId: string,
  otpSalt: string,
  otp: string,
  pepper = getOtpPepper()
): string {
  return hmacSha256Hex(pepper, `${challengeId}:${otpSalt}:${otp.trim()}`);
}

export function verifyOtpHash(
  challengeId: string,
  otpSalt: string,
  submittedOtp: string,
  expectedHash: string,
  pepper = getOtpPepper()
): boolean {
  if (!/^\d{6}$/.test(submittedOtp.trim())) return false;
  const actual = hashOtp(challengeId, otpSalt, submittedOtp, pepper);
  return safeEqualHex(actual, expectedHash);
}

/**
 * Masks an email address to prevent PII scraping on unauthenticated endpoints.
 * Example: "rahul.k@allianceindia.org" -> "r***k@allianceindia.org"
 */
export function maskEmail(email: string): string {
  const normalized = email.trim().toLowerCase();
  const atIdx = normalized.indexOf("@");
  if (atIdx <= 0) return "***";
  const local = normalized.slice(0, atIdx);
  const domain = normalized.slice(atIdx + 1);
  if (local.length <= 2) {
    return `${local[0]}***@${domain}`;
  }
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}

export function formatDisplayEmail(email: string): string {
  // Pass 36D: Show unmasked authorized emails by default; mask only when explicitly enabled.
  if (process.env.AUTH_MASK_EDITOR_EMAILS === "true") {
    return maskEmail(email);
  }
  return email.trim().toLowerCase();
}

export interface SelectorTokenClaims {
  email: string;
  designation: Designation;
  state: string | null;
  exp: number;
}

/** Signs an opaque, URL-safe HMAC token binding email + designation + state + exp. */
export function signSelectorToken(
  claims: Omit<SelectorTokenClaims, "exp">,
  options?: { ttlMs?: number; secret?: string; nowMs?: number }
): string {
  const nowMs = options?.nowMs ?? Date.now();
  const ttlMs = options?.ttlMs ?? SELECTOR_TTL_MS;
  const secret = options?.secret ?? getSelectorSecret();
  const payload: SelectorTokenClaims = {
    email: claims.email.trim().toLowerCase(),
    designation: claims.designation,
    state: claims.state ? claims.state.trim().toUpperCase() : null,
    exp: nowMs + ttlMs,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const sig = hmacSha256Hex(secret, encodedPayload);
  return `${encodedPayload}.${sig}`;
}

export function verifySelectorToken(
  token: string,
  options?: { secret?: string; nowMs?: number }
):
  | { ok: true; claims: SelectorTokenClaims }
  | { ok: false; reason: "MALFORMED" | "INVALID_SIGNATURE" | "EXPIRED" } {
  const parts = String(token || "").trim().split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, reason: "MALFORMED" };
  }
  const [encodedPayload, providedSig] = parts;
  const secret = options?.secret ?? getSelectorSecret();
  const expectedSig = hmacSha256Hex(secret, encodedPayload);
  if (!safeEqualHex(providedSig, expectedSig)) {
    return { ok: false, reason: "INVALID_SIGNATURE" };
  }
  try {
    const raw = Buffer.from(encodedPayload, "base64url").toString("utf8");
    const parsed = JSON.parse(raw) as Partial<SelectorTokenClaims>;
    if (
      typeof parsed.email !== "string" ||
      !parsed.email.includes("@") ||
      (parsed.designation !== "PM" &&
        parsed.designation !== "SPM" &&
        parsed.designation !== "M&E") ||
      (parsed.state !== null && typeof parsed.state !== "string") ||
      typeof parsed.exp !== "number"
    ) {
      return { ok: false, reason: "MALFORMED" };
    }
    const nowMs = options?.nowMs ?? Date.now();
    // Allow 5s clock-skew tolerance on exp boundary
    if (nowMs > parsed.exp + 5_000) {
      return { ok: false, reason: "EXPIRED" };
    }
    return {
      ok: true,
      claims: {
        email: parsed.email.trim().toLowerCase(),
        designation: parsed.designation,
        state: parsed.state ? parsed.state.trim().toUpperCase() : null,
        exp: parsed.exp,
      },
    };
  } catch {
    return { ok: false, reason: "MALFORMED" };
  }
}

export interface CanonicalOtpMailPayload {
  toEmail: string;
  otp: string;
  designation: Designation;
  stateLabel: string;
  expiresMinutes: number;
}

/**
 * Produces byte-identical canonical JSON matching Apps Script Code.gs key order.
 */
export function canonicalizeOtpMailPayload(p: CanonicalOtpMailPayload): string {
  return JSON.stringify({
    toEmail: p.toEmail,
    otp: p.otp,
    designation: p.designation,
    stateLabel: p.stateLabel,
    expiresMinutes: p.expiresMinutes,
  });
}

export function computeWebhookSignature(
  secret: string,
  version: string,
  requestId: string,
  timestampMs: number,
  nonce: string,
  canonicalPayloadJson: string
): string {
  const signingInput = `${version}.${requestId}.${timestampMs}.${nonce}.${canonicalPayloadJson}`;
  return hmacSha256Hex(secret, signingInput);
}
