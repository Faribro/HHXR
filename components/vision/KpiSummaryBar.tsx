"use client";

import React from "react";
import type { DriveTreeResponse } from "@/lib/vision/driveIndex";

interface KpiSummaryBarProps {
  kpis: DriveTreeResponse["kpis"];
  isLoading?: boolean;
}

export default function KpiSummaryBar({ kpis, isLoading }: KpiSummaryBarProps) {
  const pct = Math.max(0, Math.min(100, kpis.syncPercent));
  const hasRealPdf = kpis.availablePdfFiles !== null && kpis.availablePdfFiles !== undefined;
  const hasRealDcm = kpis.availableDcmFiles !== null && kpis.availableDcmFiles !== undefined;
  const pdfDisplay = hasRealPdf ? kpis.availablePdfFiles!.toLocaleString("en-IN") : "—";
  const dcmDisplay = hasRealDcm ? kpis.availableDcmFiles!.toLocaleString("en-IN") : "—";

  return (
    <section
      aria-label="Key Performance Indicators"
      className={`border-2 border-[#0F172A] bg-white rounded-none shadow-[4px_4px_0_#0F172A] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 lg:divide-x-[1.5px] divide-[#0F172A] transition-opacity ${
        isLoading ? "opacity-75" : "opacity-100"
      }`}
    >
      {/* Col 1: Total Screenings Conducted */}
      <div className="bg-[#EAF4FF] px-4 py-3.5 flex flex-col justify-between gap-2.5 sm:border-b-[1.5px] sm:border-r-[1.5px] lg:border-b-0 lg:border-r-0 border-[#0F172A]">
        <div className="font-mono text-[10.5px] font-bold uppercase tracking-[0.06em] text-[#0F172A]">
          Total Screenings Conducted
        </div>
        <div className="flex items-end justify-between gap-2">
          <span className="text-[28px] leading-none font-extrabold tracking-tight text-[#0F172A] tabular-nums font-mono">
            {kpis.totalConducted.toLocaleString("en-IN")}
          </span>
          <div className="text-right text-[10.5px] font-semibold leading-tight tabular-nums">
            {kpis.missingTotal > 0 ? (
              <div className="text-[#B45309]">
                {kpis.missingTotal.toLocaleString("en-IN")} pending &middot;
              </div>
            ) : (
              <div className="text-[#047857]">Live Drive Total</div>
            )}
            <div className="text-[#334155]">{pct}% complete</div>
          </div>
        </div>
        <div className="h-[6px] w-full border border-[#0F172A] bg-white overflow-hidden">
          <div
            className="h-full bg-[#34D399] transition-all duration-500"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {/* Col 2: Complete Encounters in Drive */}
      <div className="bg-[#ECFDF5] px-4 py-3.5 flex flex-col justify-between gap-2 sm:border-b-[1.5px] lg:border-b-0 border-[#0F172A]">
        <div className="font-mono text-[10.5px] font-bold uppercase tracking-[0.06em] text-[#065F46]">
          Complete Encounters
        </div>
        <div className="text-[28px] leading-none font-extrabold tracking-tight text-[#0F172A] tabular-nums font-mono">
          {(kpis.readyEncounters ?? kpis.readyInDrive).toLocaleString("en-IN")}
        </div>
        <p className="text-[11px] font-semibold text-[#047857] truncate tabular-nums">
          {kpis.childBreakdownLabel}
        </p>
      </div>

      {/* Col 3: PDF Reports (.pdf) */}
      <div className="bg-[#FFE4E6] px-4 py-3.5 flex flex-col justify-between gap-2 sm:border-r-[1.5px] lg:border-r-0 border-[#0F172A]">
        <div className="font-mono text-[10.5px] font-bold uppercase tracking-[0.06em] text-[#9F1239]">
          PDF Reports (.pdf)
        </div>
        <div className="text-[28px] leading-none font-extrabold tracking-tight text-[#0F172A] tabular-nums font-mono">
          {pdfDisplay}
        </div>
        <p className="text-[11px] font-semibold text-[#BE123C] truncate tabular-nums">
          {kpis.pdfBreakdownLabel}
        </p>
      </div>

      {/* Col 4: DICOM Scans (.dcm) */}
      <div className="bg-[#F2EEFF] px-4 py-3.5 flex flex-col justify-between gap-2">
        <div className="font-mono text-[10.5px] font-bold uppercase tracking-[0.06em] text-[#4338CA]">
          DICOM Scans (.dcm)
        </div>
        <div className="text-[28px] leading-none font-extrabold tracking-tight text-[#0F172A] tabular-nums font-mono">
          {dcmDisplay}
        </div>
        <p className="text-[11px] font-semibold text-[#4338CA] truncate tabular-nums">
          {kpis.dcmBreakdownLabel}
        </p>
      </div>
    </section>
  );
}
