export type TrainStageKey =
  | "screened"
  | "referred"
  | "diagnosed"
  | "tbTx"
  | "artTx";

export type TrainState =
  | "idle"
  | "dispatching"
  | "paused"
  | "depot"
  | "reduced";

export interface TrainStageSpec {
  index: number;
  badge: string;
  key: TrainStageKey;
  role: "locomotive" | "tender" | "coach" | "caboose";
  bandColor: string;
  borderColor: string;
  washColor: string;
  washOpacity: number;
  badgeTextColor: string;
}

/**
 * Canonical left-to-right Swiss Cascade Train convoy definition.
 * Strict order: 01 Screened -> 02 Suspected -> 03 Diagnosed -> 04 TB Tx -> 05 ART.
 */
export const TRAIN_STAGE_SPECS: readonly TrainStageSpec[] = [
  {
    index: 1,
    badge: "01",
    key: "screened",
    role: "locomotive",
    bandColor: "#1E3A8A",
    borderColor: "#93A8D1",
    washColor: "#1E3A8A",
    washOpacity: 0.08,
    badgeTextColor: "#FFFFFF",
  },
  {
    index: 2,
    badge: "02",
    key: "referred",
    role: "tender",
    bandColor: "#D97706",
    borderColor: "#F2C97D",
    washColor: "#D97706",
    washOpacity: 0.09,
    badgeTextColor: "#FFFFFF",
  },
  {
    index: 3,
    badge: "03",
    key: "diagnosed",
    role: "coach",
    bandColor: "#DC2626",
    borderColor: "#F0A3A3",
    washColor: "#DC2626",
    washOpacity: 0.08,
    badgeTextColor: "#FFFFFF",
  },
  {
    index: 4,
    badge: "04",
    key: "tbTx",
    role: "coach",
    bandColor: "#0EA5E9",
    borderColor: "#8DD4F5",
    washColor: "#0EA5E9",
    washOpacity: 0.09,
    badgeTextColor: "#FFFFFF",
  },
  {
    index: 5,
    badge: "05",
    key: "artTx",
    role: "caboose",
    bandColor: "#16A34A",
    borderColor: "#86EFAC",
    washColor: "#16A34A",
    washOpacity: 0.1,
    badgeTextColor: "#FFFFFF",
  },
];

export const TRAIN_COUPLER_KEYS = [
  "01-02",
  "02-03",
  "03-04",
  "04-05",
] as const;

export interface TrainStateInput {
  screened: number;
  userPaused: boolean;
  isDispatching: boolean;
  reducedMotion: boolean;
}

/** Deterministic motion state machine for the Cascade Train Strip. */
export function deriveTrainState(input: TrainStateInput): TrainState {
  if (input.reducedMotion) return "reduced";
  if (input.screened <= 0) return "depot";
  if (input.userPaused) return "paused";
  if (input.isDispatching) return "dispatching";
  return "idle";
}

/** Suppresses steam entirely in depot (screened=0), paused, and reduced-motion states. */
export function shouldShowSteam(state: TrainState, screened: number): boolean {
  return screened > 0 && (state === "idle" || state === "dispatching");
}
