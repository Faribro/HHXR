import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { forceRefreshWithCooldown } from "@/lib/sheetsEngine";

export const dynamic = "force-dynamic";

export async function POST() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await forceRefreshWithCooldown();
    return NextResponse.json(result, {
      status: result.triggered ? 200 : 429,
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Manual refresh failed" },
      { status: 500 }
    );
  }
}
