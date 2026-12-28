"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, ChevronDown, CornerDownLeft, Eye, Mail, Search, X } from "lucide-react";
import type {
  AllowedDesignationCode,
  DesignationOption,
  PublicStateLockOption,
} from "@/lib/accessCodesService";
import type { EditorDropdownOption } from "@/lib/auth/types";
import {
  filterWorkspaceStates,
  getRoleDesignations,
  isPmDesignation,
} from "@/lib/lockTerminalModel";
import {
  formatCooldownLabel,
  type LockGatePhase,
} from "@/lib/lockGateMachine";
import { playKeyClick } from "@/lib/lockAudioEngine";
import styles from "./DiegeticLockTerminal.module.css";

interface DiegeticLockTerminalProps {
  phase: LockGatePhase;
  states: PublicStateLockOption[];
  designations: DesignationOption[];
  selectedState: string;
  selectedDesignation: AllowedDesignationCode | "";
  editors: EditorDropdownOption[];
  editorsLoading: boolean;
  editorsError: string | null;
  selectedSelectorToken: string;
  otpChallengeId: string | null;
  otpSending: boolean;
  otpResendSec: number;
  passcode: string;
  errorMessage: string | null;
  remainingAttempts: number | null;
  retryAfterSeconds: number;
  onSelectState: (code: string) => void;
  onSelectDesignation: (code: AllowedDesignationCode) => void;
  onSelectEditor: (selectorToken: string) => void;
  onSendOtp: () => void;
  onOpenSignup: () => void;
  onChangePasscode: (value: string) => void;
  onSubmit: () => void;
}

const KEY_SPRING = {
  type: "spring" as const,
  stiffness: 700,
  damping: 32,
  mass: 0.45,
};

interface LcdOption {
  value: string;
  label: string;
}

function DesignationDropdown({
  value,
  options,
  disabled,
  openMenuId,
  setOpenMenuId,
  onChange,
}: {
  value: AllowedDesignationCode | "";
  options: DesignationOption[];
  disabled: boolean;
  openMenuId: string | null;
  setOpenMenuId: (next: string | null) => void;
  onChange: (code: AllowedDesignationCode) => void;
}) {
  const id = "hhxr-gate-desig";
  const isOpen = openMenuId === id;
  const wrapRef = useRef<HTMLDivElement>(null);
  const [focusedIdx, setFocusedIdx] = useState(0);

  const selectedOption = value ? options.find((o) => o.code === value) || null : null;

  useEffect(() => {
    if (!isOpen) return;
    const currentIdx = options.findIndex((o) => o.code === value);
    setFocusedIdx(currentIdx >= 0 ? currentIdx : 0);

    const onMouseDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [isOpen, options, setOpenMenuId, value]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!isOpen) setOpenMenuId(id);
      else setFocusedIdx((i) => (i + 1) % options.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!isOpen) setOpenMenuId(id);
      else setFocusedIdx((i) => (i - 1 + options.length) % options.length);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (!isOpen) {
        setOpenMenuId(id);
      } else {
        const picked = options[focusedIdx];
        if (picked) onChange(picked.code);
        setOpenMenuId(null);
      }
    } else if (e.key === "Escape" && isOpen) {
      e.preventDefault();
      e.stopPropagation();
      setOpenMenuId(null);
    }
  };

  return (
    <div ref={wrapRef} className="relative">
      <div className="text-[9.5px] font-medium uppercase tracking-[0.12em] text-[#9b9074] mb-0.5 leading-none">
        Designation
      </div>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label="Designation"
        onClick={() => setOpenMenuId(isOpen ? null : id)}
        onKeyDown={handleKeyDown}
        className={`w-full h-6 px-2 rounded-[3px] flex items-center justify-between gap-1.5 text-left text-[10.5px] font-medium cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f0b95b] ${styles.lcdFieldTrigger}`}
      >
        <span className={`truncate ${selectedOption ? "" : "text-[#9b9074]"}`}>
          {selectedOption?.label || "Select designation"}
        </span>
        <ChevronDown
          className={`w-3 h-3 text-[#b8ab87] shrink-0 transition-transform ${
            isOpen ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {isOpen && (
        <ul
          role="listbox"
          aria-label="Designation options"
          className={`absolute left-0 right-0 top-full mt-1 z-50 rounded-[4px] py-1 ${styles.lcdPopover}`}
        >
          {options.map((opt, idx) => {
            const isSelected = opt.code === value;
            const isFocused = idx === focusedIdx;
            return (
              <li key={opt.code} role="option" aria-selected={isSelected}>
                <button
                  type="button"
                  onMouseEnter={() => setFocusedIdx(idx)}
                  onClick={() => {
                    onChange(opt.code);
                    setOpenMenuId(null);
                  }}
                  className={`w-full text-left px-2.5 py-1.5 text-[10.5px] cursor-pointer transition-colors ${
                    isSelected
                      ? "bg-[#352c1b] text-[#f0b95b] font-semibold"
                      : isFocused
                      ? "bg-[#22241a] text-[#e5d7ae]"
                      : "text-[#cfc3a0] hover:bg-[#22241a]"
                  }`}
                >
                  {opt.label}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function SearchableStateCombobox({
  value,
  states,
  disabled,
  openMenuId,
  setOpenMenuId,
  onChange,
}: {
  value: string;
  states: PublicStateLockOption[];
  disabled: boolean;
  openMenuId: string | null;
  setOpenMenuId: (next: string | null) => void;
  onChange: (stateCode: string) => void;
}) {
  const id = "hhxr-gate-state";
  const isOpen = openMenuId === id;
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState("");
  const [focusedIdx, setFocusedIdx] = useState(0);

  const filteredStates = useMemo(
    () => filterWorkspaceStates(states, query),
    [states, query]
  );

  const selectedOption = useMemo(
    () => states.find((s) => s.stateCode === value && s.stateCode !== "ALL"),
    [states, value]
  );

  const options: LcdOption[] = useMemo(
    () =>
      filteredStates.map((s) => ({
        value: s.stateCode,
        label: `${s.stateName} (${s.stateCode})`,
      })),
    [filteredStates]
  );

  useEffect(() => {
    if (!isOpen) {
      setQuery("");
      return;
    }

    const currentIdx = filteredStates.findIndex((s) => s.stateCode === value);
    setFocusedIdx(currentIdx >= 0 ? currentIdx : 0);

    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });

    const onMouseDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("mousedown", onMouseDown);
    };
  }, [isOpen, setOpenMenuId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setFocusedIdx(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-option-idx="${focusedIdx}"]`
    );
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [focusedIdx, isOpen]);

  const selectOption = (code: string) => {
    onChange(code);
    setOpenMenuId(null);
    setQuery("");
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (options.length > 0) setFocusedIdx((i) => (i + 1) % options.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (options.length > 0) setFocusedIdx((i) => (i - 1 + options.length) % options.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const picked = options[focusedIdx];
      if (picked) selectOption(picked.value);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpenMenuId(null);
    }
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setOpenMenuId(id);
    } else if (e.key === "Escape" && isOpen) {
      e.preventDefault();
      e.stopPropagation();
      setOpenMenuId(null);
    }
  };

  return (
    <div ref={wrapRef} className="relative">
      <div className="text-[9.5px] font-medium uppercase tracking-[0.12em] text-[#9b9074] mb-0.5 leading-none">
        State / Scope
      </div>
      <button
        id={id}
        type="button"
        role="combobox"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls="hhxr-gate-state-listbox"
        aria-label="State / Scope"
        onClick={() => setOpenMenuId(isOpen ? null : id)}
        onKeyDown={handleTriggerKeyDown}
        className={`w-full h-6 px-2 rounded-[3px] flex items-center justify-between gap-1.5 text-left text-[10.5px] font-medium cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f0b95b] ${styles.lcdFieldTrigger}`}
      >
        <span className={`truncate ${selectedOption ? "" : "text-[#9b9074]"}`}>
          {selectedOption
            ? `${selectedOption.stateName} (${selectedOption.stateCode})`
            : "Select state / scope"}
        </span>
        <ChevronDown
          className={`w-3 h-3 text-[#b8ab87] shrink-0 transition-transform ${
            isOpen ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {isOpen && (
        <div
          className={`absolute left-0 right-0 top-full mt-1 z-50 rounded-[4px] overflow-hidden ${styles.lcdPopover}`}
        >
          <div className="p-1.5 border-b border-[#2e291e] bg-[#10120d]">
            <div className="relative flex items-center">
              <Search
                className="w-3 h-3 text-[#8a7f63] absolute left-2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder="Search state or code..."
                aria-label="Search state or code"
                autoComplete="off"
                spellCheck={false}
                className={`w-full h-7 pl-6 pr-2 rounded-[3px] text-[10.5px] font-mono ${styles.lcdSearchInput}`}
              />
            </div>
          </div>

          <ul
            id="hhxr-gate-state-listbox"
            ref={listRef}
            role="listbox"
            aria-label="State options"
            className={`max-h-[190px] overflow-y-auto py-1 ${styles.lcdScroll}`}
          >
            {options.length === 0 ? (
              <li className="px-2.5 py-2 text-[10.5px] text-[#8a7f63] text-center">
                No matching state
              </li>
            ) : (
              options.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isFocused = idx === focusedIdx;
                return (
                  <li
                    key={opt.value}
                    data-option-idx={idx}
                    role="option"
                    aria-selected={isSelected}
                  >
                    <button
                      type="button"
                      onMouseEnter={() => setFocusedIdx(idx)}
                      onClick={() => selectOption(opt.value)}
                      className={`w-full text-left px-2.5 py-1.5 text-[10.5px] cursor-pointer transition-colors ${
                        isSelected
                          ? "bg-[#352c1b] text-[#f0b95b] font-semibold"
                          : isFocused
                          ? "bg-[#22241a] text-[#e5d7ae]"
                          : "text-[#cfc3a0] hover:bg-[#22241a]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

function AuthorizedEditorDropdown({
  editors,
  loading,
  error,
  value,
  disabled,
  openMenuId,
  setOpenMenuId,
  onChange,
}: {
  editors: EditorDropdownOption[];
  loading: boolean;
  error: string | null;
  value: string;
  disabled: boolean;
  openMenuId: string | null;
  setOpenMenuId: (next: string | null) => void;
  onChange: (selectorToken: string) => void;
}) {
  const id = "hhxr-gate-editor";
  const isOpen = openMenuId === id;
  const wrapRef = useRef<HTMLDivElement>(null);

  const selected = editors.find((e) => e.selectorToken === value) || null;
  const driftCount = editors.filter((e) => !e.reconciled).length;

  useEffect(() => {
    if (!isOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpenMenuId(null);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, setOpenMenuId]);

  const triggerLabel = loading
    ? "Checking sheet ACLs..."
    : selected
    ? selected.displayEmail
    : editors.length === 0
    ? error
      ? "ACL lookup unavailable"
      : "Select authorized editor"
    : "Select authorized editor";

  return (
    <div ref={wrapRef} className="relative">
      <div className="flex items-center justify-between mb-0.5">
        <span className="text-[9.5px] font-medium uppercase tracking-[0.11em] text-[#9b9074] leading-none">
          Authorized Sheet Editor
        </span>
        {driftCount > 0 && !loading && (
          <span className="text-[8.5px] uppercase tracking-[0.06em] text-amber-400 leading-none">
            {driftCount} drift
          </span>
        )}
      </div>

      <button
        id={id}
        type="button"
        disabled={disabled || loading}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label="Authorized Sheet Editor"
        onClick={() => setOpenMenuId(isOpen ? null : id)}
        className={`w-full h-6 px-2 rounded-[3px] flex items-center justify-between gap-1.5 text-left text-[10px] font-medium cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f0b95b] ${styles.lcdFieldTrigger}`}
      >
        <span className="inline-flex items-center gap-1.5 min-w-0">
          {selected && selected.reconciled && !selected.warningMessage && selected.accessTier === "EDITOR" && (
            <CheckCircle2 className="w-2.5 h-2.5 text-emerald-400 shrink-0" aria-hidden="true" />
          )}
          {selected && selected.reconciled && Boolean(selected.warningMessage) && (
            <AlertTriangle className="w-2.5 h-2.5 text-amber-400 shrink-0" aria-hidden="true" />
          )}
          {selected && selected.reconciled && !selected.warningMessage && selected.accessTier === "VIEWER" && (
            <Eye className="w-2.5 h-2.5 text-sky-300 shrink-0" aria-hidden="true" />
          )}
          <span
            title={
              selected?.warningMessage
                ? `${selected.displayEmail} (${selected.warningMessage})`
                : selected?.displayEmail || undefined
            }
            className={`truncate ${selected ? "" : "text-[#9b9074]"}`}
          >
            {triggerLabel}
          </span>
        </span>
        <ChevronDown
          className={`w-3 h-3 text-[#b8ab87] shrink-0 transition-transform ${
            isOpen ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {isOpen && (
        <ul
          role="listbox"
          aria-label="Authorized sheet editor options"
          className={`absolute left-0 right-0 top-full mt-1 z-50 max-h-[168px] overflow-y-auto rounded-[4px] py-1 ${styles.lcdPopover} ${styles.lcdScroll}`}
        >
          {editors.length === 0 ? (
            <li className="px-2.5 py-2 text-[10px] text-[#8a7f63] text-center">
              {error || "No eligible editors on sheet(s)"}
            </li>
          ) : (
            editors.map((opt) => {
              const isSelected = opt.selectorToken === value;
              return (
                <li
                  key={opt.selectorToken}
                  role="option"
                  aria-selected={isSelected}
                  aria-disabled={!opt.reconciled}
                >
                  <button
                    type="button"
                    disabled={!opt.reconciled}
                    onClick={() => {
                      if (!opt.reconciled) return;
                      onChange(opt.selectorToken);
                      setOpenMenuId(null);
                    }}
                    className={`w-full text-left px-2 py-1.5 text-[10px] transition-colors flex flex-col gap-0.5 ${
                      !opt.reconciled
                        ? "opacity-55 cursor-not-allowed text-[#a89b7e]"
                        : isSelected
                        ? "bg-[#352c1b] text-[#f0b95b] font-semibold cursor-pointer"
                        : "text-[#cfc3a0] hover:bg-[#22241a] cursor-pointer"
                    }`}
                  >
                    <span className="flex items-center justify-between gap-1.5">
                      <span
                        title={opt.displayEmail}
                        className="truncate font-mono"
                      >
                        {opt.displayEmail}
                      </span>
                      {opt.reconciled && opt.warningMessage ? (
                        <span className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 bg-amber-950/90 border border-amber-300/70 text-[8.5px] font-bold uppercase text-amber-200 shrink-0">
                          <AlertTriangle className="w-2.5 h-2.5" aria-hidden="true" />
                          {opt.sheetAAccess === "NONE" ? "B Only" : "A Only"}
                        </span>
                      ) : opt.reconciled && opt.accessTier === "EDITOR" ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" aria-hidden="true" />
                      ) : opt.reconciled && opt.accessTier === "VIEWER" ? (
                        <span className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 bg-sky-950/90 border border-sky-300/70 text-[8.5px] font-bold uppercase text-sky-200 shrink-0">
                          <Eye className="w-2.5 h-2.5" aria-hidden="true" />
                          Viewer
                        </span>
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
                      )}
                    </span>
                    {opt.warningMessage && (
                      <span className="text-[8.5px] text-amber-300/90 leading-tight">
                        {opt.warningMessage}
                      </span>
                    )}
                  </button>
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}

function sanitizeNumericPaste(raw: string): string {
  return raw.replace(/\D+/g, "").slice(0, 6);
}

export function DiegeticLockTerminal({
  phase,
  states,
  designations,
  selectedState,
  selectedDesignation,
  editors,
  editorsLoading,
  editorsError,
  selectedSelectorToken,
  otpChallengeId,
  otpSending,
  otpResendSec,
  passcode,
  errorMessage,
  remainingAttempts,
  retryAfterSeconds,
  onSelectState,
  onSelectDesignation,
  onSelectEditor,
  onSendOtp,
  onOpenSignup,
  onChangePasscode,
  onSubmit,
}: DiegeticLockTerminalProps) {
  const [pressedKey, setPressedKey] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const backspaceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const enterBtnRef = useRef<HTMLButtonElement>(null);

  const isLockedOut = retryAfterSeconds > 0;
  const isBusy =
    phase === "VERIFYING" ||
    phase === "UNLOCKING_GATE" ||
    phase === "NAVIGATING" ||
    isLockedOut;

  const hasDesignation = Boolean(selectedDesignation);
  const isPm = hasDesignation && isPmDesignation(selectedDesignation);
  const roleOptions = useMemo(() => getRoleDesignations(designations), [designations]);

  const expectedLength = 6;
  const effectiveStateCode = isPm ? "ALL" : selectedState;
  const hasValidScope =
    isPm || (hasDesignation && Boolean(selectedState) && selectedState !== "ALL");

  const selectedEditor = useMemo(
    () => editors.find((e) => e.selectorToken === selectedSelectorToken) || null,
    [editors, selectedSelectorToken]
  );

  const canSendOtp =
    !isBusy &&
    !otpSending &&
    otpResendSec <= 0 &&
    Boolean(selectedEditor?.reconciled);

  const triggerKeyVisual = useCallback((keyId: string) => {
    setPressedKey(keyId);
    setTimeout(() => {
      setPressedKey((prev) => (prev === keyId ? null : prev));
    }, 110);
  }, []);

  const appendDigit = useCallback(
    (digit: string) => {
      if (isBusy || !/^[0-9]$/.test(digit) || passcode.length >= expectedLength) return;
      playKeyClick(Number.parseInt(digit, 10));
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(10);
      }
      triggerKeyVisual(digit);
      const next = passcode + digit;
      onChangePasscode(next);
      if (next.length === expectedLength) {
        requestAnimationFrame(() => enterBtnRef.current?.focus({ preventScroll: true }));
      }
    },
    [expectedLength, isBusy, onChangePasscode, passcode, triggerKeyVisual]
  );

  const handleBackspace = useCallback(
    (clearAll = false) => {
      if (isBusy) return;
      playKeyClick(11);
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(8);
      }
      triggerKeyVisual("BACK");
      onChangePasscode(clearAll ? "" : passcode.slice(0, -1));
    },
    [isBusy, onChangePasscode, passcode, triggerKeyVisual]
  );

  const handleEnter = useCallback(() => {
    if (isBusy || !hasValidScope || !otpChallengeId || passcode.length !== expectedLength) {
      return;
    }
    playKeyClick(15);
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(14);
    }
    triggerKeyVisual("ENTER");
    onSubmit();
  }, [expectedLength, hasValidScope, isBusy, onSubmit, otpChallengeId, passcode.length, triggerKeyVisual]);

  useEffect(() => {
    if (phase !== "LOCK_READY" && phase !== "DENIED_SHAKE") return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || openMenuId !== null) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "SELECT" ||
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === "Backspace") {
        e.preventDefault();
        handleBackspace(e.shiftKey);
        return;
      }

      if (e.key === "Enter") {
        e.preventDefault();
        handleEnter();
        return;
      }

      if (/^[0-9]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        appendDigit(e.key);
      }
    };

    const onPaste = (e: ClipboardEvent) => {
      if (isBusy || openMenuId !== null) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
        return;
      }
      const text = e.clipboardData?.getData("text") || "";
      const sanitized = sanitizeNumericPaste(text).slice(0, expectedLength);
      if (sanitized) {
        e.preventDefault();
        playKeyClick(3);
        onChangePasscode(sanitized);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("paste", onPaste);
    };
  }, [
    appendDigit,
    expectedLength,
    handleBackspace,
    handleEnter,
    isBusy,
    onChangePasscode,
    openMenuId,
    phase,
  ]);

  const ledDotColor = (() => {
    if (phase === "UNLOCKING_GATE" || phase === "NAVIGATING") {
      return "bg-emerald-400 shadow-[0_0_8px_rgba(74,222,128,0.85)]";
    }
    if (phase === "VERIFYING") {
      return "bg-sky-300 animate-pulse shadow-[0_0_8px_rgba(125,211,252,0.85)]";
    }
    if (phase === "DENIED_SHAKE" || isLockedOut) {
      return "bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.85)]";
    }
    return "bg-[#f5be62] shadow-[0_0_8px_rgba(245,190,98,0.65)]";
  })();

  const lcdStatusRing = (() => {
    if (phase === "UNLOCKING_GATE" || phase === "NAVIGATING") {
      return "ring-1 ring-emerald-500/55";
    }
    if (phase === "DENIED_SHAKE" || isLockedOut) {
      return "ring-1 ring-rose-500/65";
    }
    if (phase === "VERIFYING") {
      return "ring-1 ring-sky-400/45";
    }
    return "";
  })();

  const screenReaderMessage =
    phase === "UNLOCKING_GATE" || phase === "NAVIGATING"
      ? "Access granted. Opening gate."
      : isLockedOut
      ? `Locked for ${formatCooldownLabel(retryAfterSeconds)}.`
      : errorMessage
      ? `${errorMessage}${typeof remainingAttempts === "number" ? ` ${remainingAttempts} attempts remaining.` : ""}`
      : editorsError
      ? `Editor lookup error: ${editorsError}`
      : phase === "VERIFYING"
      ? "Verifying 6-digit code."
      : "";

  const isPinComplete = passcode.length >= expectedLength;
  const canSubmit = !isBusy && hasValidScope && Boolean(otpChallengeId) && isPinComplete;
  const rows = [
    ["1", "2", "3"],
    ["4", "5", "6"],
    ["7", "8", "9"],
  ] as const;

  const statusLine = errorMessage
    ? errorMessage
    : editorsError
    ? editorsError
    : otpChallengeId
    ? `Enter 6-digit OTP sent to ${selectedEditor?.displayEmail || "your email"}`
    : null;

  return (
    <motion.div
      data-testid="diegetic-lock-terminal"
      data-scope-code={effectiveStateCode || "NONE"}
      animate={
        phase === "DENIED_SHAKE"
          ? { x: [-8, 8, -5, 5, -2, 2, 0] }
          : { x: 0 }
      }
      transition={
        phase === "DENIED_SHAKE"
          ? { duration: 0.36, ease: "easeInOut" }
          : { duration: 0.14 }
      }
      className={`relative w-full h-full max-w-[310px] md:max-w-none flex flex-col justify-between select-none ${styles.chassisBezel}`}
    >
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 rounded-[11px] overflow-hidden ${styles.metalGrain}`}
      />

      <span aria-hidden="true" className={`absolute top-[7px] left-[7px] ${styles.screw}`} />
      <span aria-hidden="true" className={`absolute top-[7px] right-[7px] ${styles.screw}`} />
      <span aria-hidden="true" className={`absolute bottom-[7px] left-[7px] ${styles.screw}`} />
      <span aria-hidden="true" className={`absolute bottom-[7px] right-[7px] ${styles.screw}`} />

      <span className="sr-only" aria-live="polite">
        {screenReaderMessage}
      </span>

      {/* TOP: Anti-Glare Olive-Slate LCD Cavity */}
      <div
        className={`relative z-20 min-h-[188px] shrink-0 p-2.5 font-mono flex flex-col justify-between ${styles.lcdCavity} ${lcdStatusRing}`}
      >
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 rounded-[6px] ${styles.lcdGlassSheen}`}
        />

        <div className="relative z-20 space-y-1.5">
          <DesignationDropdown
            value={selectedDesignation}
            options={roleOptions}
            disabled={isBusy}
            openMenuId={openMenuId}
            setOpenMenuId={setOpenMenuId}
            onChange={(code) => {
              setOpenMenuId(null);
              onSelectDesignation(code);
            }}
          />

          <AnimatePresence initial={false}>
            {hasDesignation && !isPm && (
              <motion.div
                key="state-scope-field"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-visible"
              >
                <SearchableStateCombobox
                  value={selectedState}
                  states={states}
                  disabled={isBusy}
                  openMenuId={openMenuId}
                  setOpenMenuId={setOpenMenuId}
                  onChange={onSelectState}
                />
              </motion.div>
            )}
          </AnimatePresence>

          <AuthorizedEditorDropdown
            editors={editors}
            loading={editorsLoading}
            error={editorsError}
            value={selectedSelectorToken}
            disabled={isBusy}
            openMenuId={openMenuId}
            setOpenMenuId={setOpenMenuId}
            onChange={onSelectEditor}
          />

          {/* Send 6-Digit OTP / Resend Cooldown + Request Access */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <button
              type="button"
              disabled={!canSendOtp}
              onClick={onSendOtp}
              className="flex-1 h-6 px-2 rounded-[3px] border border-[#6b5e42] bg-[#2a2417] text-[#f0b95b] text-[9.5px] font-semibold uppercase tracking-[0.06em] inline-flex items-center justify-center gap-1 hover:bg-[#38301e] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              <Mail className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
              {otpSending
                ? "Sending..."
                : otpResendSec > 0
                ? `Resend (${otpResendSec}s)`
                : "Send 6-Digit OTP"}
            </button>

            <button
              type="button"
              onClick={onOpenSignup}
              className="h-6 px-1.5 text-[9px] uppercase tracking-[0.06em] text-[#b8ab87] underline underline-offset-2 hover:text-[#f0b95b] whitespace-nowrap cursor-pointer"
            >
              Request Access
            </button>
          </div>
        </div>

        {/* Bottom Status + 6 Amber LED OTP Indicators */}
        <div className="relative z-10 flex flex-col items-center justify-end gap-1 pt-1">
          {statusLine && (
            <span
              role="status"
              aria-live="polite"
              className={`text-[9.5px] font-semibold text-center leading-tight line-clamp-1 ${
                errorMessage ? "text-rose-300" : editorsError ? "text-amber-200" : "text-[#d8cba6]"
              }`}
            >
              {statusLine}
            </span>
          )}
          <div
            aria-label={`Verification code ${passcode.length} of ${expectedLength} digits`}
            className="flex items-center justify-center gap-2.5 h-3"
          >
            {Array.from({ length: expectedLength }).map((_, idx) => {
              const filled = idx < passcode.length;
              return filled ? (
                <span
                  key={idx}
                  aria-hidden="true"
                  className={`w-2.5 h-2.5 rounded-full transition-all ${ledDotColor}`}
                />
              ) : (
                <span
                  key={idx}
                  aria-hidden="true"
                  className="w-3 h-[2px] rounded-full bg-[#4b4535]"
                />
              );
            })}
          </div>
        </div>
      </div>

      {/* Mid-Bar Steel Divider Flange */}
      <div aria-hidden="true" className={styles.midDivider}>
        <span className={`relative ${styles.screw}`} />
        <span className={styles.midDividerRail} />
        <span className={`relative ${styles.screw}`} />
      </div>

      {/* BOTTOM: Deep Recessed Gunmetal 3×4 Keypad Bay */}
      <div className={`relative z-10 flex-1 grid grid-cols-3 gap-2 ${styles.keypadBay}`}>
        {rows.flat().map((digit) => {
          const isDown = pressedKey === digit;
          return (
            <div key={digit} className={styles.keyWell}>
              <motion.button
                type="button"
                disabled={isBusy}
                aria-label={`Digit ${digit}`}
                onPointerDown={() => appendDigit(digit)}
                animate={{ y: isDown ? 2.5 : 0 }}
                transition={KEY_SPRING}
                whileTap={{ y: 2.5 }}
                className={`w-full h-full min-h-[38px] rounded-[6px] text-[20px] sm:text-[22px] font-medium tracking-tight tabular-nums cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f5be62] ${
                  styles.keySteel
                } ${styles.keyEngraved} ${isDown ? styles.keyPressed : ""}`}
              >
                {digit}
              </motion.button>
            </div>
          );
        })}

        <div className={styles.keyWell}>
          <motion.button
            type="button"
            disabled={isBusy || passcode.length === 0}
            aria-label="Clear or backspace (hold to clear all)"
            onPointerDown={() => {
              handleBackspace(false);
              if (backspaceTimerRef.current) clearTimeout(backspaceTimerRef.current);
              backspaceTimerRef.current = setTimeout(() => handleBackspace(true), 600);
            }}
            onPointerUp={() => {
              if (backspaceTimerRef.current) clearTimeout(backspaceTimerRef.current);
            }}
            onPointerLeave={() => {
              if (backspaceTimerRef.current) clearTimeout(backspaceTimerRef.current);
            }}
            animate={{ y: pressedKey === "BACK" ? 2.5 : 0 }}
            transition={KEY_SPRING}
            whileTap={{ y: 2.5 }}
            className={`w-full h-full min-h-[38px] rounded-[6px] flex items-center justify-center cursor-pointer disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-rose-400 ${
              styles.keyRustClear
            } ${passcode.length > 0 ? styles.keyClearActive : ""} ${
              pressedKey === "BACK" ? styles.keyPressed : ""
            }`}
          >
            <X className={`relative z-10 w-5 h-5 stroke-[2.25] ${styles.keyIconGlowRed}`} aria-hidden="true" />
          </motion.button>
        </div>

        <div className={styles.keyWell}>
          <motion.button
            type="button"
            disabled={isBusy}
            aria-label="Digit 0"
            onPointerDown={() => appendDigit("0")}
            animate={{ y: pressedKey === "0" ? 2.5 : 0 }}
            transition={KEY_SPRING}
            whileTap={{ y: 2.5 }}
            className={`w-full h-full min-h-[38px] rounded-[6px] text-[20px] sm:text-[22px] font-medium tracking-tight tabular-nums cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f5be62] ${
              styles.keySteel
            } ${styles.keyEngraved} ${pressedKey === "0" ? styles.keyPressed : ""}`}
          >
            0
          </motion.button>
        </div>

        <div className={styles.keyWell}>
          <motion.button
            ref={enterBtnRef}
            type="button"
            disabled={!canSubmit}
            aria-label="Verify OTP and unlock gate"
            onPointerDown={handleEnter}
            animate={{ y: pressedKey === "ENTER" ? 2.5 : 0 }}
            transition={KEY_SPRING}
            whileTap={{ y: 2.5 }}
            className={`w-full h-full min-h-[38px] rounded-[6px] flex items-center justify-center cursor-pointer disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f5be62] ${
              styles.keyBronzeEnter
            } ${canSubmit ? styles.keyEnterReady : ""} ${
              pressedKey === "ENTER" ? styles.keyPressed : ""
            }`}
          >
            <CornerDownLeft className={`relative z-10 w-5 h-5 stroke-[2.25] ${styles.keyIconGlowAmber}`} aria-hidden="true" />
          </motion.button>
        </div>
      </div>
    </motion.div>
  );
}
