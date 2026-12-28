import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions, canAccessState } from "@/lib/auth";
import { getSharedDriveAccessToken } from "@/lib/googleDriveAuth";
import {
  isFileIdOwnedByInmate,
  resolveInmateMediaStatus,
} from "@/lib/inmateMediaResolver";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ state: string; inmateId: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.role) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { state, inmateId } = await context.params;
  const decodedState = decodeURIComponent(state).toUpperCase();
  const decodedId = decodeURIComponent(inmateId).trim();

  if (!canAccessState(session.user.role, session.user.states, decodedState)) {
    return NextResponse.json({ error: "Forbidden for this state scope." }, { status: 403 });
  }

  const { searchParams } = req.nextUrl;
  const requestedFileId = searchParams.get("fileId");
  const download = searchParams.get("download") === "1";

  const status = await resolveInmateMediaStatus({
    inmateId: decodedId,
    state: decodedState,
    date: searchParams.get("date"),
    facility: searchParams.get("facility"),
  });

  if (!status.pdf.available || !status.pdf.fileId) {
    return NextResponse.json(
      { available: false, error: `No PDF report found for ${decodedId}.` },
      { status: 404 }
    );
  }

  if (!isFileIdOwnedByInmate(status.pdf.matches, requestedFileId)) {
    return NextResponse.json(
      { error: "Forbidden. Requested fileId does not belong to this inmate." },
      { status: 403 }
    );
  }

  const targetId = requestedFileId || status.pdf.fileId;
  const match = status.pdf.matches.find((m) => m.fileId === targetId) || status.pdf.matches[0];
  const token = await getSharedDriveAccessToken(["https://www.googleapis.com/auth/drive.readonly"]);
  const driveRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(targetId)}?alt=media&supportsAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    }
  );

  if (!driveRes.ok || !driveRes.body) {
    return NextResponse.json(
      { error: `Google Drive returned HTTP ${driveRes.status} while streaming report.` },
      { status: 502 }
    );
  }

  const safeId = decodedId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const headers = new Headers();
  headers.set("Content-Type", "application/pdf");
  headers.set("Cache-Control", "private, max-age=300");
  headers.set("X-Source-Filename", match?.fileName || `${safeId}_report.pdf`);
  headers.set(
    "Content-Disposition",
    `${download ? "attachment" : "inline"}; filename="${safeId}_report.pdf"`
  );

  return new Response(driveRes.body, { status: 200, headers });
}
