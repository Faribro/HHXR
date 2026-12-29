import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  buildPmBreakdownCsv,
  computeConsolidatedTotals,
  filterAndSortStateRows,
  getLinkageTone,
  getStateBadgeColor,
} from "../lib/pmBreakdownModel.ts";
import type { StateSummaryRow } from "../types/hhxr.ts";

function makeRow(overrides: Partial<StateSummaryRow> & { code: string; name: string }): StateSummaryRow {
  const kpis = {
    screened: 2,
    readyInDrive: 2,
    readyPct: 100,
    referred: 1,
    referredPct: 50,
    documented: 1,
    diagnosedTotal: 1,
    diagnosedPct: 100,
    diagnosedTb: 1,
    diagnosedHiv: 0,
    tbTreatmentInitiated: 1,
    tbLinkagePct: 100,
    tbPending: 0,
    artInitiated: 0,
    artLinkagePct: 0,
    artPending: 0,
    pendingFollowUp: 0,
    completed: 1,
    avgLinkageDays: 2,
    ...(overrides.kpis || {}),
  };
  return {
    code: overrides.code,
    name: overrides.name,
    folderUrl: `https://drive.google.com/drive/folders/f-${overrides.code}`,
    pcTrackerUrl: overrides.pcTrackerUrl === undefined ? `https://docs.google.com/spreadsheets/d/pc-${overrides.code}` : overrides.pcTrackerUrl,
    spmTrackerUrl: overrides.spmTrackerUrl === undefined ? `https://docs.google.com/spreadsheets/d/spm-${overrides.code}` : overrides.spmTrackerUrl,
    status: "connected",
    lastSyncedAt: "2026-12-24T00:00:00.000Z",
    kpis,
  };
}

const SAMPLE_ROWS: StateSummaryRow[] = [
  makeRow({ code: "GJ", name: "Gujarat" }),
  makeRow({
    code: "MP",
    name: "Madhya Pradesh",
    kpis: {
      screened: 7,
      readyInDrive: 7,
      readyPct: 100,
      referred: 6,
      referredPct: 86,
      documented: 5,
      diagnosedTotal: 4,
      diagnosedPct: 80,
      diagnosedTb: 3,
      diagnosedHiv: 2,
      tbTreatmentInitiated: 2,
      tbLinkagePct: 67,
      tbPending: 1,
      artInitiated: 1,
      artLinkagePct: 50,
      artPending: 1,
      pendingFollowUp: 4,
      completed: 1,
      avgLinkageDays: 3,
    },
  }),
  makeRow({ code: "MH", name: "Maharashtra", spmTrackerUrl: null }),
];

test("filterAndSortStateRows supports search by name or code, pendingOnly, and sorting", () => {
  assert.deepEqual(
    filterAndSortStateRows(SAMPLE_ROWS, { searchQuery: "madhya" }).map((r) => r.code),
    ["MP"]
  );
  assert.deepEqual(
    filterAndSortStateRows(SAMPLE_ROWS, { searchQuery: "mp" }).map((r) => r.code),
    ["MP"]
  );
  assert.deepEqual(
    filterAndSortStateRows(SAMPLE_ROWS, { pendingOnly: true }).map((r) => r.code),
    ["MP"]
  );
  assert.deepEqual(
    filterAndSortStateRows(SAMPLE_ROWS, { sortKey: "screened", sortDir: "desc" }).map((r) => r.code),
    ["MP", "GJ", "MH"]
  );
  assert.deepEqual(
    filterAndSortStateRows(SAMPLE_ROWS, { sortKey: "name", sortDir: "asc" }).map((r) => r.code),
    ["GJ", "MP", "MH"]
  );
});

test("computeConsolidatedTotals sums integers and computes exact weighted linkage percentages", () => {
  const totals = computeConsolidatedTotals(SAMPLE_ROWS);
  assert.equal(totals.totalStates, 3);
  assert.equal(totals.screened, 11);
  assert.equal(totals.suspected, 8);
  assert.equal(totals.referred, 7);
  assert.equal(totals.diagnosed, 6);
  assert.equal(totals.pendingFollowUp, 4);
  assert.equal(totals.tbNum, 4);
  assert.equal(totals.tbDenom, 5);
  assert.equal(Math.round(totals.tbLinkagePct!), 80);
  assert.equal(totals.artNum, 1);
  assert.equal(totals.artDenom, 2);
  assert.equal(Math.round(totals.artLinkagePct!), 50);
  assert.equal(totals.trackersLinkedCount, 2);

  // Empty denominator returns null (rendered as em-dash)
  const emptyTotals = computeConsolidatedTotals([
    makeRow({
      code: "GA",
      name: "Goa",
      kpis: { ...SAMPLE_ROWS[0]!.kpis, diagnosedTb: 0, tbTreatmentInitiated: 0, diagnosedHiv: 0, artInitiated: 0 },
    }),
  ]);
  assert.equal(emptyTotals.tbLinkagePct, null);
  assert.equal(emptyTotals.artLinkagePct, null);
});

test("getLinkageTone maps emerald >= 80, amber 1..79, and muted 0/null", () => {
  assert.equal(getLinkageTone(100), "emerald");
  assert.equal(getLinkageTone(80), "emerald");
  assert.equal(getLinkageTone(67), "amber");
  assert.equal(getLinkageTone(1), "amber");
  assert.equal(getLinkageTone(0), "muted");
  assert.equal(getLinkageTone(null), "muted");
});

test("buildPmBreakdownCsv outputs filtered rows and consolidated total with zero PII", () => {
  const totals = computeConsolidatedTotals(SAMPLE_ROWS);
  const csv = buildPmBreakdownCsv(SAMPLE_ROWS, totals);
  const lines = csv.split("\n");
  assert.equal(lines.length, 5);
  assert.ok(lines[0]!.startsWith("State,Code,Screened,Suspected,Referred,Diagnosed"));
  assert.ok(lines[4]!.includes("CONSOLIDATED TOTAL (3 STATES)"));
  assert.ok(lines[4]!.includes(",11,8,7,6,80%,50%,4,"));
});

test("getStateBadgeColor returns exact light-comic pastel fills and deterministic fallback", () => {
  assert.equal(getStateBadgeColor("BR"), "#E0F2FE");
  assert.equal(getStateBadgeColor("CG"), "#D1FAE5");
  assert.equal(getStateBadgeColor("GJ"), "#FEF3C7");
  assert.equal(getStateBadgeColor("MP"), "#FFE4E6");
  assert.equal(getStateBadgeColor("MH"), "#EDE9FE");
  assert.equal(getStateBadgeColor("UK"), "#CCFBF1");
  assert.equal(getStateBadgeColor("GA"), "#FCE7F3");
  assert.ok(/^#[0-9A-F]{6}$/i.test(getStateBadgeColor("TR")));
});

test("PmConsolidatedClient removes Linelist from Actions and keeps strictly 2 tracker menu items", () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), "components/hhxr/PmConsolidatedClient.tsx"),
    "utf8"
  );
  assert.equal(src.includes("Linelist"), false, "Linelist must not appear inside PmConsolidatedClient");
  assert.equal(src.includes("Open PC Tracker"), true);
  assert.equal(src.includes("Open SPM &amp; M&amp;E Tracker"), true);
  assert.equal(src.includes('role="menu"'), true);
  assert.equal(src.includes('role="menuitem"'), true);
  assert.equal(src.includes("createPortal"), true);
});
