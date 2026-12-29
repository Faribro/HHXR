import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import type { Feature, FeatureCollection, Geometry, MultiPolygon, Polygon, Position } from "geojson";
import { matchDistrictKey, normalizeGeographicKey } from "./normalizeGeographicKey.ts";
import {
  formatMetricBadge,
  type GisMetricNodeLike,
} from "./mapMetrics.ts";
import type { GisStateConfig } from "./stateRegistry.ts";
import type { GisDistrictHotspot, GisDistrictMetricNode } from "./mapAggregation.ts";

/** Single source of truth for native WebGL zoom cutover (zero mixed state+district artifacts). */
export const NATIONAL_MAX_ZOOM = 6.0;
export const DISTRICT_MIN_ZOOM = 6.0;
export const DISTRICT_DRILLDOWN_ENTER_ZOOM = NATIONAL_MAX_ZOOM;
export const DISTRICT_DRILLDOWN_EXIT_ZOOM = 5.6;

/**
 * Extracts a district display name cleanly across heterogeneous TopoJSON / GeoJSON schemas.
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

export interface ZoomDrilldownInput {
  zoom: number;
  center: readonly [number, number];
  currentStateCode: string | null;
  authorizedStates: readonly Pick<GisStateConfig, "code" | "bbox" | "center">[];
  isPm: boolean;
  preciseMatchCode?: string | null;
}

export function resolveZoomDrilldownState(input: ZoomDrilldownInput): string | null {
  const { zoom, center, currentStateCode, authorizedStates, isPm, preciseMatchCode } = input;
  const authSet = new Set(authorizedStates.map((s) => s.code.toUpperCase()));
  const currentSafe =
    currentStateCode && authSet.has(currentStateCode.toUpperCase())
      ? currentStateCode.toUpperCase()
      : null;

  if (zoom < DISTRICT_DRILLDOWN_EXIT_ZOOM) {
    return isPm ? null : null;
  }

  if (zoom < DISTRICT_DRILLDOWN_ENTER_ZOOM) {
    return currentSafe;
  }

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

  return null;
}

export function shouldClearDrilldownOnZoom(params: {
  zoom: number;
  isProgrammaticFly: boolean;
  isPm: boolean;
}): boolean {
  return params.isPm && !params.isProgrammaticFly && params.zoom < DISTRICT_DRILLDOWN_EXIT_ZOOM;
}

/**
 * Converts role-scoped `summary.districtHotspots` directly into `GisDistrictMetricNode[]`
 * preserving ALL 6 cascade metrics (zero dropped fields during optimistic hydration).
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
      tbDiagnosed: h.tbDiagnosed ?? h.diagnosedTotal,
      hivPositive: h.hivPositive ?? 0,
      tbHivCoinfected: h.tbHivCoinfected ?? 0,
      diagnosedTotal: h.diagnosedTotal,
      tbTreatment: h.tbTreatment ?? 0,
      artInitiated: h.artInitiated ?? 0,
      pendingFollowUp: h.pendingFollowUp,
      tbLinkagePct: h.tbLinkagePct,
      artLinkagePct: h.artLinkagePct,
      facilityCount: h.facilityCount,
      facilities: [],
    }));
}

export interface BakedMetricProperties {
  v_screened: number;
  v_suspected: number;
  v_diagnosed: number;
  v_pending: number;
  v_tbLinkPct: number;
  v_artLinkPct: number;
  lbl_screened: string;
  lbl_suspected: string;
  lbl_diagnosed: string;
  lbl_pending: string;
  lbl_tbLink: string;
  lbl_artLink: string;
}

/**
 * Bakes all 6 numeric metric values AND all 6 dual count+percentage display labels
 * onto a GeoJSON feature ONCE so switching metrics updates only GPU expressions (< 2ms).
 */
export function buildBakedMetricProperties(node: GisMetricNodeLike): BakedMetricProperties {
  return {
    v_screened: Number(node.screened || 0),
    v_suspected: Number(node.suspected || 0),
    v_diagnosed: Number(node.diagnosedTotal || 0),
    v_pending: Number(node.pendingFollowUp || 0),
    v_tbLinkPct: Number(node.tbLinkagePct || 0),
    v_artLinkPct: Number(node.artLinkagePct || 0),
    lbl_screened: formatMetricBadge(node, "screened"),
    lbl_suspected: formatMetricBadge(node, "suspected"),
    lbl_diagnosed: formatMetricBadge(node, "diagnosedTotal"),
    lbl_pending: formatMetricBadge(node, "pendingFollowUp"),
    lbl_tbLink: formatMetricBadge(node, "tbLinkagePct"),
    lbl_artLink: formatMetricBadge(node, "artLinkagePct"),
  };
}

export function buildEmptyBakedProperties(): BakedMetricProperties {
  return {
    v_screened: 0,
    v_suspected: 0,
    v_diagnosed: 0,
    v_pending: 0,
    v_tbLinkPct: 0,
    v_artLinkPct: 0,
    lbl_screened: "0",
    lbl_suspected: "0 (0%)",
    lbl_diagnosed: "0",
    lbl_pending: "0",
    lbl_tbLink: "0 (0%)",
    lbl_artLink: "0 (0%)",
  };
}

/**
 * Joins district metric nodes onto every TopoJSON polygon of a state, baking ALL 6
 * metrics + dual labels once per summary update.
 */
export function buildBakedDistrictFeaturesForState(params: {
  fc: FeatureCollection;
  stateCode: string;
  stateName: string;
  districts: readonly GisDistrictMetricNode[];
  idOffset?: number;
}): {
  features: Array<Feature<Geometry>>;
  lookup: Map<string, GisDistrictMetricNode>;
  matchedDistricts: number;
} {
  const { fc, stateCode, stateName, districts, idOffset = 0 } = params;
  const geoKeys: string[] = [];
  for (const f of fc.features) {
    const key = normalizeGeographicKey(extractDistrictName(f.properties as Record<string, unknown> | null));
    if (key) geoKeys.push(key);
  }

  const lookup = new Map<string, GisDistrictMetricNode>();
  for (const d of districts) {
    const matched = matchDistrictKey(d.districtName, d.facilities?.[0]?.name, geoKeys);
    if (!matched) continue;
    const prev = lookup.get(matched);
    if (!prev) {
      lookup.set(matched, d);
    } else {
      const screened = prev.screened + d.screened;
      const suspected = prev.suspected + d.suspected;
      const tbDiagnosed = prev.tbDiagnosed + d.tbDiagnosed;
      const hivPositive = prev.hivPositive + d.hivPositive;
      const tbTreatment = prev.tbTreatment + d.tbTreatment;
      const artInitiated = prev.artInitiated + d.artInitiated;
      lookup.set(matched, {
        ...prev,
        screened,
        suspected,
        suspectedPct: screened > 0 ? Math.round((suspected / screened) * 100) : 0,
        referred: prev.referred + d.referred,
        tbDiagnosed,
        hivPositive,
        tbHivCoinfected: prev.tbHivCoinfected + d.tbHivCoinfected,
        diagnosedTotal: prev.diagnosedTotal + d.diagnosedTotal,
        tbTreatment,
        artInitiated,
        pendingFollowUp: prev.pendingFollowUp + d.pendingFollowUp,
        tbLinkagePct: tbDiagnosed > 0 ? Math.round((tbTreatment / tbDiagnosed) * 100) : 0,
        artLinkagePct: hivPositive > 0 ? Math.round((artInitiated / hivPositive) * 100) : 0,
        facilityCount: prev.facilityCount + d.facilityCount,
        facilities: [...prev.facilities, ...d.facilities],
      });
    }
  }

  let matchedDistricts = 0;
  const features: Array<Feature<Geometry>> = fc.features.map((f, idx) => {
    const dName = extractDistrictName(f.properties as Record<string, unknown> | null);
    const key = normalizeGeographicKey(dName);
    const node = lookup.get(key);
    const hasData = Boolean(node && node.screened > 0);
    if (hasData) matchedDistricts += 1;

    const baked = hasData && node ? buildBakedMetricProperties(node) : buildEmptyBakedProperties();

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
        hasData,
        screened: node?.screened || 0,
        suspected: node?.suspected || 0,
        suspectedPct: node?.suspectedPct || 0,
        referred: node?.referred || 0,
        tbDiagnosed: node?.tbDiagnosed || 0,
        hivPositive: node?.hivPositive || 0,
        tbHivCoinfected: node?.tbHivCoinfected || 0,
        diagnosedTotal: node?.diagnosedTotal || 0,
        tbTreatment: node?.tbTreatment || 0,
        artInitiated: node?.artInitiated || 0,
        tbLinkagePct: node?.tbLinkagePct || 0,
        artLinkagePct: node?.artLinkagePct || 0,
        pendingFollowUp: node?.pendingFollowUp || 0,
        facilityCount: node?.facilityCount || 0,
        ...baked,
      },
    };
  });

  return { features, lookup, matchedDistricts };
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
  cardW = 236,
  cardH = 166,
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
