import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  clampPct,
  computeCascadeMetrics,
  fromCascadeKpis,
  toCascadeKpis,
} from "../lib/metrics/cascadeMetrics.ts";
import { buildCompiledDashboardIndex } from "../lib/compiledIndex.ts";
import { computeConsolidatedTotals } from "../lib/pmBreakdownModel.ts";
import { computeCascadeFunnel, formatPercentLabel } from "../lib/heatmapModel.ts";
import { aggregateRecordsToGisMetrics } from "../lib/gis/mapAggregation.ts";
import type { InmateRecord, StateManifest } from "../types/hhxr.ts";

function makeRecord(overrides: Partial<InmateRecord> & { inmateId: string; stateCode: string }): InmateRecord {
  return {
    normalizedId: overrides.inmateId.toUpperCase(),
    stateName: overrides.stateName || overrides.stateCode,
    patientName: "Redacted",
    age: "30",
    sex: "M",
    prisonFacility: "Central Jail",
    district: "District A",
    cxrDate: overrides.cxrDate ?? "2026-04-10",
    cxrDateDisplay: "10th Apr'26",
    cxrResult: "Normal",
    hasDriveReady: true,
    referralStatus: "",
    referralFacility: "",
    referralDate: "",
    testMethod: "",
    testResult: "",
    diagnosisResult: "",
    diagnosisDate: "",
    hivStatus: "",
    labNumber: "",
    tbTreatmentStatus: "",
    tbTreatmentDate: "",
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
    isPresumptive: false,
    isReferred: false,
    isTbDiagnosed: false,
    isHivPositive: false,
    isTbTreatmentInitiated: false,
    isArtInitiated: false,
    derivedStatus: "completed",
    derivedStatusLabel: "Completed",
    nextStep: "none",
    ...overrides,
  };
}

function makeManifest(code: string, name: string): StateManifest {
  return {
    code,
    name,
    folderId: `f-${code}`,
    folderUrl: `https://drive.google.com/drive/folders/f-${code}`,
    pcTracker: null,
    spmTracker: null,
    status: "connected",
    lastSyncedAt: "2026-12-29T00:00:00.000Z",
  };
}

test("Single source of truth: Train, State Table, Heatmap (All), and 3D Map agree identically", () => {
  const mpRecords: InmateRecord[] = [
    // Normal screened in 2026
    makeRecord({ inmateId: "MP-1", stateCode: "MP", cxrDate: "2026-02-01" }),
    // Suspected ONLY (not referred yet) — pending referral
    makeRecord({
      inmateId: "MP-2",
      stateCode: "MP",
      cxrDate: "2026-02-02",
      isPresumptive: true,
      derivedStatus: "pending_referral",
    }),
    // Undated TB-only diagnosed & treated (mirrors MP's real 83 undated TB+ rows!)
    makeRecord({
      inmateId: "MP-3",
      stateCode: "MP",
      cxrDate: "",
      isPresumptive: true,
      isReferred: true,
      referralDate: "",
      referralFacility: "",
      isTbDiagnosed: true,
      isTbTreatmentInitiated: true,
      tbTreatmentDate: "2026-03-05",
      derivedStatus: "pending_diagnosis",
    }),
  ];

  const mhRecords: InmateRecord[] = [
    // Documented referral + TB-HIV co-infected, initiated on both TB Tx and ART
    makeRecord({
      inmateId: "MH-1",
      stateCode: "MH",
      cxrDate: "2026-05-12",
      isPresumptive: true,
      isReferred: true,
      referralDate: "2026-05-14",
      referralFacility: "DTC Pune",
      isTbDiagnosed: true,
      isHivPositive: true,
      isTbTreatmentInitiated: true,
      tbTreatmentDate: "2026-05-15",
      isArtInitiated: true,
      artDate: "2026-05-18",
      derivedStatus: "completed",
    }),
    // Documented referral + HIV-only on ART
    makeRecord({
      inmateId: "MH-2",
      stateCode: "MH",
      cxrDate: "2026-06-01",
      isPresumptive: true,
      isReferred: true,
      referralDate: "2026-06-02",
      referralFacility: "DTC Mumbai",
      isHivPositive: true,
      isArtInitiated: true,
      artDate: "2026-06-03",
      derivedStatus: "completed",
    }),
    // Suspected + pending diagnosis (2026)
    makeRecord({
      inmateId: "MH-3",
      stateCode: "MH",
      cxrDate: "2026-07-10",
      isPresumptive: true,
      isReferred: true,
      referralFacility: "DTC Nagpur",
      derivedStatus: "pending_diagnosis",
    }),
    // TB-only pending treatment (2026)
    makeRecord({
      inmateId: "MH-4",
      stateCode: "MH",
      cxrDate: "2026-08-01",
      isPresumptive: true,
      isReferred: true,
      referralFacility: "DTC Thane",
      isTbDiagnosed: true,
      derivedStatus: "pending_treatment",
    }),
  ];

  const allRecords = [...mpRecords, ...mhRecords];

  // 1. Canonical Cascade Metrics (Train ground truth)
  const canonical = computeCascadeMetrics(allRecords);
  const trainKpis = toCascadeKpis(canonical);

  // 2. Compiled Index & State-Wise Breakdown sum
  const compiled = buildCompiledDashboardIndex(
    [
      { manifest: makeManifest("MP", "Madhya Pradesh"), records: mpRecords },
      { manifest: makeManifest("MH", "Maharashtra"), records: mhRecords },
    ],
    "demo",
    "2026-12-29T00:00:00.000Z",
    [2026, 2027]
  );
  const pm2026 = compiled.pmByYear["2026"]!;
  const tableTotals = computeConsolidatedTotals(pm2026.states);

  // 3. Activity Heatmap (All scope)
  const heatAll = computeCascadeFunnel(pm2026.heatmap, "all", null, {
    screened: canonical.screened,
    suspected: canonical.suspected,
    referred: canonical.referred,
    diagnosed: canonical.diagnosedTotal,
    linked: canonical.linkedPatients,
    pendingFollowUp: canonical.pendingFollowUp,
  });

  // 4. Activity Heatmap (2026 dated-only scope)
  const heat2026 = computeCascadeFunnel(pm2026.heatmap, 2026, null);

  // 5. 3D GIS Map aggregator
  const mapMetrics = aggregateRecordsToGisMetrics(allRecords);

  // Exact equality across ALL 4 surfaces
  assert.equal(canonical.screened, 7);
  assert.equal(canonical.suspected, 6);
  assert.equal(canonical.referred, 5); // Includes MP-3 implied referral (TB+ diagnosed & treated with blank Col S/T)
  assert.equal(canonical.missingReferralDateOnDiagnosedCount, 2); // MP-3 + MH-4 missing Col S referral date
  assert.equal(canonical.diagnosedTotal, 4); // MH-1 (TB-HIV), MH-2 (HIV), MP-3 (TB), MH-4 (TB)
  assert.equal(canonical.diagnosedTb, 3);
  assert.equal(canonical.diagnosedHiv, 2);
  assert.equal(canonical.tbHivCoinfected, 1);
  assert.equal(canonical.tbTreatmentInitiated, 2);
  assert.equal(canonical.artInitiated, 2);
  assert.equal(canonical.linkedPatients, 3); // unique: MP-3, MH-1, MH-2
  assert.equal(canonical.pendingFollowUp, 4);

  // Train vs Table Totals
  assert.equal(tableTotals.screened, trainKpis.screened);
  assert.equal(tableTotals.suspected, trainKpis.referred);
  assert.equal(tableTotals.referred, trainKpis.documented);
  assert.equal(tableTotals.diagnosed, trainKpis.diagnosedTotal);
  assert.equal(tableTotals.tbNum, trainKpis.tbTreatmentInitiated);
  assert.equal(tableTotals.artNum, trainKpis.artInitiated);
  assert.equal(tableTotals.pendingFollowUp, trainKpis.pendingFollowUp);

  // Train vs Heatmap (All)
  assert.equal(heatAll.screened, canonical.screened);
  assert.equal(heatAll.suspected, canonical.suspected);
  assert.equal(heatAll.referred, canonical.referred);
  assert.equal(heatAll.diagnosed, canonical.diagnosedTotal);
  assert.equal(heatAll.linked, canonical.linkedPatients);
  assert.equal(heatAll.pendingFollowUp, canonical.pendingFollowUp);

  // Train vs 3D Map
  assert.equal(mapMetrics.screened, canonical.screened);
  assert.equal(mapMetrics.suspected, canonical.suspected);
  assert.equal(mapMetrics.referred, canonical.referred);
  assert.equal(mapMetrics.diagnosedTotal, canonical.diagnosedTotal);
  assert.equal(mapMetrics.tbTreatment, canonical.tbTreatmentInitiated);
  assert.equal(mapMetrics.artInitiated, canonical.artInitiated);
  assert.equal(mapMetrics.pendingFollowUp, canonical.pendingFollowUp);

  // Undated summary explicitly accounts for MP-3 so zero rows disappear silently
  assert.equal(pm2026.undatedSummary?.screened, 1);
  assert.equal(pm2026.undatedSummary?.diagnosed, 1);
  assert.equal(heat2026.screened + (pm2026.undatedSummary?.screened ?? 0), canonical.screened);
  assert.equal(heat2026.diagnosed + (pm2026.undatedSummary?.diagnosed ?? 0), canonical.diagnosedTotal);
});

test("pendingPct divides by suspected (never diagnosed) and clamps safely to [0, 100]", () => {
  const realShape = fromCascadeKpis({
    screened: 125751,
    readyInDrive: 125751,
    readyPct: 100,
    referred: 6918, // suspected pool
    referredPct: 5.5,
    documented: 87, // referred
    diagnosedTotal: 202,
    diagnosedPct: 2.9,
    diagnosedTb: 201,
    diagnosedHiv: 5,
    tbTreatmentInitiated: 161,
    tbLinkagePct: 80.1,
    tbPending: 40,
    artInitiated: 5,
    artLinkagePct: 100,
    artPending: 0,
    pendingFollowUp: 6832,
    completed: 118919,
    avgLinkageDays: 2,
  });

  assert.equal(realShape.suspected, 6918);
  assert.equal(realShape.referred, 87);
  assert.equal(realShape.pendingPct, 98.8);
  assert.ok(realShape.pendingPct <= 100);
  assert.equal(clampPct(6737, 118), 100);
  assert.equal(formatPercentLabel(6737, 6822), "98.8%");
  assert.equal(formatPercentLabel(6737, 118), "100%");
});

test("UI labels never mislabel Suspected as Referred and tooltip cannot cover adjacent card", () => {
  const root = process.cwd();
  const pmClient = fs.readFileSync(
    path.join(root, "components/hhxr/PmConsolidatedClient.tsx"),
    "utf8"
  );
  assert.match(pmClient, /label="Suspected"/);
  assert.match(pmClient, /label="Referred"/);
  assert.match(pmClient, /rowM\.suspected/);
  assert.match(pmClient, /rowM\.referred/);
  assert.match(pmClient, /totals\.suspected/);
  assert.match(pmClient, /useState<"all" \| number>\("all"\)/);

  const heatmap = fs.readFileSync(
    path.join(root, "components/hhxr/ConsistencyHeatmap.tsx"),
    "utf8"
  );
  assert.match(heatmap, /2\. SUSPECTED/);
  assert.match(heatmap, /ALL RECORDS · MATCHES CASCADE TRAIN/);
  assert.match(heatmap, /ONLY ·/);
  assert.match(heatmap, /bottom-\[calc\(100%\+6px\)\]/);
  assert.match(heatmap, /z-40/);
});
