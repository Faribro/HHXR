import { NextRequest } from "next/server";
import { z } from "zod";
import { generateHexToken, sha256Hex } from "@/lib/auth/crypto";
import {
  assertSameOrigin,
  getClientIp,
  jsonAuthError,
  jsonAuthOk,
} from "@/lib/auth/httpGuards";
import { getAuthStore } from "@/lib/auth/store";
import { normalizeDesignation, type SignupResponse } from "@/lib/auth/types";

const signupSchema = z.object({
  email: z.string().trim().email().max(160),
  designation: z.string().trim().min(1).max(16),
  state: z.string().trim().max(16).nullable().optional(),
  fullName: z.string().trim().min(2).max(120),
  justification: z.string().trim().max(500).optional(),
});

function isAllowlistedForSignup(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  const domain = normalized.split("@")[1] || "";

  const allowEmails = (process.env.AUTH_SIGNUP_ALLOWLIST_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (allowEmails.includes(normalized)) return true;

  const allowDomainsRaw = (process.env.AUTH_SIGNUP_ALLOWED_DOMAINS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase().replace(/^@/, ""))
    .filter(Boolean);

  // In non-production dev without explicit config, default to allianceindia.org
  const allowDomains =
    allowDomainsRaw.length > 0
      ? allowDomainsRaw
      : process.env.NODE_ENV !== "production"
      ? ["allianceindia.org"]
      : [];

  return allowDomains.includes(domain);
}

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

  const parsed = signupSchema.safeParse(body);
  if (!parsed.success) {
    return jsonAuthError(
      "INVALID_INPUT",
      "Valid full name, email address, and designation are required.",
      400
    );
  }

  const designation = normalizeDesignation(parsed.data.designation);
  if (!designation) {
    return jsonAuthError("INVALID_INPUT", "Designation must be PM, SPM, or M&E.", 400);
  }

  const email = parsed.data.email.trim().toLowerCase();
  const state =
    designation === "PM"
      ? null
      : (parsed.data.state || "").trim().toUpperCase() || null;

  if (designation !== "PM" && (!state || state === "ALL")) {
    return jsonAuthError("INVALID_INPUT", "State code is required for SPM and M&E.", 400);
  }

  const store = getAuthStore();
  const ipHash = sha256Hex(getClientIp(req));
  const emailHash = sha256Hex(email);

  const ipRate = await store.checkAndIncrementRateLimit(`signup-ip:${ipHash}`, 3, 3_600_000);
  if (!ipRate.allowed) {
    return jsonAuthError(
      "RATE_LIMITED",
      "Too many access requests from this network. Try again later.",
      429,
      ipRate.retryAfterSec
    );
  }

  const emailRate = await store.checkAndIncrementRateLimit(
    `signup-email:${emailHash}`,
    3,
    3_600_000
  );
  if (!emailRate.allowed) {
    return jsonAuthError(
      "RATE_LIMITED",
      "Too many access requests for this email. Try again later.",
      429,
      emailRate.retryAfterSec
    );
  }

  if (!isAllowlistedForSignup(email)) {
    return jsonAuthError(
      "SIGNUP_DOMAIN_NOT_ALLOWLISTED",
      "This email domain is not authorized to request HHXR editor access.",
      403
    );
  }

  const requestId = `req_signup_${generateHexToken(6)}`;
  await store.saveSignupRequest({
    requestId,
    email,
    designation,
    state,
    fullName: parsed.data.fullName,
    justification: parsed.data.justification || "",
    status: "PENDING_APPROVAL",
    createdAtIso: new Date().toISOString(),
  });

  const response: SignupResponse = {
    ok: true,
    requestId,
    status: "PENDING_APPROVAL",
    message:
      "Access request recorded. An administrator must grant editor permission on both state sheets before OTP sign-in is enabled.",
  };

  return jsonAuthOk(response, 202);
}
