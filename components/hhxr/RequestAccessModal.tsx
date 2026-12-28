"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, X } from "lucide-react";
import {
  ALLOWED_ACCESS_LEVELS,
  ALLOWED_ACCESS_REQUEST_STATES,
  formatSheetSummaryBadge,
  type RequestedAccessLevel,
  type RequestedSheetChoice,
} from "@/lib/auth/accessRequest";
import type { Designation, SignupResponse } from "@/lib/auth/types";
import styles from "./DiegeticLockTerminal.module.css";

interface RequestAccessModalProps {
  open: boolean;
  initialRole?: Designation | "";
  initialState?: string;
  onClose: () => void;
}

const STATE_NAMES: Record<string, string> = {
  GA: "Goa (GA)",
  GJ: "Gujarat (GJ)",
  JK: "Jammu and Kashmir (JK)",
  MP: "Madhya Pradesh (MP)",
  MH: "Maharashtra (MH)",
  MN: "Manipur (MN)",
  MZ: "Mizoram (MZ)",
  UK: "Uttarakhand (UK)",
};

export function RequestAccessModal({
  open,
  initialRole = "",
  initialState = "",
  onClose,
}: RequestAccessModalProps) {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Designation | "">(initialRole);
  const [stateCode, setStateCode] = useState(
    initialRole === "PM" ? "ALL" : initialState && initialState !== "ALL" ? initialState : ""
  );
  const [requestedSheets, setRequestedSheets] = useState<RequestedSheetChoice[]>(["SPM_ME"]);
  const [accessLevel, setAccessLevel] = useState<RequestedAccessLevel>("Editor");
  const [justification, setJustification] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<SignupResponse | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setReceipt(null);
    setRole(initialRole);
    setStateCode(
      initialRole === "PM"
        ? "ALL"
        : initialState && initialState !== "ALL"
        ? initialState
        : ""
    );
  }, [initialRole, initialState, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose, open]);

  if (!open) return null;

  const isPm = role === "PM";
  const effectiveStateCode = isPm ? "ALL" : stateCode;
  const sheetSummary = formatSheetSummaryBadge(requestedSheets);
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const canSubmit =
    !submitting &&
    fullName.trim().length >= 2 &&
    emailValid &&
    Boolean(role) &&
    (isPm || Boolean(stateCode)) &&
    requestedSheets.length >= 1;

  const toggleSheet = (choice: RequestedSheetChoice) => {
    setRequestedSheets((prev) =>
      prev.includes(choice) ? prev.filter((c) => c !== choice) : [...prev, choice]
    );
  };

  const handleRoleChange = (next: Designation | "") => {
    setRole(next);
    if (next === "PM") {
      setStateCode("ALL");
    } else if (stateCode === "ALL") {
      setStateCode("");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    setReceipt(null);

    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim().toLowerCase(),
          role,
          stateCode: effectiveStateCode,
          requestedSheets,
          accessLevel,
          justification: justification.trim(),
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | SignupResponse
        | { ok: false; message?: string }
        | null;

      if (res.ok && data?.ok) {
        setReceipt(data);
        setFullName("");
        setEmail("");
        setJustification("");
      } else {
        setError(
          (data && "message" in data && data.message) || "Unable to submit request."
        );
      }
    } catch {
      setError("Network error while submitting request.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Request Editor Access"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 py-6 overflow-y-auto"
    >
      <div className="w-full max-w-md rounded-[8px] border border-[#4a4230] bg-[#161812] p-5 text-[#e5d7ae] shadow-2xl font-mono">
        <div className="flex items-center justify-between pb-3 border-b border-[#2e291e]">
          <h2 className="text-xs font-bold uppercase tracking-[0.12em] text-[#f0b95b]">
            Request Editor Access
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close request access modal"
            className="text-[#9b9074] hover:text-[#f0b95b] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f0b95b] rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {receipt ? (
          <div className="py-5 space-y-3 text-center" aria-live="polite">
            <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
            <div className="text-xs font-bold uppercase tracking-[0.1em] text-emerald-300">
              {receipt.status.replace("_", " ")}
            </div>
            <div className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 bg-[#2a2417] border border-[#6b5e42] text-[10px] font-semibold text-[#f0b95b]">
              <span>{receipt.role}</span>
              <span>·</span>
              <span>{receipt.stateCode}</span>
              <span>·</span>
              <span>{receipt.sheetSummary}</span>
              <span>·</span>
              <span>{receipt.accessLevel}</span>
            </div>
            <p className="text-[11px] text-[#cfc3a0] leading-relaxed">
              {receipt.message}
            </p>
            <div className="text-[10px] text-[#9b9074]">Ref: {receipt.requestId}</div>
            <button
              type="button"
              onClick={onClose}
              className="mt-2 h-8 px-4 rounded-[3px] border border-[#6b5e42] bg-[#2a2417] text-[#f0b95b] text-[11px] font-semibold uppercase tracking-[0.08em] cursor-pointer hover:bg-[#38301e]"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-3">
            <div>
              <label
                htmlFor="req-full-name"
                className="block text-[10px] uppercase tracking-[0.1em] text-[#9b9074] mb-1"
              >
                Full Name *
              </label>
              <input
                id="req-full-name"
                type="text"
                required
                minLength={2}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Enter your full name"
                className={`w-full h-8 px-2.5 rounded-[3px] text-xs ${styles.lcdSearchInput}`}
              />
            </div>

            <div>
              <label
                htmlFor="req-email"
                className="block text-[10px] uppercase tracking-[0.1em] text-[#9b9074] mb-1"
              >
                Official Google Email *
              </label>
              <input
                id="req-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@allianceindia.org"
                className={`w-full h-8 px-2.5 rounded-[3px] text-xs ${styles.lcdSearchInput}`}
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="req-role"
                  className="block text-[10px] uppercase tracking-[0.1em] text-[#9b9074] mb-1"
                >
                  Role *
                </label>
                <select
                  id="req-role"
                  required
                  value={role}
                  onChange={(e) => handleRoleChange(e.target.value as Designation | "")}
                  className={`w-full h-8 px-2 rounded-[3px] text-xs ${styles.lcdSearchInput}`}
                >
                  <option value="">Select role</option>
                  <option value="SPM">SPM</option>
                  <option value="M&E">M&amp;E</option>
                  <option value="PM">PM</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="req-state"
                  className="block text-[10px] uppercase tracking-[0.1em] text-[#9b9074] mb-1"
                >
                  State / Scope *
                </label>
                <select
                  id="req-state"
                  required
                  disabled={isPm}
                  value={effectiveStateCode}
                  onChange={(e) => setStateCode(e.target.value)}
                  className={`w-full h-8 px-2 rounded-[3px] text-xs disabled:opacity-65 disabled:cursor-not-allowed ${styles.lcdSearchInput}`}
                >
                  {isPm ? (
                    <option value="ALL">ALL (National)</option>
                  ) : (
                    <>
                      <option value="">Select state</option>
                      {ALLOWED_ACCESS_REQUEST_STATES.map((code) => (
                        <option key={code} value={code}>
                          {STATE_NAMES[code] || code}
                        </option>
                      ))}
                    </>
                  )}
                </select>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] uppercase tracking-[0.1em] text-[#9b9074]">
                  Sheet Access Needed *
                </span>
                {sheetSummary && (
                  <span
                    data-testid="sheet-summary-badge"
                    className="rounded px-1.5 py-0.5 bg-[#2a2417] border border-[#6b5e42] text-[9.5px] font-semibold text-[#f0b95b]"
                  >
                    {sheetSummary}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 gap-1.5 rounded-[4px] border border-[#3d3627] bg-[#10120d] p-2">
                <label className="flex items-center gap-2 text-[11px] text-[#e5d7ae] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={requestedSheets.includes("SPM_ME")}
                    onChange={() => toggleSheet("SPM_ME")}
                    className="accent-[#f0b95b] w-3.5 h-3.5"
                  />
                  <span>SPM &amp; M&amp;E Sheet (Sheet A)</span>
                </label>
                <label className="flex items-center gap-2 text-[11px] text-[#e5d7ae] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={requestedSheets.includes("PC")}
                    onChange={() => toggleSheet("PC")}
                    className="accent-[#f0b95b] w-3.5 h-3.5"
                  />
                  <span>PC Sheet (Sheet B)</span>
                </label>
              </div>
            </div>

            <div>
              <span className="block text-[10px] uppercase tracking-[0.1em] text-[#9b9074] mb-1">
                Access Level *
              </span>
              <div className="grid grid-cols-2 gap-2">
                {ALLOWED_ACCESS_LEVELS.map((lvl) => {
                  const active = accessLevel === lvl;
                  return (
                    <button
                      key={lvl}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setAccessLevel(lvl)}
                      className={`h-8 rounded-[3px] border text-[11px] font-semibold uppercase tracking-[0.06em] cursor-pointer transition-colors ${
                        active
                          ? "border-[#b88235] bg-[#3a2a14] text-[#f6cc78]"
                          : "border-[#3d3627] bg-[#0e100b] text-[#9b9074] hover:text-[#e5d7ae]"
                      }`}
                    >
                      {lvl}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor="req-justification"
                className="block text-[10px] uppercase tracking-[0.1em] text-[#9b9074] mb-1"
              >
                Justification (Optional)
              </label>
              <textarea
                id="req-justification"
                rows={2}
                maxLength={500}
                value={justification}
                onChange={(e) => setJustification(e.target.value)}
                placeholder="Role & state sheet access reason"
                className={`w-full p-2 rounded-[3px] text-xs ${styles.lcdSearchInput}`}
              />
            </div>

            <div role="status" aria-live="polite" className="min-h-[16px]">
              {error && <div className="text-[11px] text-rose-400">{error}</div>}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="h-8 px-3 rounded-[3px] border border-[#3e3829] text-[10.5px] text-[#b8ab87] hover:text-[#e5d7ae] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!canSubmit}
                className="h-8 px-4 rounded-[3px] border border-[#8f6a34] bg-[#332716] text-[#f0b95b] text-[10.5px] font-bold uppercase tracking-[0.08em] hover:bg-[#44341d] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                {submitting ? "Submitting..." : "Submit Request"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
