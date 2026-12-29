"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Calendar, Pause, Play, RotateCcw, X } from "lucide-react";
import type { GisTimelineBounds, GisTimelineBucket } from "@/lib/gis/mapAggregation";
import type { GisMetricConfig, GisMetricId } from "@/lib/gis/mapMetrics";

export interface MapTimelineControlProps {
  open: boolean;
  onClose: () => void;
  from: string;
  to: string;
  onRangeChange: (from: string, to: string) => void;
  includeOutliers: boolean;
  onToggleOutliers: (val: boolean) => void;
  timelineBounds: GisTimelineBounds;
  timelineBuckets: readonly GisTimelineBucket[];
  activeMetric: GisMetricId;
  metricCfg: GisMetricConfig;
  isPlaying: boolean;
  playMode: "month" | "cumulative";
  onPlayModeChange: (m: "month" | "cumulative") => void;
  onTogglePlay: () => void;
  activeLabel: string;
}

const MONTH_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

export function formatMonthShort(ym: string): string {
  const m = ym.match(/^(\d{4})-(\d{2})$/);
  if (!m) return ym;
  const idx = Math.max(0, Math.min(11, Number(m[2]) - 1));
  return `${MONTH_SHORT[idx]} '${m[1].slice(2)}`;
}

function monthFirstDay(ym: string): string {
  return `${ym}-01`;
}

function monthLastDay(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return `${ym}-28`;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, "0")}-${String(last).padStart(2, "0")}`;
}

function shiftDaysIso(refIso: string, deltaDays: number): string {
  const dt = new Date(`${refIso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return refIso;
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function getBucketValue(b: GisTimelineBucket, metric: GisMetricId): number {
  if (metric === "pendingFollowUp") return b.pendingFollowUp;
  if (metric === "diagnosedTotal") return b.diagnosedTotal;
  if (metric === "suspectedPct") return b.screened > 0 ? Math.round((b.suspected / b.screened) * 100) : 0;
  if (metric === "tbLinkagePct") return b.diagnosedTotal > 0 ? Math.round((b.tbTreatment / b.diagnosedTotal) * 100) : 0;
  if (metric === "artLinkagePct") return b.diagnosedTotal > 0 ? Math.round((b.artInitiated / b.diagnosedTotal) * 100) : 0;
  return b.screened;
}

export function MapTimelineControl({
  open,
  onClose,
  from,
  to,
  onRangeChange,
  includeOutliers,
  onToggleOutliers,
  timelineBounds,
  timelineBuckets,
  activeMetric,
  metricCfg,
  isPlaying,
  playMode,
  onPlayModeChange,
  onTogglePlay,
  activeLabel,
}: MapTimelineControlProps) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const [activePreset, setActivePreset] = useState<string>("all");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (popoverRef.current && !popoverRef.current.contains(target)) {
        // Ignore clicks on the trigger pill itself so toggle works smoothly
        const el = e.target as HTMLElement | null;
        if (el?.closest("[data-timeline-trigger='true']")) return;
        onClose();
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [onClose, open]);

  const bucketCount = timelineBuckets.length;
  const maxVal = useMemo(() => {
    if (bucketCount === 0) return 1;
    return Math.max(1, ...timelineBuckets.map((b) => getBucketValue(b, activeMetric)));
  }, [activeMetric, bucketCount, timelineBuckets]);

  const fromIdx = useMemo(() => {
    if (bucketCount === 0) return 0;
    if (!from) return 0;
    const ym = from.slice(0, 7);
    const idx = timelineBuckets.findIndex((b) => b.month >= ym);
    return idx === -1 ? 0 : idx;
  }, [bucketCount, from, timelineBuckets]);

  const toIdx = useMemo(() => {
    if (bucketCount === 0) return 0;
    if (!to) return bucketCount - 1;
    const ym = to.slice(0, 7);
    let found = bucketCount - 1;
    for (let i = bucketCount - 1; i >= 0; i--) {
      if (timelineBuckets[i].month <= ym) {
        found = i;
        break;
      }
    }
    return found;
  }, [bucketCount, timelineBuckets, to]);

  const applyPreset = (id: string) => {
    setActivePreset(id);
    const anchor = timelineBounds.maxDate || new Date().toISOString().slice(0, 10);
    if (id === "all") {
      onRangeChange("", "");
    } else if (id === "fy2526") {
      onRangeChange("2025-04-01", "2026-03-31");
    } else if (id === "90d") {
      onRangeChange(shiftDaysIso(anchor, -89), anchor);
    } else if (id === "30d") {
      onRangeChange(shiftDaysIso(anchor, -29), anchor);
    } else if (id === "thisMonth") {
      const ym = anchor.slice(0, 7);
      onRangeChange(monthFirstDay(ym), monthLastDay(ym));
    }
  };

  if (!open) return null;

  const hasCustomRange = Boolean(from || to);

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label="Strategic Mini Timeline"
      className="fixed bottom-[64px] left-1/2 -translate-x-1/2 z-40 w-[360px] sm:w-[440px] max-w-[calc(100vw-1.5rem)] bg-white/95 backdrop-blur-md border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[4px_4px_0_#0F172A] p-3"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b-[1.5px] border-[#0F172A]">
        <div className="flex items-center gap-2 min-w-0">
          <Calendar className="w-3.5 h-3.5 text-[#0F172A] shrink-0" />
          <span className="text-[11px] font-extrabold uppercase tracking-[0.06em] text-[#0F172A] truncate">
            Timeline · {activeLabel}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {hasCustomRange && (
            <button
              type="button"
              onClick={() => applyPreset("all")}
              className="inline-flex items-center gap-1 h-6 px-2 text-[10px] font-bold border border-[#0F172A] rounded-[2px] bg-[#F8FAFC] hover:bg-slate-200 cursor-pointer"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              Reset
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close timeline popover"
            className="p-1 text-slate-600 hover:text-[#0F172A] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Quick Presets */}
      <div className="flex flex-wrap gap-1 mt-2">
        {[
          { id: "all", label: "All Program" },
          { id: "fy2526", label: "FY 2025–26" },
          { id: "90d", label: "Last 90D" },
          { id: "30d", label: "Last 30D" },
          { id: "thisMonth", label: "This Month" },
        ].map((p) => {
          const isAct = activePreset === p.id && ((p.id === "all" && !hasCustomRange) || hasCustomRange);
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p.id)}
              className={`h-6 px-2 rounded-[2px] border text-[10px] font-bold transition-colors cursor-pointer ${
                isAct
                  ? "bg-[#0F172A] border-[#0F172A] text-white"
                  : "bg-[#F8FAFC] border-slate-300 text-[#0F172A] hover:border-[#0F172A]"
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {/* Mini SVG Monthly Sparkline Histogram */}
      {bucketCount > 0 ? (
        <div className="mt-2.5 px-1">
          <div className="flex items-end justify-between text-[9.5px] font-bold text-slate-500 uppercase tracking-[0.04em] mb-1">
            <span>{formatMonthShort(timelineBuckets[0].month)}</span>
            <span className="font-mono text-[#0F172A]">{metricCfg.shortLabel} by month</span>
            <span>{formatMonthShort(timelineBuckets[bucketCount - 1].month)}</span>
          </div>

          <svg
            viewBox={`0 0 ${Math.max(100, bucketCount * 16)} 44`}
            preserveAspectRatio="none"
            className="w-full h-11 overflow-visible"
            role="img"
            aria-label={`Monthly ${metricCfg.label} sparkline histogram`}
          >
            {timelineBuckets.map((b, idx) => {
              const val = getBucketValue(b, activeMetric);
              const h = Math.max(2, (val / maxVal) * 38);
              const inRange = idx >= fromIdx && idx <= toIdx;
              const bw = Math.max(4, 16 - 3);
              const x = idx * 16 + 1.5;
              const y = 42 - h;
              return (
                <rect
                  key={b.month}
                  x={x}
                  y={y}
                  width={bw}
                  height={h}
                  rx={1}
                  fill={inRange ? metricCfg.accentHex : "#CBD5E1"}
                  opacity={inRange ? 0.92 : 0.45}
                  className="cursor-pointer transition-opacity hover:opacity-100"
                  onClick={() => {
                    setActivePreset("custom");
                    onRangeChange(monthFirstDay(b.month), monthLastDay(b.month));
                  }}
                >
                  <title>{`${formatMonthShort(b.month)}: ${val.toLocaleString("en-IN")}${metricCfg.isPercent ? "%" : ""}`}</title>
                </rect>
              );
            })}
            <line
              x1={0}
              y1={43}
              x2={Math.max(100, bucketCount * 16)}
              y2={43}
              stroke="#0F172A"
              strokeWidth={1}
              opacity={0.25}
            />
          </svg>

          {/* Dual-Thumb Range Slider */}
          {bucketCount > 1 && (
            <div className="relative h-5 mt-1 flex items-center">
              <div className="absolute left-0 right-0 h-1.5 bg-slate-200 rounded-[1px] border border-slate-300" />
              <div
                className="absolute h-1.5 rounded-[1px]"
                style={{
                  left: `${(fromIdx / (bucketCount - 1)) * 100}%`,
                  right: `${(1 - toIdx / (bucketCount - 1)) * 100}%`,
                  backgroundColor: metricCfg.accentHex,
                }}
              />
              <input
                type="range"
                min={0}
                max={bucketCount - 1}
                step={1}
                value={fromIdx}
                aria-label="Start month slider"
                onChange={(e) => {
                  const next = Math.min(Number(e.target.value), toIdx);
                  setActivePreset("custom");
                  onRangeChange(
                    monthFirstDay(timelineBuckets[next].month),
                    to || monthLastDay(timelineBuckets[toIdx].month)
                  );
                }}
                className="absolute inset-0 w-full appearance-none bg-transparent pointer-events-none [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-[2px] [&::-webkit-slider-thumb]:bg-[#0F172A] [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:cursor-ew-resize"
              />
              <input
                type="range"
                min={0}
                max={bucketCount - 1}
                step={1}
                value={toIdx}
                aria-label="End month slider"
                onChange={(e) => {
                  const next = Math.max(Number(e.target.value), fromIdx);
                  setActivePreset("custom");
                  onRangeChange(
                    from || monthFirstDay(timelineBuckets[fromIdx].month),
                    monthLastDay(timelineBuckets[next].month)
                  );
                }}
                className="absolute inset-0 w-full appearance-none bg-transparent pointer-events-none [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-[2px] [&::-webkit-slider-thumb]:bg-[#0F172A] [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:cursor-ew-resize"
              />
            </div>
          )}
        </div>
      ) : (
        <div className="mt-2.5 py-2 text-center text-[11px] text-slate-500">
          No dated screening rows available in current scope.
        </div>
      )}

      {/* Exact Date Pickers */}
      <div className="grid grid-cols-2 gap-2 mt-2 pt-2 border-t border-slate-200">
        <label className="flex flex-col gap-0.5 text-[9.5px] font-extrabold uppercase tracking-[0.05em] text-slate-600">
          <span>From</span>
          <input
            type="date"
            value={from}
            min={timelineBounds.minDate || undefined}
            max={to || timelineBounds.maxDate || undefined}
            onChange={(e) => {
              setActivePreset("custom");
              onRangeChange(e.target.value, to);
            }}
            className="h-7 px-2 border-[1.5px] border-[#0F172A] rounded-[2px] bg-white text-[11px] font-mono font-bold text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
        </label>
        <label className="flex flex-col gap-0.5 text-[9.5px] font-extrabold uppercase tracking-[0.05em] text-slate-600">
          <span>To</span>
          <input
            type="date"
            value={to}
            min={from || timelineBounds.minDate || undefined}
            max={timelineBounds.maxDate || undefined}
            onChange={(e) => {
              setActivePreset("custom");
              onRangeChange(from, e.target.value);
            }}
            className="h-7 px-2 border-[1.5px] border-[#0F172A] rounded-[2px] bg-white text-[11px] font-mono font-bold text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
        </label>
      </div>

      {/* Time-Lapse Playback Controls */}
      <div className="mt-2 pt-2 border-t border-slate-200 flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={bucketCount < 2}
          onClick={onTogglePlay}
          className="inline-flex items-center gap-1.5 h-7 px-3 bg-[#0F172A] text-white border-[1.5px] border-[#0F172A] rounded-[2px] text-[10.5px] font-bold hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
        >
          {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
          <span>{isPlaying ? "Pause Lapse" : "Play Time-Lapse"}</span>
        </button>

        <div className="inline-flex rounded-[2px] border border-[#0F172A] overflow-hidden divide-x divide-[#0F172A]">
          {(["month", "cumulative"] as const).map((pm) => (
            <button
              key={pm}
              type="button"
              aria-pressed={playMode === pm}
              onClick={() => onPlayModeChange(pm)}
              className={`h-7 px-2 text-[9.5px] font-bold uppercase cursor-pointer ${
                playMode === pm
                  ? "bg-[#0F172A] text-white"
                  : "bg-white text-[#0F172A] hover:bg-slate-100"
              }`}
            >
              {pm === "month" ? "Single" : "Cumul."}
            </button>
          ))}
        </div>
      </div>

      {/* Outlier Date Hygiene Footnote */}
      {timelineBounds.outlierCount > 0 && (
        <div className="mt-2 pt-1.5 border-t border-slate-200 flex items-center justify-between gap-2 text-[10px] text-slate-600">
          <span className="truncate">
            {includeOutliers
              ? `Including ${timelineBounds.outlierCount.toLocaleString("en-IN")} pre-2024/outlier date rows`
              : `${timelineBounds.outlierCount.toLocaleString("en-IN")} pre-2024/outlier date rows excluded`}
          </span>
          <label className="inline-flex items-center gap-1 font-bold text-[#0F172A] shrink-0 cursor-pointer">
            <input
              type="checkbox"
              checked={includeOutliers}
              onChange={(e) => onToggleOutliers(e.target.checked)}
              className="accent-[#0F172A] cursor-pointer"
            />
            <span>Include</span>
          </label>
        </div>
      )}
    </div>
  );
}
