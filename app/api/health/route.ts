import { NextResponse } from "next/server";
import { getEngineDiagnostics, triggerBackgroundSync } from "@/lib/sheetsEngine";

export const dynamic = "force-dynamic";

export async function GET() {
  const t0 = performance.now();
  const diag = getEngineDiagnostics();
  if (!diag.hasWarmIndex) {
    triggerBackgroundSync(false);
  }
  const dur = (performance.now() - t0).toFixed(2);

  return NextResponse.json(
    {
      status: diag.hasWarmIndex ? "ok" : "warming",
      service: "samadhaan-os-hhxr",
      dataSource: diag.hasWarmIndex ? "live" : "warming",
      rawDataSource: diag.source,
      stateCount: diag.stateCount,
      totalRecords: diag.totalRecords,
      compileDurationMs: diag.compileDurationMs,
      lastSyncedAt: diag.lastSyncedAt,
      lastError: diag.lastError,
      timestamp: new Date().toISOString(),
    },
    {
      headers: {
        "Cache-Control": "no-store",
        "Server-Timing": `index;dur=${dur}, source;desc=${diag.source}`,
      },
    }
  );
}
