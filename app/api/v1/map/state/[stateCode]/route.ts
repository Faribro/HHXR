import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { evaluateAuthorizedScope } from "@/lib/auth/authorization";
import { getEngineCache } from "@/lib/sheetsEngine";
import {
  buildStateDistrictBreakdown,
  filterRecordsByMonth,
} from "@/lib/gis/mapAggregation";
import { getGisStateConfig } from "@/lib/gis/stateRegistry";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" } as const;

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ stateCode: string }> }
) {
  const { stateCode: rawCode } = await context.params;
  const stateCode = (rawCode || "").trim().toUpperCase();
  const cfg = getGisStateConfig(stateCode);

  const session = await getServerSession(authOptions);
  const authCheck = evaluateAuthorizedScope(session, { state: stateCode });
  if (!authCheck.ok) {
    return NextResponse.json(
      { error: authCheck.message, code: authCheck.code },
      { status: authCheck.status, headers: NO_STORE }
    );
  }

  if (!cfg) {
    return NextResponse.json(
      { error: "Unknown state code.", code: "INVALID_STATE" },
      { status: 400, headers: NO_STORE }
    );
  }

  try {
    const monthParam = req.nextUrl.searchParams.get("month");
    const validMonth =
      monthParam && /^\d{4}-\d{2}$/.test(monthParam.trim())
        ? monthParam.trim()
        : null;

    const cache = await getEngineCache();
    const stateEntry = cache.states.get(stateCode);
    const records = stateEntry ? stateEntry.records : [];
    const filtered = filterRecordsByMonth(records, validMonth);
    const { totals, districts, months } = buildStateDistrictBreakdown(filtered);

    return NextResponse.json(
      {
        ok: true,
        state: {
          code: cfg.code,
          name: stateEntry?.manifest.name || cfg.name,
          center: cfg.center,
          bbox: cfg.bbox,
          geojsonFile: cfg.geojsonFile,
          defaultZoom: cfg.defaultZoom,
        },
        month: validMonth,
        availableMonths: months,
        totals,
        districts,
        lastSyncedAt: cache.lastSyncedAt || null,
      },
      { headers: NO_STORE }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load state GIS data" },
      { status: 500, headers: NO_STORE }
    );
  }
}
