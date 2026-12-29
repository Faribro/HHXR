export type GisMetricId =
  | "screened"
  | "suspected"
  | "diagnosedTotal"
  | "pendingFollowUp"
  | "tbLinkagePct"
  | "artLinkagePct";

export type GisRenderMode = "choropleth" | "pillars" | "heatmap";

export interface GisMetricConfig {
  id: GisMetricId;
  label: string;
  shortLabel: string;
  unit: string;
  description: string;
  ramp: [string, string, string, string, string]; // low -> high
  accentHex: string;
  isPercent?: boolean;
  valueProp:
    | "v_screened"
    | "v_suspected"
    | "v_diagnosed"
    | "v_pending"
    | "v_tbLinkPct"
    | "v_artLinkPct";
  labelProp:
    | "lbl_screened"
    | "lbl_suspected"
    | "lbl_diagnosed"
    | "lbl_pending"
    | "lbl_tbLink"
    | "lbl_artLink";
}

export interface GisMetricNodeLike {
  screened: number;
  suspected: number;
  suspectedPct: number;
  diagnosedTotal: number;
  tbDiagnosed?: number;
  hivPositive?: number;
  tbHivCoinfected?: number;
  pendingFollowUp: number;
  tbTreatment: number;
  tbLinkagePct: number;
  artInitiated: number;
  artLinkagePct: number;
}

/**
 * Perceptually uniform Inferno/Plasma thermal ramp that stays razor-sharp over
 * Satellite imagery, Topo 3D, Daylight, and Dark basemaps.
 */
export const THERMAL_HEATMAP_RAMP = [
  [0, "rgba(45, 16, 89, 0)"],
  [0.15, "#2d1059"],
  [0.38, "#a82268"],
  [0.62, "#ea5a36"],
  [0.82, "#f9b928"],
  [1.0, "#fff7b2"],
] as const;

export const THERMAL_LEGEND_SWATCHES = [
  "#2d1059",
  "#a82268",
  "#ea5a36",
  "#f9b928",
  "#fff7b2",
] as const;

export const GIS_METRICS: readonly GisMetricConfig[] = [
  {
    id: "screened",
    label: "Screened",
    shortLabel: "Screened",
    unit: "inmates",
    description: "Total inmates screened across prison facilities",
    ramp: ["#DBEAFE", "#93C5FD", "#3B82F6", "#1D4ED8", "#1E3A8A"],
    accentHex: "#1D4ED8",
    valueProp: "v_screened",
    labelProp: "lbl_screened",
  },
  {
    id: "suspected",
    label: "Suspected",
    shortLabel: "Suspected",
    unit: "cases",
    description: "Presumptive TB cases flagged during screening (count & %)",
    ramp: ["#FEF9C3", "#FDE047", "#F59E0B", "#D97706", "#92400E"],
    accentHex: "#D97706",
    valueProp: "v_suspected",
    labelProp: "lbl_suspected",
  },
  {
    id: "diagnosedTotal",
    label: "Diagnosed",
    shortLabel: "Diagnosed",
    unit: "cases",
    description: "Confirmed TB+ and/or HIV+ diagnoses",
    ramp: ["#EDE9FE", "#C4B5FD", "#8B5CF6", "#6D28D9", "#4C1D95"],
    accentHex: "#6D28D9",
    valueProp: "v_diagnosed",
    labelProp: "lbl_diagnosed",
  },
  {
    id: "pendingFollowUp",
    label: "Pending",
    shortLabel: "Pending",
    unit: "cases",
    description: "Inmates awaiting referral, diagnosis, TB Tx, or ART action",
    ramp: ["#FEE2E2", "#FCA5A5", "#EF4444", "#B91C1C", "#7F1D1D"],
    accentHex: "#DC2626",
    valueProp: "v_pending",
    labelProp: "lbl_pending",
  },
  {
    id: "tbLinkagePct",
    label: "TB Treated",
    shortLabel: "TB Treated",
    unit: "%",
    description: "TB-diagnosed inmates initiated on TB treatment (count & %)",
    ramp: ["#FCE7F3", "#F9A8D4", "#FBBF24", "#34D399", "#047857"],
    accentHex: "#059669",
    isPercent: true,
    valueProp: "v_tbLinkPct",
    labelProp: "lbl_tbLink",
  },
  {
    id: "artLinkagePct",
    label: "ART Initiated",
    shortLabel: "ART Initiated",
    unit: "%",
    description: "HIV+ inmates initiated on ART (count & %)",
    ramp: ["#FFE4E6", "#FDA4AF", "#38BDF8", "#0284C7", "#0C4A6E"],
    accentHex: "#0284C7",
    isPercent: true,
    valueProp: "v_artLinkPct",
    labelProp: "lbl_artLink",
  },
] as const;

export function getGisMetricConfig(id: GisMetricId): GisMetricConfig {
  return GIS_METRICS.find((m) => m.id === id) || GIS_METRICS[0];
}

export function fmtIn(val: number): string {
  return Math.round(Number.isFinite(val) ? val : 0).toLocaleString("en-IN");
}

export function formatGisMetricValue(value: number, metric: GisMetricConfig): string {
  if (metric.isPercent) return `${Math.round(value)}%`;
  return fmtIn(value);
}

/**
 * Dual count + percentage label shown directly on map badges and tooltips
 * so users never see bare percentages without real counts.
 */
export function formatMetricBadge(node: GisMetricNodeLike, metricId: GisMetricId): string {
  switch (metricId) {
    case "screened":
      return fmtIn(node.screened);
    case "suspected":
      return `${fmtIn(node.suspected)} (${Math.round(node.suspectedPct)}%)`;
    case "diagnosedTotal":
      return fmtIn(node.diagnosedTotal);
    case "pendingFollowUp":
      return fmtIn(node.pendingFollowUp);
    case "tbLinkagePct":
      return `${fmtIn(node.tbTreatment)} (${Math.round(node.tbLinkagePct)}%)`;
    case "artLinkagePct":
      return `${fmtIn(node.artInitiated)} (${Math.round(node.artLinkagePct)}%)`;
  }
}

/** Richer numerator/denominator label for hover tooltips and drill-down drawer. */
export function formatMetricDetail(node: GisMetricNodeLike, metricId: GisMetricId): string {
  switch (metricId) {
    case "screened":
      return fmtIn(node.screened);
    case "suspected":
      return `${fmtIn(node.suspected)} / ${fmtIn(node.screened)} (${Math.round(node.suspectedPct)}%)`;
    case "diagnosedTotal": {
      const tb = node.tbDiagnosed ?? node.diagnosedTotal;
      const hiv = node.hivPositive ?? 0;
      return hiv > 0 ? `${fmtIn(node.diagnosedTotal)} (${fmtIn(tb)} TB · ${fmtIn(hiv)} HIV+)` : fmtIn(node.diagnosedTotal);
    }
    case "pendingFollowUp":
      return fmtIn(node.pendingFollowUp);
    case "tbLinkagePct": {
      const den = node.tbDiagnosed ?? node.diagnosedTotal;
      return `${fmtIn(node.tbTreatment)} / ${fmtIn(den)} (${Math.round(node.tbLinkagePct)}%)`;
    }
    case "artLinkagePct": {
      const den = node.hivPositive ?? 0;
      return `${fmtIn(node.artInitiated)} / ${fmtIn(den)} (${Math.round(node.artLinkagePct)}%)`;
    }
  }
}

export function interpolateRampColor(
  value: number,
  maxVal: number,
  metric: GisMetricConfig
): string {
  const safeMax = metric.isPercent ? 100 : Math.max(1, maxVal);
  const ratio = Math.max(0, Math.min(1, value / safeMax));
  const idx = Math.min(metric.ramp.length - 1, Math.floor(ratio * metric.ramp.length));
  return metric.ramp[idx];
}

/**
 * Computes the 95th percentile of positive values so a single high-volume state (e.g. MP)
 * never washes out smaller states (e.g. GA, MN, MZ, UK) in heatmap density rendering.
 */
export function computeP95(values: readonly number[]): number {
  const positives = values.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (positives.length === 0) return 1;
  if (positives.length === 1) return positives[0];
  const pos = 0.95 * (positives.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const frac = pos - lo;
  return positives[lo] + (positives[hi] - positives[lo]) * frac;
}

/**
 * Log-normalized p95-clamped weight in [0, 1]: `Math.log1p(min(val, p95)) / Math.log1p(p95)`.
 */
export function computeLogNormalizedWeight(
  value: number,
  p95: number,
  isPercent = false
): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (isPercent) {
    return Math.max(0.05, Math.min(1, value / 100));
  }
  const safeP95 = Math.max(1, p95);
  const clamped = Math.min(value, safeP95);
  return Math.max(0.05, Math.min(1, Math.log1p(clamped) / Math.log1p(safeP95)));
}

/**
 * Mutually exclusive layer visibility map for instant 0ms switching across
 * DRAPED (`choropleth`), 3D BARS (`pillars`), and HEATMAP (`heatmap`).
 */
export function resolveLayerVisibilityMap(
  mode: GisRenderMode,
  options?: { showLabels?: boolean; isPm?: boolean }
): Record<string, "visible" | "none"> {
  const showLabels = options?.showLabels ?? true;
  const isPm = options?.isPm ?? true;
  const isDraped = mode === "choropleth";
  const isBars = mode === "pillars";
  const isHeat = mode === "heatmap";

  return {
    "hhxr-state-fill": isPm && isDraped ? "visible" : "none",
    "hhxr-state-outline": isPm ? "visible" : "none",
    "hhxr-state-hover": isPm ? "visible" : "none",
    "hhxr-state-bars": isPm && isBars ? "visible" : "none",
    "hhxr-state-labels": isPm && showLabels ? "visible" : "none",

    "hhxr-district-fill": isDraped ? "visible" : "none",
    "hhxr-district-outline": "visible",
    "hhxr-district-hover": "visible",
    "hhxr-district-bars": isBars ? "visible" : "none",
    "hhxr-district-labels": showLabels ? "visible" : "none",

    "hhxr-heatmap": isHeat ? "visible" : "none",
    "hhxr-hotspot-circles": isHeat ? "visible" : "none",
  };
}
