"use client";

import React from "react";
import { AlertTriangle, FileText, ScanLine } from "lucide-react";
import type { MissingBreakdownEntry } from "@/lib/vision/driveIndex";

interface MissingFilesCardProps {
  entries: MissingBreakdownEntry[];
  totalMissing: number;
  totalConducted: number;
  totalReady: number;
}

export default function MissingFilesCard({
  entries,
  totalMissing,
  totalConducted,
}: MissingFilesCardProps) {
  const totalDcmMiss = entries.reduce((acc, e) => acc + e.missingDcm, 0);
  const totalPdfMiss = entries.reduce((acc, e) => acc + e.missingPdf, 0);
  const totalMissingFiles = totalDcmMiss + totalPdfMiss;
  // Pass 64D invariant: conductedEncounters - completeEncounters === missingEncounters ALWAYS
  const completeEncounters = Math.max(0, totalConducted - totalMissing);

  return (
    <section
      aria-label="Missing Files Breakdown"
      className="border-2 border-[#0F172A] bg-white rounded-none shadow-[4px_4px_0_#0F172A] overflow-hidden"
    >
      {/* Flush Cream Title Bar */}
      <div className="bg-[#FEF9E6] border-b-2 border-[#0F172A] px-4 py-3 flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 min-w-0">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
          <span className="text-[12px] font-extrabold uppercase tracking-[0.06em] text-[#0F172A] truncate">
            Missing Files Breakdown
          </span>
        </div>
        <span className="shrink-0 bg-[#FFE4E6] border border-[#E11D48] text-[#9F1239] px-2 py-0.5 text-[10px] font-mono font-bold uppercase tabular-nums whitespace-nowrap">
          {totalMissing.toLocaleString("en-IN")} PENDING
        </span>
      </div>

      <div className="p-4">
        {entries.length === 0 ? (
          <div className="border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-4 text-center text-xs font-medium text-[#64748B]">
            No root folders indexed yet.
          </div>
        ) : (
          <div className={`grid gap-3 ${entries.length >= 2 ? "grid-cols-2" : "grid-cols-1"}`}>
            {entries.slice(0, 4).map((entry, idx) => {
              const isFirst = idx % 2 === 0;
              const accentTop = isFirst
                ? "border-t-[4px] border-t-[#F59E0B]"
                : "border-t-[4px] border-t-[#E11D48]";
              const totalColor = isFirst ? "text-[#B45309]" : "text-[#BE123C]";
              const entryMissingFiles = entry.missingDcm + entry.missingPdf;

              return (
                <div
                  key={entry.id}
                  className={`border-[1.5px] border-[#0F172A] bg-[#FFFDF5] shadow-[2px_2px_0_#0F172A] p-3 flex flex-col justify-between gap-2.5 ${accentTop}`}
                >
                  <div>
                    <span className="inline-flex items-center rounded-[2px] bg-[#0B3C68] px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.05em] text-white whitespace-nowrap">
                      {entry.name} MISSING
                    </span>
                    <div
                      className={`mt-2 text-[16px] leading-tight font-extrabold font-mono tabular-nums ${totalColor}`}
                    >
                      {entry.hasTargetBaseline
                        ? `${entry.missingTotal.toLocaleString("en-IN")} ENCOUNTERS`
                        : "Baseline unavailable"}
                    </div>
                    {entry.hasTargetBaseline && entryMissingFiles > 0 && (
                      <div className="mt-0.5 text-[10px] font-semibold text-[#475569] tabular-nums">
                        {entryMissingFiles.toLocaleString("en-IN")} missing files (
                        {entry.missingDcm.toLocaleString("en-IN")} DCM &bull;{" "}
                        {entry.missingPdf.toLocaleString("en-IN")} PDF)
                      </div>
                    )}
                  </div>

                  {entry.hasTargetBaseline ? (
                    <>
                      <div className="grid grid-cols-2 gap-1.5">
                        <div className="border border-[#CBD5E1] bg-white px-2 py-1.5">
                          <div className="flex items-center gap-1 text-[10.5px] font-bold text-[#0F172A] font-mono tabular-nums">
                            <ScanLine className="h-3 w-3 shrink-0 text-[#0F766E]" aria-hidden="true" />
                            <span>{entry.missingDcm.toLocaleString("en-IN")}</span>
                          </div>
                          <div className="text-[9.5px] font-medium text-[#475569]">DICOM (.dcm)</div>
                        </div>
                        <div className="border border-[#CBD5E1] bg-white px-2 py-1.5">
                          <div className="flex items-center gap-1 text-[10.5px] font-bold text-[#0F172A] font-mono tabular-nums">
                            <FileText className="h-3 w-3 shrink-0 text-[#BE123C]" aria-hidden="true" />
                            <span>{entry.missingPdf.toLocaleString("en-IN")}</span>
                          </div>
                          <div className="text-[9.5px] font-medium text-[#475569]">Reports (.pdf)</div>
                        </div>
                      </div>

                      <div className={`text-[10.5px] font-bold font-mono tabular-nums ${totalColor}`}>
                        {entry.queueSharePercent.toFixed(1)}% of queue
                      </div>
                    </>
                  ) : (
                    <div className="text-[10.5px] font-medium text-[#64748B]">
                      Tracker Sheet baseline not configured for {entry.name}.
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="mt-3 pt-2.5 border-t border-[#E2E8F0] space-y-1 text-[10.5px] font-medium text-[#475569] tabular-nums">
          <div>
            {totalConducted.toLocaleString("en-IN")} conducted &minus;{" "}
            {completeEncounters.toLocaleString("en-IN")} complete ={" "}
            <strong className="text-[#0F172A]">
              {totalMissing.toLocaleString("en-IN")} encounters missing &ge;1 file
            </strong>
          </div>
          <div className="text-[10px] text-[#64748B]">
            Total missing files:{" "}
            <strong className="text-[#0F172A]">
              {totalMissingFiles.toLocaleString("en-IN")} ({totalDcmMiss.toLocaleString("en-IN")} DCM &bull;{" "}
              {totalPdfMiss.toLocaleString("en-IN")} PDF)
            </strong>{" "}
            &mdash; an encounter may be missing both.
          </div>
        </div>
      </div>
    </section>
  );
}
