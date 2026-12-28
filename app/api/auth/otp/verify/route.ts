import { NextRequest } from "next/server";
import { encode } from "next-auth/jwt";
import { z } from "zod";
import { generateHexToken, sha256Hex, verifyOtpHash } from "@/lib/auth/crypto";
import {
  assertSameOrigin,
  getClientIp,
  jsonAuthError,
  jsonAuthOk,
} from "@/lib/auth/httpGuards";
import {
  isExcludedServiceAccountEmail,
  resolveEditorAcls,
} from "@/lib/auth/sheetAclResolver";
import { getAuthStore } from "@/lib/auth/store";
import { toInternalRole, type OtpVerifyResponse } from "@/lib/auth/types";

const verifySchema = z.object({
  challengeId: z.string().trim().min(6).max(128),
  otp: z.string().trim().regex(/^\d{6}$/, "OTP must be 6 digits"),
});

export async function POST(req: NextRequest) {
  if (!assertSameOrigin(req)) {
    return jsonAuthError("FORBIDDEN_ORIGIN", "Cross-origin requests are not allowed.", 403);
  }

  const store = getAuthStore();
  const ipHash = sha256Hex(getClientIp(req));
  const ipRate = await store.checkAndIncrementRateLimit(`otp-verify-ip:${ipHash}`, 30, 300_000);
  if (!ipRate.allowed) {
    return jsonAuthError(
      "RATE_LIMITED",
      "Too many verification attempts. Please wait before trying again.",
      429,
      ipRate.retryAfterSec
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonAuthError("INVALID_INPUT", "Invalid JSON payload.", 400);
  }

  const parsed = verifySchema.safeParse(body);
  if (!parsed.success) {
    return jsonAuthError("INVALID_INPUT", "Valid challenge ID and 6-digit OTP are required.", 400);
  }

  const { challengeId, otp } = parsed.data;

  // Atomic check-and-increment/consume prevents TOCTOU parallel brute-force races
  const result = await store.verifyAndConsumeChallenge(challengeId, (record) =>
    verifyOtpHash(record.challengeId, record.otpSalt, otp, record.otpHash)
  );

  if (result.status === "LOCKED_OUT") {
    return jsonAuthError(
      "OTP_LOCKED_OUT",
      "Maximum attempts reached. Request a new 6-digit code.",
      429
    );
  }

  if (result.status === "INVALID") {
    return jsonAuthError(
      "OTP_INVALID_OR_EXPIRED",
      `Invalid verification code. ${result.attemptsRemaining} ${
        result.attemptsRemaining === 1 ? "attempt" : "attempts"
      } remaining.`,
      401
    );
  }

  if (result.status === "NOT_FOUND_OR_EXPIRED") {
    return jsonAuthError(
      "OTP_INVALID_OR_EXPIRED",
      "Verification code expired or already used. Request a new code.",
      401
    );
  }

  const verifiedRecord = result.record;

  // Re-verify ACL freshness before minting the session cookie
  let freshAcl;
  try {
    const aclResult = await resolveEditorAcls(
      verifiedRecord.designation,
      verifiedRecord.state
    );
    freshAcl = aclResult.acls.find((a) => a.email === verifiedRecord.email);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "ACL unavailable";
    console.warn("[HHXR_OTP_VERIFY] ACL re-check failed:", msg);
    return jsonAuthError(
      "ACL_UNAVAILABLE",
      "Unable to verify current sheet permissions. Please try again.",
      503
    );
  }

  if (
    isExcludedServiceAccountEmail(verifiedRecord.email) ||
    !freshAcl ||
    !freshAcl.reconciled
  ) {
    return jsonAuthError(
      "ACL_NOT_RECONCILED",
      "Account access changed before sign-in completed. Contact your administrator.",
      403
    );
  }

  const internalRole = toInternalRole(verifiedRecord.designation);
  const stateCode = verifiedRecord.state;
  const states = internalRole === "PM" ? ["*"] : stateCode ? [stateCode] : [];
  const roleLabel =
    internalRole === "PM" ? "PROGRAM MANAGER" : `${stateCode} · ${internalRole}`;
  const redirectTo =
    internalRole === "PM" ? "/dashboard/pm" : `/dashboard/${stateCode}`;

  const secret =
    process.env.NEXTAUTH_SECRET ||
    process.env.AUTH_SECRET ||
    (process.env.NODE_ENV === "production"
      ? undefined
      : "dev-only-hhxr-secret-change-in-production");

  if (!secret) {
    return jsonAuthError("ACL_UNAVAILABLE", "Session signing secret is not configured.", 500);
  }

  const maxAgeSec = 60 * 60 * 12; // 12-hour shift
  const expiresAtIso = new Date(Date.now() + maxAgeSec * 1000).toISOString();
  const aclFingerprint = sha256Hex(
    `${verifiedRecord.designation}:${[...freshAcl.allowedSheetIds].sort().join(",")}`
  );

  // Mint exact NextAuth JWT structure (100% backwards-compatible with untouched requirePmSession)
  const tokenPayload = {
    jti: generateHexToken(12),
    id: `otp-${verifiedRecord.emailHash.slice(0, 12)}-${internalRole.toLowerCase()}`,
    name:
      internalRole === "PM"
        ? "National Program Manager (PM)"
        : `${stateCode} (${internalRole})`,
    email: verifiedRecord.email,
    verifiedEmail: verifiedRecord.email,
    role: internalRole,
    states,
    isApproved: true,
    accessScope: internalRole === "PM" ? "PM_CONSOLIDATED" : "STATE_WORKSPACE",
    designationCode: internalRole,
    roleLabel,
    sheetAAccess: freshAcl.sheetAAccess,
    sheetBAccess: freshAcl.sheetBAccess,
    accessTier: freshAcl.accessTier,
    canWriteSheets: freshAcl.canWriteSheets,
    allowedSheetIds: freshAcl.allowedSheetIds,
    aclFingerprint,
  };

  const jwt = await encode({
    token: tokenPayload,
    secret,
    maxAge: maxAgeSec,
  });

  const isHttpsProd =
    process.env.NODE_ENV === "production" &&
    (req.headers.get("x-forwarded-proto") === "https" ||
      (process.env.NEXTAUTH_URL || "").startsWith("https://"));

  const cookieName = isHttpsProd
    ? "__Secure-next-auth.session-token"
    : "next-auth.session-token";

  const responsePayload: OtpVerifyResponse = {
    ok: true,
    session: {
      designation: verifiedRecord.designation,
      state: stateCode,
      verifiedEmail: verifiedRecord.email,
      sheetAAccess: freshAcl.sheetAAccess,
      sheetBAccess: freshAcl.sheetBAccess,
      accessTier: freshAcl.accessTier,
      canWriteSheets: freshAcl.canWriteSheets,
      allowedSheetCount: freshAcl.allowedSheetIds.length,
      expiresAtIso,
    },
    redirectTo,
  };

  const res = jsonAuthOk(responsePayload, 200);
  res.cookies.set(cookieName, jwt, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttpsProd,
    path: "/",
    maxAge: maxAgeSec,
  });

  console.info(
    JSON.stringify({
      event: "hhxr_otp_verified",
      timestamp: new Date().toISOString(),
      designation: verifiedRecord.designation,
      state: stateCode,
      allowedSheetCount: freshAcl.allowedSheetIds.length,
    })
  );

  return res;
}
