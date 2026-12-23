"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { ChevronDown, CornerDownLeft, X } from "lucide-react";
import type {
  DesignationOption,
  PublicStateLockOption,
} from "@/lib/accessCodesService";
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
  selectedDesignation: string;
  passcode: string;
  errorMessage: string | null;
  remainingAttempts: number | null;
  retryAfterSeconds: number;
  onSelectState: (code: string) => void;
  onSelectDesignation: (code: string) => void;
  onChangePasscode: (value: string) => void;
  onSubmit: () => void;
}

const KEY_SPRING = {
  type: "spring" as const,
  stiffness: 680,
  damping: 30,
  mass: 0.48,
};

interface LcdOption {
  value: string;
  label: string;
}

function IndustrialDropdown({
  id,
  label,
  value,
  options,
  disabled,
  openMenuId,
  setOpenMenuId,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options: LcdOption[];
  disabled: boolean;
  openMenuId: string | null;
  setOpenMenuId: (next: string | null) => void;
  onChange: (value: string) => void;
}) {
  const isOpen = openMenuId === id;
  const wrapRef = useRef<HTMLDivElement>(null);
  const [focusedIdx, setFocusedIdx] = useState(0);

  const selectedOption = options.find((o) => o.value === value) || options[0];

  useEffect(() => {
    if (!isOpen) return;
    const currentIdx = options.findIndex((o) => o.value === value);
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
      if (!isOpen) {
        setOpenMenuId(id);
      } else {
        setFocusedIdx((i) => (i + 1) % options.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!isOpen) {
        setOpenMenuId(id);
      } else {
        setFocusedIdx((i) => (i - 1 + options.length) % options.length);
      }
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (!isOpen) {
        setOpenMenuId(id);
      } else {
        const picked = options[focusedIdx];
        if (picked) onChange(picked.value);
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
      <div className="text-[8.5px] font-bold uppercase tracking-[0.14em] text-[#a69a82] mb-0.5 leading-none">
        {label}
      </div>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={label}
        onClick={() => setOpenMenuId(isOpen ? null : id)}
        onKeyDown={handleKeyDown}
        className={`w-full h-7 px-2 rounded-[2px] flex items-center justify-between gap-1.5 text-left text-[10.5px] font-semibold text-[#e2d2a6] cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#d4a54a] ${styles.lcdFieldTrigger}`}
      >
        <span className="truncate">{selectedOption?.label || "Select…"}</span>
        <ChevronDown
          className={`w-3 h-3 text-[#b8a782] shrink-0 transition-transform ${
            isOpen ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {isOpen && (
        <ul
          role="listbox"
          aria-label={label}
          className={`absolute left-0 right-0 top-full mt-1 z-50 max-h-40 overflow-y-auto rounded-[2px] py-0.5 ${styles.lcdListbox}`}
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isFocused = idx === focusedIdx;
            return (
              <li
                key={opt.value || "__default"}
                role="option"
                aria-selected={isSelected}
              >
                <button
                  type="button"
                  onMouseEnter={() => setFocusedIdx(idx)}
                  onClick={() => {
                    onChange(opt.value);
                    setOpenMenuId(null);
                  }}
                  className={`w-full text-left px-2 py-1.5 text-[10.5px] font-medium cursor-pointer transition-colors ${
                    isSelected
                      ? "bg-[#3d3120] text-[#f5e1a4] font-semibold"
                      : isFocused
                      ? "bg-[#24211b] text-[#e2d2a6]"
                      : "text-[#cfc3a4] hover:bg-[#24211b]"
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

function sanitizePaste(raw: string, stateCode: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, "");
  const prefix = `HHXR-${stateCode.toUpperCase()}-`;
  if (stateCode && cleaned.startsWith(prefix)) {
    return cleaned.slice(prefix.length);
  }
  return cleaned;
}

export function DiegeticLockTerminal({
  phase,
  states,
  designations,
  selectedState,
  selectedDesignation,
  passcode,
  errorMessage,
  remainingAttempts,
  retryAfterSeconds,
  onSelectState,
  onSelectDesignation,
  onChangePasscode,
  onSubmit,
}: DiegeticLockTerminalProps) {
  const [pressedKey, setPressedKey] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const backspaceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isLockedOut = retryAfterSeconds > 0;
  const isBusy =
    phase === "VERIFYING" ||
    phase === "UNLOCKING_GATE" ||
    phase === "NAVIGATING" ||
    isLockedOut;

  const activeStateObj = states.find((s) => s.stateCode === selectedState);
  const slotCount = Math.min(6, Math.max(4, activeStateObj?.expectedLength || 6));

  const triggerKeyVisual = useCallback((keyId: string) => {
    setPressedKey(keyId);
    setTimeout(() => {
      setPressedKey((prev) => (prev === keyId ? null : prev));
    }, 110);
  }, []);

  const appendChar = useCallback(
    (ch: string, keyIndex: number) => {
      if (isBusy || passcode.length >= 24) return;
      playKeyClick(keyIndex);
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(10);
      }
      triggerKeyVisual(ch);
      onChangePasscode(passcode + ch.toUpperCase());
    },
    [isBusy, onChangePasscode, passcode, triggerKeyVisual]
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
    if (isBusy || !selectedState || passcode.trim().length === 0) return;
    playKeyClick(15);
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(14);
    }
    triggerKeyVisual("ENTER");
    onSubmit();
  }, [isBusy, onSubmit, passcode, selectedState, triggerKeyVisual]);

  // Physical keyboard sync + clipboard paste (skipped when dropdown menu is open)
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

      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        appendChar(e.key, Number.parseInt(e.key, 10));
        return;
      }

      if (/^[a-zA-Z-]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        appendChar(e.key.toUpperCase(), e.key.charCodeAt(0));
      }
    };

    const onPaste = (e: ClipboardEvent) => {
      if (isBusy) return;
      const text = e.clipboardData?.getData("text") || "";
      if (!text) return;
      const sanitized = sanitizePaste(text, selectedState);
      if (sanitized) {
        e.preventDefault();
        playKeyClick(3);
        onChangePasscode(sanitized.slice(0, 24));
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("paste", onPaste);
    };
  }, [
    appendChar,
    handleBackspace,
    handleEnter,
    isBusy,
    onChangePasscode,
    openMenuId,
    phase,
    selectedState,
  ]);

  const designationOptions: LcdOption[] = [
    { value: "", label: "Default for State" },
    ...designations.map((d) => ({ value: d.code, label: d.label })),
  ];

  const stateOptions: LcdOption[] = states.map((s) => ({
    value: s.stateCode,
    label: `${s.stateName} (${s.stateCode})`,
  }));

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
    return "bg-[#f3b64c] shadow-[0_0_7px_rgba(243,182,76,0.75)]";
  })();

  const lcdBorderTone = (() => {
    if (phase === "UNLOCKING_GATE" || phase === "NAVIGATING") {
      return "ring-1 ring-emerald-500/60";
    }
    if (phase === "DENIED_SHAKE" || isLockedOut) {
      return "ring-1 ring-rose-500/70";
    }
    if (phase === "VERIFYING") {
      return "ring-1 ring-sky-400/50";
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
      : phase === "VERIFYING"
      ? "Verifying access code."
      : "";

  const canSubmit = !isBusy && Boolean(selectedState) && passcode.trim().length > 0;
  const rows = [
    ["1", "2", "3"],
    ["4", "5", "6"],
    ["7", "8", "9"],
  ] as const;

  return (
    <motion.div
      data-testid="diegetic-lock-terminal"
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
      className={`relative w-full h-full max-w-[292px] sm:max-w-[300px] md:max-w-none rounded-[6px] p-2.5 sm:p-3 flex flex-col justify-between select-none ${styles.recessedPlate}`}
    >
      {/* Subtle Weathered Metal Grit Grain */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 rounded-[6px] ${styles.metalGrain}`}
      />

      {/* 4 Tiny Corner Rivets */}
      <span aria-hidden="true" className={`absolute top-1.5 left-1.5 ${styles.rivet}`} />
      <span aria-hidden="true" className={`absolute top-1.5 right-1.5 ${styles.rivet}`} />
      <span aria-hidden="true" className={`absolute bottom-1.5 left-1.5 ${styles.rivet}`} />
      <span aria-hidden="true" className={`absolute bottom-1.5 right-1.5 ${styles.rivet}`} />

      {/* Screen-reader live region (zero visual header clutter) */}
      <span className="sr-only" aria-live="polite">
        {screenReaderMessage}
      </span>

      {/* TOP: Recessed Anti-Glare Industrial LCD (DESIGNATION on top, STATE/SCOPE below, 6 PIN dots) */}
      <div className={`relative z-20 rounded-[3px] p-2 font-mono space-y-1.5 ${styles.lcdRecess} ${lcdBorderTone}`}>
        <IndustrialDropdown
          id="hhxr-gate-desig"
          label="Designation"
          value={selectedDesignation}
          options={designationOptions}
          disabled={isBusy}
          openMenuId={openMenuId}
          setOpenMenuId={setOpenMenuId}
          onChange={onSelectDesignation}
        />

        <IndustrialDropdown
          id="hhxr-gate-state"
          label="State / Scope"
          value={selectedState}
          options={stateOptions}
          disabled={isBusy}
          openMenuId={openMenuId}
          setOpenMenuId={setOpenMenuId}
          onChange={onSelectState}
        />

        {/* Compact PIN Indicator Dots / Dashes */}
        <div
          aria-label={`Access code length ${passcode.length}`}
          className="pt-1 pb-0.5 flex items-center justify-center gap-2"
        >
          {Array.from({ length: Math.max(slotCount, Math.min(8, passcode.length)) }).map(
            (_, idx) => {
              const filled = idx < passcode.length;
              return filled ? (
                <span
                  key={idx}
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full transition-all ${ledDotColor}`}
                />
              ) : (
                <span
                  key={idx}
                  aria-hidden="true"
                  className="w-2.5 h-[2px] rounded-full bg-[#5e5442]/75"
                />
              );
            }
          )}
        </div>
      </div>

      {/* BOTTOM: Rugged Stamped-Steel 3×4 Security Door-Lock Keypad */}
      <div className="relative z-10 mt-2 grid grid-cols-3 gap-1.5 flex-1">
        {rows.flat().map((digit) => {
          const isDown = pressedKey === digit;
          return (
            <div key={digit} className={styles.keyCavity}>
              <motion.button
                type="button"
                disabled={isBusy}
                aria-label={`Digit ${digit}`}
                onPointerDown={() => appendChar(digit, Number.parseInt(digit, 10))}
                animate={{ y: isDown ? 2 : 0 }}
                transition={KEY_SPRING}
                whileTap={{ y: 2 }}
                className={`w-full h-full min-h-[38px] rounded-[3px] text-[17px] font-bold tabular-nums cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f3b64c] ${
                  styles.keySteel
                } ${isDown ? styles.keyPressed : ""}`}
              >
                {digit}
              </motion.button>
            </div>
          );
        })}

        {/* Row 4: Rust-Crimson Clear/Backspace (×) | 0 | Tarnished-Bronze Enter (↵) */}
        <div className={styles.keyCavity}>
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
            animate={{ y: pressedKey === "BACK" ? 2 : 0 }}
            transition={KEY_SPRING}
            whileTap={{ y: 2 }}
            className={`w-full h-full min-h-[38px] rounded-[3px] flex items-center justify-center cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-rose-400 ${
              styles.keyRustClear
            } ${pressedKey === "BACK" ? styles.keyPressed : ""}`}
          >
            <X className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
          </motion.button>
        </div>

        <div className={styles.keyCavity}>
          <motion.button
            type="button"
            disabled={isBusy}
            aria-label="Digit 0"
            onPointerDown={() => appendChar("0", 0)}
            animate={{ y: pressedKey === "0" ? 2 : 0 }}
            transition={KEY_SPRING}
            whileTap={{ y: 2 }}
            className={`w-full h-full min-h-[38px] rounded-[3px] text-[17px] font-bold tabular-nums cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f3b64c] ${
              styles.keySteel
            } ${pressedKey === "0" ? styles.keyPressed : ""}`}
          >
            0
          </motion.button>
        </div>

        <div className={styles.keyCavity}>
          <motion.button
            type="button"
            disabled={!canSubmit}
            aria-label="Unlock gate"
            onPointerDown={handleEnter}
            animate={{ y: pressedKey === "ENTER" ? 2 : 0 }}
            transition={KEY_SPRING}
            whileTap={{ y: 2 }}
            className={`w-full h-full min-h-[38px] rounded-[3px] flex items-center justify-center cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-300 ${
              styles.keyBronzeEnter
            } ${pressedKey === "ENTER" ? styles.keyPressed : ""}`}
          >
            <CornerDownLeft className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
          </motion.button>
        </div>
      </div>
    </motion.div>
  );
}
