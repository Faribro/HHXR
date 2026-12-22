import { NextResponse } from "next/server";
import { syncLiveSheets } from "@/lib/sheetsEngine";

export async function POST() {
  try {
    const cache = await syncLiveSheets(true);
    return NextResponse.json({
      success: true,
      stateCount: cache.states.size,
      dataSource: cache.dataSource,
      lastSyncedAt: cache.lastSyncedAt,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Sync failed" },
      { status: 500 }
    );
  }
}
