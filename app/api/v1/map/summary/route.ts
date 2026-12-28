import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { evaluateAuthorizedScope } from "@/lib/auth/authorization";
import { getEngineCache, getPmSummary } from "@/lib/sheetsEngine";
import {
  aggregateRecordsToGisMetrics,
  buildAuthorizedStateNode,
  filterRecordsByMonth,
  fromCascadeKpis,
  type GisStateSummaryNode,
} from "@/lib/gis/mapAggregation";
import { HHXR_GIS_STATES } from "@/lib/gis/stateRegistry";
import { normalizeGeographicKey } from "@/lib/gis/normalizeGeographicKey";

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
    const yearParam = Number(req.nextUrl.searchParams.get("year") || "2026");
    const year =
      Number.isFinite(yearParam) && yearParam >= 2020 && yearParam <= 2035
        ? yearParam
        : 2026;
    const monthParam = req.nextUrl.searchParams.get("month");
    const validMonth =
      monthParam && /^\d{4}-\d{2}$/.test(monthParam.trim())
        ? monthParam.trim()
        : null;

    const userRole = session?.user?.role || null;
    const allowedStates = Array.isArray(session?.user?.states)
      ? session.user.states.map((s) => String(s).toUpperCase())
      : [];
    const isPm = userRole === "PM" || allowedStates.includes("*");

    const summary = await getPmSummary(year);
    const cache = await getEngineCache().catch(() => null);
    const availableMonthsSet = new Set<string>();
    const nodes: GisStateSummaryNode[] = [];

    for (const cfg of HHXR_GIS_STATES) {
      if (!isPm && !allowedStates.includes(cfg.code)) continue;

      const stateEntry = cache?.states.get(cfg.code);
      if (stateEntry) {
        for (const r of stateEntry.records) {
          if (r.cxrDate && /^\d{4}-\d{2}/.test(r.cxrDate)) {
            availableMonthsSet.add(r.cxrDate.slice(0, 7));
          }
        }
        const filtered = filterRecordsByMonth(stateEntry.records, validMonth);
        const metrics = aggregateRecordsToGisMetrics(filtered);
        const distKeys = new Set<string>();
        const facNames = new Set<string>();
        for (const r of filtered) {
          const d = normalizeGeographicKey(r.district || r.prisonFacility);
          if (d) distKeys.add(d);
          if (r.prisonFacility) facNames.add(r.prisonFacility.trim());
        }
        const node = buildAuthorizedStateNode(
          cfg.code,
          stateEntry.manifest.name || cfg.name,
          metrics,
          facNames.size,
          distKeys.size
        );
        if (node) nodes.push(node);
      } else {
        const row = (summary.states || []).find((s) => s.code.toUpperCase() === cfg.code);
        const metrics = row ? fromCascadeKpis(row.kpis) : fromCascadeKpis({
          screened: 0, readyInDrive: 0, readyPct: 0, referred: 0, referredPct: 0,
          documented: 0, diagnosedTotal: 0, diagnosedPct: 0, diagnosedTb: 0, diagnosedHiv: 0,
          tbTreatmentInitiated: 0, tbLinkagePct: 0, tbPending: 0,
          artInitiated: 0, artLinkagePct: 0, artPending: 0,
          pendingFollowUp: 0, completed: 0, avgLinkageDays: 0,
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

    return NextResponse.json(
      {
        ok: true,
        year,
        month: validMonth,
        availableMonths: Array.from(availableMonthsSet).sort(),
        role: userRole,
        scope: isPm ? "ALL" : allowedStates.filter((s) => s !== "*"),
        lastSyncedAt: summary.lastSyncedAt || null,
        nodes,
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
