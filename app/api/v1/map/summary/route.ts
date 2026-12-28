import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { evaluateAuthorizedScope } from "@/lib/auth/authorization";
import { getPmSummary } from "@/lib/sheetsEngine";
import { filterMapStatesForSession } from "@/lib/stateMapModel";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  const authCheck = evaluateAuthorizedScope(session);
  if (!authCheck.ok) {
    return NextResponse.json(
      { error: authCheck.message, code: authCheck.code },
      { status: authCheck.status, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  try {
    const yearParam = Number(req.nextUrl.searchParams.get("year") || "2026");
    const year =
      Number.isFinite(yearParam) && yearParam >= 2020 && yearParam <= 2035
        ? yearParam
        : 2026;
    const summary = await getPmSummary(year);
    const rows = (summary.states || []).map((s) => ({
      stateCode: s.code,
      stateName: s.name,
      screened: s.kpis.screened,
      pendingFollowUp: s.kpis.pendingFollowUp,
      diagnosedTotal: s.kpis.diagnosedTotal,
    }));

    const nodes = filterMapStatesForSession(rows, session);
    return NextResponse.json(
      {
        ok: true,
        year,
        role: session?.user?.role || null,
        nodes,
      },
      {
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load map summary" },
      { status: 500 }
    );
  }
}
