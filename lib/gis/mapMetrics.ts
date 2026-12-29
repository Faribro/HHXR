export type GisMetricId =
  | "pendingFollowUp"
  | "screened"
  | "suspectedPct"
  | "diagnosedTotal"
  | "tbLinkagePct"
  | "artLinkagePct";

export interface GisMetricConfig {
  id: GisMetricId;
  label: string;
  shortLabel: string;
  unit: string;
  description: string;
  ramp: [string, string, string, string, string]; // low -> high
  accentHex: string;
  isPercent?: boolean;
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
    id: "pendingFollowUp",
    label: "Pending Follow-Up",
    shortLabel: "Pending",
    unit: "cases",
    description: "Inmates awaiting referral, diagnosis, TB Tx, or ART action",
    ramp: ["#FEE2E2", "#FCA5A5", "#EF4444", "#B91C1C", "#7F1D1D"],
    accentHex: "#DC2626",
  },
  {
    id: "screened",
    label: "Total Screened",
    shortLabel: "Screened",
    unit: "inmates",
    description: "Baseline screening volume captured in facility registers",
    ramp: ["#DBEAFE", "#93C5FD", "#3B82F6", "#1D4ED8", "#1E3A8A"],
    accentHex: "#1D4ED8",
  },
  {
    id: "suspectedPct",
    label: "Suspected %",
    shortLabel: "Suspect %",
    unit: "%",
    description: "Share of screened inmates flagged as presumptive TB",
    ramp: ["#FEF9C3", "#FDE047", "#F59E0B", "#D97706", "#92400E"],
    accentHex: "#D97706",
    isPercent: true,
  },
  {
    id: "diagnosedTotal",
    label: "TB / HIV Diagnosed",
    shortLabel: "Diagnosed",
    unit: "cases",
    description: "Confirmed TB+ and/or HIV+ diagnoses",
    ramp: ["#EDE9FE", "#C4B5FD", "#8B5CF6", "#6D28D9", "#4C1D95"],
    accentHex: "#6D28D9",
  },
  {
    id: "tbLinkagePct",
    label: "TB Linkage %",
    shortLabel: "TB Link %",
    unit: "%",
    description: "TB-diagnosed inmates initiated on TB treatment",
    ramp: ["#FCE7F3", "#F9A8D4", "#FBBF24", "#34D399", "#047857"],
    accentHex: "#059669",
    isPercent: true,
  },
  {
    id: "artLinkagePct",
    label: "ART Linkage %",
    shortLabel: "ART Link %",
    unit: "%",
    description: "HIV+ inmates initiated on ART",
    ramp: ["#FFE4E6", "#FDA4AF", "#38BDF8", "#0284C7", "#0C4A6E"],
    accentHex: "#0284C7",
    isPercent: true,
  },
] as const;

export function getGisMetricConfig(id: GisMetricId): GisMetricConfig {
  return GIS_METRICS.find((m) => m.id === id) || GIS_METRICS[0];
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

export function formatGisMetricValue(value: number, metric: GisMetricConfig): string {
  if (metric.isPercent) return `${Math.round(value)}%`;
  return Math.round(value).toLocaleString("en-IN");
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
