"use client";

import React, { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MotionConfig, motion, useReducedMotion } from "framer-motion";
import { CheckCircle2, RotateCcw, SkipForward, Volume2, VolumeX, X } from "lucide-react";
import type {
  AllowedDesignationCode,
  DesignationOption,
  PublicLockOptionsPayload,
  PublicStateLockOption,
} from "@/lib/accessCodesService";
import type { EditorDropdownOption, EditorsResponse, OtpSendResponse, OtpVerifyResponse, SignupResponse } from "@/lib/auth/types";
import {
  DEFAULT_DESIGNATION_CODE,
  getWorkspaceStates,
  isPmDesignation,
} from "@/lib/lockTerminalModel";
import {
  createInitialLockGateState,
  lockGateReducer,
} from "@/lib/lockGateMachine";
import {
  isAudioMuted,
  playDeniedTone,
  playGateUnlock,
  preloadGateAudio,
  setAudioMuted,
} from "@/lib/lockAudioEngine";
import { DiegeticLockTerminal } from "./DiegeticLockTerminal";
import styles from "./DiegeticLockTerminal.module.css";

const INTRO_SEEN_KEY = "hhxr_intro_seen";

const FALLBACK_OPTIONS: PublicStateLockOption[] = [
  { stateCode: "GA", stateName: "Goa", accessScope: "STATE_WORKSPACE", inputMode: "numeric", expectedLength: 6 },
  { stateCode: "GJ", stateName: "Gujarat", accessScope: "STATE_WORKSPACE", inputMode: "numeric", expectedLength: 6 },
  { stateCode: "JK", stateName: "Jammu and Kashmir", accessScope: "STATE_WORKSPACE", inputMode: "numeric", expectedLength: 6 },
  { stateCode: "MP", stateName: "Madhya Pradesh", accessScope: "STATE_WORKSPACE", inputMode: "numeric", expectedLength: 6 },
  { stateCode: "MH", stateName: "Maharashtra", accessScope: "STATE_WORKSPACE", inputMode: "numeric", expectedLength: 6 },
  { stateCode: "MN", stateName: "Manipur", accessScope: "STATE_WORKSPACE", inputMode: "numeric", expectedLength: 6 },
  { stateCode: "MZ", stateName: "Mizoram", accessScope: "STATE_WORKSPACE", inputMode: "numeric", expectedLength: 6 },
  { stateCode: "UK", stateName: "Uttarakhand", accessScope: "STATE_WORKSPACE", inputMode: "numeric", expectedLength: 6 },
  { stateCode: "ALL", stateName: "All States (National PM)", accessScope: "PM_CONSOLIDATED", inputMode: "numeric", expectedLength: 6 },
];

const FALLBACK_DESIGNATIONS: DesignationOption[] = [
  { code: "PM", label: "Program Manager (PM)", defaultScope: "PM_CONSOLIDATED" },
  { code: "SPM", label: "State Programme Manager (SPM)", defaultScope: "STATE_WORKSPACE" },
  { code: "ME", label: "M&E Officer (ME)", defaultScope: "STATE_WORKSPACE" },
];

export function LockupGateExperience() {
  const router = useRouter();
  const prefersReducedMotion = Boolean(useReducedMotion());
  const videoRef = useRef<HTMLVideoElement>(null);

  const [state, dispatch] = useReducer(
    lockGateReducer,
    { skipIntro: false },
    createInitialLockGateState
  );

  const [states, setStates] = useState<PublicStateLockOption[]>(FALLBACK_OPTIONS);
  const [designations, setDesignations] = useState<DesignationOption[]>(FALLBACK_DESIGNATIONS);
  const [selectedDesignation, setSelectedDesignation] =
    useState<AllowedDesignationCode>(DEFAULT_DESIGNATION_CODE);
  const [selectedState, setSelectedState] = useState<string>("GA");
  const [passcode, setPasscode] = useState<string>("");
  const [muted, setMuted] = useState<boolean>(false);

  // Pass 36 Sheet-ACL OTP state
  const [editors, setEditors] = useState<EditorDropdownOption[]>([]);
  const [editorsLoading, setEditorsLoading] = useState<boolean>(false);
  const [editorsError, setEditorsError] = useState<string | null>(null);
  const [selectedSelectorToken, setSelectedSelectorToken] = useState<string>("");
  const [otpChallengeId, setOtpChallengeId] = useState<string | null>(null);
  const [otpSending, setOtpSending] = useState<boolean>(false);
  const [otpResendSec, setOtpResendSec] = useState<number>(0);

  // Request Access modal state
  const [signupOpen, setSignupOpen] = useState<boolean>(false);
  const [signupName, setSignupName] = useState<string>("");
  const [signupEmail, setSignupEmail] = useState<string>("");
  const [signupJustification, setSignupJustification] = useState<string>("");
  const [signupSubmitting, setSignupSubmitting] = useState<boolean>(false);
  const [signupError, setSignupError] = useState<string | null>(null);
  const [signupReceipt, setSignupReceipt] = useState<SignupResponse | null>(null);

  useEffect(() => {
    setMuted(isAudioMuted());
    preloadGateAudio();

    try {
      const seen = window.sessionStorage.getItem(INTRO_SEEN_KEY) === "1";
      if (prefersReducedMotion || seen) {
        dispatch({ type: "INIT_SKIP" });
      }
    } catch {
      if (prefersReducedMotion) dispatch({ type: "INIT_SKIP" });
    }
  }, [prefersReducedMotion]);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/lock-options", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: PublicLockOptionsPayload | null) => {
        if (!active || !data) return;
        if (Array.isArray(data.states) && data.states.length > 0) {
          setStates(data.states);
          const workspace = getWorkspaceStates(data.states);
          setSelectedState((prev) => {
            if (prev === "ALL") return "ALL";
            if (workspace.some((s) => s.stateCode === prev)) return prev;
            return workspace[0]?.stateCode || "";
          });
        }
        if (Array.isArray(data.designations) && data.designations.length > 0) {
          setDesignations(data.designations);
        }
      })
      .catch(() => {
        // Keep graceful fallback options
      });
    return () => {
      active = false;
    };
  }, []);

  // Load authorized editors from dual-sheet ACL resolver whenever role/state changes
  useEffect(() => {
    const isPm = isPmDesignation(selectedDesignation);
    if (!isPm && (!selectedState || selectedState === "ALL")) {
      setEditors([]);
      setSelectedSelectorToken("");
      return;
    }

    let active = true;
    setEditorsLoading(true);
    setEditorsError(null);
    setSelectedSelectorToken("");
    setOtpChallengeId(null);
    setPasscode("");

    const apiDesignation = selectedDesignation === "ME" ? "M&E" : selectedDesignation;
    fetch("/api/auth/editors", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        designation: apiDesignation,
        state: isPm ? null : selectedState,
      }),
    })
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as
          | EditorsResponse
          | { ok: false; message?: string }
          | null;
        if (!active) return;
        if (res.ok && json && json.ok) {
          setEditors(json.editors);
          const firstReconciled = json.editors.find((e) => e.reconciled);
          if (firstReconciled) {
            setSelectedSelectorToken(firstReconciled.selectorToken);
          }
        } else {
          setEditors([]);
          const errCode =
            json && "errorCode" in json && typeof json.errorCode === "string"
              ? json.errorCode
              : `HTTP_${res.status}`;
          const serverMsg =
            json && "message" in json && json.message
              ? json.message
              : "Unable to load authorized editors.";
          setEditorsError(`[${res.status} ${errCode}] ${serverMsg}`);
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        setEditors([]);
        const detail =
          err instanceof Error && err.name === "AbortError"
            ? "Request timed out while checking sheet ACLs."
            : "Connection failed while checking sheet ACLs.";
        setEditorsError(detail);
      })
      .finally(() => {
        if (active) setEditorsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedDesignation, selectedState]);

  // Resend OTP countdown tick
  useEffect(() => {
    if (otpResendSec <= 0) return;
    const t = setInterval(() => setOtpResendSec((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [otpResendSec]);

  useEffect(() => {
    if (state.phase !== "INTRO_PLAYING") return;

    const watchdog = setTimeout(() => {
      try {
        window.sessionStorage.setItem(INTRO_SEEN_KEY, "1");
      } catch {
        // ignore
      }
      dispatch({ type: "VIDEO_SETTLE" });
    }, 7600);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        try {
          window.sessionStorage.setItem(INTRO_SEEN_KEY, "1");
        } catch {
          // ignore
        }
        dispatch({ type: "SKIP_INTRO" });
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      clearTimeout(watchdog);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [state.phase]);

  useEffect(() => {
    if (state.phase !== "ZOOM_SETTLING") return;
    const t = setTimeout(() => dispatch({ type: "SETTLE_DONE" }), 550);
    return () => clearTimeout(t);
  }, [state.phase]);

  useEffect(() => {
    if (state.phase !== "DENIED_SHAKE") return;
    const t = setTimeout(() => {
      setPasscode("");
      dispatch({ type: "SHAKE_DONE" });
    }, 450);
    return () => clearTimeout(t);
  }, [state.phase]);

  useEffect(() => {
    if (state.retryAfterSeconds <= 0) return;
    const t = setInterval(() => dispatch({ type: "COOLDOWN_TICK" }), 1000);
    return () => clearInterval(t);
  }, [state.retryAfterSeconds]);

  useEffect(() => {
    if (state.phase !== "UNLOCKING_GATE" || !state.redirectUrl) return;
    const delay = prefersReducedMotion ? 260 : 920;
    const t = setTimeout(() => {
      dispatch({ type: "GATE_OPENED" });
      router.replace(state.redirectUrl!);
    }, delay);
    return () => clearTimeout(t);
  }, [prefersReducedMotion, router, state.phase, state.redirectUrl]);

  const handleSkipIntro = useCallback(() => {
    try {
      window.sessionStorage.setItem(INTRO_SEEN_KEY, "1");
    } catch {
      // ignore
    }
    dispatch({ type: "SKIP_INTRO" });
  }, []);

  const handleReplayIntro = useCallback(() => {
    dispatch({ type: "REPLAY_INTRO" });
    requestAnimationFrame(() => {
      const v = videoRef.current;
      if (v) {
        v.currentTime = 0;
        void v.play().catch(() => dispatch({ type: "VIDEO_ERROR" }));
      }
    });
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      setAudioMuted(next);
      return next;
    });
  }, []);

  const handleSelectDesignation = useCallback(
    (code: AllowedDesignationCode) => {
      setSelectedDesignation(code);
      setPasscode("");
      setOtpChallengeId(null);
      if (isPmDesignation(code)) {
        setSelectedState("ALL");
      } else {
        setSelectedState((prev) => {
          if (prev && prev !== "ALL") return prev;
          const workspace = getWorkspaceStates(states);
          return workspace[0]?.stateCode || "";
        });
      }
    },
    [states]
  );

  const handleSendOtp = useCallback(async (overrideToken?: string, isRetry = false) => {
    const tokenToUse = overrideToken || selectedSelectorToken;
    if (!tokenToUse || otpSending || otpResendSec > 0) return;
    setOtpSending(true);
    setEditorsError(null);
    setPasscode("");

    try {
      const res = await fetch("/api/auth/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ selectorToken: tokenToUse }),
      });
      const data = (await res.json().catch(() => ({}))) as
        | OtpSendResponse
        | { ok: false; errorCode?: string; message?: string; retryAfterSec?: number };

      if (res.ok && data.ok) {
        setOtpChallengeId(data.challengeId);
        setOtpResendSec(data.resendAfterSec || 45);
        return;
      }

      // Silently refresh editors once if the selectorToken expired
      if (
        !isRetry &&
        "errorCode" in data &&
        data.errorCode === "SELECTOR_EXPIRED"
      ) {
        const isPm = isPmDesignation(selectedDesignation);
        const apiDesignation = selectedDesignation === "ME" ? "M&E" : selectedDesignation;
        const refreshRes = await fetch("/api/auth/editors", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            designation: apiDesignation,
            state: isPm ? null : selectedState,
          }),
        });
        const refreshData = (await refreshRes.json().catch(() => null)) as EditorsResponse | null;
        if (refreshRes.ok && refreshData?.ok && refreshData.editors.length > 0) {
          setEditors(refreshData.editors);
          const fresh = refreshData.editors.find((e) => e.reconciled);
          if (fresh) {
            setSelectedSelectorToken(fresh.selectorToken);
            setOtpSending(false);
            return handleSendOtp(fresh.selectorToken, true);
          }
        }
      }

      setEditorsError(
        ("message" in data && data.message) || "Unable to send OTP right now."
      );
      if ("retryAfterSec" in data && typeof data.retryAfterSec === "number") {
        setOtpResendSec(data.retryAfterSec);
      }
    } catch {
      setEditorsError("Network error while sending OTP.");
    } finally {
      setOtpSending(false);
    }
  }, [otpResendSec, otpSending, selectedDesignation, selectedSelectorToken, selectedState]);

  const handleSubmit = useCallback(async () => {
    if (!otpChallengeId || passcode.length !== 6) return;

    dispatch({ type: "SUBMIT" });

    try {
      const res = await fetch("/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challengeId: otpChallengeId,
          otp: passcode.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as
        | OtpVerifyResponse
        | { ok: false; errorCode?: string; message?: string; retryAfterSec?: number };

      if (res.ok && data.ok && data.redirectTo) {
        playGateUnlock();
        dispatch({
          type: "UNLOCK_OK",
          redirectUrl: data.redirectTo,
          roleLabel: data.session.designation,
        });
        return;
      }

      playDeniedTone();
      dispatch({
        type: "UNLOCK_DENIED",
        message:
          ("message" in data && data.message) || "Invalid or expired OTP.",
        remainingAttempts: null,
        retryAfterSeconds:
          "retryAfterSec" in data && typeof data.retryAfterSec === "number"
            ? data.retryAfterSec
            : 0,
      });
    } catch {
      playDeniedTone();
      dispatch({
        type: "UNLOCK_DENIED",
        message: "Connection error. Please retry.",
      });
    }
  }, [otpChallengeId, passcode]);

  const handleSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSignupSubmitting(true);
    setSignupError(null);
    setSignupReceipt(null);

    const apiDesignation = selectedDesignation === "ME" ? "M&E" : selectedDesignation;
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: signupName.trim(),
          email: signupEmail.trim(),
          designation: apiDesignation,
          state: isPmDesignation(selectedDesignation) ? null : selectedState,
          justification: signupJustification.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as
        | SignupResponse
        | { ok: false; message?: string };
      if (res.ok && data.ok) {
        setSignupReceipt(data);
        setSignupName("");
        setSignupEmail("");
        setSignupJustification("");
      } else {
        setSignupError(
          ("message" in data && data.message) || "Unable to submit request."
        );
      }
    } catch {
      setSignupError("Network error while submitting request.");
    } finally {
      setSignupSubmitting(false);
    }
  };

  const showTerminal =
    state.phase === "ZOOM_SETTLING" ||
    state.phase === "LOCK_READY" ||
    state.phase === "VERIFYING" ||
    state.phase === "DENIED_SHAKE" ||
    state.phase === "UNLOCKING_GATE";

  const isGateSliding =
    state.phase === "UNLOCKING_GATE" || state.phase === "NAVIGATING";

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative min-h-screen w-full overflow-hidden bg-white">
        <div aria-hidden="true" className="absolute inset-0 bg-white z-0" />

        <motion.div
          animate={
            isGateSliding && !prefersReducedMotion
              ? { x: "-100%" }
              : { x: "0%" }
          }
          transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
          className="relative z-10 min-h-screen w-full bg-[#0A0C10] overflow-hidden flex items-center justify-center"
        >
          <div
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 overflow-hidden"
            style={{
              width: "max(100vw, calc(100vh * 16 / 9))",
              height: "max(100vh, calc(100vw * 9 / 16))",
            }}
          >
            <img
              src="/media/lockup-lock-still.webp"
              alt=""
              aria-hidden="true"
              className="absolute inset-0 w-full h-full object-cover select-none pointer-events-none"
            />

            {state.phase === "INTRO_PLAYING" && !state.useFallbackZoom && (
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                preload="auto"
                poster="/media/lockup-poster.webp"
                onEnded={() => {
                  try {
                    window.sessionStorage.setItem(INTRO_SEEN_KEY, "1");
                  } catch {
                    // ignore
                  }
                  dispatch({ type: "VIDEO_SETTLE" });
                }}
                onError={() => dispatch({ type: "VIDEO_ERROR" })}
                className="absolute inset-0 w-full h-full object-cover pointer-events-none"
              >
                <source src="/media/lockup-intro.webm" type="video/webm" />
                <source src="/media/lockup-intro.mp4" type="video/mp4" />
              </video>
            )}

            {state.phase === "INTRO_PLAYING" && state.useFallbackZoom && (
              <img
                src="/media/lockup-poster.webp"
                alt=""
                aria-hidden="true"
                className={`absolute inset-0 w-full h-full object-cover pointer-events-none ${styles.kenBurnsFallback}`}
              />
            )}

            {/* Desktop Embedded Keypad seated inside the 4 corner hex bolts */}
            {showTerminal && (
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
                className="hidden md:block absolute z-20"
                style={{
                  left: "49.5%",
                  top: "27.5%",
                  width: "28.5%",
                  height: "65%",
                }}
              >
                <DiegeticLockTerminal
                  phase={state.phase}
                  states={states}
                  designations={designations}
                  selectedState={selectedState}
                  selectedDesignation={selectedDesignation}
                  editors={editors}
                  editorsLoading={editorsLoading}
                  editorsError={editorsError}
                  selectedSelectorToken={selectedSelectorToken}
                  otpChallengeId={otpChallengeId}
                  otpSending={otpSending}
                  otpResendSec={otpResendSec}
                  passcode={passcode}
                  errorMessage={state.errorMessage}
                  remainingAttempts={state.remainingAttempts}
                  retryAfterSeconds={state.retryAfterSeconds}
                  onSelectState={(code) => {
                    setSelectedState(code);
                    setPasscode("");
                  }}
                  onSelectDesignation={handleSelectDesignation}
                  onSelectEditor={(tok) => {
                    setSelectedSelectorToken(tok);
                    setOtpChallengeId(null);
                    setPasscode("");
                  }}
                  onSendOtp={() => void handleSendOtp()}
                  onOpenSignup={() => {
                    setSignupReceipt(null);
                    setSignupError(null);
                    setSignupOpen(true);
                  }}
                  onChangePasscode={setPasscode}
                  onSubmit={handleSubmit}
                />
              </motion.div>
            )}
          </div>

          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-black/20 pointer-events-none"
          />

          {isGateSliding && (
            <div
              aria-hidden="true"
              className={`absolute inset-0 opacity-60 pointer-events-none ${styles.ironGatePattern}`}
            />
          )}

          <div className="fixed top-4 right-4 z-30 flex items-center gap-2">
            {state.phase === "INTRO_PLAYING" ? (
              <button
                type="button"
                onClick={handleSkipIntro}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[2px] bg-[#0B1220]/85 border border-white/25 text-white text-[11px] font-bold uppercase tracking-[0.08em] hover:bg-[#0B1220] transition-colors cursor-pointer"
              >
                <span>Skip Intro</span>
                <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleReplayIntro}
                aria-label="Replay intro video"
                title="Replay intro"
                className="inline-flex items-center justify-center w-9 h-9 rounded-[2px] bg-[#0B1220]/80 border border-white/20 text-slate-200 hover:text-white hover:bg-[#0B1220] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? "Unmute sound effects" : "Mute sound effects"}
              title={muted ? "Unmute" : "Mute"}
              className="inline-flex items-center justify-center w-9 h-9 rounded-[2px] bg-[#0B1220]/80 border border-white/20 text-slate-200 hover:text-white hover:bg-[#0B1220] transition-colors cursor-pointer"
            >
              {muted ? (
                <VolumeX className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Volume2 className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>

          {showTerminal && (
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
              className="md:hidden relative z-20 flex items-center justify-center w-full px-4 py-8"
            >
              <DiegeticLockTerminal
                phase={state.phase}
                states={states}
                designations={designations}
                selectedState={selectedState}
                selectedDesignation={selectedDesignation}
                editors={editors}
                editorsLoading={editorsLoading}
                editorsError={editorsError}
                selectedSelectorToken={selectedSelectorToken}
                otpChallengeId={otpChallengeId}
                otpSending={otpSending}
                otpResendSec={otpResendSec}
                passcode={passcode}
                errorMessage={state.errorMessage}
                remainingAttempts={state.remainingAttempts}
                retryAfterSeconds={state.retryAfterSeconds}
                onSelectState={(code) => {
                  setSelectedState(code);
                  setPasscode("");
                }}
                onSelectDesignation={handleSelectDesignation}
                onSelectEditor={(tok) => {
                  setSelectedSelectorToken(tok);
                  setOtpChallengeId(null);
                  setPasscode("");
                }}
                onSendOtp={() => void handleSendOtp()}
                onOpenSignup={() => {
                  setSignupReceipt(null);
                  setSignupError(null);
                  setSignupOpen(true);
                }}
                onChangePasscode={setPasscode}
                onSubmit={handleSubmit}
              />
            </motion.div>
          )}
        </motion.div>

        {/* Request Editor Access Modal (Pending-Approval Only — Never Auto-Grants ACL) */}
        {signupOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Request Editor Access"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4"
          >
            <div className="w-full max-w-md rounded-[8px] border border-[#4a4230] bg-[#161812] p-5 text-[#e5d7ae] shadow-2xl font-mono">
              <div className="flex items-center justify-between pb-3 border-b border-[#2e291e]">
                <h2 className="text-xs font-bold uppercase tracking-[0.12em] text-[#f0b95b]">
                  Request Editor Access
                </h2>
                <button
                  type="button"
                  onClick={() => setSignupOpen(false)}
                  aria-label="Close request access modal"
                  className="text-[#9b9074] hover:text-[#f0b95b] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {signupReceipt ? (
                <div className="py-5 space-y-3 text-center">
                  <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
                  <div className="text-xs font-bold uppercase tracking-[0.1em] text-emerald-300">
                    {signupReceipt.status.replace("_", " ")}
                  </div>
                  <p className="text-[11px] text-[#cfc3a0] leading-relaxed">
                    {signupReceipt.message}
                  </p>
                  <div className="text-[10px] text-[#9b9074]">
                    Ref: {signupReceipt.requestId}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSignupOpen(false)}
                    className="mt-2 h-8 px-4 rounded-[3px] border border-[#6b5e42] bg-[#2a2417] text-[#f0b95b] text-[11px] font-semibold uppercase tracking-[0.08em] cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSignupSubmit} className="mt-4 space-y-3">
                  <div>
                    <label className="block text-[10px] uppercase tracking-[0.1em] text-[#9b9074] mb-1">
                      Full Name
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={signupName}
                      onChange={(e) => setSignupName(e.target.value)}
                      placeholder="Enter your full name"
                      className={`w-full h-8 px-2.5 rounded-[3px] text-xs ${styles.lcdSearchInput}`}
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] uppercase tracking-[0.1em] text-[#9b9074] mb-1">
                      Official Google Email
                    </label>
                    <input
                      type="email"
                      required
                      value={signupEmail}
                      onChange={(e) => setSignupEmail(e.target.value)}
                      placeholder="name@allianceindia.org"
                      className={`w-full h-8 px-2.5 rounded-[3px] text-xs ${styles.lcdSearchInput}`}
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] uppercase tracking-[0.1em] text-[#9b9074] mb-1">
                      Justification (Optional)
                    </label>
                    <textarea
                      rows={2}
                      maxLength={500}
                      value={signupJustification}
                      onChange={(e) => setSignupJustification(e.target.value)}
                      placeholder="Role & state sheet access reason"
                      className={`w-full p-2 rounded-[3px] text-xs ${styles.lcdSearchInput}`}
                    />
                  </div>

                  {signupError && (
                    <div className="text-[11px] text-rose-400">{signupError}</div>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setSignupOpen(false)}
                      className="h-8 px-3 rounded-[3px] border border-[#3e3829] text-[10.5px] text-[#b8ab87] hover:text-[#e5d7ae] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={signupSubmitting}
                      className="h-8 px-4 rounded-[3px] border border-[#6b5e42] bg-[#2a2417] text-[#f0b95b] text-[10.5px] font-bold uppercase tracking-[0.08em] hover:bg-[#38301e] disabled:opacity-50 cursor-pointer"
                    >
                      {signupSubmitting ? "Submitting..." : "Submit Request"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    </MotionConfig>
  );
}
