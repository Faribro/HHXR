import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { evaluateAuthorizedScope } from "@/lib/auth/authorization";
import { getEngineDiagnostics, getVertexCalendar } from "@/lib/sheetsEngine";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ stateCode: string }> }
) {
  const t0 = performance.now();
  try {
    const { stateCode } = await context.params;
    const session = await getServerSession(authOptions);
    const authCheck = evaluateAuthorizedScope(session, { state: stateCode });
    if (!authCheck.ok) {
      return NextResponse.json(
        { error: authCheck.message, code: authCheck.code },
        { status: authCheck.status }
      );
    }
    const month = req.nextUrl.searchParams.get("month") || "2026-02";
    if (!/^\d{4}-\d{2}$/.test(month)) {
      return NextResponse.json({ error: "Invalid month format (expected YYYY-MM)" }, { status: 400 });
    }

    const payload = await getVertexCalendar(stateCode, month);
    if (!payload) {
      return NextResponse.json({ error: `State '${stateCode}' not found` }, { status: 404 });
    }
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
      { error: err instanceof Error ? err.message : "Failed to load calendar" },
      { status: 500 }
    );
  }
}
