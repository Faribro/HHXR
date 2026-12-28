"use client";

import React from "react";
import type { DriveTreeResponse } from "@/lib/vision/driveIndex";

interface TelemetryCardProps {
  telemetry: DriveTreeResponse["telemetry"];
  syncPercent: number;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let val = bytes;
  let i = 0;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i += 1;
  }
  return `${val.toFixed(val >= 100 || i === 0 ? 0 : 2)} ${units[i]}`;
}

function formatSyncTime(iso: string | null): string {
  if (!iso) return "Not synced yet";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function TelemetryCard({ telemetry, syncPercent }: TelemetryCardProps) {
  // Strictly derived from live Drive/Sheet sync completion (zero hardcoded numbers)
  const gaugePercent = Number.isFinite(syncPercent)
    ? Math.max(0, Math.min(100, syncPercent))
    : 0;
  const circumference = 2 * Math.PI * 24;
  const dashOffset = circumference * (1 - gaugePercent / 100);

  return (
    <section
      aria-label="Cloud Run and Drive API Metrics"
      className="border-2 border-[#0F172A] bg-white rounded-none shadow-[4px_4px_0_#0F172A] overflow-hidden"
    >
      <div className="bg-[#FFF8E6] border-b-2 border-[#0F172A] px-4 py-2.5 flex items-center justify-between gap-2">
        <h3 className="text-[11.5px] font-extrabold uppercase tracking-[0.06em] text-[#0F172A]">
          Drive API Telemetry
        </h3>
        <span className="border border-[#0F172A] bg-white px-2 py-0.5 text-[9.5px] font-mono font-bold text-[#334155]">
          {telemetry.apiVersion}
        </span>
      </div>

      <div className="p-4 flex items-center gap-4">
        <div className="relative h-14 w-14 shrink-0">
          <svg viewBox="0 0 60 60" className="h-14 w-14 -rotate-90" aria-hidden="true">
            <circle cx="30" cy="30" r="24" fill="none" stroke="#E2E8F0" strokeWidth="7" />
            <circle
              cx="30"
              cy="30"
              r="24"
              fill="none"
              stroke="#0F172A"
              strokeWidth="7"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              strokeLinecap="butt"
            />
          </svg>
          <span className="absolute inset-0 flex items-center justify-center font-mono text-[10px] font-extrabold text-[#0F172A] tabular-nums">
            {Math.round(gaugePercent)}%
          </span>
        </div>

        <div className="grid flex-1 grid-cols-3 gap-2">
          <div>
            <div className="text-sm font-extrabold font-mono text-[#0F172A] tabular-nums">
              {formatBytes(telemetry.totalStorageBytes)}
            </div>
            <div className="text-[10.5px] font-semibold text-[#64748B]">Storage</div>
          </div>
          <div>
            <div className="text-sm font-extrabold font-mono text-[#0F172A] tabular-nums">
              {telemetry.indexedNodeCount.toLocaleString("en-IN")}
            </div>
            <div className="text-[10.5px] font-semibold text-[#64748B]">Nodes</div>
          </div>
          <div>
            <div className="text-sm font-extrabold font-mono text-[#0F172A] tabular-nums">
              {telemetry.brokenLinksCount}
            </div>
            <div className="text-[10.5px] font-semibold text-[#64748B]">Broken</div>
          </div>
        </div>
      </div>

      <div className="px-4 py-2 border-t border-[#E2E8F0] bg-[#F8FAFC] text-[10.5px] font-mono font-medium text-[#475569] tabular-nums">
        {telemetry.lastSyncedAt
          ? `Last sync: ${formatSyncTime(telemetry.lastSyncedAt)}`
          : `Indexing… (${telemetry.indexedNodeCount.toLocaleString("en-IN")} nodes)`}
      </div>
    </section>
  );
}
