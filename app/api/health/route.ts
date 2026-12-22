import { NextResponse } from "next/server";
import { getEngineCache } from "@/lib/sheetsEngine";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const cache = await getEngineCache();
    const states = Array.from(cache.states.values()).map((s) => ({
      code: s.manifest.code,
      name: s.manifest.name,
      status: s.manifest.status,
      recordCount: s.records.length,
      pcTracker: s.manifest.pcTracker?.name || null,
      pcTab: s.manifest.pcTracker?.tabName || null,
      spmTracker: s.manifest.spmTracker?.name || null,
      spmTab: s.manifest.spmTracker?.tabName || null,
      error: s.manifest.error || null,
    }));

    return NextResponse.json({
      status: "ok",
      service: "samadhaan-os-hhxr",
      dataSource: cache.dataSource === "sheets" || cache.dataSource === "snapshot" ? "live" : cache.dataSource,
      rawDataSource: cache.dataSource,
      stateCount: cache.states.size,
      totalRecords: states.reduce((acc, s) => acc + s.recordCount, 0),
      lastSyncedAt: cache.lastSyncedAt,
      lastError: cache.lastError || null,
      states,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        status: "error",
        service: "samadhaan-os-hhxr",
        dataSource: "error",
        error: err instanceof Error ? err.message : "Health check failed",
        timestamp: new Date().toISOString(),
      },
      { status: 503 }
    );
  }
}
