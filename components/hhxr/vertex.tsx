"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { MotionConfig } from "framer-motion";
import { ArrowUpRight, X } from "lucide-react";
import type { DayMilestoneBucket, VertexCalendarPayload } from "@/types/hhxr";
import { getRelativeMinutesLabel } from "@/lib/dateUtils";
import {
  AVAILABLE_YEARS,
  buildPendingNotifications,
  formatMonthNavUrl,
  type ScopedNotificationInput,
} from "@/lib/monthNav";
import { TopHeader } from "./TopHeader";
import { MonthNavBar } from "./MonthNavBar";
import { CascadeKpiStrip, type CascadeStageFilter } from "./CascadeKpiStrip";
import { FooterBar } from "./FooterBar";
import { LiquidCellCanvas } from "./liquid/LiquidCellCanvas";
import { STRATA_PALETTE, type LiquidStageKey } from "./liquid/liquidMath";
import {
  AquariumFishOverlay,
  createAquariumRuntime,
  type AquariumRuntimeRef,
} from "./AquariumFishOverlay";

interface VertexProps {
  initialData: VertexCalendarPayload;
  routeStateParam?: string;
  showMonthSwitcher?: boolean;
  backHref?: string;
  backLabel?: string;
}

const WEEKDAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const;

const HATCH_STYLE: React.CSSProperties = {
  backgroundColor: "#FFFFFF",
  backgroundImage:
    "repeating-linear-gradient(-45deg, transparent, transparent 6px, rgba(17, 17, 17, 0.045) 6px, rgba(17, 17, 17, 0.045) 7px)",
};

const LEGEND_SWATCHES: Array<{ key: LiquidStageKey; label: string }> = [
  { key: "screened", label: "Screened" },
  { key: "referred", label: "Referred" },
  { key: "diagnosed", label: "Diagnosed" },
  { key: "tbTx", label: "TB Tx Initiated" },
  { key: "artTx", label: "ART Initiated" },
];

const STAGE_LABELS: Record<CascadeStageFilter, string> = {
  screened: "Total Screened",
  suspected: "Suspected",
  referred: "Referred",
  diagnosed: "Diagnosed",
  tbTx: "TB Treatment",
  artTx: "ART Initiated",
};

const STAGE_RING_COLORS: Record<CascadeStageFilter, string> = {
  screened: "#1E3A8A",
  suspected: "#D97706",
  referred: "#6D28D9",
  diagnosed: "#DC2626",
  tbTx: "#0284C7",
  artTx: "#16A34A",
};

function dayMatchesStage(
  d: DayMilestoneBucket,
  stage: CascadeStageFilter
): boolean {
  switch (stage) {
    case "screened":
      return d.screened > 0;
    case "suspected":
    case "referred":
      return d.referred > 0;
    case "diagnosed":
      return d.diagnosed > 0;
    case "tbTx":
      return d.tbInitiated > 0;
    case "artTx":
      return d.artInitiated > 0;
  }
}

interface ActiveLiquidDayCellProps {
  d: DayMilestoneBucket;
  href: string;
  monthLabel: string;
  selectedStage: CascadeStageFilter | null;
  row: number;
  col: number;
  aquariumRuntime: AquariumRuntimeRef;
}

function ActiveLiquidDayCell({
  d,
  href,
  monthLabel,
  selectedStage,
  row,
  col,
  aquariumRuntime,
}: ActiveLiquidDayCellProps) {
  const pointerRef = useRef({ active: false, normX: 0.5, velY: 0, pulse: 0 });
  const lastYRef = useRef<number | null>(null);

  const topmostIsDark = d.screened > 0;
  const isMatched = selectedStage ? dayMatchesStage(d, selectedStage) : false;
  const isDimmed = Boolean(selectedStage) && !isMatched;

  const ariaParts: string[] = [];
  if (d.screened > 0) ariaParts.push(`${d.screened} Screened`);
  if (d.referred > 0) ariaParts.push(`${d.referred} Referred`);
  if (d.diagnosed > 0) ariaParts.push(`${d.diagnosed} Diagnosed`);
  if (d.tbInitiated > 0) ariaParts.push(`${d.tbInitiated} TB Tx Initiated`);
  if (d.artInitiated > 0) ariaParts.push(`${d.artInitiated} ART Initiated`);
  const ariaLabel = `${monthLabel} ${d.day}: ${ariaParts.join(", ")} — open daily linelist`;

  const handlePointerMove = (e: React.PointerEvent<HTMLAnchorElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const prevY = lastYRef.current;
    const velY =
      prevY === null ? 0 : Math.max(-1.4, Math.min(1.4, (e.clientY - prevY) / 14));
    lastYRef.current = e.clientY;
    pointerRef.current.active = true;
    pointerRef.current.normX = normX;
    pointerRef.current.velY = velY;
  };

  const handlePointerLeave = () => {
    pointerRef.current.active = false;
    lastYRef.current = null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLAnchorElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width > 0) {
      pointerRef.current.normX = Math.max(
        0,
        Math.min(1, (e.clientX - rect.left) / rect.width)
      );
    }
    pointerRef.current.pulse = 1;
  };

  const headerContent = (
    <div className="flex items-start justify-between gap-2">
      <span
        className={`text-sm font-bold tabular-nums ${
          topmostIsDark
            ? "text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.35)]"
            : "text-[#111111]"
        }`}
      >
        {d.day}
      </span>

      <div className="flex items-center gap-1.5 pt-0.5">
        {d.pending > 0 && (
          <span
            title={`${d.pending} Pending Action`}
            className={`w-2 h-2 rounded-full border-[1.5px] bg-transparent shrink-0 ${
              topmostIsDark ? "border-white/90" : "border-[#111111]"
            }`}
          />
        )}
        <ArrowUpRight
          className={`w-3.5 h-3.5 shrink-0 opacity-0 group-hover:opacity-90 transition-opacity ${
            topmostIsDark ? "text-white" : "text-[#111111]"
          }`}
        />
      </div>
    </div>
  );

  return (
    <Link
      href={href}
      aria-label={ariaLabel}
      data-aquarium-cell={d.date}
      data-is-wet="true"
      data-row={row}
      data-col={col}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onPointerDown={handlePointerDown}
      className={`group relative block aspect-square w-full h-full min-w-0 overflow-hidden bg-white transition-opacity duration-200 ${
        isDimmed ? "opacity-35" : "opacity-100"
      }`}
    >
      <LiquidCellCanvas
        cellId={d.date}
        day={{
          screened: d.screened,
          referred: d.referred,
          diagnosed: d.diagnosed,
          tbInitiated: d.tbInitiated,
          artInitiated: d.artInitiated,
        }}
        pointerRef={pointerRef}
        headerContent={headerContent}
        aquariumRuntime={aquariumRuntime}
        aquariumCellKey={d.date}
      />
      {isMatched && selectedStage && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-20"
          style={{
            boxShadow: `inset 0 0 0 2.5px ${STAGE_RING_COLORS[selectedStage]}`,
          }}
        />
      )}
    </Link>
  );
}

export function VertexCalendar({
  initialData,
  routeStateParam,
  showMonthSwitcher = true,
  backHref,
  backLabel,
}: VertexProps) {
  const [data, setData] = useState<VertexCalendarPayload>(initialData);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isLoadingMonth, setIsLoadingMonth] = useState(false);
  const [selectedStage, setSelectedStage] = useState<CascadeStageFilter | null>(
    null
  );
  const [aquariumEnabled] = useState(true);
  const calendarGridRef = useRef<HTMLDivElement>(null);
  const aquariumRuntimeRef = useRef(createAquariumRuntime(true));
  const effectiveStateParam = routeStateParam || data.stateCode;

  // Clear cascade highlight on Escape
  useEffect(() => {
    if (!selectedStage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedStage(null);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [selectedStage]);

  const [currentYear, currentMonthNum] = useMemo(() => {
    const [y, m] = data.yearMonth.split("-").map(Number);
    return [y || 2026, m || 1];
  }, [data.yearMonth]);

  const activeDaysCount = useMemo(
    () =>
      data.days.filter(
        (d) =>
          d.screened > 0 ||
          d.referred > 0 ||
          d.diagnosed > 0 ||
          d.tbInitiated > 0 ||
          d.artInitiated > 0
      ).length,
    [data.days]
  );

  // Card 01 subtext: "<facilityCount> Facilit(y/ies) • <activeDays> Active Day(s)" when > 0
  const node1Subtext = useMemo(() => {
    const activeLabel = `${activeDaysCount} Active Day${activeDaysCount === 1 ? "" : "s"}`;
    const fac = data.facilityCount ?? 0;
    if (fac > 0) {
      return `${fac} ${fac === 1 ? "Facility" : "Facilities"} • ${activeLabel}`;
    }
    return activeLabel;
  }, [activeDaysCount, data.facilityCount]);

  // Operational Calendar Masthead Sub-Label
  const mastheadStatus = useMemo(() => {
    if (activeDaysCount === 0) return "NO ACTIVITY";
    const parts = [
      `${activeDaysCount} ACTIVE DAY${activeDaysCount === 1 ? "" : "S"}`,
    ];
    const tbPend = Math.max(0, data.kpis.tbPending);
    const artPend = Math.max(0, data.kpis.artPending);
    const refPend = Math.max(0, data.kpis.referred - data.kpis.documented);
    if (tbPend > 0) parts.push(`${tbPend} PENDING TB TX`);
    if (artPend > 0) parts.push(`${artPend} PENDING ART`);
    if (refPend > 0) parts.push(`${refPend} PENDING REFERRAL`);
    if (tbPend === 0 && artPend === 0 && refPend === 0) {
      parts.push("ALL LINKAGES INITIATED");
    }
    return parts.join(" • ");
  }, [activeDaysCount, data.kpis]);

  // Scoped Notification Bell items built from live pending actions
  const notifications = useMemo(() => {
    const inputs: ScopedNotificationInput[] = [];
    const byDateUrgency = new Map<string, ScopedNotificationInput>();

    for (const pa of data.pendingActions) {
      const urgency =
        pa.stepCode === "TB Tx"
          ? "tb_tx"
          : pa.stepCode === "ART"
          ? "art_tx"
          : "referral";
      const ym = pa.date ? pa.date.slice(0, 7) : data.yearMonth;
      const key = `${ym}|${pa.date || ""}|${urgency}`;
      const existing = byDateUrgency.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        byDateUrgency.set(key, {
          stateCode: data.stateCode,
          yearMonth: ym,
          date: pa.date || undefined,
          urgency,
          count: 1,
        });
      }
    }

    inputs.push(...byDateUrgency.values());
    return buildPendingNotifications(inputs, data.stateCode);
  }, [data.pendingActions, data.stateCode, data.yearMonth]);

  // Chunk calendar cells into 7-day rows for adaptive dry/active heights
  const calendarWeeks = useMemo(() => {
    const first = new Date(Date.UTC(currentYear, currentMonthNum - 1, 1));
    const dow = first.getUTCDay(); // 0 Sun .. 6 Sat
    const leadingCount = dow === 0 ? 6 : dow - 1;
    const prevMonthLastDay = new Date(
      Date.UTC(currentYear, currentMonthNum - 1, 0)
    ).getUTCDate();

    type Cell =
      | { kind: "outside"; key: string; day: number }
      | { kind: "current"; key: string; data: DayMilestoneBucket };

    const cells: Cell[] = [];
    for (let i = leadingCount - 1; i >= 0; i--) {
      const d = prevMonthLastDay - i;
      cells.push({ kind: "outside", key: `prev-${d}`, day: d });
    }
    for (const d of data.days) {
      cells.push({ kind: "current", key: d.date, data: d });
    }
    const remainder = cells.length % 7;
    if (remainder !== 0) {
      const trailingCount = 7 - remainder;
      for (let d = 1; d <= trailingCount; d++) {
        cells.push({ kind: "outside", key: `next-${d}`, day: d });
      }
    }

    const weeks: Array<{ key: string; cells: Cell[] }> = [];
    for (let i = 0; i < cells.length; i += 7) {
      weeks.push({
        key: `wk-${i / 7}`,
        cells: cells.slice(i, i + 7),
      });
    }
    return weeks;
  }, [currentYear, currentMonthNum, data.days]);

  const loadMonth = async (targetYearMonth: string) => {
    if (targetYearMonth === data.yearMonth) return;
    setIsLoadingMonth(true);
    setSelectedStage(null);
    try {
      const res = await fetch(
        `/api/v1/states/${encodeURIComponent(effectiveStateParam)}/calendar?month=${targetYearMonth}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        setData((await res.json()) as VertexCalendarPayload);
        if (typeof window !== "undefined") {
          window.history.replaceState(
            null,
            "",
            formatMonthNavUrl(effectiveStateParam, targetYearMonth)
          );
        }
      }
    } finally {
      setIsLoadingMonth(false);
    }
  };

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      await fetch("/api/v1/sync", { method: "POST" });
      const res = await fetch(
        `/api/v1/states/${encodeURIComponent(effectiveStateParam)}/calendar?month=${data.yearMonth}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        setData((await res.json()) as VertexCalendarPayload);
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const handleToggleStage = (stage: CascadeStageFilter) => {
    setSelectedStage((prev) => (prev === stage ? null : stage));
  };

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
          notifications={notifications}
        />

        <main className="flex-1 max-w-[1320px] w-full mx-auto px-4 sm:px-6 pt-3.5 pb-4">
          {/* Pass 13 Single-Row Swiss Architectural Navigation Bar */}
          {showMonthSwitcher && (
            <MonthNavBar
              routeStateParam={effectiveStateParam}
              stateCode={data.stateCode}
              stateName={data.stateName}
              yearMonth={data.yearMonth}
              availableYears={AVAILABLE_YEARS}
              monthlySeries={data.monthlySeries}
              selectedStage={selectedStage}
              isLoading={isLoadingMonth}
              backHref={backHref}
              backLabel={backLabel}
              onSelectMonth={(ym) => void loadMonth(ym)}
            />
          )}

          {/* 5-Stage Chamfered SmartArt Cascade Nodes (01–05) — Click to Highlight */}
          <CascadeKpiStrip
            kpis={data.kpis}
            screenedLabel="Total Screened"
            screenedSubtext={node1Subtext}
            selectedStage={selectedStage}
            onSelectStage={handleToggleStage}
          />

          {/* Framed Swiss Architectural White & Black-Line Liquid Glass Calendar */}
          <section className="w-full mt-4 bg-white border-[1.5px] border-[#111111] rounded-[2px] overflow-hidden">
            {/* Editorial Operational Header Bar */}
            <div className="px-5 py-3 border-b-[1.5px] border-[#111111] flex flex-wrap xl:flex-nowrap items-center justify-between gap-3 bg-white">
              <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                <h2 className="text-lg font-bold tracking-tight text-[#0A0A0A] leading-none whitespace-nowrap">
                  {data.monthLabel}
                </h2>
                <span
                  className="h-4 w-px bg-neutral-300 hidden sm:inline-block shrink-0"
                  aria-hidden="true"
                />
                <span className="text-[11px] font-semibold tracking-[0.06em] text-neutral-600 uppercase tabular-nums whitespace-nowrap">
                  {mastheadStatus}
                </span>

                {selectedStage && (
                  <button
                    type="button"
                    onClick={() => setSelectedStage(null)}
                    className="print:hidden inline-flex items-center gap-1 border border-[#0A0A0A] rounded-[2px] px-2 py-0.5 text-[11px] font-semibold text-[#0A0A0A] bg-white hover:bg-neutral-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>Filtered: {STAGE_LABELS[selectedStage]}</span>
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </div>

              {/* Single-Line Miniature Water-Band Swatch Legend */}
              <div className="flex flex-wrap lg:flex-nowrap items-center gap-3 text-[11px] font-medium text-neutral-700 whitespace-nowrap shrink-0">
                {LEGEND_SWATCHES.map((sw) => {
                  const pal = STRATA_PALETTE[sw.key];
                  return (
                    <span
                      key={sw.key}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <span
                        aria-hidden="true"
                        className="inline-block w-3.5 h-2 rounded-[2px] border border-black/15 shrink-0"
                        style={{
                          background: `linear-gradient(180deg, #FFFFFF 0%, ${pal.topHex} 22%, ${pal.midHex} 55%, ${pal.botHex} 100%)`,
                        }}
                      />
                      {sw.label}
                    </span>
                  );
                })}
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-2 h-2 rounded-full border-[1.5px] border-[#111111] bg-transparent shrink-0" />
                  Pending Action
                </span>
                <span className="text-[11px] text-neutral-500 hidden lg:inline ml-0.5 whitespace-nowrap">
                  Click date for linelist →
                </span>
              </div>
            </div>

            {/* Collapsed 1px Black-Line Grid with Strict 1:1 Aspect-Square Cells */}
            <div className="overflow-x-auto">
              <div ref={calendarGridRef} className="min-w-[980px] relative">
                <AquariumFishOverlay
                  gridRef={calendarGridRef}
                  runtimeRef={aquariumRuntimeRef}
                  enabled={aquariumEnabled}
                  monthKey={data.yearMonth}
                />
                {/* Weekday Header Row (slim) */}
                <div className="grid grid-cols-7 gap-px bg-[#1A1A1A] border-b-[1.5px] border-[#111111]">
                  {WEEKDAYS.map((wd) => (
                    <div
                      key={wd}
                      className="bg-white py-2.5 text-center text-[11px] font-semibold tracking-[0.1em] text-[#111111]"
                    >
                      {wd}
                    </div>
                  ))}
                </div>

                {/* Week Rows — every cell is a strict 1:1 square */}
                <div className="flex flex-col gap-px bg-[#1A1A1A]">
                  {calendarWeeks.map((week, weekIdx) => (
                    <div
                      key={week.key}
                      className="grid grid-cols-7 gap-px bg-[#1A1A1A] print-avoid-break"
                    >
                      {week.cells.map((cell, colIdx) => {
                        if (cell.kind === "outside") {
                          return (
                            <div
                              key={cell.key}
                              style={HATCH_STYLE}
                              className="aspect-square w-full h-full min-w-0 relative overflow-hidden p-3 select-none"
                            >
                              <span className="text-sm font-medium text-neutral-400 tabular-nums">
                                {cell.day}
                              </span>
                            </div>
                          );
                        }

                        const d = cell.data;
                        const hasActivity =
                          d.screened > 0 ||
                          d.referred > 0 ||
                          d.diagnosed > 0 ||
                          d.tbInitiated > 0 ||
                          d.artInitiated > 0;

                        if (!hasActivity) {
                          // Completely dry pure-white square cell (zero canvas mounted, no "0 Screened" text)
                          return (
                            <Link
                              key={cell.key}
                              href={`/dashboard/${data.stateCode}/${data.yearMonth}/${d.date}`}
                              aria-label={`${data.monthLabel} ${d.day}: No activity — open daily linelist`}
                              data-aquarium-cell={d.date}
                              data-is-wet="false"
                              data-row={weekIdx}
                              data-col={colIdx}
                              className="group aspect-square w-full h-full min-w-0 relative overflow-hidden p-3 bg-white hover:bg-neutral-50 transition-colors flex items-start justify-between"
                            >
                              <span className="text-sm font-semibold text-[#111111] tabular-nums">
                                {d.day}
                              </span>
                              <ArrowUpRight className="w-3.5 h-3.5 text-neutral-400 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                            </Link>
                          );
                        }

                        return (
                          <ActiveLiquidDayCell
                            key={cell.key}
                            d={d}
                            href={`/dashboard/${data.stateCode}/${data.yearMonth}/${d.date}`}
                            monthLabel={data.monthLabel}
                            selectedStage={selectedStage}
                            row={weekIdx}
                            col={colIdx}
                            aquariumRuntime={aquariumRuntimeRef}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        </main>

        <FooterBar />
      </div>
    </MotionConfig>
  );
}

export default VertexCalendar;
