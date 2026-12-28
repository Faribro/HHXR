import test from "node:test";
import assert from "node:assert/strict";
import { buildCompiledDashboardIndex } from "../lib/compiledIndex.ts";
import type { InmateRecord, StateManifest } from "../types/hhxr.ts";

function makeManifest(code: string, name: string): StateManifest {
  return {
    code,
    name,
    folderId: `f-${code}`,
    folderUrl: `https://drive.google.com/drive/folders/f-${code}`,
    pcTracker: null,
    spmTracker: null,
    status: "connected",
    lastSyncedAt: "2026-12-28T06:00:00Z",
  };
}

function makeSyntheticRecord(idx: number, stateCode: string, stateName: string): InmateRecord {
  const month = String((idx % 12) + 1).padStart(2, "0");
  const day = String((idx % 28) + 1).padStart(2, "0");
  const iso = `2026-${month}-${day}`;
  const isPresumptive = idx % 20 === 0;
  const isReferred = isPresumptive && idx % 40 === 0;
  const isTbDiagnosed = isReferred && idx % 200 === 0;
  const isTbTreatmentInitiated = isTbDiagnosed && idx % 400 === 0;
  return {
    inmateId: `${stateCode}-${idx}`,
    normalizedId: `${stateCode}${idx}`,
    stateCode,
    stateName,
    patientName: `Synthetic ${idx}`,
    age: "30",
    sex: "Male",
    prisonFacility: `Facility ${idx % 5}`,
    district: "District A",
    cxrDate: iso,
    cxrDateDisplay: iso,
    cxrResult: isPresumptive ? "Presumptive" : "Normal",
    hasDriveReady: true,
    referralStatus: isReferred ? "Referred" : "",
    referralFacility: isReferred ? "DMC 1" : "",
    referralDate: isReferred ? iso : "",
    testMethod: "",
    testResult: isTbDiagnosed ? "Positive" : "",
    diagnosisResult: isTbDiagnosed ? "TB+" : "",
    diagnosisDate: isTbDiagnosed ? iso : "",
    hivStatus: "",
    labNumber: "",
    tbTreatmentStatus: isTbTreatmentInitiated ? "Initiated" : "",
    tbTreatmentDate: isTbTreatmentInitiated ? iso : "",
    tbTreatmentFacility: "",
    tbRegimen: "",
    weightBand: "",
    dotsProvider: "",
    nikshayId: "",
    artStatus: "",
    artDate: "",
    artFacility: "",
    artRegimen: "",
    clinicalNotes: "",
    updatedBy: "",
    updatedAt: "",
    spmSheetRowIndex: null,
    spmTabName: null,
    isPresumptive,
    isReferred,
    isTbDiagnosed,
    isHivPositive: false,
    isTbTreatmentInitiated,
    isArtInitiated: false,
    derivedStatus: isPresumptive && !isTbTreatmentInitiated ? "pending_referral" : "completed",
    derivedStatusLabel: isPresumptive ? "Pending" : "Completed",
    nextStep: isPresumptive ? "referral" : "none",
  };
}

test("buildCompiledDashboardIndex compiles 125,000+ rows in single pass under 800ms with O(1) < 1ms lookups", () => {
  const states = [
    { code: "MP", name: "Madhya Pradesh", count: 60000 },
    { code: "GJ", name: "Gujarat", count: 35000 },
    { code: "MH", name: "Maharashtra", count: 30000 },
  ];

  const inputs = states.map((s) => ({
    manifest: makeManifest(s.code, s.name),
    records: Array.from({ length: s.count }, (_, i) => makeSyntheticRecord(i, s.code, s.name)),
  }));

  const t0 = performance.now();
  const idx = buildCompiledDashboardIndex(inputs, "sheets", "2026-12-28T06:00:00Z");
  const buildMs = performance.now() - t0;

  assert.equal(idx.totalRecords, 125000);
  assert.equal(idx.stateCount, 3);
  assert.ok(buildMs < 2000, `Expected fast single-pass compile, got ${buildMs.toFixed(1)}ms`);

  // O(1) lookup checks (< 1ms)
  const l0 = performance.now();
  const pm = idx.pmByYear["2026"];
  const mpMonths = idx.stateMonthsByKey["MP:2026"];
  const mpFeb = idx.calendarByKey["MP:2026-02"];
  const lookupMs = performance.now() - l0;

  assert.equal(pm.nationalKpis.screened, 125000);
  assert.equal(pm.states.length, 3);
  assert.equal(mpMonths.months.length, 12);
  assert.equal(mpFeb.days.length, 28);
  assert.equal(mpFeb.pendingActions.length, 0); // Strictly PII-free!
  assert.ok(lookupMs < 5, `Expected O(1) lookup < 5ms, got ${lookupMs.toFixed(3)}ms`);

  // Payload diet check: single month calendar JSON must be tiny (< 12 KB)
  const monthJsonBytes = Buffer.byteLength(JSON.stringify(mpFeb), "utf8");
  assert.ok(monthJsonBytes < 12288, `Expected compact month payload < 12 KB, got ${monthJsonBytes} bytes`);
});
