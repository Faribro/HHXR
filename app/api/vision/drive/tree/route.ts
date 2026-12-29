import { pmGuardResponse, requirePmSession } from "@/lib/requirePmSession";
import { NextRequest, NextResponse } from "next/server";
import { getDriveTreeView } from "@/lib/vision/driveIndex";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" } as const;

export async function GET(request: NextRequest) {
  const __pmGuard = await requirePmSession();
  if (!__pmGuard.ok) return pmGuardResponse(__pmGuard);

  try {
    const { searchParams } = request.nextUrl;
    const folderId = searchParams.get("folderId");
    const includeQuarantine = searchParams.get("includeQuarantine") === "true";
    const data = await getDriveTreeView({ folderId, includeQuarantine });

    return NextResponse.json(data, { status: 200, headers: NO_STORE });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load Drive tree";
    const status = /HTTP 403/i.test(message) ? 403 : /HTTP 404/i.test(message) ? 404 : 502;
    console.error("[api/vision/drive/tree]", message);
    return NextResponse.json(
      { configured: true, error: message, code: "DRIVE_TREE_FAILED" },
      { status, headers: NO_STORE }
    );
  }
}
