"use client";

import React, { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { MotionConfig } from "framer-motion";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import type { MonthSummaryCard, StateMonthsPayload } from "@/types/hhxr";
import { getRelativeMinutesLabel } from "@/lib/dateUtils";
import { computeCoInfected } from "@/lib/monthNav";
import { fromCascadeKpis } from "@/lib/metrics/cascadeMetrics";
import { TopHeader } from "./TopHeader";
import { CascadeKpiStrip } from "./CascadeKpiStrip";
import { ConsistencyHeatmap } from "./ConsistencyHeatmap";
import { LiquidCellCanvas } from "./liquid/LiquidCellCanvas";
import type { DayLiquidCounts, LiquidStageKey } from "./liquid/liquidMath";
import {
  AquariumFishOverlay,
  createAquariumRuntime,
  type AquariumRuntimeRef,
} from "./AquariumFishOverlay";

interface StateMonthsClientProps {
  initialData: StateMonthsPayload;
}

function fmt(n: number): string {
  return n.toLocaleString("en-IN");
}

function buildMonthAriaLabel(stateName: string, m: MonthSummaryCard): string {
  const { screened, referred, diagnosedTotal, diagnosedTb, diagnosedHiv, tbTreatmentInitiated, artInitiated, pendingFollowUp } = m.kpis;
  if (screened === 0 && referred === 0 && diagnosedTotal === 0 && tbTreatmentInitiated === 0 && artInitiated === 0) {
    return `${m.label}, ${stateName}. No activity recorded. Open calendar.`;
  }
  const parts: string[] = [
    `${m.label}, ${stateName}.`,
    `${fmt(screened)} screened.`,
  ];
  if (referred > 0) parts.push(`${fmt(referred)} referred.`);
  if (diagnosedTotal > 0) {
    const diagDetail: string[] = [];
    if (diagnosedTb > 0) diagDetail.push(`${fmt(diagnosedTb)} TB`);
    if (diagnosedHiv > 0) diagDetail.push(`${fmt(diagnosedHiv)} HIV`);
    parts.push(
      `${fmt(diagnosedTotal)} diagnosed${diagDetail.length ? ` (${diagDetail.join(", ")})` : ""}.`
    );
  }
  if (diagnosedTb > 0) {
    parts.push(`${fmt(tbTreatmentInitiated)} of ${fmt(diagnosedTb)} TB treatment initiated.`);
  }
  if (diagnosedHiv > 0) {
    parts.push(`${fmt(artInitiated)} of ${fmt(diagnosedHiv)} ART initiated.`);
  }
  if (pendingFollowUp > 0) {
    parts.push(`${fmt(pendingFollowUp)} pending follow-up.`);
  }
  return parts.join(" ");
}

interface MonthLiquidBoxProps {
  stateCode: string;
  stateName: string;
  month: MonthSummaryCard;
  weightMaxCap: number;
  row: number;
  col: number;
  aquariumRuntime: AquariumRuntimeRef;
}

function MonthLiquidBox({
  stateCode,
  stateName,
  month,
  weightMaxCap,
  row,
  col,
  aquariumRuntime,
}: MonthLiquidBoxProps) {
  const pointerRef = useRef({
    active: false,
    normX: 0.5,
    velY: 0,
    pulse: 0,
  });
  const lastYRef = useRef<number | null>(null);

  const {
    screened,
    referred,
    diagnosedTotal,
    diagnosedTb,
    diagnosedHiv,
    tbTreatmentInitiated,
    tbLinkagePct,
    artInitiated,
    artLinkagePct,
    pendingFollowUp,
  } = month.kpis;

  const isActive =
    screened > 0 ||
    referred > 0 ||
    diagnosedTotal > 0 ||
    tbTreatmentInitiated > 0 ||
    artInitiated > 0;

  const counts: DayLiquidCounts = useMemo(
    () => ({
      screened,
      referred,
      diagnosed: diagnosedTotal,
      tbInitiated: tbTreatmentInitiated,
      artInitiated,
    }),
    [artInitiated, diagnosedTotal, referred, screened, tbTreatmentInitiated]
  );

  const customLabels = useMemo<Partial<Record<LiquidStageKey, string>>>(() => {
    const diagParts: string[] = [];
    if (diagnosedTb > 0) diagParts.push(`${fmt(diagnosedTb)} TB`);
    if (diagnosedHiv > 0) diagParts.push(`${fmt(diagnosedHiv)} HIV`);
    const coInf = computeCoInfected(diagnosedTotal, diagnosedTb, diagnosedHiv);
    if (coInf > 0) diagParts.push(`${fmt(coInf)} Co-inf.`);
    const diagLabel =
      diagParts.length > 0
        ? `${fmt(diagnosedTotal)} Diagnosed · ${diagParts.join(" · ")}`
        : `${fmt(diagnosedTotal)} Diagnosed`;

    return {
      screened: `${fmt(screened)} Screened`,
      referred: `${fmt(referred)} Referred`,
      diagnosed: diagLabel,
      tbTx: `${fmt(tbTreatmentInitiated)}/${fmt(diagnosedTb)} TB Tx · ${Math.min(100, Math.round(tbLinkagePct))}%`,
      artTx: `${fmt(artInitiated)}/${fmt(diagnosedHiv)} ART · ${Math.min(100, Math.round(artLinkagePct))}%`,
    };
  }, [
    artInitiated,
    artLinkagePct,
    diagnosedHiv,
    diagnosedTb,
    diagnosedTotal,
    referred,
    screened,
    tbLinkagePct,
    tbTreatmentInitiated,
  ]);

  const showPendingTbRibbon = diagnosedTb > 0 && tbTreatmentInitiated === 0;
  const showPendingArtRibbon = diagnosedHiv > 0 && artInitiated === 0;

  const handleMouseMove = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!isActive) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const prevY = lastYRef.current;
    const velY = prevY === null ? 0 : Math.max(-1.5, Math.min(1.5, (e.clientY - prevY) / 14));
    lastYRef.current = e.clientY;
    pointerRef.current.active = true;
    pointerRef.current.normX = normX;
    pointerRef.current.velY = velY;
  };

  const handleMouseEnter = () => {
    if (!isActive) return;
    pointerRef.current.active = true;
    pointerRef.current.pulse = 0.65;
  };

  const handleMouseLeave = () => {
    pointerRef.current.active = false;
    pointerRef.current.velY = 0;
    lastYRef.current = null;
  };

  return (
    <Link
      href={`/dashboard/${stateCode}/${month.yearMonth}`}
      aria-label={buildMonthAriaLabel(stateName, month)}
      data-aquarium-cell={month.yearMonth}
      data-is-wet={isActive ? "true" : "false"}
      data-row={row}
      data-col={col}
      onMouseEnter={handleMouseEnter}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={`group relative flex flex-col min-h-[208px] xl:min-h-[218px] bg-white overflow-hidden transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1E3A8A] ${
        isActive
          ? "hover:ring-1 hover:ring-inset hover:ring-[#111111]/60"
          : "hover:ring-1 hover:ring-inset hover:ring-[#111111]/35"
      }`}
    >
      {/* Unified White Month Header Strip */}
      <div className="px-3.5 pt-3 pb-2 bg-white flex items-center justify-between gap-2 shrink-0 relative z-20">
        <span className="text-[14px] font-bold tracking-tight text-[#0A0A0A] whitespace-nowrap">
          {month.label}
        </span>

        <div className="flex items-center gap-1.5 shrink-0">
          {isActive && pendingFollowUp > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D4D4D4] bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#171717] tabular-nums whitespace-nowrap">
              <span
                className="w-1.5 h-1.5 rounded-full border-[1.5px] border-[#111111] shrink-0"
                aria-hidden="true"
              />
              {fmt(pendingFollowUp)} Pending
            </span>
          )}
          <ArrowUpRight
            className={`w-3.5 h-3.5 text-[#525252] transition-opacity ${
              isActive
                ? "opacity-75 group-hover:opacity-100 group-hover:text-[#0A0A0A]"
                : "opacity-0 group-hover:opacity-70"
            }`}
            aria-hidden="true"
          />
        </div>
      </div>

      {/* Body: Liquid Glass Tank (active) OR Pure White Dry Cell (zero activity) */}
      {isActive ? (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 relative overflow-hidden bg-white min-h-[120px]">
            <LiquidCellCanvas
              cellId={`${stateCode}-${month.yearMonth}`}
              day={counts}
              pointerRef={pointerRef}
              reserveHeaderPx={0}
              weightMaxCap={weightMaxCap}
              customLabels={customLabels}
              aquariumRuntime={aquariumRuntime}
              aquariumCellKey={month.yearMonth}
            />
          </div>

          {(showPendingTbRibbon || showPendingArtRibbon) && (
            <div className="relative z-20 shrink-0 flex flex-col">
              {showPendingTbRibbon && (
                <div className="px-3 py-1.5 text-[11px] font-medium tabular-nums bg-[#F0F9FF] text-[#0369A1] border-t border-dashed border-[#7DD3FC] whitespace-nowrap truncate">
                  0/{fmt(diagnosedTb)} TB Tx · Pending
                </div>
              )}
              {showPendingArtRibbon && (
                <div className="px-3 py-1.5 text-[11px] font-medium tabular-nums bg-[#F0FDF4] text-[#166534] border-t border-dashed border-[#86EFAC] whitespace-nowrap truncate">
                  0/{fmt(diagnosedHiv)} ART · Pending
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 bg-white flex items-end px-3.5 pb-3">
          <span className="text-[11px] font-medium text-neutral-400 opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
            No activity • Open calendar
          </span>
        </div>
      )}
    </Link>
  );
}

export function StateMonthsClient({ initialData }: StateMonthsClientProps) {
  const [data, setData] = useState<StateMonthsPayload>(initialData);
  const [isSyncing, setIsSyncing] = useState(false);
  const monthsGridRef = useRef<HTMLDivElement>(null);
  const aquariumRuntimeRef = useRef(createAquariumRuntime(true));

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      await fetch("/api/v1/sync", { method: "POST" });
      const res = await fetch(
        `/api/v1/states/${data.stateCode}/months?year=${data.year}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        setData((await res.json()) as StateMonthsPayload);
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const handleYearChange = async (year: number) => {
    const res = await fetch(
      `/api/v1/states/${data.stateCode}/months?year=${year}`,
      { cache: "no-store" }
    );
    if (res.ok) {
      setData((await res.json()) as StateMonthsPayload);
    }
  };

  const activeMonthsCount = useMemo(
    () =>
      data.months.filter(
        (m) =>
          m.kpis.screened > 0 ||
          m.kpis.referred > 0 ||
          m.kpis.diagnosedTotal > 0 ||
          m.kpis.tbTreatmentInitiated > 0 ||
          m.kpis.artInitiated > 0
      ).length,
    [data.months]
  );

  const maxMonthScreened = useMemo(
    () => Math.max(1, ...data.months.map((m) => m.kpis.screened)),
    [data.months]
  );

  const stateCanonical = useMemo(() => fromCascadeKpis(data.kpis), [data.kpis]);

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen flex flex-col bg-[#F8FAFC]">
        <TopHeader
          mode="state"
          stateCode={data.stateCode}
          stateName={data.stateName}
          pcTrackerUrl={data.pcTrackerUrl}
          spmTrackerUrl={data.spmTrackerUrl}
          lastSyncLabel={getRelativeMinutesLabel(data.lastSyncedAt)}
          isSyncing={isSyncing}
          onSync={handleSync}
        />

        <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-4 space-y-5">
          {/* Breadcrumb */}
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <Link
              href="/dashboard/pm"
              className="inline-flex items-center gap-1 font-semibold text-[#0F3A68] hover:underline"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              All States
            </Link>
            <span>›</span>
            <span className="font-semibold uppercase tracking-wide text-slate-700">
              {data.stateName} ({data.stateCode}) — Month-Wise Summary
            </span>
          </div>

          {/* Pass 9 Chamfered 01-05 State Cascade Nodes */}
          <CascadeKpiStrip
            kpis={data.kpis}
            screenedLabel={`Total Screened in ${data.stateCode}`}
          />

          {/* Pass 12: Editorial Header + Borderless Year Rail + Framed 4x3 Swiss Grid */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-lg font-bold tracking-tight text-[#0A0A0A]">
                  Month-wise Breakdown
                </h2>
                <span className="h-4 w-px bg-neutral-300" aria-hidden="true" />
                <span className="text-[11px] font-medium tracking-[0.08em] text-neutral-500 uppercase tabular-nums">
                  {data.year} Archive • {activeMonthsCount} Active{" "}
                  {activeMonthsCount === 1 ? "Month" : "Months"}
                </span>
              </div>

              {/* Borderless Underline Year Switcher */}
              <nav
                aria-label="Select archive year"
                className="flex items-center gap-5"
              >
                {data.availableYears.map((y) => {
                  const isSelected = y === data.year;
                  return (
                    <button
                      key={y}
                      type="button"
                      onClick={() => handleYearChange(y)}
                      aria-current={isSelected ? "true" : undefined}
                      className={`relative pb-1.5 text-sm tabular-nums transition-colors cursor-pointer ${
                        isSelected
                          ? "font-bold text-[#1E3A8A]"
                          : "font-medium text-slate-500 hover:text-[#1E3A8A]"
                      }`}
                    >
                      {y}
                      {isSelected && (
                        <span
                          className="absolute left-0 right-0 bottom-0 h-[2.5px] rounded-full bg-[#1E3A8A]"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>

            <div
              ref={monthsGridRef}
              className="relative bg-white border-[1.5px] border-[#111111] rounded-[2px] overflow-hidden"
            >
              <AquariumFishOverlay
                gridRef={monthsGridRef}
                runtimeRef={aquariumRuntimeRef}
                enabled={activeMonthsCount > 0}
                monthKey={`${data.stateCode}-${data.year}`}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px bg-[#1A1A1A]">
                {data.months.map((m, idx) => (
                  <MonthLiquidBox
                    key={m.yearMonth}
                    stateCode={data.stateCode}
                    stateName={data.stateName}
                    month={m}
                    weightMaxCap={maxMonthScreened}
                    row={Math.floor(idx / 4)}
                    col={idx % 4}
                    aquariumRuntime={aquariumRuntimeRef}
                  />
                ))}
              </div>
            </div>
          </section>

          {/* Full-Width State Heatmap */}
          <ConsistencyHeatmap
            title={`${data.stateName} (${data.stateCode}) — Daily Follow-Up & Treatment Initiation Activity (${data.year})`}
            buckets={data.heatmap}
            year={data.year}
            availableYears={data.availableYears}
            onYearChange={handleYearChange}
            fallbackFullYearFunnel={{
              screened: stateCanonical.screened,
              suspected: stateCanonical.suspected,
              referred: stateCanonical.referred,
              diagnosed: stateCanonical.diagnosedTotal,
              linked: stateCanonical.linkedPatients,
              pendingFollowUp: stateCanonical.pendingFollowUp,
            }}
          />
        </main>
      </div>
    </MotionConfig>
  );
}
