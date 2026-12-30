import { NextRequest, NextResponse } from "next/server";
import { getEngineCache } from "@/lib/sheetsEngine";
import {
  buildStateReconciliationFromRecords,
  getIstWeekWindow,
  type StateReconciliationSummary,
} from "@/lib/whatsapp/reconciliationEngine";
import { isAuthorizedCronRequest } from "@/lib/whatsapp/reminders";
import {
  dispatchWeeklyComplianceEmails,
  type WeeklyComplianceMode,
} from "@/lib/whatsapp/weeklyCompliance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ACTIVE_STATES = ["GA", "GJ", "JK", "MP", "MH", "MN", "MZ", "UK"] as const;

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
  const rawMode = (sp.get("mode") || "friday-recap").trim().toLowerCase();
  if (rawMode !== "friday-recap" && rawMode !== "monday-gaps") {
    return NextResponse.json(
      { error: "Invalid mode. Use friday-recap or monday-gaps." },
      { status: 400, headers: SEC_HEADERS }
    );
  }
  const mode: WeeklyComplianceMode = rawMode;
  // Default strictly to dryRun=true for safety
  const dryRun = sp.get("dryRun") !== "false";
  const nowMs = Date.now();
  // Friday recaps audit the current Mon-Sun week; Monday audits the just-completed week.
  const weekWindow = getIstWeekWindow(nowMs, mode === "monday-gaps" ? -1 : 0);

  try {
    const cache = await getEngineCache();
    const summaries: StateReconciliationSummary[] = [];

    for (const code of ACTIVE_STATES) {
      const st = cache.states.get(code);
      summaries.push(
        buildStateReconciliationFromRecords(code, st?.records ?? [], {
          weekWindow,
          nowMs,
        })
      );
    }

    const { emailsSent, stateSummaries } = await dispatchWeeklyComplianceEmails(
      summaries,
      { mode, dryRun }
    );

    return NextResponse.json(
      {
        ok: true,
        mode,
        dryRun,
        weekWindow,
        statesAudited: summaries.length,
        statesWithGaps: summaries.filter((s) => s.hasActionableGap).length,
        emailsSent,
        stateSummaries,
      },
      { status: 200, headers: SEC_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { error: "Failed to compile weekly compliance audit" },
      { status: 500, headers: SEC_HEADERS }
    );
  }
}
