import ExcelJS from "exceljs";
import { getSharedDriveAccessToken } from "../googleDriveAuth.ts";
import type { CanonicalCascadeMetrics } from "../metrics/cascadeMetrics.ts";
import { normalizeGeoToken } from "../whatsapp/reconciliationEngine.ts";
import type { StateReconciliationSummary } from "../whatsapp/reconciliationEngine.ts";

export type ExcelReportType = "hhxr_cascade" | "pocs_compilation";
export type ExcelExportView = "standard" | "facility_distribution";

export interface FacilityBacklogExportRow {
  stateCode: string;
  district: string;
  facility: string;
  pendingReferral: number;
  overdue3d: number;
  missingDate: number;
  topRemarkCategory: string;
}

export interface StateExportBundle {
  stateCode: string;
  stateName: string;
  metrics: CanonicalCascadeMetrics;
  reconciliation: StateReconciliationSummary;
  facilities: FacilityBacklogExportRow[];
}

export interface HhxrCascadeExportInput {
  reportType: "hhxr_cascade";
  scopeStates: string[];
  dateFrom?: string;
  dateTo?: string;
  title?: string;
  delivery?: "chat" | "email";
  view?: ExcelExportView;
  includeFacilityDistribution?: boolean;
  states: StateExportBundle[];
  nowMs?: number;
}

export interface PocsCompilationRow {
  stateCode: string;
  district: string;
  indicators: number[]; // length 18
}

export interface PocsCompilationExportInput {
  reportType: "pocs_compilation";
  scopeStates: string[];
  settingFilter?: "ALL" | "Prison" | "OCS" | "JH_CCI" | "DRC";
  dateFrom?: string;
  dateTo?: string;
  title?: string;
  delivery?: "chat" | "email";
  bySetting?: Partial<Record<"Prison" | "OCS" | "JH_CCI" | "DRC", PocsCompilationRow[]>>;
  sourceNotice?: string;
  nowMs?: number;
}

export type ExcelCompileInput = HhxrCascadeExportInput | PocsCompilationExportInput;

export interface ExcelCompileResult {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  sheets: string[];
  byteLength: number;
  durationMs: number;
}

export const XLSX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export const POCS_18_INDICATORS = [
  "IPC Reached",
  "STI/RTI Screened",
  "STI/RTI Diagnosed",
  "STI/RTI Treated",
  "HIV Tested",
  "HIV Reactive",
  "HIV Linked to ICTC",
  "ART Initiated",
  "Syphilis Screened",
  "Syphilis Reactive",
  "Syphilis Treated",
  "TB Screened",
  "TB Presumptive",
  "TB Referred",
  "TB Diagnosed",
  "ATT Initiated",
  "OST Screened",
  "OST Initiated",
] as const;

const NAVY_HEADER_ARGB = "FF1B365D";
const ZEBRA_FILL_ARGB = "FFF4F7FA";
const TOTAL_FILL_ARGB = "FFE6EDF5";
const BANNER_FILL_ARGB = "FFEEF3F8";

const AADHAAR_RE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b|\b\d{12}\b/;
const INDIAN_MOBILE_RE = /(?:\+91[\s-]?\d{5}[\s-]?\d{5}|\+91[\s-]?\d{10}|\b[6-9]\d{9}\b)/;
const FORBIDDEN_HEADER_RE = /\b(inmate\s*name|patient\s*name|father\s*name|aadhaar|mobile|phone\s*no|contact\s*no)\b/i;

function titleCaseClean(raw: string): string {
  const norm = normalizeGeoToken(raw);
  if (!norm) return "Unspecified";
  return norm
    .split(" ")
    .map((w) => (w.length > 0 ? w[0]!.toUpperCase() + w.slice(1) : w))
    .join(" ");
}

function formatIstStamp(nowMs: number): string {
  const ist = new Date(nowMs + 5.5 * 60 * 60 * 1000);
  const iso = ist.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} IST`;
}

function safeFileSlug(raw: string): string {
  return String(raw || "report")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48) || "report";
}

function styleBanner(ws: ExcelJS.Worksheet, cols: number, title: string, subtitle: string) {
  ws.mergeCells(1, 1, 1, cols);
  const c1 = ws.getCell(1, 1);
  c1.value = title;
  c1.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" }, name: "Calibri" };
  c1.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY_HEADER_ARGB } };
  c1.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  ws.getRow(1).height = 24;

  ws.mergeCells(2, 1, 2, cols);
  const c2 = ws.getCell(2, 1);
  c2.value = subtitle;
  c2.font = { italic: true, size: 9.5, color: { argb: "FF334155" }, name: "Calibri" };
  c2.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BANNER_FILL_ARGB } };
  c2.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  ws.getRow(2).height = 18;
}

function styleHeaderRow(row: ExcelJS.Row, colCount: number) {
  row.height = 22;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" }, name: "Calibri" };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY_HEADER_ARGB } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = {
      top: { style: "thin", color: { argb: "FF0F172A" } },
      bottom: { style: "medium", color: { argb: "FF0F172A" } },
      left: { style: "thin", color: { argb: "FF334155" } },
      right: { style: "thin", color: { argb: "FF334155" } },
    };
  }
}

function styleDataRow(row: ExcelJS.Row, colCount: number, isEven: boolean) {
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = { size: 10, color: { argb: "FF0F172A" }, name: "Calibri" };
    if (isEven) {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ZEBRA_FILL_ARGB } };
    }
    cell.border = {
      bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
      left: { style: "hair", color: { argb: "FFE2E8F0" } },
      right: { style: "hair", color: { argb: "FFE2E8F0" } },
    };
  }
}

function styleTotalRow(row: ExcelJS.Row, colCount: number) {
  row.height = 20;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = { bold: true, size: 10, color: { argb: "FF0F172A" }, name: "Calibri" };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: TOTAL_FILL_ARGB } };
    cell.border = {
      top: { style: "thin", color: { argb: "FF1B365D" } },
      bottom: { style: "double", color: { argb: "FF1B365D" } },
    };
  }
}

function autoFitColumns(ws: ExcelJS.Worksheet, minWidth = 10, maxWidth = 34) {
  ws.columns.forEach((col) => {
    let longest = minWidth;
    col.eachCell?.({ includeEmpty: false }, (cell) => {
      const v = cell.value;
      const text =
        v && typeof v === "object" && "result" in v
          ? String(v.result ?? "")
          : v && typeof v === "object" && "formula" in v
          ? "999,999"
          : String(v ?? "");
      if (text.length + 3 > longest) longest = text.length + 3;
    });
    col.width = Math.min(maxWidth, Math.max(minWidth, longest));
  });
}

function colLetter(colIdx1Based: number): string {
  let n = colIdx1Based;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/**
 * Deterministic Pre-Export Zero-PII Scrubber.
 * Walks every cell in every worksheet and throws `EXPORT_PII_BLOCKED` on forbidden headers,
 * Aadhaar-like 12-digit IDs, or Indian mobile numbers.
 */
export function assertZeroPiiExport(workbook: ExcelJS.Workbook): void {
  workbook.eachSheet((ws) => {
    ws.eachRow({ includeEmpty: false }, (row, rowNum) => {
      row.eachCell({ includeEmpty: false }, (cell, colNum) => {
        const raw = cell.value;
        if (raw === null || raw === undefined) return;
        const txt =
          typeof raw === "object" && "text" in raw
            ? String(raw.text ?? "")
            : typeof raw === "object" && "formula" in raw
            ? ""
            : String(raw);
        if (!txt) return;
        if (FORBIDDEN_HEADER_RE.test(txt)) {
          throw new Error(`EXPORT_PII_BLOCKED: Forbidden header/field in ${ws.name} R${rowNum}C${colNum}`);
        }
        if (AADHAAR_RE.test(txt)) {
          throw new Error(`EXPORT_PII_BLOCKED: Aadhaar pattern detected in ${ws.name} R${rowNum}C${colNum}`);
        }
        if (INDIAN_MOBILE_RE.test(txt)) {
          throw new Error(`EXPORT_PII_BLOCKED: Mobile number detected in ${ws.name} R${rowNum}C${colNum}`);
        }
      });
    });
  });
}

function buildHhxrCascadeWorkbook(input: HhxrCascadeExportInput, nowMs: number): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = "SAMADHAAN HHXR";
  wb.created = new Date(nowMs);
  const stamp = formatIstStamp(nowMs);
  const scopeLabel = input.scopeStates.length === 8 ? "National (8 States)" : input.scopeStates.join(", ");
  const dateLabel =
    input.dateFrom || input.dateTo
      ? `${input.dateFrom || "Start"} to ${input.dateTo || "Latest"}`
      : "All Program Dates";
  const bannerMeta = `Scope: ${scopeLabel} | Range: ${dateLabel} | Generated: ${stamp} | Template v1.0 | Zero-PII Aggregate`;

  // 0. Create Executive Summary FIRST so it sits at tab index 0 cleanly
  const wsExec = wb.addWorksheet("Executive Summary", {
    views: [{ state: "frozen", ySplit: 3 }],
  });
  styleBanner(wsExec, 3, input.title || "SAMADHAAN HHXR — Executive Summary", bannerMeta);
  const eHdr = wsExec.getRow(3);
  eHdr.values = ["Indicator", "Value", "Notes"];
  styleHeaderRow(eHdr, 3);

  // 1. State Cascade Sheet (referenced by Executive Summary live SUM formulas)
  const wsState = wb.addWorksheet("State Cascade", {
    views: [{ state: "frozen", ySplit: 3 }],
  });
  const stateHeaders = [
    "State Code",
    "State Name",
    "Screened",
    "Suspected",
    "Suspect Rate %",
    "Referred (Incl. Implied)",
    "Missing Col-S Ref Dates",
    "TB Diagnosed",
    "HIV+",
    "TB-HIV Co-infected",
    "ATT Initiated",
    "ATT Rate %",
    "Pending Follow-Up",
  ];
  styleBanner(wsState, stateHeaders.length, input.title || "SAMADHAAN HHXR — State Cascade", bannerMeta);
  const stHdrRow = wsState.getRow(3);
  stHdrRow.values = stateHeaders;
  styleHeaderRow(stHdrRow, stateHeaders.length);

  const stFirstDataRow = 4;
  let totalScreened = 0;
  let totalSuspected = 0;
  let totalReferred = 0;
  let totalMissingColS = 0;
  let totalTbDx = 0;
  let totalHiv = 0;
  let totalCoinf = 0;
  let totalAtt = 0;
  let totalPending = 0;

  input.states.forEach((s, i) => {
    const rIdx = stFirstDataRow + i;
    const m = s.metrics;
    const missColS = m.missingReferralDateOnDiagnosedCount ?? 0;
    totalScreened += m.screened;
    totalSuspected += m.suspected;
    totalReferred += m.referred;
    totalMissingColS += missColS;
    totalTbDx += m.diagnosedTb;
    totalHiv += m.diagnosedHiv;
    totalCoinf += m.tbHivCoinfected;
    totalAtt += m.tbTreatmentInitiated;
    totalPending += m.pendingFollowUp;

    const row = wsState.getRow(rIdx);
    row.values = [
      s.stateCode,
      s.stateName,
      m.screened,
      m.suspected,
      { formula: `IF(C${rIdx}>0,D${rIdx}/C${rIdx},0)`, result: m.screened > 0 ? m.suspected / m.screened : 0 },
      m.referred,
      missColS,
      m.diagnosedTb,
      m.diagnosedHiv,
      m.tbHivCoinfected,
      m.tbTreatmentInitiated,
      { formula: `IF(H${rIdx}>0,K${rIdx}/H${rIdx},0)`, result: m.diagnosedTb > 0 ? m.tbTreatmentInitiated / m.diagnosedTb : 0 },
      m.pendingFollowUp,
    ];
    styleDataRow(row, stateHeaders.length, i % 2 === 1);
    for (const c of [3, 4, 6, 7, 8, 9, 10, 11, 13]) row.getCell(c).numFmt = "#,##0";
    for (const c of [5, 12]) row.getCell(c).numFmt = "0.0%";
  });

  const stLastDataRow = Math.max(stFirstDataRow, stFirstDataRow + input.states.length - 1);
  const stTotalRowIdx = stFirstDataRow + input.states.length;
  const stTot = wsState.getRow(stTotalRowIdx);
  stTot.values = [
    "TOTAL",
    scopeLabel,
    { formula: `SUM(C${stFirstDataRow}:C${stLastDataRow})`, result: totalScreened },
    { formula: `SUM(D${stFirstDataRow}:D${stLastDataRow})`, result: totalSuspected },
    { formula: `IF(C${stTotalRowIdx}>0,D${stTotalRowIdx}/C${stTotalRowIdx},0)`, result: totalScreened > 0 ? totalSuspected / totalScreened : 0 },
    { formula: `SUM(F${stFirstDataRow}:F${stLastDataRow})`, result: totalReferred },
    { formula: `SUM(G${stFirstDataRow}:G${stLastDataRow})`, result: totalMissingColS },
    { formula: `SUM(H${stFirstDataRow}:H${stLastDataRow})`, result: totalTbDx },
    { formula: `SUM(I${stFirstDataRow}:I${stLastDataRow})`, result: totalHiv },
    { formula: `SUM(J${stFirstDataRow}:J${stLastDataRow})`, result: totalCoinf },
    { formula: `SUM(K${stFirstDataRow}:K${stLastDataRow})`, result: totalAtt },
    { formula: `IF(H${stTotalRowIdx}>0,K${stTotalRowIdx}/H${stTotalRowIdx},0)`, result: totalTbDx > 0 ? totalAtt / totalTbDx : 0 },
    { formula: `SUM(M${stFirstDataRow}:M${stLastDataRow})`, result: totalPending },
  ];
  styleTotalRow(stTot, stateHeaders.length);
  for (const c of [3, 4, 6, 7, 8, 9, 10, 11, 13]) stTot.getCell(c).numFmt = "#,##0";
  for (const c of [5, 12]) stTot.getCell(c).numFmt = "0.0%";
  autoFitColumns(wsState);

  // 2. Facility Backlog Sheet
  const wsFac = wb.addWorksheet("Facility Backlog", {
    views: [{ state: "frozen", ySplit: 3 }],
  });
  const facHeaders = [
    "State",
    "District",
    "Facility",
    "Pending Referral",
    "Overdue >=3d",
    "Missing Date",
    "Top Remark Category",
  ];
  styleBanner(wsFac, facHeaders.length, "SAMADHAAN HHXR — Facility Backlog (Aggregated)", bannerMeta);
  const fHdr = wsFac.getRow(3);
  fHdr.values = facHeaders;
  styleHeaderRow(fHdr, facHeaders.length);

  const allFacs = input.states
    .flatMap((s) => s.facilities)
    .sort((a, b) => b.pendingReferral - a.pendingReferral);

  let facPendSum = 0;
  let facOverSum = 0;
  let facMissSum = 0;
  allFacs.forEach((f, i) => {
    facPendSum += f.pendingReferral;
    facOverSum += f.overdue3d;
    facMissSum += f.missingDate;
    const row = wsFac.getRow(4 + i);
    row.values = [
      f.stateCode,
      titleCaseClean(f.district),
      titleCaseClean(f.facility),
      f.pendingReferral,
      f.overdue3d,
      f.missingDate,
      f.topRemarkCategory || "No remarks recorded",
    ];
    styleDataRow(row, facHeaders.length, i % 2 === 1);
    for (const c of [4, 5, 6]) row.getCell(c).numFmt = "#,##0";
  });
  const facLast = Math.max(4, 3 + allFacs.length);
  const facTotRow = wsFac.getRow(4 + allFacs.length);
  facTotRow.values = [
    "TOTAL",
    "",
    `${allFacs.length} facilities`,
    allFacs.length > 0 ? { formula: `SUM(D4:D${facLast})`, result: facPendSum } : 0,
    allFacs.length > 0 ? { formula: `SUM(E4:E${facLast})`, result: facOverSum } : 0,
    allFacs.length > 0 ? { formula: `SUM(F4:F${facLast})`, result: facMissSum } : 0,
    "",
  ];
  styleTotalRow(facTotRow, facHeaders.length);
  for (const c of [4, 5, 6]) facTotRow.getCell(c).numFmt = "#,##0";
  autoFitColumns(wsFac);

  // 3. PC vs SPM Gaps Sheet
  const wsGap = wb.addWorksheet("PC vs SPM Gaps", {
    views: [{ state: "frozen", ySplit: 3 }],
  });
  const gapHeaders = [
    "State",
    "PC Status",
    "Screening Dates This Week",
    "Missing in SPM",
    "Stale in SPM",
    "Reconciled",
    "Actionable Gap",
  ];
  styleBanner(wsGap, gapHeaders.length, "SAMADHAAN HHXR — PC vs SPM Reconciliation Gaps", bannerMeta);
  const gHdr = wsGap.getRow(3);
  gHdr.values = gapHeaders;
  styleHeaderRow(gHdr, gapHeaders.length);

  let gapMissSum = 0;
  let gapStaleSum = 0;
  let gapRecSum = 0;
  input.states.forEach((s, i) => {
    const r = s.reconciliation;
    gapMissSum += r.suspectedMissingInSpmCount;
    gapStaleSum += r.suspectedStaleInSpmCount;
    gapRecSum += r.reconciledCount;
    const row = wsGap.getRow(4 + i);
    row.values = [
      s.stateCode,
      r.pcStatus,
      r.screeningDatesThisWeek.join(", ") || "None",
      r.suspectedMissingInSpmCount,
      r.suspectedStaleInSpmCount,
      r.reconciledCount,
      r.hasActionableGap ? "Yes" : "No",
    ];
    styleDataRow(row, gapHeaders.length, i % 2 === 1);
    for (const c of [4, 5, 6]) row.getCell(c).numFmt = "#,##0";
  });
  const gapLast = Math.max(4, 3 + input.states.length);
  const gapTot = wsGap.getRow(4 + input.states.length);
  gapTot.values = [
    "TOTAL",
    "",
    "",
    { formula: `SUM(D4:D${gapLast})`, result: gapMissSum },
    { formula: `SUM(E4:E${gapLast})`, result: gapStaleSum },
    { formula: `SUM(F4:F${gapLast})`, result: gapRecSum },
    "",
  ];
  styleTotalRow(gapTot, gapHeaders.length);
  for (const c of [4, 5, 6]) gapTot.getCell(c).numFmt = "#,##0";
  autoFitColumns(wsGap);

  // 3b. Optional full State x District x Facility Distribution tab
  if (input.view === "facility_distribution" || input.includeFacilityDistribution === true) {
    const wsDist = wb.addWorksheet("Facility Distribution", {
      views: [{ state: "frozen", ySplit: 3 }],
    });
    const distHeaders = [
      "State",
      "District",
      "Facility",
      "Pending Follow-Up",
      "Overdue >=3d",
      "Missing Date",
      "Top Remark Category",
    ];
    styleBanner(wsDist, distHeaders.length, "SAMADHAAN HHXR — Facility Distribution (State × District × Facility)", bannerMeta);
    const dHdr = wsDist.getRow(3);
    dHdr.values = distHeaders;
    styleHeaderRow(dHdr, distHeaders.length);

    const distRows = input.states
      .flatMap((s) => s.facilities)
      .sort((a, b) =>
        a.stateCode.localeCompare(b.stateCode) ||
        titleCaseClean(a.district).localeCompare(titleCaseClean(b.district)) ||
        titleCaseClean(a.facility).localeCompare(titleCaseClean(b.facility))
      );

    let dPend = 0;
    let dOver = 0;
    let dMiss = 0;
    distRows.forEach((f, i) => {
      dPend += f.pendingReferral;
      dOver += f.overdue3d;
      dMiss += f.missingDate;
      const row = wsDist.getRow(4 + i);
      row.values = [
        f.stateCode,
        titleCaseClean(f.district),
        titleCaseClean(f.facility),
        f.pendingReferral,
        f.overdue3d,
        f.missingDate,
        f.topRemarkCategory || "No remarks recorded",
      ];
      styleDataRow(row, distHeaders.length, i % 2 === 1);
      for (const c of [4, 5, 6]) row.getCell(c).numFmt = "#,##0";
    });
    const dLast = Math.max(4, 3 + distRows.length);
    const dTot = wsDist.getRow(4 + distRows.length);
    dTot.values = [
      "TOTAL",
      "",
      `${distRows.length} facilities`,
      distRows.length > 0 ? { formula: `SUM(D4:D${dLast})`, result: dPend } : 0,
      distRows.length > 0 ? { formula: `SUM(E4:E${dLast})`, result: dOver } : 0,
      distRows.length > 0 ? { formula: `SUM(F4:F${dLast})`, result: dMiss } : 0,
      "",
    ];
    styleTotalRow(dTot, distHeaders.length);
    for (const c of [4, 5, 6]) dTot.getCell(c).numFmt = "#,##0";
    autoFitColumns(wsDist);
  }

  // 4. Populate Executive Summary (already at tab position 0 with live cross-sheet links)
  const execRows: Array<[string, ExcelJS.CellValue, string, string]> = [
    ["Screened", { formula: `'State Cascade'!C${stTotalRowIdx}`, result: totalScreened }, "#,##0", "Total records across scoped states"],
    ["Suspected", { formula: `'State Cascade'!D${stTotalRowIdx}`, result: totalSuspected }, "#,##0", "Presumptive / suspected TB pool"],
    ["Suspect Rate %", { formula: `'State Cascade'!E${stTotalRowIdx}`, result: totalScreened > 0 ? totalSuspected / totalScreened : 0 }, "0.0%", "Suspected / Screened"],
    ["Referred (Incl. Implied)", { formula: `'State Cascade'!F${stTotalRowIdx}`, result: totalReferred }, "#,##0", "Includes diagnosed/treated cases with blank Col S"],
    ["Missing Col-S Ref Dates", { formula: `'State Cascade'!G${stTotalRowIdx}`, result: totalMissingColS }, "#,##0", "Diagnosed/treated rows missing referral date"],
    ["Diagnosed TB+", { formula: `'State Cascade'!H${stTotalRowIdx}`, result: totalTbDx }, "#,##0", "Confirmed TB diagnoses"],
    ["HIV+", { formula: `'State Cascade'!I${stTotalRowIdx}`, result: totalHiv }, "#,##0", "HIV reactive / positive"],
    ["TB-HIV Co-infected", { formula: `'State Cascade'!J${stTotalRowIdx}`, result: totalCoinf }, "#,##0", "Dual TB+ and HIV+"],
    ["ATT Initiated", { formula: `'State Cascade'!K${stTotalRowIdx}`, result: totalAtt }, "#,##0", "TB treatment initiated"],
    ["ATT Rate %", { formula: `'State Cascade'!L${stTotalRowIdx}`, result: totalTbDx > 0 ? totalAtt / totalTbDx : 0 }, "0.0%", "ATT Initiated / Diagnosed TB+"],
    ["Total Pending Referral", { formula: `'Facility Backlog'!D${4 + allFacs.length}`, result: facPendSum }, "#,##0", "Mutually exclusive backlog total"],
    ["Overdue >=3d", { formula: `'Facility Backlog'!E${4 + allFacs.length}`, result: facOverSum }, "#,##0", "Confirmed overdue by screening date"],
    ["Missing Dates", { formula: `'Facility Backlog'!F${4 + allFacs.length}`, result: facMissSum }, "#,##0", "Pending rows lacking parseable date"],
  ];

  execRows.forEach(([label, val, numFmt, note], i) => {
    const r = wsExec.getRow(4 + i);
    r.values = [label, val, note];
    styleDataRow(r, 3, i % 2 === 1);
    r.getCell(1).font = { bold: true, size: 10, color: { argb: "FF0F172A" } };
    r.getCell(2).numFmt = numFmt;
  });
  autoFitColumns(wsExec);

  return wb;
}

function buildPocsCompilationWorkbook(input: PocsCompilationExportInput, nowMs: number): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = "SAMADHAAN HHXR";
  wb.created = new Date(nowMs);
  const stamp = formatIstStamp(nowMs);
  const notice =
    input.sourceNotice ||
    "Template scaffold — bind POCS_COMPILATION_SHEET_ID to populate live multi-setting P&OCS figures.";
  const bannerMeta = `Scope: ${input.scopeStates.join(", ")} | Generated: ${stamp} | ${notice}`;
  const headers = ["State", "District", ...POCS_18_INDICATORS];

  const settingTabs = ["Prison", "OCS", "JH_CCI", "DRC"] as const;
  const allDistricts = new Map<string, { stateCode: string; district: string }>();

  for (const setting of settingTabs) {
    const rows = input.bySetting?.[setting] ?? [];
    for (const r of rows) {
      const dist = titleCaseClean(r.district);
      const key = `${r.stateCode.toUpperCase()}|${dist}`;
      if (!allDistricts.has(key)) allDistricts.set(key, { stateCode: r.stateCode.toUpperCase(), district: dist });
    }
  }

  const wsCombined = wb.addWorksheet("Combined", {
    views: [{ state: "frozen", xSplit: 2, ySplit: 3 }],
  });
  styleBanner(wsCombined, headers.length, input.title || "P&OCS 5-Tab Compilation — Combined", bannerMeta);
  const cHdr = wsCombined.getRow(3);
  cHdr.values = headers;
  styleHeaderRow(cHdr, headers.length);

  for (const setting of settingTabs) {
    const ws = wb.addWorksheet(setting, {
      views: [{ state: "frozen", xSplit: 2, ySplit: 3 }],
    });
    styleBanner(ws, headers.length, `P&OCS Compilation — ${setting}`, bannerMeta);
    const hdr = ws.getRow(3);
    hdr.values = headers;
    styleHeaderRow(hdr, headers.length);

    const rows = input.bySetting?.[setting] ?? [];
    const sums = new Array<number>(POCS_18_INDICATORS.length).fill(0);
    rows.forEach((r, i) => {
      const dist = titleCaseClean(r.district);
      const vals = POCS_18_INDICATORS.map((_, idx) => {
        const n = Number(r.indicators[idx] ?? 0);
        sums[idx] += n;
        return n;
      });
      const row = ws.getRow(4 + i);
      row.values = [r.stateCode.toUpperCase(), dist, ...vals];
      styleDataRow(row, headers.length, i % 2 === 1);
      for (let c = 3; c <= headers.length; c++) row.getCell(c).numFmt = "#,##0";
    });

    const lastData = Math.max(4, 3 + rows.length);
    const totRow = ws.getRow(4 + rows.length);
    totRow.values = [
      "TOTAL",
      setting,
      ...POCS_18_INDICATORS.map((_, idx) =>
        rows.length > 0
          ? { formula: `SUM(${colLetter(3 + idx)}4:${colLetter(3 + idx)}${lastData})`, result: sums[idx] }
          : 0
      ),
    ];
    styleTotalRow(totRow, headers.length);
    for (let c = 3; c <= headers.length; c++) totRow.getCell(c).numFmt = "#,##0";
    autoFitColumns(ws);
  }

  // Populate Combined tab with live cross-tab SUM formulas across the 4 setting sheets
  settingTabs.forEach((setting, i) => {
    const settingRows = input.bySetting?.[setting] ?? [];
    const targetTotRow = 4 + settingRows.length;
    const row = wsCombined.getRow(4 + i);
    row.values = [
      "ALL",
      setting,
      ...POCS_18_INDICATORS.map((_, idx) => {
        const col = colLetter(3 + idx);
        const result = settingRows.reduce((acc, r) => acc + Number(r.indicators[idx] ?? 0), 0);
        return { formula: `'${setting}'!${col}${targetTotRow}`, result };
      }),
    ];
    styleDataRow(row, headers.length, i % 2 === 1);
    for (let c = 3; c <= headers.length; c++) row.getCell(c).numFmt = "#,##0";
  });

  const combTot = wsCombined.getRow(8);
  combTot.values = [
    "TOTAL",
    "All Settings",
    ...POCS_18_INDICATORS.map((_, idx) => {
      const col = colLetter(3 + idx);
      const result = settingTabs.reduce(
        (acc, setting) =>
          acc + (input.bySetting?.[setting] ?? []).reduce((s, r) => s + Number(r.indicators[idx] ?? 0), 0),
        0
      );
      return { formula: `SUM(${col}4:${col}7)`, result };
    }),
  ];
  styleTotalRow(combTot, headers.length);
  for (let c = 3; c <= headers.length; c++) combTot.getCell(c).numFmt = "#,##0";
  autoFitColumns(wsCombined);

  return wb;
}

export type PocsSettingName = "Prison" | "OCS" | "JH_CCI" | "DRC";
export type PocsBySettingMap = Partial<Record<PocsSettingName, PocsCompilationRow[]>>;

export function hasRealPocsData(bySetting?: PocsBySettingMap | null): boolean {
  if (!bySetting) return false;
  return (["Prison", "OCS", "JH_CCI", "DRC"] as const).some(
    (setting) => Array.isArray(bySetting[setting]) && bySetting[setting]!.length > 0
  );
}

function matchSettingTab(title: string): PocsSettingName | null {
  const norm = title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (/\bprison|jail\b/.test(norm)) return "Prison";
  if (/\bocs\b|out\s*of\s*camp|other\s*closed/.test(norm)) return "OCS";
  if (/\bjh\b|\bcci\b|juvenile|observation\s*home/.test(norm)) return "JH_CCI";
  if (/\bdrc\b|de[\s-]*addiction|drug\s*rehab/.test(norm)) return "DRC";
  return null;
}

const STATE_NAME_TO_CODE: Record<string, string> = {
  goa: "GA",
  ga: "GA",
  gujarat: "GJ",
  gj: "GJ",
  "jammu and kashmir": "JK",
  "jammu & kashmir": "JK",
  "j&k": "JK",
  jk: "JK",
  "madhya pradesh": "MP",
  mp: "MP",
  maharashtra: "MH",
  mh: "MH",
  manipur: "MN",
  mn: "MN",
  mizoram: "MZ",
  mz: "MZ",
  uttarakhand: "UK",
  uk: "UK",
};

/**
 * Fetches live multi-setting P&OCS compilation rows from `POCS_COMPILATION_SHEET_ID`
 * using read-only Google Sheets REST v4 API (`spreadsheets.readonly` scope).
 * Normalizes district names (e.g. `Gir-Somnath` -> `Gir Somnath`) and ignores empty/total rows.
 */
export async function fetchPocsCompilationDataFromSheet(
  sheetId: string,
  scopeStates: readonly string[],
  opts?: {
    fetchFn?: typeof fetch;
    getAccessToken?: () => Promise<string>;
    timeoutMs?: number;
  }
): Promise<{ ok: true; bySetting: PocsBySettingMap; totalRows: number } | { ok: false; code: "POCS_SHEET_UNCONFIGURED_OR_EMPTY" | "POCS_SHEET_ACCESS_ERROR"; status?: number }> {
  const cleanId = String(sheetId || "").trim();
  if (!cleanId) {
    return { ok: false, code: "POCS_SHEET_UNCONFIGURED_OR_EMPTY" };
  }
  const fetchFn = opts?.fetchFn ?? fetch;
  const timeoutMs = opts?.timeoutMs ?? 12_000;
  const getToken =
    opts?.getAccessToken ??
    (() => getSharedDriveAccessToken(["https://www.googleapis.com/auth/spreadsheets.readonly"]));

  try {
    const token = await getToken();
    const metaRes = await fetchFn(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}?fields=sheets(properties(title))`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      }
    );
    if (!metaRes.ok) {
      return { ok: false, code: "POCS_SHEET_ACCESS_ERROR", status: metaRes.status };
    }
    const metaJson = (await metaRes.json()) as {
      sheets?: Array<{ properties?: { title?: string } }>;
    };
    const allowedSet = new Set(scopeStates.map((s) => s.toUpperCase()));
    const bySetting: PocsBySettingMap = {};
    let totalRows = 0;

    for (const sh of metaJson.sheets || []) {
      const tabTitle = String(sh.properties?.title || "").trim();
      if (!tabTitle) continue;
      const setting = matchSettingTab(tabTitle);
      if (!setting) continue;

      const range = `'${tabTitle.replace(/'/g, "''")}'!A1:Z500`;
      const valRes = await fetchFn(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}/values/${encodeURIComponent(range)}?valueRenderOption=UNFORMATTED_VALUE`,
        {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(timeoutMs),
          cache: "no-store",
        }
      );
      if (!valRes.ok) continue;
      const valJson = (await valRes.json()) as { values?: unknown[][] };
      const rows = valJson.values || [];

      for (const r of rows) {
        if (!Array.isArray(r) || r.length < 3) continue;
        const rawState = String(r[0] ?? "").trim();
        const rawStateLower = rawState.toLowerCase();
        if (!rawState || /^(state|total|grand\s+total|summary|sr\.?\s*no)/i.test(rawStateLower)) {
          continue;
        }
        const mappedCode = STATE_NAME_TO_CODE[rawStateLower] || rawState.toUpperCase().slice(0, 2);
        if (!allowedSet.has(mappedCode)) continue;

        const district = titleCaseClean(String(r[1] ?? ""));
        if (/^total$/i.test(district)) continue;

        const indicators = POCS_18_INDICATORS.map((_, idx) => {
          const n = Number(String(r[2 + idx] ?? "0").replace(/,/g, ""));
          return Number.isFinite(n) && n >= 0 ? n : 0;
        });
        if (!bySetting[setting]) bySetting[setting] = [];
        bySetting[setting]!.push({ stateCode: mappedCode, district, indicators });
        totalRows += 1;
      }
    }

    if (totalRows === 0) {
      return { ok: false, code: "POCS_SHEET_UNCONFIGURED_OR_EMPTY" };
    }
    return { ok: true, bySetting, totalRows };
  } catch {
    return { ok: false, code: "POCS_SHEET_ACCESS_ERROR" };
  }
}

/**
 * Compiles a formula-driven, print-ready, zero-PII `.xlsx` workbook purely in memory.
 */
export async function compileExcelReport(
  input: ExcelCompileInput
): Promise<ExcelCompileResult> {
  const start = Date.now();
  const nowMs = input.nowMs ?? Date.now();
  const wb =
    input.reportType === "pocs_compilation"
      ? buildPocsCompilationWorkbook(input, nowMs)
      : buildHhxrCascadeWorkbook(input, nowMs);

  // Mandatory Pre-Export Zero-PII Gate
  assertZeroPiiExport(wb);

  const raw = await wb.xlsx.writeBuffer();
  const buffer = Buffer.from(raw as ArrayBuffer);
  const scopeSlug =
    input.scopeStates.length === 8 ? "National" : input.scopeStates.join("_");
  const datePart = new Date(nowMs + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const filename = safeFileSlug(`SAMADHAAN_${input.reportType}_${scopeSlug}_${datePart}`) + ".xlsx";
  const durationMs = Math.max(0, Date.now() - start);
  const sheets = wb.worksheets.map((ws) => ws.name);

  console.log(
    JSON.stringify({
      event: "hhxr_excel_export",
      timestamp: new Date(nowMs).toISOString(),
      reportType: input.reportType,
      statesCount: input.scopeStates.length,
      dateRange: `${input.dateFrom || "all"}..${input.dateTo || "latest"}`,
      bytes: buffer.byteLength,
      durationMs,
      delivery: input.delivery || "chat",
    })
  );

  return {
    buffer,
    filename,
    mimeType: XLSX_MIME_TYPE,
    sheets,
    byteLength: buffer.byteLength,
    durationMs,
  };
}
