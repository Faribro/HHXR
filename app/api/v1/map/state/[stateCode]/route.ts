import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { evaluateAuthorizedScope } from "@/lib/auth/authorization";
import { getEngineCache } from "@/lib/sheetsEngine";
import {
  buildStateDistrictBreakdown,
  filterRecordsByDateRange,
  isValidIsoDate,
} from "@/lib/gis/mapAggregation";
import { getGisStateConfig } from "@/lib/gis/stateRegistry";
import { matchDistrictKey } from "@/lib/gis/normalizeGeographicKey";
import { getServerStateGeoIndex } from "@/lib/gis/serverGeoIndex";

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
    const sp = req.nextUrl.searchParams;
    const monthParam = sp.get("month");
    const validMonth =
      monthParam && /^\d{4}-\d{2}$/.test(monthParam.trim())
        ? monthParam.trim()
        : null;
    const fromParam = isValidIsoDate(sp.get("from")) ? sp.get("from")!.trim() : null;
    const toParam = isValidIsoDate(sp.get("to")) ? sp.get("to")!.trim() : null;
    const includeOutliers = sp.get("includeOutliers") === "true";

    const cache = await getEngineCache();
    const stateEntry = cache.states.get(stateCode);
    const records = stateEntry ? stateEntry.records : [];

    const rangeRes = filterRecordsByDateRange(records, {
      month: validMonth,
      from: fromParam,
      to: toParam,
      includeOutliers,
    });
    const { totals, districts } = buildStateDistrictBreakdown(rangeRes.records);

    // Lightweight, non-PII join diagnostics against bundled TopoJSON districts
    const geoIdx = getServerStateGeoIndex(stateCode);
    let matchedDistricts = 0;
    let unmatchedSheetDistricts = 0;
    const geoDistrictCount = geoIdx ? geoIdx.geoKeys.length : 0;

    if (geoIdx) {
      const matchedSet = new Set<string>();
      for (const d of districts) {
        if (d.screened <= 0) continue;
        const m = matchDistrictKey(d.districtName, d.facilities[0]?.name, geoIdx.geoKeys);
        if (m) {
          matchedSet.add(m);
        } else {
          unmatchedSheetDistricts += 1;
        }
      }
      matchedDistricts = matchedSet.size;
    }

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
        from: fromParam,
        to: toParam,
        includeOutliers,
        availableMonths: rangeRes.availableMonths,
        timelineBounds: rangeRes.timelineBounds,
        timelineBuckets: rangeRes.timelineBuckets,
        totals,
        districts,
        joinDiagnostics: {
          matchedDistricts,
          unmatchedSheetDistricts,
          geoDistrictCount,
        },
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
