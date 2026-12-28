import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { evaluateAuthorizedScope } from "@/lib/auth/authorization";
import { getDailyLinelist } from "@/lib/sheetsEngine";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ stateCode: string }> }
) {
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
    const date = req.nextUrl.searchParams.get("date") || "";
    const month = req.nextUrl.searchParams.get("month") || date.slice(0, 7) || "2026-02";

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json(
        { error: "Invalid date format (expected YYYY-MM-DD)" },
        { status: 400 }
      );
    }

    const payload = await getDailyLinelist(stateCode, month, date);
    if (!payload) {
      return NextResponse.json({ error: `State '${stateCode}' not found` }, { status: 404 });
    }
    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "private, max-age=15, stale-while-revalidate=60",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load linelist" },
      { status: 500 }
    );
  }
}
