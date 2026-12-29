import { NextResponse } from "next/server";
import { getServerSession, type Session } from "next-auth";
import { authOptions } from "./auth";
import { evaluatePmSession, type PmPolicyResult } from "./pmSessionPolicy";

export type PmSessionResult = PmPolicyResult<Session>;
export { evaluatePmSession };

/**
 * Server-side PM session guard for `/vision` pages and `/api/vision/**` routes.
 * Reads and cryptographically verifies the existing NextAuth JWT session cookie.
 */
export async function requirePmSession(): Promise<PmSessionResult> {
  const session = await getServerSession(authOptions);
  return evaluatePmSession(session);
}

/**
 * Standard JSON error response helper for unauthorized/forbidden API calls.
 */
export function pmGuardResponse(
  result: Extract<PmSessionResult, { ok: false }>
): NextResponse {
  return NextResponse.json(
    { error: result.error },
    {
      status: result.status,
      headers: {
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    }
  );
}
