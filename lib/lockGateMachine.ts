export type LockGatePhase =
  | "INTRO_PLAYING"
  | "ZOOM_SETTLING"
  | "LOCK_READY"
  | "VERIFYING"
  | "DENIED_SHAKE"
  | "UNLOCKING_GATE"
  | "NAVIGATING";

export interface LockGateState {
  phase: LockGatePhase;
  useFallbackZoom: boolean;
  errorMessage: string | null;
  remainingAttempts: number | null;
  retryAfterSeconds: number;
  redirectUrl: string | null;
  roleLabel: string | null;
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
      if (state.phase !== "UNLOCKING_GATE") return state;
      return {
        ...state,
        phase: "NAVIGATING",
      };

    default:
      return state;
  }
}

export function formatCooldownLabel(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}
