import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  clearGeographicKeyCache,
  matchDistrictKey,
  normalizeGeographicKey,
} from "../lib/gis/normalizeGeographicKey.ts";
import {
  getGisStateConfig,
  HHXR_GIS_STATES,
} from "../lib/gis/stateRegistry.ts";
import {
  buildOfflineVectorStyle,
  buildSatelliteHybridStyle,
  resolveTerrainBaseStyle,
  TERRAIN_MODES,
} from "../lib/gis/terrainStyles.ts";
import {
  buildDistrictHotspots,
  buildStateDistrictBreakdown,
  filterRecordsByDateRange,
  filterRecordsByMonth,
} from "../lib/gis/mapAggregation.ts";
import {
  computeLogNormalizedWeight,
  computeP95,
  GIS_METRICS,
  THERMAL_HEATMAP_RAMP,
} from "../lib/gis/mapMetrics.ts";
import {
  formatTimelineDockLabel,
  getMonthDateRange,
  getNextPlaybackMonthIndex,
  getPlaybackStartIndex,
  shouldPinBottomHud,
  shouldPinTopHud,
} from "../lib/gis/hudState.ts";
import {
  computeClampedTooltipPosition,
  decodeTopoToGeoJson,
  extractDistrictName,
  hotspotsToDistrictMetricNodes,
  hydrateStateDistrictFeatures,
  resolveZoomDrilldownState,
  shouldClearDrilldownOnZoom,
} from "../lib/gis/geojsonHelpers.ts";
import { evaluateAuthorizedScope } from "../lib/auth/authorization.ts";
import type { InmateRecord } from "../types/hhxr.ts";

function mkRecord(overrides: Partial<InmateRecord>): InmateRecord {
  return {
    inmateId: "ID-1",
    normalizedId: "ID-1",
    stateCode: "GJ",
    stateName: "Gujarat",
    patientName: "Redacted",
    age: "30",
    sex: "M",
    prisonFacility: "Rajkot Central Jail",
    district: "Rajkot District",
    cxrDate: "2026-04-09",
    cxrDateDisplay: "9th Apr'26",
    cxrResult: "Presumptive",
    hasDriveReady: true,
    referralStatus: "",
    referralFacility: "DTU Rajkot",
    referralDate: "2026-04-10",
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
    isPresumptive: true,
    isReferred: true,
    isTbDiagnosed: false,
    isHivPositive: false,
    isTbTreatmentInitiated: false,
    isArtInitiated: false,
    derivedStatus: "pending_diagnosis",
    ...overrides,
  } as InmateRecord;
}

test("normalizeGeographicKey handles casing, suffixes, facilities, and spelling aliases", () => {
  clearGeographicKeyCache();
  assert.equal(normalizeGeographicKey("Rajkot District"), "rajkot");
  assert.equal(normalizeGeographicKey("  Central Jail, Rajkot (GJ)  "), "rajkot");
  assert.equal(normalizeGeographicKey("Baroda Urban"), "vadodara");
  assert.equal(normalizeGeographicKey("Panchmahals"), "panchmahal");
  assert.equal(normalizeGeographicKey("Ahmadabad Rural"), "ahmedabad");
  assert.equal(normalizeGeographicKey("Poona City"), "pune");
  assert.equal(normalizeGeographicKey("Baramula District"), "baramulla");
  assert.equal(normalizeGeographicKey("Narmadapuram"), "hoshangabad");
  assert.equal(normalizeGeographicKey("Panaji"), "northgoa");
  assert.equal(normalizeGeographicKey("Chhatrapati Sambhajinagar"), "aurangabad");
  assert.equal(normalizeGeographicKey("North Goa District"), "northgoa");
  assert.equal(normalizeGeographicKey(null), "");
});

test("matchDistrictKey joins live HHXR district & facility names to TopoJSON district keys", () => {
  const gujaratKeys = ["rajkot", "ahmedabad", "vadodara", "surat", "kutch"];
  assert.equal(matchDistrictKey("Rajkot District", "Rajkot Central Jail", gujaratKeys), "rajkot");
  assert.equal(matchDistrictKey("", "Central Jail, Baroda", gujaratKeys), "vadodara");
  assert.equal(matchDistrictKey("Ahmadabad", null, gujaratKeys), "ahmedabad");
  assert.equal(matchDistrictKey("Unknown Place", "Unknown Facility", gujaratKeys), null);
});

test("All 8 HHXR state GeoJSON/TopoJSON assets exist and extractDistrictName works across all 8", () => {
  assert.equal(HHXR_GIS_STATES.length, 8);
  const publicDir = path.resolve(process.cwd(), "public");
  for (const st of HHXR_GIS_STATES) {
    const filePath = path.join(publicDir, st.geojsonFile.replace(/^\//, ""));
    assert.equal(existsSync(filePath), true, `Missing ${st.geojsonFile}`);
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as {
      type: string;
      objects?: Record<string, { geometries?: unknown[] }>;
    };
    assert.equal(parsed.type, "Topology");
    assert.ok((parsed.objects?.districts?.geometries?.length || 0) >= 2);

    const fc = decodeTopoToGeoJson(parsed);
    assert.ok(fc.features.length >= 2, `Expected >=2 features for ${st.code}`);
    for (const f of fc.features) {
      const name = extractDistrictName(f.properties as Record<string, unknown> | null, "");
      assert.ok(name.length > 0, `Empty district name in ${st.code}`);
    }
  }
  assert.equal(existsSync(path.join(publicDir, "geojson", "ladakh.json")), true);
  assert.equal(existsSync(path.join(publicDir, "geojson", "cities.json")), true);
  assert.equal(existsSync(path.join(publicDir, "geojson", "india-districts.json")), true);
  assert.equal(existsSync(path.join(publicDir, "maplibre-gl-worker.mjs")), true);
  assert.equal(getGisStateConfig("gj")?.name, "Gujarat");
  assert.equal(getGisStateConfig("ZZ"), null);
});

test("All 7 terrain modes resolve cleanly with swatches/hints and offline style makes zero external calls", () => {
  assert.equal(TERRAIN_MODES.length, 7);
  const ids = TERRAIN_MODES.map((m) => m.id);
  assert.deepEqual(ids, [
    "topo3d",
    "satellite3d",
    "daylight",
    "tactical",
    "hypsometric",
    "logistics",
    "offline",
  ]);
  for (const m of TERRAIN_MODES) {
    assert.ok(m.hint.length > 0);
    assert.ok(m.swatch.length > 0);
  }

  const offline = buildOfflineVectorStyle();
  assert.equal(offline.version, 8);
  assert.deepEqual(offline.sources, {});
  assert.equal(JSON.stringify(offline).includes("http"), false);

  const sat = buildSatelliteHybridStyle();
  assert.ok(sat.sources && "esri-world-imagery" in sat.sources);

  const topo = resolveTerrainBaseStyle("topo3d");
  assert.equal(typeof topo, "string");
  assert.ok(String(topo).includes("tiles.openfreemap.org"));
});

test("buildStateDistrictBreakdown aggregates PII-free cascade metrics and honors month filter", () => {
  const sample = [
    mkRecord({ isTbDiagnosed: true, isTbTreatmentInitiated: true, derivedStatus: "completed" }),
    mkRecord({ isTbDiagnosed: true, isHivPositive: true, isArtInitiated: false, derivedStatus: "pending_art" }),
    mkRecord({ district: "Ahmedabad", prisonFacility: "Sabarmati Jail", cxrDate: "2026-05-02", derivedStatus: "normal", isPresumptive: false, isReferred: false }),
  ];

  const april = filterRecordsByMonth(sample, "2026-04");
  assert.equal(april.length, 2);

  const bd = buildStateDistrictBreakdown(april);
  assert.equal(bd.totals.screened, 2);
  assert.equal(bd.totals.tbDiagnosed, 2);
  assert.equal(bd.totals.hivPositive, 1);
  assert.equal(bd.totals.tbHivCoinfected, 1);
  assert.equal(bd.totals.tbLinkagePct, 50);
  assert.equal(bd.totals.artLinkagePct, 0);
  assert.equal(bd.districts.length, 1);
  assert.equal(bd.districts[0].districtKey, "rajkot");
  assert.equal(JSON.stringify(bd).includes("Redacted"), false);
});

test("filterRecordsByDateRange partitions pre-2024/future outliers and filters from/to windows", () => {
  const sample = [
    mkRecord({ cxrDate: "2003-08-14" }), // DOB typo outlier
    mkRecord({ cxrDate: "2011-08-01" }), // legacy typo outlier
    mkRecord({ cxrDate: "2025-11-15" }),
    mkRecord({ cxrDate: "2026-01-10" }),
    mkRecord({ cxrDate: "2026-04-20" }),
    mkRecord({ cxrDate: "2029-05-01" }), // future typo outlier
  ];

  const clean = filterRecordsByDateRange(sample, {
    maxDate: "2027-01-27",
    includeOutliers: false,
  });
  assert.equal(clean.records.length, 3);
  assert.equal(clean.timelineBounds.outlierCount, 3);
  assert.equal(clean.timelineBounds.minDate, "2025-11-15");
  assert.equal(clean.timelineBounds.maxDate, "2026-04-20");
  assert.equal(clean.timelineBuckets.length, 3);

  const windowed = filterRecordsByDateRange(sample, {
    from: "2026-01-01",
    to: "2026-03-31",
    maxDate: "2027-01-27",
  });
  assert.equal(windowed.records.length, 1);
  assert.equal(windowed.records[0].cxrDate, "2026-01-10");

  const withOutliers = filterRecordsByDateRange(sample, {
    includeOutliers: true,
    maxDate: "2027-01-27",
  });
  assert.equal(withOutliers.records.length, 6);
  assert.equal(withOutliers.timelineBounds.minDate, "2003-08-14");
});

test("log-normalized p95 heatmap weights keep small states (GA/MN) visible beside MP", () => {
  const volumes = [12, 18, 25, 40, 80, 140, 220, 4800]; // MP outlier at 4800
  const p95 = computeP95(volumes);
  assert.ok(p95 < 4800, "p95 should clamp extreme outlier");

  const wGa = computeLogNormalizedWeight(18, p95, false);
  const wMn = computeLogNormalizedWeight(25, p95, false);
  const wMp = computeLogNormalizedWeight(4800, p95, false);
  assert.equal(wMp, 1);
  assert.ok(wGa > 0.35, `GA weight ${wGa} should stay clearly visible`);
  assert.ok(wMn > wGa);
  assert.equal(computeLogNormalizedWeight(0, p95, false), 0);
  assert.equal(THERMAL_HEATMAP_RAMP.length, 6);
});

test("districtHotspots helper only emits authorized districts and strips PII", () => {
  const sample = [
    mkRecord({ stateCode: "GJ", district: "Rajkot", prisonFacility: "Central Jail Rajkot" }),
    mkRecord({ stateCode: "GJ", district: "Surat", prisonFacility: "Lajpore Jail" }),
  ];
  const bd = buildStateDistrictBreakdown(sample);
  const centroids = new Map<string, [number, number]>([
    ["rajkot", [70.8, 22.3]],
    ["surat", [72.8, 21.2]],
  ]);
  const hotspots = buildDistrictHotspots({
    stateCode: "GJ",
    districts: bd.districts,
    centroids,
    fallbackCenter: [71.19, 22.35],
  });
  assert.equal(hotspots.length, 2);
  assert.ok(hotspots.every((h) => h.stateCode === "GJ"));
  assert.equal(JSON.stringify(hotspots).includes("Redacted"), false);
});

test("resolveZoomDrilldownState enforces z>=6.0 enter, hysteresis, z<5.6 exit, and strict RBAC", () => {
  const gj = getGisStateConfig("GJ")!;
  const mh = getGisStateConfig("MH")!;

  // PM at national zoom stays national
  assert.equal(
    resolveZoomDrilldownState({
      zoom: 4.5,
      center: gj.center,
      currentStateCode: null,
      authorizedStates: HHXR_GIS_STATES,
      isPm: true,
    }),
    null
  );

  // PM zooms into GJ at z=6.3 -> drills into GJ
  assert.equal(
    resolveZoomDrilldownState({
      zoom: 6.3,
      center: gj.center,
      currentStateCode: null,
      authorizedStates: HHXR_GIS_STATES,
      isPm: true,
    }),
    "GJ"
  );

  // Hysteresis at z=5.8 retains GJ
  assert.equal(
    resolveZoomDrilldownState({
      zoom: 5.8,
      center: gj.center,
      currentStateCode: "GJ",
      authorizedStates: HHXR_GIS_STATES,
      isPm: true,
    }),
    "GJ"
  );

  // Zooming back out below 5.6 returns to national
  assert.equal(
    resolveZoomDrilldownState({
      zoom: 5.4,
      center: gj.center,
      currentStateCode: "GJ",
      authorizedStates: HHXR_GIS_STATES,
      isPm: true,
    }),
    null
  );

  // SPM scoped to GJ panning/zooming over MH NEVER gets MH
  assert.equal(
    resolveZoomDrilldownState({
      zoom: 6.8,
      center: mh.center,
      currentStateCode: "GJ",
      authorizedStates: [gj],
      isPm: false,
      preciseMatchCode: "MH",
    }),
    null
  );
});

test("hydrateStateDistrictFeatures assigns distinct district metrics & neutral fill for zero-record districts", () => {
  const publicDir = path.resolve(process.cwd(), "public");
  const raw = JSON.parse(readFileSync(path.join(publicDir, "geojson/gujarat.json"), "utf8"));
  const fc = decodeTopoToGeoJson(raw);

  const sample = [
    mkRecord({ district: "Rajkot", derivedStatus: "pending_diagnosis" }),
    mkRecord({ district: "Rajkot", derivedStatus: "pending_diagnosis" }),
    mkRecord({ district: "Rajkot", derivedStatus: "completed", isTbDiagnosed: true, isTbTreatmentInitiated: true }),
    mkRecord({ district: "Surat", derivedStatus: "completed", isPresumptive: false, isReferred: false }),
  ];
  const bd = buildStateDistrictBreakdown(sample);
  const res = hydrateStateDistrictFeatures({
    fc,
    stateCode: "GJ",
    stateName: "Gujarat",
    districts: bd.districts,
    metricId: "screened",
    dark: false,
  });

  assert.equal(res.matchedDistricts, 2);
  assert.equal(res.unmatchedSheetDistricts, 0);
  const rajkot = res.features.find((f) => String(f.properties?.districtKey) === "rajkot");
  const surat = res.features.find((f) => String(f.properties?.districtKey) === "surat");
  const kutch = res.features.find((f) => String(f.properties?.districtKey) === "kachchh" || String(f.properties?.districtKey) === "kutch");

  assert.equal(rajkot?.properties?.screened, 3);
  assert.equal(rajkot?.properties?.hasData, true);
  assert.equal(surat?.properties?.screened, 1);
  assert.equal(surat?.properties?.hasData, true);
  assert.notEqual(rajkot?.properties?.fillColor, surat?.properties?.fillColor);
  assert.equal(kutch?.properties?.hasData, false);
  assert.equal(kutch?.properties?.fillColor, "#E2E8F0");
});

test("RBAC scope guard enforces 401 unauth, 200 authorized, and 403 cross-state for SPM/ME", () => {
  const unauth = evaluateAuthorizedScope(null, { state: "GJ" });
  assert.equal(unauth.ok, false);
  if (!unauth.ok) assert.equal(unauth.status, 401);

  const pmAll = evaluateAuthorizedScope(
    { user: { role: "PM", states: ["*"], isApproved: true } },
    { state: "JK" }
  );
  assert.equal(pmAll.ok, true);

  const spmOwn = evaluateAuthorizedScope(
    { user: { role: "SPM", states: ["GJ"], isApproved: true } },
    { state: "GJ" }
  );
  assert.equal(spmOwn.ok, true);

  const spmCross = evaluateAuthorizedScope(
    { user: { role: "SPM", states: ["GJ"], isApproved: true } },
    { state: "MH" }
  );
  assert.equal(spmCross.ok, false);
  if (!spmCross.ok) assert.equal(spmCross.status, 403);
});

test("GIS_METRICS follows exact Pass 46 clinical ordering with Pending after Diagnosed", () => {
  assert.deepEqual(
    GIS_METRICS.map((m) => m.shortLabel),
    ["Screened", "Suspect %", "Diagnosed", "Pending", "TB Link %", "ART Link %"]
  );
});

test("Month-wise playback helpers step deterministically, format dock labels, and stop at end", () => {
  assert.deepEqual(getMonthDateRange("2025-10"), { from: "2025-10-01", to: "2025-10-31" });
  assert.deepEqual(getMonthDateRange("2026-02"), { from: "2026-02-01", to: "2026-02-28" });
  assert.deepEqual(getMonthDateRange("2024-02"), { from: "2024-02-01", to: "2024-02-29" });

  assert.equal(getPlaybackStartIndex(0, 5), 0);
  assert.equal(getPlaybackStartIndex(2, 5), 2);
  assert.equal(getPlaybackStartIndex(4, 5), 0); // replay from month 1 after ending on last month

  assert.deepEqual(getNextPlaybackMonthIndex(0, 3, false), { nextIdx: 1, done: false });
  assert.deepEqual(getNextPlaybackMonthIndex(1, 3, false), { nextIdx: 2, done: false });
  assert.deepEqual(getNextPlaybackMonthIndex(2, 3, false), { nextIdx: 2, done: true });
  assert.deepEqual(getNextPlaybackMonthIndex(2, 3, true), { nextIdx: 0, done: false });

  assert.equal(
    formatTimelineDockLabel({ from: "", to: "", isPlaying: false, playIndex: 0, totalMonths: 12 }),
    "Timeline"
  );
  assert.equal(
    formatTimelineDockLabel({
      from: "2025-10-01",
      to: "2025-10-31",
      isPlaying: true,
      playIndex: 2,
      totalMonths: 12,
    }),
    "Timeline · Oct 2025 (3/12)"
  );
  assert.equal(
    formatTimelineDockLabel({
      from: "2025-10-01",
      to: "2025-12-31",
      isPlaying: false,
      playIndex: 0,
      totalMonths: 12,
    }),
    "Timeline · Oct–Dec 25"
  );
});

test("Cinema auto-hide pin helpers keep HUD visible when open, focused, hovered, or playing", () => {
  const topIdle = {
    searchFocused: false,
    searchHasResults: false,
    topHovered: false,
    topZoneActive: false,
    focusWithinTop: false,
  };
  assert.equal(shouldPinTopHud(topIdle), false);
  assert.equal(shouldPinTopHud({ ...topIdle, searchFocused: true }), true);
  assert.equal(shouldPinTopHud({ ...topIdle, searchHasResults: true }), true);
  assert.equal(shouldPinTopHud({ ...topIdle, topZoneActive: true }), true);
  assert.equal(shouldPinTopHud({ ...topIdle, focusWithinTop: true }), true);

  const botIdle = {
    layersOpen: false,
    timelineOpen: false,
    isPlaying: false,
    bottomHovered: false,
    bottomZoneActive: false,
    focusWithinBottom: false,
  };
  assert.equal(shouldPinBottomHud(botIdle), false);
  assert.equal(shouldPinBottomHud({ ...botIdle, layersOpen: true }), true);
  assert.equal(shouldPinBottomHud({ ...botIdle, timelineOpen: true }), true);
  assert.equal(shouldPinBottomHud({ ...botIdle, isPlaying: true }), true);
  assert.equal(shouldPinBottomHud({ ...botIdle, bottomZoneActive: true }), true);
});

test("Pass 46B: shouldClearDrilldownOnZoom unsticks selectedState below z<5.6 without aborting flyTo", () => {
  assert.equal(shouldClearDrilldownOnZoom({ zoom: 5.2, isProgrammaticFly: false, isPm: true }), true);
  assert.equal(shouldClearDrilldownOnZoom({ zoom: 5.2, isProgrammaticFly: true, isPm: true }), false);
  assert.equal(shouldClearDrilldownOnZoom({ zoom: 5.7, isProgrammaticFly: false, isPm: true }), false);
  assert.equal(shouldClearDrilldownOnZoom({ zoom: 4.5, isProgrammaticFly: false, isPm: false }), false);
});

test("Pass 46B: optimistic hydration from districtHotspots populates distinct per-district values immediately", () => {
  const publicDir = path.resolve(process.cwd(), "public");
  const raw = JSON.parse(readFileSync(path.join(publicDir, "geojson/gujarat.json"), "utf8"));
  const fc = decodeTopoToGeoJson(raw);

  const hotspots = [
    {
      stateCode: "GJ",
      districtKey: "rajkot",
      districtName: "Rajkot",
      lng: 70.8,
      lat: 22.3,
      screened: 420,
      suspected: 42,
      suspectedPct: 10,
      referred: 38,
      diagnosedTotal: 14,
      pendingFollowUp: 9,
      tbLinkagePct: 86,
      artLinkagePct: 100,
      facilityCount: 2,
    },
    {
      stateCode: "GJ",
      districtKey: "surat",
      districtName: "Surat",
      lng: 72.8,
      lat: 21.2,
      screened: 95,
      suspected: 10,
      suspectedPct: 11,
      referred: 8,
      diagnosedTotal: 2,
      pendingFollowUp: 3,
      tbLinkagePct: 50,
      artLinkagePct: 0,
      facilityCount: 1,
    },
    {
      stateCode: "MH",
      districtKey: "nanded",
      districtName: "Nanded",
      lng: 77.3,
      lat: 19.1,
      screened: 999,
      suspected: 99,
      suspectedPct: 10,
      referred: 90,
      diagnosedTotal: 20,
      pendingFollowUp: 12,
      tbLinkagePct: 80,
      artLinkagePct: 50,
      facilityCount: 1,
    },
  ];

  const nodes = hotspotsToDistrictMetricNodes(hotspots, "GJ");
  assert.equal(nodes.length, 2); // never leaks MH into GJ
  const res = hydrateStateDistrictFeatures({
    fc,
    stateCode: "GJ",
    stateName: "Gujarat",
    districts: nodes,
    metricId: "screened",
    dark: false,
  });

  const rajkot = res.features.find((f) => String(f.properties?.districtKey) === "rajkot");
  const surat = res.features.find((f) => String(f.properties?.districtKey) === "surat");
  assert.equal(rajkot?.properties?.screened, 420);
  assert.equal(surat?.properties?.screened, 95);
  assert.notEqual(rajkot?.properties?.fillColor, surat?.properties?.fillColor);
});

test("Pass 46B: computeClampedTooltipPosition flips left/up near edges and clamps inside viewport", () => {
  // Normal top-left cursor opens down-right
  assert.deepEqual(computeClampedTooltipPosition(100, 100, 1280, 720, 224, 152), {
    left: 112,
    top: 112,
  });
  // Near right edge flips left of cursor
  const rightPos = computeClampedTooltipPosition(1240, 120, 1280, 720, 224, 152);
  assert.ok(rightPos.left + 224 <= 1280 - 8);
  assert.ok(rightPos.left < 1240);
  // Near bottom edge flips above cursor
  const bottomPos = computeClampedTooltipPosition(300, 690, 1280, 720, 224, 152);
  assert.ok(bottomPos.top + 152 <= 720 - 8);
  assert.ok(bottomPos.top < 690);
});
