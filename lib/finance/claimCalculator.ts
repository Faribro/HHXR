export const FINANCE_CATEGORIES = [
  "TA",
  "DA",
  "Hotel",
  "Stationery",
  "Local Conveyance",
  "Other",
] as const;

export type FinanceCategory = (typeof FINANCE_CATEGORIES)[number];

export interface FinanceLineItem {
  index: number; // 1-based receipt number
  vendor: string;
  billDate: string; // YYYY-MM-DD or ""
  billNo: string;
  category: FinanceCategory;
  baseAmountPaise: number;
  gstAmountPaise: number;
  totalAmountPaise: number;
  confidence: number;
  needsManualAmount: boolean;
  notes?: string;
  mediaId?: string;
  mimeType?: string;
  manualEntry?: boolean;
}

export interface ClaimTotalsSummary {
  itemCount: number;
  totalBasePaise: number;
  totalGstPaise: number;
  grandTotalPaise: number;
  byCategoryPaise: Record<FinanceCategory, number>;
  unresolvedCount: number;
  grandTotalFormatted: string;
  grandTotalWords: string;
}

export function rupeesToPaise(rupees: number): number {
  if (!Number.isFinite(rupees) || rupees < 0) return 0;
  return Math.round(rupees * 100);
}

export function paiseToRupeesNumber(paise: number): number {
  return Math.round(paise) / 100;
}

export function formatInr(paise: number, withSymbol = true): string {
  const safe = Math.round(Number.isFinite(paise) ? paise : 0);
  const abs = Math.abs(safe);
  const rupees = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  const formattedRupees = rupees.toLocaleString("en-IN");
  const sign = safe < 0 ? "-" : "";
  return `${sign}${withSymbol ? "₹" : ""}${formattedRupees}.${frac}`;
}

export function formatInrAscii(paise: number): string {
  return `INR ${formatInr(paise, false)}`;
}

const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];
const TENS = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety",
];

function twoDigitsToWords(n: number): string {
  if (n < 20) return ONES[n] || "";
  const t = Math.floor(n / 10);
  const o = n % 10;
  return `${TENS[t]}${o > 0 ? ` ${ONES[o]}` : ""}`;
}

function intToIndianWords(num: number): string {
  if (num === 0) return "Zero";
  let n = Math.floor(Math.abs(num));
  const parts: string[] = [];

  const crore = Math.floor(n / 10_000_000);
  if (crore > 0) {
    parts.push(`${intToIndianWords(crore)} Crore`);
    n %= 10_000_000;
  }
  const lakh = Math.floor(n / 100_000);
  if (lakh > 0) {
    parts.push(`${twoDigitsToWords(lakh)} Lakh`);
    n %= 100_000;
  }
  const thousand = Math.floor(n / 1000);
  if (thousand > 0) {
    parts.push(`${twoDigitsToWords(thousand)} Thousand`);
    n %= 1000;
  }
  const hundred = Math.floor(n / 100);
  if (hundred > 0) {
    parts.push(`${ONES[hundred]} Hundred`);
    n %= 100;
  }
  if (n > 0) {
    parts.push(twoDigitsToWords(n));
  }
  return parts.join(" ");
}

/**
 * Exact Indian English amount-in-words for print-ready finance vouchers.
 */
export function paiseToWordsInr(paise: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(paise) ? paise : 0));
  const rupees = Math.floor(safe / 100);
  const remPaise = safe % 100;
  if (remPaise === 0) {
    return `Rupees ${intToIndianWords(rupees)} Only`;
  }
  return `Rupees ${intToIndianWords(rupees)} and ${twoDigitsToWords(remPaise)} Paise Only`;
}

export function normalizeFinanceCategory(raw: string | undefined | null): FinanceCategory {
  const s = String(raw || "").trim().toLowerCase();
  if (/hotel|stay|lodg|room|resort|guest\s*house/.test(s)) return "Hotel";
  if (/stationer|print|xerox|photocopy|pen|paper|notebook|folder|banner|marker/.test(s)) return "Stationery";
  if (/local|auto|taxi|cab|uber|ola|metro|rapido|rickshaw|conveyance/.test(s)) return "Local Conveyance";
  if (/^da\b|daily\s*allowance|per\s*diem|meal|food|lunch|dinner|breakfast/.test(s)) return "DA";
  if (/^ta\b|travel|flight|airline|indigo|air\s*india|vistara|train|irctc|rail|bus|ticket/.test(s)) return "TA";
  return "Other";
}

export function calculateClaimTotals(items: readonly FinanceLineItem[]): ClaimTotalsSummary {
  const byCategoryPaise: Record<FinanceCategory, number> = {
    TA: 0,
    DA: 0,
    Hotel: 0,
    Stationery: 0,
    "Local Conveyance": 0,
    Other: 0,
  };
  let totalBasePaise = 0;
  let totalGstPaise = 0;
  let grandTotalPaise = 0;
  let unresolvedCount = 0;

  for (const item of items) {
    const base = Math.max(0, Math.round(item.baseAmountPaise));
    const gst = Math.max(0, Math.round(item.gstAmountPaise));
    const total = Math.max(0, Math.round(item.totalAmountPaise));
    totalBasePaise += base;
    totalGstPaise += gst;
    grandTotalPaise += total;
    byCategoryPaise[item.category] += total;
    if (item.needsManualAmount || total <= 0) {
      unresolvedCount += 1;
    }
  }

  return {
    itemCount: items.length,
    totalBasePaise,
    totalGstPaise,
    grandTotalPaise,
    byCategoryPaise,
    unresolvedCount,
    grandTotalFormatted: formatInr(grandTotalPaise),
    grandTotalWords: paiseToWordsInr(grandTotalPaise),
  };
}

function reindex(items: FinanceLineItem[]): FinanceLineItem[] {
  return items.map((it, i) => ({ ...it, index: i + 1 }));
}

export function updateItemAmount(
  items: readonly FinanceLineItem[],
  itemIndex1Based: number,
  newRupees: number
): FinanceLineItem[] | null {
  if (itemIndex1Based < 1 || itemIndex1Based > items.length || newRupees <= 0) {
    return null;
  }
  const paise = rupeesToPaise(newRupees);
  return items.map((it, i) =>
    i + 1 === itemIndex1Based
      ? {
          ...it,
          baseAmountPaise: paise,
          gstAmountPaise: 0,
          totalAmountPaise: paise,
          needsManualAmount: false,
          confidence: 1,
        }
      : { ...it }
  );
}

export function updateItemCategory(
  items: readonly FinanceLineItem[],
  itemIndex1Based: number,
  category: FinanceCategory
): FinanceLineItem[] | null {
  if (itemIndex1Based < 1 || itemIndex1Based > items.length) return null;
  return items.map((it, i) =>
    i + 1 === itemIndex1Based ? { ...it, category } : { ...it }
  );
}

export function removeItem(
  items: readonly FinanceLineItem[],
  itemIndex1Based: number
): FinanceLineItem[] | null {
  if (itemIndex1Based < 1 || itemIndex1Based > items.length) return null;
  return reindex(items.filter((_, i) => i + 1 !== itemIndex1Based));
}

export function addManualItem(
  items: readonly FinanceLineItem[],
  input: {
    vendor: string;
    rupees: number;
    category: FinanceCategory;
    billDate?: string;
    notes?: string;
  }
): FinanceLineItem[] {
  const paise = rupeesToPaise(input.rupees);
  return reindex([
    ...items,
    {
      index: items.length + 1,
      vendor: input.vendor.trim().slice(0, 80) || "Manual Expense",
      billDate: input.billDate || "",
      billNo: "MANUAL",
      category: input.category,
      baseAmountPaise: paise,
      gstAmountPaise: 0,
      totalAmountPaise: paise,
      confidence: 1,
      needsManualAmount: paise <= 0,
      notes: input.notes?.trim().slice(0, 120),
      manualEntry: true,
    },
  ]);
}
