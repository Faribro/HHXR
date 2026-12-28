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

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  const patientId = (req.nextUrl.searchParams.get("patient_id") || "").trim();
  const targetState = extractStateCodeFromInmateId(patientId);
  const authCheck = evaluateAuthorizedScope(session, {
    state: targetState || undefined,
  });
  if (!authCheck.ok) {
    return NextResponse.json(
      { error: authCheck.message, code: authCheck.code },
      { status: authCheck.status, headers: { "Cache-Control": "private, no-store" } }
    );
  }
  if (!patientId) {
    return NextResponse.json(
      { error: "patient_id is required" },
      { status: 400, headers: { "Cache-Control": "private, no-store" } }
    );
  }
  return NextResponse.json(buildSamadhaanImagingLinks(patientId), {
    headers: { "Cache-Control": "private, no-store" },
  });
}
