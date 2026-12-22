import { NextRequest, NextResponse } from "next/server";
import { getInmateRecord } from "@/lib/sheetsEngine";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ stateCode: string; inmateId: string }> }
) {
  try {
    const { stateCode, inmateId } = await context.params;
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
