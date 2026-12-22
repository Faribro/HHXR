import { NextRequest, NextResponse } from "next/server";
import { buildSamadhaanImagingLinks } from "@/lib/samadhaanBridge";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ inmateId: string }> }
) {
  const { inmateId } = await context.params;
  const decoded = decodeURIComponent(inmateId || "").trim();
  if (!decoded) {
    return NextResponse.json({ error: "inmateId is required" }, { status: 400 });
  }
  return NextResponse.json(buildSamadhaanImagingLinks(decoded));
}
