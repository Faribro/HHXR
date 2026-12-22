import { NextRequest, NextResponse } from "next/server";
import { getVertexCalendar } from "@/lib/sheetsEngine";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ stateCode: string }> }
) {
  try {
    const { stateCode } = await context.params;
    const month = req.nextUrl.searchParams.get("month") || "2026-02";
    if (!/^\d{4}-\d{2}$/.test(month)) {
      return NextResponse.json({ error: "Invalid month format (expected YYYY-MM)" }, { status: 400 });
    }

    const payload = await getVertexCalendar(stateCode, month);
    if (!payload) {
      return NextResponse.json({ error: `State '${stateCode}' not found` }, { status: 404 });
    }
    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "private, max-age=30, stale-while-revalidate=120",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load calendar" },
      { status: 500 }
    );
  }
}
