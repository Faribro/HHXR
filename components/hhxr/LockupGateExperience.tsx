"use client";

import React, { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MotionConfig, motion, useReducedMotion } from "framer-motion";
import { RotateCcw, SkipForward, Volume2, VolumeX } from "lucide-react";
import type {
  AllowedDesignationCode,
  DesignationOption,
  PublicLockOptionsPayload,
  PublicStateLockOption,
} from "@/lib/accessCodesService";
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
  { code: "PM", label: "Project Manager (PM)", defaultScope: "PM_CONSOLIDATED" },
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

  // Sync mute preference, preload gate audio, and respect reduced-motion / seen intro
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

  // Fetch safe public lock options from server (zero secrets/hashes)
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
        // Keep graceful fallback options in UI
      });
    return () => {
      active = false;
    };
  }, []);

  // Watchdog timer: ensure gate always settles cleanly even if video stalls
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

  // Settle timer (ZOOM_SETTLING -> LOCK_READY)
  useEffect(() => {
    if (state.phase !== "ZOOM_SETTLING") return;
    const t = setTimeout(() => dispatch({ type: "SETTLE_DONE" }), 550);
    return () => clearTimeout(t);
  }, [state.phase]);

  // Denied shake clear timer
  useEffect(() => {
    if (state.phase !== "DENIED_SHAKE") return;
    const t = setTimeout(() => {
      setPasscode("");
      dispatch({ type: "SHAKE_DONE" });
    }, 450);
    return () => clearTimeout(t);
  }, [state.phase]);

  // Cooldown countdown tick for 429 rate limits
  useEffect(() => {
    if (state.retryAfterSeconds <= 0) return;
    const t = setInterval(() => dispatch({ type: "COOLDOWN_TICK" }), 1000);
    return () => clearInterval(t);
  }, [state.retryAfterSeconds]);

  // Unlock gate slide -> navigate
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

  const handleSubmit = useCallback(async () => {
    const isPm = isPmDesignation(selectedDesignation);
    const submitStateCode = isPm ? "ALL" : selectedState;
    if (!submitStateCode || (!isPm && submitStateCode === "ALL") || !passcode.trim()) {
      return;
    }

    dispatch({ type: "SUBMIT" });

    try {
      const res = await fetch("/api/auth/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stateCode: submitStateCode,
          designationCode: selectedDesignation,
          passcode: passcode.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok && data?.ok && data?.redirectUrl) {
        playGateUnlock();
        dispatch({
          type: "UNLOCK_OK",
          redirectUrl: data.redirectUrl,
          roleLabel: data.roleLabel,
        });
        return;
      }

      playDeniedTone();
      dispatch({
        type: "UNLOCK_DENIED",
        message: data?.error || "Invalid access code.",
        remainingAttempts:
          typeof data?.remainingAttempts === "number"
            ? data.remainingAttempts
            : null,
        retryAfterSeconds:
          typeof data?.retryAfterSeconds === "number"
            ? data.retryAfterSeconds
            : 0,
      });
    } catch {
      playDeniedTone();
      dispatch({
        type: "UNLOCK_DENIED",
        message: "Connection error. Please retry.",
      });
    }
  }, [passcode, selectedDesignation, selectedState]);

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
        {/* Clean Swiss White Reveal Canvas Underneath the Sliding Iron Gate */}
        <div aria-hidden="true" className="absolute inset-0 bg-white z-0" />

        {/* Sliding Iron Gate Container (Slides Cleanly Left on Unlock) */}
        <motion.div
          animate={
            isGateSliding && !prefersReducedMotion
              ? { x: "-100%" }
              : { x: "0%" }
          }
          transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
          className="relative z-10 min-h-screen w-full bg-[#0A0C10] overflow-hidden flex items-center justify-center"
        >
          {/* Single Aspect-Locked 16:9 Cover Stage: pins video + still + keypad together */}
          <div
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 overflow-hidden"
            style={{
              width: "max(100vw, calc(100vh * 16 / 9))",
              height: "max(100vh, calc(100vw * 9 / 16))",
            }}
          >
            {/* Layer 1: Zoomed Final Lock Plate Still (always crisp underneath) */}
            <img
              src="/media/lockup-lock-still.webp"
              alt=""
              aria-hidden="true"
              className="absolute inset-0 w-full h-full object-cover select-none pointer-events-none"
            />

            {/* Layer 2: 7.2s Lockup Video Intro (or Ken Burns Fallback) */}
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

            {/* Desktop Embedded Keypad: Seated Cleanly Between the 4 Corner Hex Bolts */}
            {showTerminal && (
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
                className="hidden md:block absolute z-20"
                style={{
                  left: "49.5%",
                  top: "30.5%",
                  width: "28.5%",
                  height: "60.5%",
                }}
              >
                <DiegeticLockTerminal
                  phase={state.phase}
                  states={states}
                  designations={designations}
                  selectedState={selectedState}
                  selectedDesignation={selectedDesignation}
                  passcode={passcode}
                  errorMessage={state.errorMessage}
                  remainingAttempts={state.remainingAttempts}
                  retryAfterSeconds={state.retryAfterSeconds}
                  onSelectState={(code) => {
                    setSelectedState(code);
                    setPasscode("");
                  }}
                  onSelectDesignation={handleSelectDesignation}
                  onChangePasscode={setPasscode}
                  onSubmit={handleSubmit}
                />
              </motion.div>
            )}
          </div>

          {/* Subtle Atmospheric Vignette */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-black/20 pointer-events-none"
          />

          {/* Vertical Iron Bar Accent Overlay During Unlock Slide */}
          {isGateSliding && (
            <div
              aria-hidden="true"
              className={`absolute inset-0 opacity-60 pointer-events-none ${styles.ironGatePattern}`}
            />
          )}

          {/* Discreet Corner Utility Controls (Audio Mute + Skip/Replay Intro) */}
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

          {/* Mobile Centered Fallback (< md) */}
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
                passcode={passcode}
                errorMessage={state.errorMessage}
                remainingAttempts={state.remainingAttempts}
                retryAfterSeconds={state.retryAfterSeconds}
                onSelectState={(code) => {
                  setSelectedState(code);
                  setPasscode("");
                }}
                onSelectDesignation={handleSelectDesignation}
                onChangePasscode={setPasscode}
                onSubmit={handleSubmit}
              />
            </motion.div>
          )}
        </motion.div>
      </div>
    </MotionConfig>
  );
}
