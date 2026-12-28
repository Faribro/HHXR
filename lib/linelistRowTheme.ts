export type InmateRowThemeKey =
  | "TX_INITIATED"
  | "DIAGNOSED"
  | "REFERRED"
  | "SUSPECTED"
  | "NORMAL";

export interface InmateRowTheme {
  key: InmateRowThemeKey;
  label: string;
  rowBgClass: string;
  rowHoverClass: string;
  rowBgHex: string;
  rowHoverHex: string;
  insetStripeClass: string;
  rowClass: string;
  stageAccentHex: string;
  filledSegments: 1 | 2 | 3 | 4 | 5;
  legendClass: string;
  swatchHex: string;
}

export interface InmateRowThemeInput {
  isSuspected?: boolean;
  cxrResult?: string | null;
  referredDate?: string | null;
  referralStatus?: string | null;
  isTbPositive?: boolean;
  isHivPositive?: boolean;
  diagnosisResult?: string | null;
  tbTxInitiated?: boolean;
  artInitiated?: boolean;
  tbTxDate?: string | null;
  artDate?: string | null;
}

export const INMATE_ROW_THEMES: Readonly<Record<InmateRowThemeKey, InmateRowTheme>> = {
  TX_INITIATED: {
    key: "TX_INITIATED",
    label: "Tx Initiated",
    rowBgClass: "bg-[#DCFCE7]",
    rowHoverClass: "hover:bg-[#BBF7D0]",
    rowBgHex: "#DCFCE7",
    rowHoverHex: "#BBF7D0",
    insetStripeClass: "shadow-[inset_4px_0_0_#15803D]",
    rowClass: "bg-[#DCFCE7] hover:bg-[#BBF7D0] shadow-[inset_4px_0_0_#15803D]",
    stageAccentHex: "#15803D",
    filledSegments: 5,
    legendClass: "bg-[#DCFCE7] border-[#15803D] text-[#14532D]",
    swatchHex: "#15803D",
  },
  DIAGNOSED: {
    key: "DIAGNOSED",
    label: "Diagnosed",
    rowBgClass: "bg-[#FFE4E6]",
    rowHoverClass: "hover:bg-[#FECDD3]",
    rowBgHex: "#FFE4E6",
    rowHoverHex: "#FECDD3",
    insetStripeClass: "shadow-[inset_4px_0_0_#E11D48]",
    rowClass: "bg-[#FFE4E6] hover:bg-[#FECDD3] shadow-[inset_4px_0_0_#E11D48]",
    stageAccentHex: "#E11D48",
    filledSegments: 4,
    legendClass: "bg-[#FFE4E6] border-[#E11D48] text-[#9F1239]",
    swatchHex: "#E11D48",
  },
  REFERRED: {
    key: "REFERRED",
    label: "Referred",
    rowBgClass: "bg-[#E0F2FE]",
    rowHoverClass: "hover:bg-[#BAE6FD]",
    rowBgHex: "#E0F2FE",
    rowHoverHex: "#BAE6FD",
    insetStripeClass: "shadow-[inset_4px_0_0_#0284C7]",
    rowClass: "bg-[#E0F2FE] hover:bg-[#BAE6FD] shadow-[inset_4px_0_0_#0284C7]",
    stageAccentHex: "#0284C7",
    filledSegments: 3,
    legendClass: "bg-[#E0F2FE] border-[#0284C7] text-[#075985]",
    swatchHex: "#0284C7",
  },
  SUSPECTED: {
    key: "SUSPECTED",
    label: "Suspected",
    rowBgClass: "bg-[#FEF9C3]",
    rowHoverClass: "hover:bg-[#FEF08A]",
    rowBgHex: "#FEF9C3",
    rowHoverHex: "#FEF08A",
    insetStripeClass: "shadow-[inset_4px_0_0_#D97706]",
    rowClass: "bg-[#FEF9C3] hover:bg-[#FEF08A] shadow-[inset_4px_0_0_#D97706]",
    stageAccentHex: "#D97706",
    filledSegments: 2,
    legendClass: "bg-[#FEF9C3] border-[#D97706] text-[#92400E]",
    swatchHex: "#D97706",
  },
  NORMAL: {
    key: "NORMAL",
    label: "Normal",
    rowBgClass: "bg-[#ECFDF5]",
    rowHoverClass: "hover:bg-[#D1FAE5]",
    rowBgHex: "#ECFDF5",
    rowHoverHex: "#D1FAE5",
    insetStripeClass: "shadow-[inset_4px_0_0_#10B981]",
    rowClass: "bg-[#ECFDF5] hover:bg-[#D1FAE5] shadow-[inset_4px_0_0_#10B981]",
    stageAccentHex: "#10B981",
    filledSegments: 1,
    legendClass: "bg-[#ECFDF5] border-[#10B981] text-[#065F46]",
    swatchHex: "#10B981",
  },
};

export const INMATE_ROW_LEGEND_ORDER: readonly InmateRowThemeKey[] = [
  "NORMAL",
  "SUSPECTED",
  "REFERRED",
  "DIAGNOSED",
  "TX_INITIATED",
];

function isNonEmpty(val?: string | null): boolean {
  return Boolean(val && val.trim() && val.trim() !== "—" && val.trim() !== "-");
}

/**
 * Pure deterministic stage-to-color resolver evaluated top-to-bottom.
 * Clinical safety rule: TB+ & HIV+ co-infected inmate with TB Tx initiated
 * but ART still pending MUST resolve to `DIAGNOSED` (#FFE4E6 light red).
 */
export function resolveInmateRowTheme(record: InmateRowThemeInput): InmateRowTheme {
  const dxText = (record.diagnosisResult || "").toUpperCase();
  const tbPos = Boolean(record.isTbPositive || /TB\+|TB\s*POS/.test(dxText));
  const hivPos = Boolean(record.isHivPositive || /HIV\+|HIV\s*POS|REACTIVE/.test(dxText));
  const tbTxDone = Boolean(record.tbTxInitiated || isNonEmpty(record.tbTxDate));
  const artDone = Boolean(record.artInitiated || isNonEmpty(record.artDate));

  if (tbPos || hivPos) {
    const requiredTbSatisfied = !tbPos || tbTxDone;
    const requiredArtSatisfied = !hivPos || artDone;
    if (requiredTbSatisfied && requiredArtSatisfied) {
      return INMATE_ROW_THEMES.TX_INITIATED;
    }
    return INMATE_ROW_THEMES.DIAGNOSED;
  }

  const refText = (record.referralStatus || "").toLowerCase();
  if (isNonEmpty(record.referredDate) || refText === "referred" || refText === "completed") {
    return INMATE_ROW_THEMES.REFERRED;
  }

  const cxrText = (record.cxrResult || "").toLowerCase();
  if (
    record.isSuspected ||
    cxrText.includes("suspect") ||
    cxrText.includes("presumptive") ||
    cxrText.includes("abnormal")
  ) {
    return INMATE_ROW_THEMES.SUSPECTED;
  }

  return INMATE_ROW_THEMES.NORMAL;
}

/**
 * Computes live bucket counts strictly from `resolveInmateRowTheme`.
 * Guarantees `NORMAL + SUSPECTED + REFERRED + DIAGNOSED + TX_INITIATED === all`.
 */
export function computeInmateThemeCounts(
  records: readonly InmateRowThemeInput[]
): Record<InmateRowThemeKey | "ALL", number> {
  const counts: Record<InmateRowThemeKey | "ALL", number> = {
    ALL: records.length,
    NORMAL: 0,
    SUSPECTED: 0,
    REFERRED: 0,
    DIAGNOSED: 0,
    TX_INITIATED: 0,
  };
  for (const r of records) {
    const k = resolveInmateRowTheme(r).key;
    counts[k] += 1;
  }
  return counts;
}
