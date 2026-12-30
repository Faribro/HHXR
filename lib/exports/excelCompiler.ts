import ExcelJS from "exceljs";
import type { CanonicalCascadeMetrics } from "../metrics/cascadeMetrics.ts";
import type { StateReconciliationSummary } from "../whatsapp/reconciliationEngine.ts";
import {
  classifyFacilitySetting,
  FACILITY_SETTINGS,
  normalizeSettingDisplayName,
  type FacilitySetting,
} from "./settingClassifier.ts";

export type ExcelReportType = "hhxr_cascade" | "pocs_compilation";
export type ExcelExportView = "standard" | "facility_distribution";
export type ExcelSettingFilter = "ALL" | FacilitySetting;

export interface FacilityBacklogExportRow {
  stateCode: string;
  district: string;
  facility: string;
  setting?: FacilitySetting;
  screened?: number;
  suspected?: number;
  referred?: number;
  missingColSDates?: number;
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
  settingFilter?: ExcelSettingFilter;
  includeFacilityDistribution?: boolean;
  states: StateExportBundle[];
  nowMs?: number;
}

export interface PocsCompilationRow {
  stateCode: string;
  district: string;
  indicators: number[];
}

export interface PocsCompilationExportInput {
  reportType: "pocs_compilation";
  scopeStates: string[];
  settingFilter?: ExcelSettingFilter;
  dateFrom?: string;
  dateTo?: string;
  title?: string;
  delivery?: "chat" | "email";
  states?: StateExportBundle[];
  bySetting?: Partial<Record<FacilitySetting, PocsCompilationRow[]>>;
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

const NAVY_HEADER_ARGB = "FF1B365D";
const ZEBRA_FILL_ARGB = "FFF4F7FA";
const TOTAL_FILL_ARGB = "FFE6EDF5";
const BANNER_FILL_ARGB = "FFEEF3F8";

const AADHAAR_RE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b|\b\d{12}\b/;
const INDIAN_MOBILE_RE = /(?:\+91[\s-]?\d{5}[\s-]?\d{5}|\+91[\s-]?\d{10}|\b[6-9]\d{9}\b)/;
const FORBIDDEN_HEADER_RE = /\b(inmate\s*name|patient\s*name|father\s*name|aadhaar|mobile|phone\s*no|contact\s*no)\b/i;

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
  return Boolean(
    s &&
      s !== "no remarks recorded" &&
      s !== "none" &&
      s !== "-" &&
      s !== "n/a" &&
      s !== "unspecified"
  );
}

function styleBanner(ws: ExcelJS.Worksheet, cols: number, title: string, subtitle: string) {
  ws.mergeCells(1, 1, 1, cols);
  const c1 = ws.getCell(1, 1);
  c1.value = title;
  c1.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" }, name: "Calibri" };
  c1.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY_HEADER_ARGB } };
  c1.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  ws.getRow(1).height = 26;

  ws.mergeCells(2, 1, 2, cols);
  const c2 = ws.getCell(2, 1);
  c2.value = subtitle;
  c2.font = { italic: true, size: 9.5, color: { argb: "FF334155" }, name: "Calibri" };
  c2.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BANNER_FILL_ARGB } };
  c2.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  ws.getRow(2).height = 19;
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
    paperSize: 9,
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
  maxWidth = 42,
  overrides: Record<number, number> = {}
) {
  for (let c = 1; c <= colCount; c++) {
    if (overrides[c] !== undefined) {
      ws.getColumn(c).width = overrides[c];
      continue;
    }
    const headerVal = ws.getRow(3).getCell(c).value;
    const headerText = String(headerVal ?? "");
    const lowerHdr = headerText.toLowerCase();

    if (/^(state|state code)$/.test(lowerHdr)) {
      ws.getColumn(c).width = 10;
      continue;
    }
    if (lowerHdr === "setting") {
      ws.getColumn(c).width = 11;
      continue;
    }

    let longest = Math.max(minWidth, Math.min(maxWidth, headerText.length + 3));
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
      width = Math.max(20, Math.min(24, width));
    } else if (/\bfacility\b/.test(lowerHdr)) {
      width = Math.max(30, Math.min(36, width));
    } else if (/\bnotes\b|\bstatus\b|\bremark\b|\bscreening dates\b/.test(lowerHdr)) {
      width = Math.max(28, Math.min(42, width));
    } else if (/%|rate|screened|suspected|referred|missing|positive|att|pending|overdue|stale|reconciled|tb/.test(lowerHdr)) {
      width = Math.max(14, Math.min(16, width));
    }
    ws.getColumn(c).width = Math.round(width * 10) / 10;
  }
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

interface NormalizedFacRow {
  stateCode: string;
  district: string;
  setting: FacilitySetting;
  facility: string;
  screened: number;
  suspected: number;
  referred: number;
  missingColSDates: number;
  diagnosedTb: number;
  attInitiated: number;
  pendingReferral: number;
  overdue3d: number;
  missingDate: number;
  pendingAtt: number;
  topRemarkCategory: string;
}

interface DistrictAggRow {
  stateCode: string;
  district: string;
  screened: number;
  suspected: number;
  referred: number;
  missingColSDates: number;
  diagnosedTb: number;
  attInitiated: number;
  pendingReferral: number;
  overdue3d: number;
  missingDate: number;
  pendingAtt: number;
}

const SETTING_TAB_HEADERS = [
  "State",
  "District",
  "TB Screened",
  "TB Suspected",
  "Suspect %",
  "TB Referred (Incl. Implied)",
  "Missing Col-S Dates",
  "TB Positive",
  "ATT Initiated",
  "ATT %",
  "Pending Referral",
  "Pending ATT",
  "Total Pending",
] as const;

function aggregateByDistrict(rows: readonly NormalizedFacRow[]): DistrictAggRow[] {
  const map = new Map<string, DistrictAggRow>();
  for (const r of rows) {
    const key = `${r.stateCode}|${r.district}`;
    let agg = map.get(key);
    if (!agg) {
      agg = {
        stateCode: r.stateCode,
        district: r.district,
        screened: 0,
        suspected: 0,
        referred: 0,
        missingColSDates: 0,
        diagnosedTb: 0,
        attInitiated: 0,
        pendingReferral: 0,
        overdue3d: 0,
        missingDate: 0,
        pendingAtt: 0,
      };
      map.set(key, agg);
    }
    agg.screened += r.screened;
    agg.suspected += r.suspected;
    agg.referred += r.referred;
    agg.missingColSDates += r.missingColSDates;
    agg.diagnosedTb += r.diagnosedTb;
    agg.attInitiated += r.attInitiated;
    agg.pendingReferral += r.pendingReferral;
    agg.overdue3d += r.overdue3d;
    agg.missingDate += r.missingDate;
    agg.pendingAtt += r.pendingAtt;
  }
  return Array.from(map.values()).sort(
    (a, b) => a.stateCode.localeCompare(b.stateCode) || a.district.localeCompare(b.district)
  );
}

function sumAgg(rows: readonly DistrictAggRow[]): DistrictAggRow {
  const out: DistrictAggRow = {
    stateCode: "TOTAL",
    district: "All Districts",
    screened: 0,
    suspected: 0,
    referred: 0,
    missingColSDates: 0,
    diagnosedTb: 0,
    attInitiated: 0,
    pendingReferral: 0,
    overdue3d: 0,
    missingDate: 0,
    pendingAtt: 0,
  };
  for (const r of rows) {
    out.screened += r.screened;
    out.suspected += r.suspected;
    out.referred += r.referred;
    out.missingColSDates += r.missingColSDates;
    out.diagnosedTb += r.diagnosedTb;
    out.attInitiated += r.attInitiated;
    out.pendingReferral += r.pendingReferral;
    out.overdue3d += r.overdue3d;
    out.missingDate += r.missingDate;
    out.pendingAtt += r.pendingAtt;
  }
  return out;
}

function writeDistrictRollupSheet(
  ws: ExcelJS.Worksheet,
  title: string,
  bannerMeta: string,
  rows: readonly DistrictAggRow[],
  emptyNote?: string
): { totRowIdx: number; sums: DistrictAggRow } {
  const colCount = SETTING_TAB_HEADERS.length;
  styleBanner(ws, colCount, title, bannerMeta);
  const hdr = ws.getRow(3);
  hdr.values = [...SETTING_TAB_HEADERS];
  styleHeaderRow(hdr, colCount);

  const sums = sumAgg(rows);
  rows.forEach((r, i) => {
    const rIdx = 4 + i;
    const totPend = r.pendingReferral + r.pendingAtt;
    const row = ws.getRow(rIdx);
    row.values = [
      r.stateCode,
      r.district,
      r.screened,
      r.suspected,
      { formula: `IF(C${rIdx}>0,D${rIdx}/C${rIdx},0)`, result: r.screened > 0 ? r.suspected / r.screened : 0 },
      r.referred,
      r.missingColSDates,
      r.diagnosedTb,
      r.attInitiated,
      { formula: `IF(H${rIdx}>0,I${rIdx}/H${rIdx},0)`, result: r.diagnosedTb > 0 ? r.attInitiated / r.diagnosedTb : 0 },
      r.pendingReferral,
      r.pendingAtt,
      { formula: `K${rIdx}+L${rIdx}`, result: totPend },
    ];
    styleDataRow(row, colCount, i % 2 === 1);
    for (const c of [3, 4, 6, 7, 8, 9, 11, 12, 13]) row.getCell(c).numFmt = "#,##0";
    for (const c of [5, 10]) row.getCell(c).numFmt = "0.0%";
  });

  const dataCount = rows.length;
  const totRowIdx = 4 + dataCount;
  const lastData = Math.max(4, 3 + dataCount);
  const totRow = ws.getRow(totRowIdx);
  const totPendAll = sums.pendingReferral + sums.pendingAtt;
  totRow.values = [
    "TOTAL",
    dataCount > 0 ? `${dataCount} districts` : emptyNote || "No records",
    dataCount > 0 ? { formula: `SUM(C4:C${lastData})`, result: sums.screened } : 0,
    dataCount > 0 ? { formula: `SUM(D4:D${lastData})`, result: sums.suspected } : 0,
    dataCount > 0 ? { formula: `IF(C${totRowIdx}>0,D${totRowIdx}/C${totRowIdx},0)`, result: sums.screened > 0 ? sums.suspected / sums.screened : 0 } : 0,
    dataCount > 0 ? { formula: `SUM(F4:F${lastData})`, result: sums.referred } : 0,
    dataCount > 0 ? { formula: `SUM(G4:G${lastData})`, result: sums.missingColSDates } : 0,
    dataCount > 0 ? { formula: `SUM(H4:H${lastData})`, result: sums.diagnosedTb } : 0,
    dataCount > 0 ? { formula: `SUM(I4:I${lastData})`, result: sums.attInitiated } : 0,
    dataCount > 0 ? { formula: `IF(H${totRowIdx}>0,I${totRowIdx}/H${totRowIdx},0)`, result: sums.diagnosedTb > 0 ? sums.attInitiated / sums.diagnosedTb : 0 } : 0,
    dataCount > 0 ? { formula: `SUM(K4:K${lastData})`, result: sums.pendingReferral } : 0,
    dataCount > 0 ? { formula: `SUM(L4:L${lastData})`, result: sums.pendingAtt } : 0,
    dataCount > 0 ? { formula: `K${totRowIdx}+L${totRowIdx}`, result: totPendAll } : 0,
  ];
  styleTotalRow(totRow, colCount);
  for (const c of [3, 4, 6, 7, 8, 9, 11, 12, 13]) totRow.getCell(c).numFmt = "#,##0";
  for (const c of [5, 10]) totRow.getCell(c).numFmt = "0.0%";
  ws.autoFilter = `A3:${colLetter(colCount)}${Math.max(3, 3 + dataCount)}`;
  autoFitSheetColumns(ws, colCount, 10, 26, { 1: 10, 2: 22 });
  configureLandscapePrint(ws);
  return { totRowIdx, sums };
}

function normalizeFacilityRows(
  states: readonly StateExportBundle[],
  settingFilter: ExcelSettingFilter
): NormalizedFacRow[] {
  const out: NormalizedFacRow[] = [];
  for (const s of states) {
    for (const f of s.facilities) {
      const district = normalizeSettingDisplayName(f.district);
      const facility = normalizeSettingDisplayName(f.facility);
      const setting = f.setting ?? classifyFacilitySetting(f.facility, f.district);
      if (settingFilter !== "ALL" && setting !== settingFilter) continue;
      out.push({
        stateCode: s.stateCode.toUpperCase(),
        district,
        setting,
        facility,
        screened: f.screened ?? 0,
        suspected: f.suspected ?? 0,
        referred: f.referred ?? 0,
        missingColSDates: f.missingColSDates ?? 0,
        diagnosedTb: f.diagnosedTb ?? 0,
        attInitiated: f.attInitiated ?? 0,
        pendingReferral: f.pendingReferral,
        overdue3d: f.overdue3d,
        missingDate: f.missingDate,
        pendingAtt: f.pendingAtt ?? 0,
        topRemarkCategory: f.topRemarkCategory || "No remarks recorded",
      });
    }
  }
  return out;
}

/**
 * Builds the unified, strictly TB-only, 8-tab multi-setting Excel workbook directly
 * from live `P&OCS_HHXR_P2` `StateExportBundle[]`:
 *   Executive Summary | Combined | Prison | OCS | JH_CCI | DRC | Facility Distribution | PC vs SPM Gaps
 */
function buildTbOnlyMultiSettingWorkbook(
  params: {
    scopeStates: string[];
    states: StateExportBundle[];
    dateFrom?: string;
    dateTo?: string;
    title?: string;
    settingFilter?: ExcelSettingFilter;
    nowMs: number;
  }
): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = "SAMADHAAN HHXR";
  wb.created = new Date(params.nowMs);
  const stamp = formatIstStamp(params.nowMs);
  const settingFilter: ExcelSettingFilter = params.settingFilter || "ALL";
  const scopeLabel =
    params.scopeStates.length === 8 ? "National (8 States)" : params.scopeStates.join(", ");
  const dateLabel =
    params.dateFrom || params.dateTo
      ? `${params.dateFrom || "Start"} to ${params.dateTo || "Latest"}`
      : "All Program Dates";
  const filterNote = settingFilter === "ALL" ? "All Settings" : `Setting: ${settingFilter}`;
  const bannerMeta = `Scope: ${scopeLabel} | ${filterNote} | Range: ${dateLabel} | Generated: ${stamp} | TB-Only Aggregate (Zero PII)`;

  const normFacs = normalizeFacilityRows(params.states, settingFilter);
  const bySetting: Record<FacilitySetting, NormalizedFacRow[]> = {
    Prison: [],
    OCS: [],
    JH_CCI: [],
    DRC: [],
  };
  for (const r of normFacs) bySetting[r.setting].push(r);

  // 0. Create Executive Summary FIRST so it occupies tab index 0
  const wsExec = wb.addWorksheet("Executive Summary", {
    views: [{ state: "frozen", ySplit: 3 }],
  });
  styleBanner(wsExec, 4, params.title || "SAMADHAAN HHXR — TB-Only Executive Summary", bannerMeta);
  const eHdr = wsExec.getRow(3);
  eHdr.values = ["Indicator", "Value", "Share / Rate", "Notes"];
  styleHeaderRow(eHdr, 4);

  // 1. Combined tab (State x District TB-only rollup across all 4 setting tabs)
  const wsCombined = wb.addWorksheet("Combined", {
    views: [{ state: "frozen", xSplit: 2, ySplit: 3 }],
  });
  const combinedDistricts = aggregateByDistrict(normFacs);
  const combMeta = writeDistrictRollupSheet(
    wsCombined,
    "SAMADHAAN HHXR — Combined (All TB Settings)",
    bannerMeta,
    combinedDistricts,
    "No TB records in scope"
  );

  // 2..5. Four Setting Tabs mirroring P&OCS reference workbook
  const settingMeta: Record<FacilitySetting, { totRowIdx: number; sums: DistrictAggRow }> = {
    Prison: { totRowIdx: 4, sums: sumAgg([]) },
    OCS: { totRowIdx: 4, sums: sumAgg([]) },
    JH_CCI: { totRowIdx: 4, sums: sumAgg([]) },
    DRC: { totRowIdx: 4, sums: sumAgg([]) },
  };
  for (const setting of FACILITY_SETTINGS) {
    const ws = wb.addWorksheet(setting, {
      views: [{ state: "frozen", xSplit: 2, ySplit: 3 }],
    });
    const distRows = aggregateByDistrict(bySetting[setting]);
    settingMeta[setting] = writeDistrictRollupSheet(
      ws,
      `SAMADHAAN HHXR — ${setting} (TB Only)`,
      bannerMeta,
      distRows,
      `No ${setting} rows`
    );
  }

  // 6. Facility Distribution (all facilities including 0-pending screened sites)
  const wsFac = wb.addWorksheet("Facility Distribution", {
    views: [{ state: "frozen", ySplit: 3 }],
  });
  const includeRemarks = normFacs.some((f) => isMeaningfulRemark(f.topRemarkCategory));
  const facHeaders = [
    "State",
    "District",
    "Setting",
    "Facility",
    "TB Screened",
    "TB Suspected",
    "Suspect %",
    "TB Referred (Incl. Implied)",
    "TB Positive",
    "ATT Initiated",
    "Pending Referral",
    "Overdue >=3d",
    "Missing Date",
    "Pending ATT",
    "Total Pending",
    ...(includeRemarks ? ["Top Remark Category"] : []),
  ];
  styleBanner(wsFac, facHeaders.length, "SAMADHAAN HHXR — Facility Distribution (TB Only)", bannerMeta);
  const fHdr = wsFac.getRow(3);
  fHdr.values = facHeaders;
  styleHeaderRow(fHdr, facHeaders.length);

  const sortedFacs = [...normFacs].sort((a, b) => {
    const aTot = a.pendingReferral + a.pendingAtt;
    const bTot = b.pendingReferral + b.pendingAtt;
    if (bTot !== aTot) return bTot - aTot;
    return b.screened - a.screened;
  });

  let fScr = 0;
  let fSus = 0;
  let fRef = 0;
  let fPos = 0;
  let fAtt = 0;
  let fPendRef = 0;
  let fOver = 0;
  let fMissDate = 0;
  let fPendAtt = 0;
  let fTotPend = 0;

  sortedFacs.forEach((f, i) => {
    const rIdx = 4 + i;
    const totPend = f.pendingReferral + f.pendingAtt;
    fScr += f.screened;
    fSus += f.suspected;
    fRef += f.referred;
    fPos += f.diagnosedTb;
    fAtt += f.attInitiated;
    fPendRef += f.pendingReferral;
    fOver += f.overdue3d;
    fMissDate += f.missingDate;
    fPendAtt += f.pendingAtt;
    fTotPend += totPend;

    const row = wsFac.getRow(rIdx);
    row.values = [
      f.stateCode,
      f.district,
      f.setting,
      f.facility,
      f.screened,
      f.suspected,
      { formula: `IF(E${rIdx}>0,F${rIdx}/E${rIdx},0)`, result: f.screened > 0 ? f.suspected / f.screened : 0 },
      f.referred,
      f.diagnosedTb,
      f.attInitiated,
      f.pendingReferral,
      f.overdue3d,
      f.missingDate,
      f.pendingAtt,
      { formula: `K${rIdx}+N${rIdx}`, result: totPend },
      ...(includeRemarks ? [isMeaningfulRemark(f.topRemarkCategory) ? f.topRemarkCategory : "—"] : []),
    ];
    styleDataRow(row, facHeaders.length, i % 2 === 1);
    for (const c of [5, 6, 8, 9, 10, 11, 12, 13, 14, 15]) row.getCell(c).numFmt = "#,##0";
    row.getCell(7).numFmt = "0.0%";
  });

  const facCount = sortedFacs.length;
  const facLast = Math.max(4, 3 + facCount);
  const facTotRowIdx = 4 + facCount;
  const facTot = wsFac.getRow(facTotRowIdx);
  facTot.values = [
    "TOTAL",
    "",
    "",
    `${facCount} facilities`,
    facCount > 0 ? { formula: `SUM(E4:E${facLast})`, result: fScr } : 0,
    facCount > 0 ? { formula: `SUM(F4:F${facLast})`, result: fSus } : 0,
    facCount > 0 ? { formula: `IF(E${facTotRowIdx}>0,F${facTotRowIdx}/E${facTotRowIdx},0)`, result: fScr > 0 ? fSus / fScr : 0 } : 0,
    facCount > 0 ? { formula: `SUM(H4:H${facLast})`, result: fRef } : 0,
    facCount > 0 ? { formula: `SUM(I4:I${facLast})`, result: fPos } : 0,
    facCount > 0 ? { formula: `SUM(J4:J${facLast})`, result: fAtt } : 0,
    facCount > 0 ? { formula: `SUM(K4:K${facLast})`, result: fPendRef } : 0,
    facCount > 0 ? { formula: `SUM(L4:L${facLast})`, result: fOver } : 0,
    facCount > 0 ? { formula: `SUM(M4:M${facLast})`, result: fMissDate } : 0,
    facCount > 0 ? { formula: `SUM(N4:N${facLast})`, result: fPendAtt } : 0,
    facCount > 0 ? { formula: `K${facTotRowIdx}+N${facTotRowIdx}`, result: fTotPend } : 0,
    ...(includeRemarks ? [""] : []),
  ];
  styleTotalRow(facTot, facHeaders.length);
  for (const c of [5, 6, 8, 9, 10, 11, 12, 13, 14, 15]) facTot.getCell(c).numFmt = "#,##0";
  facTot.getCell(7).numFmt = "0.0%";
  wsFac.autoFilter = `A3:${colLetter(facHeaders.length)}${Math.max(3, 3 + facCount)}`;
  autoFitSheetColumns(wsFac, facHeaders.length, 10, 36, { 1: 10, 2: 22, 3: 11, 4: 32 });
  configureLandscapePrint(wsFac);

  // 7. PC vs SPM Gaps tab (human-readable labels — zero raw enum strings)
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

  let gapMiss = 0;
  let gapStale = 0;
  let gapRec = 0;
  params.states.forEach((s, i) => {
    const r = s.reconciliation;
    gapMiss += r.suspectedMissingInSpmCount;
    gapStale += r.suspectedStaleInSpmCount;
    gapRec += r.reconciledCount;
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
  const gapCount = params.states.length;
  const gapLast = Math.max(4, 3 + gapCount);
  const gapTot = wsGap.getRow(4 + gapCount);
  gapTot.values = [
    "TOTAL",
    "",
    "",
    gapCount > 0 ? { formula: `SUM(D4:D${gapLast})`, result: gapMiss } : 0,
    gapCount > 0 ? { formula: `SUM(E4:E${gapLast})`, result: gapStale } : 0,
    gapCount > 0 ? { formula: `SUM(F4:F${gapLast})`, result: gapRec } : 0,
    "",
  ];
  styleTotalRow(gapTot, gapHeaders.length);
  for (const c of [4, 5, 6]) gapTot.getCell(c).numFmt = "#,##0";
  wsGap.autoFilter = `A3:${colLetter(gapHeaders.length)}${Math.max(3, 3 + gapCount)}`;
  autoFitSheetColumns(wsGap, gapHeaders.length, 10, 40, { 1: 10, 2: 28, 3: 30 });
  configureLandscapePrint(wsGap);

  // 8. Populate Executive Summary (live links to Combined & Facility Distribution -> 0 mismatch!)
  const cs = combMeta.sums;
  const cRow = combMeta.totRowIdx;
  const hasFacs = facCount > 0;
  const execRows: Array<[string, ExcelJS.CellValue, string, ExcelJS.CellValue, string]> = [
    ["TB Screened", { formula: `'Combined'!C${cRow}`, result: cs.screened }, "#,##0", 1, "Total TB screening records in live P&OCS_HHXR_P2"],
    ["TB Suspected", { formula: `'Combined'!D${cRow}`, result: cs.suspected }, "#,##0", { formula: `'Combined'!E${cRow}`, result: cs.screened > 0 ? cs.suspected / cs.screened : 0 }, "Presumptive TB pool (% of TB Screened)"],
    ["Suspect Rate %", { formula: `'Combined'!E${cRow}`, result: cs.screened > 0 ? cs.suspected / cs.screened : 0 }, "0.0%", "—", "TB Suspected / TB Screened"],
    ["TB Referred (Incl. Implied)", { formula: `'Combined'!F${cRow}`, result: cs.referred }, "#,##0", { formula: `IF(B5>0,B7/B5,0)`, result: cs.suspected > 0 ? cs.referred / cs.suspected : 0 }, "Includes diagnosed/treated rows with blank Col S"],
    ["Missing Col-S Ref Dates", { formula: `'Combined'!G${cRow}`, result: cs.missingColSDates }, "#,##0", "—", "Diagnosed/treated rows missing referral date"],
    ["TB Positive (Diagnosed)", { formula: `'Combined'!H${cRow}`, result: cs.diagnosedTb }, "#,##0", { formula: `IF(B5>0,B9/B5,0)`, result: cs.suspected > 0 ? cs.diagnosedTb / cs.suspected : 0 }, "Confirmed TB positive (% of TB Suspected)"],
    ["ATT Initiated", { formula: `'Combined'!I${cRow}`, result: cs.attInitiated }, "#,##0", { formula: `'Combined'!J${cRow}`, result: cs.diagnosedTb > 0 ? cs.attInitiated / cs.diagnosedTb : 0 }, "TB treatment initiated (% of TB Positive)"],
    ["ATT Rate %", { formula: `'Combined'!J${cRow}`, result: cs.diagnosedTb > 0 ? cs.attInitiated / cs.diagnosedTb : 0 }, "0.0%", "—", "ATT Initiated / TB Positive"],
    ["Pending Referral", { formula: `'Combined'!K${cRow}`, result: cs.pendingReferral }, "#,##0", { formula: `IF(B16>0,B12/B16,0)`, result: cs.pendingReferral + cs.pendingAtt > 0 ? cs.pendingReferral / (cs.pendingReferral + cs.pendingAtt) : 0 }, "Suspected TB cases awaiting referral"],
    ["Overdue >=3d", hasFacs ? { formula: `'Facility Distribution'!L${facTotRowIdx}`, result: fOver } : 0, "#,##0", "—", "Confirmed overdue referral >= 3 days by date"],
    ["Missing Dates", hasFacs ? { formula: `'Facility Distribution'!M${facTotRowIdx}`, result: fMissDate } : 0, "#,##0", "—", "Pending referral rows lacking parseable date"],
    ["Pending ATT", { formula: `'Combined'!L${cRow}`, result: cs.pendingAtt }, "#,##0", { formula: `IF(B16>0,B15/B16,0)`, result: cs.pendingReferral + cs.pendingAtt > 0 ? cs.pendingAtt / (cs.pendingReferral + cs.pendingAtt) : 0 }, "Awaiting test result or ATT initiation"],
    ["Total Pending Follow-Up", { formula: `B12+B15`, result: cs.pendingReferral + cs.pendingAtt }, "#,##0", { formula: `IF(B5>0,B16/B5,0)`, result: cs.suspected > 0 ? (cs.pendingReferral + cs.pendingAtt) / cs.suspected : 0 }, "Matches Combined & Facility Distribution (0 mismatch)"],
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

  // Setting Breakdown mini-table (live cross-tab formulas from Prison / OCS / JH_CCI / DRC)
  const sbStart = 19;
  const sbTitle = wsExec.getRow(sbStart - 1);
  sbTitle.values = ["Setting Breakdown (TB Only)", "TB Screened", "Total Pending", "Share of Screened / Source Tab"];
  styleHeaderRow(sbTitle, 4);
  sbTitle.height = 24;

  FACILITY_SETTINGS.forEach((setting, idx) => {
    const sm = settingMeta[setting];
    const row = wsExec.getRow(sbStart + idx);
    const sTotPend = sm.sums.pendingReferral + sm.sums.pendingAtt;
    row.values = [
      setting,
      { formula: `'${setting}'!C${sm.totRowIdx}`, result: sm.sums.screened },
      { formula: `'${setting}'!M${sm.totRowIdx}`, result: sTotPend },
      { formula: `IF(B4>0,B${sbStart + idx}/B4,0)`, result: cs.screened > 0 ? sm.sums.screened / cs.screened : 0 },
    ];
    styleDataRow(row, 4, idx % 2 === 1);
    row.getCell(1).font = { bold: true, size: 10, color: { argb: "FF0F172A" } };
    row.getCell(2).numFmt = "#,##0";
    row.getCell(3).numFmt = "#,##0";
    row.getCell(4).numFmt = "0.0%";
  });

  const sbTot = wsExec.getRow(sbStart + FACILITY_SETTINGS.length);
  sbTot.values = [
    "TOTAL",
    { formula: `SUM(B${sbStart}:B${sbStart + 3})`, result: cs.screened },
    { formula: `SUM(C${sbStart}:C${sbStart + 3})`, result: cs.pendingReferral + cs.pendingAtt },
    { formula: `SUM(D${sbStart}:D${sbStart + 3})`, result: cs.screened > 0 ? 1 : 0 },
  ];
  styleTotalRow(sbTot, 4);
  sbTot.getCell(2).numFmt = "#,##0";
  sbTot.getCell(3).numFmt = "#,##0";
  sbTot.getCell(4).numFmt = "0.0%";

  autoFitSheetColumns(wsExec, 4, 14, 48, { 1: 30, 2: 16, 3: 14, 4: 48 });
  configureLandscapePrint(wsExec);

  return wb;
}

/**
 * Compiles the strictly TB-only, formula-driven, print-ready, zero-PII `.xlsx` workbook
 * purely in memory from live `P&OCS_HHXR_P2` data.
 */
export async function compileExcelReport(
  input: ExcelCompileInput
): Promise<ExcelCompileResult> {
  const start = Date.now();
  const nowMs = input.nowMs ?? Date.now();
  const states: StateExportBundle[] =
    input.reportType === "hhxr_cascade" ? input.states : input.states || [];

  const wb = buildTbOnlyMultiSettingWorkbook({
    scopeStates: input.scopeStates,
    states,
    dateFrom: input.dateFrom,
    dateTo: input.dateTo,
    title: input.title,
    settingFilter: input.settingFilter,
    nowMs,
  });

  // Mandatory Pre-Export Zero-PII Gate
  assertZeroPiiExport(wb);

  const raw = await wb.xlsx.writeBuffer();
  const buffer = Buffer.from(raw as ArrayBuffer);
  const scopeSlug =
    input.scopeStates.length === 8 ? "National" : input.scopeStates.join("_");
  const settingSlug =
    input.settingFilter && input.settingFilter !== "ALL" ? `_${input.settingFilter}` : "";
  const datePart = new Date(nowMs + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const filename =
    safeFileSlug(`SAMADHAAN_TB_${scopeSlug}${settingSlug}_${datePart}`) + ".xlsx";
  const durationMs = Math.max(0, Date.now() - start);
  const sheets = wb.worksheets.map((ws) => ws.name);

  console.log(
    JSON.stringify({
      event: "hhxr_excel_export",
      timestamp: new Date(nowMs).toISOString(),
      reportType: input.reportType,
      settingFilter: input.settingFilter || "ALL",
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
