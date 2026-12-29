import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import type { Feature, FeatureCollection, Geometry, MultiPolygon, Polygon, Position } from "geojson";
import { matchDistrictKey, normalizeGeographicKey } from "./normalizeGeographicKey.ts";
import { getGisMetricConfig, interpolateRampColor, type GisMetricId } from "./mapMetrics.ts";
import type { GisStateConfig } from "./stateRegistry.ts";
import type { GisDistrictHotspot, GisDistrictMetricNode } from "./mapAggregation.ts";

/**
 * Extracts a district display name cleanly across heterogeneous TopoJSON / GeoJSON schemas.
 * All 8 bundled HHXR TopoJSONs use `district`, with defensive fallbacks for future layers.
 */
export function extractDistrictName(
  props: Record<string, unknown> | null | undefined,
  fallback = "District"
): string {
  if (!props) return fallback;
  const candidateKeys = [
    "district",
    "DISTRICT",
    "dtname",
    "DTNAME",
    "NAME_2",
    "DIST_NAME",
    "dist_name",
    "name",
    "NAME",
  ] as const;
  for (const key of candidateKeys) {
    const val = props[key];
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (trimmed.length > 0) return trimmed;
    }
  }
  return fallback;
}

export function decodeTopoToGeoJson(raw: unknown): FeatureCollection {
  if (!raw || typeof raw !== "object") {
    return { type: "FeatureCollection", features: [] };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.type === "FeatureCollection" && Array.isArray(obj.features)) {
    return raw as FeatureCollection;
  }
  if (obj.type === "Topology" && obj.objects && typeof obj.objects === "object") {
    const topo = raw as Topology;
    const keys = Object.keys(topo.objects);
    const target = topo.objects.districts || topo.objects[keys[0]];
    if (target) {
      const fc = feature(topo, target as GeometryCollection) as unknown as FeatureCollection;
      if (fc && Array.isArray(fc.features)) {
        return fc;
      }
    }
  }
  return { type: "FeatureCollection", features: [] };
}

export function computePolygonCentroid(geom: Geometry | null | undefined): [number, number] | null {
  if (!geom) return null;
  let sumX = 0;
  let sumY = 0;
  let count = 0;
  const walk = (coords: unknown) => {
    if (!Array.isArray(coords) || coords.length === 0) return;
    if (typeof coords[0] === "number" && typeof coords[1] === "number") {
      sumX += coords[0];
      sumY += coords[1];
      count += 1;
      return;
    }
    for (const c of coords) walk(c);
  };
  if ("coordinates" in geom) {
    walk(geom.coordinates);
  }
  return count > 0 ? [sumX / count, sumY / count] : null;
}

function pointInRing(lng: number, lat: number, ring: Position[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInPolygonRings(lng: number, lat: number, rings: Position[][]): boolean {
  if (!rings.length) return false;
  if (!pointInRing(lng, lat, rings[0])) return false;
  for (let h = 1; h < rings.length; h++) {
    if (pointInRing(lng, lat, rings[h])) return false;
  }
  return true;
}

export function pointInGeometry(
  lng: number,
  lat: number,
  geom: Geometry | null | undefined
): boolean {
  if (!geom) return false;
  if (geom.type === "Polygon") {
    return pointInPolygonRings(lng, lat, (geom as Polygon).coordinates);
  }
  if (geom.type === "MultiPolygon") {
    for (const poly of (geom as MultiPolygon).coordinates) {
      if (pointInPolygonRings(lng, lat, poly)) return true;
    }
  }
  return false;
}

export function pointInBbox(
  lng: number,
  lat: number,
  bbox: readonly [number, number, number, number]
): boolean {
  return lng >= bbox[0] && lng <= bbox[2] && lat >= bbox[1] && lat <= bbox[3];
}

export const DISTRICT_DRILLDOWN_ENTER_ZOOM = 5.8;
export const DISTRICT_DRILLDOWN_EXIT_ZOOM = 5.5;

export interface ZoomDrilldownInput {
  zoom: number;
  center: readonly [number, number]; // [lng, lat]
  currentStateCode: string | null;
  authorizedStates: readonly Pick<GisStateConfig, "code" | "bbox" | "center">[];
  isPm: boolean;
  /** Optional precise point-in-polygon override for overlapping bounding boxes */
  preciseMatchCode?: string | null;
}

/**
 * Pure semantic zoom resolver:
 * - Enters district drill-down at z >= 6.0 for the authorized state under the viewport center.
 * - Exits back to national state view at z < 5.6 (clearing selected state for PM).
 * - Preserves hysteresis between 5.6 and 6.0 to prevent flicker.
 * - STRICT RBAC: NEVER returns an unauthorized state code.
 */
export function resolveZoomDrilldownState(input: ZoomDrilldownInput): string | null {
  const { zoom, center, currentStateCode, authorizedStates, isPm, preciseMatchCode } = input;
  const authSet = new Set(authorizedStates.map((s) => s.code.toUpperCase()));
  const currentSafe =
    currentStateCode && authSet.has(currentStateCode.toUpperCase())
      ? currentStateCode.toUpperCase()
      : null;

  if (zoom < DISTRICT_DRILLDOWN_EXIT_ZOOM) {
    return isPm ? null : currentSafe && authSet.has(currentSafe) ? null : null;
  }

  if (zoom < DISTRICT_DRILLDOWN_ENTER_ZOOM) {
    // Hysteresis zone (5.6 <= z < 6.0): keep current authorized state active, otherwise stay national
    return currentSafe;
  }

  // z >= 6.0: hit-test center against authorized states only
  if (preciseMatchCode && authSet.has(preciseMatchCode.toUpperCase())) {
    return preciseMatchCode.toUpperCase();
  }

  const [lng, lat] = center;
  const candidates = authorizedStates
    .filter((st) => pointInBbox(lng, lat, st.bbox))
    .map((st) => ({
      code: st.code.toUpperCase(),
      area: Math.max(0.01, (st.bbox[2] - st.bbox[0]) * (st.bbox[3] - st.bbox[1])),
    }))
    .sort((a, b) => a.area - b.area);

  if (candidates.length > 0) {
    return candidates[0].code;
  }

  // Center is outside all authorized states (e.g. ocean or unauthorized neighbor for SPM/M&E)
  return null;
}

export interface HydratedDistrictResult {
  features: Array<Feature<Geometry>>;
  matchedDistricts: number;
  unmatchedSheetDistricts: number;
  drillMinVal: number;
  drillMaxVal: number;
  districtLookup: Map<string, GisDistrictMetricNode>;
}

/**
 * Joins `/api/v1/map/state/[stateCode]` district aggregates onto every GeoJSON district feature.
 * Districts with zero records in the active timeline window get neutral fill (`hasData: false`)
 * rather than inheriting parent state totals.
 */
export function hydrateStateDistrictFeatures(params: {
  fc: FeatureCollection;
  stateCode: string;
  stateName: string;
  districts: readonly GisDistrictMetricNode[];
  metricId: GisMetricId;
  dark: boolean;
  idOffset?: number;
}): HydratedDistrictResult {
  const { fc, stateCode, stateName, districts, metricId, dark, idOffset = 0 } = params;
  const metricCfg = getGisMetricConfig(metricId);

  const geoKeys: string[] = [];
  for (const f of fc.features) {
    const dName = extractDistrictName(f.properties as Record<string, unknown> | null);
    const key = normalizeGeographicKey(dName);
    if (key) geoKeys.push(key);
  }

  const districtLookup = new Map<string, GisDistrictMetricNode>();
  let unmatchedSheetDistricts = 0;

  for (const d of districts) {
    const matched = matchDistrictKey(
      d.districtName,
      d.facilities?.[0]?.name,
      geoKeys
    );
    if (matched) {
      // Merge defensively if multiple sheet variants map to the same TopoJSON district
      const existing = districtLookup.get(matched);
      if (!existing) {
        districtLookup.set(matched, d);
      } else {
        const mergedScreened = existing.screened + d.screened;
        const mergedSuspected = existing.suspected + d.suspected;
        const mergedTbDx = existing.tbDiagnosed + d.tbDiagnosed;
        const mergedHiv = existing.hivPositive + d.hivPositive;
        const mergedTbTx = existing.tbTreatment + d.tbTreatment;
        const mergedArt = existing.artInitiated + d.artInitiated;
        districtLookup.set(matched, {
          ...existing,
          screened: mergedScreened,
          suspected: mergedSuspected,
          suspectedPct: mergedScreened > 0 ? Math.round((mergedSuspected / mergedScreened) * 100) : 0,
          referred: existing.referred + d.referred,
          tbDiagnosed: mergedTbDx,
          hivPositive: mergedHiv,
          tbHivCoinfected: existing.tbHivCoinfected + d.tbHivCoinfected,
          diagnosedTotal: existing.diagnosedTotal + d.diagnosedTotal,
          tbTreatment: mergedTbTx,
          artInitiated: mergedArt,
          pendingFollowUp: existing.pendingFollowUp + d.pendingFollowUp,
          tbLinkagePct: mergedTbDx > 0 ? Math.round((mergedTbTx / mergedTbDx) * 100) : 0,
          artLinkagePct: mergedHiv > 0 ? Math.round((mergedArt / mergedHiv) * 100) : 0,
          facilityCount: existing.facilityCount + d.facilityCount,
          facilities: [...existing.facilities, ...d.facilities].sort(
            (a, b) => b.pendingFollowUp - a.pendingFollowUp || b.screened - a.screened
          ),
        });
      }
    } else if (d.screened > 0) {
      unmatchedSheetDistricts += 1;
    }
  }

  const matchedValues: number[] = [];
  for (const f of fc.features) {
    const dName = extractDistrictName(f.properties as Record<string, unknown> | null);
    const key = normalizeGeographicKey(dName);
    const node = districtLookup.get(key);
    if (node && node.screened > 0) {
      matchedValues.push(Number(node[metricId] ?? 0));
    }
  }

  const drillMinVal =
    matchedValues.length > 0 ? Math.min(...matchedValues) : 0;
  const drillMaxVal = metricCfg.isPercent
    ? 100
    : Math.max(1, ...(matchedValues.length > 0 ? matchedValues : [1]));

  const neutralFill = dark ? "#1E293B" : "#E2E8F0";
  let matchedDistricts = 0;

  const features: Array<Feature<Geometry>> = fc.features.map((f, idx) => {
    const dName = extractDistrictName(f.properties as Record<string, unknown> | null);
    const key = normalizeGeographicKey(dName);
    const matchedNode = districtLookup.get(key);
    const hasData = Boolean(matchedNode && matchedNode.screened > 0);
    if (hasData) matchedDistricts += 1;

    const val = hasData && matchedNode ? Number(matchedNode[metricId] ?? 0) : 0;
    const fillColor = hasData
      ? interpolateRampColor(val, drillMaxVal, metricCfg)
      : neutralFill;

    return {
      type: "Feature",
      id: idOffset + idx + 1,
      geometry: f.geometry,
      properties: {
        kind: "district",
        stateCode,
        stateName,
        name: dName,
        districtKey: key,
        value: val,
        fillColor,
        hasData,
        screened: matchedNode?.screened || 0,
        suspected: matchedNode?.suspected || 0,
        suspectedPct: matchedNode?.suspectedPct || 0,
        referred: matchedNode?.referred || 0,
        diagnosedTotal: matchedNode?.diagnosedTotal || 0,
        tbDiagnosed: matchedNode?.tbDiagnosed || 0,
        hivPositive: matchedNode?.hivPositive || 0,
        tbTreatment: matchedNode?.tbTreatment || 0,
        artInitiated: matchedNode?.artInitiated || 0,
        tbLinkagePct: matchedNode?.tbLinkagePct || 0,
        artLinkagePct: matchedNode?.artLinkagePct || 0,
        pendingFollowUp: matchedNode?.pendingFollowUp || 0,
        facilityCount: matchedNode?.facilityCount || 0,
      },
    };
  });

  return {
    features,
    matchedDistricts,
    unmatchedSheetDistricts,
    drillMinVal,
    drillMaxVal,
    districtLookup,
  };
}

/**
 * Converts role-scoped `summary.districtHotspots` directly into `GisDistrictMetricNode[]`
 * for zero-lag optimistic district hydration across DRAPED, 3D BARS, and HEATMAP modes
 * before `/api/v1/map/state/[stateCode]` completes in the background.
 */
export function hotspotsToDistrictMetricNodes(
  hotspots: readonly GisDistrictHotspot[],
  stateCode: string
): GisDistrictMetricNode[] {
  const upper = stateCode.toUpperCase();
  return hotspots
    .filter((h) => h.stateCode.toUpperCase() === upper)
    .map((h) => ({
      districtKey: h.districtKey,
      districtName: h.districtName,
      screened: h.screened,
      suspected: h.suspected,
      suspectedPct: h.suspectedPct,
      referred: h.referred,
      tbDiagnosed: h.diagnosedTotal,
      hivPositive: 0,
      tbHivCoinfected: 0,
      diagnosedTotal: h.diagnosedTotal,
      tbTreatment: Math.round((h.diagnosedTotal * h.tbLinkagePct) / 100),
      artInitiated: 0,
      pendingFollowUp: h.pendingFollowUp,
      tbLinkagePct: h.tbLinkagePct,
      artLinkagePct: h.artLinkagePct,
      facilityCount: h.facilityCount,
      facilities: [],
    }));
}

/**
 * Guards zoom-out reset so programmatic `flyTo`/`fitBounds` animations starting
 * from national zoom are never aborted mid-flight, while manual zoom-out below
 * `z < 5.6` cleanly clears both `zoomDrilledState` and `selectedState` for PM.
 */
export function shouldClearDrilldownOnZoom(params: {
  zoom: number;
  isProgrammaticFly: boolean;
  isPm: boolean;
}): boolean {
  return params.isPm && !params.isProgrammaticFly && params.zoom < DISTRICT_DRILLDOWN_EXIT_ZOOM;
}

/**
 * Flips & clamps the hover tooltip card within the map container viewport
 * so labels and metrics never clip off the right or bottom edges.
 */
export function computeClampedTooltipPosition(
  cursorX: number,
  cursorY: number,
  viewportW: number,
  viewportH: number,
  cardW = 228,
  cardH = 156,
  pad = 12,
  margin = 8
): { left: number; top: number } {
  const maxLeft = Math.max(margin, viewportW - cardW - margin);
  const maxTop = Math.max(margin, viewportH - cardH - margin);

  let left = cursorX + pad;
  if (left + cardW > viewportW - margin) {
    left = cursorX - cardW - pad;
  }
  let top = cursorY + pad;
  if (top + cardH > viewportH - margin) {
    top = cursorY - cardH - pad;
  }

  return {
    left: Math.max(margin, Math.min(maxLeft, left)),
    top: Math.max(margin, Math.min(maxTop, top)),
  };
}
