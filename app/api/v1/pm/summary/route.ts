import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { evaluateAuthorizedScope } from "@/lib/auth/authorization";
import { getEngineDiagnostics, getPmSummary } from "@/lib/sheetsEngine";

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  const authCheck = evaluateAuthorizedScope(session, { requiredRole: "PM" });
  if (!authCheck.ok) {
    return NextResponse.json(
      { error: authCheck.message, code: authCheck.code },
      {
        status: authCheck.status,
        headers: { "Cache-Control": "private, no-store" },
      }
    );
  }

  const t0 = performance.now();
  try {
    const yearParam = Number(req.nextUrl.searchParams.get("year") || "2026");
    const year =
      Number.isFinite(yearParam) && yearParam >= 2020 && yearParam <= 2035
        ? yearParam
        : 2026;
    const payload = await getPmSummary(year);
    const dur = (performance.now() - t0).toFixed(2);
    const src = getEngineDiagnostics().source;
    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "private, max-age=30, stale-while-revalidate=120",
        "Server-Timing": `index;dur=${dur}, source;desc=${src}`,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load PM summary" },
      { status: 500 }
    );
  }
}
