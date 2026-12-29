import type { StateSummaryRow } from "../types/hhxr.ts";
import { clampPct, fromCascadeKpis } from "./metrics/cascadeMetrics.ts";

export type PmSortKey =
  | "name"
  | "screened"
  | "suspected"
  | "referred"
  | "diagnosed"
  | "tbLinkage"
  | "artLinkage"
  | "pendingFollowUp";

export type SortDirection = "asc" | "desc";

export interface ConsolidatedTotals {
  totalStates: number;
  screened: number;
  suspected: number; // Canonical Car 02: isPresumptive || isReferred
  referred: number; // Canonical Car 03: documented referrals (isReferred && (referralDate || referralFacility))
  diagnosed: number;
  pendingFollowUp: number;
  tbNum: number;
  tbDenom: number;
  tbLinkagePct: number | null;
  artNum: number;
  artDenom: number;
  artLinkagePct: number | null;
  trackersLinkedCount: number;
}

export type LinkageTone = "emerald" | "amber" | "muted";

export function getLinkageTone(pct: number | null | undefined): LinkageTone {
  if (pct === null || pct === undefined || Number.isNaN(pct) || pct <= 0) {
    return "muted";
  }
  if (pct >= 80) return "emerald";
  return "amber";
}

const STATE_BADGE_COLORS: Record<string, string> = {
  BR: "#E0F2FE",
  CG: "#D1FAE5",
  GJ: "#FEF3C7",
  MP: "#FFE4E6",
  MH: "#EDE9FE",
  UK: "#CCFBF1",
  GA: "#FCE7F3",
  JK: "#E0E7FF",
  MN: "#ECFCCB",
  MZ: "#FFEDD5",
};

const FALLBACK_BADGE_COLORS = ["#FCE7F3", "#E0E7FF", "#ECFCCB", "#FFEDD5"] as const;

export function getStateBadgeColor(code: string): string {
  const upper = code.trim().toUpperCase();
  if (STATE_BADGE_COLORS[upper]) return STATE_BADGE_COLORS[upper];
  let hash = 0;
  for (let i = 0; i < upper.length; i++) {
    hash = (hash * 31 + upper.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_BADGE_COLORS[hash % FALLBACK_BADGE_COLORS.length]!;
}

export function filterAndSortStateRows(
  rows: readonly StateSummaryRow[],
  options: {
    selectedStateCode?: string;
    searchQuery?: string;
    pendingOnly?: boolean;
    sortKey?: PmSortKey;
    sortDir?: SortDirection;
  }
): StateSummaryRow[] {
  const {
    selectedStateCode = "ALL",
    searchQuery = "",
    pendingOnly = false,
    sortKey = "name",
    sortDir = "asc",
  } = options;

  const q = searchQuery.trim().toLowerCase();

  const filtered = rows.filter((row) => {
    if (selectedStateCode !== "ALL" && row.code !== selectedStateCode) {
      return false;
    }
    if (pendingOnly && row.kpis.pendingFollowUp <= 0) {
      return false;
    }
    if (q) {
      const nameMatch = row.name.toLowerCase().includes(q);
      const codeMatch = row.code.toLowerCase().includes(q);
      if (!nameMatch && !codeMatch) return false;
    }
    return true;
  });

  const dir = sortDir === "asc" ? 1 : -1;
  return filtered.slice().sort((a, b) => {
    switch (sortKey) {
      case "screened":
        return (a.kpis.screened - b.kpis.screened) * dir || a.name.localeCompare(b.name);
      case "suspected":
        return (
          (fromCascadeKpis(a.kpis).suspected - fromCascadeKpis(b.kpis).suspected) * dir ||
          a.name.localeCompare(b.name)
        );
      case "referred":
        return (
          (fromCascadeKpis(a.kpis).referred - fromCascadeKpis(b.kpis).referred) * dir ||
          a.name.localeCompare(b.name)
        );
      case "diagnosed":
        return (a.kpis.diagnosedTotal - b.kpis.diagnosedTotal) * dir || a.name.localeCompare(b.name);
      case "tbLinkage":
        return (a.kpis.tbLinkagePct - b.kpis.tbLinkagePct) * dir || a.name.localeCompare(b.name);
      case "artLinkage":
        return (a.kpis.artLinkagePct - b.kpis.artLinkagePct) * dir || a.name.localeCompare(b.name);
      case "pendingFollowUp":
        return (a.kpis.pendingFollowUp - b.kpis.pendingFollowUp) * dir || a.name.localeCompare(b.name);
      case "name":
      default:
        return a.name.localeCompare(b.name) * dir;
    }
  });
}

export function computeConsolidatedTotals(
  rows: readonly StateSummaryRow[]
): ConsolidatedTotals {
  let screened = 0;
  let suspected = 0;
  let referred = 0;
  let diagnosed = 0;
  let pendingFollowUp = 0;
  let tbNum = 0;
  let tbDenom = 0;
  let artNum = 0;
  let artDenom = 0;
  let trackersLinkedCount = 0;

  for (const row of rows) {
    const m = fromCascadeKpis(row.kpis);
    screened += m.screened;
    suspected += m.suspected;
    referred += m.referred;
    diagnosed += m.diagnosedTotal;
    pendingFollowUp += m.pendingFollowUp;
    tbNum += m.tbTreatmentInitiated;
    tbDenom += m.diagnosedTb;
    artNum += m.artInitiated;
    artDenom += m.diagnosedHiv;
    if (row.pcTrackerUrl && row.spmTrackerUrl) {
      trackersLinkedCount += 1;
    }
  }

  return {
    totalStates: rows.length,
    screened,
    suspected,
    referred,
    diagnosed,
    pendingFollowUp,
    tbNum,
    tbDenom,
    tbLinkagePct: tbDenom > 0 ? clampPct(tbNum, tbDenom, 1) : null,
    artNum,
    artDenom,
    artLinkagePct: artDenom > 0 ? clampPct(artNum, artDenom, 1) : null,
    trackersLinkedCount,
  };
}

function csvEscape(value: string | number): string {
  const s = String(value);
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildPmBreakdownCsv(
  rows: readonly StateSummaryRow[],
  totals: ConsolidatedTotals
): string {
  const header = [
    "State",
    "Code",
    "Screened",
    "Suspected",
    "Referred",
    "Diagnosed",
    "TB Linkage %",
    "ART Linkage %",
    "Pending Follow-Up",
    "PC Tracker Linked",
    "SPM & M&E Tracker Linked",
  ];

  const lines = [header.join(",")];
  for (const row of rows) {
    const m = fromCascadeKpis(row.kpis);
    lines.push(
      [
        csvEscape(row.name),
        csvEscape(row.code),
        m.screened,
        m.suspected,
        m.referred,
        m.diagnosedTotal,
        `${Math.round(m.tbLinkagePct)}%`,
        `${Math.round(m.artLinkagePct)}%`,
        m.pendingFollowUp,
        row.pcTrackerUrl ? "YES" : "NO",
        row.spmTrackerUrl ? "YES" : "NO",
      ].join(",")
    );
  }

  lines.push(
    [
      csvEscape(`CONSOLIDATED TOTAL (${totals.totalStates} STATES)`),
      "ALL",
      totals.screened,
      totals.suspected,
      totals.referred,
      totals.diagnosed,
      totals.tbLinkagePct !== null ? `${Math.round(totals.tbLinkagePct)}%` : "-",
      totals.artLinkagePct !== null ? `${Math.round(totals.artLinkagePct)}%` : "-",
      totals.pendingFollowUp,
      "",
      `${totals.trackersLinkedCount}/${totals.totalStates}`,
    ].join(",")
  );

  return lines.join("\n");
}
