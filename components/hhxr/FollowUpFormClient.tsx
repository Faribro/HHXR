"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  FileImage,
  FileText,
  Loader2,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import type { FollowUpUpdateResult, InmateRecord, StateManifest } from "@/types/hhxr";
import {
  FACILITY_TYPE_CHOICES,
  HIV_STATUS_CHOICES,
  INMATE_TYPE_CHOICES,
  REFERRAL_ART_STATUS_CHOICES,
  SCREENING_RESULT_CHOICES,
  SEX_CHOICES,
  SPM_SECTIONS,
  SYMPTOMS_10S_CHOICES,
  TB_DIAGNOSED_CHOICES,
  TB_TYPE_CHOICES,
  YES_NO_CHOICES,
  getSectionCompletion,
  isoToDmyFull,
  isoToDmyShort,
  serializeToFollowUpPayload,
  valuesFromInmateRecord,
  type SectionCompletionResult,
  type SpmLinelistFormValues,
  type SpmSectionKey,
} from "@/lib/spmLinelistSchema";
import { TopHeader } from "./TopHeader";
import { FooterBar } from "./FooterBar";

interface FollowUpFormClientProps {
  state: StateManifest;
  record: InmateRecord;
  yearMonth: string;
  date: string;
  routeStateParam?: string;
  samadhaanOsBaseUrl: string;
  activeStep?: string;
}

function StatusTag({ status }: { status: SectionCompletionResult["status"] }) {
  if (status === "unupdated") {
    return (
      <span className="rounded-[1px] border border-[#DC2626] bg-[#FEE2E2] px-1.5 py-0.5 text-[10px] font-extrabold tracking-[0.07em] text-[#B91C1C] uppercase whitespace-nowrap">
        Unupdated
      </span>
    );
  }
  if (status === "complete") {
    return (
      <span className="rounded-[1px] border border-[#16A34A] bg-[#DCFCE7] px-1.5 py-0.5 text-[10px] font-extrabold tracking-[0.07em] text-[#15803D] uppercase whitespace-nowrap">
        Updated
      </span>
    );
  }
  return (
    <span className="rounded-[1px] border border-[#D97706] bg-[#FEF3C7] px-1.5 py-0.5 text-[10px] font-extrabold tracking-[0.07em] text-[#B45309] uppercase whitespace-nowrap">
      In Progress
    </span>
  );
}

interface SymptomsMultiSelectProps {
  selected: string[];
  onChange: (next: string[]) => void;
  unupdated: boolean;
}

function SymptomsMultiSelect({
  selected,
  onChange,
  unupdated,
}: SymptomsMultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [...SYMPTOMS_10S_CHOICES];
    return SYMPTOMS_10S_CHOICES.filter((s) => s.toLowerCase().includes(q));
  }, [query]);

  const toggle = (item: string) => {
    onChange(
      selected.includes(item)
        ? selected.filter((x) => x !== item)
        : [...selected, item]
    );
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`w-full min-h-[40px] px-3 py-2 rounded-[2px] border text-left text-[13px] flex items-center justify-between gap-2 cursor-pointer transition-colors ${
          unupdated
            ? "bg-[#FEE2E2]/45 border-[#DC2626]/50 text-[#0A0A0A]"
            : "bg-white border-[#111111] text-[#0A0A0A]"
        }`}
      >
        <span className="truncate">
          {selected.length > 0 ? selected.join(", ") : "Select 10s symptoms present…"}
        </span>
        <span className="inline-flex items-center gap-1.5 shrink-0">
          {selected.length > 0 && (
            <span className="bg-[#0A0A0A] text-white text-[10px] font-bold px-1.5 py-0.5 rounded-[1px] tabular-nums">
              {selected.length}
            </span>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 text-neutral-600 transition-transform ${open ? "rotate-180" : ""}`}
            aria-hidden="true"
          />
        </span>
      </button>

      {open && (
        <div
          role="listbox"
          aria-multiselectable="true"
          aria-label="10s Symptoms Present"
          className="absolute left-0 right-0 top-full mt-1 z-40 bg-white border-[1.5px] border-[#0A0A0A] rounded-[2px]"
        >
          <div className="border-b border-[#111111] px-2.5 py-2 flex items-center gap-2">
            <Search className="w-3.5 h-3.5 text-neutral-500 shrink-0" aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search symptoms…"
              className="w-full bg-transparent text-[12px] font-medium text-[#0A0A0A] placeholder:text-neutral-400 outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear symptom search"
                className="p-0.5 text-neutral-500 hover:text-[#0A0A0A] cursor-pointer"
              >
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
          </div>
          <div className="max-h-[200px] overflow-y-auto divide-y divide-neutral-100">
            {filtered.length === 0 ? (
              <div className="px-3 py-4 text-center text-[11.5px] text-neutral-500">
                No matching symptoms
              </div>
            ) : (
              filtered.map((sym) => {
                const checked = selected.includes(sym);
                return (
                  <label
                    key={sym}
                    className="flex items-center gap-2.5 px-3 py-2 text-[12px] font-medium text-[#111111] hover:bg-neutral-50 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(sym)}
                      className="sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className={`w-3.5 h-3.5 rounded-[1px] border-[1.5px] border-[#0A0A0A] flex items-center justify-center shrink-0 ${
                        checked ? "bg-[#0A0A0A] text-white" : "bg-white"
                      }`}
                    >
                      {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </span>
                    <span>{sym}</span>
                  </label>
                );
              })
            )}
          </div>
          {selected.length > 0 && (
            <div className="border-t border-neutral-200 px-3 py-1.5 flex justify-between bg-neutral-50">
              <button
                type="button"
                onClick={() => onChange([])}
                className="text-[11px] font-bold text-[#0A0A0A] hover:underline cursor-pointer"
              >
                Clear all
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="text-[11px] font-extrabold text-[#0A0A0A] hover:underline cursor-pointer"
              >
                Done
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Pass 17B: Complete 32-column Swiss architectural clinical dossier
 * with 6 categorized sections and light-red unupdated highlighting.
 */
export function FollowUpFormClient({
  state,
  record: initialRecord,
  yearMonth,
  date,
  routeStateParam,
  samadhaanOsBaseUrl,
}: FollowUpFormClientProps) {
  const router = useRouter();
  const [record, setRecord] = useState<InmateRecord>(initialRecord);
  const [baseline, setBaseline] = useState<SpmLinelistFormValues>(() =>
    valuesFromInmateRecord(initialRecord)
  );
  const [form, setForm] = useState<SpmLinelistFormValues>(() =>
    valuesFromInmateRecord(initialRecord)
  );
  const [isSaving, setIsSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const sectionRefs = useRef<Record<SpmSectionKey, HTMLDivElement | null>>({
    staff_facility: null,
    inmate_profile: null,
    screening: null,
    referral_dx: null,
    att: null,
    hiv_notes: null,
  });

  const isDirty = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(baseline),
    [baseline, form]
  );

  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isDirty]);

  const sectionStatuses = useMemo(() => {
    const map = {} as Record<SpmSectionKey, SectionCompletionResult>;
    for (const s of SPM_SECTIONS) {
      map[s.key] = getSectionCompletion(s.key, form);
    }
    return map;
  }, [form]);

  const unupdatedSections = useMemo(
    () => SPM_SECTIONS.filter((s) => sectionStatuses[s.key].status === "unupdated"),
    [sectionStatuses]
  );

  const isTbPositive = form.tbDiagnosed === "Yes";
  const isHivPositive = form.hivStatus === "Positive";
  const isScreeningNormal = record.cxrResult !== "Presumptive";

  const effectiveStateParam = routeStateParam || state.code;
  const baseUrl = samadhaanOsBaseUrl.replace(/\/+$/, "");
  const viewerQs = new URLSearchParams();
  if (date) viewerQs.set("date", date);
  if (record.prisonFacility) viewerQs.set("facility", record.prisonFacility);
  const viewerTail = viewerQs.toString() ? `?${viewerQs.toString()}` : "";
  const dcmUrl = `/viewer/scan/${encodeURIComponent(effectiveStateParam)}/${encodeURIComponent(record.inmateId)}${viewerTail}`;
  const pdfUrl = `/viewer/report/${encodeURIComponent(effectiveStateParam)}/${encodeURIComponent(record.inmateId)}${viewerTail}`;
  void baseUrl;
  const backUrl = `/dashboard/${encodeURIComponent(effectiveStateParam)}/${yearMonth}/${date}`;

  const updateField = <K extends keyof SpmLinelistFormValues>(
    key: K,
    value: SpmLinelistFormValues[K]
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setMessage(null);

    try {
      const payload = serializeToFollowUpPayload(form, {
        stateCode: state.code,
        inmateId: record.inmateId,
        spmSheetRowIndex: record.spmSheetRowIndex || 0,
        spmTabName: record.spmTabName || undefined,
      });

      const res = await fetch("/api/v1/linelist/follow-up", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const body = await res.json();
      if (!res.ok) {
        setMessage({ type: "err", text: body.error || "Failed to save update." });
        return;
      }

      const result = body as FollowUpUpdateResult;
      setRecord(result.record);
      setBaseline(form);
      setLastSavedAt(result.updatedAt);
      setMessage({
        type: "ok",
        text: `Saved to ${state.name} SPM Linelist (${result.mode === "sheets" ? "Google Sheets API v4" : "preview"}) at ${result.updatedAt}.`,
      });
      router.refresh();
    } catch {
      setMessage({ type: "err", text: "Network error while saving follow-up update." });
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = () => {
    setForm(baseline);
    setMessage(null);
  };

  const scrollToSection = (key: SpmSectionKey) => {
    sectionRefs.current[key]?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const sectionWrapperClass = (key: SpmSectionKey) => {
    const isUnupdated = sectionStatuses[key].status === "unupdated";
    return `p-5 border-b border-[#1A1A1A] space-y-4 transition-colors ${
      isUnupdated
        ? "bg-[#FEF2F2] shadow-[inset_3px_0_0_0_#DC2626]"
        : "bg-white"
    }`;
  };

  const inputClass = (sectionKey: SpmSectionKey) => {
    const isUnupdated = sectionStatuses[sectionKey].status === "unupdated";
    return `w-full h-10 px-3 rounded-[2px] border text-[13px] text-[#0A0A0A] placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[#0A0A0A] transition-colors ${
      isUnupdated
        ? "bg-[#FEE2E2]/45 border-[#DC2626]/50"
        : "bg-white border-[#111111]"
    }`;
  };

  const textareaClass = (sectionKey: SpmSectionKey) => {
    const isUnupdated = sectionStatuses[sectionKey].status === "unupdated";
    return `w-full p-3 rounded-[2px] border text-[13px] text-[#0A0A0A] placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[#0A0A0A] resize-y transition-colors ${
      isUnupdated
        ? "bg-[#FEE2E2]/45 border-[#DC2626]/50"
        : "bg-white border-[#111111]"
    }`;
  };

  const segBtn = (active: boolean, unupdated: boolean) =>
    `px-3.5 h-9 text-[12px] transition-colors cursor-pointer select-none whitespace-nowrap ${
      active
        ? "bg-[#0A0A0A] text-white font-extrabold"
        : unupdated
        ? "bg-[#FEE2E2]/45 text-[#111111] font-semibold hover:bg-[#FEE2E2]"
        : "bg-white text-[#111111] font-semibold hover:bg-neutral-100"
    }`;

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC]">
      <TopHeader
        mode="state"
        stateCode={state.code}
        stateName={state.name}
        pcTrackerUrl={state.pcTracker?.url || null}
        spmTrackerUrl={state.spmTracker?.url || null}
      />

      <main className="flex-1 max-w-[1320px] w-full mx-auto px-4 sm:px-6 pt-3.5 pb-6">
        {/* 1. Single-Row Swiss Command Bar */}
        <nav
          aria-label="Follow-up dossier navigation"
          className={`w-full bg-white border-[1.5px] border-[#0A0A0A] rounded-[2px] h-12 flex items-stretch ${
            isDirty || lastSavedAt ? "" : "mb-5"
          }`}
        >
          <Link
            href={backUrl}
            className="shrink-0 px-3.5 flex items-center gap-1.5 whitespace-nowrap text-[11.5px] font-bold tracking-[0.07em] uppercase text-[#0A0A0A] border-r border-[#111111] hover:bg-neutral-100 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" strokeWidth={2.4} aria-hidden="true" />
            <span>Linelist</span>
          </Link>

          <div className="flex-1 min-w-0 px-4 flex items-center text-[13px] font-extrabold tracking-[0.02em] text-[#0A0A0A] uppercase truncate">
            {state.name} • Update Follow-Up
          </div>

          <div className="shrink-0 px-4 border-l border-[#111111] flex items-center font-mono text-[12px] font-bold text-[#1E3A8A] whitespace-nowrap tabular-nums">
            {record.inmateId}
          </div>
        </nav>

        {/* Dirty / Saved State Line (hidden when idle) */}
        {(isDirty || lastSavedAt) && (
          <div className="mt-2 mb-4 flex items-center justify-end text-[11px] font-bold uppercase tracking-[0.06em] tabular-nums">
            <span className={isDirty ? "text-[#B45309]" : "text-[#15803D]"}>
              {isDirty ? "Unsaved changes" : `Saved • ${lastSavedAt}`}
            </span>
          </div>
        )}

        {/* 2. Unified 32-Column Swiss Architectural Dossier Frame */}
        <form
          onSubmit={handleSave}
          className="w-full bg-white border-[1.5px] border-[#111111] rounded-[2px] overflow-visible"
        >
          {/* Metadata Grid Strip */}
          <div className="border-b-[1.5px] border-[#111111] grid grid-cols-1 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-[#1A1A1A]">
            <div className="px-4 py-3">
              <div className="text-[10px] font-bold tracking-[0.08em] text-slate-500 uppercase">
                Inmate Name
              </div>
              <div className="text-[14px] font-bold text-[#0A0A0A] mt-0.5 truncate">
                {record.patientName}
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[10px] font-bold tracking-[0.08em] text-slate-500 uppercase">
                Age / Sex
              </div>
              <div className="text-[14px] font-bold text-[#0A0A0A] tabular-nums mt-0.5">
                {[record.age || "—", record.sex || ""].filter(Boolean).join(" ")}
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[10px] font-bold tracking-[0.08em] text-slate-500 uppercase">
                Unique ID
              </div>
              <div className="text-[13.5px] font-mono font-bold text-[#1E3A8A] tabular-nums mt-0.5">
                {record.inmateId}
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[10px] font-bold tracking-[0.08em] text-slate-500 uppercase">
                Facility
              </div>
              <div className="text-[14px] font-bold text-[#0A0A0A] mt-0.5 truncate">
                {record.prisonFacility || "—"}
              </div>
            </div>
          </div>

          {/* Screening & Evidence Sub-Row */}
          <div className="border-b-[1.5px] border-[#111111] px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-neutral-50/60">
            <div className="text-[12px] font-bold tracking-[0.04em] uppercase text-[#0A0A0A]">
              Screening ({record.cxrDateDisplay}):{" "}
              <span className={isScreeningNormal ? "text-[#475569]" : "text-[#B45309]"}>
                {isScreeningNormal ? record.cxrResult || "Normal" : "Suspected TB"}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={dcmUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-[2px] border-[1.5px] border-[#15803D] bg-[#F0FDF4] hover:bg-[#DCFCE7] px-3 py-1.5 text-[11.5px] font-bold text-[#15803D] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <FileImage className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                View Screening Scan (.dcm)
              </a>
              <a
                href={pdfUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-[2px] border-[1.5px] border-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] px-3 py-1.5 text-[11.5px] font-bold text-[#B91C1C] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Report (.pdf)
              </a>
            </div>
          </div>

          {/* Compact 6-Section Jump Strip (Synced to Completion Status) */}
          <div className="border-b-[1.5px] border-[#111111] grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 divide-y lg:divide-y-0 divide-x divide-[#111111]">
            {SPM_SECTIONS.map((sec) => {
              const st = sectionStatuses[sec.key];
              const topBarColor =
                st.status === "unupdated"
                  ? "#DC2626"
                  : st.status === "complete"
                  ? "#16A34A"
                  : "#D97706";
              return (
                <button
                  key={sec.key}
                  type="button"
                  onClick={() => scrollToSection(sec.key)}
                  style={{ boxShadow: `inset 0 3px 0 0 ${topBarColor}` }}
                  className={`px-3 py-2.5 text-left transition-colors cursor-pointer ${
                    st.status === "unupdated"
                      ? "bg-[#FEF2F2] hover:bg-[#FEE2E2]/80"
                      : "bg-white hover:bg-neutral-50"
                  }`}
                >
                  <div className="text-[11px] font-extrabold tracking-[0.04em] uppercase text-[#0A0A0A] truncate">
                    {sec.shortLabel}
                  </div>
                  <div
                    className={`text-[10.5px] font-bold tabular-nums mt-0.5 ${
                      st.status === "unupdated"
                        ? "text-[#B91C1C]"
                        : st.status === "complete"
                        ? "text-[#15803D]"
                        : "text-[#B45309]"
                    }`}
                  >
                    {st.filledCount}/{st.totalCount} filled
                  </div>
                </button>
              );
            })}
          </div>

          {/* Save Status Banner */}
          {message && (
            <div
              role="status"
              className={`border-b border-[#1A1A1A] px-4 py-2.5 text-[12px] font-bold ${
                message.type === "ok"
                  ? "bg-[#DCFCE7] text-[#15803D]"
                  : "bg-[#FEE2E2] text-[#B91C1C]"
              }`}
            >
              {message.text}
            </div>
          )}

          {/* SECTION 1: Staff & Facility (5 columns) */}
          <div
            ref={(el) => {
              sectionRefs.current.staff_facility = el;
            }}
            className={sectionWrapperClass("staff_facility")}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-[12px] font-extrabold tracking-[0.06em] uppercase text-[#0A0A0A]">
                <span className="w-2.5 h-2.5 bg-[#1E3A8A] shrink-0" aria-hidden="true" />
                Staff &amp; Facility
              </h2>
              <StatusTag status={sectionStatuses.staff_facility.status} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  Name of the Staff
                </label>
                <input
                  type="text"
                  value={form.staffName}
                  onChange={(e) => updateField("staffName", e.target.value)}
                  placeholder="Enter staff name"
                  className={inputClass("staff_facility")}
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  State
                </label>
                <input
                  type="text"
                  value={form.state}
                  onChange={(e) => updateField("state", e.target.value)}
                  placeholder="State"
                  className={inputClass("staff_facility")}
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  District
                </label>
                <input
                  type="text"
                  value={form.district}
                  onChange={(e) => updateField("district", e.target.value)}
                  placeholder="District"
                  className={inputClass("staff_facility")}
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  Facility Name
                </label>
                <input
                  type="text"
                  value={form.facilityName}
                  onChange={(e) => updateField("facilityName", e.target.value)}
                  placeholder="Facility name"
                  className={inputClass("staff_facility")}
                />
              </div>
            </div>

            <div>
              <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                Facility Type
              </label>
              <div
                role="group"
                aria-label="Facility Type"
                className="border-[1.5px] border-[#0A0A0A] rounded-[2px] inline-flex flex-wrap divide-x divide-[#0A0A0A] overflow-hidden"
              >
                {FACILITY_TYPE_CHOICES.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    aria-pressed={form.facilityType === opt}
                    onClick={() => updateField("facilityType", opt)}
                    className={segBtn(
                      form.facilityType === opt,
                      sectionStatuses.staff_facility.status === "unupdated"
                    )}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* SECTION 2: Inmate Profile (10 columns) */}
          <div
            ref={(el) => {
              sectionRefs.current.inmate_profile = el;
            }}
            className={sectionWrapperClass("inmate_profile")}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-[12px] font-extrabold tracking-[0.06em] uppercase text-[#0A0A0A]">
                <span className="w-2.5 h-2.5 bg-[#0F172A] shrink-0" aria-hidden="true" />
                Inmate Profile
              </h2>
              <StatusTag status={sectionStatuses.inmate_profile.status} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  Date of Screening - CH-x ray (dd/mm/yy)
                  {form.screeningDate && (
                    <span className="ml-1.5 font-mono text-[10.5px] text-neutral-500">
                      {isoToDmyShort(form.screeningDate)}
                    </span>
                  )}
                </label>
                <input
                  type="date"
                  value={form.screeningDate}
                  onChange={(e) => updateField("screeningDate", e.target.value)}
                  className={inputClass("inmate_profile")}
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  Unique ID
                </label>
                <input
                  type="text"
                  value={form.uniqueId}
                  onChange={(e) => updateField("uniqueId", e.target.value)}
                  className={`${inputClass("inmate_profile")} font-mono font-bold text-[#1E3A8A]`}
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  Inmate Name
                </label>
                <input
                  type="text"
                  value={form.inmateName}
                  onChange={(e) => updateField("inmateName", e.target.value)}
                  className={inputClass("inmate_profile")}
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  Father / Husband&apos;s Name
                </label>
                <input
                  type="text"
                  value={form.guardianName}
                  onChange={(e) => updateField("guardianName", e.target.value)}
                  placeholder="Guardian name"
                  className={inputClass("inmate_profile")}
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  Date of Birth
                  {form.dob && (
                    <span className="ml-1.5 font-mono text-[10.5px] text-neutral-500">
                      {isoToDmyFull(form.dob)}
                    </span>
                  )}
                </label>
                <input
                  type="date"
                  value={form.dob}
                  onChange={(e) => updateField("dob", e.target.value)}
                  className={inputClass("inmate_profile")}
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  Age
                </label>
                <input
                  type="text"
                  value={form.age}
                  onChange={(e) => updateField("age", e.target.value)}
                  placeholder="e.g. 38"
                  className={`${inputClass("inmate_profile")} tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  Contact Number
                </label>
                <input
                  type="text"
                  value={form.contactNumber}
                  onChange={(e) => updateField("contactNumber", e.target.value)}
                  placeholder="10-digit contact"
                  className={`${inputClass("inmate_profile")} tabular-nums`}
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-1">
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  Address
                </label>
                <input
                  type="text"
                  value={form.address}
                  onChange={(e) => updateField("address", e.target.value)}
                  placeholder="Residential address"
                  className={inputClass("inmate_profile")}
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-6">
              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  Inmate Type
                </label>
                <div
                  role="group"
                  aria-label="Inmate Type"
                  className="border-[1.5px] border-[#0A0A0A] rounded-[2px] inline-flex divide-x divide-[#0A0A0A] overflow-hidden"
                >
                  {INMATE_TYPE_CHOICES.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      aria-pressed={form.inmateType === opt}
                      onClick={() => updateField("inmateType", opt)}
                      className={segBtn(
                        form.inmateType === opt,
                        sectionStatuses.inmate_profile.status === "unupdated"
                      )}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  Sex
                </label>
                <div
                  role="group"
                  aria-label="Sex"
                  className="border-[1.5px] border-[#0A0A0A] rounded-[2px] inline-flex divide-x divide-[#0A0A0A] overflow-hidden"
                >
                  {SEX_CHOICES.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      aria-pressed={form.sex === opt}
                      onClick={() => updateField("sex", opt)}
                      className={segBtn(
                        form.sex === opt,
                        sectionStatuses.inmate_profile.status === "unupdated"
                      )}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* SECTION 3: 01 Screening (3 columns) */}
          <div
            ref={(el) => {
              sectionRefs.current.screening = el;
            }}
            className={sectionWrapperClass("screening")}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-[12px] font-extrabold tracking-[0.06em] uppercase text-[#0A0A0A]">
                <span className="w-2.5 h-2.5 bg-[#1E3A8A] shrink-0" aria-hidden="true" />
                01 Screening
              </h2>
              <StatusTag status={sectionStatuses.screening.status} />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  Chest x ray Result
                </label>
                <div
                  role="group"
                  aria-label="Chest x ray Result"
                  className="border-[1.5px] border-[#0A0A0A] rounded-[2px] inline-flex divide-x divide-[#0A0A0A] overflow-hidden"
                >
                  {SCREENING_RESULT_CHOICES.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      aria-pressed={form.cxrResult === opt}
                      onClick={() => updateField("cxrResult", opt)}
                      className={segBtn(
                        form.cxrResult === opt,
                        sectionStatuses.screening.status === "unupdated"
                      )}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  10s Symptoms Present?
                </label>
                <SymptomsMultiSelect
                  selected={form.symptoms10s}
                  onChange={(next) => updateField("symptoms10s", next)}
                  unupdated={sectionStatuses.screening.status === "unupdated"}
                />
              </div>

              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  Whether any past history of TB?
                </label>
                <div
                  role="group"
                  aria-label="Past history of TB"
                  className="border-[1.5px] border-[#0A0A0A] rounded-[2px] inline-flex divide-x divide-[#0A0A0A] overflow-hidden"
                >
                  {YES_NO_CHOICES.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      aria-pressed={form.pastTbHistory === opt}
                      onClick={() => updateField("pastTbHistory", opt)}
                      className={segBtn(
                        form.pastTbHistory === opt,
                        sectionStatuses.screening.status === "unupdated"
                      )}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* SECTION 4: 02 Referral & Dx (5 columns) */}
          <div
            ref={(el) => {
              sectionRefs.current.referral_dx = el;
            }}
            className={sectionWrapperClass("referral_dx")}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-[12px] font-extrabold tracking-[0.06em] uppercase text-[#0A0A0A]">
                <span className="w-2.5 h-2.5 bg-[#D97706] shrink-0" aria-hidden="true" />
                02 Referral &amp; TB Diagnosis
              </h2>
              <StatusTag status={sectionStatuses.referral_dx.status} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  Date of referral for TB Examination (sputum) (dd/mm/yy)
                  {form.referralDate && (
                    <span className="ml-1.5 font-mono text-[10.5px] text-neutral-500">
                      {isoToDmyShort(form.referralDate)}
                    </span>
                  )}
                </label>
                <input
                  type="date"
                  value={form.referralDate}
                  onChange={(e) => updateField("referralDate", e.target.value)}
                  className={inputClass("referral_dx")}
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  Name of facility where referred to
                </label>
                <input
                  type="text"
                  value={form.referredFacility}
                  onChange={(e) => updateField("referredFacility", e.target.value)}
                  placeholder="e.g. DTC / DMC / Civil Hospital"
                  className={inputClass("referral_dx")}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-start pt-1">
              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  TB diagnosed (Y/N)
                </label>
                <div
                  role="group"
                  aria-label="TB diagnosed"
                  className="border-[1.5px] border-[#0A0A0A] rounded-[2px] inline-flex divide-x divide-[#0A0A0A] overflow-hidden"
                >
                  {TB_DIAGNOSED_CHOICES.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      aria-pressed={form.tbDiagnosed === opt}
                      onClick={() => updateField("tbDiagnosed", opt)}
                      className={segBtn(
                        form.tbDiagnosed === opt,
                        sectionStatuses.referral_dx.status === "unupdated"
                      )}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              {isTbPositive && (
                <>
                  <div>
                    <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                      Date of TB Diagnosed (dd/mm/yy)
                      {form.tbDiagnosedDate && (
                        <span className="ml-1.5 font-mono text-[10.5px] text-neutral-500">
                          {isoToDmyShort(form.tbDiagnosedDate)}
                        </span>
                      )}
                    </label>
                    <input
                      type="date"
                      value={form.tbDiagnosedDate}
                      onChange={(e) => updateField("tbDiagnosedDate", e.target.value)}
                      className={inputClass("referral_dx")}
                    />
                  </div>
                  <div>
                    <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                      Type of TB Diagnosed
                    </label>
                    <div
                      role="group"
                      aria-label="Type of TB Diagnosed"
                      className="border-[1.5px] border-[#0A0A0A] rounded-[2px] inline-flex divide-x divide-[#0A0A0A] overflow-hidden"
                    >
                      {TB_TYPE_CHOICES.map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          aria-pressed={form.tbType === opt}
                          onClick={() => updateField("tbType", opt)}
                          className={segBtn(
                            form.tbType === opt,
                            sectionStatuses.referral_dx.status === "unupdated"
                          )}
                        >
                          {opt === "P" ? "P (Pulmonary)" : "EP (Extra-Pulmonary)"}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* SECTION 5: 03 ATT Treatment & Registration (4 columns — always shown so light-red gap is visible) */}
          <div
            ref={(el) => {
              sectionRefs.current.att = el;
            }}
            className={sectionWrapperClass("att")}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-[12px] font-extrabold tracking-[0.06em] uppercase text-[#0A0A0A]">
                <span className="w-2.5 h-2.5 bg-[#0EA5E9] shrink-0" aria-hidden="true" />
                03 ATT Treatment &amp; Registry
              </h2>
              <StatusTag status={sectionStatuses.att.status} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  Date of starting ATT (dd/mm/yyyy)
                  {form.attStartDate && (
                    <span className="ml-1.5 font-mono text-[10.5px] text-neutral-500">
                      {isoToDmyFull(form.attStartDate)}
                    </span>
                  )}
                </label>
                <input
                  type="date"
                  value={form.attStartDate}
                  onChange={(e) => updateField("attStartDate", e.target.value)}
                  className={inputClass("att")}
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  Date of Treatment Completion (dd/mm/yyyy)
                  {form.attCompletionDate && (
                    <span className="ml-1.5 font-mono text-[10.5px] text-neutral-500">
                      {isoToDmyFull(form.attCompletionDate)}
                    </span>
                  )}
                </label>
                <input
                  type="date"
                  value={form.attCompletionDate}
                  onChange={(e) => updateField("attCompletionDate", e.target.value)}
                  className={inputClass("att")}
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  NIKSHAY/ABHA ID
                </label>
                <input
                  type="text"
                  value={form.nikshayAbhaId}
                  onChange={(e) => updateField("nikshayAbhaId", e.target.value)}
                  placeholder="Enter NIKSHAY / ABHA ID"
                  className={inputClass("att")}
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  Date of registration (dd/mm/yyyy)
                  {form.registrationDate && (
                    <span className="ml-1.5 font-mono text-[10.5px] text-neutral-500">
                      {isoToDmyFull(form.registrationDate)}
                    </span>
                  )}
                </label>
                <input
                  type="date"
                  value={form.registrationDate}
                  onChange={(e) => updateField("registrationDate", e.target.value)}
                  className={inputClass("att")}
                />
              </div>
            </div>
          </div>

          {/* SECTION 6: 04 HIV/ART & Notes (5 columns) */}
          <div
            ref={(el) => {
              sectionRefs.current.hiv_notes = el;
            }}
            className={sectionWrapperClass("hiv_notes").replace("border-b border-[#1A1A1A]", "")}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-[12px] font-extrabold tracking-[0.06em] uppercase text-[#0A0A0A]">
                <span className="w-2.5 h-2.5 bg-[#16A34A] shrink-0" aria-hidden="true" />
                04 HIV / ART &amp; Notes
              </h2>
              <StatusTag status={sectionStatuses.hiv_notes.status} />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  HIV Status
                </label>
                <div
                  role="group"
                  aria-label="HIV Status"
                  className="border-[1.5px] border-[#0A0A0A] rounded-[2px] inline-flex divide-x divide-[#0A0A0A] overflow-hidden"
                >
                  {HIV_STATUS_CHOICES.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      aria-pressed={form.hivStatus === opt}
                      onClick={() => updateField("hivStatus", opt)}
                      className={segBtn(
                        form.hivStatus === opt,
                        sectionStatuses.hiv_notes.status === "unupdated"
                      )}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              {isHivPositive && (
                <>
                  <div>
                    <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                      Status at Time of Referral
                    </label>
                    <div
                      role="group"
                      aria-label="Status at Time of Referral"
                      className="border-[1.5px] border-[#0A0A0A] rounded-[2px] inline-flex divide-x divide-[#0A0A0A] overflow-hidden"
                    >
                      {REFERRAL_ART_STATUS_CHOICES.map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          aria-pressed={form.referralArtStatus === opt}
                          onClick={() => updateField("referralArtStatus", opt)}
                          className={segBtn(
                            form.referralArtStatus === opt,
                            sectionStatuses.hiv_notes.status === "unupdated"
                          )}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                      ART Number
                    </label>
                    <input
                      type="text"
                      value={form.artNumber}
                      onChange={(e) => updateField("artNumber", e.target.value)}
                      placeholder="Enter ART Number"
                      className={inputClass("hiv_notes")}
                    />
                  </div>
                </>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  Remarks
                </label>
                <textarea
                  rows={2}
                  value={form.remarks}
                  onChange={(e) => updateField("remarks", e.target.value)}
                  placeholder="Sheet Remarks column…"
                  className={textareaClass("hiv_notes")}
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-bold text-[#111111] mb-1.5">
                  Additional Notes
                </label>
                <textarea
                  rows={2}
                  value={form.additionalNotes}
                  onChange={(e) => updateField("additionalNotes", e.target.value)}
                  placeholder="Follow-up notes (audit stamp appended automatically)…"
                  className={textareaClass("hiv_notes")}
                />
              </div>
            </div>
          </div>

          {/* Non-Blocking Save-Time Guard Banner */}
          {unupdatedSections.length > 0 && (
            <div className="border-t border-[#DC2626] bg-[#FEF2F2] px-4 py-2 text-[11.5px] font-bold text-[#B91C1C] flex flex-wrap items-center justify-between gap-2">
              <span>
                {unupdatedSections.length} section{unupdatedSections.length === 1 ? "" : "s"} unupdated — confirm before saving:{" "}
                <span className="font-semibold">
                  {unupdatedSections.map((s) => s.label).join(", ")}
                </span>
              </span>
            </div>
          )}

          {/* Anchored Save Footer */}
          <div className="border-t-[1.5px] border-[#111111] px-4 py-3 bg-white flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              {isDirty ? (
                <button
                  type="button"
                  onClick={handleReset}
                  className="h-9 px-3.5 rounded-[2px] border border-[#111111] bg-white hover:bg-neutral-100 text-[11.5px] font-bold uppercase tracking-[0.05em] text-[#0A0A0A] cursor-pointer transition-colors"
                >
                  Reset
                </button>
              ) : (
                <Link
                  href={backUrl}
                  className="inline-flex items-center h-9 px-3.5 rounded-[2px] border border-[#111111] bg-white hover:bg-neutral-100 text-[11.5px] font-bold uppercase tracking-[0.05em] text-[#0A0A0A] transition-colors"
                >
                  Cancel
                </Link>
              )}
              <span className="text-[11.5px] text-slate-600">
                Target: <strong className="text-[#0A0A0A]">{state.name} SPM Linelist</strong>
                {record.spmSheetRowIndex ? ` (Row ${record.spmSheetRowIndex})` : ""}
              </span>
            </div>

            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-[2px] bg-[#0A0A0A] hover:bg-neutral-800 disabled:opacity-60 text-white text-[12px] font-extrabold uppercase tracking-[0.06em] cursor-pointer transition-colors"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Saving…
                </>
              ) : (
                <>
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  Save Follow-Up
                </>
              )}
            </button>
          </div>
        </form>
      </main>

      <FooterBar />
    </div>
  );
}
