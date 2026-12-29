export const TOP_EDGE_ZONE_PX = 88;
export const BOTTOM_EDGE_ZONE_PX = 104;
export const HUD_HIDE_DELAY_MS = 700;
export const HUD_INITIAL_REVEAL_MS = 2500;
export const PLAYBACK_STEP_DELAY_MS = 1400;

export interface MonthDateRange {
  from: string;
  to: string;
}

/** Converts a `YYYY-MM` string into exact first/last ISO calendar dates. */
export function getMonthDateRange(ym: string): MonthDateRange {
  const match = ym.trim().match(/^(\d{4})-(\d{2})$/);
  if (!match) {
    return { from: "", to: "" };
  }
  const y = Number(match[1]);
  const m = Number(match[2]);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    from: `${match[1]}-${match[2]}-01`,
    to: `${match[1]}-${match[2]}-${String(lastDay).padStart(2, "0")}`,
  };
}

/**
 * Returns the starting month index when the user clicks Play.
 * If playback had paused at the final month (or out of range), replays cleanly from index 0.
 */
export function getPlaybackStartIndex(currentIdx: number, totalMonths: number): number {
  if (totalMonths <= 0) return 0;
  if (currentIdx < 0 || currentIdx >= totalMonths - 1) return 0;
  return currentIdx;
}

/**
 * Advances the month-wise timeline playback index deterministically.
 * Defaults to stopping cleanly on the final month (`done: true`).
 */
export function getNextPlaybackMonthIndex(
  currentIdx: number,
  totalMonths: number,
  loop = false
): { nextIdx: number; done: boolean } {
  if (totalMonths <= 1) {
    return { nextIdx: 0, done: true };
  }
  if (currentIdx + 1 < totalMonths) {
    return { nextIdx: currentIdx + 1, done: false };
  }
  if (loop) {
    return { nextIdx: 0, done: false };
  }
  return { nextIdx: totalMonths - 1, done: true };
}

const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

export function formatMonthYear(ym: string): string {
  const m = ym.trim().match(/^(\d{4})-(\d{2})$/);
  if (!m) return ym;
  const idx = Math.max(0, Math.min(11, Number(m[2]) - 1));
  return `${MONTH_NAMES[idx]} ${m[1]}`;
}

export function formatTimelineDockLabel(params: {
  from: string;
  to: string;
  isPlaying: boolean;
  playIndex: number;
  totalMonths: number;
}): string {
  const { from, to, isPlaying, playIndex, totalMonths } = params;
  if (!from && !to) return "Timeline";

  if (from && to) {
    const fYm = from.slice(0, 7);
    const tYm = to.slice(0, 7);
    const { from: fStart, to: fEnd } = getMonthDateRange(fYm);
    if (fYm === tYm && from === fStart && to === fEnd) {
      const mLabel = formatMonthYear(fYm);
      if (isPlaying && totalMonths > 0) {
        return `Timeline · ${mLabel} (${Math.min(playIndex + 1, totalMonths)}/${totalMonths})`;
      }
      return `Timeline · ${mLabel}`;
    }
    if (fYm !== tYm) {
      const fIdx = Math.max(0, Math.min(11, Number(fYm.slice(5, 7)) - 1));
      const tIdx = Math.max(0, Math.min(11, Number(tYm.slice(5, 7)) - 1));
      const sameYear = fYm.slice(0, 4) === tYm.slice(0, 4);
      const rangeStr = sameYear
        ? `${MONTH_NAMES[fIdx]}–${MONTH_NAMES[tIdx]} ${tYm.slice(2, 4)}`
        : `${MONTH_NAMES[fIdx]} '${fYm.slice(2, 4)}–${MONTH_NAMES[tIdx]} '${tYm.slice(2, 4)}`;
      if (isPlaying && totalMonths > 0) {
        return `Timeline · ${rangeStr} (${Math.min(playIndex + 1, totalMonths)}/${totalMonths})`;
      }
      return `Timeline · ${rangeStr}`;
    }
    return "Timeline · Custom";
  }

  return "Timeline · Custom";
}

export function shouldPinTopHud(state: {
  searchFocused: boolean;
  searchHasResults: boolean;
  topHovered: boolean;
  topZoneActive: boolean;
  focusWithinTop: boolean;
  manualPin?: boolean;
}): boolean {
  return Boolean(
    state.searchFocused ||
      state.searchHasResults ||
      state.topHovered ||
      state.topZoneActive ||
      state.focusWithinTop ||
      state.manualPin
  );
}

export function shouldPinBottomHud(state: {
  layersOpen: boolean;
  timelineOpen: boolean;
  isPlaying: boolean;
  bottomHovered: boolean;
  bottomZoneActive: boolean;
  focusWithinBottom: boolean;
  manualPin?: boolean;
}): boolean {
  return Boolean(
    state.layersOpen ||
      state.timelineOpen ||
      state.isPlaying ||
      state.bottomHovered ||
      state.bottomZoneActive ||
      state.focusWithinBottom ||
      state.manualPin
  );
}
