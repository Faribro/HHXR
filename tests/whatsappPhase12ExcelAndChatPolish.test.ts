import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import {
  compileExcelReport,
  type StateExportBundle,
} from "../lib/exports/excelCompiler.ts";
import { computeCascadeMetrics } from "../lib/metrics/cascadeMetrics.ts";
import { reconcileCrossSheetRows } from "../lib/whatsapp/reconciliationEngine.ts";

const NOW_MS = Date.parse("2026-12-30T10:15:00.000Z");

function makeReconciledStateBundle(
  stateCode: string,
  stateName: string,
  screened: number,
  pendingRef: number,
  pendingAtt: number,
  remarkText: string,
  pcStatus: "NO_SCREENING_LOGGED_THIS_WEEK" | "UPDATED_THIS_WEEK" | "MISSING_IN_PC_SHEET"
): StateExportBundle {
  const m = computeCascadeMetrics([]);
  m.screened = screened;
  m.suspected = pendingRef + 10;
  m.referred = 10;
  m.diagnosedTb = pendingAtt + 2;
  m.tbTreatmentInitiated = 2;
  m.pendingFollowUp = pendingRef + pendingAtt;

  const rec = reconcileCrossSheetRows(stateCode, {
    nowMs: NOW_MS,
    pcRows: [],
    spmRows: [],
  });
  rec.pcStatus = pcStatus;

  return {
    stateCode,
    stateName,
    metrics: m,
    reconciliation: rec,
    facilities: [
      {
        stateCode,
        district: "Gir-Somnath",
        facility: "Juvenile Homes & Cci",
        screened,
        suspected: m.suspected,
        referred: m.referred,
        diagnosedTb: m.diagnosedTb,
        attInitiated: m.tbTreatmentInitiated,
        pendingReferral: pendingRef,
        overdue3d: Math.max(0, pendingRef - 1),
        missingDate: 1,
        pendingAtt,
        topRemarkCategory: remarkText,
      },
    ],
  };
}

test("Pass 62B.1: Every column on all 4 hhxr_cascade tabs has explicit width >= 10, row height 32, autoFilter, landscape print, and zero raw enums", async () => {
  const mp = makeReconciledStateBundle(
    "MP",
    "Madhya Pradesh",
    4000,
    500,
    123, // MP post-referral pending
    "No remarks recorded",
    "NO_SCREENING_LOGGED_THIS_WEEK"
  );
  const jk = makeReconciledStateBundle(
    "JK",
    "Jammu & Kashmir",
    2000,
    100,
    1, // JK post-referral pending
    "No remarks recorded",
    "UPDATED_THIS_WEEK"
  );

  const built = await compileExcelReport({
    reportType: "hhxr_cascade",
    scopeStates: ["MP", "JK"],
    states: [mp, jk],
    nowMs: NOW_MS,
  });

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(new Uint8Array(built.buffer).buffer);

  assert.deepEqual(built.sheets, [
    "Executive Summary",
    "State Cascade",
    "Facility Distribution",
    "PC vs SPM Gaps",
  ]);

  // 1. Check EVERY column width >= 10, header row height >= 30, and landscape fitToWidth: 1 on ALL 4 sheets
  for (const name of built.sheets) {
    const ws = wb.getWorksheet(name)!;
    const hdrRow = ws.getRow(3);
    const colCount = hdrRow.cellCount;
    assert.ok(colCount >= 4, `${name} should have >= 4 columns`);
    assert.ok((hdrRow.height ?? 0) >= 30, `${name} header height should be >= 30, got ${hdrRow.height}`);
    assert.equal(ws.pageSetup.orientation, "landscape", `${name} should be landscape`);
    assert.equal(ws.pageSetup.fitToWidth, 1, `${name} should fitToWidth=1`);
    for (let c = 1; c <= colCount; c++) {
      const w = ws.getColumn(c).width;
      assert.ok(
        typeof w === "number" && w >= 10,
        `${name} col ${c} missing explicit width >= 10 (got ${w})`
      );
    }
  }

  // 2. Check AutoFilter on State Cascade, Facility Distribution, PC vs SPM Gaps
  for (const name of ["State Cascade", "Facility Distribution", "PC vs SPM Gaps"]) {
    const ws = wb.getWorksheet(name)!;
    assert.ok(ws.autoFilter, `${name} must enable autoFilter`);
  }

  // 3. Top Remark Category column MUST be omitted when 100% of rows are "No remarks recorded"
  const wsFac = wb.getWorksheet("Facility Distribution")!;
  const facHeaders = wsFac.getRow(3).values as unknown[];
  assert.ok(
    !facHeaders.some((h) => String(h || "").includes("Remark")),
    "Should omit Top Remark Category when all empty"
  );
  assert.equal(wsFac.getCell("B4").value, "Gir Somnath");
  assert.equal(wsFac.getCell("C4").value, "Juvenile Homes & CCI");

  // 4. Zero raw enum strings in PC vs SPM Gaps
  const wsGap = wb.getWorksheet("PC vs SPM Gaps")!;
  const mpStatus = String(wsGap.getCell("B4").value || "");
  const jkStatus = String(wsGap.getCell("B5").value || "");
  assert.equal(mpStatus, "No camps logged this week");
  assert.equal(jkStatus, "Updated this week");
  assert.ok(!mpStatus.includes("NO_SCREENING_LOGGED_THIS_WEEK"));

  // 5. ZERO MISMATCH reconciliation (MP 123 + JK 1 = 124 ATT/post-referral pending!)
  const wsExec = wb.getWorksheet("Executive Summary")!;
  const execRef = wsExec.getCell("B12").value as { result?: number };
  const execAtt = wsExec.getCell("B13").value as { result?: number };
  const execTot = wsExec.getCell("B14").value as { result?: number };
  assert.equal(execRef.result, 600);
  assert.equal(execAtt.result, 124);
  assert.equal(execTot.result, 724);
  assert.equal((execRef.result ?? 0) + (execAtt.result ?? 0), execTot.result);

  const wsState = wb.getWorksheet("State Cascade")!;
  const stateTot = wsState.getCell("M6").value as { result?: number };
  const facTot = wsFac.getCell("M6").value as { result?: number };
  assert.equal(stateTot.result, 724);
  assert.equal(facTot.result, 724);
});

test("Pass 62B.2: Top Remark Category column IS included when >= 1 facility has a real remark", async () => {
  const mp = makeReconciledStateBundle(
    "MP",
    "Madhya Pradesh",
    1000,
    50,
    10,
    "Patient released / bailed",
    "MISSING_IN_PC_SHEET"
  );
  const built = await compileExcelReport({
    reportType: "hhxr_cascade",
    scopeStates: ["MP"],
    states: [mp],
    nowMs: NOW_MS,
  });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(new Uint8Array(built.buffer).buffer);
  const wsFac = wb.getWorksheet("Facility Distribution")!;
  const headers = wsFac.getRow(3).values as unknown[];
  assert.ok(headers.some((h) => String(h || "").includes("Top Remark Category")));
  assert.equal(wsFac.getCell("N4").value, "Patient released / bailed");

  const wsGap = wb.getWorksheet("PC vs SPM Gaps")!;
  assert.equal(wsGap.getCell("B4").value, "Missing dates in PC sheet");
});
