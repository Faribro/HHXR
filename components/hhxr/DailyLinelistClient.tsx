"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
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
  Plus,
  Search,
} from "lucide-react";
import type { DailyLinelistPayload, InmateRecord } from "@/types/hhxr";
import { formatOrdinalDate, getRelativeMinutesLabel } from "@/lib/dateUtils";
import { TopHeader } from "./TopHeader";
import { CascadeKpiStrip } from "./CascadeKpiStrip";
import { FooterBar } from "./FooterBar";

interface DailyLinelistClientProps {
  initialData: DailyLinelistPayload;
  samadhaanOsBaseUrl: string;
}

type StatusFilter =
  | "all"
  | "presumptive"
  | "pending_referral"
  | "pending_diagnosis"
  | "pending_treatment"
  | "pending_art"
  | "completed";

export function DailyLinelistClient({
  initialData,
  samadhaanOsBaseUrl,
}: DailyLinelistClientProps) {
  const [data, setData] = useState<DailyLinelistPayload>(initialData);
  const [kpiMode, setKpiMode] = useState<"day" | "month">("day");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.records.filter((r) => {
      if (statusFilter === "presumptive" && !r.isPresumptive) return false;
      if (statusFilter !== "all" && statusFilter !== "presumptive" && r.derivedStatus !== statusFilter) {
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
  }, [data.records, search, statusFilter]);

  const counts = useMemo(() => {
    const c = {
      all: data.records.length,
      presumptive: 0,
      pending_referral: 0,
      pending_diagnosis: 0,
      pending_treatment: 0,
      pending_art: 0,
      completed: 0,
    };
    for (const r of data.records) {
      if (r.isPresumptive) c.presumptive += 1;
      if (r.derivedStatus in c) {
        c[r.derivedStatus as keyof typeof c] += 1;
      }
    }
    return c;
  }, [data.records]);

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      await fetch("/api/v1/sync", { method: "POST" });
      const res = await fetch(
        `/api/v1/states/${data.stateCode}/linelist?month=${data.yearMonth}&date=${data.date}`,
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
      "CXR Date",
      "CXR Result",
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
    a.download = `${data.stateCode}_${data.date}_linelist.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const badgeForStatus = (r: InmateRecord) => {
    switch (r.derivedStatus) {
      case "completed":
        return "bg-[#DCFCE7] text-[#15803D]";
      case "pending_referral":
        return "bg-[#FEE2E2] text-[#B91C1C]";
      default:
        return "bg-[#FEF3C7] text-[#B45309]";
    }
  };

  const baseUrl = samadhaanOsBaseUrl.replace(/\/+$/, "");

  const renderTimelineDropdown = (r: InmateRecord) => {
    const updateHref = (step: string) =>
      `/dashboard/${data.stateCode}/${data.yearMonth}/${data.date}/${encodeURIComponent(r.inmateId)}/update?step=${step}`;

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

    const dcmUrl = `${baseUrl}/api/v1/files/dicom?patient_id=${encodeURIComponent(r.inmateId)}`;
    const pdfUrl = `${baseUrl}/api/v1/files/pdf?patient_id=${encodeURIComponent(r.inmateId)}`;

    return (
      <div className="absolute right-0 mt-1.5 w-72 bg-white border border-[#E2E8F0] rounded-xl shadow-xl z-40 overflow-hidden text-left">
        <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-500">
          Follow-Up Timeline — {r.patientName}
        </div>

        {/* Vertical 4-Step Clinical Progress Timeline (NO "Mark Linkage Completed") */}
        <div className="py-2 px-2 relative">
          {steps.map((st, idx) => (
            <Link
              key={st.key}
              href={updateHref(st.key)}
              onClick={() => setOpenMenuId(null)}
              className={`relative flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition ${
                st.isNext
                  ? "bg-blue-50 text-[#0F3A68] font-semibold"
                  : "hover:bg-slate-50 text-slate-700"
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="relative flex items-center justify-center w-4 h-4 shrink-0">
                  {idx < steps.length - 1 && (
                    <span
                      className={`absolute top-4 left-1/2 -translate-x-1/2 w-[1.5px] h-5 ${
                        st.done ? "bg-[#15803D]/50" : "bg-slate-200"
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
                <span className="px-1.5 py-0.5 rounded bg-[#DCFCE7] text-[#15803D] text-[10px] font-bold shrink-0">
                  Done
                </span>
              ) : st.isNext ? (
                <span className="px-1.5 py-0.5 rounded bg-blue-100 text-[#2563EB] text-[10px] font-bold shrink-0">
                  Next Step
                </span>
              ) : null}
            </Link>
          ))}
        </div>

        <div className="border-t border-slate-100 px-3.5 py-2 bg-slate-50/70">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
            SAMADHAAN OS Archive
          </div>
          <div className="space-y-1">
            <a
              href={dcmUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-md hover:bg-white text-xs font-medium text-slate-700 transition"
            >
              <span className="inline-flex items-center gap-2">
                <FileImage className="w-3.5 h-3.5 text-[#15803D]" />
                View CXR (.dcm)
              </span>
              <span className="px-1.5 py-0.5 rounded bg-[#DCFCE7] text-[#15803D] text-[9px] font-bold">
                SAMADHAAN
              </span>
            </a>
            <a
              href={pdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-md hover:bg-white text-xs font-medium text-slate-700 transition"
            >
              <span className="inline-flex items-center gap-2">
                <FileText className="w-3.5 h-3.5 text-[#B91C1C]" />
                View Medical Report (.pdf)
              </span>
              <span className="px-1.5 py-0.5 rounded bg-[#FEE2E2] text-[#B91C1C] text-[9px] font-bold">
                SAMADHAAN
              </span>
            </a>
          </div>
        </div>

        <div className="border-t border-slate-100 p-2">
          <Link
            href={updateHref("notes")}
            onClick={() => setOpenMenuId(null)}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-50 text-xs font-medium text-slate-700 transition"
          >
            <NotebookPen className="w-3.5 h-3.5 text-slate-500" />
            Add Follow-Up Note / Audit Log
          </Link>
        </div>
      </div>
    );
  };

  const activeKpis = kpiMode === "day" ? data.dayKpis : data.monthKpis;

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
            href={`/dashboard/${data.stateCode}/${data.yearMonth}`}
            className="inline-flex items-center gap-1 font-semibold text-[#0F3A68] hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Calendar
          </Link>
          <span>›</span>
          <Link href={`/dashboard/${data.stateCode}`} className="hover:underline uppercase">
            {data.stateName} ({data.stateCode})
          </Link>
          <span>›</span>
          <Link
            href={`/dashboard/${data.stateCode}/${data.yearMonth}`}
            className="hover:underline uppercase"
          >
            {data.monthShortLabel} Calendar
          </Link>
          <span>›</span>
          <span className="font-semibold uppercase text-slate-700">
            {data.dateDisplay} Linelist
          </span>
        </div>

        {/* Clean Ordinal Heading + Day/Month Toggle + Day Stepper */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              {data.dateDisplay}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {data.stateName} State Workspace • {data.records.length} Inmate
              {data.records.length === 1 ? "" : "s"} Screened on {data.dateDisplay}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-white p-0.5 shadow-sm">
              <button
                type="button"
                onClick={() => setKpiMode("day")}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition ${
                  kpiMode === "day"
                    ? "bg-[#0F3A68] text-white"
                    : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                {data.dateDisplay} (Day)
              </button>
              <button
                type="button"
                onClick={() => setKpiMode("month")}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition ${
                  kpiMode === "month"
                    ? "bg-[#0F3A68] text-white"
                    : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                {data.monthShortLabel} (Month)
              </button>
            </div>

            <div className="inline-flex items-center rounded-lg border border-[#E2E8F0] bg-white shadow-sm overflow-hidden">
              {data.prevDate ? (
                <Link
                  href={`/dashboard/${data.stateCode}/${data.yearMonth}/${data.prevDate}`}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 border-r border-[#E2E8F0]"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  {formatOrdinalDate(data.prevDate).replace(/'\d{2}$/, "")}
                </Link>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-300 border-r border-[#E2E8F0]">
                  <ChevronLeft className="w-3.5 h-3.5" /> Prev
                </span>
              )}
              {data.nextDate ? (
                <Link
                  href={`/dashboard/${data.stateCode}/${data.yearMonth}/${data.nextDate}`}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {formatOrdinalDate(data.nextDate).replace(/'\d{2}$/, "")}
                  <ChevronRight className="w-3.5 h-3.5" />
                </Link>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-300">
                  Next <ChevronRight className="w-3.5 h-3.5" />
                </span>
              )}
            </div>
          </div>
        </div>

        {/* 5-Card KPI Strip */}
        <CascadeKpiStrip
          kpis={activeKpis}
          screenedLabel={
            kpiMode === "day"
              ? `Screened (${data.dateDisplay})`
              : `Screened (${data.monthShortLabel})`
          }
          subMode={kpiMode === "day" ? "day_vs_month" : "default"}
          monthKpis={data.monthKpis}
        />

        {/* Filter Toolbar + Table */}
        <section className="bg-white border border-[#E2E8F0] rounded-xl shadow-sm overflow-visible">
          <div className="p-3.5 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
              <div className="relative w-full sm:w-72">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search Inmate ID, Name, Prison Facility, Status..."
                  className="w-full h-9 pl-8 pr-3 rounded-lg border border-[#E2E8F0] bg-slate-50 text-xs focus:bg-white focus:border-[#0F3A68] outline-none"
                />
              </div>

              {(
                [
                  ["all", `All (${counts.all})`],
                  ["presumptive", `Presumptive (${counts.presumptive})`],
                  ["pending_referral", `Pending Referral (${counts.pending_referral})`],
                  ["pending_diagnosis", `Pending Diagnosis (${counts.pending_diagnosis})`],
                  ["pending_treatment", `Pending Treatment (${counts.pending_treatment})`],
                  ["pending_art", `Pending ART (${counts.pending_art})`],
                  ["completed", `Completed (${counts.completed})`],
                ] as Array<[StatusFilter, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition ${
                    statusFilter === key
                      ? "bg-[#0F3A68] text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-50 text-xs font-semibold text-[#15803D] transition"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
              {data.spmTrackerUrl && (
                <a
                  href={data.spmTrackerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Follow-Up
                </a>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse table-auto">
              <thead>
                <tr className="bg-slate-50 border-b border-[#E2E8F0] text-[10.5px] font-bold uppercase tracking-wide text-slate-500">
                  <th className="py-2.5 px-3 whitespace-nowrap">Inmate ID</th>
                  <th className="py-2.5 px-2.5">Patient Name / Age / Sex</th>
                  <th className="py-2.5 px-2.5">Facility</th>
                  <th className="py-2.5 px-2.5 whitespace-nowrap">CXR Screening</th>
                  <th className="py-2.5 px-2.5">Referral</th>
                  <th className="py-2.5 px-2.5">Diagnosis</th>
                  <th className="py-2.5 px-2.5">TB Tx</th>
                  <th className="py-2.5 px-2.5">ART</th>
                  <th className="py-2.5 px-2.5 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-3 text-right sticky right-0 bg-slate-50 shadow-[-4px_0_8px_-4px_rgba(15,23,42,0.08)]">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredRecords.map((r) => (
                  <tr key={r.inmateId} className="group hover:bg-slate-50/70 transition-colors">
                    <td className="py-2.5 px-3 font-mono font-semibold text-[#0F3A68] whitespace-nowrap text-[11px]">
                      {r.inmateId}
                    </td>
                    <td className="py-2.5 px-2.5 font-semibold text-slate-900">
                      {r.patientName}
                      {(r.age || r.sex) && (
                        <span className="font-normal text-slate-500 whitespace-nowrap">
                          , {r.age} {r.sex}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-2.5 text-slate-700">
                      {r.prisonFacility || "—"}
                    </td>
                    <td className="py-2.5 px-2.5 text-slate-700 whitespace-nowrap">
                      {r.cxrDateDisplay.replace(/'\d{2}$/, "")} •{" "}
                      <span
                        className={
                          r.cxrResult === "Presumptive"
                            ? "font-semibold text-[#B45309]"
                            : "text-slate-600"
                        }
                      >
                        {r.cxrResult}
                      </span>
                    </td>
                    <td className="py-2.5 px-2.5 text-slate-700">
                      {r.referralFacility || r.referralStatus || "N/A"}
                    </td>
                    <td className="py-2.5 px-2.5 text-slate-700 font-medium">
                      {r.diagnosisResult || "N/A"}
                    </td>
                    <td className="py-2.5 px-2.5 text-slate-700 whitespace-nowrap">
                      {r.isTbTreatmentInitiated
                        ? `Initiated${r.tbTreatmentDate ? `: ${r.tbTreatmentDate}` : ""}`
                        : r.isTbDiagnosed
                        ? "Pending"
                        : "N/A"}
                    </td>
                    <td className="py-2.5 px-2.5 text-slate-700 whitespace-nowrap">
                      {r.isArtInitiated
                        ? `Initiated${r.artDate ? `: ${r.artDate}` : ""}`
                        : r.isHivPositive
                        ? "Pending"
                        : "N/A"}
                    </td>
                    <td className="py-2.5 px-2.5 whitespace-nowrap">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold ${badgeForStatus(r)}`}
                      >
                        {r.derivedStatusLabel}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap sticky right-0 bg-white group-hover:bg-slate-50 shadow-[-4px_0_8px_-4px_rgba(15,23,42,0.08)]">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenMenuId(openMenuId === r.inmateId ? null : r.inmateId)
                        }
                        className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border text-xs font-semibold transition ${
                          openMenuId === r.inmateId
                            ? "border-[#2563EB] bg-blue-50 text-[#0F3A68]"
                            : "border-[#E2E8F0] bg-white hover:bg-slate-50 text-slate-700"
                        }`}
                      >
                        Actions
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                      {openMenuId === r.inmateId && renderTimelineDropdown(r)}
                    </td>
                  </tr>
                ))}

                {filteredRecords.length === 0 && (
                  <tr>
                    <td colSpan={10} className="py-12 text-center text-sm text-slate-500">
                      No inmates match the selected filters on {data.dateDisplay}.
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
