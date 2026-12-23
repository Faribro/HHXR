import { NextRequest, NextResponse } from "next/server";
import { encode } from "next-auth/jwt";
import { z } from "zod";
import {
  loadAccessCodes,
  resolveSessionRole,
  verifyAccessCodeAgainstRecords,
} from "@/lib/accessCodesService";
import {
  buildRateLimitKey,
  checkUnlockRateLimit,
  recordUnlockFailure,
  resetUnlockRateLimit,
} from "@/lib/unlockRateLimiter";

const unlockBodySchema = z.object({
  stateCode: z.string().trim().min(1).max(16),
  designationCode: z.string().trim().max(24).optional(),
  passcode: z.string().trim().min(1).max(64),
});

function getClientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]?.trim() || "unknown";
  return req.headers.get("x-real-ip")?.trim() || "local";
}

export async function POST(req: NextRequest) {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid request payload." },
      { status: 400 }
    );
  }

  const parsed = unlockBodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "State and access code are required." },
      { status: 400 }
    );
  }

  const { stateCode, designationCode, passcode } = parsed.data;
  const upperState = stateCode.toUpperCase();
  const upperDesig = (designationCode || "").toUpperCase();
  const clientIp = getClientIp(req);
  const limitKey = buildRateLimitKey(clientIp, upperState);

  const preCheck = checkUnlockRateLimit(limitKey);
  if (!preCheck.allowed) {
    console.info(
      JSON.stringify({
        event: "hhxr_unlock_attempt",
        timestamp: new Date().toISOString(),
        stateCode: upperState,
        designationCode: upperDesig || null,
        success: false,
        reason: "RATE_LIMITED",
      })
    );
    return NextResponse.json(
      {
        ok: false,
        error: "Too many failed attempts. Gate temporarily locked.",
        remainingAttempts: 0,
        retryAfterSeconds: preCheck.retryAfterSeconds,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(preCheck.retryAfterSeconds),
        },
      }
    );
  }

  try {
    const loaded = await loadAccessCodes();
    let check = verifyAccessCodeAgainstRecords(loaded.records, upperState, passcode);

    // Retry once with cache bypass if the sheet code was recently rotated
    if (!check.valid && loaded.source === "sheets" && check.reason === "INVALID_CODE") {
      const fresh = await loadAccessCodes({ forceRefresh: true });
      check = verifyAccessCodeAgainstRecords(fresh.records, upperState, passcode);
    }

    if (!check.valid) {
      const failStatus = recordUnlockFailure(limitKey);
      console.info(
        JSON.stringify({
          event: "hhxr_unlock_attempt",
          timestamp: new Date().toISOString(),
          stateCode: upperState,
          designationCode: upperDesig || null,
          success: false,
          reason: check.reason,
        })
      );

      if (!failStatus.allowed) {
        return NextResponse.json(
          {
            ok: false,
            error: "Too many failed attempts. Gate temporarily locked.",
            remainingAttempts: 0,
            retryAfterSeconds: failStatus.retryAfterSeconds,
          },
          {
            status: 429,
            headers: {
              "Retry-After": String(failStatus.retryAfterSeconds),
            },
          }
        );
      }

      return NextResponse.json(
        {
          ok: false,
          error:
            check.reason === "STATE_INACTIVE"
              ? "Access for this state is currently inactive."
              : "Invalid access code.",
          remainingAttempts: failStatus.remainingAttempts,
        },
        { status: 401 }
      );
    }

    resetUnlockRateLimit(limitKey);

    const sessionMeta = resolveSessionRole(check.record, upperDesig);
    const secret =
      process.env.NEXTAUTH_SECRET ||
      process.env.AUTH_SECRET ||
      (process.env.NODE_ENV === "production"
        ? undefined
        : "dev-only-hhxr-secret-change-in-production");

    if (!secret) {
      throw new Error("NEXTAUTH_SECRET is not configured.");
    }

    const tokenPayload = {
      id: `gate-${check.record.stateCode.toLowerCase()}-${(upperDesig || sessionMeta.role).toLowerCase()}`,
      name:
        sessionMeta.role === "PM"
          ? "National Project Manager (PM)"
          : `${check.record.stateName} (${upperDesig || sessionMeta.role})`,
      email: `${(upperDesig || sessionMeta.role).toLowerCase()}.${check.record.stateCode.toLowerCase()}@allianceindia.org`,
      role: sessionMeta.role,
      states: sessionMeta.states,
      isApproved: true,
      accessScope: check.record.accessScope,
      designationCode: upperDesig || sessionMeta.role,
      roleLabel: sessionMeta.roleLabel,
    };

    const jwt = await encode({
      token: tokenPayload,
      secret,
      maxAge: 60 * 60 * 12, // 12-hour operational shift
    });

    const isHttpsProd =
      process.env.NODE_ENV === "production" &&
      (req.headers.get("x-forwarded-proto") === "https" ||
        (process.env.NEXTAUTH_URL || "").startsWith("https://"));

    const cookieName = isHttpsProd
      ? "__Secure-next-auth.session-token"
      : "next-auth.session-token";

    console.info(
      JSON.stringify({
        event: "hhxr_unlock_attempt",
        timestamp: new Date().toISOString(),
        stateCode: upperState,
        designationCode: upperDesig || sessionMeta.role,
        success: true,
        reason: "GRANTED",
      })
    );

    const res = NextResponse.json(
      {
        ok: true,
        stateCode: check.record.stateCode,
        stateName: check.record.stateName,
        accessScope: check.record.accessScope,
        designationCode: upperDesig || sessionMeta.role,
        roleLabel: sessionMeta.roleLabel,
        redirectUrl: sessionMeta.redirectUrl,
      },
      { status: 200 }
    );

    res.cookies.set(cookieName, jwt, {
      httpOnly: true,
      sameSite: "lax",
      secure: isHttpsProd,
      path: "/",
      maxAge: 60 * 60 * 12,
    });

    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[HHXR_UNLOCK] Server error:", msg);
    return NextResponse.json(
      { ok: false, error: "Unable to verify access code right now." },
      { status: 500 }
    );
  }
}
