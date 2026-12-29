import { NextRequest, NextResponse } from "next/server";
import { pmGuardResponse, requirePmSession } from "@/lib/requirePmSession";
import {
  browseVisionFolder,
  ensureVisionIndexLoaded,
  isVisibleRootPartnerFolder,
} from "@/lib/visionDriveIndex";
import { triggerBackgroundVisionSyncIfNeeded } from "@/lib/visionDriveSync";
import { DRIVE_FOLDER_MIME, isDriveConfigured, listChildren } from "@/lib/vision/driveClient";
import { getDriveExcludedFolders, getDriveRootFolderId } from "@/lib/vision/env";
import { isQuarantineName, verifyFolderInMedicalRoot } from "@/lib/vision/driveIndex";

export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
} as const;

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
  const limit = Math.max(1, Math.min(500, Number(searchParams.get("limit") || "200")));
  const offset = Math.max(0, Number(searchParams.get("offset") || "0"));

  const store = ensureVisionIndexLoaded();
  const rootId = getDriveRootFolderId();
  const targetId = folderId || rootId;
  const isRoot = !folderId || folderId === rootId;
  const includeQuarantine = searchParams.get("includeQuarantine") === "true";

  if (!isRoot && isDriveConfigured() && targetId && rootId) {
    const allowed = await verifyFolderInMedicalRoot(targetId, rootId);
    if (!allowed) {
      return NextResponse.json(
        { error: "Forbidden: folder is outside the Medical_Files archive.", code: "DRIVE_FORBIDDEN" },
        { status: 403, headers: NO_STORE }
      );
    }
  }

  if (store.index) {
    const result = browseVisionFolder(store.index, { folderId: targetId, sort, q, limit, offset });
    const filteredItems = result.items.filter(
      (item) => !item.isFolder || includeQuarantine || !isQuarantineName(item.name)
    );
    if (filteredItems.length > 0 || result.total > 0 || !isDriveConfigured() || !targetId) {
      const enriched = filteredItems.map((item) => {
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
      return NextResponse.json(
        {
          source: "vision_index_ram",
          mode: "ram",
          folderId: result.folderId,
          total: filteredItems.length,
          items: enriched,
          elapsedMs: dur,
        },
        {
          headers: {
            ...NO_STORE,
            "Server-Timing": `index;dur=${dur}, mode;desc=ram`,
          },
        }
      );
    }
  }

  // Background flat scan if not yet indexed (never blocks live folder browsing!)
  if (!store.index) {
    triggerBackgroundVisionSyncIfNeeded();
  }

  if (!isDriveConfigured() || !targetId) {
    return NextResponse.json(
      {
        error: "Google Drive is not configured.",
        code: "DRIVE_UNCONFIGURED",
        folderId: targetId || null,
      },
      { status: 503, headers: NO_STORE }
    );
  }

  try {
    const excluded = getDriveExcludedFolders();
    const raw = await listChildren(targetId);
    let mapped = raw
      .filter((ch) => {
        if (ch.mimeType !== DRIVE_FOLDER_MIME) return true;
        if (isRoot && !isVisibleRootPartnerFolder(ch.name, excluded)) return false;
        if (!includeQuarantine && isQuarantineName(ch.name)) return false;
        return true;
      })
      .map((ch) => {
        const isFolder = ch.mimeType === DRIVE_FOLDER_MIME;
        const lower = ch.name.toLowerCase();
        const ext = isFolder
          ? "folder"
          : lower.endsWith(".dcm") || lower.endsWith(".dicom")
          ? "dcm"
          : lower.endsWith(".pdf") || ch.mimeType === "application/pdf"
          ? "pdf"
          : "other";
        const r = isFolder ? store.index?.folderRollups.get(ch.id) : undefined;
        return {
          id: ch.id,
          name: ch.name,
          mimeType: ch.mimeType,
          parentId: targetId,
          isFolder,
          ext,
          size: ch.size || 0,
          modifiedTime: ch.modifiedTime || "",
          rollup: isFolder
            ? r || { totalFiles: 0, dcmCount: 0, pdfCount: 0, totalBytes: 0, directChildCount: 0 }
            : undefined,
        };
      });

    if (q) {
      const needle = q.trim().toLowerCase();
      mapped = mapped.filter((n) => n.name.toLowerCase().includes(needle));
    }
    if (sort === "name_asc") mapped.sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === "name_desc") mapped.sort((a, b) => b.name.localeCompare(a.name));
    else {
      mapped.sort((a, b) => {
        const av = a.isFolder ? a.rollup?.totalFiles ?? 0 : a.size;
        const bv = b.isFolder ? b.rollup?.totalFiles ?? 0 : b.size;
        return bv - av || a.name.localeCompare(b.name);
      });
    }

    const total = mapped.length;
    const items = mapped.slice(offset, offset + limit);
    const dur = Math.round((performance.now() - t0) * 100) / 100;

    return NextResponse.json(
      {
        source: "drive_live_fallback",
        mode: "live_fallback",
        folderId: targetId,
        total,
        items,
        progress: store.progress,
        elapsedMs: dur,
      },
      {
        headers: {
          ...NO_STORE,
          "Server-Timing": `index;dur=${dur}, mode;desc=live_fallback`,
        },
      }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to list Drive folder";
    const status = /HTTP 403/i.test(msg) ? 403 : /HTTP 404/i.test(msg) ? 404 : 502;
    return NextResponse.json(
      { error: msg, code: "DRIVE_BROWSE_FAILED", folderId: targetId },
      { status, headers: NO_STORE }
    );
  }
}
