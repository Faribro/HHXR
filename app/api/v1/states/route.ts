import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { evaluateAuthorizedScope } from "@/lib/auth/authorization";
import { getPmSummary } from "@/lib/sheetsEngine";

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
    const year = Number.isFinite(yearParam) && yearParam >= 2020 && yearParam <= 2035
      ? yearParam
      : 2026;
    const payload = await getPmSummary(year);
    const filteredStates = (payload.states || []).filter((s) =>
      evaluateAuthorizedScope(session, { state: s.code }).ok
    );
    return NextResponse.json(
      { ...payload, states: filteredStates },
      {
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load states summary" },
      { status: 500 }
    );
  }
}
