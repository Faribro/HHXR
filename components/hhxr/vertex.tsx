"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import type { VertexCalendarPayload } from "@/types/hhxr";
import { getRelativeMinutesLabel } from "@/lib/dateUtils";
import { TopHeader } from "./TopHeader";
import { CascadeKpiStrip } from "./CascadeKpiStrip";
import { FooterBar } from "./FooterBar";

interface VertexProps {
  initialData: VertexCalendarPayload;
  showMonthSwitcher?: boolean;
  backHref?: string;
  backLabel?: string;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

export function VertexCalendar({
  initialData,
  showMonthSwitcher = true,
  backHref,
  backLabel,
}: VertexProps) {
  const [data, setData] = useState<VertexCalendarPayload>(initialData);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isLoadingMonth, setIsLoadingMonth] = useState(false);

  const [currentYear, currentMonthNum] = useMemo(() => {
    const [y, m] = data.yearMonth.split("-").map(Number);
    return [y || 2026, m || 1];
  }, [data.yearMonth]);

  const selectedIso = useMemo(() => {
    const withPending = data.days.find((d) => d.pending > 0);
    if (withPending) return withPending.date;
    const withData = data.days.find((d) => d.screened > 0);
    return withData?.date || data.days[0]?.date || "";
  }, [data.days]);

  const leadingBlanks = useMemo(() => {
    const first = new Date(Date.UTC(currentYear, currentMonthNum - 1, 1));
    const dow = first.getUTCDay(); // 0 Sun .. 6 Sat
    return dow === 0 ? 6 : dow - 1;
  }, [currentYear, currentMonthNum]);

  const loadMonth = async (targetYearMonth: string) => {
    if (targetYearMonth === data.yearMonth) return;
    setIsLoadingMonth(true);
    try {
      const res = await fetch(
        `/api/v1/states/${data.stateCode}/calendar?month=${targetYearMonth}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        setData((await res.json()) as VertexCalendarPayload);
      }
    } finally {
      setIsLoadingMonth(false);
    }
  };

  const handleStepMonth = (delta: number) => {
    const d = new Date(Date.UTC(currentYear, currentMonthNum - 1 + delta, 1));
    const nextYm = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    void loadMonth(nextYm);
  };

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      await fetch("/api/v1/sync", { method: "POST" });
      const res = await fetch(
        `/api/v1/states/${data.stateCode}/calendar?month=${data.yearMonth}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        setData((await res.json()) as VertexCalendarPayload);
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const screenedCount = data.kpis.screened;
  const referredCount = data.kpis.referred;
  const diagnosedTbCount = data.kpis.diagnosedTb;
  const tbTxCount = data.kpis.tbTreatmentInitiated;

  const safePct = (num: number, den: number) =>
    den > 0 ? Math.min(100, Math.max(0, (num / den) * 100)) : 0;

  const refOfScreened = safePct(referredCount, screenedCount);
  const diagOfRef = safePct(diagnosedTbCount, referredCount);
  const txOfDiag = safePct(tbTxCount, diagnosedTbCount);
  const screenedBar = screenedCount > 0 ? 100 : 0;

  const fmt = (n: number) => n.toLocaleString("en-IN");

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

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-3 space-y-3">
        {/* Tight Breadcrumb */}
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <Link
            href={backHref || "/dashboard/pm"}
            className="inline-flex items-center gap-1 font-semibold text-[#0F3A68] hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {backLabel || "Back to All States"}
          </Link>
          <span>›</span>
          <span className="uppercase font-medium text-slate-600">
            {data.stateName} ({data.stateCode})
          </span>
          <span>›</span>
          <span className="uppercase font-medium text-slate-600">
            Month-Wise Summary
          </span>
          <span>›</span>
          <span className="font-semibold uppercase text-slate-800">
            {data.monthLabel} Vertex Calendar
          </span>
        </div>

        {/* Month Heading + Compact Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 !mt-1">
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              {data.monthLabel}
            </h1>
            {isLoadingMonth && (
              <Loader2 className="w-4 h-4 animate-spin text-[#0F3A68]" />
            )}
          </div>

          {showMonthSwitcher && (
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => handleStepMonth(-1)}
                aria-label="Previous month"
                className="h-7 w-7 rounded-md border border-[#E2E8F0] bg-white hover:bg-slate-50 flex items-center justify-center text-slate-600 transition"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              {MONTH_NAMES.map((mn, idx) => {
                const mm = String(idx + 1).padStart(2, "0");
                const ym = `${currentYear}-${mm}`;
                const active = ym === data.yearMonth;
                return (
                  <button
                    key={ym}
                    type="button"
                    onClick={() => void loadMonth(ym)}
                    className={`h-7 px-2 rounded-md text-[11px] font-semibold transition ${
                      active
                        ? "bg-[#0F3A68] text-white shadow-sm"
                        : "bg-white border border-[#E2E8F0] text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {mn}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => handleStepMonth(1)}
                aria-label="Next month"
                className="h-7 w-7 rounded-md border border-[#E2E8F0] bg-white hover:bg-slate-50 flex items-center justify-center text-slate-600 transition"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* 5-Card Cascade KPI Strip */}
        <CascadeKpiStrip
          kpis={data.kpis}
          screenedLabel={`Total Screened in ${data.stateCode} (CXR)`}
        />

        {/* Expanded Vertex Calendar + Right Trends Sidebar */}
        <div className="grid grid-cols-1 xl:grid-cols-[1fr_280px] gap-4 items-start">
          <section className="bg-white border border-[#E2E8F0] rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-900">
                VERTEX (vertex.tsx) — {data.monthLabel} Daily Follow-Up &amp; Milestone Calendar
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-amber-500" /> Referred
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-600" /> Diagnosed
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-blue-600" /> TB Initiated
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-teal-600" /> ART Initiated
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-red-500" /> Pending Action
                </span>
                <span className="hidden md:inline text-slate-400">
                  (Click date to view full linelist on next page →)
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <div className="min-w-[720px]">
                {/* Weekday headers */}
                <div className="grid grid-cols-7 bg-slate-50 border-b border-[#E2E8F0]">
                  {WEEKDAYS.map((wd) => (
                    <div
                      key={wd}
                      className="py-2 px-3 text-center text-[11px] font-bold uppercase tracking-wider text-slate-500 border-r last:border-r-0 border-[#E2E8F0]"
                    >
                      {wd}
                    </div>
                  ))}
                </div>

                {/* Day Cells */}
                <div className="grid grid-cols-7">
                  {Array.from({ length: leadingBlanks }).map((_, i) => (
                    <div
                      key={`blank-${i}`}
                      className="min-h-[108px] bg-slate-50/40 border-r border-b border-[#E2E8F0]"
                    />
                  ))}

                  {data.days.map((d) => {
                    const isSelected = d.date === selectedIso;
                    return (
                      <Link
                        key={d.date}
                        href={`/dashboard/${data.stateCode}/${data.yearMonth}/${d.date}`}
                        className={`min-h-[108px] p-2.5 border-r border-b border-[#E2E8F0] transition flex flex-col justify-between ${
                          isSelected
                            ? "bg-[#0F3A68] text-white"
                            : "bg-white hover:bg-blue-50/60 text-slate-900"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1">
                          <span
                            className={`text-sm font-bold tabular-nums ${
                              isSelected ? "text-white" : "text-slate-900"
                            }`}
                          >
                            {d.day}
                            {isSelected && (
                              <span className="ml-1 text-[10px] font-semibold opacity-90">
                                (Selected Day)
                              </span>
                            )}
                          </span>
                          {d.pending > 0 && !isSelected && (
                            <span className="w-2 h-2 rounded-full bg-amber-500 mt-1 shrink-0" />
                          )}
                        </div>

                        <div className="space-y-0.5 text-[10.5px] leading-snug tabular-nums">
                          <div className={isSelected ? "text-blue-100" : "text-slate-700"}>
                            {d.screened} CXR{d.referred > 0 ? ` • ${d.referred} Referred` : ""}
                          </div>
                          {d.diagnosed > 0 && (
                            <div
                              className={
                                isSelected
                                  ? "text-emerald-200 font-semibold"
                                  : "text-[#15803D] font-semibold"
                              }
                            >
                              {d.diagnosed} Diagnosed
                            </div>
                          )}
                          {d.tbInitiated > 0 && (
                            <div
                              className={
                                isSelected ? "text-blue-100" : "text-[#2563EB] font-medium"
                              }
                            >
                              {d.tbInitiated} TB Tx Initiated
                            </div>
                          )}
                          {d.pending > 0 && (
                            <div
                              className={
                                isSelected
                                  ? "text-amber-200 font-semibold"
                                  : "text-[#B45309] font-semibold"
                              }
                            >
                              {d.pending} Pending
                            </div>
                          )}
                          {d.highlightInmate && (
                            <div
                              className={`truncate pt-0.5 text-[10px] ${
                                isSelected ? "text-white font-medium" : "text-slate-500"
                              }`}
                            >
                              {d.highlightInmate.patientName} ({d.highlightInmate.statusLabel})
                            </div>
                          )}
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* Right-Hand Minimalist Trends Sidebar */}
          <aside className="bg-white border border-[#E2E8F0] rounded-xl p-4 shadow-sm">
            <div className="mb-3.5">
              <h2 className="text-sm font-bold text-slate-900">
                Trends ({data.monthShortLabel})
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Milestone Summary &amp; Performance
              </p>
            </div>

            {/* Section 1: Cumulative Totals (2x2 Soft-Tinted Cards) */}
            <div className="space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {data.monthLabel.toUpperCase()} CUMULATIVE TOTALS
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2">
                  <div className="text-[10px] font-semibold text-slate-600 leading-tight">
                    Total Screened
                  </div>
                  <div className="text-lg font-bold text-slate-900 tabular-nums leading-snug mt-0.5">
                    {fmt(screenedCount)}
                  </div>
                  <div className="text-[10px] text-slate-500">CXR Screened</div>
                </div>

                <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-2">
                  <div className="text-[10px] font-semibold text-amber-900 leading-tight">
                    Suspected (Referred)
                  </div>
                  <div className="text-lg font-bold text-amber-900 tabular-nums leading-snug mt-0.5">
                    {fmt(referredCount)}
                  </div>
                  <div className="text-[10px] text-amber-800/80">Presumptive Cases</div>
                </div>

                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-2">
                  <div className="text-[10px] font-semibold text-emerald-900 leading-tight">
                    Diagnosed (TB)
                  </div>
                  <div className="text-lg font-bold text-emerald-900 tabular-nums leading-snug mt-0.5">
                    {fmt(diagnosedTbCount)}
                  </div>
                  <div className="text-[10px] text-emerald-800/80">Confirmed TB</div>
                </div>

                <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-2">
                  <div className="text-[10px] font-semibold text-blue-900 leading-tight">
                    TB Treatment Initiated
                  </div>
                  <div className="text-lg font-bold text-blue-900 tabular-nums leading-snug mt-0.5">
                    {fmt(tbTxCount)}
                  </div>
                  <div className="text-[10px] text-blue-800/80 tabular-nums">
                    Started ATT ({txOfDiag.toFixed(0)}%)
                  </div>
                </div>
              </div>
            </div>

            {/* Section 2: Monthly Cascade Conversion */}
            <div className="border-t border-slate-100 pt-4 mt-4 space-y-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                MONTHLY CASCADE CONVERSION
              </div>

              <div className="space-y-3 text-[11px] tabular-nums">
                {/* Row 1: Screened */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">Screened (CXR)</span>
                    <span className="font-semibold text-[#1E3A8A]">
                      {fmt(screenedCount)} • {screenedBar}%
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full bg-[#1E3A8A] transition-all ${
                        screenedCount > 0 ? "min-w-[6px]" : ""
                      }`}
                      style={{ width: `${screenedBar}%` }}
                    />
                  </div>
                </div>

                {/* Row 2: Suspected / Referred */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">Suspected / Referred</span>
                    <span className="font-semibold text-[#B45309]">
                      {fmt(referredCount)} • {refOfScreened.toFixed(1)}% of Screened
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full bg-[#F59E0B] transition-all ${
                        referredCount > 0 ? "min-w-[6px]" : ""
                      }`}
                      style={{ width: `${refOfScreened}%` }}
                    />
                  </div>
                </div>

                {/* Row 3: Diagnosed (TB) */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">Diagnosed (TB)</span>
                    <span className="font-semibold text-[#047857]">
                      {fmt(diagnosedTbCount)} • {diagOfRef.toFixed(1)}% of Referred
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full bg-[#10B981] transition-all ${
                        diagnosedTbCount > 0 ? "min-w-[6px]" : ""
                      }`}
                      style={{ width: `${diagOfRef}%` }}
                    />
                  </div>
                </div>

                {/* Row 4: TB Treatment Initiated */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">TB Treatment Initiated</span>
                    <span className="font-semibold text-[#2563EB]">
                      {fmt(tbTxCount)} • {txOfDiag.toFixed(1)}% of Diagnosed
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full bg-[#2563EB] transition-all ${
                        tbTxCount > 0 ? "min-w-[6px]" : ""
                      }`}
                      style={{ width: `${txOfDiag}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </main>

      <FooterBar extraText="Vertex Analytics Component (vertex.tsx) v2.5" />
    </div>
  );
}

export default VertexCalendar;
