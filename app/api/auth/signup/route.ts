import { NextRequest } from "next/server";
import { validateAccessRequestPayload } from "@/lib/auth/accessRequest";
import { generateHexToken, sha256Hex } from "@/lib/auth/crypto";
import {
  assertSameOrigin,
  getClientIp,
  jsonAuthError,
  jsonAuthOk,
} from "@/lib/auth/httpGuards";
import { getAuthStore } from "@/lib/auth/store";
import type { SignupAuditRecord, SignupResponse } from "@/lib/auth/types";

function isAllowlistedForSignup(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  const domain = normalized.split("@")[1] || "";
  if (!domain || !domain.includes(".")) return false;

  const allowEmails = (process.env.AUTH_SIGNUP_ALLOWLIST_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (allowEmails.includes(normalized)) return true;

  const allowDomainsRaw = (process.env.AUTH_SIGNUP_ALLOWED_DOMAINS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase().replace(/^@/, ""))
    .filter(Boolean);

  if (allowDomainsRaw.length > 0) {
    return allowDomainsRaw.includes(domain);
  }

  // When AUTH_SIGNUP_ALLOWED_DOMAINS is unset, allow valid non-SA emails
  // (service accounts are rejected in validateAccessRequestPayload; manual admin approval is required).
  return true;
}

async function forwardAccessRequestAuditWebhook(record: SignupAuditRecord): Promise<void> {
  const webhookUrl = (process.env.APPS_SCRIPT_ACCESS_REQUEST_WEBHOOK_URL || "").trim();
  if (!webhookUrl) return;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event: "HHXR_ACCESS_REQUEST",
        requestId: record.requestId,
        email: record.email,
        fullName: record.fullName,
        role: record.role || record.designation,
        stateCode: record.stateCode || record.state || "ALL",
        requestedSheets: record.requestedSheets || [],
        accessLevel: record.accessLevel || "Editor",
        sheetSummary: record.sheetSummary || "",
        justification: record.justification,
        status: record.status,
        createdAtIso: record.createdAtIso,
      }),
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
  } catch {
    // Best-effort audit forwarding; never auto-grant permissions or fail request recording.
  }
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

  const validated = validateAccessRequestPayload(body);
  if (!validated.ok) {
    return jsonAuthError("INVALID_INPUT", validated.message, 400);
  }

  const {
    fullName,
    email,
    role,
    stateCode,
    requestedSheets,
    accessLevel,
    sheetSummary,
    justification,
  } = validated.data;

  const store = getAuthStore();
  const ipHash = sha256Hex(getClientIp(req));
  const emailHash = sha256Hex(email);

  const ipRate = await store.checkAndIncrementRateLimit(`signup-ip:${ipHash}`, 5, 3_600_000);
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
      "This email domain is not authorized to request HHXR access.",
      403
    );
  }

  const requestId = `req_signup_${generateHexToken(6)}`;
  const record: SignupAuditRecord = {
    requestId,
    email,
    designation: role,
    role,
    state: role === "PM" ? null : stateCode,
    stateCode,
    requestedSheets,
    accessLevel,
    sheetSummary,
    fullName,
    justification,
    status: "PENDING_APPROVAL",
    createdAtIso: new Date().toISOString(),
  };

  await store.saveSignupRequest(record);
  void forwardAccessRequestAuditWebhook(record);

  // Structured non-secret audit log (never mutates Google Sheet ACLs automatically)
  console.info(
    JSON.stringify({
      tag: "HHXR_ACCESS_REQUEST",
      requestId,
      role,
      stateCode,
      requestedSheets,
      accessLevel,
      sheetSummary,
      status: "PENDING_APPROVAL",
    })
  );

  const response: SignupResponse = {
    ok: true,
    requestId,
    status: "PENDING_APPROVAL",
    role,
    stateCode,
    requestedSheets,
    accessLevel,
    sheetSummary,
    message: `Access request recorded (${role} · ${stateCode} · ${sheetSummary} · ${accessLevel}). An administrator must manually grant sheet permission before OTP sign-in is enabled.`,
  };

  return jsonAuthOk(response, 202);
}
