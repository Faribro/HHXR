import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import {
  compileExcelReport,
  type StateExportBundle,
} from "../lib/exports/excelCompiler.ts";
import { computeCascadeMetrics } from "../lib/metrics/cascadeMetrics.ts";
import { reconcileCrossSheetRows } from "../lib/whatsapp/reconciliationEngine.ts";

const NOW_MS = Date.parse("2026-12-30T10:30:00.000Z");
const FORBIDDEN_NON_TB_RE = /\b(STI|RTI|HIV|ART|Syphilis|OST|IPC)\b/i;

function makeMultiSettingBundle(): StateExportBundle[] {
  const mpM = computeCascadeMetrics([]);
  mpM.screened = 4500;
  mpM.suspected = 600;
  mpM.referred = 100;
  mpM.diagnosedTb = 140;
  mpM.tbTreatmentInitiated = 17;
  mpM.pendingFollowUp = 623;

  const mpRec = reconcileCrossSheetRows("MP", { nowMs: NOW_MS, pcRows: [], spmRows: [] });
  mpRec.pcStatus = "NO_SCREENING_LOGGED_THIS_WEEK";

  const jkM = computeCascadeMetrics([]);
  jkM.screened = 2000;
  jkM.suspected = 120;
  jkM.referred = 20;
  jkM.diagnosedTb = 10;
  jkM.tbTreatmentInitiated = 9;
  jkM.pendingFollowUp = 101;

  const jkRec = reconcileCrossSheetRows("JK", { nowMs: NOW_MS, pcRows: [], spmRows: [] });
  jkRec.pcStatus = "UPDATED_THIS_WEEK";

  return [
    {
      stateCode: "MP",
      stateName: "Madhya Pradesh",
      metrics: mpM,
      reconciliation: mpRec,
      facilities: [
        {
          stateCode: "MP",
          district: "Bhopal",
          facility: "Central Jail Bhopal",
          screened: 3000,
          suspected: 400,
          referred: 60,
          missingColSDates: 12,
          diagnosedTb: 100,
          attInitiated: 10,
          pendingReferral: 340,
          overdue3d: 200,
          missingDate: 5,
          pendingAtt: 90,
          topRemarkCategory: "No remarks recorded",
        },
        {
          stateCode: "MP",
          district: "Indore",
          facility: "Ddrc Ddac Pvt Dac",
          screened: 1000,
          suspected: 150,
          referred: 30,
          missingColSDates: 2,
          diagnosedTb: 30,
          attInitiated: 5,
          pendingReferral: 120,
          overdue3d: 50,
          missingDate: 2,
          pendingAtt: 25,
          topRemarkCategory: "No remarks recorded",
        },
        {
          stateCode: "MP",
          district: "Ujjain",
          facility: "Juviline Homes & Cci",
          screened: 500,
          suspected: 50,
          referred: 10,
          missingColSDates: 0,
          diagnosedTb: 10,
          attInitiated: 2,
          pendingReferral: 40,
          overdue3d: 10,
          missingDate: 1,
          pendingAtt: 8,
          topRemarkCategory: "No remarks recorded",
        },
      ],
    },
    {
      stateCode: "JK",
      stateName: "Jammu & Kashmir",
      metrics: jkM,
      reconciliation: jkRec,
      facilities: [
        {
          stateCode: "JK",
          district: "Gir-Somnath",
          facility: "Relief Camp Samba",
          screened: 2000,
          suspected: 120,
          referred: 20,
          missingColSDates: 1,
          diagnosedTb: 10,
          attInitiated: 9,
          pendingReferral: 100,
          overdue3d: 40,
          missingDate: 3,
          pendingAtt: 1,
          topRemarkCategory: "No remarks recorded",
        },
      ],
    },
  ];
}

test("Pass 62B.1: Strictly TB-only 8-tab workbook — zero STI/RTI/HIV/ART/Syphilis/OST/IPC headers, exact widths, heights, autoFilter, zero mismatch", async () => {
  const built = await compileExcelReport({
    reportType: "hhxr_cascade",
    scopeStates: ["MP", "JK"],
    states: makeMultiSettingBundle(),
    nowMs: NOW_MS,
  });

  assert.deepEqual(built.sheets, [
    "Executive Summary",
    "Combined",
    "Prison",
    "OCS",
    "JH_CCI",
    "DRC",
    "Facility Distribution",
    "PC vs SPM Gaps",
  ]);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(new Uint8Array(built.buffer).buffer);

  // 1. ZERO STI/RTI/HIV/ART/Syphilis/OST/IPC in ANY header or label across ALL 8 tabs
  for (const name of built.sheets) {
    const ws = wb.getWorksheet(name)!;
    const hdrRow = ws.getRow(3);
    const colCount = hdrRow.cellCount;
    assert.ok((hdrRow.height ?? 0) >= 30, `${name} header height must be >= 30`);
    assert.equal(ws.pageSetup.orientation, "landscape", `${name} must be landscape`);
    assert.equal(ws.pageSetup.fitToWidth, 1, `${name} must fitToWidth=1`);

    for (let c = 1; c <= colCount; c++) {
      const w = ws.getColumn(c).width;
      assert.ok(typeof w === "number" && w >= 9, `${name} col ${c} missing explicit width >= 9 (got ${w})`);
      const hText = String(hdrRow.getCell(c).value ?? "");
      assert.doesNotMatch(hText, FORBIDDEN_NON_TB_RE, `${name} header leaked non-TB term: ${hText}`);
    }

    if (name === "Executive Summary") {
      for (let r = 4; r <= ws.rowCount; r++) {
        const label = String(ws.getRow(r).getCell(1).value ?? "");
        const note = String(ws.getRow(r).getCell(4).value ?? "");
        assert.doesNotMatch(label, FORBIDDEN_NON_TB_RE, `Exec label leaked non-TB term: ${label}`);
        assert.doesNotMatch(note, FORBIDDEN_NON_TB_RE, `Exec note leaked non-TB term: ${note}`);
      }
    } else {
      assert.ok(ws.autoFilter, `${name} must enable autoFilter`);
    }
  }

  // 2. Setting classification & dirty name normalization in Facility Distribution
  const wsFac = wb.getWorksheet("Facility Distribution")!;
  const facHeaders = wsFac.getRow(3).values as unknown[];
  assert.ok(!facHeaders.some((h) => String(h || "").includes("Remark")), "Omit Top Remark Category when all blank");
  assert.equal(wsFac.getCell("C4").value, "Prison");
  assert.equal(wsFac.getCell("B6").value, "Gir Somnath");
  assert.equal(wsFac.getCell("C6").value, "OCS");
  const allFacNames = [4, 5, 6, 7].map((r) => String(wsFac.getCell(`D${r}`).value || ""));
  assert.ok(allFacNames.includes("DDRC / DDAC"));
  assert.ok(allFacNames.includes("Juvenile Homes & CCI"));

  // 3. Human-readable PC Status labels (zero raw enums)
  const wsGap = wb.getWorksheet("PC vs SPM Gaps")!;
  assert.equal(wsGap.getCell("B4").value, "No camps logged this week");
  assert.equal(wsGap.getCell("B5").value, "Updated this week");

  // 4. ZERO MISMATCH reconciliation (MP 123 + JK 1 = 124 Pending ATT; 600 + 124 = 724 Total Pending!)
  const wsExec = wb.getWorksheet("Executive Summary")!;
  const execRef = wsExec.getCell("B12").value as { result?: number };
  const execAtt = wsExec.getCell("B15").value as { result?: number };
  const execTot = wsExec.getCell("B16").value as { result?: number };
  assert.equal(execRef.result, 600);
  assert.equal(execAtt.result, 124);
  assert.equal(execTot.result, 724);

  const wsComb = wb.getWorksheet("Combined")!;
  const combTot = wsComb.getCell("M8").value as { result?: number };
  const facTot = wsFac.getCell("O8").value as { result?: number };
  assert.equal(combTot.result, 724);
  assert.equal(facTot.result, 724);

  // 5. Setting Breakdown mini-table matches exact 4 setting tabs (sum = 6,500 TB screened, 724 pending)
  const sbTotScr = wsExec.getCell("B23").value as { result?: number };
  const sbTotPend = wsExec.getCell("C23").value as { result?: number };
  assert.equal(sbTotScr.result, 6500);
  assert.equal(sbTotPend.result, 724);
});

test("Pass 62B.2: settingFilter='Prison' cleanly scopes Excel totals & Facility Distribution to Prison only", async () => {
  const built = await compileExcelReport({
    reportType: "hhxr_cascade",
    scopeStates: ["MP", "JK"],
    settingFilter: "Prison",
    states: makeMultiSettingBundle(),
    nowMs: NOW_MS,
  });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(new Uint8Array(built.buffer).buffer);
  const wsExec = wb.getWorksheet("Executive Summary")!;
  const scr = wsExec.getCell("B4").value as { result?: number };
  const totPend = wsExec.getCell("B16").value as { result?: number };
  assert.equal(scr.result, 3000);
  assert.equal(totPend.result, 430);
});
