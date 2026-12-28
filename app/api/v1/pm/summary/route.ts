import { NextRequest, NextResponse } from "next/server";
import { getEngineDiagnostics, getPmSummary } from "@/lib/sheetsEngine";

export async function GET(req: NextRequest) {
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
