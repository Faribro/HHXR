import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { evaluateAuthorizedScope } from "@/lib/auth/authorization";
import { getEngineCache, getPmSummary } from "@/lib/sheetsEngine";
import {
  aggregateRecordsToGisMetrics,
  buildAuthorizedStateNode,
  buildDistrictHotspots,
  buildStateDistrictBreakdown,
  buildTimelineBuckets,
  filterRecordsByDateRange,
  fromCascadeKpis,
  isValidIsoDate,
  type GisDistrictHotspot,
  type GisStateSummaryNode,
} from "@/lib/gis/mapAggregation";
import { HHXR_GIS_STATES } from "@/lib/gis/stateRegistry";
import { matchDistrictKey } from "@/lib/gis/normalizeGeographicKey";
import { getServerStateGeoIndex } from "@/lib/gis/serverGeoIndex";
import type { InmateRecord } from "@/types/hhxr";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" } as const;

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  const authCheck = evaluateAuthorizedScope(session);
  if (!authCheck.ok) {
    return NextResponse.json(
      { error: authCheck.message, code: authCheck.code },
      { status: authCheck.status, headers: NO_STORE }
    );
  }

  try {
    const sp = req.nextUrl.searchParams;
    const yearParam = Number(sp.get("year") || "2026");
    const year =
      Number.isFinite(yearParam) && yearParam >= 2020 && yearParam <= 2035
        ? yearParam
        : 2026;

    const monthParam = sp.get("month");
    const validMonth =
      monthParam && /^\d{4}-\d{2}$/.test(monthParam.trim())
        ? monthParam.trim()
        : null;
    const fromParam = isValidIsoDate(sp.get("from")) ? sp.get("from")!.trim() : null;
    const toParam = isValidIsoDate(sp.get("to")) ? sp.get("to")!.trim() : null;
    const includeOutliers = sp.get("includeOutliers") === "true";

    const userRole = session?.user?.role || null;
    const allowedStates = Array.isArray(session?.user?.states)
      ? session.user.states.map((s) => String(s).toUpperCase())
      : [];
    const isPm = userRole === "PM" || allowedStates.includes("*");

    const summary = await getPmSummary(year);
    const cache = await getEngineCache().catch(() => null);

    const nodes: GisStateSummaryNode[] = [];
    const districtHotspots: GisDistrictHotspot[] = [];
    const allHygieneRecords: InmateRecord[] = [];
    let totalOutlierCount = 0;
    let globalMinDate: string | null = null;
    let globalMaxDate: string | null = null;

    for (const cfg of HHXR_GIS_STATES) {
      if (!isPm && !allowedStates.includes(cfg.code)) continue;

      const stateEntry = cache?.states.get(cfg.code);
      if (stateEntry) {
        const rangeRes = filterRecordsByDateRange(stateEntry.records, {
          month: validMonth,
          from: fromParam,
          to: toParam,
          includeOutliers,
        });

        totalOutlierCount += rangeRes.timelineBounds.outlierCount;
        if (rangeRes.timelineBounds.minDate) {
          if (!globalMinDate || rangeRes.timelineBounds.minDate < globalMinDate) {
            globalMinDate = rangeRes.timelineBounds.minDate;
          }
        }
        if (rangeRes.timelineBounds.maxDate) {
          if (!globalMaxDate || rangeRes.timelineBounds.maxDate > globalMaxDate) {
            globalMaxDate = rangeRes.timelineBounds.maxDate;
          }
        }

        // Collect records within hygiene window for combined sparkline histogram
        const fullHygiene = filterRecordsByDateRange(stateEntry.records, {
          includeOutliers,
        });
        for (const r of fullHygiene.records) allHygieneRecords.push(r);

        const filtered = rangeRes.records;
        const { districts } = buildStateDistrictBreakdown(filtered);
        const metrics = aggregateRecordsToGisMetrics(filtered);
        const facNames = new Set<string>();
        for (const r of filtered) {
          if (r.prisonFacility) facNames.add(r.prisonFacility.trim());
        }

        const geoIdx = getServerStateGeoIndex(cfg.code);
        if (geoIdx) {
          const hotspots = buildDistrictHotspots({
            stateCode: cfg.code,
            districts,
            centroids: geoIdx.centroids,
            fallbackCenter: cfg.center,
            resolveKey: (distName, facName) =>
              matchDistrictKey(distName, facName, geoIdx.geoKeys),
          });
          for (const h of hotspots) districtHotspots.push(h);
        } else {
          const hotspots = buildDistrictHotspots({
            stateCode: cfg.code,
            districts,
            centroids: new Map(),
            fallbackCenter: cfg.center,
          });
          for (const h of hotspots) districtHotspots.push(h);
        }

        const node = buildAuthorizedStateNode(
          cfg.code,
          stateEntry.manifest.name || cfg.name,
          metrics,
          facNames.size,
          districts.length
        );
        if (node) nodes.push(node);
      } else {
        const row = (summary.states || []).find((s) => s.code.toUpperCase() === cfg.code);
        const metrics = row
          ? fromCascadeKpis(row.kpis)
          : fromCascadeKpis({
              screened: 0,
              readyInDrive: 0,
              readyPct: 0,
              referred: 0,
              referredPct: 0,
              documented: 0,
              diagnosedTotal: 0,
              diagnosedPct: 0,
              diagnosedTb: 0,
              diagnosedHiv: 0,
              tbTreatmentInitiated: 0,
              tbLinkagePct: 0,
              tbPending: 0,
              artInitiated: 0,
              artLinkagePct: 0,
              artPending: 0,
              pendingFollowUp: 0,
              completed: 0,
              avgLinkageDays: 0,
            });
        const node = buildAuthorizedStateNode(
          cfg.code,
          row?.name || cfg.name,
          metrics,
          0,
          0
        );
        if (node) nodes.push(node);
      }
    }

    const timelineBuckets = buildTimelineBuckets(allHygieneRecords);
    const availableMonths = timelineBuckets.map((b) => b.month);

    return NextResponse.json(
      {
        ok: true,
        year,
        month: validMonth,
        from: fromParam,
        to: toParam,
        includeOutliers,
        availableMonths,
        timelineBounds: {
          minDate: globalMinDate,
          maxDate: globalMaxDate,
          outlierCount: totalOutlierCount,
        },
        timelineBuckets,
        role: userRole,
        scope: isPm ? "ALL" : allowedStates.filter((s) => s !== "*"),
        lastSyncedAt: summary.lastSyncedAt || null,
        nodes,
        districtHotspots,
      },
      { headers: NO_STORE }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load map summary" },
      { status: 500, headers: NO_STORE }
    );
  }
}
