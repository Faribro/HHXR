"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Download,
  FileImage,
  FileText,
  NotebookPen,
  Search,
  X,
} from "lucide-react";
import type { DailyLinelistPayload, InmateRecord } from "@/types/hhxr";
import { getRelativeMinutesLabel } from "@/lib/dateUtils";
import {
  AVAILABLE_YEARS,
  buildInmateStageSegments,
  buildPendingNotifications,
  formatDayStepperLabel,
  formatMonthStepperLabel,
  resolveAdjacentDay,
  resolveAdjacentMonth,
  type ScopedNotificationInput,
} from "@/lib/monthNav";
import {
  countActiveColumnFilters,
  getFacetedOptions,
  matchesColumnFilters,
  type ColumnFilterState,
  type FilterableColumnKey,
} from "@/lib/linelistFilters";
import {
  INMATE_ROW_LEGEND_ORDER,
  INMATE_ROW_THEMES,
  computeInmateThemeCounts,
  resolveInmateRowTheme,
  type InmateRowThemeKey,
} from "@/lib/linelistRowTheme";
import { TopHeader } from "./TopHeader";
import { CascadeKpiStrip, type CascadeStageFilter } from "./CascadeKpiStrip";
import { ColumnFilterHeader } from "./ColumnFilterHeader";
import { FooterBar } from "./FooterBar";

interface DailyLinelistClientProps {
  initialData: DailyLinelistPayload;
  routeStateParam?: string;
  samadhaanOsBaseUrl: string;
}

type StatusFilter =
  | "all"
  | "presumptive"
  | "pending_referral"
  | "pending_treatment"
  | "completed"
  | "pending_diagnosis"
  | "pending_art";

function EmDash() {
  return (
    <span className="text-slate-300 font-medium select-none">
      <span aria-hidden="true">—</span>
      <span className="sr-only">Not applicable</span>
    </span>
  );
}

function formatShortDayMon(dateDisplay: string, iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (m) {
    const names = [
      "Jan", "Feb", "Mar", "Apr", "May", "Jun",
      "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    return `${Number(m[3])} ${names[Number(m[2]) - 1]}`;
  }
  return dateDisplay.replace(/'\d{2}$/, "");
}

function stageToFilter(stage: CascadeStageFilter): StatusFilter {
  switch (stage) {
    case "screened":
      return "all";
    case "suspected":
    case "referred":
      return "presumptive";
    case "diagnosed":
      return "all";
    case "tbTx":
      return "pending_treatment";
    case "artTx":
      return "pending_art";
  }
}

export function DailyLinelistClient({
  initialData,
  routeStateParam,
  samadhaanOsBaseUrl,
}: DailyLinelistClientProps) {
  const router = useRouter();
  const [data, setData] = useState<DailyLinelistPayload>(initialData);
  const [scopeMode, setScopeMode] = useState<"day" | "month">("day");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [themeFilter, setThemeFilter] = useState<InmateRowThemeKey | "ALL">("ALL");
  const [selectedStage, setSelectedStage] = useState<CascadeStageFilter | null>(null);
  const [columnFilters, setColumnFilters] = useState<ColumnFilterState>({});
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [openMenuUp, setOpenMenuUp] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  const effectiveStateParam = routeStateParam || data.stateCode;

  // Keep local state in sync when navigating between dates
  useEffect(() => {
    setData(initialData);
    setOpenMenuId(null);
  }, [initialData]);

  // Escape & outside-click handling for popover and stage highlight
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenMenuId(null);
        setSelectedStage(null);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (
        openMenuId &&
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setOpenMenuId(null);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onMouseDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onMouseDown);
    };
  }, [openMenuId]);

  const scopedRecords = useMemo(() => {
    if (scopeMode === "month" && data.monthRecords) {
      return data.monthRecords;
    }
    return data.records;
  }, [data.monthRecords, data.records, scopeMode]);

  const toThemeInput = (r: InmateRecord) => ({
    isSuspected: r.isPresumptive,
    cxrResult: r.cxrResult,
    referredDate: r.isReferred ? r.referralFacility || "referred" : null,
    referralStatus: r.isReferred ? "referred" : null,
    isTbPositive: r.isTbDiagnosed,
    isHivPositive: r.isHivPositive,
    diagnosisResult: r.diagnosisResult,
    tbTxInitiated: r.isTbTreatmentInitiated,
    artInitiated: r.isArtInitiated,
    tbTxDate: r.tbTreatmentDate,
    artDate: r.artDate,
  });

  const themeCounts = useMemo(
    () => computeInmateThemeCounts(scopedRecords.map(toThemeInput)),
    [scopedRecords]
  );

  const baseFilteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedRecords.filter((r) => {
      if (themeFilter !== "ALL") {
        if (resolveInmateRowTheme(toThemeInput(r)).key !== themeFilter) {
          return false;
        }
      } else if (selectedStage === "diagnosed") {
        const hasDx = r.isTbDiagnosed || r.isHivPositive;
        if (!hasDx) return false;
      } else if (statusFilter === "presumptive" && !r.isPresumptive) {
        return false;
      } else if (
        statusFilter !== "all" &&
        statusFilter !== "presumptive" &&
        r.derivedStatus !== statusFilter
      ) {
        return false;
      }

      if (!q) return true;
      return (
        r.inmateId.toLowerCase().includes(q) ||
        r.patientName.toLowerCase().includes(q) ||
        r.prisonFacility.toLowerCase().includes(q) ||
        r.derivedStatusLabel.toLowerCase().includes(q)
      );
    });
  }, [scopedRecords, search, selectedStage, statusFilter, themeFilter]);

  const filteredRecords = useMemo(
    () =>
      baseFilteredRecords.filter((r) => matchesColumnFilters(r, columnFilters)),
    [baseFilteredRecords, columnFilters]
  );

  const activeColumnFilterCount = useMemo(
    () => countActiveColumnFilters(columnFilters),
    [columnFilters]
  );

  const setColFilter = (col: FilterableColumnKey, values: string[]) => {
    setColumnFilters((prev) => {
      if (values.length === 0) {
        const next = { ...prev };
        delete next[col];
        return next;
      }
      return { ...prev, [col]: values };
    });
  };

  const counts = useMemo(() => {
    const c = {
      all: scopedRecords.length,
      presumptive: 0,
      pending_referral: 0,
      pending_treatment: 0,
      completed: 0,
      pending_diagnosis: 0,
      pending_art: 0,
    };
    for (const r of scopedRecords) {
      if (r.isPresumptive) c.presumptive += 1;
      if (r.derivedStatus in c) {
        c[r.derivedStatus as keyof typeof c] += 1;
      }
    }
    return c;
  }, [scopedRecords]);

  // Scoped Notification Bell items built from active month/day records
  const notifications = useMemo(() => {
    const byKey = new Map<string, ScopedNotificationInput>();
    for (const r of data.monthRecords || data.records) {
      if (r.derivedStatus === "completed") continue;
      const urgency =
        r.nextStep === "tb_treatment"
          ? "tb_tx"
          : r.nextStep === "art_linkage"
          ? "art_tx"
          : "referral";
      const ym = r.cxrDate ? r.cxrDate.slice(0, 7) : data.yearMonth;
      const key = `${ym}|${r.cxrDate || ""}|${urgency}`;
      const existing = byKey.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        byKey.set(key, {
          stateCode: data.stateCode,
          yearMonth: ym,
          date: r.cxrDate || undefined,
          urgency,
          count: 1,
        });
      }
    }
    return buildPendingNotifications([...byKey.values()], data.stateCode);
  }, [data.monthRecords, data.records, data.stateCode, data.yearMonth]);

  const prevTarget = useMemo(() => {
    if (scopeMode === "day") {
      const prev = data.prevDate ?? resolveAdjacentDay(data.date, -1, AVAILABLE_YEARS);
      return prev
        ? `/dashboard/${encodeURIComponent(effectiveStateParam)}/${prev.slice(0, 7)}/${prev}`
        : null;
    }
    const prevYm = resolveAdjacentMonth(data.yearMonth, -1, AVAILABLE_YEARS);
    return prevYm
      ? `/dashboard/${encodeURIComponent(effectiveStateParam)}/${prevYm}/${prevYm}-01`
      : null;
  }, [data.date, data.prevDate, data.yearMonth, effectiveStateParam, scopeMode]);

  const nextTarget = useMemo(() => {
    if (scopeMode === "day") {
      const next = data.nextDate ?? resolveAdjacentDay(data.date, 1, AVAILABLE_YEARS);
      return next
        ? `/dashboard/${encodeURIComponent(effectiveStateParam)}/${next.slice(0, 7)}/${next}`
        : null;
    }
    const nextYm = resolveAdjacentMonth(data.yearMonth, 1, AVAILABLE_YEARS);
    return nextYm
      ? `/dashboard/${encodeURIComponent(effectiveStateParam)}/${nextYm}/${nextYm}-01`
      : null;
  }, [data.date, data.nextDate, data.yearMonth, effectiveStateParam, scopeMode]);

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      await fetch("/api/v1/sync", { method: "POST" });
      const res = await fetch(
        `/api/v1/states/${encodeURIComponent(effectiveStateParam)}/linelist?month=${data.yearMonth}&date=${data.date}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        setData((await res.json()) as DailyLinelistPayload);
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const handleExportCsv = () => {
    const header = [
      "Inmate ID",
      "Patient Name",
      "Age",
      "Sex",
      "Prison Facility",
      "Screening Date",
      "Screening Result",
      "Referral Status",
      "Diagnosis",
      "TB Treatment",
      "ART Initiation",
      "Status",
    ];
    const lines = [
      header.join(","),
      ...filteredRecords.map((r) =>
        [
          r.inmateId,
          r.patientName,
          r.age,
          r.sex,
          r.prisonFacility,
          r.cxrDateDisplay,
          r.cxrResult,
          r.referralFacility || r.referralStatus,
          r.diagnosisResult,
          r.tbTreatmentStatus,
          r.artStatus,
          r.derivedStatusLabel,
        ]
          .map((v) => `"${String(v || "").replace(/"/g, '""')}"`)
          .join(",")
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${data.stateCode}_${scopeMode === "month" ? data.yearMonth : data.date}_linelist.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleToggleStage = (stage: CascadeStageFilter) => {
    if (selectedStage === stage) {
      setSelectedStage(null);
      setStatusFilter("all");
      return;
    }
    setSelectedStage(stage);
    setStatusFilter(stageToFilter(stage));
  };

  const handleResetFilters = () => {
    setSearch("");
    setStatusFilter("all");
    setSelectedStage(null);
    setColumnFilters({});
  };

  const baseUrl = samadhaanOsBaseUrl.replace(/\/+$/, "");

  const renderTimelineDropdown = (r: InmateRecord, flipUp: boolean) => {
    const updateHref = (step: string) =>
      `/dashboard/${encodeURIComponent(effectiveStateParam)}/${data.yearMonth}/${data.date}/${encodeURIComponent(r.inmateId)}/update?step=${step}`;

    const steps = [
      {
        key: "referral",
        label: "Update Referral Status",
        done: r.isReferred,
        isNext: r.nextStep === "referral",
      },
      {
        key: "diagnosis",
        label: "Update Diagnosis Result",
        done: Boolean(r.testResult && !/pending|awaited/i.test(r.testResult)),
        isNext: r.nextStep === "diagnosis",
      },
      {
        key: "tb_treatment",
        label: "Initiate TB Treatment",
        done: r.isTbTreatmentInitiated,
        isNext: r.nextStep === "tb_treatment",
      },
      {
        key: "art_linkage",
        label: "Initiate ART Linkage",
        done: r.isArtInitiated,
        isNext: r.nextStep === "art_linkage",
      },
    ];

    const viewerQs = new URLSearchParams();
    if (data.date) viewerQs.set("date", data.date);
    if (r.prisonFacility) viewerQs.set("facility", r.prisonFacility);
    const viewerTail = viewerQs.toString() ? `?${viewerQs.toString()}` : "";
    const dcmUrl = `/viewer/scan/${encodeURIComponent(data.stateCode)}/${encodeURIComponent(r.inmateId)}${viewerTail}`;
    const pdfUrl = `/viewer/report/${encodeURIComponent(data.stateCode)}/${encodeURIComponent(r.inmateId)}${viewerTail}`;
    void baseUrl;

    return (
      <div
        role="menu"
        aria-label={`Actions for ${r.patientName}`}
        className={`absolute right-0 w-72 bg-white border-[1.5px] border-[#0A0A0A] rounded-[2px] z-50 overflow-hidden text-left ${
          flipUp ? "bottom-full mb-1.5" : "top-full mt-1.5"
        }`}
      >
        <div className="px-3.5 py-2 bg-neutral-50 border-b border-[#111111] text-[10px] font-bold uppercase tracking-[0.07em] text-[#0A0A0A] truncate">
          Follow-Up Timeline — {r.patientName}
        </div>

        {/* Vertical 4-Step Clinical Progress Timeline */}
        <div className="py-1.5 px-1.5 relative">
          {steps.map((st, idx) => (
            <Link
              key={st.key}
              href={updateHref(st.key)}
              role="menuitem"
              onClick={() => setOpenMenuId(null)}
              className={`relative flex items-center justify-between gap-2 px-2.5 py-2 text-xs font-medium transition-colors ${
                st.isNext
                  ? "bg-blue-50 text-[#0F3A68] font-semibold"
                  : "hover:bg-neutral-100 text-[#111111]"
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="relative flex items-center justify-center w-4 h-4 shrink-0">
                  {idx < steps.length - 1 && (
                    <span
                      className={`absolute top-4 left-1/2 -translate-x-1/2 w-[1.5px] h-5 ${
                        st.done ? "bg-[#15803D]/50" : "bg-neutral-200"
                      }`}
                    />
                  )}
                  {st.done ? (
                    <CheckCircle2 className="w-4 h-4 text-[#15803D] bg-white rounded-full relative z-10" />
                  ) : st.isNext ? (
                    <span className="w-3.5 h-3.5 rounded-full border-2 border-[#2563EB] bg-blue-100 flex items-center justify-center relative z-10">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB]" />
                    </span>
                  ) : (
                    <Circle className="w-3.5 h-3.5 text-slate-300 bg-white rounded-full relative z-10" />
                  )}
                </div>
                <span className="truncate">{st.label}</span>
              </div>

              {st.done ? (
                <span className="px-1.5 py-0.5 rounded-[2px] bg-[#DCFCE7] text-[#15803D] text-[10px] font-bold shrink-0">
                  Done
                </span>
              ) : st.isNext ? (
                <span className="px-1.5 py-0.5 rounded-[2px] bg-blue-100 text-[#2563EB] text-[10px] font-bold shrink-0">
                  Next
                </span>
              ) : null}
            </Link>
          ))}
        </div>

        <div className="border-t border-neutral-200 px-3.5 py-2 bg-neutral-50">
          <div className="text-[10px] font-bold uppercase tracking-[0.07em] text-neutral-500 mb-1.5">
            SAMADHAAN OS Archive
          </div>
          <div className="space-y-1">
            <a
              href={dcmUrl}
              target="_blank"
              rel="noopener noreferrer"
              role="menuitem"
              className="flex items-center justify-between gap-2 px-2 py-1.5 hover:bg-white text-xs font-medium text-[#111111] transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <FileImage className="w-3.5 h-3.5 text-[#15803D]" />
                View Screening Scan (.dcm)
              </span>
              <span className="px-1.5 py-0.5 rounded-[2px] bg-[#DCFCE7] text-[#15803D] text-[9px] font-bold">
                SAMADHAAN
              </span>
            </a>
            <a
              href={pdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              role="menuitem"
              className="flex items-center justify-between gap-2 px-2 py-1.5 hover:bg-white text-xs font-medium text-[#111111] transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <FileText className="w-3.5 h-3.5 text-[#B91C1C]" />
                View Medical Report (.pdf)
              </span>
              <span className="px-1.5 py-0.5 rounded-[2px] bg-[#FEE2E2] text-[#B91C1C] text-[9px] font-bold">
                SAMADHAAN
              </span>
            </a>
          </div>
        </div>

        <div className="border-t border-neutral-200 p-1.5">
          <Link
            href={updateHref("notes")}
            role="menuitem"
            onClick={() => setOpenMenuId(null)}
            className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-neutral-100 text-xs font-medium text-[#111111] transition-colors"
          >
            <NotebookPen className="w-3.5 h-3.5 text-neutral-600" />
            Add Follow-Up Note / Audit Log
          </Link>
        </div>
      </div>
    );
  };

  const activeKpis = scopeMode === "day" ? data.dayKpis : data.monthKpis;
  const stepperLabel =
    scopeMode === "day"
      ? formatDayStepperLabel(data.date)
      : formatMonthStepperLabel(data.yearMonth);

  const filterTabs: Array<[StatusFilter, string, number]> = [
    ["all", "ALL", counts.all],
    ["presumptive", "SUSPECTED", counts.presumptive],
    ["pending_referral", "PENDING REF", counts.pending_referral],
    ["pending_treatment", "PENDING TX", counts.pending_treatment],
    ["completed", "COMPLETED", counts.completed],
    ["pending_diagnosis", "PENDING DX", counts.pending_diagnosis],
    ["pending_art", "PENDING ART", counts.pending_art],
  ];

  const isFiltered =
    search.trim().length > 0 ||
    statusFilter !== "all" ||
    selectedStage !== null ||
    activeColumnFilterCount > 0;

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
        notifications={notifications}
      />

      <main className="flex-1 max-w-[1320px] w-full mx-auto px-4 sm:px-6 pt-3.5 pb-6">
        {/* 1. Single-Row Swiss Command Bar (flush with Cards 01–05, mb-6 clearance) */}
        <nav
          aria-label="Linelist scope and date navigation"
          className="w-full mb-6 bg-white border-[1.5px] border-[#0A0A0A] rounded-[2px] flex flex-col md:flex-row md:items-stretch md:h-12"
        >
          {/* Row 1 (mobile) / Compartments 1 & 2 */}
          <div className="flex items-stretch flex-1 min-w-0 h-11 md:h-auto border-b border-[#111111] md:border-b-0">
            <Link
              href={`/dashboard/${encodeURIComponent(effectiveStateParam)}/${data.yearMonth}`}
              className="shrink-0 px-3.5 flex items-center gap-1.5 whitespace-nowrap text-[11.5px] font-bold tracking-[0.07em] uppercase text-[#0A0A0A] border-r border-[#111111] hover:bg-neutral-100 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" strokeWidth={2.4} aria-hidden="true" />
              <span>Calendar</span>
            </Link>

            <div className="flex-1 min-w-0 px-4 flex items-center text-[13px] font-extrabold tracking-[0.02em] text-[#0A0A0A] uppercase whitespace-nowrap truncate">
              {data.stateName} ({data.stateCode}) • {scopedRecords.length.toLocaleString("en-IN")}{" "}
              {scopedRecords.length === 1 ? "Inmate" : "Inmates"} Screened
            </div>
          </div>

          {/* Row 2 (mobile) / Compartments 3 & 4 */}
          <div className="flex items-stretch h-11 md:h-auto shrink-0">
            {/* Flush DAY | MONTH Toggle */}
            <div className="flex items-stretch md:border-l border-r border-[#111111]">
              <button
                type="button"
                onClick={() => {
                  setScopeMode("day");
                  setOpenMenuId(null);
                }}
                aria-pressed={scopeMode === "day"}
                className={`px-4 text-[11.5px] font-extrabold tracking-[0.07em] uppercase transition-colors cursor-pointer ${
                  scopeMode === "day"
                    ? "bg-[#0A0A0A] text-white"
                    : "bg-white text-[#111111] hover:bg-neutral-100"
                }`}
              >
                Day
              </button>
              <button
                type="button"
                onClick={() => {
                  setScopeMode("month");
                  setOpenMenuId(null);
                }}
                aria-pressed={scopeMode === "month"}
                className={`px-4 text-[11.5px] font-extrabold tracking-[0.07em] uppercase border-l border-[#111111] transition-colors cursor-pointer ${
                  scopeMode === "month"
                    ? "bg-[#0A0A0A] text-white"
                    : "bg-white text-[#111111] hover:bg-neutral-100"
                }`}
              >
                Month
              </button>
            </div>

            {/* Chronological Date / Month Stepper */}
            <div className="flex items-stretch flex-1 md:flex-initial">
              <button
                type="button"
                disabled={!prevTarget}
                onClick={() => prevTarget && router.push(prevTarget)}
                aria-label={scopeMode === "day" ? "Previous day" : "Previous month"}
                className={`w-10 flex items-center justify-center transition-colors ${
                  prevTarget
                    ? "text-[#0A0A0A] hover:bg-neutral-100 cursor-pointer"
                    : "text-[#94A3B8] cursor-not-allowed bg-white"
                }`}
              >
                <ChevronLeft className="w-4 h-4" strokeWidth={2.4} aria-hidden="true" />
              </button>

              <span className="flex-1 md:flex-initial min-w-[118px] px-2 flex items-center justify-center text-[12px] font-extrabold tracking-[0.05em] text-[#0A0A0A] tabular-nums whitespace-nowrap">
                {stepperLabel}
              </span>

              <button
                type="button"
                disabled={!nextTarget}
                onClick={() => nextTarget && router.push(nextTarget)}
                aria-label={scopeMode === "day" ? "Next day" : "Next month"}
                className={`w-10 flex items-center justify-center transition-colors ${
                  nextTarget
                    ? "text-[#0A0A0A] hover:bg-neutral-100 cursor-pointer"
                    : "text-[#94A3B8] cursor-not-allowed bg-white"
                }`}
              >
                <ChevronRight className="w-4 h-4" strokeWidth={2.4} aria-hidden="true" />
              </button>
            </div>
          </div>
        </nav>

        {/* 2. Chamfered 01–05 Cascade Nodes */}
        <CascadeKpiStrip
          kpis={activeKpis}
          screenedLabel={
            scopeMode === "day"
              ? `Screened (${data.dateDisplay})`
              : `Screened (${data.monthShortLabel})`
          }
          subMode={scopeMode === "day" ? "day_vs_month" : "default"}
          monthKpis={data.monthKpis}
          selectedStage={selectedStage}
          onSelectStage={handleToggleStage}
        />

        {/* 3. Light Comic-Swiss Architectural Ledger */}
        <section className="w-full mt-4 bg-white border-2 border-[#0F172A] rounded-none shadow-[4px_4px_0_#0F172A] overflow-visible">
          {/* A. Single Unified Color-Coded Toolbar Row (Search + 6 Color Pills + Export CSV) */}
          <div className="print:hidden border-b-2 border-[#0F172A] bg-white px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
            {/* Left — Framed Search Input */}
            <div className="relative w-full sm:w-[220px] xl:w-[240px] shrink-0 flex items-center border-[1.5px] border-[#0F172A] rounded-[2px] bg-white px-2.5 py-1.5 focus-within:bg-[#FFFDF5]">
              <Search className="w-3.5 h-3.5 text-[#475569] shrink-0 mr-2" aria-hidden="true" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ID, name, facility..."
                aria-label="Search inmates by ID, name, or facility"
                className="w-full bg-transparent text-[12.5px] font-medium text-[#0F172A] placeholder:text-slate-400 outline-none"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Clear search"
                  className="p-0.5 text-neutral-500 hover:text-[#0F172A] shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Center — 6 Interactive Color-Coded Filter Pills (Sum strictly to All) */}
            <div
              role="group"
              aria-label="Filter linelist by stage color"
              className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0 justify-start lg:justify-center"
            >
              <button
                type="button"
                aria-pressed={themeFilter === "ALL" && statusFilter === "all" && !selectedStage}
                onClick={() => {
                  setThemeFilter("ALL");
                  setStatusFilter("all");
                  setSelectedStage(null);
                }}
                className={`inline-flex items-center rounded-[4px] border-[1.5px] border-[#0F172A] px-2.5 py-1 text-[11px] tabular-nums whitespace-nowrap transition-all cursor-pointer ${
                  themeFilter === "ALL" && statusFilter === "all" && !selectedStage
                    ? "bg-[#0F172A] text-white font-bold shadow-[2px_2px_0_#94A3B8]"
                    : "bg-white text-[#0F172A] font-semibold hover:bg-slate-100"
                }`}
              >
                All ({themeCounts.ALL.toLocaleString("en-IN")})
              </button>

              {INMATE_ROW_LEGEND_ORDER.map((k) => {
                const t = INMATE_ROW_THEMES[k];
                const isActive = themeFilter === k;
                return (
                  <button
                    key={t.key}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => {
                      setSelectedStage(null);
                      setStatusFilter("all");
                      setThemeFilter((prev) => (prev === k ? "ALL" : k));
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-[4px] border-[1.5px] px-2.5 py-1 text-[11px] tabular-nums whitespace-nowrap transition-all cursor-pointer ${t.legendClass} ${
                      isActive
                        ? "ring-2 ring-[#0F172A] shadow-[2px_2px_0_#0F172A] font-bold"
                        : "font-semibold hover:brightness-95"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="w-[7px] h-[7px] rounded-[1px] shrink-0"
                      style={{ backgroundColor: t.swatchHex }}
                    />
                    {t.label} ({themeCounts[k].toLocaleString("en-IN")})
                  </button>
                );
              })}

              {selectedStage === "diagnosed" && (
                <button
                  type="button"
                  onClick={() => setSelectedStage(null)}
                  className="inline-flex items-center gap-1 border border-[#0F172A] rounded-[2px] px-2 py-0.5 text-[10.5px] font-bold text-[#0F172A] whitespace-nowrap cursor-pointer"
                >
                  Filtered: Diagnosed
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Right — Ink-Framed Export CSV */}
            <button
              type="button"
              onClick={handleExportCsv}
              className="shrink-0 inline-flex items-center gap-1.5 bg-white border-[1.5px] border-[#0F172A] shadow-[2px_2px_0_#0F172A] rounded-[2px] px-3 py-1.5 text-[11.5px] font-bold tracking-[0.04em] uppercase text-[#047857] hover:bg-[#ECFDF5] active:translate-x-[1px] active:translate-y-[1px] active:shadow-[1px_1px_0_#0F172A] whitespace-nowrap transition-all cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 shrink-0" strokeWidth={2.4} aria-hidden="true" />
              Export CSV
            </button>
          </div>

          {/* Active Column Filters Reset Strip */}
          {activeColumnFilterCount > 0 && (
            <div className="print:hidden px-3.5 py-2 border-b border-[#111111] bg-neutral-50 flex items-center justify-between gap-3 text-[11.5px]">
              <span className="font-semibold text-[#0A0A0A] tabular-nums">
                {activeColumnFilterCount} column{" "}
                {activeColumnFilterCount === 1 ? "filter" : "filters"} active
                <span className="text-neutral-500 font-medium">
                  {" "}
                  · Showing {filteredRecords.length.toLocaleString("en-IN")} of{" "}
                  {baseFilteredRecords.length.toLocaleString("en-IN")} rows
                </span>
              </span>
              <button
                type="button"
                onClick={() => setColumnFilters({})}
                className="font-bold text-[#0A0A0A] underline underline-offset-2 hover:opacity-75 cursor-pointer"
              >
                Clear all
              </button>
            </div>
          )}

          {/* B. Razor-Sharp Table Header & Rows (table-fixed 100% budget, zero scroll at 1280px+) */}
          <div className="overflow-x-auto lg:overflow-x-visible" ref={menuContainerRef}>
            <table className="w-full min-w-[1040px] lg:min-w-0 lg:table-fixed text-left border-collapse">
              <colgroup>
                <col className="w-[11.5%]" />
                <col className="w-[12%]" />
                <col className="w-[11%]" />
                <col className="w-[8.5%]" />
                <col className="w-[12%]" />
                <col className="w-[8.5%]" />
                <col className="w-[10.5%]" />
                <col className="w-[8.5%]" />
                <col className="w-[8.5%]" />
                <col className="w-[9%]" />
              </colgroup>
              <thead>
                <tr className="border-b-[1.5px] border-[#111111]">
                  {(
                    [
                      ["inmateId", "Inmate ID"],
                      ["patient", "Patient / Age · Sex"],
                      ["facility", "Facility"],
                      ["stage", "Stage"],
                      ["screening", "Screening"],
                      ["referral", "Referral"],
                      ["diagnosis", "Diagnosis"],
                      ["tbTx", "TB Tx"],
                      ["art", "ART"],
                    ] as Array<[FilterableColumnKey, string]>
                  ).map(([colKey, colLabel]) => (
                    <ColumnFilterHeader
                      key={colKey}
                      label={colLabel}
                      options={getFacetedOptions(baseFilteredRecords, colKey, columnFilters)}
                      selectedValues={columnFilters[colKey] || []}
                      onApply={(vals) => setColFilter(colKey, vals)}
                    />
                  ))}
                  <th className="py-3 px-1.5 text-center bg-[#FAF6EC] text-[10.5px] xl:text-[11px] font-bold uppercase tracking-[0.04em] text-[#0F172A] whitespace-nowrap print:hidden">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody key={`${scopeMode}-${themeFilter}-${statusFilter}-${search}-${data.date}`}>
                {filteredRecords.map((r, rowIdx) => {
                  const isLast = rowIdx === filteredRecords.length - 1;
                  const segments = buildInmateStageSegments(r);
                  const stageSummary = segments
                    .map((s) => `${s.label}: ${s.status}`)
                    .join(", ");

                  const isRefPending = r.isPresumptive && !r.isReferred;
                  const hasDx = r.isTbDiagnosed || r.isHivPositive;
                  const dxLabel =
                    r.isTbDiagnosed && r.isHivPositive
                      ? "TB+ & HIV+"
                      : r.isTbDiagnosed
                      ? "TB+"
                      : r.isHivPositive
                      ? "HIV+"
                      : r.diagnosisResult || "";
                  const isCoInf = r.isTbDiagnosed && r.isHivPositive;
                  const isDxPending =
                    r.isPresumptive &&
                    r.isReferred &&
                    !hasDx &&
                    (!r.testResult ||
                      /pending|awaited/i.test(r.testResult) ||
                      r.derivedStatus === "pending_diagnosis");
                  const isTbTxPending = r.isTbDiagnosed && !r.isTbTreatmentInitiated;
                  const isArtPending = r.isHivPositive && !r.isArtInitiated;
                  const rowTheme = resolveInmateRowTheme({
                    isSuspected: r.isPresumptive,
                    cxrResult: r.cxrResult,
                    referredDate: r.isReferred ? r.referralFacility || "referred" : null,
                    referralStatus: r.isReferred ? "referred" : null,
                    isTbPositive: r.isTbDiagnosed,
                    isHivPositive: r.isHivPositive,
                    diagnosisResult: r.diagnosisResult,
                    tbTxInitiated: r.isTbTreatmentInitiated,
                    artInitiated: r.isArtInitiated,
                    tbTxDate: r.tbTreatmentDate,
                    artDate: r.artDate,
                  });
                  const hasPendingAction =
                    rowTheme.key !== "NORMAL" &&
                    rowTheme.key !== "TX_INITIATED" &&
                    (isRefPending || isDxPending || isTbTxPending || isArtPending);
                  const tdWash = `${rowTheme.rowBgClass} ${rowTheme.rowHoverClass} transition-colors`;

                  return (
                    <tr
                      key={`${r.inmateId}-${r.cxrDate}`}
                      style={
                        {
                          "--row-bg": rowTheme.rowBgHex,
                          "--row-hover": rowTheme.rowHoverHex,
                          "--row-accent": rowTheme.stageAccentHex,
                          backgroundColor: rowTheme.rowBgHex,
                        } as React.CSSProperties
                      }
                      className={`group linelist-themed-row ${rowTheme.rowClass} ${hasPendingAction ? "animate-pending-row" : ""} ${isLast ? "" : "border-b border-[#0F172A]/20"} transition-colors`}
                    >
                      {/* INMATE ID (4px inset left edge accent stripe) */}
                      <td
                        className={`py-3.5 px-2 xl:px-3 border-r border-[#0F172A]/15 font-mono text-[11px] xl:text-[11.5px] font-bold text-[#1E3A8A] whitespace-nowrap tabular-nums ${rowTheme.insetStripeClass} ${tdWash}`}
                      >
                        {r.inmateId}
                      </td>

                      {/* PATIENT / AGE · SEX */}
                      <td className={`py-3.5 px-2 xl:px-3 border-r border-[#1A1A1A] align-middle ${tdWash}`}>
                        <div className="text-[12.5px] font-semibold text-[#0A0A0A] leading-snug truncate">
                          {r.patientName}
                        </div>
                        {(r.age || r.sex) && (
                          <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                            {[r.age, r.sex].filter(Boolean).join(" ")}
                          </div>
                        )}
                      </td>

                      {/* FACILITY */}
                      <td className={`py-3.5 px-2 xl:px-3 border-r border-[#1A1A1A] text-[12px] text-[#111111] leading-snug break-words ${tdWash}`}>
                        {r.prisonFacility || <EmDash />}
                      </td>

                      {/* STAGE — 5-Segment Micro Cascade Bar (matched to row theme) */}
                      <td className={`py-3.5 px-2 xl:px-3 border-r border-[#0F172A]/15 whitespace-nowrap ${tdWash}`}>
                        <div
                          className="flex items-center gap-[3px]"
                          title={`${rowTheme.label} · ${stageSummary}`}
                          aria-label={`${rowTheme.label} · ${stageSummary}`}
                        >
                          {[1, 2, 3, 4, 5].map((n) => (
                            <span
                              key={n}
                              className={`w-2.5 h-1.5 rounded-[1px] shrink-0 ${
                                n <= rowTheme.filledSegments
                                  ? ""
                                  : "border border-[#0F172A]/25 bg-white/60"
                              }`}
                              style={
                                n <= rowTheme.filledSegments
                                  ? { backgroundColor: rowTheme.stageAccentHex }
                                  : undefined
                              }
                            />
                          ))}
                        </div>
                      </td>

                      {/* SCREENING */}
                      <td className={`py-3.5 px-2 xl:px-3 border-r border-[#1A1A1A] text-[12px] leading-snug tabular-nums ${tdWash}`}>
                        <span className="text-slate-600">
                          {formatShortDayMon(r.cxrDateDisplay, r.cxrDate)} •{" "}
                        </span>
                        {r.cxrResult === "Presumptive" ? (
                          <span className="font-bold text-[#B45309]">
                            Suspected TB
                          </span>
                        ) : (
                          <span className="text-[#64748B]">
                            {r.cxrResult || "Normal"}
                          </span>
                        )}
                      </td>

                      {/* REFERRAL */}
                      <td className={`py-3.5 px-2 xl:px-3 border-r border-[#0F172A]/15 text-[12px] leading-snug ${tdWash}`}>
                        {r.isReferred && r.referralFacility ? (
                          <span className="font-semibold text-[#075985]">{r.referralFacility}</span>
                        ) : isRefPending ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border-[1.5px] border-[#E11D48] bg-[#FFF1F2] px-2.5 py-0.5 text-[11px] font-bold text-[#BE123C] animate-pending-pill hover:shadow-[0_0_0_3px_rgba(225,29,72,0.18)] whitespace-nowrap">
                            <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-[#E11D48] shrink-0" />
                            Pending
                          </span>
                        ) : (
                          <EmDash />
                        )}
                      </td>

                      {/* DIAGNOSIS */}
                      <td className={`py-3.5 px-2 xl:px-3 border-r border-[#1A1A1A] ${tdWash}`}>
                        {hasDx ? (
                          <div className="flex flex-col items-start gap-1">
                            <span className="rounded-[1px] bg-[#FEF2F2] border-l-[2.5px] border-l-[#DC2626] px-1.5 py-0.5 text-[11px] font-bold text-[#B91C1C] whitespace-nowrap">
                              {dxLabel}
                            </span>
                            {isCoInf && (
                              <span className="text-[9.5px] font-bold tracking-[0.05em] text-[#64748B] uppercase leading-none">
                                CO-INF.
                              </span>
                            )}
                          </div>
                        ) : isDxPending ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border-[1.5px] border-[#E11D48] bg-[#FFF1F2] px-2.5 py-0.5 text-[11px] font-bold text-[#BE123C] animate-pending-pill hover:shadow-[0_0_0_3px_rgba(225,29,72,0.18)] whitespace-nowrap">
                            <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-[#E11D48] shrink-0" />
                            Pending
                          </span>
                        ) : (
                          <EmDash />
                        )}
                      </td>

                      {/* TB TX */}
                      <td
                        title={r.tbTreatmentDate || undefined}
                        className={`py-3.5 px-2 xl:px-3 border-r border-[#0F172A]/15 text-[12px] whitespace-nowrap tabular-nums ${tdWash}`}
                      >
                        {r.isTbTreatmentInitiated ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#15803D] bg-white/80 px-2 py-0.5 text-[10.5px] font-bold text-[#14532D]">
                            {r.tbTreatmentDate
                              ? `${formatShortDayMon("", r.tbTreatmentDate)} • Initiated`
                              : "Initiated"}
                          </span>
                        ) : isTbTxPending ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border-[1.5px] border-[#E11D48] bg-[#FFF1F2] px-2.5 py-0.5 text-[11px] font-bold text-[#BE123C] animate-pending-pill hover:shadow-[0_0_0_3px_rgba(225,29,72,0.18)] whitespace-nowrap">
                            <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-[#E11D48] shrink-0" />
                            Pending
                          </span>
                        ) : (
                          <EmDash />
                        )}
                      </td>

                      {/* ART */}
                      <td
                        title={r.artDate || undefined}
                        className={`py-3.5 px-2 xl:px-3 border-r border-[#0F172A]/15 text-[12px] whitespace-nowrap tabular-nums ${tdWash}`}
                      >
                        {r.isArtInitiated ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#15803D] bg-white/80 px-2 py-0.5 text-[10.5px] font-bold text-[#14532D]">
                            {r.artDate ? `${formatShortDayMon("", r.artDate)} • Initiated` : "Initiated"}
                          </span>
                        ) : isArtPending ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border-[1.5px] border-[#E11D48] bg-[#FFF1F2] px-2.5 py-0.5 text-[11px] font-bold text-[#BE123C] animate-pending-pill hover:shadow-[0_0_0_3px_rgba(225,29,72,0.18)] whitespace-nowrap">
                            <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-[#E11D48] shrink-0" />
                            Pending
                          </span>
                        ) : (
                          <EmDash />
                        )}
                      </td>

                      {/* ACTIONS */}
                      <td className={`py-3.5 px-1.5 text-center whitespace-nowrap relative print:hidden ${tdWash}`}>
                        <button
                          type="button"
                          onClick={(e) => {
                            if (openMenuId === r.inmateId) {
                              setOpenMenuId(null);
                              return;
                            }
                            const rect = e.currentTarget.getBoundingClientRect();
                            const spaceBelow = window.innerHeight - rect.bottom;
                            setOpenMenuUp(spaceBelow < 340);
                            setOpenMenuId(r.inmateId);
                          }}
                          aria-haspopup="menu"
                          aria-expanded={openMenuId === r.inmateId}
                          className={`inline-flex items-center gap-1 rounded-[2px] border-[1.5px] border-[#0F172A] shadow-[2px_2px_0_#0F172A] px-2.5 py-1 text-[11px] font-bold tracking-[0.04em] uppercase transition-all cursor-pointer ${
                            openMenuId === r.inmateId
                              ? "bg-[#0F172A] text-white shadow-none"
                              : "bg-white text-[#0F172A] hover:bg-[#FFF8E6]"
                          }`}
                        >
                          Actions
                          <ChevronDown className="w-3 h-3 shrink-0" aria-hidden="true" />
                        </button>
                        {openMenuId === r.inmateId &&
                          renderTimelineDropdown(r, openMenuUp)}
                      </td>
                    </tr>
                  );
                })}

                {filteredRecords.length === 0 && (
                  <tr>
                    <td
                      colSpan={10}
                      className="py-14 px-4 text-center bg-white text-sm text-neutral-600"
                    >
                      <div className="font-medium">
                        No inmates match the current filter.
                      </div>
                      {isFiltered && (
                        <button
                          type="button"
                          onClick={handleResetFilters}
                          className="mt-2 text-xs font-bold text-[#0A0A0A] underline underline-offset-4 hover:opacity-75 cursor-pointer"
                        >
                          Reset filters
                        </button>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      <FooterBar />
    </div>
  );
}
