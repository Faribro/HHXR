export const GATE_HANDOFF_STORAGE_KEY = "hhxr_gate_handoff_ts";
export const GATE_HANDOFF_TTL_MS = 4000;

export function isGateHandoffFresh(
  rawValue: string | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!rawValue) return false;
  const ts = Number(rawValue);
  if (!Number.isFinite(ts) || ts <= 0) return false;
  const ageMs = nowMs - ts;
  return ageMs >= 0 && ageMs < GATE_HANDOFF_TTL_MS;
}

export interface ArrivalVeilConfig {
  durationMs: number;
  useZoomAndBlur: boolean;
  initialScale: number;
  initialBlurPx: number;
}

export function getArrivalVeilConfig(prefersReducedMotion: boolean): ArrivalVeilConfig {
  if (prefersReducedMotion) {
    return {
      durationMs: 250,
      useZoomAndBlur: false,
      initialScale: 1,
      initialBlurPx: 0,
    };
  }
  return {
    durationMs: 750,
    useZoomAndBlur: true,
    initialScale: 1.015,
    initialBlurPx: 2,
  };
}
