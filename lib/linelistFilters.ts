export const BLANK_LABEL = "(Blank / —)";

export type FilterableColumnKey =
  | "inmateId"
  | "patient"
  | "facility"
  | "stage"
  | "screening"
  | "referral"
  | "diagnosis"
  | "tbTx"
  | "art";

export type ColumnFilterState = Partial<Record<FilterableColumnKey, string[]>>;

export interface FilterableInmateLike {
  inmateId: string;
  patientName: string;
  age: string;
  sex: string;
  prisonFacility: string;
  cxrResult: string;
  isPresumptive: boolean;
  isReferred: boolean;
  referralFacility: string;
  testResult: string;
  diagnosisResult: string;
  isTbDiagnosed: boolean;
  isHivPositive: boolean;
  isTbTreatmentInitiated: boolean;
  isArtInitiated: boolean;
  derivedStatus: string;
}

export interface FacetedOption {
  value: string;
  count: number;
}

function getStageFacetLabel(r: FilterableInmateLike): string {
  if (r.isArtInitiated) return "ART Initiated";
  if (r.isTbTreatmentInitiated && r.isHivPositive) return "Pending ART";
  if (r.isTbTreatmentInitiated) return "TB Tx Initiated";
  if (r.isHivPositive && !r.isTbDiagnosed) return "Pending ART";
  if (r.isTbDiagnosed) return "Pending TB Tx";
  const hasDx = Boolean(
    r.diagnosisResult && !/^(pending|awaited|n\/a|-)?$/i.test(r.diagnosisResult.trim())
  );
  if (hasDx) return "Diagnosed";
  if (r.isPresumptive && r.isReferred) return "Referred";
  if (r.isPresumptive && !r.isReferred) return "Pending Referral";
  return "Screened Only";
}

/** Returns clean human-readable facet value for each filterable column. */
export function getColumnFacetValue(
  r: FilterableInmateLike,
  col: FilterableColumnKey
): string {
  switch (col) {
    case "inmateId":
      return (r.inmateId || "").trim() || BLANK_LABEL;

    case "patient": {
      const meta = [r.age, r.sex].filter(Boolean).join(" ").trim();
      const name = (r.patientName || "").trim();
      if (!name) return BLANK_LABEL;
      return meta ? `${name} (${meta})` : name;
    }

    case "facility":
      return (r.prisonFacility || "").trim() || BLANK_LABEL;

    case "stage":
      return getStageFacetLabel(r);

    case "screening":
      if (r.cxrResult === "Presumptive") return "Suspected TB";
      return (r.cxrResult || "").trim() || "Normal";

    case "referral":
      if (r.isReferred && r.referralFacility.trim()) return r.referralFacility.trim();
      if (r.isPresumptive && !r.isReferred) return "Pending";
      return BLANK_LABEL;

    case "diagnosis": {
      if (r.isTbDiagnosed && r.isHivPositive) return "TB+ & HIV+";
      if (r.isTbDiagnosed) return "TB+";
      if (r.isHivPositive) return "HIV+";
      const dxPending =
        r.isPresumptive &&
        r.isReferred &&
        (!r.testResult ||
          /pending|awaited/i.test(r.testResult) ||
          r.derivedStatus === "pending_diagnosis");
      if (dxPending) return "Pending";
      return BLANK_LABEL;
    }

    case "tbTx":
      if (r.isTbTreatmentInitiated) return "Initiated";
      if (r.isTbDiagnosed) return "Pending";
      return BLANK_LABEL;

    case "art":
      if (r.isArtInitiated) return "Initiated";
      if (r.isHivPositive) return "Pending";
      return BLANK_LABEL;
  }
}

/**
 * OR logic within one column, AND logic across multiple columns.
 * Pass `excludeCol` when computing faceted option counts for that column.
 */
export function matchesColumnFilters(
  r: FilterableInmateLike,
  filters: ColumnFilterState,
  excludeCol?: FilterableColumnKey
): boolean {
  for (const key of Object.keys(filters) as FilterableColumnKey[]) {
    if (key === excludeCol) continue;
    const selected = filters[key];
    if (!selected || selected.length === 0) continue;
    const val = getColumnFacetValue(r, key);
    if (!selected.includes(val)) return false;
  }
  return true;
}

/**
 * Computes sorted faceted options for `col`:
 * - Lists every distinct value present in `baseRows` (so selected zero-count items remain toggleable).
 * - Counts reflect rows matching all OTHER active column filters.
 * - Keeps `(Blank / —)` sorted at the bottom.
 */
export function getFacetedOptions(
  baseRows: readonly FilterableInmateLike[],
  col: FilterableColumnKey,
  activeFilters: ColumnFilterState
): FacetedOption[] {
  const counts = new Map<string, number>();

  for (const r of baseRows) {
    const v = getColumnFacetValue(r, col);
    if (!counts.has(v)) counts.set(v, 0);
  }

  for (const r of baseRows) {
    if (!matchesColumnFilters(r, activeFilters, col)) continue;
    const v = getColumnFacetValue(r, col);
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }

  return [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => {
      if (a.value === BLANK_LABEL) return 1;
      if (b.value === BLANK_LABEL) return -1;
      return a.value.localeCompare(b.value);
    });
}

export function countActiveColumnFilters(filters: ColumnFilterState): number {
  let total = 0;
  for (const key of Object.keys(filters) as FilterableColumnKey[]) {
    if ((filters[key]?.length ?? 0) > 0) total += 1;
  }
  return total;
}

export type RowHighlightTier = "art" | "tb_tx" | "diagnosed" | "suspected" | "screened";

export interface RowHighlightStyle {
  tier: RowHighlightTier;
  stripeColor: string;
  stripeWidthPx: number;
  rowBgClass: string;
  rowHoverClass: string;
}

const ROW_HIGHLIGHT_MAP: Record<RowHighlightTier, RowHighlightStyle> = {
  art: {
    tier: "art",
    stripeColor: "#16A34A",
    stripeWidthPx: 3,
    rowBgClass: "bg-[#DCFCE7]/55",
    rowHoverClass: "group-hover:bg-[#BBF7D0]/60",
  },
  tb_tx: {
    tier: "tb_tx",
    stripeColor: "#0EA5E9",
    stripeWidthPx: 3,
    rowBgClass: "bg-[#E0F2FE]/55",
    rowHoverClass: "group-hover:bg-[#BAE6FD]/60",
  },
  diagnosed: {
    tier: "diagnosed",
    stripeColor: "#DC2626",
    stripeWidthPx: 3,
    rowBgClass: "bg-[#FEE2E2]/55",
    rowHoverClass: "group-hover:bg-[#FECACA]/65",
  },
  suspected: {
    tier: "suspected",
    stripeColor: "#D97706",
    stripeWidthPx: 3,
    rowBgClass: "bg-[#FEF3C7]/60",
    rowHoverClass: "group-hover:bg-[#FDE68A]/65",
  },
  screened: {
    tier: "screened",
    stripeColor: "#1E3A8A",
    stripeWidthPx: 3,
    rowBgClass: "bg-[#EFF6FF]/45",
    rowHoverClass: "group-hover:bg-[#DBEAFE]/55",
  },
};

/**
 * Computes highest-priority clinical cascade row highlight tier:
 * 1) ART Initiated -> Soft Mint (#16A34A)
 * 2) TB Tx Initiated -> Soft Sky (#0EA5E9)
 * 3) Diagnosed (TB+/HIV+/Pending Tx) -> Soft Rose (#DC2626)
 * 4) Suspected / Pending Referral -> Soft Amber (#D97706)
 * 5) Screened Only (Normal) -> Clean Slate-Navy (#1E3A8A)
 */
export function getRowHighlightTier(r: FilterableInmateLike): RowHighlightStyle {
  if (r.isArtInitiated) return ROW_HIGHLIGHT_MAP.art;
  if (r.isTbTreatmentInitiated) return ROW_HIGHLIGHT_MAP.tb_tx;
  if (r.isTbDiagnosed || r.isHivPositive) return ROW_HIGHLIGHT_MAP.diagnosed;
  if (r.isPresumptive) return ROW_HIGHLIGHT_MAP.suspected;
  return ROW_HIGHLIGHT_MAP.screened;
}
