import { NextRequest, NextResponse } from "next/server";
import { pmGuardResponse, requirePmSession } from "@/lib/requirePmSession";
import { browseVisionFolder, ensureVisionIndexLoaded } from "@/lib/visionDriveIndex";
import { triggerBackgroundVisionSyncIfNeeded } from "@/lib/visionDriveSync";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const __pmGuard = await requirePmSession();
  if (!__pmGuard.ok) return pmGuardResponse(__pmGuard);

  const t0 = performance.now();
  const { searchParams } = new URL(req.url);
  const folderId = searchParams.get("folderId") || undefined;
  const sortParam = searchParams.get("sort");
  const sort =
    sortParam === "name_desc" || sortParam === "files_desc" ? sortParam : "name_asc";
  const q = searchParams.get("q") || undefined;
  const limit = Number(searchParams.get("limit") || "200");
  const offset = Number(searchParams.get("offset") || "0");

  const store = ensureVisionIndexLoaded();
  if (store.index) {
    const result = browseVisionFolder(store.index, { folderId, sort, q, limit, offset });
    const enriched = result.items.map((item) => {
      if (!item.isFolder) return item;
      const r = store.index!.folderRollups.get(item.id);
      return {
        ...item,
        rollup: r || {
          totalFiles: 0,
          dcmCount: 0,
          pdfCount: 0,
          totalBytes: 0,
          directChildCount: 0,
        },
      };
    });
    const dur = Math.round((performance.now() - t0) * 100) / 100;
    const etag = `W/"vbrowse-${result.folderId || "root"}-${result.total}-${store.index.lastSyncedAt || "0"}"`;
    return NextResponse.json(
      {
        source: "vision_index_ram",
        mode: "ram",
        folderId: result.folderId,
        total: result.total,
        items: enriched,
        elapsedMs: dur,
      },
      {
        headers: {
          ETag: etag,
          "Cache-Control": "private, max-age=10, stale-while-revalidate=60",
          "Server-Timing": `index;dur=${dur}, mode;desc=ram`,
        },
      }
    );
  }

  triggerBackgroundVisionSyncIfNeeded();
  const dur = Math.round((performance.now() - t0) * 100) / 100;
  return NextResponse.json(
    {
      source: "vision_index_warming",
      mode: "warming",
      folderId: folderId || null,
      total: 0,
      items: [],
      progress: store.progress,
      elapsedMs: dur,
    },
    {
      headers: {
        "Cache-Control": "no-store",
        "Server-Timing": `index;dur=${dur}, mode;desc=warming`,
      },
    }
  );
}
