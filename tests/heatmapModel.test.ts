import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  normalizeClinicalDateToIST,
  normalizeClinicalDateToISTWithDiag,
} from "../lib/dateUtils.ts";
import {
  buildYearCalendarGrid,
  computeHeatmapKpis,
  computeQuartileScale,
  formatIstTooltipDate,
  WEEKDAY_LABELS,
} from "../lib/heatmapModel.ts";

test("buildYearCalendarGrid computes exact UTC Monday-indexed geometry for 2026 and 2027", () => {
  const g2026 = buildYearCalendarGrid(2026);
  assert.equal(g2026.dayCount, 365);
  assert.equal(g2026.colCount, 53);
  assert.equal(g2026.firstDayRow, 3); // 2026-01-01 = THU
  assert.equal(g2026.lastDayRow, 3); // 2026-12-31 = THU
  assert.equal(g2026.monthPositions.length, 12);

  const g2027 = buildYearCalendarGrid(2027);
  assert.equal(g2027.dayCount, 365);
  assert.equal(g2027.colCount, 53);
  assert.equal(g2027.firstDayRow, 4); // 2027-01-01 = FRI
  assert.equal(g2027.lastDayRow, 4); // 2027-12-31 = FRI
  assert.equal(g2027.monthPositions.length, 12);
});

test("normalizeClinicalDateToIST repairs swapped YYYY-DD-MM and parses mixed Indian formats", () => {
  // Swapped ISO dates when expectedTabMonth is known
  const r1 = normalizeClinicalDateToISTWithDiag("2026-10-08", 8);
  assert.equal(r1.iso, "2026-08-10");
  assert.equal(r1.swapped, true);

  const r2 = normalizeClinicalDateToISTWithDiag("2026-01-07", 7);
  assert.equal(r2.iso, "2026-07-01");
  assert.equal(r2.swapped, true);

  const r3 = normalizeClinicalDateToISTWithDiag("2026-01-06", 6);
  assert.equal(r3.iso, "2026-06-01");
  assert.equal(r3.swapped, true);

  // Mixed DD/M-YYYY and dotted DD.MM.YYYY
  assert.equal(normalizeClinicalDateToIST("30/7-2026"), "2026-07-30");
  assert.equal(normalizeClinicalDateToIST("31.03.2026"), "2026-03-31");
  assert.equal(normalizeClinicalDateToIST("18/02/2026"), "2026-02-18");

  // Impossible dates rejected
  assert.equal(normalizeClinicalDateToIST("30/02/2026"), null);
  assert.equal(normalizeClinicalDateToIST("2026-13-01"), null);
});

test("computeHeatmapKpis & computeQuartileScale calculate live totals, peak, streak, and metric splits", () => {
  const buckets = [
    { date: "2026-08-05", count: 100, level: 2 as const, screened: 80, followUps: 20 },
    { date: "2026-08-06", count: 200, level: 3 as const, screened: 150, followUps: 50 },
    { date: "2026-08-07", count: 407, level: 4 as const, screened: 407, followUps: 0 },
    { date: "2026-08-10", count: 50, level: 1 as const, screened: 50, followUps: 0 },
  ];

  const allKpi = computeHeatmapKpis(buckets, 2026, "all");
  assert.equal(allKpi.totalRecords, 757);
  assert.equal(allKpi.activeCampDays, 4);
  assert.equal(allKpi.peakDay?.date, "2026-08-07");
  assert.equal(allKpi.peakDay?.shortLabel, "07 AUG");
  assert.equal(allKpi.longestStreak, 3);

  const screenedKpi = computeHeatmapKpis(buckets, 2026, "screened");
  assert.equal(screenedKpi.totalRecords, 687);

  const fuKpi = computeHeatmapKpis(buckets, 2026, "followUps");
  assert.equal(fuKpi.totalRecords, 70);
  assert.equal(fuKpi.activeCampDays, 2);

  const q = computeQuartileScale([50, 100, 200, 407]);
  assert.equal(q.levelFor(0), 0);
  assert.equal(q.levelFor(50), 1);
  assert.equal(q.levelFor(100), 2);
  assert.equal(q.levelFor(200), 3);
  assert.equal(q.levelFor(407), 4);
});

test("WEEKDAY_LABELS renders all 7 days MON-SUN and formatIstTooltipDate is TZ-safe", () => {
  assert.deepEqual([...WEEKDAY_LABELS], ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"]);
  assert.equal(formatIstTooltipDate("2026-08-07"), "Fri, 07 Aug 2026");

  const src = fs.readFileSync(
    path.join(process.cwd(), "components/hhxr/ConsistencyHeatmap.tsx"),
    "utf8"
  );
  assert.equal(src.includes("WEEKDAY_LABELS"), true);
  assert.equal(src.includes("All"), true);
  assert.equal(src.includes("Screened"), true);
  assert.equal(src.includes("Follow-Ups"), true);
});

import {
  computeCascadeFunnel,
  computeSqrtBarWidth,
  EMERALD_HEATMAP_PALETTE,
  formatDmySlash,
  formatIstUpperDate,
  formatPercentLabel,
  getHeatmapPalette,
  RED_HEATMAP_PALETTE,
} from "../lib/heatmapModel.ts";

test("Pass 26B: computeCascadeFunnel aggregates full year and single clicked day safely", () => {
  const buckets = [
    {
      date: "2026-10-28",
      count: 412,
      level: 4 as const,
      screened: 412,
      followUps: 48,
      suspected: 48,
      documented: 12,
      referred: 12,
      diagnosed: 14,
      linked: 11,
      pendingFollowUp: 3,
    },
    {
      date: "2026-10-29",
      count: 5,
      level: 1 as const,
      screened: 0,
      followUps: 5,
      suspected: 0,
      documented: 0,
      referred: 0,
      diagnosed: 0,
      linked: 0,
      pendingFollowUp: 5,
    },
  ];

  const fullYear = computeCascadeFunnel(buckets, 2026, null);
  assert.equal(fullYear.screened, 412);
  assert.equal(fullYear.suspected, 48);
  assert.equal(fullYear.referred, 12);
  assert.equal(fullYear.diagnosed, 14);
  assert.equal(fullYear.linked, 11);
  assert.equal(fullYear.pendingFollowUp, 8);

  const singleDay = computeCascadeFunnel(buckets, 2026, "2026-10-28");
  assert.equal(singleDay.screened, 412);
  assert.equal(singleDay.pendingFollowUp, 3);

  // Zero-screening day with follow-ups produces zero NaN/Infinity
  const zeroScreenDay = computeCascadeFunnel(buckets, 2026, "2026-10-29");
  assert.equal(zeroScreenDay.screened, 0);
  assert.equal(zeroScreenDay.pendingFollowUp, 5);
  assert.equal(formatPercentLabel(zeroScreenDay.suspected, zeroScreenDay.screened), "0%");
  assert.equal(formatPercentLabel(48, 412), "11.7%");
  assert.equal(formatPercentLabel(6737, 118), "100%"); // clamped; never 5709%!
  assert.equal(computeSqrtBarWidth(0, 412), 0);
  assert.ok(computeSqrtBarWidth(14, 412) >= 6);
  assert.equal(formatDmySlash("2026-10-28"), "28/10/2026");
  assert.equal(formatIstUpperDate("2026-10-28"), "WED, 28 OCT 2026");
});

test("Pass 26B: Follow-Ups uses red-shade palette & cobalt Today ring; old KPIs removed", () => {
  assert.equal(getHeatmapPalette("all"), EMERALD_HEATMAP_PALETTE);
  assert.equal(getHeatmapPalette("screened"), EMERALD_HEATMAP_PALETTE);
  assert.equal(getHeatmapPalette("followUps"), RED_HEATMAP_PALETTE);
  assert.equal(RED_HEATMAP_PALETTE.swatches[1].bg, "#FECDD3");
  assert.equal(RED_HEATMAP_PALETTE.swatches[2].bg, "#FB7185");
  assert.equal(RED_HEATMAP_PALETTE.swatches[3].bg, "#E11D48");
  assert.equal(RED_HEATMAP_PALETTE.swatches[4].bg, "#9F1239");
  assert.equal(RED_HEATMAP_PALETTE.todayBorder, "#1D4ED8");

  const src = fs.readFileSync(
    path.join(process.cwd(), "components/hhxr/ConsistencyHeatmap.tsx"),
    "utf8"
  );
  assert.equal(src.includes("ACTIVE CAMP DAYS"), false);
  assert.equal(src.includes("PEAK DAY"), false);
  assert.equal(src.includes("LONGEST STREAK"), false);
  assert.equal(src.includes("1. SCREENED"), true);
  assert.equal(src.includes("2. SUSPECTED"), true);
  assert.equal(src.includes("2. REFERRED"), false);
  assert.equal(src.includes("3. DIAGNOSED"), true);
  assert.equal(src.includes("4. LINKED / INITIATED"), true);
  assert.equal(src.includes("5. PENDING FOLLOW-UP"), true);
  assert.equal(src.includes("Filtered Day"), true);
  assert.equal(src.includes("formatPercentLabel(funnel.pendingFollowUp, funnel.diagnosed)"), false);
  assert.equal(src.includes("formatPercentLabel(funnel.pendingFollowUp, funnel.suspected)"), true);
});
