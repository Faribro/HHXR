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
  screened?: number;
  suspected?: number;
  referred?: number;
  diagnosedTb?: number;
  attInitiated?: number;
  pendingReferral: number;
  overdue3d: number;
  missingDate: number;
  pendingAtt?: number;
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
    .join(" ")
    .replace(/\bDdrc\s+Ddac(?:\s+Pvt\s+Dac)?\b/gi, "DDRC / DDAC")
    .replace(/\bCci\b/g, "CCI")
    .replace(/\bOcs\b/g, "OCS")
    .replace(/\bDrc\b/g, "DRC")
    .replace(/\bJh\b/g, "JH")
    .replace(/\bTb\b/g, "TB")
    .replace(/\bArt\b/g, "ART")
    .replace(/\bIctc\b/g, "ICTC");
}

function humanizePcStatus(raw: string): string {
  switch (String(raw || "").trim().toUpperCase()) {
    case "NO_SCREENING_LOGGED_THIS_WEEK":
      return "No camps logged this week";
    case "UPDATED_THIS_WEEK":
      return "Updated this week";
    case "MISSING_IN_PC_SHEET":
      return "Missing dates in PC sheet";
    default:
      return String(raw || "Unknown").replace(/_/g, " ");
  }
}

function isMeaningfulRemark(raw: string | undefined | null): boolean {
  const s = String(raw || "").trim().toLowerCase();
  return Boolean(s && s !== "no remarks recorded" && s !== "none" && s !== "-" && s !== "n/a" && s !== "unspecified");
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
  row.height = 32;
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
  row.height = 20;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = { size: 10, color: { argb: "FF0F172A" }, name: "Calibri" };
    cell.alignment = { vertical: "middle" };
    if (isEven) {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ZEBRA_FILL_ARGB } };
    }
    cell.border = {
      top: { style: "thin", color: { argb: "FFD9E2EC" } },
      bottom: { style: "thin", color: { argb: "FFD9E2EC" } },
      left: { style: "thin", color: { argb: "FFD9E2EC" } },
      right: { style: "thin", color: { argb: "FFD9E2EC" } },
    };
  }
}

function styleTotalRow(row: ExcelJS.Row, colCount: number) {
  row.height = 24;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = { bold: true, size: 10, color: { argb: "FF0F172A" }, name: "Calibri" };
    cell.alignment = { vertical: "middle" };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: TOTAL_FILL_ARGB } };
    cell.border = {
      top: { style: "thin", color: { argb: "FF1B365D" } },
      bottom: { style: "double", color: { argb: "FF1B365D" } },
      left: { style: "thin", color: { argb: "FFD9E2EC" } },
      right: { style: "thin", color: { argb: "FFD9E2EC" } },
    };
  }
}

function configureLandscapePrint(ws: ExcelJS.Worksheet) {
  ws.pageSetup = {
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    paperSize: 9, // A4
  };
}

/**
 * Deterministic column auto-fit skipping merged banner rows (1..2) and explicitly
 * assigning widths to EVERY column `1..colCount` so Excel never falls back to 8.43.
 */
function autoFitSheetColumns(
  ws: ExcelJS.Worksheet,
  colCount: number,
  minWidth = 10,
  maxWidth = 38,
  overrides: Record<number, number> = {}
) {
  for (let c = 1; c <= colCount; c++) {
    if (overrides[c] !== undefined) {
      ws.getColumn(c).width = overrides[c];
      continue;
    }
    const headerVal = ws.getRow(3).getCell(c).value;
    const headerText = String(headerVal ?? "");
    let longest = Math.max(minWidth, Math.min(maxWidth, headerText.length + 3));
    const lowerHdr = headerText.toLowerCase();

    if (/^(state|state code)$/.test(lowerHdr)) {
      ws.getColumn(c).width = 10;
      continue;
    }

    for (let r = 4; r <= ws.rowCount; r++) {
      const v = ws.getRow(r).getCell(c).value;
      if (v === null || v === undefined) continue;
      const text =
        typeof v === "object" && "result" in v
          ? String(v.result ?? "")
          : typeof v === "object" && "formula" in v
          ? "999,999"
          : String(v);
      const len = text.length + 3;
      if (len > longest) longest = len;
    }

    let width = Math.min(maxWidth, Math.max(minWidth, longest));
    if (/\bdistrict\b|\bstate name\b/.test(lowerHdr)) {
      width = Math.max(20, Math.min(26, width));
    } else if (/\bfacility\b/.test(lowerHdr)) {
      width = Math.max(30, Math.min(36, width));
    } else if (/\bnotes\b|\bstatus\b|\bremark\b/.test(lowerHdr)) {
      width = Math.max(28, Math.min(38, width));
    } else if (/%|rate|screened|suspected|referred|diagnosed|initiated|pending|overdue|missing|stale|reconciled|tb|hiv|att/.test(lowerHdr)) {
      width = Math.max(14, Math.min(16, width));
    }
    ws.getColumn(c).width = Math.round(width * 10) / 10;
  }
}

function autoFitColumns(ws: ExcelJS.Worksheet, minWidth = 10, maxWidth = 34) {
  autoFitSheetColumns(ws, Math.max(1, ws.columnCount || ws.getRow(3).cellCount), minWidth, maxWidth);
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

  // 0. Create Executive Summary FIRST (4 wide columns so A1:D2 banner never clips)
  const wsExec = wb.addWorksheet("Executive Summary", {
    views: [{ state: "frozen", ySplit: 3 }],
  });
  styleBanner(wsExec, 4, input.title || "SAMADHAAN HHXR — Executive Summary", bannerMeta);
  const eHdr = wsExec.getRow(3);
  eHdr.values = ["Indicator", "National Value", "% / Share", "Operational Note"];
  styleHeaderRow(eHdr, 4);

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
  wsState.autoFilter = `A3:${colLetter(stateHeaders.length)}${stLastDataRow}`;
  autoFitSheetColumns(wsState, stateHeaders.length, 10, 26, { 1: 11, 2: 22 });
  configureLandscapePrint(wsState);

  // 2. Complete Facility Distribution Sheet (replaces narrow Facility Backlog; reconciles 100%)
  const wsFac = wb.addWorksheet("Facility Distribution", {
    views: [{ state: "frozen", ySplit: 3 }],
  });
  const allFacsRaw = input.states.flatMap((s) => s.facilities);
  const includeRemarks = allFacsRaw.some((f) => isMeaningfulRemark(f.topRemarkCategory));
  const facHeaders = [
    "State",
    "District",
    "Facility",
    "Screened",
    "Suspected",
    "Suspect %",
    "Referred",
    "TB Diagnosed",
    "ATT Initiated",
    "Pending Referral",
    "Overdue >=3d",
    "Pending ATT",
    "Total Pending",
    ...(includeRemarks ? ["Top Remark Category"] : []),
  ];
  styleBanner(wsFac, facHeaders.length, "SAMADHAAN HHXR — Facility Distribution (Aggregated)", bannerMeta);
  const fHdr = wsFac.getRow(3);
  fHdr.values = facHeaders;
  styleHeaderRow(fHdr, facHeaders.length);

  const allFacs = [...allFacsRaw].sort((a, b) => {
    const aTot = a.pendingReferral + (a.pendingAtt ?? 0);
    const bTot = b.pendingReferral + (b.pendingAtt ?? 0);
    if (bTot !== aTot) return bTot - aTot;
    return (b.screened ?? 0) - (a.screened ?? 0);
  });

  let fScrSum = 0;
  let fSusSum = 0;
  let fRefSum = 0;
  let fTbSum = 0;
  let fAttSum = 0;
  let facPendRefSum = 0;
  let facOverSum = 0;
  let facPendAttSum = 0;
  let facTotalPendSum = 0;

  allFacs.forEach((f, i) => {
    const rIdx = 4 + i;
    const scr = f.screened ?? 0;
    const sus = f.suspected ?? 0;
    const ref = f.referred ?? 0;
    const tb = f.diagnosedTb ?? 0;
    const att = f.attInitiated ?? 0;
    const pendRef = f.pendingReferral;
    const pendAtt = f.pendingAtt ?? 0;
    const totPend = pendRef + pendAtt;
    fScrSum += scr;
    fSusSum += sus;
    fRefSum += ref;
    fTbSum += tb;
    fAttSum += att;
    facPendRefSum += pendRef;
    facOverSum += f.overdue3d;
    facPendAttSum += pendAtt;
    facTotalPendSum += totPend;

    const row = wsFac.getRow(rIdx);
    row.values = [
      f.stateCode,
      titleCaseClean(f.district),
      titleCaseClean(f.facility),
      scr,
      sus,
      { formula: `IF(D${rIdx}>0,E${rIdx}/D${rIdx},0)`, result: scr > 0 ? sus / scr : 0 },
      ref,
      tb,
      att,
      pendRef,
      f.overdue3d,
      pendAtt,
      { formula: `J${rIdx}+L${rIdx}`, result: totPend },
      ...(includeRemarks ? [isMeaningfulRemark(f.topRemarkCategory) ? f.topRemarkCategory : "—"] : []),
    ];
    styleDataRow(row, facHeaders.length, i % 2 === 1);
    for (const c of [4, 5, 7, 8, 9, 10, 11, 12, 13]) row.getCell(c).numFmt = "#,##0";
    row.getCell(6).numFmt = "0.0%";
  });

  const facLast = Math.max(4, 3 + allFacs.length);
  const facTotRowIdx = 4 + allFacs.length;
  const facTotRow = wsFac.getRow(facTotRowIdx);
  facTotRow.values = [
    "TOTAL",
    "",
    `${allFacs.length} facilities`,
    allFacs.length > 0 ? { formula: `SUM(D4:D${facLast})`, result: fScrSum } : 0,
    allFacs.length > 0 ? { formula: `SUM(E4:E${facLast})`, result: fSusSum } : 0,
    allFacs.length > 0 ? { formula: `IF(D${facTotRowIdx}>0,E${facTotRowIdx}/D${facTotRowIdx},0)`, result: fScrSum > 0 ? fSusSum / fScrSum : 0 } : 0,
    allFacs.length > 0 ? { formula: `SUM(G4:G${facLast})`, result: fRefSum } : 0,
    allFacs.length > 0 ? { formula: `SUM(H4:H${facLast})`, result: fTbSum } : 0,
    allFacs.length > 0 ? { formula: `SUM(I4:I${facLast})`, result: fAttSum } : 0,
    allFacs.length > 0 ? { formula: `SUM(J4:J${facLast})`, result: facPendRefSum } : 0,
    allFacs.length > 0 ? { formula: `SUM(K4:K${facLast})`, result: facOverSum } : 0,
    allFacs.length > 0 ? { formula: `SUM(L4:L${facLast})`, result: facPendAttSum } : 0,
    allFacs.length > 0 ? { formula: `SUM(M4:M${facLast})`, result: facTotalPendSum } : 0,
    ...(includeRemarks ? [""] : []),
  ];
  styleTotalRow(facTotRow, facHeaders.length);
  for (const c of [4, 5, 7, 8, 9, 10, 11, 12, 13]) facTotRow.getCell(c).numFmt = "#,##0";
  facTotRow.getCell(6).numFmt = "0.0%";
  wsFac.autoFilter = `A3:${colLetter(facHeaders.length)}${facLast}`;
  autoFitSheetColumns(wsFac, facHeaders.length, 10, 36, { 1: 10, 2: 22, 3: 32 });
  configureLandscapePrint(wsFac);

  // 3. PC vs SPM Gaps Sheet (human-readable PC Status labels)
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
      humanizePcStatus(r.pcStatus),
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
  wsGap.autoFilter = `A3:${colLetter(gapHeaders.length)}${gapLast}`;
  autoFitSheetColumns(wsGap, gapHeaders.length, 10, 38, { 1: 10, 2: 28, 3: 30 });
  configureLandscapePrint(wsGap);

  // 4. Populate Executive Summary (4 columns, zero mismatch across State Cascade & Facility Distribution)
  const useFacTotals = allFacs.length > 0;
  const execRows: Array<[string, ExcelJS.CellValue, string, ExcelJS.CellValue, string]> = [
    ["Screened", { formula: `'State Cascade'!C${stTotalRowIdx}`, result: totalScreened }, "#,##0", 1, "Total records across scoped states"],
    ["Suspected", { formula: `'State Cascade'!D${stTotalRowIdx}`, result: totalSuspected }, "#,##0", { formula: `'State Cascade'!E${stTotalRowIdx}`, result: totalScreened > 0 ? totalSuspected / totalScreened : 0 }, "Presumptive / suspected TB pool (% of Screened)"],
    ["Referred (Incl. Implied)", { formula: `'State Cascade'!F${stTotalRowIdx}`, result: totalReferred }, "#,##0", { formula: `IF(B5>0,B6/B5,0)`, result: totalSuspected > 0 ? totalReferred / totalSuspected : 0 }, "Includes diagnosed/treated rows with blank Col S"],
    ["Missing Col-S Ref Dates", { formula: `'State Cascade'!G${stTotalRowIdx}`, result: totalMissingColS }, "#,##0", "—", "Diagnosed/treated rows missing referral date"],
    ["Diagnosed TB+", { formula: `'State Cascade'!H${stTotalRowIdx}`, result: totalTbDx }, "#,##0", { formula: `IF(B5>0,B8/B5,0)`, result: totalSuspected > 0 ? totalTbDx / totalSuspected : 0 }, "Confirmed TB diagnoses (% of Suspected)"],
    ["HIV+", { formula: `'State Cascade'!I${stTotalRowIdx}`, result: totalHiv }, "#,##0", "—", "HIV reactive / positive"],
    ["TB-HIV Co-infected", { formula: `'State Cascade'!J${stTotalRowIdx}`, result: totalCoinf }, "#,##0", "—", "Dual TB+ and HIV+"],
    ["ATT Initiated", { formula: `'State Cascade'!K${stTotalRowIdx}`, result: totalAtt }, "#,##0", { formula: `'State Cascade'!L${stTotalRowIdx}`, result: totalTbDx > 0 ? totalAtt / totalTbDx : 0 }, "TB treatment initiated (% of TB Diagnosed)"],
    ["Pending Referral", useFacTotals ? { formula: `'Facility Distribution'!J${facTotRowIdx}`, result: facPendRefSum } : { formula: `'State Cascade'!M${stTotalRowIdx}`, result: totalPending }, "#,##0", { formula: `IF(B5>0,B12/B5,0)`, result: totalSuspected > 0 ? (useFacTotals ? facPendRefSum : totalPending) / totalSuspected : 0 }, "Suspected cases awaiting referral"],
    ["Pending ATT / Post-Referral", useFacTotals ? { formula: `'Facility Distribution'!L${facTotRowIdx}`, result: facPendAttSum } : 0, "#,##0", { formula: `IF(B14>0,B13/B14,0)`, result: (useFacTotals ? facTotalPendSum : totalPending) > 0 && useFacTotals ? facPendAttSum / facTotalPendSum : 0 }, "Awaiting test result, ATT, or ART initiation"],
    ["Total Pending Follow-Up", { formula: `'State Cascade'!M${stTotalRowIdx}`, result: totalPending }, "#,##0", { formula: `IF(B5>0,B14/B5,0)`, result: totalSuspected > 0 ? totalPending / totalSuspected : 0 }, "Reconciles Pending Referral + Pending ATT (0 mismatch)"],
    ["Overdue >=3d (Referral)", useFacTotals ? { formula: `'Facility Distribution'!K${facTotRowIdx}`, result: facOverSum } : 0, "#,##0", "—", "Confirmed overdue referral >= 3 days by date"],
  ];

  execRows.forEach(([label, val, numFmt, pctVal, note], i) => {
    const r = wsExec.getRow(4 + i);
    r.values = [label, val, pctVal, note];
    styleDataRow(r, 4, i % 2 === 1);
    r.getCell(1).font = { bold: true, size: 10, color: { argb: "FF0F172A" } };
    r.getCell(2).numFmt = numFmt;
    if (typeof pctVal !== "string") {
      r.getCell(3).numFmt = "0.0%";
      r.getCell(3).alignment = { horizontal: "right", vertical: "middle" };
    } else {
      r.getCell(3).alignment = { horizontal: "center", vertical: "middle" };
    }
  });
  autoFitSheetColumns(wsExec, 4, 14, 48, { 1: 30, 2: 16, 3: 14, 4: 48 });
  configureLandscapePrint(wsExec);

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
    ws.autoFilter = `A3:${colLetter(headers.length)}${lastData}`;
    autoFitSheetColumns(ws, headers.length, 10, 24, { 1: 10, 2: 22 });
    configureLandscapePrint(ws);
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
  wsCombined.autoFilter = `A3:${colLetter(headers.length)}7`;
  autoFitSheetColumns(wsCombined, headers.length, 10, 24, { 1: 10, 2: 22 });
  configureLandscapePrint(wsCombined);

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
