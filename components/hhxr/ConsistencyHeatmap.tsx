"use client";

import React, { useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import type { HeatmapBucket } from "@/types/hhxr";
import { AVAILABLE_YEARS } from "@/lib/monthNav";

interface ConsistencyHeatmapProps {
  title: string;
  subtitle?: string;
  buckets: HeatmapBucket[];
  year: number;
  availableYears?: number[];
  onYearChange?: (year: number) => void;
  stateCode?: string;
}

const MONTH_LABELS = [
  "JAN", "FEB", "MAR", "APR", "MAY", "JUN",
  "JUL", "AUG", "SEP", "OCT", "NOV", "DEC",
] as const;

const LEVEL_COLORS: Record<number, string> = {
  0: "bg-[#F0FDF4] border-[#0A0A0A]/15",
  1: "bg-[#86EFAC] border-[#16A34A]/40",
  2: "bg-[#22C55E] border-[#15803D]/50",
  3: "bg-[#15803D] border-[#14532D]/70",
  4: "bg-[#14532D] border-[#14532D]",
};

interface CellInfo {
  date: string;
  count: number;
  level: number;
  inYear: boolean;
  colIndex: number;
  rowIndex: number;
}

export function ConsistencyHeatmap({
  title,
  subtitle,
  buckets,
  year,
  availableYears = [...AVAILABLE_YEARS],
  onYearChange,
  stateCode,
}: ConsistencyHeatmapProps) {
  const router = useRouter();
  const params = useParams<{ state?: string }>();
  const resolvedState = stateCode || (typeof params?.state === "string" ? params.state : undefined);

  const [hoveredCell, setHoveredCell] = useState<CellInfo | null>(null);

  const { weeks, monthPositions } = useMemo(() => {
    const map = new Map<string, HeatmapBucket>();
    for (const b of buckets) {
      map.set(b.date, b);
    }

    const start = new Date(Date.UTC(year, 0, 1));
    const end = new Date(Date.UTC(year, 11, 31));
    // Align start to Monday
    const dayOfWeek = start.getUTCDay(); // 0 Sun..6 Sat
    const offset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    start.setUTCDate(start.getUTCDate() + offset);

    const cols: CellInfo[][] = [];
    const mPos: Array<{ label: string; colIndex: number }> = [];
    const seenMonths = new Set<number>();

    const cursor = new Date(start.getTime());
    let colIdx = 0;

    while (cursor <= end || cursor.getUTCDay() !== 1) {
      const col: CellInfo[] = [];
      for (let r = 0; r < 7; r++) {
        const y = cursor.getUTCFullYear();
        const m = cursor.getUTCMonth();
        const d = cursor.getUTCDate();
        const iso = `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        const inYear = y === year;

        if (inYear && d <= 7 && !seenMonths.has(m)) {
          seenMonths.add(m);
          mPos.push({ label: MONTH_LABELS[m], colIndex: colIdx });
        }

        const bucket = map.get(iso);
        col.push({
          date: iso,
          count: bucket?.count || 0,
          level: bucket?.level || 0,
          inYear,
          colIndex: colIdx,
          rowIndex: r,
        });
        cursor.setUTCDate(cursor.getUTCDate() + 1);
      }
      cols.push(col);
      colIdx += 1;
      if (colIdx > 54) break;
    }

    return { weeks: cols, monthPositions: mPos };
  }, [buckets, year]);

  const handleCellClick = (cell: CellInfo) => {
    if (!cell.inYear || cell.count <= 0 || !resolvedState) return;
    const ym = cell.date.slice(0, 7);
    router.push(`/dashboard/${encodeURIComponent(resolvedState)}/${ym}/${cell.date}`);
  };

  const tooltipAlignClass = (colIndex: number) => {
    if (colIndex <= 4) return "left-0 translate-x-0";
    if (colIndex >= weeks.length - 5) return "right-0 translate-x-0";
    return "left-1/2 -translate-x-1/2";
  };

  return (
    <section
      data-testid="activity-heatmap-card"
      className="bg-white border-[1.5px] border-[#0A0A0A] rounded-[2px] overflow-hidden"
    >
      {/* Swiss Architectural Header Bar */}
      <div className="px-4 sm:px-5 py-3 border-b border-[#0A0A0A] flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[13px] font-extrabold tracking-[0.04em] uppercase text-[#0A0A0A] leading-snug">
            {title}
          </h3>
          {subtitle && (
            <p className="text-[11px] font-medium text-neutral-600 mt-0.5">{subtitle}</p>
          )}
        </div>
        {onYearChange && (
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#111111]">
              Year
            </span>
            <div
              role="group"
              aria-label="Select heatmap year"
              className="inline-flex border-[1.5px] border-[#0A0A0A] rounded-[2px] divide-x divide-[#0A0A0A] overflow-hidden"
            >
              {availableYears.map((y) => {
                const active = y === year;
                return (
                  <button
                    key={y}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onYearChange(y)}
                    className={`px-3 py-1 text-[11px] tabular-nums leading-none transition-colors motion-reduce:transition-none cursor-pointer ${
                      active
                        ? "bg-[#0A0A0A] text-white font-extrabold"
                        : "bg-white text-[#111111] font-bold hover:bg-neutral-100"
                    }`}
                  >
                    {y}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Heatmap Matrix Body */}
      <div className="px-4 sm:px-5 pt-4 pb-3 overflow-x-auto">
        <div className="min-w-[820px]">
          {/* Month Labels Row */}
          <div className="grid grid-cols-[36px_1fr] gap-2 mb-1.5">
            <div />
            <div
              className="grid gap-[3px]"
              style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}
            >
              {weeks.map((_, idx) => {
                const mp = monthPositions.find((p) => p.colIndex === idx);
                return (
                  <div
                    key={idx}
                    className="relative h-4 overflow-visible text-[11px] font-bold tracking-[0.04em] text-[#111111] leading-none"
                  >
                    {mp ? (
                      <span className="absolute left-0 top-0 whitespace-nowrap">{mp.label}</span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>

          {/* 7-Row Contribution Grid */}
          <div className="grid grid-cols-[36px_1fr] gap-2 items-stretch">
            <div className="grid grid-rows-7 gap-[3px] text-[11px] font-bold text-[#111111] tabular-nums">
              <span className="leading-none flex items-center">MON</span>
              <span />
              <span className="leading-none flex items-center">WED</span>
              <span />
              <span className="leading-none flex items-center">FRI</span>
              <span />
              <span />
            </div>

            <div
              className="grid gap-[3px]"
              style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}
            >
              {weeks.map((week, wIdx) => (
                <div key={wIdx} className="grid grid-rows-7 gap-[3px]">
                  {week.map((cell) => {
                    if (!cell.inYear) {
                      return (
                        <div
                          key={cell.date}
                          aria-hidden="true"
                          className="aspect-square w-full min-h-[11px] rounded-[1px] bg-transparent border border-transparent"
                        />
                      );
                    }

                    const label = `${cell.date}: ${cell.count} follow-up${
                      cell.count === 1 ? "" : "s"
                    }`;
                    const isClickable = cell.count > 0 && Boolean(resolvedState);
                    const isHovered = hoveredCell?.date === cell.date;

                    const tileClasses = `relative block aspect-square w-full min-h-[11px] rounded-[1px] border transition-colors motion-reduce:transition-none ${
                      LEVEL_COLORS[cell.level] ?? LEVEL_COLORS[0]
                    } ${
                      isClickable
                        ? "cursor-pointer hover:ring-1 hover:ring-[#0A0A0A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A0A0A]"
                        : "cursor-default"
                    }`;

                    const tooltip = isHovered ? (
                      <div
                        role="tooltip"
                        className={`pointer-events-none absolute bottom-[calc(100%+6px)] z-30 w-max max-w-[220px] bg-white border-[1.5px] border-[#0A0A0A] rounded-[2px] px-2.5 py-1.5 text-left ${tooltipAlignClass(
                          cell.colIndex
                        )}`}
                      >
                        <div className="text-[11px] font-extrabold text-[#0A0A0A] tabular-nums leading-tight">
                          {cell.date}
                        </div>
                        <div className="text-[10.5px] font-medium text-neutral-700 tabular-nums mt-0.5 leading-tight">
                          {cell.count} follow-up{cell.count === 1 ? "" : "s"} / screening
                          {cell.count === 1 ? "" : "s"}
                        </div>
                        {isClickable && (
                          <div className="text-[9.5px] font-bold uppercase tracking-[0.06em] text-[#15803D] mt-1 leading-none">
                            Open daily linelist →
                          </div>
                        )}
                      </div>
                    ) : null;

                    if (isClickable) {
                      return (
                        <button
                          key={cell.date}
                          type="button"
                          aria-label={label}
                          onClick={() => handleCellClick(cell)}
                          onMouseEnter={() => setHoveredCell(cell)}
                          onMouseLeave={() => setHoveredCell(null)}
                          onFocus={() => setHoveredCell(cell)}
                          onBlur={() => setHoveredCell(null)}
                          className={tileClasses}
                        >
                          {tooltip}
                        </button>
                      );
                    }

                    return (
                      <div
                        key={cell.date}
                        aria-label={label}
                        onMouseEnter={() => setHoveredCell(cell)}
                        onMouseLeave={() => setHoveredCell(null)}
                        className={tileClasses}
                      >
                        {tooltip}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Legend Bar */}
      <div className="px-4 sm:px-5 py-2.5 border-t border-[#0A0A0A]/15 flex items-center justify-end gap-1.5 text-[11px] font-bold text-[#111111] tabular-nums">
        <span className="mr-0.5">Less</span>
        {[0, 1, 2, 3, 4].map((lvl) => (
          <span
            key={lvl}
            aria-hidden="true"
            className={`inline-block w-3 h-3 rounded-[1px] border ${LEVEL_COLORS[lvl]}`}
          />
        ))}
        <span className="ml-0.5">More</span>
      </div>
    </section>
  );
}
