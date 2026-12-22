"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Circle,
  FileImage,
  FileText,
  Loader2,
  RefreshCw,
} from "lucide-react";
import type { FollowUpUpdateResult, InmateRecord, StateManifest } from "@/types/hhxr";
import { TopHeader } from "./TopHeader";
import { FooterBar } from "./FooterBar";

interface FollowUpFormClientProps {
  state: StateManifest;
  record: InmateRecord;
  yearMonth: string;
  date: string;
  samadhaanOsBaseUrl: string;
  activeStep?: string;
}

/**
 * Strictly aligned 1-to-1 with live `SPM Linelist` columns and exact Sheet choices.
 * Zero extra invented fields.
 */
export function FollowUpFormClient({
  state,
  record: initialRecord,
  yearMonth,
  date,
  samadhaanOsBaseUrl,
}: FollowUpFormClientProps) {
  const router = useRouter();
  const [record, setRecord] = useState<InmateRecord>(initialRecord);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const normalizeYesNo = (val?: string) => {
    const l = String(val || "").trim().toLowerCase();
    if (l === "y" || l === "yes" || /positive|tb\+/.test(l)) return "Yes";
    if (l === "n" || l === "no" || /negative/.test(l)) return "No";
    return "";
  };

  const normalizeTbType = (val?: string) => {
    const u = String(val || "").trim().toUpperCase();
    if (u === "P" || u === "PULMONARY") return "P";
    if (u === "EP" || u === "EXTRA-PULMONARY" || u === "EXTRAPULMONARY") return "EP";
    return "";
  };

  const normalizeHiv = (val?: string) => {
    const l = String(val || "").trim().toLowerCase();
    if (/non[- ]?reactive|negative/.test(l)) return "Negative";
    if (/reactive|positive/.test(l)) return "Positive";
    if (/unknown/.test(l)) return "Unknown";
    return "";
  };

  const [form, setForm] = useState({
    // Exact SPM Linelist: Referral
    referralDate: initialRecord.referralDate || "",
    referralFacility: initialRecord.referralFacility || "",
    // Exact SPM Linelist: TB Diagnosis
    tbDiagnosed: normalizeYesNo(initialRecord.tbDiagnosed || initialRecord.testResult),
    diagnosisDate: initialRecord.diagnosisDate || "",
    tbType: normalizeTbType(initialRecord.tbType),
    // Exact SPM Linelist: TB Treatment (ATT) & Registration
    tbTreatmentDate: initialRecord.tbTreatmentDate || "",
    treatmentCompletionDate: initialRecord.treatmentCompletionDate || "",
    nikshayId: initialRecord.nikshayId || "",
    registrationDate: initialRecord.registrationDate || "",
    // Exact SPM Linelist: HIV & ART
    hivStatus: normalizeHiv(initialRecord.hivStatus),
    artStatus: initialRecord.artStatus || "",
    artNumber: initialRecord.artNumber || "",
    // Exact SPM Linelist: Notes
    remarks: initialRecord.remarks || "",
    clinicalNotes: initialRecord.clinicalNotes || "",
  });

  const isTbPositive = form.tbDiagnosed === "Yes";
  const isHivPositive = form.hivStatus === "Positive";

  const baseUrl = samadhaanOsBaseUrl.replace(/\/+$/, "");
  const dcmUrl = `${baseUrl}/api/v1/files/dicom?patient_id=${encodeURIComponent(record.inmateId)}`;
  const pdfUrl = `${baseUrl}/api/v1/files/pdf?patient_id=${encodeURIComponent(record.inmateId)}`;
  const backUrl = `/dashboard/${state.code}/${yearMonth}/${date}`;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setMessage(null);

    try {
      const res = await fetch("/api/v1/linelist/follow-up", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stateCode: state.code,
          inmateId: record.inmateId,
          spmSheetRowIndex: record.spmSheetRowIndex || 0,
          spmTabName: record.spmTabName || undefined,
          referralDate: form.referralDate,
          referralFacility: form.referralFacility,
          referralStatus: form.referralFacility || form.referralDate ? "Referred" : "",
          tbDiagnosed: form.tbDiagnosed,
          testResult: form.tbDiagnosed,
          diagnosisDate: isTbPositive ? form.diagnosisDate : "",
          tbType: isTbPositive ? form.tbType : "",
          tbTreatmentDate: isTbPositive ? form.tbTreatmentDate : "",
          tbTreatmentStatus:
            isTbPositive && form.tbTreatmentDate ? "Initiated / On Treatment" : "",
          treatmentCompletionDate: isTbPositive ? form.treatmentCompletionDate : "",
          nikshayId: isTbPositive ? form.nikshayId : "",
          registrationDate: isTbPositive ? form.registrationDate : "",
          hivStatus: form.hivStatus,
          artStatus: isHivPositive ? form.artStatus : "",
          artNumber: isHivPositive ? form.artNumber : "",
          remarks: form.remarks,
          clinicalNotes: form.clinicalNotes,
        }),
      });

      const body = await res.json();
      if (!res.ok) {
        setMessage({ type: "err", text: body.error || "Failed to save update." });
        return;
      }

      const result = body as FollowUpUpdateResult;
      setRecord(result.record);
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

  const steps = [
    {
      label: "Screening",
      sub: `CXR ${record.cxrResult}, ${record.cxrDateDisplay}`,
      status: "done" as const,
    },
    {
      label: "Referral",
      sub: form.referralFacility || "Pending referral",
      status: form.referralFacility || form.referralDate ? ("done" as const) : ("active" as const),
    },
    {
      label: "TB Diagnosis",
      sub: form.tbDiagnosed ? (isTbPositive ? `Yes${form.tbType ? ` (${form.tbType})` : ""}` : "No") : "Awaiting result",
      status: form.tbDiagnosed ? ("done" as const) : form.referralFacility ? ("active" as const) : ("pending" as const),
    },
    {
      label: "ATT & HIV/ART",
      sub: form.tbTreatmentDate ? "ATT Started" : form.hivStatus || "Follow-up",
      status: form.tbTreatmentDate ? ("done" as const) : isTbPositive || isHivPositive ? ("active" as const) : ("pending" as const),
    },
  ];

  const choiceBtn = (active: boolean, activeClass = "border-[#0F3A68] bg-[#0F3A68] text-white") =>
    `inline-flex items-center justify-center px-3.5 h-9 rounded-lg border text-xs font-semibold cursor-pointer transition select-none ${
      active
        ? activeClass
        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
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

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-5 space-y-4">
        {/* Breadcrumb */}
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <Link
            href={backUrl}
            className="inline-flex items-center gap-1 font-semibold text-[#0F3A68] hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Linelist
          </Link>
          <span>›</span>
          <span className="uppercase">{state.name}</span>
          <span>›</span>
          <span className="font-semibold text-slate-700">Update SPM Linelist</span>
        </div>

        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Update Follow-Up ({state.name} SPM Linelist)
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Exact columns &amp; choices from your live Google Sheet • Patient: {record.patientName}
          </p>
        </div>

        <form
          onSubmit={handleSave}
          className="bg-white border border-[#E2E8F0] rounded-2xl shadow-sm p-5 sm:p-6 space-y-6"
        >
          {/* Inmate Context Banner */}
          <div className="rounded-xl bg-[#F0F6FC] border border-blue-100 p-4 space-y-2">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-700">
              <span>
                <strong className="text-slate-900">Inmate Name:</strong> {record.patientName}
              </span>
              <span>
                <strong className="text-slate-900">Age/Sex:</strong> {record.age || "—"} {record.sex || ""}
              </span>
              <span>
                <strong className="text-slate-900">Unique ID:</strong>{" "}
                <span className="font-mono font-semibold text-[#0F3A68]">{record.inmateId}</span>
              </span>
              <span>
                <strong className="text-slate-900">Facility:</strong> {record.prisonFacility || "—"}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs font-semibold text-slate-700">
                CXR ({record.cxrDateDisplay}): <strong className="text-[#B45309]">{record.cxrResult}</strong>
              </span>
              <a
                href={dcmUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="ml-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-[#E2E8F0] hover:bg-slate-50 text-xs font-semibold text-[#0F3A68] transition"
              >
                <FileImage className="w-3.5 h-3.5 text-[#15803D]" />
                View CXR (.dcm)
              </a>
              <a
                href={pdfUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-[#E2E8F0] hover:bg-slate-50 text-xs font-semibold text-[#0F3A68] transition"
              >
                <FileText className="w-3.5 h-3.5 text-[#B91C1C]" />
                Report (.pdf)
              </a>
            </div>
          </div>

          {/* 4-Step Horizontal Stepper */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {steps.map((st) => (
              <div
                key={st.label}
                className={`rounded-lg border px-3 py-2 ${
                  st.status === "done"
                    ? "border-emerald-200 bg-emerald-50/50"
                    : st.status === "active"
                    ? "border-blue-300 bg-blue-50/70"
                    : "border-slate-200 bg-slate-50/50"
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  {st.status === "done" ? (
                    <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                  ) : st.status === "active" ? (
                    <span className="w-3.5 h-3.5 rounded-full border-2 border-[#2563EB] bg-blue-100 shrink-0" />
                  ) : (
                    <Circle className="w-4 h-4 text-slate-300 shrink-0" />
                  )}
                  <span>{st.label}</span>
                </div>
                <div className="text-[11px] text-slate-600 mt-0.5 truncate">{st.sub}</div>
              </div>
            ))}
          </div>

          {message && (
            <div
              className={`rounded-lg px-4 py-2.5 text-xs font-semibold border ${
                message.type === "ok"
                  ? "bg-[#DCFCE7] border-emerald-200 text-[#15803D]"
                  : "bg-[#FEE2E2] border-red-200 text-[#B91C1C]"
              }`}
            >
              {message.text}
            </div>
          )}

          {/* Section 1: Referral for TB Examination (Sputum) */}
          <div className="space-y-3">
            <h2 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-1.5">
              1. Referral for TB Examination (Sputum)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Date of referral for TB Examination (sputum)
                </label>
                <input
                  type="date"
                  value={form.referralDate}
                  onChange={(e) => setForm({ ...form, referralDate: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs focus:border-[#0F3A68] outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Name of facility where referred to
                </label>
                <input
                  type="text"
                  value={form.referralFacility}
                  onChange={(e) => setForm({ ...form, referralFacility: e.target.value })}
                  placeholder="e.g. DTC / DMC / Civil Hospital"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs focus:border-[#0F3A68] outline-none"
                />
              </div>
            </div>
          </div>

          {/* Section 2: TB Diagnosis (Exact SPM Linelist choices) */}
          <div className="space-y-3">
            <h2 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-1.5">
              2. TB Diagnosis
            </h2>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                TB diagnosed (Y/N)
              </label>
              <div className="flex flex-wrap gap-2">
                {(["Yes", "No", ""] as const).map((opt) => (
                  <button
                    key={opt || "pending"}
                    type="button"
                    onClick={() => setForm({ ...form, tbDiagnosed: opt })}
                    className={choiceBtn(
                      form.tbDiagnosed === opt,
                      opt === "Yes"
                        ? "border-amber-600 bg-amber-600 text-white"
                        : opt === "No"
                        ? "border-emerald-700 bg-emerald-700 text-white"
                        : "border-slate-600 bg-slate-600 text-white"
                    )}
                  >
                    {opt === "" ? "Pending" : opt}
                  </button>
                ))}
              </div>
            </div>

            {isTbPositive && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Date of TB Diagnosed
                  </label>
                  <input
                    type="date"
                    value={form.diagnosisDate}
                    onChange={(e) => setForm({ ...form, diagnosisDate: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs focus:border-[#0F3A68] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Type of TB Diagnosed (P/EP)
                  </label>
                  <div className="flex gap-2">
                    {[
                      { val: "P", label: "P (Pulmonary)" },
                      { val: "EP", label: "EP (Extra-Pulmonary)" },
                    ].map((opt) => (
                      <button
                        key={opt.val}
                        type="button"
                        onClick={() => setForm({ ...form, tbType: opt.val })}
                        className={choiceBtn(form.tbType === opt.val)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Section 3: TB Treatment (ATT) & NIKSHAY (only when TB Diagnosed = Yes) */}
          {isTbPositive && (
            <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/40 p-4">
              <h2 className="text-sm font-bold text-[#0F3A68]">
                3. ATT Treatment &amp; Registration
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Date of starting ATT
                  </label>
                  <input
                    type="date"
                    value={form.tbTreatmentDate}
                    onChange={(e) => setForm({ ...form, tbTreatmentDate: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs bg-white focus:border-[#0F3A68] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Date of Treatment Completion
                  </label>
                  <input
                    type="date"
                    value={form.treatmentCompletionDate}
                    onChange={(e) =>
                      setForm({ ...form, treatmentCompletionDate: e.target.value })
                    }
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs bg-white focus:border-[#0F3A68] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    NIKSHAY/ABHA ID
                  </label>
                  <input
                    type="text"
                    value={form.nikshayId}
                    onChange={(e) => setForm({ ...form, nikshayId: e.target.value })}
                    placeholder="Enter NIKSHAY / ABHA ID"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs bg-white focus:border-[#0F3A68] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Date of registration
                  </label>
                  <input
                    type="date"
                    value={form.registrationDate}
                    onChange={(e) => setForm({ ...form, registrationDate: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs bg-white focus:border-[#0F3A68] outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Section 4: HIV Status & ART (Exact SPM Linelist choices) */}
          <div className="space-y-3">
            <h2 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-1.5">
              {isTbPositive ? "4." : "3."} HIV Status &amp; ART Linkage
            </h2>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                HIV Status (Positive/Negative/Unknown)
              </label>
              <div className="flex flex-wrap gap-2">
                {(["Positive", "Negative", "Unknown"] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setForm({ ...form, hivStatus: opt })}
                    className={choiceBtn(
                      form.hivStatus === opt,
                      opt === "Positive"
                        ? "border-teal-700 bg-teal-700 text-white"
                        : "border-[#0F3A68] bg-[#0F3A68] text-white"
                    )}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>

            {isHivPositive && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Status at Time of Referral (Pre ART / On ART)
                  </label>
                  <div className="flex gap-2">
                    {["Pre ART", "On ART"].map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setForm({ ...form, artStatus: opt })}
                        className={choiceBtn(
                          form.artStatus === opt,
                          "border-teal-700 bg-teal-700 text-white"
                        )}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    ART Number (if on ART at the time of referral)
                  </label>
                  <input
                    type="text"
                    value={form.artNumber}
                    onChange={(e) => setForm({ ...form, artNumber: e.target.value })}
                    placeholder="Enter ART Number"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs focus:border-teal-700 outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Section 5: Remarks & Additional Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Remarks
              </label>
              <textarea
                rows={2}
                value={form.remarks}
                onChange={(e) => setForm({ ...form, remarks: e.target.value })}
                placeholder="Sheet Remarks column..."
                className="w-full p-3 rounded-lg border border-slate-300 text-xs focus:border-[#0F3A68] outline-none resize-y"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Additional Notes
              </label>
              <textarea
                rows={2}
                value={form.clinicalNotes}
                onChange={(e) => setForm({ ...form, clinicalNotes: e.target.value })}
                placeholder="Follow-up notes (audit stamp appended automatically)..."
                className="w-full p-3 rounded-lg border border-slate-300 text-xs focus:border-[#0F3A68] outline-none resize-y"
              />
            </div>
          </div>

          {/* Footer Write-Back Bar */}
          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
              <span>
                Target: <strong className="text-slate-700">{state.name} SPM Linelist</strong>
                {record.spmSheetRowIndex ? ` (Row ${record.spmSheetRowIndex})` : ""}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <Link
                href={backUrl}
                className="inline-flex items-center justify-center h-10 px-4 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition"
              >
                Cancel
              </Link>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-lg bg-[#15803D] hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-semibold transition shadow-sm"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Writing to Sheets…
                  </>
                ) : (
                  <>
                    <RefreshCw className="w-4 h-4" />
                    Save &amp; Write-Back to Google Sheets
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </main>

      <FooterBar />
    </div>
  );
}
