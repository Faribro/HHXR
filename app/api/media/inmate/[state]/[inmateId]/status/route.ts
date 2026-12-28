import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions, canAccessState } from "@/lib/auth";
import { resolveInmateMediaStatus } from "@/lib/inmateMediaResolver";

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
  const status = await resolveInmateMediaStatus({
    inmateId: decodedId,
    state: decodedState,
    date: searchParams.get("date"),
    facility: searchParams.get("facility"),
  });

  return NextResponse.json(status, {
    headers: { "Cache-Control": "private, max-age=30" },
  });
}
