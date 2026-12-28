import { NextRequest, NextResponse } from "next/server";
import type { AuthErrorCode, AuthErrorResponse } from "./types.ts";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
} as const;

export function getClientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]?.trim() || "unknown";
  return req.headers.get("x-real-ip")?.trim() || "local";
}

/**
 * Enforces same-origin requests on unauthenticated /api/auth/* POST endpoints.
 * Allows requests with no Origin/Referer only when running non-production tests/curl locally.
 */
export function assertSameOrigin(req: NextRequest): boolean {
  const originHeader = req.headers.get("origin");
  const refererHeader = req.headers.get("referer");
  const candidate = originHeader || refererHeader;

  if (!candidate) {
    return process.env.NODE_ENV !== "production";
  }

  let candidateHost = "";
  try {
    candidateHost = new URL(candidate).host.toLowerCase();
  } catch {
    return false;
  }

  const reqHost = (
    req.headers.get("x-forwarded-host") ||
    req.headers.get("host") ||
    req.nextUrl.host ||
    ""
  )
    .split(",")[0]
    .trim()
    .toLowerCase();

  if (reqHost && candidateHost === reqHost) {
    return true;
  }

  const nextAuthUrl = process.env.NEXTAUTH_URL?.trim();
  if (nextAuthUrl) {
    try {
      if (new URL(nextAuthUrl).host.toLowerCase() === candidateHost) {
        return true;
      }
    } catch {
      // ignore malformed NEXTAUTH_URL
    }
  }

  return false;
}

export function jsonAuthOk<T>(payload: T, status = 200): NextResponse {
  return NextResponse.json(payload, {
    status,
    headers: NO_STORE_HEADERS,
  });
}

export function jsonAuthError(
  errorCode: AuthErrorCode,
  message: string,
  status: number,
  retryAfterSec?: number
): NextResponse {
  const body: AuthErrorResponse = {
    ok: false,
    errorCode,
    message,
    ...(typeof retryAfterSec === "number" ? { retryAfterSec } : {}),
  };
  const headers: Record<string, string> = { ...NO_STORE_HEADERS };
  if (typeof retryAfterSec === "number" && retryAfterSec > 0) {
    headers["Retry-After"] = String(Math.ceil(retryAfterSec));
  }
  return NextResponse.json(body, { status, headers });
}
