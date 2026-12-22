"use client";

import React from "react";
import {
  Activity,
  Pill,
  ScanLine,
  ShieldPlus,
  Stethoscope,
  TrendingUp,
} from "lucide-react";
import type { CascadeKpis } from "@/types/hhxr";

interface CascadeKpiStripProps {
  kpis: CascadeKpis;
  screenedLabel?: string;
  subMode?: "default" | "day_vs_month";
  monthKpis?: CascadeKpis;
}

function fmt(n: number): string {
  return n.toLocaleString("en-IN");
}

function Sparkline({ color, points }: { color: string; points: string }) {
  return (
    <svg width="56" height="20" viewBox="0 0 56 20" className="shrink-0" aria-hidden="true">
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

export function CascadeKpiStrip({
  kpis,
  screenedLabel = "Total Screened (CXR)",
  subMode = "default",
  monthKpis,
}: CascadeKpiStripProps) {
  const showMonthRef = subMode === "day_vs_month" && Boolean(monthKpis);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
      {/* Card 1: Total Screened */}
      <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 shadow-sm flex flex-col justify-between gap-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
            <ScanLine className="w-4 h-4 text-[#0F3A68] shrink-0" />
            <span>{screenedLabel}</span>
          </div>
          <TrendingUp className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
        </div>
        <div className="flex items-end justify-between gap-2">
          <div className="text-2xl font-bold text-slate-900 tabular-nums leading-none">
            {fmt(kpis.screened)}
          </div>
          <Sparkline color="#15803D" points="2,16 14,13 26,14 38,8 54,4" />
        </div>
        <div className="space-y-1.5">
          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#0F3A68] rounded-full transition-all"
              style={{ width: `${Math.min(100, kpis.readyPct || 0)}%` }}
            />
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums truncate">
            {fmt(kpis.readyInDrive)} Ready in Drive • {kpis.readyPct.toFixed(1)}%
            {showMonthRef && monthKpis ? ` | Month: ${fmt(monthKpis.screened)}` : ""}
          </div>
        </div>
      </div>

      {/* Card 2: Presumptive / Referred */}
      <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 shadow-sm flex flex-col justify-between gap-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
            <Activity className="w-4 h-4 text-[#B45309] shrink-0" />
            <span>Presumptive / Referred</span>
          </div>
          <TrendingUp className="w-3.5 h-3.5 text-[#B45309] shrink-0" />
        </div>
        <div className="flex items-end justify-between gap-2">
          <div className="text-2xl font-bold text-slate-900 tabular-nums leading-none">
            {fmt(kpis.referred)}
          </div>
          <Sparkline color="#D97706" points="2,15 16,12 28,15 40,9 54,6" />
        </div>
        <div className="space-y-1.5">
          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#D97706] rounded-full transition-all"
              style={{ width: `${Math.min(100, kpis.referredPct || 0)}%` }}
            />
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums truncate">
            {kpis.referredPct.toFixed(1)}% of Screened • {fmt(kpis.documented)} Documented
            {showMonthRef && monthKpis ? ` | Month: ${fmt(monthKpis.referred)}` : ""}
          </div>
        </div>
      </div>

      {/* Card 3: Diagnosed (TB + HIV) */}
      <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 shadow-sm flex flex-col justify-between gap-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
            <Stethoscope className="w-4 h-4 text-[#15803D] shrink-0" />
            <span>Diagnosed (TB + HIV)</span>
          </div>
          <TrendingUp className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
        </div>
        <div className="flex items-end justify-between gap-2">
          <div className="text-2xl font-bold text-slate-900 tabular-nums leading-none">
            {fmt(kpis.diagnosedTotal)}
          </div>
          <Sparkline color="#16A34A" points="2,16 14,14 28,10 42,7 54,4" />
        </div>
        <div className="space-y-1.5">
          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#16A34A] rounded-full transition-all"
              style={{ width: `${Math.min(100, kpis.diagnosedPct || 0)}%` }}
            />
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums truncate">
            {fmt(kpis.diagnosedTb)} TB+ • {fmt(kpis.diagnosedHiv)} HIV+
            {showMonthRef && monthKpis ? ` | Month: ${fmt(monthKpis.diagnosedTotal)}` : ""}
          </div>
        </div>
      </div>

      {/* Card 4: TB Treatment Initiated */}
      <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 shadow-sm flex flex-col justify-between gap-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
            <Pill className="w-4 h-4 text-[#2563EB] shrink-0" />
            <span>TB Treatment Initiated</span>
          </div>
          <TrendingUp className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
        </div>
        <div className="flex items-end justify-between gap-2">
          <div className="text-2xl font-bold text-slate-900 tabular-nums leading-none">
            {fmt(kpis.tbTreatmentInitiated)}
          </div>
          <span className="text-xs font-bold text-[#15803D] tabular-nums">
            {kpis.tbLinkagePct.toFixed(1)}%
          </span>
        </div>
        <div className="space-y-1.5">
          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#2563EB] rounded-full transition-all"
              style={{ width: `${Math.min(100, kpis.tbLinkagePct || 0)}%` }}
            />
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums truncate">
            {kpis.tbLinkagePct.toFixed(1)}% Linkage • {fmt(kpis.tbPending)} Pending
            {showMonthRef && monthKpis ? ` | Month: ${fmt(monthKpis.tbTreatmentInitiated)}` : ""}
          </div>
        </div>
      </div>

      {/* Card 5: ART Initiated (HIV+) */}
      <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 shadow-sm flex flex-col justify-between gap-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
            <ShieldPlus className="w-4 h-4 text-teal-700 shrink-0" />
            <span>ART Initiated (HIV+)</span>
          </div>
          <TrendingUp className="w-3.5 h-3.5 text-teal-700 shrink-0" />
        </div>
        <div className="flex items-end justify-between gap-2">
          <div className="text-2xl font-bold text-slate-900 tabular-nums leading-none">
            {fmt(kpis.artInitiated)}
          </div>
          <span className="text-xs font-bold text-teal-700 tabular-nums">
            {kpis.artLinkagePct.toFixed(1)}%
          </span>
        </div>
        <div className="space-y-1.5">
          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-teal-600 rounded-full transition-all"
              style={{ width: `${Math.min(100, kpis.artLinkagePct || 0)}%` }}
            />
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums truncate">
            {kpis.artLinkagePct.toFixed(1)}% Linkage • {fmt(kpis.artPending)} Pending
            {showMonthRef && monthKpis ? ` | Month: ${fmt(monthKpis.artInitiated)}` : ""}
          </div>
        </div>
      </div>
    </div>
  );
}
