import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { evaluateAuthorizedScope } from "@/lib/auth/authorization";
import { syncLiveSheets } from "@/lib/sheetsEngine";

export async function POST() {
  const session = await getServerSession(authOptions);
  const authCheck = evaluateAuthorizedScope(session, { requireWrite: true });
  if (!authCheck.ok) {
    return NextResponse.json(
      { error: authCheck.message, code: authCheck.code },
      {
        status: authCheck.status,
        headers: { "Cache-Control": "private, no-store" },
      }
    );
  }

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
