import { NextRequest, NextResponse } from "next/server";
import { getStateMonths } from "@/lib/sheetsEngine";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ stateCode: string }> }
) {
  try {
    const { stateCode } = await context.params;
    const yearParam = Number(req.nextUrl.searchParams.get("year") || "2026");
    const year = Number.isFinite(yearParam) && yearParam >= 2020 && yearParam <= 2035
      ? yearParam
      : 2026;

    const payload = await getStateMonths(stateCode, year);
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
      { error: err instanceof Error ? err.message : "Failed to load state months" },
      { status: 500 }
    );
  }
}
