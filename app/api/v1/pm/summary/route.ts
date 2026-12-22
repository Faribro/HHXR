import { NextRequest, NextResponse } from "next/server";
import { getPmSummary } from "@/lib/sheetsEngine";

export async function GET(req: NextRequest) {
  try {
    const yearParam = Number(req.nextUrl.searchParams.get("year") || "2026");
    const year =
      Number.isFinite(yearParam) && yearParam >= 2020 && yearParam <= 2035
        ? yearParam
        : 2026;
    const payload = await getPmSummary(year);
    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "private, max-age=30, stale-while-revalidate=120",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load PM summary" },
      { status: 500 }
    );
  }
}
