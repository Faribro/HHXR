"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import type { MonthlySeriesPoint } from "@/types/hhxr";
import {
  AVAILABLE_YEARS,
  MONTH_ABBRS,
  MONTH_NAV_WAVE_SPECS,
  buildMonthNavWavePaths,
  buildYearSwitchMonth,
  formatMonthTitle,
  formatMonthsBackUrl,
  parseYearMonth,
  resolveAdjacentMonth,
  type MonthNavWaveBucket,
  type SparklineSeriesKey,
  type WaveSeriesKey,
} from "@/lib/monthNav";

export interface MonthNavBarProps {
  routeStateParam: string;
  stateCode: string;
  stateName: string;
  yearMonth: string; // "YYYY-MM"
  availableYears?: readonly number[];
  monthlySeries?: readonly MonthlySeriesPoint[];
  selectedStage?: WaveSeriesKey | SparklineSeriesKey | null;
  isLoading?: boolean;
  backHref?: string;
  backLabel?: string;
  onSelectMonth: (targetYearMonth: string) => void;
}

const SHORT_TITLE_MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

const LABEL_BAND_HEIGHT_PX = 30;
const WAVE_BAND_HEIGHT_PX = 62;
const MIN_MONTH_COL_PX = 54;
const MIN_RAIL_WIDTH_PX = MIN_MONTH_COL_PX * 12; // 648px

function normalizeSelectedStage(
  stage: MonthNavBarProps["selectedStage"]
): WaveSeriesKey | null {
  if (!stage) return null;
  if (stage === "tbTx") return "tbTreatment";
  if (stage === "artTx") return "artInitiated";
  return stage;
}

function toWaveBucket(pt: MonthlySeriesPoint): MonthNavWaveBucket {
  // Backward-compatible mapping when an older payload only carries referred
  const hasExplicitSuspected = typeof pt.suspected === "number";
  return {
    ym: pt.ym,
    screened: pt.screened ?? 0,
    suspected: hasExplicitSuspected ? (pt.suspected ?? 0) : (pt.referred ?? 0),
    referred: hasExplicitSuspected ? (pt.referred ?? 0) : 0,
    diagnosed: pt.diagnosed ?? 0,
    tbTreatment: pt.tbTx ?? 0,
    artInitiated: pt.artTx ?? 0,
  };
}

function buildMonthAriaLabel(bucket: MonthNavWaveBucket): string {
  const title = formatMonthTitle(bucket.ym);
  const parts: string[] = [];
  if (bucket.screened > 0) parts.push(`${bucket.screened.toLocaleString("en-IN")} screened`);
  if (bucket.suspected > 0) parts.push(`${bucket.suspected.toLocaleString("en-IN")} suspected`);
  if (bucket.referred > 0) parts.push(`${bucket.referred.toLocaleString("en-IN")} referred`);
  if (bucket.diagnosed > 0) parts.push(`${bucket.diagnosed.toLocaleString("en-IN")} diagnosed`);
  if (bucket.tbTreatment > 0) parts.push(`${bucket.tbTreatment.toLocaleString("en-IN")} TB treatment`);
  if (bucket.artInitiated > 0) parts.push(`${bucket.artInitiated.toLocaleString("en-IN")} ART initiated`);
  return parts.length > 0 ? `${title}: ${parts.join(", ")}` : `${title}: no activity`;
}

export function MonthNavBar({
  routeStateParam,
  stateCode,
  stateName,
  yearMonth,
  availableYears = AVAILABLE_YEARS,
  monthlySeries,
  selectedStage = null,
  isLoading = false,
  backHref,
  backLabel,
  onSelectMonth,
}: MonthNavBarProps) {
  const prefersReducedMotion = useReducedMotion();
  const uid = useId().replace(/:/g, "");
  const navyGradId = `wave-navy-${uid}`;

  const parsed = parseYearMonth(yearMonth) || {
    year: availableYears[0] ?? 2026,
    month: 1,
  };
  const currentYear = parsed.year;
  const currentMonth = parsed.month;
  const activeIndex = currentMonth - 1;
  const activeFilterKey = normalizeSelectedStage(selectedStage);

  const [yearMenuOpen, setYearMenuOpen] = useState(false);
  const [focusedYearIdx, setFocusedYearIdx] = useState(() =>
    Math.max(0, availableYears.indexOf(currentYear))
  );
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [railWidth, setRailWidth] = useState(0);

  const yearMenuRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);

  const prevYm = useMemo(
    () => resolveAdjacentMonth(yearMonth, -1, availableYears),
    [availableYears, yearMonth]
  );
  const nextYm = useMemo(
    () => resolveAdjacentMonth(yearMonth, 1, availableYears),
    [availableYears, yearMonth]
  );

  // Normalized 12-month buckets aligned strictly to currentYear (JAN..DEC)
  const waveBuckets = useMemo<MonthNavWaveBucket[]>(() => {
    const byYm = new Map<string, MonthNavWaveBucket>();
    for (const pt of monthlySeries || []) {
      byYm.set(pt.ym, toWaveBucket(pt));
    }
    return Array.from({ length: 12 }, (_, idx) => {
      const ym = `${currentYear}-${String(idx + 1).padStart(2, "0")}`;
      return (
        byYm.get(ym) || {
          ym,
          screened: 0,
          suspected: 0,
          referred: 0,
          diagnosed: 0,
          tbTreatment: 0,
          artInitiated: 0,
        }
      );
    });
  }, [currentYear, monthlySeries]);

  // Measure rail width dynamically for pixel-exact node alignment across viewports
  useEffect(() => {
    const el = railRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setRailWidth(Math.round(w));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const svgWidth = Math.max(MIN_RAIL_WIDTH_PX, railWidth || 720);
  const geometry = useMemo(
    () =>
      buildMonthNavWavePaths(
        waveBuckets,
        svgWidth,
        WAVE_BAND_HEIGHT_PX,
        6,
        8
      ),
    [waveBuckets, svgWidth]
  );

  // Sync highlighted option index when opening menu or changing year
  useEffect(() => {
    setFocusedYearIdx(Math.max(0, availableYears.indexOf(currentYear)));
  }, [availableYears, currentYear, yearMenuOpen]);

  // Close year popover on outside mousedown or Escape
  useEffect(() => {
    if (!yearMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (yearMenuRef.current && !yearMenuRef.current.contains(e.target as Node)) {
        setYearMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setYearMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [yearMenuOpen]);

  const handleYearTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!yearMenuOpen) {
        setYearMenuOpen(true);
      } else {
        setFocusedYearIdx((i) => (i + 1) % availableYears.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!yearMenuOpen) {
        setYearMenuOpen(true);
      } else {
        setFocusedYearIdx(
          (i) => (i - 1 + availableYears.length) % availableYears.length
        );
      }
    } else if (e.key === "Enter" && yearMenuOpen) {
      e.preventDefault();
      const targetYear = availableYears[focusedYearIdx];
      if (targetYear !== undefined) {
        handleSelectYear(targetYear);
      }
    }
  };

  const handleSelectYear = (targetYear: number) => {
    setYearMenuOpen(false);
    const next = buildYearSwitchMonth(yearMonth, targetYear, availableYears);
    if (next && next !== yearMonth) {
      onSelectMonth(next);
    }
  };

  const resolvedBackHref =
    backHref || formatMonthsBackUrl(routeStateParam, currentYear);

  const springTransition = prefersReducedMotion
    ? { duration: 0 }
    : { type: "spring" as const, stiffness: 360, damping: 34, mass: 0.9 };

  const hoveredBucket = hoveredIdx !== null ? waveBuckets[hoveredIdx] : null;
  const hoveredHasActivity = hoveredBucket
    ? hoveredBucket.screened > 0 ||
      hoveredBucket.suspected > 0 ||
      hoveredBucket.referred > 0 ||
      hoveredBucket.diagnosed > 0 ||
      hoveredBucket.tbTreatment > 0 ||
      hoveredBucket.artInitiated > 0
    : false;

  const getSeriesOpacity = (key: WaveSeriesKey) => {
    if (!activeFilterKey) return 1;
    return activeFilterKey === key ? 1 : 0.18;
  };

  const getSeriesStrokeWidth = (key: WaveSeriesKey, baseWidth: number) => {
    if (!activeFilterKey) return baseWidth;
    return activeFilterKey === key ? baseWidth + 0.5 : baseWidth;
  };

  const flipTooltipLeft = hoveredIdx !== null && hoveredIdx >= 9;

  return (
    <div className="relative w-full mb-6" data-testid="month-nav-bar">
      <nav
        aria-label="Month and year navigation"
        className="w-full bg-white rounded-none flex flex-col lg:flex-row lg:items-stretch"
        style={{
          border: "2px solid #0F172A",
          boxShadow: "3px 3px 0 #0F172A",
        }}
      >
        {/* Row 1 (mobile/tablet) / Zones 1 & 2 (desktop) */}
        <div
          className="flex items-stretch h-11 lg:h-auto shrink-0 border-b-2 lg:border-b-0 lg:border-r-2 border-[#0F172A]"
          style={{ backgroundColor: "#FFFDF7" }}
        >
          {/* Zone 1 — Back Link (← MONTHS) */}
          <Link
            href={resolvedBackHref}
            className="shrink-0 px-3 flex items-center gap-1.5 whitespace-nowrap text-[#0F172A] border-r border-[#0F172A] hover:bg-[#FFF8E6] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F172A]"
          >
            <ArrowLeft
              className="w-3.5 h-3.5 shrink-0"
              strokeWidth={2.5}
              aria-hidden="true"
            />
            <span className="text-[11px] font-extrabold tracking-[0.07em] uppercase">
              {backLabel || "Months"}
            </span>
          </Link>

          {/* Zone 2 — State Label & Inline Year Dropdown */}
          <div
            ref={yearMenuRef}
            className="relative flex-1 min-w-0 px-3.5 xl:px-4 flex items-center gap-2 whitespace-nowrap"
          >
            <span className="text-[12px] font-extrabold tracking-[0.03em] text-[#0F172A] uppercase truncate min-[1100px]:overflow-visible min-[1100px]:text-clip">
              {stateName} ({stateCode})
            </span>
            <span
              className="text-[#0F172A] font-bold text-sm select-none shrink-0"
              aria-hidden="true"
            >
              •
            </span>

            <button
              type="button"
              onClick={() => setYearMenuOpen((o) => !o)}
              onKeyDown={handleYearTriggerKeyDown}
              aria-haspopup="listbox"
              aria-expanded={yearMenuOpen}
              aria-label={`Select year, currently ${currentYear}`}
              className="inline-flex items-center gap-1 text-[12px] font-extrabold tabular-nums text-[#0F172A] hover:opacity-75 transition-opacity cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A] rounded-none"
            >
              <span>{currentYear}</span>
              <svg
                viewBox="0 0 10 6"
                className="w-2.5 h-2.5 fill-[#0F172A] shrink-0"
                aria-hidden="true"
              >
                <path d="M0 0h10L5 6z" />
              </svg>
            </button>

            {isLoading && (
              <Loader2
                className="w-3.5 h-3.5 animate-spin text-[#0F172A] ml-auto shrink-0"
                aria-label="Loading month"
              />
            )}

            {yearMenuOpen && (
              <ul
                role="listbox"
                aria-label="Available years"
                className="absolute left-3.5 xl:left-4 top-full mt-1 z-50 min-w-[110px] bg-white rounded-none"
                style={{
                  border: "2px solid #0F172A",
                  boxShadow: "3px 3px 0 #0F172A",
                }}
              >
                {availableYears.map((y, idx) => {
                  const isSelected = y === currentYear;
                  const isFocused = idx === focusedYearIdx;
                  return (
                    <li key={y} role="option" aria-selected={isSelected}>
                      <button
                        type="button"
                        onMouseEnter={() => setFocusedYearIdx(idx)}
                        onClick={() => handleSelectYear(y)}
                        className={`w-full text-left px-3.5 py-2 text-[12px] font-extrabold tabular-nums transition-colors cursor-pointer ${
                          isSelected
                            ? "bg-[#0F172A] text-white"
                            : isFocused
                            ? "bg-[#FFF8E6] text-[#0F172A]"
                            : "text-[#0F172A] hover:bg-[#FFF8E6]"
                        }`}
                      >
                        {y}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Row 2 (mobile/tablet) / Zones 3, 4 (6-Series Wave Rail + JAN-DEC), & 5 */}
        <div
          className="flex items-stretch flex-1 min-w-0"
          style={{ height: `${LABEL_BAND_HEIGHT_PX + WAVE_BAND_HEIGHT_PX}px` }}
        >
          {/* Zone 3 — Previous Month Stepper (‹) */}
          <button
            type="button"
            onClick={() => prevYm && onSelectMonth(prevYm)}
            disabled={!prevYm}
            aria-disabled={!prevYm}
            aria-label={
              prevYm
                ? `Previous month: ${formatMonthTitle(prevYm)}`
                : "No earlier month available"
            }
            title={prevYm ? formatMonthTitle(prevYm) : "Earliest available month"}
            className={`shrink-0 w-9 flex items-center justify-center border-r border-[#0F172A] transition-colors ${
              prevYm
                ? "text-[#0F172A] hover:bg-[#FFF8E6] cursor-pointer bg-white"
                : "text-[#94A3B8] cursor-not-allowed bg-white"
            }`}
          >
            <ChevronLeft
              className="w-4 h-4 shrink-0"
              strokeWidth={2.5}
              aria-hidden="true"
            />
          </button>

          {/* Zone 4 — Scrollable wrapper on narrow screens (min 54px per month) */}
          <div
            className="relative flex-1 min-w-0 overflow-x-auto overflow-y-visible bg-white"
            onMouseLeave={() => setHoveredIdx(null)}
          >
            <div
              ref={railRef}
              className="relative w-full h-full"
              style={{ minWidth: `${MIN_RAIL_WIDTH_PX}px` }}
            >
              {/* Background Column Cream Wash & Vertical Gridlines (z-0) */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-0"
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(12, minmax(0, 1fr))",
                }}
              >
                {MONTH_ABBRS.map((abbr, idx) => {
                  const isActive = idx === activeIndex;
                  const isHovered = hoveredIdx === idx && !isActive;
                  return (
                    <div
                      key={`col-bg-${abbr}`}
                      style={{
                        backgroundColor: isActive
                          ? "#FFF8E6"
                          : isHovered
                          ? "#F8FAFC"
                          : "#FFFFFF",
                        borderRight:
                          idx < 11 ? "1px solid #E2E8F0" : undefined,
                      }}
                    />
                  );
                })}
              </div>

              {/* TOP BAND (30px): Bold JAN–DEC Labels — STRICTLY ABOVE Wave Canvas */}
              <div
                className="relative z-20"
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(12, minmax(0, 1fr))",
                  height: `${LABEL_BAND_HEIGHT_PX}px`,
                  borderBottom: "1px solid #E2E8F0",
                }}
              >
                {MONTH_ABBRS.map((abbr, idx) => {
                  const bucket = waveBuckets[idx];
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={bucket.ym}
                      type="button"
                      onClick={() => {
                        if (!isActive) onSelectMonth(bucket.ym);
                      }}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onFocus={() => setHoveredIdx(idx)}
                      onBlur={() => setHoveredIdx(null)}
                      aria-current={isActive ? "page" : undefined}
                      aria-label={buildMonthAriaLabel(bucket)}
                      className="relative flex flex-col items-center justify-center whitespace-nowrap rounded-none bg-transparent cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F172A]"
                      style={{
                        fontSize: "11px",
                        fontWeight: isActive ? 800 : 700,
                        letterSpacing: "0.05em",
                        color: isActive ? "#0F172A" : "#334155",
                      }}
                    >
                      <span>{abbr}</span>
                      {isActive && (
                        <span
                          aria-hidden="true"
                          style={{
                            position: "absolute",
                            bottom: "4px",
                            height: "2px",
                            width: "22px",
                            backgroundColor: "#0F172A",
                          }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* LOWER BAND (62px): Dedicated 6-Series Wave Canvas (zero dot-to-underline collision) */}
              <div
                className="relative w-full"
                style={{ height: `${WAVE_BAND_HEIGHT_PX}px` }}
              >
                <svg
                  aria-hidden="true"
                  data-testid="month-nav-wave-svg"
                  width={svgWidth}
                  height={WAVE_BAND_HEIGHT_PX}
                  viewBox={`0 0 ${svgWidth} ${WAVE_BAND_HEIGHT_PX}`}
                  preserveAspectRatio="none"
                  className="pointer-events-none block w-full h-full relative z-10 overflow-visible"
                >
                  <defs>
                    <linearGradient id={navyGradId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#1E3A8A" stopOpacity="0.16" />
                      <stop offset="100%" stopColor="#1E3A8A" stopOpacity="0.01" />
                    </linearGradient>
                  </defs>

                  {/* Quiet Shared Baseline Hairline */}
                  <line
                    x1={0}
                    y1={geometry.baselineY}
                    x2={svgWidth}
                    y2={geometry.baselineY}
                    stroke="#CBD5E1"
                    strokeWidth={1}
                  />

                  {geometry.hasAnyData &&
                    MONTH_NAV_WAVE_SPECS.map((spec) => {
                      const s = geometry.series[spec.key];
                      const opacity = getSeriesOpacity(spec.key);
                      const sw = getSeriesStrokeWidth(spec.key, spec.strokeWidth);
                      return (
                        <g
                          key={spec.key}
                          data-series={spec.key}
                          style={{ opacity, transition: "opacity 180ms ease" }}
                        >
                          {spec.hasAreaFill && s.maxVal > 0 && (
                            <motion.path
                              initial={false}
                              animate={{ d: s.spline.areaPath }}
                              transition={springTransition}
                              fill={`url(#${navyGradId})`}
                            />
                          )}
                          <motion.path
                            initial={false}
                            animate={{ d: s.spline.linePath }}
                            transition={springTransition}
                            fill="none"
                            stroke={spec.color}
                            strokeWidth={sw}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          {s.vertices.map((node, idx) =>
                            node.count > 0 ? (
                              <circle
                                key={`dot-${spec.key}-${idx}`}
                                cx={node.x}
                                cy={node.y}
                                r={
                                  idx === activeIndex
                                    ? spec.activeNodeRadius
                                    : spec.nodeRadius
                                }
                                fill={spec.color}
                                stroke="#FFFFFF"
                                strokeWidth={idx === activeIndex ? 1.5 : 1.1}
                              />
                            ) : null
                          )}
                        </g>
                      );
                    })}
                </svg>

                {/* Invisible interactive hit columns across wave band for hover + click */}
                <div
                  className="absolute inset-0 z-20"
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(12, minmax(0, 1fr))",
                  }}
                >
                  {MONTH_ABBRS.map((abbr, idx) => {
                    const bucket = waveBuckets[idx];
                    const isActive = idx === activeIndex;
                    return (
                      <div
                        key={`hit-${abbr}`}
                        onMouseEnter={() => setHoveredIdx(idx)}
                        onClick={() => {
                          if (!isActive) onSelectMonth(bucket.ym);
                        }}
                        className="h-full cursor-pointer"
                      />
                    );
                  })}
                </div>
              </div>

              {/* Sliding 2px Matte-Black Active Compartment Frame (top to bottom of both bands) */}
              <motion.div
                data-testid="active-month-border"
                aria-hidden="true"
                initial={false}
                animate={{ x: `${activeIndex * 100}%` }}
                transition={springTransition}
                style={{
                  width: `${100 / 12}%`,
                  border: "2px solid #0F172A",
                }}
                className="pointer-events-none absolute inset-y-0 left-0 z-30"
              />
            </div>
          </div>

          {/* Zone 5 — Next Month Stepper (›) */}
          <button
            type="button"
            onClick={() => nextYm && onSelectMonth(nextYm)}
            disabled={!nextYm}
            aria-disabled={!nextYm}
            aria-label={
              nextYm
                ? `Next month: ${formatMonthTitle(nextYm)}`
                : "No later month available"
            }
            title={nextYm ? formatMonthTitle(nextYm) : "Latest available month"}
            className={`shrink-0 w-9 flex items-center justify-center border-l border-[#0F172A] transition-colors ${
              nextYm
                ? "text-[#0F172A] hover:bg-[#FFF8E6] cursor-pointer bg-white"
                : "text-[#94A3B8] cursor-not-allowed bg-white"
            }`}
          >
            <ChevronRight
              className="w-4 h-4 shrink-0"
              strokeWidth={2.5}
              aria-hidden="true"
            />
          </button>
        </div>
      </nav>

      {/* Comic-Framed Hover/Focus Tooltip — rendered outside overflow-x-auto so it never clips */}
      {hoveredBucket && hoveredIdx !== null && (
        <div
          role="tooltip"
          data-testid="month-nav-tooltip"
          className="pointer-events-none absolute z-50 bg-white rounded-none px-3 py-2 text-[11px] tabular-nums"
          style={{
            top: "100%",
            marginTop: "6px",
            ...(flipTooltipLeft
              ? { right: `${Math.max(4, Math.min(60, ((12 - hoveredIdx) / 12) * 64))}%` }
              : { right: "40px" }),
            minWidth: "194px",
            border: "2px solid #0F172A",
            boxShadow: "3px 3px 0 #0F172A",
          }}
        >
          <div className="font-extrabold text-[#0F172A] tracking-[0.03em] pb-1 mb-1 border-b border-[#E2E8F0]">
            {SHORT_TITLE_MONTHS[hoveredIdx].toUpperCase()} {currentYear}
          </div>
          {!hoveredHasActivity ? (
            <div className="text-[#64748B] font-medium py-0.5">
              No activity recorded
            </div>
          ) : (
            <div className="space-y-0.5">
              {MONTH_NAV_WAVE_SPECS.map((spec) => (
                <div
                  key={spec.key}
                  className="flex items-center justify-between gap-4"
                >
                  <span className="inline-flex items-center gap-1.5 text-[#334155] font-semibold">
                    <span
                      aria-hidden="true"
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: spec.color }}
                    />
                    {spec.label}
                  </span>
                  <span className="font-extrabold text-[#0F172A]">
                    {hoveredBucket[spec.key].toLocaleString("en-IN")}
                  </span>
                </div>
              ))}
            </div>
          )}
          <div className="mt-1.5 pt-1 border-t border-[#E2E8F0] text-[9.5px] font-medium text-[#64748B] leading-tight">
            Normalized wave height · exact counts on hover
          </div>
        </div>
      )}
    </div>
  );
}
