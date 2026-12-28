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
