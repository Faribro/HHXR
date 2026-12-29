"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowRight, X } from "lucide-react";
import type { HeatmapBucket, UndatedRecordsSummary } from "@/types/hhxr";
import { AVAILABLE_YEARS } from "@/lib/monthNav";
import {
  buildYearCalendarGrid,
  computeCascadeFunnel,
  computeQuartileScale,
  computeSqrtBarWidth,
  formatDmySlash,
  formatIstTooltipDate,
  formatIstUpperDate,
  formatPercentLabel,
  getCurrentIstDateIso,
  getHeatmapPalette,
  getMetricValue,
  WEEKDAY_LABELS,
  type CalendarGridCell,
  type CascadeFunnelCounts,
  type HeatmapMetric,
} from "@/lib/heatmapModel";

interface ConsistencyHeatmapProps {
  title: string;
  subtitle?: string;
  buckets: HeatmapBucket[];
  year: number;
  availableYears?: number[];
  yearScope?: "all" | number;
  onYearScopeChange?: (scope: "all" | number) => void;
  onYearChange?: (year: number) => void;
  onSelectDate?: (isoDate: string | null) => void;
  selectedDate?: string | null;
  stateCode?: string;
  fallbackFullYearFunnel?: Partial<CascadeFunnelCounts>;
  undatedSummary?: UndatedRecordsSummary;
  otherYearCount?: number;
}

const CELL_GAP_PX = 4;

export function ConsistencyHeatmap({
  title,
  subtitle,
  buckets,
  year,
  availableYears = [...AVAILABLE_YEARS],
  yearScope,
  onYearScopeChange,
  onYearChange,
  onSelectDate,
  selectedDate = null,
  stateCode,
  fallbackFullYearFunnel,
  undatedSummary,
  otherYearCount = 0,
}: ConsistencyHeatmapProps) {
  const router = useRouter();
  const params = useParams<{ state?: string }>();
  const resolvedState =
    stateCode || (typeof params?.state === "string" ? params.state : undefined);

  const [metric, setMetric] = useState<HeatmapMetric>("all");
  const [hoveredCell, setHoveredCell] = useState<CalendarGridCell | null>(null);
  const [hoveredStageKey, setHoveredStageKey] = useState<string | null>(null);
  const [internalSelectedDate, setInternalSelectedDate] = useState<string | null>(null);
  const activeScope: "all" | number = yearScope ?? year;
  const isAllScope = activeScope === "all";

  const activeSelectedDate = onSelectDate ? selectedDate : internalSelectedDate;
  const todayIst = useMemo(() => getCurrentIstDateIso(), []);
  const palette = useMemo(() => getHeatmapPalette(metric), [metric]);

  const setSelected = (nextDate: string | null) => {
    if (onSelectDate) {
      onSelectDate(nextDate);
    } else {
      setInternalSelectedDate(nextDate);
    }
  };

  // Pressing Escape clears selected day filter back to Full Year
  useEffect(() => {
    if (!activeSelectedDate) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelected(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const grid = useMemo(() => buildYearCalendarGrid(year), [year]);

  const bucketMap = useMemo(() => {
    const map = new Map<string, HeatmapBucket>();
    for (const b of buckets) {
      map.set(b.date, b);
    }
    return map;
  }, [buckets]);

  const funnel = useMemo(
    () =>
      computeCascadeFunnel(
        buckets,
        isAllScope ? "all" : year,
        activeSelectedDate,
        fallbackFullYearFunnel
      ),
    [buckets, isAllScope, year, activeSelectedDate, fallbackFullYearFunnel]
  );

  // Exact count of undated / out-of-year rows excluded from the rendered calendar grid
  const yearDatedFunnel = useMemo(
    () => computeCascadeFunnel(buckets, year, null),
    [buckets, year]
  );

  const excludedScreenedCount = useMemo(() => {
    if (typeof undatedSummary?.screened === "number") {
      return undatedSummary.screened + (isAllScope ? 0 : otherYearCount);
    }
    if (fallbackFullYearFunnel && typeof fallbackFullYearFunnel.screened === "number") {
      return Math.max(0, fallbackFullYearFunnel.screened - yearDatedFunnel.screened);
    }
    return 0;
  }, [undatedSummary, isAllScope, otherYearCount, fallbackFullYearFunnel, yearDatedFunnel.screened]);

  const excludedDiagnosedCount = useMemo(() => {
    if (typeof undatedSummary?.diagnosed === "number") {
      return undatedSummary.diagnosed;
    }
    if (fallbackFullYearFunnel && typeof fallbackFullYearFunnel.diagnosed === "number") {
      return Math.max(0, fallbackFullYearFunnel.diagnosed - yearDatedFunnel.diagnosed);
    }
    return 0;
  }, [undatedSummary, fallbackFullYearFunnel, yearDatedFunnel.diagnosed]);

  const quartile = useMemo(() => {
    const counts: number[] = [];
    for (const b of buckets) {
      if (b.date.startsWith(`${year}-`)) {
        counts.push(getMetricValue(b, metric));
      }
    }
    return computeQuartileScale(counts);
  }, [buckets, year, metric]);

  const handleCellSelect = (cell: CalendarGridCell) => {
    if (!cell.inYear) return;
    const nextDate = activeSelectedDate === cell.date ? null : cell.date;
    setSelected(nextDate);
    const bucket = bucketMap.get(cell.date);
    const val = getMetricValue(bucket, metric);
    if (resolvedState && nextDate && val > 0) {
      const ym = nextDate.slice(0, 7);
      router.push(`/dashboard/${encodeURIComponent(resolvedState)}/${ym}/${nextDate}`);
    }
  };

  const tooltipAlignStyle = (colIndex: number): React.CSSProperties => {
    if (colIndex <= 5) return { left: 0 };
    if (colIndex >= grid.colCount - 6) return { right: 0 };
    return { left: "50%", transform: "translateX(-50%)" };
  };

  const metricLabel = (count: number) => {
    if (metric === "screened") return count === 1 ? "screening" : "screenings";
    if (metric === "followUps") return count === 1 ? "follow-up" : "follow-ups";
    return count === 1 ? "record" : "records";
  };

  const metricButtons: Array<{
    key: HeatmapMetric;
    label: string;
    activeBg: string;
    activeText: string;
  }> = [
    { key: "all", label: "All", activeBg: "#EDE9FE", activeText: "#3730A3" },
    { key: "screened", label: "Screened", activeBg: "#D1FAE5", activeText: "#065F46" },
    { key: "followUps", label: "Follow-Ups", activeBg: "#FFE4E6", activeText: "#9F1239" },
  ];

  const isFollowUps = metric === "followUps";

  const hasDocRefData = funnel.referred > 0 || isAllScope;

  const funnelStages = [
    {
      key: "screened",
      label: "1. SCREENED",
      count: funnel.screened,
      bg: "#EAF4FF",
      labelColor: "#0369A1",
      subColor: "#0284C7",
      barFill: "#38BDF8",
      subNote: funnel.screened > 0 ? "100% baseline" : "No records",
      tooltip: funnel.screened > 0 ? "100% baseline intake records" : "No records in scope",
      widthPct: funnel.screened > 0 ? 100 : 0,
      accentLeft: false,
      highlightRing: false,
    },
    {
      key: "suspected",
      label: "2. SUSPECTED",
      count: funnel.suspected,
      bg: "#EEF2FF",
      labelColor: "#3730A3",
      subColor: "#4F46E5",
      barFill: "#6366F1",
      subNote: hasDocRefData
        ? `${formatPercentLabel(funnel.suspected, funnel.screened)} screened · ${funnel.referred.toLocaleString("en-IN")} referred`
        : `${formatPercentLabel(funnel.suspected, funnel.screened)} of screened`,
      tooltip: `${funnel.suspected.toLocaleString("en-IN")} suspected (${formatPercentLabel(funnel.suspected, funnel.screened)} of screened)${hasDocRefData ? ` · ${funnel.referred.toLocaleString("en-IN")} referred (${formatPercentLabel(funnel.referred, funnel.suspected)})` : ""}`,
      widthPct: computeSqrtBarWidth(funnel.suspected, funnel.screened),
      accentLeft: false,
      highlightRing: false,
    },
    {
      key: "diagnosed",
      label: "3. DIAGNOSED",
      count: funnel.diagnosed,
      bg: "#FEF9E6",
      labelColor: "#92400E",
      subColor: "#B45309",
      barFill: "#FBBF24",
      subNote: `${formatPercentLabel(funnel.diagnosed, funnel.suspected)} of suspected`,
      tooltip: `${funnel.diagnosed.toLocaleString("en-IN")} unique TB+/HIV+ (${formatPercentLabel(funnel.diagnosed, funnel.suspected)} of suspected)`,
      widthPct: computeSqrtBarWidth(funnel.diagnosed, funnel.screened),
      accentLeft: false,
      highlightRing: false,
    },
    {
      key: "linked",
      label: "4. LINKED / INITIATED",
      count: funnel.linked,
      bg: "#ECFDF5",
      labelColor: "#065F46",
      subColor: "#047857",
      barFill: "#34D399",
      subNote: `${formatPercentLabel(funnel.linked, funnel.diagnosed)} of diagnosed`,
      tooltip: `${funnel.linked.toLocaleString("en-IN")} initiated (${formatPercentLabel(funnel.linked, funnel.diagnosed)} of diagnosed)`,
      widthPct: computeSqrtBarWidth(funnel.linked, funnel.screened),
      accentLeft: false,
      highlightRing: false,
    },
    {
      key: "pending",
      label: "5. PENDING FOLLOW-UP",
      count: funnel.pendingFollowUp,
      bg: "#FFE4E6",
      labelColor: "#9F1239",
      subColor: "#BE123C",
      barFill: "#E11D48",
      subNote: `${formatPercentLabel(funnel.pendingFollowUp, funnel.suspected)} of suspected`,
      tooltip: `${funnel.pendingFollowUp.toLocaleString("en-IN")} pending (${formatPercentLabel(funnel.pendingFollowUp, funnel.suspected)} of suspected pool)`,
      widthPct: computeSqrtBarWidth(funnel.pendingFollowUp, funnel.screened),
      accentLeft: true,
      highlightRing: isFollowUps,
    },
  ];

  const hintText = activeSelectedDate
    ? "Click same tile or × to view full year"
    : isFollowUps
    ? "Click any red tile to inspect day"
    : "Click any green tile to inspect day";

  const hasAnyYearActivity = buckets.some(
    (b) => b.date.startsWith(`${year}-`) && b.count > 0
  );

  return (
    <section
      data-testid="activity-heatmap-card"
      style={{
        border: "2px solid #0F172A",
        backgroundColor: "#FFFFFF",
        boxShadow: "4px 4px 0 #0F172A",
      }}
      className="rounded-none"
    >
      {/* Flush Light Comic-Swiss Title Bar */}
      <div
        style={{
          backgroundColor: "#FFF8E6",
          borderBottom: "2px solid #0F172A",
        }}
        className="px-4 py-3 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="min-w-0">
          <h3 className="text-[13px] font-bold tracking-[0.04em] uppercase text-[#0F172A] leading-snug">
            {subtitle || title}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {/* Metric Toggle */}
          <div
            role="group"
            aria-label="Select heatmap metric"
            style={{
              border: "1.5px solid #0F172A",
              boxShadow: "2px 2px 0 #0F172A",
              backgroundColor: "#FFFFFF",
            }}
            className="inline-flex divide-x divide-[#0F172A]"
          >
            {metricButtons.map((btn) => {
              const active = metric === btn.key;
              return (
                <button
                  key={btn.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMetric(btn.key)}
                  style={{
                    backgroundColor: active ? btn.activeBg : "#FFFFFF",
                    color: active ? btn.activeText : "#334155",
                    fontWeight: active ? 700 : 600,
                  }}
                  className="px-2.5 py-1.5 text-[11px] whitespace-nowrap cursor-pointer transition-colors"
                >
                  {btn.label}
                </button>
              );
            })}
          </div>

          {/* Year Scope Toggle (All | 2026 | 2027) */}
          {(onYearScopeChange || onYearChange) && (
            <div
              role="group"
              aria-label="Select heatmap year"
              style={{
                border: "1.5px solid #0F172A",
                boxShadow: "2px 2px 0 #0F172A",
                backgroundColor: "#FFFFFF",
              }}
              className="inline-flex divide-x divide-[#0F172A]"
            >
              {onYearScopeChange && (
                <button
                  type="button"
                  aria-pressed={isAllScope}
                  onClick={() => {
                    setHoveredCell(null);
                    setSelected(null);
                    onYearScopeChange("all");
                  }}
                  style={{
                    backgroundColor: isAllScope ? "#0F172A" : "#FFFFFF",
                    color: isAllScope ? "#FFFFFF" : "#0F172A",
                  }}
                  className="px-3 py-1.5 text-[11px] font-bold leading-none cursor-pointer transition-colors"
                >
                  All
                </button>
              )}
              {availableYears.map((y) => {
                const active = !isAllScope && y === year;
                return (
                  <button
                    key={y}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setHoveredCell(null);
                      setSelected(null);
                      if (onYearScopeChange) {
                        onYearScopeChange(y);
                      } else if (onYearChange) {
                        onYearChange(y);
                      }
                    }}
                    style={{
                      backgroundColor: active ? "#0F172A" : "#FFFFFF",
                      color: active ? "#FFFFFF" : "#0F172A",
                    }}
                    className="px-3 py-1.5 text-[11px] font-bold tabular-nums leading-none cursor-pointer transition-colors"
                  >
                    {y}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 5-Stage Interactive Cascade Funnel Strip */}
      <div
        aria-live="polite"
        style={{ borderBottom: "1.5px solid #0F172A", backgroundColor: "#FFFFFF" }}
      >
        {/* Funnel Scope Sub-Bar — shows active day filter OR year-scope reconciliation badge & excluded rows note */}
        {(activeSelectedDate || !isAllScope || excludedScreenedCount > 0 || otherYearCount > 0) && (
          <div
            style={{ borderBottom: "1px solid #CBD5E1" }}
            className="min-h-[34px] px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 bg-white"
          >
            <div className="flex flex-wrap items-center gap-2">
              {activeSelectedDate ? (
                <>
                  <span className="font-mono text-[11px] font-bold tracking-[0.05em] uppercase text-[#0F172A]">
                    {formatIstUpperDate(activeSelectedDate)}
                  </span>

                  <button
                    type="button"
                    onClick={() => setSelected(null)}
                    style={{
                      backgroundColor: "#FFE4E6",
                      border: "1.25px solid #0F172A",
                      color: "#9F1239",
                    }}
                    className="inline-flex items-center gap-1 font-mono text-[10.5px] font-semibold px-2 py-0.5 cursor-pointer hover:bg-[#FECDD3] transition-colors"
                  >
                    <span>Filtered Day ×</span>
                  </button>
                </>
              ) : isAllScope ? (
                <span className="inline-flex items-center font-mono text-[10.5px] font-bold uppercase tracking-[0.04em] bg-[#ECFDF5] border border-[#059669] text-[#065F46] px-2 py-0.5 tabular-nums">
                  ALL RECORDS · MATCHES CASCADE TRAIN
                </span>
              ) : (
                <span className="inline-flex items-center font-mono text-[10.5px] font-bold uppercase tracking-[0.04em] bg-[#FEF3C7] border border-[#B45309] text-[#78350F] px-2 py-0.5 tabular-nums">
                  {year} ONLY · {funnel.screened.toLocaleString("en-IN")} of{" "}
                  {(fallbackFullYearFunnel?.screened ?? funnel.screened).toLocaleString("en-IN")} total
                </span>
              )}

              {!activeSelectedDate && (excludedScreenedCount > 0 || excludedDiagnosedCount > 0) && (
                <span className="font-mono text-[10.5px] text-[#64748B] tabular-nums">
                  {isAllScope
                    ? `${excludedScreenedCount.toLocaleString("en-IN")} undated${excludedDiagnosedCount > 0 ? ` (${excludedDiagnosedCount.toLocaleString("en-IN")} diagnosed)` : ""} included in KPIs; omitted from ${year} grid`
                    : `${excludedScreenedCount.toLocaleString("en-IN")} undated/other-year${excludedDiagnosedCount > 0 ? ` (${excludedDiagnosedCount.toLocaleString("en-IN")} diagnosed)` : ""} excluded from ${year} calendar grid`}
                </span>
              )}
            </div>

            {activeSelectedDate && (
              <span className="font-mono text-[11px] italic text-[#64748B]">
                {hintText}
              </span>
            )}
          </div>
        )}

        {/* 5 Connected Horizontal Cascade Stage Blocks */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-[#CBD5E1] overflow-visible">
          {funnelStages.map((stage, idx) => (
            <div
              key={stage.key}
              onMouseEnter={() => setHoveredStageKey(stage.key)}
              onMouseLeave={() => setHoveredStageKey(null)}
              style={{
                backgroundColor: stage.bg,
                boxShadow: stage.accentLeft
                  ? stage.highlightRing
                    ? "inset 4px 0 0 #E11D48, inset 0 0 0 2px #9F1239"
                    : "inset 4px 0 0 #E11D48"
                  : undefined,
                position: "relative",
              }}
              className="px-4 py-3 flex flex-col justify-between gap-2.5"
            >
              {/* Positioned hover tooltip anchored cleanly ABOVE card — never overlaps adjacent KPI numbers */}
              {hoveredStageKey === stage.key && (
                <div
                  role="tooltip"
                  className="hidden sm:block pointer-events-none absolute bottom-[calc(100%+6px)] left-1/2 -translate-x-1/2 z-40 whitespace-nowrap rounded-[2px] border-[1.5px] border-[#0F172A] bg-[#0F172A] px-2.5 py-1 font-mono text-[10.5px] font-semibold text-white shadow-[2px_2px_0_rgba(15,23,42,0.28)]"
                >
                  {stage.tooltip}
                </div>
              )}

              {/* Inline right-pointing chevron badge centered on divider at lg+ */}
              {idx < funnelStages.length - 1 && (
                <span
                  aria-hidden="true"
                  className="hidden lg:flex items-center justify-center w-5 h-5 rounded-full bg-white border border-[#CBD5E1] text-[#334155] absolute -right-[10.5px] top-1/2 -translate-y-1/2 z-10 pointer-events-none"
                >
                  <ArrowRight className="w-3 h-3 stroke-[2.25]" />
                </span>
              )}

              <div>
                <div
                  style={{ color: stage.labelColor }}
                  className="font-mono text-[10.5px] font-bold uppercase tracking-[0.06em]"
                >
                  {stage.label}
                </div>
                <div className="mt-1 font-mono tabular-nums text-[22px] font-bold text-[#0F172A] leading-none">
                  {stage.count.toLocaleString("en-IN")}
                </div>
                <div
                  style={{ color: stage.subColor }}
                  className="mt-1 font-mono text-[11px] font-medium tabular-nums"
                >
                  {stage.subNote}
                </div>
              </div>

              {/* Inked Horizontal Square-Root Progress Bar */}
              <div
                style={{
                  height: 6,
                  width: "100%",
                  backgroundColor: "#FFFFFF",
                  border: "1px solid #0F172A",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    height: "100%",
                    width: `${stage.widthPct}%`,
                    backgroundColor: stage.barFill,
                    transition: "width 220ms ease-out",
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Empty-year notice */}
      {!hasAnyYearActivity && (
        <div
          style={{
            backgroundColor: "#FFFDF5",
            borderBottom: "1px solid #E2E8F0",
            color: "#64748B",
          }}
          className="px-4 py-2 text-[11.5px] font-medium"
        >
          No screening activity recorded for {year}.
        </div>
      )}

      {/* Heatmap Matrix Body — explicit CSS Grid geometry */}
      <div className="px-4 pt-4 pb-4 overflow-x-auto">
        <div style={{ minWidth: 960 }}>
          {/* Month Header Row */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "38px minmax(0, 1fr)",
              columnGap: 10,
              marginBottom: 8,
            }}
          >
            <div style={{ position: "sticky", left: 0, zIndex: 10, backgroundColor: "#FFFFFF" }} />
            <div
              style={{
                display: "grid",
                gridTemplateColumns: `repeat(${grid.colCount}, minmax(0, 1fr))`,
                columnGap: CELL_GAP_PX,
              }}
            >
              {Array.from({ length: grid.colCount }).map((_, cIdx) => {
                const match = grid.monthPositions.find((m) => m.colIndex === cIdx);
                return (
                  <div
                    key={cIdx}
                    className="font-mono text-[10px] font-bold tracking-[0.06em] text-[#334155]"
                    style={{
                      height: 14,
                      lineHeight: "14px",
                      whiteSpace: "nowrap",
                      overflow: "visible",
                    }}
                  >
                    {match ? match.label : ""}
                  </div>
                );
              })}
            </div>
          </div>

          {/* All 7 Weekday Rows (MON–SUN) + 53 Equal-Width Week Columns */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "38px minmax(0, 1fr)",
              columnGap: 10,
              alignItems: "start",
            }}
          >
            {/* Sticky Left Y-Axis Labels (MON..SUN) */}
            <div
              style={{
                position: "sticky",
                left: 0,
                zIndex: 10,
                backgroundColor: "#FFFFFF",
                display: "grid",
                gridTemplateRows: "repeat(7, minmax(0, 1fr))",
                rowGap: CELL_GAP_PX,
                paddingRight: 2,
                alignSelf: "stretch",
              }}
            >
              {WEEKDAY_LABELS.map((label, idx) => (
                <div
                  key={label}
                  className="font-mono text-[10px] font-bold tracking-[0.06em]"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "flex-end",
                    lineHeight: "1",
                    color: idx === 6 ? "#9F1239" : "#475569",
                  }}
                >
                  {label}
                </div>
              ))}
            </div>

            {/* 53 Equal-Width Week Columns with 1:1 Perfect Square Cells */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: `repeat(${grid.colCount}, minmax(0, 1fr))`,
                columnGap: CELL_GAP_PX,
                position: "relative",
              }}
              onMouseLeave={() => setHoveredCell(null)}
            >
              {grid.weeks.map((col, cIdx) => {
                const hasDivider = grid.monthStartCols.has(cIdx);
                return (
                  <div
                    key={cIdx}
                    style={{
                      display: "grid",
                      gridTemplateRows: "repeat(7, auto)",
                      rowGap: CELL_GAP_PX,
                      position: "relative",
                    }}
                  >
                    {hasDivider && (
                      <span
                        aria-hidden="true"
                        style={{
                          position: "absolute",
                          left: -Math.ceil(CELL_GAP_PX / 2),
                          top: 0,
                          bottom: 0,
                          borderLeft: "1px dashed #CBD5E1",
                          pointerEvents: "none",
                        }}
                      />
                    )}
                    {col.map((cell) => {
                      if (!cell.inYear) {
                        return (
                          <div
                            key={cell.date}
                            aria-hidden="true"
                            style={{
                              width: "100%",
                              aspectRatio: "1 / 1",
                            }}
                          />
                        );
                      }

                      const bucket = bucketMap.get(cell.date);
                      const value = getMetricValue(bucket, metric);
                      const level = quartile.levelFor(value);
                      const swatch = palette.swatches[level];
                      const isToday = cell.date === todayIst;
                      const isSelected = activeSelectedDate === cell.date;
                      const isHovered = hoveredCell?.date === cell.date;
                      const isTopRows = cell.rowIndex <= 2;

                      return (
                        <div
                          key={cell.date}
                          style={{
                            position: "relative",
                            width: "100%",
                            aspectRatio: "1 / 1",
                            zIndex: isSelected ? 20 : isHovered ? 25 : undefined,
                          }}
                        >
                          <button
                            type="button"
                            tabIndex={0}
                            aria-pressed={isSelected}
                            aria-label={`${formatIstTooltipDate(cell.date)}: ${value} ${metricLabel(value)}`}
                            onMouseEnter={() => setHoveredCell(cell)}
                            onFocus={() => setHoveredCell(cell)}
                            onBlur={() => setHoveredCell(null)}
                            onClick={() => handleCellSelect(cell)}
                            style={{
                              display: "block",
                              width: "100%",
                              height: "100%",
                              padding: 0,
                              margin: 0,
                              borderRadius: 0,
                              backgroundColor: swatch.bg,
                              border: isToday
                                ? `2px solid ${palette.todayBorder}`
                                : `1px solid ${swatch.border}`,
                              boxShadow: isSelected
                                ? "0 0 0 2.5px #0F172A"
                                : undefined,
                              cursor: "pointer",
                              boxSizing: "border-box",
                            }}
                            className="focus:outline-none transition-transform hover:scale-110"
                          />

                          {isHovered && (
                            <div
                              role="tooltip"
                              style={{
                                position: "absolute",
                                zIndex: 30,
                                pointerEvents: "none",
                                whiteSpace: "nowrap",
                                backgroundColor: "#FFFFFF",
                                border: "1.5px solid #0F172A",
                                boxShadow: "3px 3px 0 #0F172A",
                                padding: "6px 10px",
                                ...(isTopRows
                                  ? { top: "calc(100% + 8px)" }
                                  : { bottom: "calc(100% + 8px)" }),
                                ...tooltipAlignStyle(cell.colIndex),
                              }}
                            >
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-[11px] font-bold text-[#0F172A] leading-tight">
                                  {formatIstTooltipDate(cell.date)}
                                </span>
                                <span
                                  style={{
                                    backgroundColor: palette.tooltipAccentBg,
                                    color: palette.tooltipAccentText,
                                  }}
                                  className="font-mono text-[9.5px] font-bold uppercase px-1.5 py-0.5 leading-none"
                                >
                                  {isFollowUps ? "Follow-Ups" : "Screened"}
                                </span>
                              </div>
                              <div className="text-[11px] font-semibold text-[#334155] tabular-nums mt-1">
                                {value.toLocaleString("en-IN")} {metricLabel(value)}
                              </div>
                              {bucket && (
                                <div className="font-mono text-[10px] text-[#64748B] tabular-nums mt-0.5">
                                  {(bucket.screened ?? bucket.count).toLocaleString("en-IN")} screened ·{" "}
                                  {(bucket.followUps ?? 0).toLocaleString("en-IN")} follow-ups
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Footer Legend Bar */}
      <div
        style={{
          backgroundColor: "#F5F2EA",
          borderTop: "1.5px solid #0F172A",
        }}
        className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2"
      >
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#475569]">
          <span>Click any active day to filter · IST (DD/MM/YYYY)</span>
          {activeSelectedDate && (
            <button
              type="button"
              onClick={() => setSelected(null)}
              style={{
                backgroundColor: "#FFE4E6",
                border: "1.25px solid #0F172A",
                color: "#9F1239",
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-semibold cursor-pointer hover:bg-[#FECDD3] transition-colors"
            >
              <span>Filter: {formatDmySlash(activeSelectedDate)}</span>
              <X className="w-3 h-3" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 text-[11px] font-mono text-[#475569]">
          <span>Less</span>
          <div className="flex items-center gap-1">
            {([0, 1, 2, 3, 4] as const).map((lvl) => (
              <span
                key={lvl}
                title={quartile.labels[lvl]}
                style={{
                  display: "inline-block",
                  width: 14,
                  height: 14,
                  backgroundColor: palette.swatches[lvl].bg,
                  border: `1px solid ${palette.swatches[lvl].border}`,
                  boxSizing: "border-box",
                }}
              />
            ))}
          </div>
          <span>More</span>
          <span
            aria-hidden="true"
            style={{ width: 1, height: 14, backgroundColor: "#CBD5E1", margin: "0 4px" }}
          />
          <span
            title={`Today in IST: ${todayIst}`}
            style={{
              display: "inline-block",
              width: 14,
              height: 14,
              backgroundColor: "#FFFFFF",
              border: `2px solid ${palette.todayBorder}`,
              boxSizing: "border-box",
            }}
          />
          <span>Today</span>
        </div>
      </div>
    </section>
  );
}
