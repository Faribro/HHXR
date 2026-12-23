export type LiquidStageKey =
  | "screened"
  | "referred"
  | "diagnosed"
  | "tbTx"
  | "artTx";

export interface StagePalette {
  key: LiquidStageKey;
  labelSuffix: string;
  compactSuffix: string;
  topHex: string;
  midHex: string;
  botHex: string;
  rimShadowHex: string;
  textHex: string;
  minAlpha: number;
  maxAlpha: number;
  isDark: boolean;
}

export const STRATA_PALETTE: Record<LiquidStageKey, StagePalette> = {
  screened: {
    key: "screened",
    labelSuffix: "Screened",
    compactSuffix: "Screened",
    topHex: "#3B5FC0",
    midHex: "#1E3A8A",
    botHex: "#14265E",
    rimShadowHex: "#10204E",
    textHex: "#FFFFFF",
    minAlpha: 0.78,
    maxAlpha: 0.94,
    isDark: true,
  },
  referred: {
    key: "referred",
    labelSuffix: "Referred",
    compactSuffix: "Referred",
    topHex: "#FBBF24",
    midHex: "#F59E0B",
    botHex: "#B45309",
    rimShadowHex: "#92400E",
    textHex: "#451A03",
    minAlpha: 0.64,
    maxAlpha: 0.86,
    isDark: false,
  },
  diagnosed: {
    key: "diagnosed",
    labelSuffix: "Diagnosed",
    compactSuffix: "Diagnosed",
    topHex: "#FCA5A5",
    midHex: "#F87171",
    botHex: "#DC2626",
    rimShadowHex: "#991B1B",
    textHex: "#450A0A",
    minAlpha: 0.62,
    maxAlpha: 0.84,
    isDark: false,
  },
  tbTx: {
    key: "tbTx",
    labelSuffix: "TB Tx Initiated",
    compactSuffix: "TB Tx",
    topHex: "#7DD3FC",
    midHex: "#38BDF8",
    botHex: "#0284C7",
    rimShadowHex: "#0369A1",
    textHex: "#082F49",
    minAlpha: 0.62,
    maxAlpha: 0.86,
    isDark: false,
  },
  artTx: {
    key: "artTx",
    labelSuffix: "ART Initiated",
    compactSuffix: "ART Tx",
    topHex: "#BBF7D0",
    midHex: "#4ADE80",
    botHex: "#16A34A",
    rimShadowHex: "#15803D",
    textHex: "#14532D",
    minAlpha: 0.64,
    maxAlpha: 0.84,
    isDark: false,
  },
};

export interface DayLiquidCounts {
  screened: number;
  referred: number;
  diagnosed: number;
  tbInitiated: number;
  artInitiated: number;
}

export interface StratumLayoutItem {
  key: LiquidStageKey;
  count: number;
  weight: number; // 0..1 optical density
  heightPx: number;
  topY: number; // y offset from top of tank
  bottomY: number;
  labelTopY: number; // resting y center for buoyant text label
  isTopmost: boolean;
  isBottom: boolean;
  palette: StagePalette;
}

export interface StrataLayoutResult {
  airGapPx: number;
  liquidHeightPx: number;
  strata: StratumLayoutItem[];
}

/** Deterministic FNV-1a 32-bit hash for stable per-cell noise seeds. */
export function hashDateSeed(dateIso: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < dateIso.length; i++) {
    h ^= dateIso.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h / 0xffffffff;
}

/** Optical density ("weightage") scaling on log10 curve: 1 -> ~0.12, 75 -> ~0.72, 378 -> ~0.99. */
export function computeOpticalWeight(count: number, maxCap = 400): number {
  if (count <= 0) return 0;
  const safeCap = Math.max(1, maxCap);
  return Math.min(1, Math.log10(1 + count) / Math.log10(1 + safeCap));
}

export function formatStageLabel(
  key: LiquidStageKey,
  count: number,
  isCompact = false
): string {
  const pal = STRATA_PALETTE[key];
  const suffix = isCompact ? pal.compactSuffix : pal.labelSuffix;
  return `${count.toLocaleString("en-IN")} ${suffix}`;
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

/**
 * Iterative square-root water-filling allocation with readable floors.
 * - Fills ~96% of tankHeightPx (leaving crisp ~4% air gap at top).
 * - Reserves headerSpacePx=28 inside topmost active stratum.
 * - Guarantees minBandPx=22 per active stratum (topmost floor = 50px).
 * - Sums cleanly to liquidHeightPx.
 */
export interface StrataLayoutOptions {
  reserveHeaderPx?: number; // default 28 (calendar cells); pass 0 for month cards
  weightMaxCap?: number; // default 400
}

export function computeStrataLayout(
  day: DayLiquidCounts,
  tankHeightPx: number,
  options: StrataLayoutOptions = {}
): StrataLayoutResult {
  const safeHeight = Math.max(60, tankHeightPx);
  const liquidHeightPx = safeHeight * 0.96;
  const airGapPx = safeHeight - liquidHeightPx;

  const allStages: Array<{ key: LiquidStageKey; count: number }> = [
    { key: "screened", count: day.screened },
    { key: "referred", count: day.referred },
    { key: "diagnosed", count: day.diagnosed },
    { key: "tbTx", count: day.tbInitiated },
    { key: "artTx", count: day.artInitiated },
  ];
  const candidates = allStages.filter((s) => s.count > 0);

  if (candidates.length === 0) {
    return { airGapPx: safeHeight, liquidHeightPx: 0, strata: [] };
  }

  const defaultHeaderSpace = options.reserveHeaderPx ?? 28;
  const isTightSquare = safeHeight < 155;
  const headerSpacePx =
    defaultHeaderSpace === 0 ? 0 : isTightSquare ? Math.min(defaultHeaderSpace, 24) : defaultHeaderSpace;
  const weightMaxCap = options.weightMaxCap ?? 400;
  const minBandPx = isTightSquare ? 19 : 22;

  const floors = candidates.map((_, idx) =>
    idx === 0 ? headerSpacePx + minBandPx : minBandPx
  );
  const totalFloor = floors.reduce((a, b) => a + b, 0);

  let heights: number[];
  if (totalFloor >= liquidHeightPx) {
    // Graceful scale-down if rendered in an unusually short viewport
    const scale = liquidHeightPx / totalFloor;
    heights = floors.map((f) => f * scale);
  } else {
    // Iterative water-filling weighted by sqrt(count)
    const rawWeights = candidates.map((c) => Math.sqrt(c.count));
    const fixed = new Array<boolean>(candidates.length).fill(false);
    heights = new Array<number>(candidates.length).fill(0);

    let remainingHeight = liquidHeightPx;
    let changed = true;

    while (changed) {
      changed = false;
      let freeWeightSum = 0;
      for (let i = 0; i < candidates.length; i++) {
        if (!fixed[i]) freeWeightSum += rawWeights[i];
      }
      if (freeWeightSum <= 0) break;

      for (let i = 0; i < candidates.length; i++) {
        if (fixed[i]) continue;
        const proposed = (rawWeights[i] / freeWeightSum) * remainingHeight;
        if (proposed < floors[i]) {
          heights[i] = floors[i];
          fixed[i] = true;
          remainingHeight -= floors[i];
          changed = true;
        }
      }
    }

    let finalWeightSum = 0;
    for (let i = 0; i < candidates.length; i++) {
      if (!fixed[i]) finalWeightSum += rawWeights[i];
    }
    if (finalWeightSum > 0) {
      for (let i = 0; i < candidates.length; i++) {
        if (!fixed[i]) {
          heights[i] = (rawWeights[i] / finalWeightSum) * remainingHeight;
        }
      }
    }
  }

  let cursorY = airGapPx;
  const strata: StratumLayoutItem[] = candidates.map((c, idx) => {
    const h = heights[idx];
    const topY = cursorY;
    const bottomY = topY + h;
    cursorY = bottomY;

    const isTopmost = idx === 0;
    const isBottom = idx === candidates.length - 1;
    const labelTopY = isTopmost
      ? topY + headerSpacePx + (h - headerSpacePx) / 2
      : topY + h / 2;

    return {
      key: c.key,
      count: c.count,
      weight: computeOpticalWeight(c.count, weightMaxCap),
      heightPx: h,
      topY,
      bottomY,
      labelTopY,
      isTopmost,
      isBottom,
      palette: STRATA_PALETTE[c.key],
    };
  });

  return { airGapPx, liquidHeightPx, strata };
}
