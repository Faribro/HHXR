"use client";

import React, { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MotionConfig, motion, useReducedMotion } from "framer-motion";
import type {
  AllowedDesignationCode,
  DesignationOption,
  PublicLockOptionsPayload,
  PublicStateLockOption,
} from "@/lib/accessCodesService";
import type { EditorDropdownOption, EditorsResponse, OtpSendResponse, OtpVerifyResponse } from "@/lib/auth/types";
import {
  getWorkspaceStates,
  isPmDesignation,
} from "@/lib/lockTerminalModel";
import {
  createInitialLockGateState,
  deriveGatePhase,
  GATE_HOLD_TIME_SEC,
  GATE_HOLD_WATCHDOG_MS,
  GATE_UNLOCK_FALLBACK_MS,
  INTRO_HOLD_TIME_SEC,
  lockGateReducer,
  resolvePlaybackPhaseAction,
} from "@/lib/lockGateMachine";
import {
  playDeniedTone,
  playGateUnlock,
  preloadGateAudio,
  stopShadowCoughCue,
  unlockAudioContext,
} from "@/lib/lockAudioEngine";
import { GATE_HANDOFF_STORAGE_KEY } from "@/lib/gateHandoff";
import {
  computeKeypadAnchorTransform,
  computeObjectCoverRect,
  formatKeypadAnchorCssTransform,
  KEYPAD_BASE_HEIGHT,
  KEYPAD_BASE_WIDTH,
  LOCK_INTRO_NATIVE_HEIGHT,
  LOCK_INTRO_NATIVE_WIDTH,
  sampleRawLockPlate,
  type CoverRect,
  type KeypadAnchorTransform,
} from "@/lib/lockPlateTrack";
import { DiegeticLockTerminal } from "./DiegeticLockTerminal";
import { RequestAccessModal } from "./RequestAccessModal";
import styles from "./DiegeticLockTerminal.module.css";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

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
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const unlockVideoRef = useRef<HTMLVideoElement>(null);
  const keypadAnchorRef = useRef<HTMLDivElement>(null);
  const debugCoverRef = useRef<HTMLDivElement>(null);
  const debugPlateRef = useRef<HTMLDivElement>(null);
  const debugAnchorRef = useRef<HTMLDivElement>(null);
  const debugHudRef = useRef<HTMLDivElement>(null);
  const isClampingHoldRef = useRef<boolean>(false);
  const coverRectRef = useRef<CoverRect>(
    computeObjectCoverRect(
      LOCK_INTRO_NATIVE_WIDTH,
      LOCK_INTRO_NATIVE_HEIGHT,
      LOCK_INTRO_NATIVE_WIDTH,
      LOCK_INTRO_NATIVE_HEIGHT
    )
  );
  const videoDimsRef = useRef<{ w: number; h: number }>({
    w: LOCK_INTRO_NATIVE_WIDTH,
    h: LOCK_INTRO_NATIVE_HEIGHT,
  });
  const [debugTrackEnabled, setDebugTrackEnabled] = useState<boolean>(false);

  const [state, dispatch] = useReducer(
    lockGateReducer,
    { skipIntro: false },
    createInitialLockGateState
  );

  const [states, setStates] = useState<PublicStateLockOption[]>(FALLBACK_OPTIONS);
  const [designations, setDesignations] = useState<DesignationOption[]>(FALLBACK_DESIGNATIONS);
  const [selectedDesignation, setSelectedDesignation] =
    useState<AllowedDesignationCode | "">("");
  const [selectedState, setSelectedState] = useState<string>("");
  const [passcode, setPasscode] = useState<string>("");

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

  useEffect(() => {
    preloadGateAudio();
    if (
      process.env.NODE_ENV !== "production" &&
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("debugTrack") === "1"
    ) {
      setDebugTrackEnabled(true);
    }
    // Always show the 0s->6.917s coughing-inmate intro on /login load unless reduced-motion is active.
    if (prefersReducedMotion) {
      dispatch({ type: "INIT_SKIP" });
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
    if (!selectedDesignation) {
      setEditors([]);
      setEditorsError(null);
      setSelectedSelectorToken("");
      return;
    }
    const isPm = isPmDesignation(selectedDesignation);
    if (!isPm && (!selectedState || selectedState === "ALL")) {
      setEditors([]);
      setEditorsError(null);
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
          // Pass 38: Keep explicit "Select authorized editor" placeholder (never auto-select editors[0])
          setSelectedSelectorToken("");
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

  const gatePhase = deriveGatePhase(state);

  const applyTrackedTransform = useCallback(
    (timeSec: number) => {
      const track = sampleRawLockPlate(timeSec);
      const cover = coverRectRef.current;
      const tf: KeypadAnchorTransform = computeKeypadAnchorTransform(
        track,
        cover,
        KEYPAD_BASE_WIDTH,
        KEYPAD_BASE_HEIGHT
      );
      if (keypadAnchorRef.current) {
        keypadAnchorRef.current.style.transform = formatKeypadAnchorCssTransform(tf);
        keypadAnchorRef.current.style.visibility = "visible";
      }
      if (debugTrackEnabled) {
        if (debugCoverRef.current) {
          debugCoverRef.current.style.left = `${cover.left}px`;
          debugCoverRef.current.style.top = `${cover.top}px`;
          debugCoverRef.current.style.width = `${cover.width}px`;
          debugCoverRef.current.style.height = `${cover.height}px`;
        }
        if (debugPlateRef.current) {
          debugPlateRef.current.style.left = `${tf.plateBox.left}px`;
          debugPlateRef.current.style.top = `${tf.plateBox.top}px`;
          debugPlateRef.current.style.width = `${tf.plateBox.width}px`;
          debugPlateRef.current.style.height = `${tf.plateBox.height}px`;
        }
        if (debugAnchorRef.current) {
          debugAnchorRef.current.style.left = `${tf.anchorBox.left}px`;
          debugAnchorRef.current.style.top = `${tf.anchorBox.top}px`;
          debugAnchorRef.current.style.width = `${tf.anchorBox.width}px`;
          debugAnchorRef.current.style.height = `${tf.anchorBox.height}px`;
        }
        if (debugHudRef.current) {
          const v = videoRef.current;
          debugHudRef.current.textContent =
            `debugTrack=1 | phase=${gatePhase} | otpVerified=${String(state.otpVerifySucceeded)} | ` +
            `t=${timeSec.toFixed(3)}s | paused=${String(v?.paused ?? true)} | ` +
            `video=${videoDimsRef.current.w}x${videoDimsRef.current.h} | ` +
            `cover=${Math.round(cover.width)}x${Math.round(cover.height)}@${Math.round(cover.left)},${Math.round(cover.top)} s=${cover.scale.toFixed(3)} | ` +
            `anchorScale=${tf.scale.toFixed(3)}`;
        }
      }
    },
    [debugTrackEnabled, gatePhase, state.otpVerifySucceeded]
  );

  // Measure the exact viewport stage BEFORE first paint so the keypad never flashes at (0,0)
  useIsomorphicLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const recompute = () => {
      const rect = stage.getBoundingClientRect();
      const v = videoRef.current;
      if (v && v.videoWidth > 0 && v.videoHeight > 0) {
        videoDimsRef.current = { w: v.videoWidth, h: v.videoHeight };
      }
      coverRectRef.current = computeObjectCoverRect(
        rect.width,
        rect.height,
        videoDimsRef.current.w,
        videoDimsRef.current.h
      );
      const t =
        state.phase === "INTRO_PLAYING" && !prefersReducedMotion && !state.useFallbackZoom && v
          ? v.currentTime
          : INTRO_HOLD_TIME_SEC;
      applyTrackedTransform(t);
    };

    recompute();
    const ro = new ResizeObserver(recompute);
    ro.observe(stage);
    const v = videoRef.current;
    if (v) v.addEventListener("loadedmetadata", recompute);
    return () => {
      ro.disconnect();
      if (v) v.removeEventListener("loadedmetadata", recompute);
    };
  }, [applyTrackedTransform, prefersReducedMotion, state.phase, state.useFallbackZoom]);

  // Strict unauthenticated 0.0s -> INTRO_HOLD_TIME_SEC (6.917s IDR) pause clamp
  useEffect(() => {
    if (state.otpVerifySucceeded) return;
    const v = videoRef.current;

    let stopped = false;
    let rvfcId: number | null = null;

    const clampAndPauseAtHold = () => {
      if (stopped) return;
      if (v) {
        try {
          if (v.readyState >= 1 && (v.ended || Math.abs(v.currentTime - INTRO_HOLD_TIME_SEC) > 0.15)) {
            if (state.phase !== "INTRO_PLAYING" || v.ended || v.currentTime > INTRO_HOLD_TIME_SEC) {
              isClampingHoldRef.current = true;
              v.currentTime = INTRO_HOLD_TIME_SEC;
            }
          }
          if (!v.paused) v.pause();
        } catch {
          // ignore seek errors; still hold on static frame
        }
      }
      applyTrackedTransform(INTRO_HOLD_TIME_SEC);
      try {
        window.sessionStorage.setItem(INTRO_SEEN_KEY, "1");
      } catch {
        // ignore
      }
      if (state.phase === "INTRO_PLAYING") {
        dispatch({ type: "VIDEO_SETTLE" });
      }
    };

    const checkTime = () => {
      if (stopped || !v || isClampingHoldRef.current) return;
      if (state.phase !== "INTRO_PLAYING") {
        if (!v.paused) clampAndPauseAtHold();
        return;
      }
      const action = resolvePlaybackPhaseAction({
        phase: "INTRO_PLAYING",
        currentTimeSec: v.currentTime,
        ended: v.ended,
        readyState: v.readyState,
        reducedMotion: prefersReducedMotion,
      });
      if (action === "PAUSE_AT_HOLD" || action === "FALLBACK_STATIC") {
        clampAndPauseAtHold();
      }
    };

    const onLoadedMetadata = () => {
      if (state.phase !== "INTRO_PLAYING") {
        clampAndPauseAtHold();
      } else {
        checkTime();
      }
    };

    const onPlaying = () => {
      if (state.phase !== "INTRO_PLAYING") {
        clampAndPauseAtHold();
      } else {
        checkTime();
      }
    };

    const onSeeked = () => {
      isClampingHoldRef.current = false;
      if (v && v.currentTime >= INTRO_HOLD_TIME_SEC - 0.08 && !v.paused) {
        try {
          v.pause();
        } catch {
          // ignore
        }
      }
    };

    const onEnded = () => {
      // NEVER unlock or redirect when unauthenticated — hold at 6.917s
      clampAndPauseAtHold();
    };

    if (v) {
      v.addEventListener("loadedmetadata", onLoadedMetadata);
      v.addEventListener("playing", onPlaying);
      v.addEventListener("timeupdate", checkTime);
      v.addEventListener("seeked", onSeeked);
      v.addEventListener("ended", onEnded);

      if (state.phase !== "INTRO_PLAYING" && v.readyState >= 1) {
        clampAndPauseAtHold();
      } else if (typeof (v as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }).requestVideoFrameCallback === "function") {
        const scheduleFrame = () => {
          if (stopped || !v) return;
          rvfcId = (v as HTMLVideoElement & { requestVideoFrameCallback: (cb: () => void) => number }).requestVideoFrameCallback(() => {
            checkTime();
            if (!stopped && state.phase === "INTRO_PLAYING") {
              scheduleFrame();
            }
          });
        };
        scheduleFrame();
      }
    }

    const watchdog =
      state.phase === "INTRO_PLAYING"
        ? setTimeout(clampAndPauseAtHold, GATE_HOLD_WATCHDOG_MS)
        : null;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && state.phase === "INTRO_PLAYING") {
        clampAndPauseAtHold();
        dispatch({ type: "SKIP_INTRO" });
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      stopped = true;
      if (watchdog) clearTimeout(watchdog);
      if (
        v &&
        rvfcId !== null &&
        typeof (v as HTMLVideoElement & { cancelVideoFrameCallback?: (id: number) => void }).cancelVideoFrameCallback === "function"
      ) {
        (v as HTMLVideoElement & { cancelVideoFrameCallback: (id: number) => void }).cancelVideoFrameCallback(rvfcId);
      }
      if (v) {
        v.removeEventListener("loadedmetadata", onLoadedMetadata);
        v.removeEventListener("playing", onPlaying);
        v.removeEventListener("timeupdate", checkTime);
        v.removeEventListener("seeked", onSeeked);
        v.removeEventListener("ended", onEnded);
      }
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [applyTrackedTransform, prefersReducedMotion, state.otpVerifySucceeded, state.phase]);

  useEffect(() => {
    if (state.phase !== "ZOOM_SETTLING") return;
    const t = setTimeout(() => dispatch({ type: "SETTLE_DONE" }), 180);
    return () => clearTimeout(t);
  }, [state.phase]);

  // Single 60fps rAF loop driving the inner keypad anchor node ONLY (zero CSS scale conflicts)
  useEffect(() => {
    if (prefersReducedMotion || state.useFallbackZoom || state.phase !== "INTRO_PLAYING") {
      applyTrackedTransform(INTRO_HOLD_TIME_SEC);
      return;
    }

    let rafId = 0;
    const syncFrame = () => {
      const v = videoRef.current;
      const t = v ? Math.min(v.currentTime, INTRO_HOLD_TIME_SEC) : 0;
      applyTrackedTransform(t);
      rafId = requestAnimationFrame(syncFrame);
    };
    syncFrame();
    return () => cancelAnimationFrame(rafId);
  }, [applyTrackedTransform, prefersReducedMotion, state.phase, state.useFallbackZoom]);

  // Play intro video WITH baked distant-cough audio; if browser blocks unmuted autoplay,
  // fall back silently to muted playback and unmute on the first user gesture (zero errors/404s).
  useEffect(() => {
    if (prefersReducedMotion || state.useFallbackZoom || state.phase !== "INTRO_PLAYING") {
      stopShadowCoughCue();
      return;
    }
    const v = videoRef.current;
    if (!v) return;

    let disposed = false;
    const unmuteOnGesture = () => {
      if (disposed || !v) return;
      try {
        v.muted = false;
        if (v.paused && state.phase === "INTRO_PLAYING") {
          void v.play().catch(() => {});
        }
      } catch {
        // ignore
      }
      window.removeEventListener("pointerdown", unmuteOnGesture);
      window.removeEventListener("keydown", unmuteOnGesture);
    };

    try {
      v.muted = false;
      const p = v.play();
      if (p && typeof p.catch === "function") {
        p.catch(() => {
          if (disposed) return;
          try {
            v.muted = true;
            void v.play().catch(() => {});
          } catch {
            // ignore
          }
          window.addEventListener("pointerdown", unmuteOnGesture, { once: true, passive: true });
          window.addEventListener("keydown", unmuteOnGesture, { once: true, passive: true });
        });
      }
    } catch {
      // ignore
    }

    return () => {
      disposed = true;
      window.removeEventListener("pointerdown", unmuteOnGesture);
      window.removeEventListener("keydown", unmuteOnGesture);
      stopShadowCoughCue();
    };
  }, [prefersReducedMotion, state.phase, state.useFallbackZoom]);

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

  // Pre-buffer the 10s unlock video parked at 7.0s so UNLOCK_OK has zero stall/flash
  useEffect(() => {
    if (prefersReducedMotion || state.useFallbackZoom) return;
    const uv = unlockVideoRef.current;
    if (!uv || state.otpVerifySucceeded) return;
    const parkAtHold = () => {
      try {
        if (uv.readyState >= 1 && Math.abs(uv.currentTime - GATE_HOLD_TIME_SEC) > 0.1) {
          uv.currentTime = GATE_HOLD_TIME_SEC;
        }
        uv.pause();
      } catch {
        // ignore seek errors
      }
    };
    uv.addEventListener("loadedmetadata", parkAtHold);
    if (uv.readyState >= 1) parkAtHold();
    return () => {
      uv.removeEventListener("loadedmetadata", parkAtHold);
    };
  }, [prefersReducedMotion, state.otpVerifySucceeded, state.useFallbackZoom]);

  // Post-OTP unlock ONLY (strictly gated behind state.otpVerifySucceeded === true)
  useEffect(() => {
    if (
      state.phase !== "UNLOCKING_GATE" ||
      !state.otpVerifySucceeded ||
      !state.redirectUrl
    ) {
      return;
    }
    const targetUrl = state.redirectUrl;
    let navigated = false;
    const finish = () => {
      if (navigated) return;
      navigated = true;
      try {
        window.sessionStorage.setItem(GATE_HANDOFF_STORAGE_KEY, String(Date.now()));
      } catch {
        // ignore storage errors
      }
      dispatch({ type: "GATE_OPENED" });
      // Hard navigation guarantees fresh SSR components + SessionProvider hydrated from the new HttpOnly cookie
      if (typeof window !== "undefined" && typeof window.location?.replace === "function") {
        window.location.replace(targetUrl);
      } else {
        router.replace(targetUrl);
      }
    };

    if (prefersReducedMotion || state.useFallbackZoom) {
      const t = setTimeout(finish, prefersReducedMotion ? 160 : 820);
      return () => clearTimeout(t);
    }

    const uv = unlockVideoRef.current;
    if (!uv) {
      const t = setTimeout(finish, 820);
      return () => clearTimeout(t);
    }

    const onEnded = () => finish();
    const onError = () => setTimeout(finish, 300);
    uv.addEventListener("ended", onEnded);
    uv.addEventListener("error", onError);

    const startTailPlay = () => {
      try {
        void uv.play().catch(() => setTimeout(finish, 400));
      } catch {
        setTimeout(finish, 400);
      }
    };

    if (Math.abs(uv.currentTime - GATE_HOLD_TIME_SEC) <= 0.15 && uv.readyState >= 2) {
      startTailPlay();
    } else {
      let seekFallback: ReturnType<typeof setTimeout> | null = null;
      const onSeeked = () => {
        if (seekFallback) clearTimeout(seekFallback);
        startTailPlay();
      };
      uv.addEventListener("seeked", onSeeked, { once: true });
      seekFallback = setTimeout(() => {
        uv.removeEventListener("seeked", onSeeked);
        startTailPlay();
      }, 250);
      try {
        uv.currentTime = GATE_HOLD_TIME_SEC;
      } catch {
        startTailPlay();
      }
      const safetyTimer = setTimeout(finish, GATE_UNLOCK_FALLBACK_MS);
      return () => {
        clearTimeout(safetyTimer);
        if (seekFallback) clearTimeout(seekFallback);
        uv.removeEventListener("ended", onEnded);
        uv.removeEventListener("error", onError);
        uv.removeEventListener("seeked", onSeeked);
      };
    }

    const safetyTimer = setTimeout(finish, GATE_UNLOCK_FALLBACK_MS);
    return () => {
      clearTimeout(safetyTimer);
      uv.removeEventListener("ended", onEnded);
      uv.removeEventListener("error", onError);
    };
  }, [prefersReducedMotion, router, state.otpVerifySucceeded, state.phase, state.redirectUrl, state.useFallbackZoom]);

  const handleSelectDesignation = useCallback(
    (code: AllowedDesignationCode) => {
      setSelectedDesignation(code);
      setPasscode("");
      setOtpChallengeId(null);
      setSelectedSelectorToken("");
      setEditors([]);
      if (isPmDesignation(code)) {
        setSelectedState("ALL");
      } else {
        setSelectedState("");
      }
    },
    []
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

    // Resume AudioContext synchronously inside the user's OTP verify click/Enter gesture
    unlockAudioContext();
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
        // Prefetch destination immediately so arrival feels instant as daylight peaks
        try {
          router.prefetch(data.redirectTo);
        } catch {
          // ignore
        }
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
  }, [otpChallengeId, passcode, router]);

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
      <div
        data-gate-phase={gatePhase}
        data-otp-verified={String(state.otpVerifySucceeded)}
        className="relative min-h-screen w-full overflow-hidden bg-white"
      >
        <div aria-hidden="true" className="absolute inset-0 bg-white z-0" />

        <motion.div
          data-sliding={isGateSliding ? "true" : "false"}
          animate={
            state.phase === "NAVIGATING" && !prefersReducedMotion
              ? { opacity: 0 }
              : { opacity: 1 }
          }
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          className="relative z-10 min-h-screen w-full bg-[#0A0C10] overflow-hidden flex items-center justify-center"
        >
          <div
            ref={stageRef}
            className="fixed inset-0 overflow-hidden bg-[#0A0C10]"
          >
            {/* Layer 1: Repaired 1280x720 lock-plate still (exact object-cover, ZERO extra scale) */}
            <img
              src="/media/lockup-lock-still.webp"
              alt=""
              aria-hidden="true"
              className="absolute inset-0 w-full h-full object-cover select-none pointer-events-none"
            />

            {/* Layer 2A: FIRST/INITIAL Gate Video WITH coughing inmates & baked -26 LUFS cough audio */}
            {!state.useFallbackZoom && !prefersReducedMotion && (
              <video
                ref={videoRef}
                data-role="gate-locked-video"
                autoPlay
                playsInline
                loop={false}
                preload="auto"
                poster="/media/lockup-poster.webp"
                onError={() => dispatch({ type: "VIDEO_ERROR" })}
                className={`absolute inset-0 w-full h-full object-cover pointer-events-none transition-opacity duration-300 ${
                  state.otpVerifySucceeded ? "opacity-0" : "opacity-100"
                }`}
              >
                <source src="/media/lockup-intro.mp4" type="video/mp4" />
                <source src="/media/lockup-intro.webm" type="video/webm" />
              </video>
            )}

            {/* Layer 2B: Pre-buffered Silent 10s Unlock Clip with dramatic GPU push-through */}
            {!state.useFallbackZoom && !prefersReducedMotion && (
              <motion.div
                initial={false}
                animate={
                  state.otpVerifySucceeded
                    ? { scale: 1.22, opacity: 1 }
                    : { scale: 1.04, opacity: 0 }
                }
                transition={{
                  scale: { duration: 2.35, ease: [0.22, 1, 0.36, 1] },
                  opacity: { duration: 0.3, ease: "easeOut" },
                }}
                className="absolute inset-0 origin-[45%_45%] pointer-events-none will-change-transform"
              >
                <video
                  ref={unlockVideoRef}
                  data-role="gate-unlock-video"
                  muted
                  playsInline
                  loop={false}
                  preload="auto"
                  poster="/media/lockup-gate-hold.webp"
                  className="absolute inset-0 w-full h-full object-cover scale-[1.04] origin-[45%_42%] pointer-events-none"
                >
                  <source src="/media/lockup-gate-primary.mp4" type="video/mp4" />
                  <source src="/media/lockup-gate-secondary.mp4" type="video/mp4" />
                </video>
              </motion.div>
            )}

            {/* Dramatic "Step Into Daylight" exposure bloom peaking right as doors swing open (~2.1s) */}
            {state.otpVerifySucceeded && (
              <motion.div
                aria-hidden="true"
                data-role="gate-daylight-bloom"
                initial={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.72 }
                }
                animate={
                  prefersReducedMotion
                    ? { opacity: 1 }
                    : { opacity: [0, 0.16, 0.85, 1], scale: [0.72, 1.05, 1.85, 2.35] }
                }
                transition={
                  prefersReducedMotion
                    ? { duration: 0.25, ease: "easeOut" }
                    : {
                        duration: 2.1,
                        times: [0, 0.28, 0.78, 1],
                        ease: [0.22, 1, 0.36, 1],
                      }
                }
                className="fixed inset-0 z-30 pointer-events-none will-change-transform"
                style={{
                  background: prefersReducedMotion
                    ? "#ffffff"
                    : "radial-gradient(circle at 50% 48%, #ffffff 0%, #ffe8b9 42%, rgba(255, 232, 185, 0) 74%)",
                }}
              />
            )}
            {state.otpVerifySucceeded && !prefersReducedMotion && (
              <motion.div
                aria-hidden="true"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 1.55, duration: 0.6, ease: "easeOut" }}
                className="fixed inset-0 z-[31] bg-white pointer-events-none"
              />
            )}

            {state.phase === "INTRO_PLAYING" && state.useFallbackZoom && (
              <img
                src="/media/lockup-poster.webp"
                alt=""
                aria-hidden="true"
                className={`absolute inset-0 w-full h-full object-cover pointer-events-none ${styles.kenBurnsFallback}`}
              />
            )}

            {/* Outer keypad shell: owns ONLY opacity & pointer-events (NEVER touches transform) */}
            <div
              data-role="gate-keypad-shell"
              className={`hidden md:block fixed inset-0 z-20 transition-opacity duration-[250ms] ease-out ${
                state.phase === "UNLOCKING_GATE" || state.phase === "NAVIGATING"
                  ? "opacity-0 pointer-events-none"
                  : state.phase === "INTRO_PLAYING"
                  ? "opacity-100 pointer-events-none"
                  : "opacity-100 pointer-events-auto"
              }`}
            >
              {/* Inner keypad anchor: EXCLUSIVELY owned by rAF + ResizeObserver object-cover math (ZERO CSS scale classes) */}
              <div
                ref={keypadAnchorRef}
                data-role="gate-keypad-anchor"
                className="absolute left-0 top-0 will-change-transform"
                style={{
                  width: `${KEYPAD_BASE_WIDTH}px`,
                  height: `${KEYPAD_BASE_HEIGHT}px`,
                  transformOrigin: "center center",
                  visibility: "hidden",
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
                  onOpenSignup={() => setSignupOpen(true)}
                  onChangePasscode={setPasscode}
                  onSubmit={handleSubmit}
                />
              </div>
            </div>

            {/* Dev-only ?debugTrack=1 wireframe overlay (strictly stripped in production) */}
            {debugTrackEnabled && (
              <div aria-hidden="true" className="fixed inset-0 z-40 pointer-events-none">
                <div
                  ref={debugCoverRef}
                  className="absolute border-2 border-cyan-400/90 box-border"
                />
                <div
                  ref={debugPlateRef}
                  className="absolute border-2 border-lime-400 box-border"
                />
                <div
                  ref={debugAnchorRef}
                  className="absolute border-2 border-dashed border-amber-400 box-border"
                />
                <div
                  ref={debugHudRef}
                  className="fixed bottom-3 left-3 max-w-[95vw] rounded bg-black/85 px-2.5 py-1.5 font-mono text-[11px] text-cyan-200 border border-cyan-400/50"
                />
              </div>
            )}
          </div>

          {/* Non-destructive diegetic vignette & bottom-bar edge scrim */}
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                "radial-gradient(ellipse 88% 82% at 50% 48%, transparent 56%, rgba(8,10,14,0.68) 100%)",
            }}
          />
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/75 via-black/30 to-transparent pointer-events-none"
          />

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
                onOpenSignup={() => setSignupOpen(true)}
                onChangePasscode={setPasscode}
                onSubmit={handleSubmit}
              />
            </motion.div>
          )}
        </motion.div>

        {/* Request Editor Access Modal (Pending-Approval Only — Never Auto-Grants ACL) */}
        <RequestAccessModal
          open={signupOpen}
          initialRole={
            selectedDesignation === "ME"
              ? "M&E"
              : selectedDesignation === "PM" || selectedDesignation === "SPM"
              ? selectedDesignation
              : ""
          }
          initialState={selectedState}
          onClose={() => setSignupOpen(false)}
        />
      </div>
    </MotionConfig>
  );
}
