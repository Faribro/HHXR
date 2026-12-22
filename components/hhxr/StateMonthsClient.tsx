"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronRight } from "lucide-react";
import type { StateMonthsPayload } from "@/types/hhxr";
import { getRelativeMinutesLabel } from "@/lib/dateUtils";
import { TopHeader } from "./TopHeader";
import { CascadeKpiStrip } from "./CascadeKpiStrip";
import { ConsistencyHeatmap } from "./ConsistencyHeatmap";
import { FooterBar } from "./FooterBar";

interface StateMonthsClientProps {
  initialData: StateMonthsPayload;
}

export function StateMonthsClient({ initialData }: StateMonthsClientProps) {
  const [data, setData] = useState<StateMonthsPayload>(initialData);
  const [isSyncing, setIsSyncing] = useState(false);

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      await fetch("/api/v1/sync", { method: "POST" });
      const res = await fetch(
        `/api/v1/states/${data.stateCode}/months?year=${data.year}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        setData((await res.json()) as StateMonthsPayload);
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const handleYearChange = async (year: number) => {
    const res = await fetch(
      `/api/v1/states/${data.stateCode}/months?year=${year}`,
      { cache: "no-store" }
    );
    if (res.ok) {
      setData((await res.json()) as StateMonthsPayload);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC]">
      <TopHeader
        mode="state"
        stateCode={data.stateCode}
        stateName={data.stateName}
        pcTrackerUrl={data.pcTrackerUrl}
        spmTrackerUrl={data.spmTrackerUrl}
        lastSyncLabel={getRelativeMinutesLabel(data.lastSyncedAt)}
        isSyncing={isSyncing}
        onSync={handleSync}
      />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-4 space-y-4">
        {/* Breadcrumb */}
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <Link
            href="/dashboard/pm"
            className="inline-flex items-center gap-1 font-semibold text-[#0F3A68] hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            All States
          </Link>
          <span>›</span>
          <span className="font-semibold uppercase tracking-wide text-slate-700">
            {data.stateName} ({data.stateCode}) — Month-Wise Summary
          </span>
        </div>

        {/* 5-Card State Cascade KPI Strip */}
        <CascadeKpiStrip
          kpis={data.kpis}
          screenedLabel={`Total Screened in ${data.stateCode} (CXR)`}
        />

        {/* Clean 5-Column Full-Card-Clickable Month Grid (No green dots, no bottom buttons) */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">
              Month-wise Breakdown ({data.year} Archive) • Select Month to View Calendar
            </h2>
            <div className="flex items-center gap-1.5">
              {data.availableYears.map((y) => (
                <button
                  key={y}
                  type="button"
                  onClick={() => handleYearChange(y)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold tabular-nums transition ${
                    y === data.year
                      ? "bg-[#0F3A68] text-white"
                      : "bg-white border border-[#E2E8F0] text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {y}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5">
            {data.months.map((m) => (
              <Link
                key={m.yearMonth}
                href={`/dashboard/${data.stateCode}/${m.yearMonth}`}
                className="group bg-white border border-[#E2E8F0] rounded-xl p-4 shadow-sm hover:border-[#0F3A68] hover:shadow-md transition-all flex flex-col gap-3 cursor-pointer"
              >
                {/* Header: Month Label + Right Chevron ONLY (No green active dot) */}
                <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
                  <span className="text-[15px] font-bold text-[#0F3A68] group-hover:text-[#2563EB] transition-colors">
                    {m.label}
                  </span>
                  <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#0F3A68] group-hover:translate-x-0.5 transition-all" />
                </div>

                {/* Clean Text-Only Metric Rows */}
                <div className="space-y-2.5 text-xs tabular-nums">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-slate-500">Screened</span>
                    <span className="font-semibold text-slate-900 text-right leading-snug">
                      {m.kpis.screened.toLocaleString("en-IN")} CXR • {m.kpis.referred.toLocaleString("en-IN")} Ref
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Diagnosed</span>
                    <span className="font-semibold text-slate-900 text-right">
                      {m.kpis.diagnosedTotal} ({m.kpis.diagnosedTb} TB • {m.kpis.diagnosedHiv} HIV)
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">TB Treatment</span>
                    <span className="font-semibold text-right">
                      <span className="text-slate-900">
                        {m.kpis.tbTreatmentInitiated} / {m.kpis.diagnosedTb}
                      </span>{" "}
                      <span className="text-[#15803D]">
                        ({m.kpis.tbLinkagePct.toFixed(0)}%)
                      </span>
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">ART Initiated</span>
                    <span className="font-semibold text-slate-900 text-right">
                      {m.kpis.artInitiated} / {m.kpis.diagnosedHiv} ({m.kpis.artLinkagePct.toFixed(0)}%)
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-50">
                    <span className="text-slate-500 leading-tight">Pending Follow-Up</span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap ${
                        m.kpis.pendingFollowUp > 0
                          ? "bg-[#FEF3C7] text-[#B45309]"
                          : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {m.kpis.pendingFollowUp.toLocaleString("en-IN")} Pending
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>

        {/* Full-Width State Heatmap */}
        <ConsistencyHeatmap
          title={`${data.stateName} (${data.stateCode}) — Daily Follow-Up & Treatment Initiation Activity (${data.year})`}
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
