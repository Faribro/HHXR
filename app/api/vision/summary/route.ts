import { NextResponse } from "next/server";
import { pmGuardResponse, requirePmSession } from "@/lib/requirePmSession";
import { ensureVisionIndexLoaded } from "@/lib/visionDriveIndex";
import { triggerBackgroundVisionSyncIfNeeded } from "@/lib/visionDriveSync";

export const dynamic = "force-dynamic";

export async function GET() {
  const __pmGuard = await requirePmSession();
  if (!__pmGuard.ok) return pmGuardResponse(__pmGuard);

  const t0 = performance.now();
  const store = ensureVisionIndexLoaded();

  if (store.index) {
    const dur = Math.round((performance.now() - t0) * 100) / 100;
    const body = {
      source: "vision_index_ram",
      mode: "ram",
      lastSyncMode: store.index.lastMode,
      bootMs: store.bootMs,
      lastSyncDurationMs: store.index.lastSyncDurationMs,
      lastSyncedAt: store.index.lastSyncedAt,
      changePageTokenPresent: Boolean(store.index.changePageToken),
      indexedNodes: store.index.nodesById.size,
      summary: store.index.compiledSummary,
    };
    const etag = `W/"vsum-${store.index.compiledSummary.totalFiles}-${store.index.lastSyncedAt || "0"}"`;
    return NextResponse.json(body, {
      headers: {
        ETag: etag,
        "Cache-Control": "private, max-age=10, stale-while-revalidate=60",
        "Server-Timing": `index;dur=${dur}, mode;desc=ram`,
      },
    });
  }

  triggerBackgroundVisionSyncIfNeeded();
  const dur = Math.round((performance.now() - t0) * 100) / 100;
  return NextResponse.json(
    {
      source: "vision_index_warming",
      mode: "warming",
      progress: store.progress,
    },
    {
      headers: {
        "Cache-Control": "no-store",
        "Server-Timing": `index;dur=${dur}, mode;desc=warming`,
      },
    }
  );
}
