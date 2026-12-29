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
  extractIsoDate,
  filterRecordsByDateRange,
  filterRecordsByMonth,
} from "../lib/gis/mapAggregation.ts";
import {
  computeLogNormalizedWeight,
  computeP95,
  formatMetricBadge,
  formatMetricDetail,
  GIS_METRICS,
  resolveLayerVisibilityMap,
  THERMAL_HEATMAP_RAMP,
} from "../lib/gis/mapMetrics.ts";
import {
  buildBakedDistrictFeaturesForState,
  computeClampedTooltipPosition,
  decodeTopoToGeoJson,
  DISTRICT_MIN_ZOOM,
  extractDistrictName,
  hotspotsToDistrictMetricNodes,
  NATIONAL_MAX_ZOOM,
  resolveZoomDrilldownState,
  shouldClearDrilldownOnZoom,
} from "../lib/gis/geojsonHelpers.ts";
import {
  formatTimelineDockLabel,
  getMonthDateRange,
  getNextPlaybackMonthIndex,
  getPlaybackStartIndex,
  shouldPinBottomHud,
  shouldPinTopHud,
} from "../lib/gis/hudState.ts";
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
    assert.ok(fc.features.length >= 2);
    for (const f of fc.features) {
      const name = extractDistrictName(f.properties as Record<string, unknown> | null, "");
      assert.ok(name.length > 0);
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
  for (const m of TERRAIN_MODES) {
    assert.ok(m.hint.length > 0);
    assert.ok(m.swatch.length > 0);
  }
  const offline = buildOfflineVectorStyle();
  assert.equal(offline.version, 8);
  assert.deepEqual(offline.sources, {});
  assert.equal(JSON.stringify(offline).includes("http"), false);
  assert.ok("esri-world-imagery" in (buildSatelliteHybridStyle().sources || {}));
  assert.ok(String(resolveTerrainBaseStyle("topo3d")).includes("tiles.openfreemap.org"));
});

test("Pass 47: GIS_METRICS ordering, clean labels & dual count + % formatters", () => {
  assert.deepEqual(
    GIS_METRICS.map((m) => m.shortLabel),
    ["Screened", "Suspected", "Diagnosed", "Pending", "TB Treated", "ART Initiated"]
  );
  const sampleNode = {
    screened: 60518,
    suspected: 3205,
    suspectedPct: 5,
    diagnosedTotal: 132,
    tbDiagnosed: 132,
    hivPositive: 5,
    pendingFollowUp: 3205,
    tbTreatment: 92,
    tbLinkagePct: 70,
    artInitiated: 5,
    artLinkagePct: 100,
  };
  assert.equal(formatMetricBadge(sampleNode, "screened"), "60,518");
  assert.equal(formatMetricBadge(sampleNode, "suspected"), "3,205 (5%)");
  assert.equal(formatMetricBadge(sampleNode, "diagnosedTotal"), "132");
  assert.equal(formatMetricBadge(sampleNode, "pendingFollowUp"), "3,205");
  assert.equal(formatMetricBadge(sampleNode, "tbLinkagePct"), "92 (70%)");
  assert.equal(formatMetricBadge(sampleNode, "artLinkagePct"), "5 (100%)");

  assert.equal(formatMetricDetail(sampleNode, "suspected"), "3,205 / 60,518 (5%)");
  assert.equal(formatMetricDetail(sampleNode, "tbLinkagePct"), "92 / 132 (70%)");
  assert.equal(formatMetricDetail(sampleNode, "artLinkagePct"), "5 / 5 (100%)");
  assert.equal(formatMetricDetail(sampleNode, "diagnosedTotal"), "132 (132 TB · 5 HIV+)");
});

test("Pass 47: extractIsoDate & default filter preserve varied/missing date rows (never drops MP to 0)", () => {
  assert.equal(extractIsoDate("2026-04-09"), "2026-04-09");
  assert.equal(extractIsoDate("2026-04-09T14:22:00Z"), "2026-04-09");
  assert.equal(extractIsoDate("09/04/2026"), "2026-04-09");
  assert.equal(extractIsoDate("09-04-26"), "2026-04-09");
  assert.equal(extractIsoDate("46121"), "2026-04-09"); // Excel serial
  assert.equal(extractIsoDate("not-a-date"), null);
  assert.equal(extractIsoDate(""), null);

  const mpRows = [
    mkRecord({ stateCode: "MP", district: "Bhopal", cxrDate: "09/04/2026" }),
    mkRecord({ stateCode: "MP", district: "Indore", cxrDate: "" }),
    mkRecord({ stateCode: "MP", district: "Gwalior", cxrDate: "invalid" }),
    mkRecord({ stateCode: "MP", district: "Bhopal", cxrDate: "2003-08-14" }), // outlier
  ];
  const def = filterRecordsByDateRange(mpRows, { maxDate: "2027-01-27" });
  assert.equal(def.records.length, 3); // missing & unparseable dates preserved!
  assert.equal(def.timelineBounds.outlierCount, 1);

  const withOut = filterRecordsByDateRange(mpRows, { includeOutliers: true, maxDate: "2027-01-27" });
  assert.equal(withOut.records.length, 4);
});

test("Pass 47: resolveLayerVisibilityMap enforces mutually exclusive visibility across all 3 modes", () => {
  const draped = resolveLayerVisibilityMap("choropleth", { showLabels: true, isPm: true });
  assert.equal(draped["hhxr-state-fill"], "visible");
  assert.equal(draped["hhxr-district-fill"], "visible");
  assert.equal(draped["hhxr-state-bars"], "none");
  assert.equal(draped["hhxr-district-bars"], "none");
  assert.equal(draped["hhxr-heatmap"], "none");
  assert.equal(draped["hhxr-hotspot-circles"], "none");

  const bars = resolveLayerVisibilityMap("pillars", { showLabels: true, isPm: true });
  assert.equal(bars["hhxr-state-bars"], "visible");
  assert.equal(bars["hhxr-district-bars"], "visible");
  assert.equal(bars["hhxr-state-fill"], "none");
  assert.equal(bars["hhxr-district-fill"], "none");
  assert.equal(bars["hhxr-heatmap"], "none");
  assert.equal(bars["hhxr-hotspot-circles"], "none");

  const heat = resolveLayerVisibilityMap("heatmap", { showLabels: true, isPm: true });
  assert.equal(heat["hhxr-heatmap"], "visible");
  assert.equal(heat["hhxr-hotspot-circles"], "visible");
  assert.equal(heat["hhxr-state-fill"], "none");
  assert.equal(heat["hhxr-district-fill"], "none");
  assert.equal(heat["hhxr-state-bars"], "none");
  assert.equal(heat["hhxr-district-bars"], "none");
});

test("Pass 47: baked district features preserve all 6 numeric v_* keys, lbl_* keys & zoom cutover constants", () => {
  assert.equal(NATIONAL_MAX_ZOOM, 6.0);
  assert.equal(DISTRICT_MIN_ZOOM, 6.0);

  const sample = [
    mkRecord({
      stateCode: "GJ",
      district: "Rajkot",
      isPresumptive: true,
      isReferred: true,
      isTbDiagnosed: true,
      isHivPositive: true,
      isTbTreatmentInitiated: true,
      isArtInitiated: true,
      derivedStatus: "completed",
    }),
    mkRecord({
      stateCode: "GJ",
      district: "Surat",
      isPresumptive: false,
      isReferred: false,
      derivedStatus: "normal",
    }),
  ];

  const bd = buildStateDistrictBreakdown(sample);
  const hotspots = buildDistrictHotspots({
    stateCode: "GJ",
    districts: bd.districts,
    centroids: new Map([
      ["rajkot", [70.8, 22.3]],
      ["surat", [72.8, 21.2]],
    ]),
    fallbackCenter: [71.19, 22.35],
  });
  const nodes = hotspotsToDistrictMetricNodes(hotspots, "GJ");
  assert.equal(nodes.length, 2);
  const rajNode = nodes.find((n) => n.districtKey === "rajkot")!;
  assert.equal(rajNode.tbTreatment, 1);
  assert.equal(rajNode.artInitiated, 1);
  assert.equal(rajNode.hivPositive, 1);
  assert.equal(rajNode.suspected, 1);

  const publicDir = path.resolve(process.cwd(), "public");
  const fc = decodeTopoToGeoJson(JSON.parse(readFileSync(path.join(publicDir, "geojson/gujarat.json"), "utf8")));
  const baked = buildBakedDistrictFeaturesForState({
    fc,
    stateCode: "GJ",
    stateName: "Gujarat",
    districts: nodes,
  });
  assert.equal(baked.matchedDistricts, 2);
  const rajFeat = baked.features.find((f) => f.properties?.districtKey === "rajkot")!;
  for (const k of [
    "v_screened",
    "v_suspected",
    "v_diagnosed",
    "v_pending",
    "v_tbLinkPct",
    "v_artLinkPct",
    "lbl_screened",
    "lbl_suspected",
    "lbl_diagnosed",
    "lbl_pending",
    "lbl_tbLink",
    "lbl_artLink",
  ]) {
    assert.ok(rajFeat.properties && k in rajFeat.properties, `Missing baked key ${k}`);
  }
  assert.equal(rajFeat.properties?.lbl_tbLink, "1 (100%)");
  assert.equal(rajFeat.properties?.lbl_artLink, "1 (100%)");

  const emptyFeat = baked.features.find((f) => f.properties?.districtKey === "kachchh" || f.properties?.districtKey === "kutch")!;
  assert.equal(emptyFeat.properties?.hasData, false);
  assert.equal(emptyFeat.properties?.v_screened, 0);
});

test("log-normalized p95 heatmap weights keep small states (GA/MN) visible beside MP", () => {
  const volumes = [12, 18, 25, 40, 80, 140, 220, 4800];
  const p95 = computeP95(volumes);
  assert.ok(p95 < 4800);
  const wGa = computeLogNormalizedWeight(18, p95, false);
  const wMn = computeLogNormalizedWeight(25, p95, false);
  assert.equal(computeLogNormalizedWeight(4800, p95, false), 1);
  assert.ok(wGa > 0.35);
  assert.ok(wMn > wGa);
  assert.equal(computeLogNormalizedWeight(0, p95, false), 0);
  assert.equal(THERMAL_HEATMAP_RAMP.length, 6);
});

test("Zoom thresholds, flyTo guard, playback helpers & tooltip clamping stay deterministic", () => {
  const gj = getGisStateConfig("GJ")!;
  const mh = getGisStateConfig("MH")!;
  assert.equal(resolveZoomDrilldownState({ zoom: 4.5, center: gj.center, currentStateCode: null, authorizedStates: HHXR_GIS_STATES, isPm: true }), null);
  assert.equal(resolveZoomDrilldownState({ zoom: 6.3, center: gj.center, currentStateCode: null, authorizedStates: HHXR_GIS_STATES, isPm: true }), "GJ");
  assert.equal(resolveZoomDrilldownState({ zoom: 5.8, center: gj.center, currentStateCode: "GJ", authorizedStates: HHXR_GIS_STATES, isPm: true }), "GJ");
  assert.equal(resolveZoomDrilldownState({ zoom: 5.4, center: gj.center, currentStateCode: "GJ", authorizedStates: HHXR_GIS_STATES, isPm: true }), null);
  assert.equal(resolveZoomDrilldownState({ zoom: 6.8, center: mh.center, currentStateCode: "GJ", authorizedStates: [gj], isPm: false, preciseMatchCode: "MH" }), null);

  assert.equal(shouldClearDrilldownOnZoom({ zoom: 5.2, isProgrammaticFly: false, isPm: true }), true);
  assert.equal(shouldClearDrilldownOnZoom({ zoom: 5.2, isProgrammaticFly: true, isPm: true }), false);

  assert.deepEqual(getMonthDateRange("2025-10"), { from: "2025-10-01", to: "2025-10-31" });
  assert.equal(getPlaybackStartIndex(4, 5), 0);
  assert.deepEqual(getNextPlaybackMonthIndex(2, 3, false), { nextIdx: 2, done: true });
  assert.equal(formatTimelineDockLabel({ from: "", to: "", isPlaying: false, playIndex: 0, totalMonths: 12 }), "Timeline");
  assert.equal(shouldPinTopHud({ searchFocused: false, searchHasResults: false, topHovered: false, topZoneActive: false, focusWithinTop: false }), false);
  assert.equal(shouldPinBottomHud({ layersOpen: false, timelineOpen: false, isPlaying: true, bottomHovered: false, bottomZoneActive: false, focusWithinBottom: false }), true);

  const rightPos = computeClampedTooltipPosition(1240, 120, 1280, 720, 240, 174);
  assert.ok(rightPos.left + 240 <= 1272);
  const bottomPos = computeClampedTooltipPosition(300, 690, 1280, 720, 240, 174);
  assert.ok(bottomPos.top + 174 <= 712);

  const april = filterRecordsByMonth([mkRecord({ cxrDate: "2026-04-09" }), mkRecord({ cxrDate: "2026-05-01" })], "2026-04");
  assert.equal(april.length, 1);
});

test("RBAC scope guard enforces 401 unauth, 200 authorized, and 403 cross-state for SPM/ME", () => {
  const unauth = evaluateAuthorizedScope(null, { state: "GJ" });
  assert.equal(unauth.ok, false);
  if (!unauth.ok) assert.equal(unauth.status, 401);
  assert.equal(evaluateAuthorizedScope({ user: { role: "PM", states: ["*"], isApproved: true } }, { state: "JK" }).ok, true);
  assert.equal(evaluateAuthorizedScope({ user: { role: "SPM", states: ["GJ"], isApproved: true } }, { state: "GJ" }).ok, true);
  const spmCross = evaluateAuthorizedScope({ user: { role: "SPM", states: ["GJ"], isApproved: true } }, { state: "MH" });
  assert.equal(spmCross.ok, false);
  if (!spmCross.ok) assert.equal(spmCross.status, 403);
});
