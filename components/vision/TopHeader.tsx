"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft, FolderOpen, RefreshCw } from "lucide-react";

interface TopHeaderProps {
  isSyncing: boolean;
  onSync: () => void;
  onGoHome: () => void;
  activeLocation?: string;
  telemetryLabel?: string;
}

/**
 * Flush #FFF8E6 cream Light Comic-Swiss sub-header ribbon rendered directly
 * beneath HHXR's unified TopHeader inside `/vision`.
 */
export default function TopHeader({
  isSyncing,
  onSync,
  onGoHome,
  activeLocation = "Archive Root",
  telemetryLabel = "INDEX READY · DELTA SYNC ACTIVE",
}: TopHeaderProps) {
  return (
    <div className="w-full bg-[#FFF8E6] border-b-2 border-[#0F172A] print:hidden">
      <div className="mx-auto flex min-h-[44px] w-full max-w-[1600px] flex-wrap items-center justify-between gap-2 px-4 py-1.5 md:px-8">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <Link
            href="/dashboard/pm"
            prefetch={true}
            className="inline-flex items-center gap-1.5 text-[11.5px] font-bold tracking-[0.02em] text-[#0F172A] hover:text-[#4338CA] transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to SAMADHAAN HHXR</span>
          </Link>
          <span className="hidden sm:inline-block h-4 w-px bg-[#CBD5E1]" aria-hidden="true" />
          <button
            type="button"
            onClick={onGoHome}
            className="inline-flex items-center gap-1.5 text-[12px] font-extrabold tracking-tight text-[#0F172A] hover:text-[#4338CA] transition-colors whitespace-nowrap"
            aria-label="Archive Root"
          >
            <FolderOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{activeLocation}</span>
          </button>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="hidden md:inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-[#065F46]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" aria-hidden="true" />
            {telemetryLabel}
          </span>
          <button
            type="button"
            onClick={onSync}
            disabled={isSyncing}
            title="Sync with Google Drive"
            aria-label="Sync with Google Drive"
            className="inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] border-[#0F172A] bg-white px-3 py-1 text-[11.5px] font-bold text-[#0F172A] shadow-[2px_2px_0_#0F172A] hover:bg-[#FEF3C7] active:translate-x-[1px] active:translate-y-[1px] active:shadow-[1px_1px_0_#0F172A] disabled:opacity-50 transition-all"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin text-[#4338CA]" : ""}`}
            />
            <span>{isSyncing ? "Syncing…" : "Sync Drive"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
