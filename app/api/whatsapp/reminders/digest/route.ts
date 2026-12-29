import { NextRequest, NextResponse } from "next/server";
import { getEngineCache } from "@/lib/sheetsEngine";
import {
  buildStateReminderDigest,
  isAuthorizedCronRequest,
  WHATSAPP_DEEP_LINK,
  type StateDigestSummary,
} from "@/lib/whatsapp/reminders";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SEC_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
} as const;

export async function POST(req: NextRequest) {
  if (
    !isAuthorizedCronRequest(
      req.headers.get("authorization"),
      process.env.WHATSAPP_REMINDER_CRON_SECRET
    )
  ) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: SEC_HEADERS }
    );
  }

  const sp = req.nextUrl.searchParams;
  // Default strictly to dryRun=true for safety
  const dryRun = sp.get("dryRun") !== "false";
  const stateFilter = sp.get("state")?.trim().toUpperCase() || null;

  try {
    const cache = await getEngineCache();
    const digests: StateDigestSummary[] = [];

    for (const [code, st] of cache.states.entries()) {
      if (stateFilter && code.toUpperCase() !== stateFilter) continue;
      digests.push(buildStateReminderDigest(code, st.records));
    }

    return NextResponse.json(
      {
        ok: true,
        dryRun,
        emailsSent: 0,
        channel: "email_digest_with_wa_deeplink",
        deepLink: WHATSAPP_DEEP_LINK,
        digests,
      },
      { status: 200, headers: SEC_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { error: "Failed to compile reminder digest" },
      { status: 500, headers: SEC_HEADERS }
    );
  }
}
