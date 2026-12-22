"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, FileSpreadsheet } from "lucide-react";
import type { PmSummaryPayload } from "@/types/hhxr";
import { getRelativeMinutesLabel } from "@/lib/dateUtils";
import { TopHeader } from "./TopHeader";
import { CascadeKpiStrip } from "./CascadeKpiStrip";
import { ConsistencyHeatmap } from "./ConsistencyHeatmap";
import { FooterBar } from "./FooterBar";

interface PmConsolidatedClientProps {
  initialData: PmSummaryPayload;
  hhxrArchiveUrl: string;
}

export function PmConsolidatedClient({
  initialData,
  hhxrArchiveUrl,
}: PmConsolidatedClientProps) {
  const [data, setData] = useState<PmSummaryPayload>(initialData);
  const [selectedState, setSelectedState] = useState<string>("ALL");
  const [isSyncing, setIsSyncing] = useState(false);

  const visibleStates = useMemo(() => {
    if (selectedState === "ALL") return data.states;
    return data.states.filter((s) => s.code === selectedState);
  }, [data.states, selectedState]);

  const activeKpis = useMemo(() => {
    if (selectedState === "ALL") return data.nationalKpis;
    return visibleStates[0]?.kpis || data.nationalKpis;
  }, [data.nationalKpis, selectedState, visibleStates]);

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      await fetch("/api/v1/sync", { method: "POST" });
      const res = await fetch(`/api/v1/states?year=${data.year}`, { cache: "no-store" });
      if (res.ok) {
        const next = (await res.json()) as PmSummaryPayload;
        setData(next);
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const handleYearChange = async (year: number) => {
    const res = await fetch(`/api/v1/states?year=${year}`, { cache: "no-store" });
    if (res.ok) {
      const next = (await res.json()) as PmSummaryPayload;
      setData(next);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC]">
      <TopHeader
        mode="pm"
        hhxrArchiveUrl={hhxrArchiveUrl}
        lastSyncLabel={getRelativeMinutesLabel(data.lastSyncedAt)}
        isSyncing={isSyncing}
        onSync={handleSync}
      />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 space-y-4">
        {/* Heading Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              Project Manager (PM) Consolidated
            </h1>
            {data.dataSource === "demo" && (
              <p className="text-[11px] font-medium text-[#B45309] mt-0.5">
                Preview dataset active (connect Google Cloud ADC to load live Drive/Sheets trackers).
              </p>
            )}
          </div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Project Manager (PM) View • All States Consolidated
          </div>
        </div>

        {/* 5-Card Cascade KPI Strip */}
        <CascadeKpiStrip kpis={activeKpis} />

        {/* Multi-State Filters */}
        <section className="bg-white border border-[#E2E8F0] rounded-xl px-4 py-3 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
            Multi-State Filters
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedState("ALL")}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold transition ${
                selectedState === "ALL"
                  ? "bg-[#0F3A68] text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              All States ({data.states.length})
            </button>
            {data.states.map((s) => (
              <button
                key={s.code}
                type="button"
                onClick={() => setSelectedState(s.code)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold transition ${
                  selectedState === s.code
                    ? "bg-[#0F3A68] text-white"
                    : "bg-white border border-[#E2E8F0] text-slate-700 hover:bg-slate-50"
                }`}
              >
                {s.name} ({s.code})
              </button>
            ))}
          </div>
        </section>

        {/* State-wise Consolidated Breakdown Table (No side drawer) */}
        <section className="bg-white border border-[#E2E8F0] rounded-xl shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-slate-900">
              State-wise Consolidated Breakdown
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {visibleStates.length} state{visibleStates.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-[#E2E8F0] text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-4">State</th>
                  <th className="py-2.5 px-3 text-right">Screened (CXR)</th>
                  <th className="py-2.5 px-3 text-right">Referred</th>
                  <th className="py-2.5 px-3 text-right">Diagnosed</th>
                  <th className="py-2.5 px-3 text-right">TB Linkage</th>
                  <th className="py-2.5 px-3 text-right">ART Linkage</th>
                  <th className="py-2.5 px-3 text-right">Pending Follow-Up</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {visibleStates.map((row) => (
                  <tr key={row.code} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 font-semibold text-slate-900">
                      <Link
                        href={`/dashboard/${row.code}`}
                        className="hover:text-[#0F3A68] hover:underline"
                      >
                        {row.name}
                      </Link>
                      <span className="ml-2 text-xs font-medium text-slate-400">
                        ({row.code})
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-800">
                      {row.kpis.screened.toLocaleString("en-IN")}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-800">
                      {row.kpis.referred.toLocaleString("en-IN")}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-800">
                      {row.kpis.diagnosedTotal.toLocaleString("en-IN")}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums font-semibold text-[#15803D]">
                      {row.kpis.tbLinkagePct.toFixed(0)}%
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums font-semibold text-teal-700">
                      {row.kpis.artLinkagePct.toFixed(0)}%
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-xs font-semibold ${
                          row.kpis.pendingFollowUp > 0
                            ? "bg-[#FEF3C7] text-[#B45309]"
                            : "bg-[#DCFCE7] text-[#15803D]"
                        }`}
                      >
                        {row.kpis.pendingFollowUp.toLocaleString("en-IN")}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                        {row.pcTrackerUrl && (
                          <a
                            href={row.pcTrackerUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#E2E8F0] bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 transition"
                          >
                            <FileSpreadsheet className="w-3 h-3 text-[#15803D]" />
                            Open PC Tracker
                          </a>
                        )}
                        {row.spmTrackerUrl && (
                          <a
                            href={row.spmTrackerUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#E2E8F0] bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 transition"
                          >
                            <FileSpreadsheet className="w-3 h-3 text-[#15803D]" />
                            Open SPM &amp; M&amp;E Tracker
                          </a>
                        )}
                        <Link
                          href={`/dashboard/${row.code}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#2563EB] hover:bg-blue-700 text-white text-[11px] font-semibold transition"
                        >
                          View Linelist
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
                {visibleStates.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-sm text-slate-500">
                      No states discovered under the configured Drive root folder yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Full-Width Multi-State Heatmap */}
        <ConsistencyHeatmap
          title="Multi-State Follow-Up Heatmap & Consistency Calendar"
          subtitle={`Daily screening & follow-up activity across all states (${data.year})`}
          buckets={data.heatmap}
          year={data.year}
          availableYears={data.availableYears}
          onYearChange={handleYearChange}
        />
      </main>

      <FooterBar />
    </div>
  );
}
