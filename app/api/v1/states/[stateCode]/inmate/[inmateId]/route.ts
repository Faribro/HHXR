import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { evaluateAuthorizedScope } from "@/lib/auth/authorization";
import { getInmateRecord } from "@/lib/sheetsEngine";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ stateCode: string; inmateId: string }> }
) {
  try {
    const { stateCode, inmateId } = await context.params;
    const session = await getServerSession(authOptions);
    const authCheck = evaluateAuthorizedScope(session, { state: stateCode });
    if (!authCheck.ok) {
      return NextResponse.json(
        { error: authCheck.message, code: authCheck.code },
        { status: authCheck.status }
      );
    }
    const found = await getInmateRecord(stateCode, decodeURIComponent(inmateId));
    if (!found) {
      return NextResponse.json({ error: "Inmate record not found" }, { status: 404 });
    }
    return NextResponse.json(found, {
      headers: {
        "Cache-Control": "private, max-age=15",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load inmate record" },
      { status: 500 }
    );
  }
}
