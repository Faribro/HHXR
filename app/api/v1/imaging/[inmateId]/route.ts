import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { evaluateAuthorizedScope } from "@/lib/auth/authorization";
import { buildSamadhaanImagingLinks } from "@/lib/samadhaanBridge";

export const dynamic = "force-dynamic";

function extractStateCodeFromInmateId(id: string): string | null {
  const m = /^[A-Z]{2}-([A-Z]{2})-/i.exec(id.trim());
  return m ? m[1].toUpperCase() : null;
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ inmateId: string }> }
) {
  const { inmateId } = await context.params;
  const decoded = decodeURIComponent(inmateId || "").trim();
  const targetState = extractStateCodeFromInmateId(decoded);
  const session = await getServerSession(authOptions);
  const authCheck = evaluateAuthorizedScope(session, {
    state: targetState || undefined,
  });
  if (!authCheck.ok) {
    return NextResponse.json(
      { error: authCheck.message, code: authCheck.code },
      { status: authCheck.status, headers: { "Cache-Control": "private, no-store" } }
    );
  }
  if (!decoded) {
    return NextResponse.json(
      { error: "inmateId is required" },
      { status: 400, headers: { "Cache-Control": "private, no-store" } }
    );
  }
  return NextResponse.json(buildSamadhaanImagingLinks(decoded), {
    headers: { "Cache-Control": "private, no-store" },
  });
}
