import { NextRequest } from "next/server";
import { z } from "zod";
import {
  generateHexToken,
  generateOtpCode,
  hashOtp,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_SEC,
  OTP_TTL_MS,
  sha256Hex,
  verifySelectorToken,
} from "@/lib/auth/crypto";
import {
  assertSameOrigin,
  getClientIp,
  jsonAuthError,
  jsonAuthOk,
} from "@/lib/auth/httpGuards";
import { dispatchOtpEmail } from "@/lib/auth/otpMailerPool";
import {
  isExcludedServiceAccountEmail,
  resolveEditorAcls,
} from "@/lib/auth/sheetAclResolver";
import { getAuthStore } from "@/lib/auth/store";
import type { OtpSendResponse } from "@/lib/auth/types";

const sendSchema = z.object({
  selectorToken: z.string().trim().min(10).max(2048),
});

export async function POST(req: NextRequest) {
  if (!assertSameOrigin(req)) {
    return jsonAuthError("FORBIDDEN_ORIGIN", "Cross-origin requests are not allowed.", 403);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonAuthError("INVALID_INPUT", "Invalid JSON payload.", 400);
  }

  const parsed = sendSchema.safeParse(body);
  if (!parsed.success) {
    return jsonAuthError("INVALID_INPUT", "Valid editor selection token is required.", 400);
  }

  const tokenCheck = verifySelectorToken(parsed.data.selectorToken);
  if (!tokenCheck.ok) {
    if (tokenCheck.reason === "EXPIRED") {
      return jsonAuthError(
        "SELECTOR_EXPIRED",
        "Your editor selection has expired. Refreshing authorized emails…",
        401
      );
    }
    return jsonAuthError(
      "SELECTOR_INVALID_SIGNATURE",
      "Your editor selection token is invalid. Please re-select your email.",
      401
    );
  }

  const { email, designation, state } = tokenCheck.claims;
  if (isExcludedServiceAccountEmail(email)) {
    return jsonAuthError(
      "ACL_NOT_RECONCILED",
      "Service accounts are not permitted to request OTP sign-in.",
      403
    );
  }
  const store = getAuthStore();
  const ipHash = sha256Hex(getClientIp(req));
  const emailHash = sha256Hex(email);

  // Per-IP OTP send rate limit (10/10min)
  const ipRate = await store.checkAndIncrementRateLimit(`otp-send-ip:${ipHash}`, 10, 600_000);
  if (!ipRate.allowed) {
    return jsonAuthError(
      "RATE_LIMITED",
      "Too many verification code requests from this network. Please wait.",
      429,
      ipRate.retryAfterSec
    );
  }

  // Per-email resend cooldown (45s) — only consume after checking active challenge window
  const recentEmailRate = await store.checkAndIncrementRateLimit(
    `otp-send-email:${emailHash}`,
    1,
    OTP_RESEND_COOLDOWN_SEC * 1000
  );
  if (!recentEmailRate.allowed) {
    return jsonAuthError(
      "RATE_LIMITED",
      `Please wait ${recentEmailRate.retryAfterSec}s before requesting another code.`,
      429,
      recentEmailRate.retryAfterSec
    );
  }

  // Re-verify live/cached ACL coincidence (fail-closed)
  let matchedAcl;
  try {
    const aclResult = await resolveEditorAcls(designation, state);
    matchedAcl = aclResult.acls.find((a) => a.email === email);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "ACL unavailable";
    console.warn("[HHXR_OTP_SEND] ACL check failed:", msg);
    return jsonAuthError(
      "ACL_UNAVAILABLE",
      "Unable to verify sheet editor permissions right now.",
      503
    );
  }

  if (!matchedAcl || !matchedAcl.reconciled) {
    return jsonAuthError(
      "ACL_NOT_RECONCILED",
      "This email does not currently hold reconciled editor access across the required sheets.",
      403
    );
  }

  const challengeId = `otp_${generateHexToken(12)}`;
  const otpSalt = generateHexToken(16);
  const otp = generateOtpCode();
  const otpHash = hashOtp(challengeId, otpSalt, otp);
  const nowMs = Date.now();

  const stateLabel =
    designation === "PM" ? "National PM Scope (ALL)" : `${state || ""}`;

  const dispatch = await dispatchOtpEmail({
    toEmail: email,
    otp,
    designation,
    stateLabel,
    expiresMinutes: 5,
  });

  if (!dispatch.ok) {
    console.warn(
      `[HHXR_OTP_SEND] Dispatch failed (${dispatch.reasonCode}) status=${dispatch.lastHttpStatus ?? "none"} ct=${dispatch.lastContentType ?? "none"} slots=${dispatch.attemptedSlots.join(",")}`
    );
    const messages: Record<typeof dispatch.reasonCode, string> = {
      MAILER_NOT_CONFIGURED: "OTP mailer not configured.",
      MAILER_AUTH_REQUIRED: "Apps Script needs OAuth consent / Anyone access.",
      MAILER_SIGNATURE_MISMATCH: "Mailer secret mismatch (check HHXR_HMAC_SECRET).",
      MAILER_QUOTA: "Daily OTP mail quota reached. Try later.",
      MAILER_UNREACHABLE: "OTP mailer unreachable. Please retry.",
    };
    return jsonAuthError(
      dispatch.reasonCode,
      messages[dispatch.reasonCode],
      503
    );
  }

  await store.putChallenge({
    challengeId,
    email,
    emailHash,
    designation,
    state,
    allowedSheetIds: matchedAcl.allowedSheetIds,
    otpSalt,
    otpHash,
    attempts: 0,
    maxAttempts: OTP_MAX_ATTEMPTS,
    createdAtMs: nowMs,
    expiresAtMs: nowMs + OTP_TTL_MS,
    consumedAtMs: null,
    requesterIpHash: ipHash,
  });

  const response: OtpSendResponse = {
    ok: true,
    challengeId,
    maskedEmail: matchedAcl.email,
    expiresInSec: Math.round(OTP_TTL_MS / 1000),
    resendAfterSec: OTP_RESEND_COOLDOWN_SEC,
    senderSlotId: dispatch.senderSlotId,
  };

  return jsonAuthOk(response, 200);
}
