import { NextResponse } from "next/server";
import { getPublicLockOptions } from "@/lib/accessCodesService";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const payload = await getPublicLockOptions();
    return NextResponse.json(payload, {
      status: 200,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[HHXR_LOCK_OPTIONS] Error loading options:", msg);
    return NextResponse.json(
      { error: "Unable to load access lock options." },
      { status: 500 }
    );
  }
}
