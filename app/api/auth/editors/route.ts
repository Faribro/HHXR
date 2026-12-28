import { NextRequest } from "next/server";
import { z } from "zod";
import { sha256Hex } from "@/lib/auth/crypto";
import {
  assertSameOrigin,
  getClientIp,
  jsonAuthError,
  jsonAuthOk,
} from "@/lib/auth/httpGuards";
import {
  AclResolverError,
  resolveEditorAcls,
  toEditorDropdownOptions,
} from "@/lib/auth/sheetAclResolver";
import { getAuthStore } from "@/lib/auth/store";
import { normalizeDesignation, type EditorsResponse } from "@/lib/auth/types";

const requestSchema = z.object({
  designation: z.string().trim().min(1).max(16),
  state: z.string().trim().max(16).nullable().optional(),
});

export async function POST(req: NextRequest) {
  if (!assertSameOrigin(req)) {
    return jsonAuthError("FORBIDDEN_ORIGIN", "Cross-origin requests are not allowed.", 403);
  }

  const store = getAuthStore();
  const ipHash = sha256Hex(getClientIp(req));
  const rate = await store.checkAndIncrementRateLimit(`editors:${ipHash}`, 20, 60_000);
  if (!rate.allowed) {
    return jsonAuthError(
      "RATE_LIMITED",
      "Too many editor lookup requests. Please wait a moment.",
      429,
      rate.retryAfterSec
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonAuthError("INVALID_INPUT", "Invalid JSON payload.", 400);
  }

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return jsonAuthError("INVALID_INPUT", "Designation is required.", 400);
  }

  const designation = normalizeDesignation(parsed.data.designation);
  if (!designation) {
    return jsonAuthError("INVALID_INPUT", "Designation must be PM, SPM, or M&E.", 400);
  }

  const rawState = (parsed.data.state || "").trim().toUpperCase();
  const state = designation === "PM" ? null : rawState;
  if (designation !== "PM" && (!state || state === "ALL")) {
    return jsonAuthError("INVALID_INPUT", "State code is required for SPM and M&E.", 400);
  }

  try {
    const aclResult = await resolveEditorAcls(designation, state);
    const response: EditorsResponse = {
      ok: true,
      designation: aclResult.designation,
      state: aclResult.state,
      editors: toEditorDropdownOptions(aclResult.acls),
      sheetLabels: aclResult.sheetLabels,
      cachedAtMs: aclResult.cachedAtMs,
    };
    return jsonAuthOk(response, 200);
  } catch (err) {
    if (err instanceof AclResolverError) {
      console.warn(
        `[HHXR_AUTH_EDITORS] ${err.errorCode} (${err.httpStatus}): ${err.message}`
      );
      return jsonAuthError(
        "ACL_UNAVAILABLE",
        `${err.message} (${err.errorCode})`,
        err.httpStatus
      );
    }
    const msg = err instanceof Error ? err.message : "ACL unavailable";
    console.warn("[HHXR_AUTH_EDITORS] ACL resolution failed:", msg);
    return jsonAuthError(
      "ACL_UNAVAILABLE",
      "Unable to verify authorized editors from Google Sheets right now.",
      503
    );
  }
}
