import { NextRequest, NextResponse } from "next/server";
import { buildSamadhaanImagingLinks } from "@/lib/samadhaanBridge";

export async function GET(req: NextRequest) {
  const patientId = req.nextUrl.searchParams.get("patient_id") || "";
  if (!patientId.trim()) {
    return NextResponse.json({ error: "patient_id is required" }, { status: 400 });
  }
  return NextResponse.json(buildSamadhaanImagingLinks(patientId));
}
