/**
 * Single shared requestAnimationFrame coordinator for all active liquid calendar cells.
 * - Clamps dt <= 0.05s so tab switches never explode spring physics.
 * - Pauses automatically when document.hidden is true.
 */
type TickCallback = (timeSec: number, dt: number) => void;

const subscribers = new Map<string, TickCallback>();
let rafId: number | null = null;
let lastMs = 0;
let elapsedSec = 0;
let visibilityBound = false;

function handleVisibilityChange() {
  if (typeof document === "undefined") return;
  if (document.hidden) {
    stopLoop();
  } else if (subscribers.size > 0) {
    startLoop();
  }
}

function tick(nowMs: number) {
  rafId = null;
  if (typeof document !== "undefined" && document.hidden) return;
  if (subscribers.size === 0) return;

  if (lastMs === 0) lastMs = nowMs;
  const rawDt = (nowMs - lastMs) / 1000;
  lastMs = nowMs;
  const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
  elapsedSec += dt;

  subscribers.forEach((cb) => {
    cb(elapsedSec, dt);
  });

  if (subscribers.size > 0) {
    rafId = requestAnimationFrame(tick);
  }
}

function startLoop() {
  if (typeof window === "undefined" || rafId !== null) return;
  lastMs = 0;
  rafId = requestAnimationFrame(tick);
}

function stopLoop() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  lastMs = 0;
}

export function subscribeLiquidCell(cellId: string, callback: TickCallback): () => void {
  if (typeof window === "undefined") return () => {};

  if (!visibilityBound && typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibilityChange);
    visibilityBound = true;
  }

  subscribers.set(cellId, callback);
  if (!document.hidden) {
    startLoop();
  }

  return () => {
    subscribers.delete(cellId);
    if (subscribers.size === 0) {
      stopLoop();
    }
  };
}
