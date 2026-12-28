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
  buildStateDistrictBreakdown,
  filterRecordsByMonth,
} from "../lib/gis/mapAggregation.ts";
import { evaluateAuthorizedScope } from "../lib/auth/authorization.ts";
import type { InmateRecord } from "../types/hhxr.ts";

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

test("All 8 HHXR state GeoJSON/TopoJSON assets exist on disk with districts objects", () => {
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
  }
  assert.equal(existsSync(path.join(publicDir, "geojson", "ladakh.json")), true);
  assert.equal(existsSync(path.join(publicDir, "geojson", "cities.json")), true);
  assert.equal(existsSync(path.join(publicDir, "geojson", "india-districts.json")), true);
  assert.equal(existsSync(path.join(publicDir, "maplibre-gl-worker.mjs")), true);
  assert.equal(getGisStateConfig("gj")?.name, "Gujarat");
  assert.equal(getGisStateConfig("ZZ"), null);
});

test("All 7 terrain modes resolve cleanly and offline style makes zero external tile calls", () => {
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
  const mk = (overrides: Partial<InmateRecord>): InmateRecord =>
    ({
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
    }) as InmateRecord;

  const sample = [
    mk({ isTbDiagnosed: true, isTbTreatmentInitiated: true, derivedStatus: "completed" }),
    mk({ isTbDiagnosed: true, isHivPositive: true, isArtInitiated: false, derivedStatus: "pending_art" }),
    mk({ district: "Ahmedabad", prisonFacility: "Sabarmati Jail", cxrDate: "2026-05-02", derivedStatus: "normal", isPresumptive: false, isReferred: false }),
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
