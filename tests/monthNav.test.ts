import test from "node:test";
import assert from "node:assert/strict";
import {
  AVAILABLE_YEARS,
  MONTH_NAV_WAVE_SPECS,
  buildInmateStageSegments,
  buildMonotoneSpline,
  buildMonthNavWavePaths,
  buildPendingNotifications,
  buildYearSwitchMonth,
  computeCoInfected,
  computeMultiSeriesSparklineGeometry,
  computeSparklineGeometry,
  formatDayStepperLabel,
  formatMonthNavUrl,
  formatMonthTitle,
  formatMonthsBackUrl,
  resolveAdjacentDay,
  resolveAdjacentMonth,
} from "../lib/monthNav.ts";

test("resolveAdjacentMonth steps within the same year", () => {
  assert.equal(resolveAdjacentMonth("2026-02", -1, [2026, 2027]), "2026-01");
  assert.equal(resolveAdjacentMonth("2026-02", 1, [2026, 2027]), "2026-03");
});

test("resolveAdjacentMonth rolls chronologically across year boundaries without wrapping", () => {
  assert.equal(resolveAdjacentMonth("2026-12", 1, [2026, 2027]), "2027-01");
  assert.equal(resolveAdjacentMonth("2027-01", -1, [2026, 2027]), "2026-12");
  assert.equal(resolveAdjacentMonth("2026-01", -1, [2025, 2026, 2027]), "2025-12");
});

test("resolveAdjacentMonth returns null at outer year bounds and for invalid inputs", () => {
  assert.equal(resolveAdjacentMonth("2026-01", -1, [2026, 2027]), null);
  assert.equal(resolveAdjacentMonth("2027-12", 1, [2026, 2027]), null);
  assert.equal(resolveAdjacentMonth("2026-13", 1, [2026, 2027]), null);
  assert.equal(resolveAdjacentMonth("invalid", -1, [2026, 2027]), null);
  assert.equal(resolveAdjacentMonth("2026-02", 1, []), null);
});

test("buildYearSwitchMonth preserves month slot and honors allowedYears", () => {
  assert.equal(buildYearSwitchMonth("2026-02", 2027, AVAILABLE_YEARS), "2027-02");
  assert.equal(buildYearSwitchMonth("2027-11", 2026, AVAILABLE_YEARS), "2026-11");
  assert.equal(buildYearSwitchMonth("2026-02", 2024, AVAILABLE_YEARS), null);
  assert.equal(buildYearSwitchMonth("bad", 2027, AVAILABLE_YEARS), null);
});

test("formatMonthTitle and URL helpers preserve exact route state casing", () => {
  assert.equal(formatMonthTitle("2027-01"), "January 2027");
  assert.equal(formatMonthTitle("2026-12"), "December 2026");
  assert.equal(formatMonthNavUrl("MP", "2027-01"), "/dashboard/MP/2027-01");
  assert.equal(formatMonthNavUrl("mp", "2027-01"), "/dashboard/mp/2027-01");
  assert.equal(formatMonthsBackUrl("MP", 2027), "/dashboard/MP?year=2027");
});

test("computeSparklineGeometry handles all-zero year with lifted baseline and flush edges", () => {
  const zero = computeSparklineGeometry(new Array(12).fill(0), 720, 42, 8, 4);
  assert.equal(zero.maxVal, 0);
  assert.equal(zero.baselineY, 38); // 4px lifted above bottom edge of 42px SVG
  assert.ok(zero.spline.linePath.startsWith("M 0.00 38.00"));
  assert.ok(zero.spline.linePath.endsWith("L 720.00 38.00"));
  assert.ok(!zero.spline.linePath.includes("NaN"));
  assert.ok(!zero.spline.areaPath.includes("NaN"));
  assert.ok(zero.vertices.every((v) => v.y === 38 && v.count === 0));
});

test("buildMonotoneSpline stays non-overshooting (y <= baselineY) and flush x=0..width", () => {
  const geom = computeSparklineGeometry(
    [1, 5, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    720,
    42,
    8,
    4
  );
  assert.equal(geom.maxVal, 5);
  assert.equal(geom.vertices[1].y, 8); // peak hits topPad safely
  assert.equal(geom.vertices[3].y, 38); // April rests on lifted baselineY
  assert.ok(geom.spline.linePath.startsWith("M 0.00 "));
  assert.ok(geom.spline.linePath.includes("720.00 38.00"));
  assert.ok(!geom.spline.linePath.includes("NaN"));
  assert.ok(geom.spline.areaPath.endsWith("Z"));

  // Check every numeric y coordinate in generated Bezier segments is <= baselineY
  const coords = geom.spline.linePath.match(/-?\d+\.\d+/g)?.map(Number) || [];
  assert.ok(coords.length > 0);
  for (let i = 1; i < coords.length; i += 2) {
    assert.ok(
      coords[i] <= geom.baselineY + 0.01,
      `Expected spline y=${coords[i]} <= baselineY=${geom.baselineY}`
    );
  }

  // Direct buildMonotoneSpline guard
  const direct = buildMonotoneSpline(
    [
      { x: 0, y: 10 },
      { x: 50, y: 38 },
      { x: 100, y: 38 },
    ],
    38
  );
  assert.ok(!direct.linePath.includes("NaN"));
});

test("computeCoInfected computes unique TB+HIV overlap accurately", () => {
  assert.equal(computeCoInfected(2, 2, 1), 1);
  assert.equal(computeCoInfected(2, 1, 1), 0);
  assert.equal(computeCoInfected(0, 0, 0), 0);
});

test("buildPendingNotifications orders by urgency then oldest date, supports state scoping and empty state", () => {
  const list = buildPendingNotifications([
    { stateCode: "MP", yearMonth: "2026-02", date: "2026-02-18", urgency: "referral", count: 1 },
    { stateCode: "MP", yearMonth: "2026-02", date: "2026-02-19", urgency: "tb_tx", count: 1 },
    { stateCode: "MH", yearMonth: "2026-02", date: "2026-02-10", urgency: "tb_tx", count: 2 },
    { stateCode: "MP", yearMonth: "2026-03", date: "2026-03-05", urgency: "art_tx", count: 1 },
    { stateCode: "MP", yearMonth: "2026-01", urgency: "referral", count: 0 },
  ]);
  assert.equal(list.length, 4);
  assert.equal(list[0].stateCode, "MH"); // TB Tx oldest first
  assert.equal(list[1].urgency, "tb_tx");
  assert.equal(list[2].urgency, "art_tx");
  assert.equal(list[3].urgency, "referral");

  const mpOnly = buildPendingNotifications(
    [
      { stateCode: "MP", yearMonth: "2026-02", date: "2026-02-18", urgency: "tb_tx", count: 1 },
      { stateCode: "MH", yearMonth: "2026-02", date: "2026-02-10", urgency: "tb_tx", count: 2 },
    ],
    "MP"
  );
  assert.equal(mpOnly.length, 1);
  assert.equal(mpOnly[0].href, "/dashboard/MP/2026-02/2026-02-18");

  assert.deepEqual(buildPendingNotifications([]), []);
});

test("computeMultiSeriesSparklineGeometry shares one honest Y-axis, handles ties and all-zero", () => {
  // Follow-up metric (diagnosed=8) higher than screened (5) -> maxVal must be 8
  const entries = Array.from({ length: 12 }, (_, i) =>
    i === 0
      ? { screened: 1, referred: 1, diagnosed: 1, tbTx: 1, artTx: 0 }
      : i === 1
      ? { screened: 5, referred: 4, diagnosed: 8, tbTx: 2, artTx: 2 }
      : { screened: 0, referred: 0, diagnosed: 0, tbTx: 0, artTx: 0 }
  );

  const geom = computeMultiSeriesSparklineGeometry(entries, 720, 42, 8, 4);
  assert.equal(geom.maxVal, 8);
  assert.equal(geom.baselineY, 38);
  // Higher follow-up peaks cleanly at topPad=8 without clipping
  assert.equal(geom.series.diagnosed.vertices[1].y, 8);
  // Tied values share the exact same vertical coordinate
  assert.equal(
    geom.series.tbTx.vertices[1].y,
    geom.series.artTx.vertices[1].y
  );
  assert.equal(
    geom.series.screened.vertices[0].y,
    geom.series.referred.vertices[0].y
  );
  // No overshoot below baselineY on any series
  for (const key of ["screened", "referred", "diagnosed", "tbTx", "artTx"] as const) {
    const line = geom.series[key].spline.linePath;
    assert.ok(!line.includes("NaN"));
    const coords = line.match(/-?\d+\.\d+/g)?.map(Number) || [];
    for (let i = 1; i < coords.length; i += 2) {
      assert.ok(coords[i] <= geom.baselineY + 0.01);
    }
  }

  // All-zero guard
  const zero = computeMultiSeriesSparklineGeometry([], 720, 42, 8, 4);
  assert.equal(zero.maxVal, 0);
  assert.ok(!zero.series.screened.spline.linePath.includes("NaN"));
  assert.ok(zero.series.artTx.vertices.every((v) => v.y === 38));
});

test("resolveAdjacentDay rolls across month and year boundaries within AVAILABLE_YEARS", () => {
  assert.equal(resolveAdjacentDay("2026-02-28", 1, [2026, 2027]), "2026-03-01");
  assert.equal(resolveAdjacentDay("2026-03-01", -1, [2026, 2027]), "2026-02-28");
  assert.equal(resolveAdjacentDay("2026-12-31", 1, [2026, 2027]), "2027-01-01");
  assert.equal(resolveAdjacentDay("2027-01-01", -1, [2026, 2027]), "2026-12-31");
  assert.equal(resolveAdjacentDay("2026-01-01", -1, [2026, 2027]), null);
  assert.equal(resolveAdjacentDay("2027-12-31", 1, [2026, 2027]), null);
  assert.equal(resolveAdjacentDay("2026-02-30", 1, [2026, 2027]), null);
  assert.equal(formatDayStepperLabel("2026-02-18"), "18 FEB 2026");
});

test("buildInmateStageSegments maps all 5 clinical cascade states accurately", () => {
  const normal = buildInmateStageSegments({
    isPresumptive: false,
    isReferred: false,
    isTbDiagnosed: false,
    isHivPositive: false,
    isTbTreatmentInitiated: false,
    isArtInitiated: false,
  });
  assert.deepEqual(normal.map((s) => s.status), ["filled", "empty", "empty", "empty", "empty"]);

  const pendingRef = buildInmateStageSegments({
    isPresumptive: true,
    isReferred: false,
    isTbDiagnosed: false,
    isHivPositive: false,
    isTbTreatmentInitiated: false,
    isArtInitiated: false,
  });
  assert.deepEqual(pendingRef.map((s) => s.status), ["filled", "pending", "empty", "empty", "empty"]);

  const tbPendingTx = buildInmateStageSegments({
    isPresumptive: true,
    isReferred: true,
    isTbDiagnosed: true,
    isHivPositive: false,
    isTbTreatmentInitiated: false,
    isArtInitiated: false,
  });
  assert.deepEqual(tbPendingTx.map((s) => s.status), ["filled", "filled", "filled", "pending", "empty"]);

  const coInfDone = buildInmateStageSegments({
    isPresumptive: true,
    isReferred: true,
    isTbDiagnosed: true,
    isHivPositive: true,
    isTbTreatmentInitiated: true,
    isArtInitiated: true,
  });
  assert.deepEqual(coInfDone.map((s) => s.status), ["filled", "filled", "filled", "filled", "filled"]);

  const hivPendingArt = buildInmateStageSegments({
    isPresumptive: true,
    isReferred: true,
    isTbDiagnosed: false,
    isHivPositive: true,
    isTbTreatmentInitiated: false,
    isArtInitiated: false,
  });
  assert.deepEqual(hivPendingArt.map((s) => s.status), ["filled", "filled", "filled", "empty", "pending"]);
});

test("buildMonthNavWavePaths renders all 6 cascade series with per-series sqrt scaling and honest zero floor", () => {
  const buckets = Array.from({ length: 12 }, (_, i) =>
    i === 1
      ? { ym: "2026-02", screened: 14820, suspected: 812, referred: 46, diagnosed: 24, tbTreatment: 19, artInitiated: 1 }
      : i === 6
      ? { ym: "2026-07", screened: 9400, suspected: 520, referred: 31, diagnosed: 15, tbTreatment: 11, artInitiated: 1 }
      : { ym: `2026-${String(i + 1).padStart(2, "0")}`, screened: 0, suspected: 0, referred: 0, diagnosed: 0, tbTreatment: 0, artInitiated: 0 }
  );

  const geom = buildMonthNavWavePaths(buckets, 720, 62, 6, 8);
  assert.equal(geom.hasAnyData, true);
  assert.equal(geom.baselineY, 54); // 62 - 8
  assert.equal(MONTH_NAV_WAVE_SPECS.length, 6);

  // Verify Royal Violet Referred series (#6D28D9) matches Pass 27C Car 03
  const referredSpec = MONTH_NAV_WAVE_SPECS.find((s) => s.key === "referred");
  assert.ok(referredSpec);
  assert.equal(referredSpec.color, "#6D28D9");

  // Even tiny artInitiated=1 peaks visibly elevated inside its own 20% ceiling tier (baselineY - peak > 9px)
  const artPeakY = geom.series.artInitiated.vertices[1].y;
  assert.ok(geom.baselineY - artPeakY > 9, `Expected elevated ART wave, got delta=${geom.baselineY - artPeakY}`);

  // All 6 peak heights respect strict descending tier ceilings
  assert.ok(geom.series.screened.vertices[1].y < geom.series.suspected.vertices[1].y);
  assert.ok(geom.series.suspected.vertices[1].y < geom.series.referred.vertices[1].y);
  assert.ok(geom.series.referred.vertices[1].y < geom.series.diagnosed.vertices[1].y);
  assert.ok(geom.series.diagnosed.vertices[1].y < geom.series.tbTreatment.vertices[1].y);
  assert.ok(geom.series.tbTreatment.vertices[1].y < geom.series.artInitiated.vertices[1].y);

  // Zero months stay strictly pinned to baselineY & splines never overshoot below baselineY or emit NaN
  for (const spec of MONTH_NAV_WAVE_SPECS) {
    const s = geom.series[spec.key];
    assert.equal(s.vertices[0].y, geom.baselineY);
    assert.equal(s.vertices[11].y, geom.baselineY);
    assert.ok(!s.spline.linePath.includes("NaN"));
    const coords = s.spline.linePath.match(/-?\d+\.\d+/g)?.map(Number) || [];
    for (let i = 1; i < coords.length; i += 2) {
      assert.ok(
        coords[i] <= geom.baselineY + 0.01,
        `Expected ${spec.key} spline y=${coords[i]} <= baselineY=${geom.baselineY}`
      );
    }
  }

  // All-zero fallback guard
  const zero = buildMonthNavWavePaths([], 720, 62, 6, 8);
  assert.equal(zero.hasAnyData, false);
  for (const spec of MONTH_NAV_WAVE_SPECS) {
    assert.equal(zero.series[spec.key].maxVal, 0);
    assert.ok(!zero.series[spec.key].spline.linePath.includes("NaN"));
    assert.ok(zero.series[spec.key].vertices.every((v) => v.y === zero.baselineY));
  }
});
