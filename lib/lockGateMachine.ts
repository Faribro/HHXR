export type LockGatePhase =
  | "INTRO_PLAYING"
  | "ZOOM_SETTLING"
  | "LOCK_READY"
  | "VERIFYING"
  | "DENIED_SHAKE"
  | "UNLOCKING_GATE"
  | "NAVIGATING";

export type GatePhase =
  | "INTRO_PLAYING"
  | "LOCKED_HOLD"
  | "UNLOCKING"
  | "REDIRECTING";

export interface LockGateState {
  phase: LockGatePhase;
  otpVerifySucceeded: boolean;
  useFallbackZoom: boolean;
  errorMessage: string | null;
  remainingAttempts: number | null;
  retryAfterSeconds: number;
  redirectUrl: string | null;
  roleLabel: string | null;
}

export function deriveGatePhase(state: Pick<LockGateState, "phase" | "otpVerifySucceeded">): GatePhase {
  if (state.otpVerifySucceeded && state.phase === "NAVIGATING") {
    return "REDIRECTING";
  }
  if (state.otpVerifySucceeded && state.phase === "UNLOCKING_GATE") {
    return "UNLOCKING";
  }
  if (state.phase === "INTRO_PLAYING") {
    return "INTRO_PLAYING";
  }
  return "LOCKED_HOLD";
}

export type LockGateEvent =
  | { type: "INIT_SKIP" }
  | { type: "VIDEO_SETTLE" }
  | { type: "SETTLE_DONE" }
  | { type: "SKIP_INTRO" }
  | { type: "REPLAY_INTRO" }
  | { type: "VIDEO_ERROR" }
  | { type: "SUBMIT" }
  | { type: "UNLOCK_OK"; redirectUrl: string; roleLabel?: string }
  | {
      type: "UNLOCK_DENIED";
      message: string;
      remainingAttempts?: number | null;
      retryAfterSeconds?: number;
    }
  | { type: "SHAKE_DONE" }
  | { type: "COOLDOWN_TICK" }
  | { type: "GATE_OPENED" };

export function createInitialLockGateState(options?: {
  skipIntro?: boolean;
}): LockGateState {
  return {
    phase: options?.skipIntro ? "LOCK_READY" : "INTRO_PLAYING",
    otpVerifySucceeded: false,
    useFallbackZoom: false,
    errorMessage: null,
    remainingAttempts: null,
    retryAfterSeconds: 0,
    redirectUrl: null,
    roleLabel: null,
  };
}

export function lockGateReducer(
  state: LockGateState,
  event: LockGateEvent
): LockGateState {
  switch (event.type) {
    case "INIT_SKIP":
    case "SKIP_INTRO":
      if (state.phase === "UNLOCKING_GATE" || state.phase === "NAVIGATING") {
        return state;
      }
      return {
        ...state,
        phase: "LOCK_READY",
        errorMessage: null,
      };

    case "REPLAY_INTRO":
      if (state.phase === "VERIFYING" || state.phase === "UNLOCKING_GATE" || state.phase === "NAVIGATING") {
        return state;
      }
      return {
        ...state,
        phase: "INTRO_PLAYING",
        otpVerifySucceeded: false,
        useFallbackZoom: false,
        errorMessage: null,
      };

    case "VIDEO_ERROR":
      if (state.phase === "INTRO_PLAYING") {
        return {
          ...state,
          useFallbackZoom: true,
        };
      }
      return state;

    case "VIDEO_SETTLE":
      if (state.phase !== "INTRO_PLAYING") return state;
      return {
        ...state,
        phase: "ZOOM_SETTLING",
      };

    case "SETTLE_DONE":
      if (state.phase !== "ZOOM_SETTLING") return state;
      return {
        ...state,
        phase: "LOCK_READY",
      };

    case "SUBMIT":
      if (state.phase !== "LOCK_READY" || state.retryAfterSeconds > 0) {
        return state;
      }
      return {
        ...state,
        phase: "VERIFYING",
        errorMessage: null,
      };

    case "UNLOCK_OK":
      if (state.phase !== "VERIFYING") return state;
      return {
        ...state,
        phase: "UNLOCKING_GATE",
        otpVerifySucceeded: true,
        errorMessage: null,
        remainingAttempts: null,
        retryAfterSeconds: 0,
        redirectUrl: event.redirectUrl,
        roleLabel: event.roleLabel || null,
      };

    case "UNLOCK_DENIED":
      if (state.phase !== "VERIFYING") return state;
      return {
        ...state,
        phase: "DENIED_SHAKE",
        errorMessage: event.message,
        remainingAttempts:
          typeof event.remainingAttempts === "number"
            ? event.remainingAttempts
            : state.remainingAttempts,
        retryAfterSeconds: Math.max(0, event.retryAfterSeconds || 0),
      };

    case "SHAKE_DONE":
      if (state.phase !== "DENIED_SHAKE") return state;
      return {
        ...state,
        phase: "LOCK_READY",
      };

    case "COOLDOWN_TICK": {
      if (state.retryAfterSeconds <= 0) return state;
      const next = Math.max(0, state.retryAfterSeconds - 1);
      return {
        ...state,
        retryAfterSeconds: next,
        errorMessage: next === 0 ? null : state.errorMessage,
      };
    }

    case "GATE_OPENED":
      if (state.phase !== "UNLOCKING_GATE" || !state.otpVerifySucceeded) return state;
      return {
        ...state,
        phase: "NAVIGATING",
      };

    default:
      return state;
  }
}

export const INTRO_HOLD_TIME_SEC = 6.917;
export const GATE_HOLD_TIME_SEC = 7.0;
export const GATE_HOLD_TOLERANCE_SEC = 0.08;
export const GATE_HOLD_WATCHDOG_MS = 7400;
export const GATE_UNLOCK_FALLBACK_MS = 3800;

export function resolvePlaybackPhaseAction(params: {
  phase: LockGatePhase;
  currentTimeSec: number;
  ended?: boolean;
  readyState?: number;
  hasError?: boolean;
  reducedMotion?: boolean;
}):
  | "NONE"
  | "PAUSE_AT_HOLD"
  | "RESUME_DIRECT"
  | "SEEK_TO_HOLD_THEN_PLAY"
  | "REDIRECT_NOW"
  | "FALLBACK_STATIC" {
  const {
    phase,
    currentTimeSec,
    ended = false,
    readyState = 4,
    hasError = false,
    reducedMotion = false,
  } = params;

  if (phase === "UNLOCKING_GATE") {
    if (reducedMotion || hasError || readyState === 0 || ended) {
      return "REDIRECT_NOW";
    }
    if (Math.abs(currentTimeSec - GATE_HOLD_TIME_SEC) <= GATE_HOLD_TOLERANCE_SEC) {
      return "RESUME_DIRECT";
    }
    return "SEEK_TO_HOLD_THEN_PLAY";
  }

  if (phase === "INTRO_PLAYING") {
    if (hasError || reducedMotion || readyState === 0) {
      return "FALLBACK_STATIC";
    }
    if (currentTimeSec >= INTRO_HOLD_TIME_SEC || ended) {
      return "PAUSE_AT_HOLD";
    }
  }

  return "NONE";
}

export function formatCooldownLabel(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}
