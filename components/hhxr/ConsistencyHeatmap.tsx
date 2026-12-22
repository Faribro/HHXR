"use client";

import React, { useMemo } from "react";
import type { HeatmapBucket } from "@/types/hhxr";

interface ConsistencyHeatmapProps {
  title: string;
  subtitle?: string;
  buckets: HeatmapBucket[];
  year: number;
  availableYears?: number[];
  onYearChange?: (year: number) => void;
}

const MONTH_LABELS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const LEVEL_COLORS: Record<number, string> = {
  0: "bg-[#F1F5F9] border-slate-200/70",
  1: "bg-[#DCFCE7] border-emerald-200",
  2: "bg-[#86EFAC] border-emerald-300",
  3: "bg-[#22C55E] border-emerald-500",
  4: "bg-[#15803D] border-emerald-700",
};

export function ConsistencyHeatmap({
  title,
  subtitle,
  buckets,
  year,
  availableYears = [2026, 2027],
  onYearChange,
}: ConsistencyHeatmapProps) {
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

    const cols: Array<Array<{ date: string; count: number; level: number; inYear: boolean }>> = [];
    const mPos: Array<{ label: string; colIndex: number }> = [];
    const seenMonths = new Set<number>();

    const cursor = new Date(start.getTime());
    let colIdx = 0;

    while (cursor <= end || cursor.getUTCDay() !== 1) {
      const col: Array<{ date: string; count: number; level: number; inYear: boolean }> = [];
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
        });
        cursor.setUTCDate(cursor.getUTCDate() + 1);
      }
      cols.push(col);
      colIdx += 1;
      if (colIdx > 54) break;
    }

    return { weeks: cols, monthPositions: mPos };
  }, [buckets, year]);

  return (
    <section className="bg-white border border-[#E2E8F0] rounded-xl p-4 sm:p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">{title}</h3>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        {onYearChange && (
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-500 mr-1">Year:</span>
            {availableYears.map((y) => (
              <button
                key={y}
                type="button"
                onClick={() => onYearChange(y)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold tabular-nums transition ${
                  y === year
                    ? "bg-[#0F3A68] text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {y}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="overflow-x-auto pb-1">
        <div className="min-w-[780px]">
          {/* Month labels */}
          <div className="grid grid-cols-[32px_1fr] mb-1">
            <div />
            <div
              className="grid gap-[3px]"
              style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}
            >
              {weeks.map((_, idx) => {
                const mp = monthPositions.find((p) => p.colIndex === idx);
                return (
                  <div key={idx} className="text-[10px] font-medium text-slate-500 h-3.5 whitespace-nowrap">
                    {mp ? mp.label : ""}
                  </div>
                );
              })}
            </div>
          </div>

          {/* 7-row contribution grid */}
          <div className="grid grid-cols-[32px_1fr] gap-1 items-stretch">
            <div className="grid grid-rows-7 gap-[3px] text-[10px] font-medium text-slate-400 pr-1">
              <span className="leading-none flex items-center">Mon</span>
              <span />
              <span className="leading-none flex items-center">Wed</span>
              <span />
              <span className="leading-none flex items-center">Fri</span>
              <span />
              <span />
            </div>
            <div
              className="grid gap-[3px]"
              style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}
            >
              {weeks.map((week, wIdx) => (
                <div key={wIdx} className="grid grid-rows-7 gap-[3px]">
                  {week.map((cell) => (
                    <div
                      key={cell.date}
                      title={
                        cell.inYear
                          ? `${cell.date}: ${cell.count} follow-up / screening record${cell.count === 1 ? "" : "s"}`
                          : ""
                      }
                      className={`h-[11px] rounded-[2px] border transition-colors ${
                        cell.inYear ? LEVEL_COLORS[cell.level] : "bg-transparent border-transparent"
                      }`}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end gap-1.5 mt-2.5 text-[10px] text-slate-500">
        <span>Less</span>
        {[0, 1, 2, 3, 4].map((lvl) => (
          <span
            key={lvl}
            className={`inline-block w-2.5 h-2.5 rounded-[2px] border ${LEVEL_COLORS[lvl]}`}
          />
        ))}
        <span>More</span>
      </div>
    </section>
  );
}
