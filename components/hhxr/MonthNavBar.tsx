"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import type { MonthlySeriesPoint } from "@/types/hhxr";
import {
  AVAILABLE_YEARS,
  MONTH_ABBRS,
  buildYearSwitchMonth,
  computeMultiSeriesSparklineGeometry,
  formatMonthTitle,
  formatMonthsBackUrl,
  parseYearMonth,
  resolveAdjacentMonth,
  type SparklineSeriesKey,
} from "@/lib/monthNav";

export interface MonthNavBarProps {
  routeStateParam: string;
  stateCode: string;
  stateName: string;
  yearMonth: string; // "YYYY-MM"
  availableYears?: readonly number[];
  monthlySeries?: readonly MonthlySeriesPoint[];
  selectedStage?: SparklineSeriesKey | null;
  isLoading?: boolean;
  backHref?: string;
  backLabel?: string;
  onSelectMonth: (targetYearMonth: string) => void;
}

const SHORT_TITLE_MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

const PLOT_HEIGHT_PX = 42;

interface SeriesStyleConfig {
  key: SparklineSeriesKey;
  label: string;
  color: string;
  strokeWidth: number;
  hasAreaFill: boolean;
}

// Render order (bottom -> top): Screened, Suspected, Diagnosed, TB Treatment, ART Initiated
const SERIES_CONFIG: readonly SeriesStyleConfig[] = [
  {
    key: "screened",
    label: "Screened",
    color: "#1E3A8A",
    strokeWidth: 2,
    hasAreaFill: true,
  },
  {
    key: "referred",
    label: "Suspected",
    color: "#D97706",
    strokeWidth: 1.6,
    hasAreaFill: false,
  },
  {
    key: "diagnosed",
    label: "Diagnosed",
    color: "#DC2626",
    strokeWidth: 1.5,
    hasAreaFill: false,
  },
  {
    key: "tbTx",
    label: "TB Tx",
    color: "#0EA5E9",
    strokeWidth: 1.5,
    hasAreaFill: false,
  },
  {
    key: "artTx",
    label: "ART",
    color: "#16A34A",
    strokeWidth: 1.4,
    hasAreaFill: false,
  },
];

function buildMonthAriaLabel(pt: MonthlySeriesPoint): string {
  const title = formatMonthTitle(pt.ym);
  const parts: string[] = [];
  if (pt.screened > 0) parts.push(`${pt.screened.toLocaleString("en-IN")} screened`);
  if (pt.referred > 0) parts.push(`${pt.referred.toLocaleString("en-IN")} suspected`);
  if (pt.diagnosed > 0) parts.push(`${pt.diagnosed.toLocaleString("en-IN")} diagnosed`);
  if (pt.tbTx > 0) parts.push(`${pt.tbTx.toLocaleString("en-IN")} TB treatment`);
  if (pt.artTx > 0) parts.push(`${pt.artTx.toLocaleString("en-IN")} ART initiated`);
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
  const navyGradId = `spark-navy-${uid}`;

  const parsed = parseYearMonth(yearMonth) || {
    year: availableYears[0] ?? 2026,
    month: 1,
  };
  const currentYear = parsed.year;
  const currentMonth = parsed.month;
  const activeIndex = currentMonth - 1;

  const [yearMenuOpen, setYearMenuOpen] = useState(false);
  const [focusedYearIdx, setFocusedYearIdx] = useState(() =>
    Math.max(0, availableYears.indexOf(currentYear))
  );
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [zone4Width, setZone4Width] = useState(0);

  const yearMenuRef = useRef<HTMLDivElement>(null);
  const zone4Ref = useRef<HTMLDivElement>(null);

  const prevYm = useMemo(
    () => resolveAdjacentMonth(yearMonth, -1, availableYears),
    [availableYears, yearMonth]
  );
  const nextYm = useMemo(
    () => resolveAdjacentMonth(yearMonth, 1, availableYears),
    [availableYears, yearMonth]
  );

  // Normalized 12-month array aligned to currentYear
  const series12 = useMemo<MonthlySeriesPoint[]>(() => {
    const byYm = new Map<string, MonthlySeriesPoint>();
    for (const pt of monthlySeries || []) {
      byYm.set(pt.ym, pt);
    }
    return Array.from({ length: 12 }, (_, idx) => {
      const ym = `${currentYear}-${String(idx + 1).padStart(2, "0")}`;
      return (
        byYm.get(ym) || {
          ym,
          screened: 0,
          referred: 0,
          diagnosed: 0,
          tbTx: 0,
          artTx: 0,
        }
      );
    });
  }, [currentYear, monthlySeries]);

  // Measure Zone 4 width dynamically for pixel-exact vertex alignment across viewports
  useEffect(() => {
    const el = zone4Ref.current;
    if (!el) return;
    const measure = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setZone4Width(Math.round(w));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const svgWidth = zone4Width || 720;
  const geometry = useMemo(
    () =>
      computeMultiSeriesSparklineGeometry(
        series12,
        svgWidth,
        PLOT_HEIGHT_PX,
        8,
        4
      ),
    [series12, svgWidth]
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

  const hoveredPoint = hoveredIdx !== null ? series12[hoveredIdx] : null;
  const hoveredHasActivity = hoveredPoint
    ? hoveredPoint.screened > 0 ||
      hoveredPoint.referred > 0 ||
      hoveredPoint.diagnosed > 0 ||
      hoveredPoint.tbTx > 0 ||
      hoveredPoint.artTx > 0
    : false;

  const getSeriesOpacity = (key: SparklineSeriesKey) => {
    if (!selectedStage) return 1;
    return selectedStage === key ? 1 : 0.18;
  };

  const getSeriesStrokeWidth = (cfg: SeriesStyleConfig) => {
    if (!selectedStage) return cfg.strokeWidth;
    return selectedStage === cfg.key ? cfg.strokeWidth + 0.5 : cfg.strokeWidth;
  };

  return (
    <div className="relative w-full mb-6">
      <nav
        aria-label="Month and year navigation"
        className="w-full bg-white border-[1.5px] border-[#0A0A0A] rounded-[2px] flex flex-col lg:flex-row lg:items-stretch lg:h-[72px]"
      >
        {/* Row 1 (mobile/tablet) / Zones 1 & 2 (desktop) */}
        <div className="flex items-stretch h-12 lg:h-auto shrink-0 border-b border-[#111111] lg:border-b-0">
          {/* Zone 1 — Back Link (← MONTHS) */}
          <Link
            href={resolvedBackHref}
            className="shrink-0 px-3 flex items-center gap-1.5 whitespace-nowrap text-[#0A0A0A] border-r border-[#111111] hover:bg-neutral-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0A0A0A]"
          >
            <ArrowLeft
              className="w-3.5 h-3.5 shrink-0"
              strokeWidth={2.4}
              aria-hidden="true"
            />
            <span className="text-[11.5px] font-bold tracking-[0.07em] uppercase">
              {backLabel || "Months"}
            </span>
          </Link>

          {/* Zone 2 — State Label & Inline Year Dropdown (no ellipsis at >= 1100px) */}
          <div
            ref={yearMenuRef}
            className="relative flex-1 min-w-0 px-3.5 xl:px-5 flex items-center gap-2 whitespace-nowrap"
          >
            <span className="text-[12.5px] font-extrabold tracking-[0.02em] text-[#0A0A0A] uppercase truncate min-[1100px]:overflow-visible min-[1100px]:text-clip">
              {stateName} ({stateCode})
            </span>
            <span
              className="text-[#0A0A0A] font-bold text-sm select-none shrink-0"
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
              className="inline-flex items-center gap-1 text-[12.5px] font-extrabold tabular-nums text-[#0A0A0A] hover:opacity-75 transition-opacity cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A0A0A] rounded-[2px]"
            >
              <span>{currentYear}</span>
              <svg
                viewBox="0 0 10 6"
                className="w-2.5 h-2.5 fill-[#0A0A0A] shrink-0"
                aria-hidden="true"
              >
                <path d="M0 0h10L5 6z" />
              </svg>
            </button>

            {isLoading && (
              <Loader2
                className="w-3.5 h-3.5 animate-spin text-[#0A0A0A] ml-auto shrink-0"
                aria-label="Loading month"
              />
            )}

            {yearMenuOpen && (
              <ul
                role="listbox"
                aria-label="Available years"
                className="absolute left-3.5 xl:left-5 top-full mt-1 z-40 min-w-[110px] bg-white border-[1.5px] border-[#0A0A0A] rounded-[2px]"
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
                        className={`w-full text-left px-3.5 py-2 text-[12.5px] font-bold tabular-nums transition-colors cursor-pointer ${
                          isSelected
                            ? "bg-[#0A0A0A] text-white"
                            : isFocused
                            ? "bg-neutral-100 text-[#0A0A0A]"
                            : "text-[#111111] hover:bg-neutral-100"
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

        {/* Row 2 (mobile/tablet) / Zones 3, 4 (5-Indicator Sparkline + JAN-DEC), & 5 */}
        <div className="flex items-stretch h-[70px] lg:h-auto flex-1 min-w-0">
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
            className={`shrink-0 w-9 flex items-center justify-center lg:border-l border-r border-[#111111] transition-colors ${
              prevYm
                ? "text-[#0A0A0A] hover:bg-neutral-100 cursor-pointer"
                : "text-[#94A3B8] cursor-not-allowed bg-white"
            }`}
          >
            <ChevronLeft
              className="w-4 h-4 shrink-0"
              strokeWidth={2.4}
              aria-hidden="true"
            />
          </button>

          {/* Zone 4 — Railway-Track JAN–DEC Rail + Single-Layer 5-Color Sparkline */}
          <div
            ref={zone4Ref}
            onMouseLeave={() => setHoveredIdx(null)}
            className="relative flex-1 min-w-0 overflow-hidden bg-white"
          >
            {/* Hover Wash Layer (z-0, behind sparkline paths) */}
            <div aria-hidden="true" className="absolute inset-0 grid grid-cols-12 z-0 pointer-events-none">
              {MONTH_ABBRS.map((abbr, idx) => (
                <div
                  key={`wash-${abbr}`}
                  className={
                    hoveredIdx === idx && idx !== activeIndex
                      ? "bg-neutral-50/80 transition-colors"
                      : "bg-transparent transition-colors"
                  }
                />
              ))}
            </div>

            {/* Single-Layer 5-Color Sparkline SVG (z-10, uninterrupted true colors) */}
            <svg
              aria-hidden="true"
              width={svgWidth}
              height={PLOT_HEIGHT_PX}
              viewBox={`0 0 ${svgWidth} ${PLOT_HEIGHT_PX}`}
              preserveAspectRatio="none"
              className="absolute bottom-0 left-0 right-0 w-full pointer-events-none z-10 block overflow-visible"
            >
              <defs>
                <linearGradient id={navyGradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#1E3A8A" stopOpacity="0.12" />
                  <stop offset="100%" stopColor="#1E3A8A" stopOpacity="0" />
                </linearGradient>
              </defs>

              {/* Quiet Shared Baseline Hairline */}
              <line
                x1={0}
                y1={geometry.baselineY}
                x2={svgWidth}
                y2={geometry.baselineY}
                stroke="#94A3B8"
                strokeWidth={1}
                strokeOpacity={0.5}
              />

              {geometry.maxVal > 0 &&
                SERIES_CONFIG.map((cfg) => {
                  const s = geometry.series[cfg.key];
                  const opacity = getSeriesOpacity(cfg.key);
                  const sw = getSeriesStrokeWidth(cfg);
                  return (
                    <g
                      key={cfg.key}
                      style={{ opacity, transition: "opacity 180ms ease" }}
                    >
                      {cfg.hasAreaFill && (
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
                        stroke={cfg.color}
                        strokeWidth={sw}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      {s.vertices.map((v, idx) =>
                        v.count > 0 ? (
                          <circle
                            key={`dot-${cfg.key}-${idx}`}
                            cx={v.x}
                            cy={v.y}
                            r={idx === activeIndex ? 3.5 : 2.5}
                            fill={cfg.color}
                            stroke="#FFFFFF"
                            strokeWidth={idx === activeIndex ? 1.5 : 1}
                          />
                        ) : null
                      )}
                    </g>
                  );
                })}
            </svg>

            {/* Foreground Railway-Track Grid: Vertical Sleepers & JAN–DEC Buttons (z-20) */}
            <div className="relative z-20 grid grid-cols-12 divide-x divide-[#1A1A1A] h-full">
              {MONTH_ABBRS.map((abbr, idx) => {
                const pt = series12[idx];
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={pt.ym}
                    type="button"
                    onClick={() => {
                      if (!isActive) onSelectMonth(pt.ym);
                    }}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onFocus={() => setHoveredIdx(idx)}
                    onBlur={() => setHoveredIdx(null)}
                    aria-current={isActive ? "page" : undefined}
                    aria-label={buildMonthAriaLabel(pt)}
                    className={`relative flex flex-col items-center justify-start pt-2.5 px-1 text-[10.5px] sm:text-[11.5px] tracking-[0.05em] whitespace-nowrap rounded-none bg-transparent cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0A0A0A] ${
                      isActive
                        ? "font-extrabold text-[#0A0A0A]"
                        : "font-bold text-[#334155] hover:text-[#0A0A0A]"
                    }`}
                  >
                    <span>{abbr}</span>
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="mx-auto mt-1 h-[2px] w-5 bg-[#0A0A0A]"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Sliding 3px Matte-Black Active Compartment Border (z-30, zero width shift) */}
            <motion.div
              data-testid="active-month-border"
              aria-hidden="true"
              initial={false}
              animate={{ x: `${activeIndex * 100}%` }}
              transition={springTransition}
              style={{ width: `${100 / 12}%` }}
              className="pointer-events-none absolute inset-y-0 left-0 border-[3px] border-[#0A0A0A] z-30"
            />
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
            className={`shrink-0 w-9 flex items-center justify-center border-l border-[#111111] transition-colors ${
              nextYm
                ? "text-[#0A0A0A] hover:bg-neutral-100 cursor-pointer"
                : "text-[#94A3B8] cursor-not-allowed bg-white"
            }`}
          >
            <ChevronRight
              className="w-4 h-4 shrink-0"
              strokeWidth={2.4}
              aria-hidden="true"
            />
          </button>
        </div>
      </nav>

      {/* Crisp Flat Swiss 5-Indicator Hover Tooltip Directly Beneath Bar */}
      {hoveredPoint && hoveredIdx !== null && (
        <div
          role="tooltip"
          className="absolute right-10 top-full mt-1.5 z-30 min-w-[168px] bg-white border-[1.5px] border-[#0A0A0A] rounded-[2px] px-3 py-2 text-[11px] font-semibold text-[#0A0A0A] tabular-nums pointer-events-none"
        >
          <div className="font-extrabold pb-1 mb-1 border-b border-neutral-200">
            {SHORT_TITLE_MONTHS[hoveredIdx]} {currentYear}
          </div>
          {!hoveredHasActivity ? (
            <div className="text-neutral-500 font-medium">No activity</div>
          ) : (
            <div className="space-y-1">
              {SERIES_CONFIG.map((cfg) => (
                <div
                  key={cfg.key}
                  className="flex items-center justify-between gap-4"
                >
                  <span className="inline-flex items-center gap-1.5 text-neutral-700 font-medium">
                    <span
                      aria-hidden="true"
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: cfg.color }}
                    />
                    {cfg.label}
                  </span>
                  <span className="font-bold text-[#0A0A0A]">
                    {hoveredPoint[cfg.key].toLocaleString("en-IN")}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
