"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import * as maplibregl from "maplibre-gl";
import type {
  GeoJSONSource,
  Map as MapLibreMap,
  MapLayerMouseEvent,
  MapMouseEvent,
  RasterDEMSourceSpecification,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import mlcontour from "maplibre-contour";
import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import type { Feature, FeatureCollection, Geometry, MultiPolygon, Point, Polygon } from "geojson";
import {
  ArrowRight,
  Camera,
  Compass,
  Globe,
  Layers,
  MapPin,
  Mountain,
  Search,
  X,
} from "lucide-react";
import {
  formatGisMetricValue,
  getGisMetricConfig,
  GIS_METRICS,
  interpolateRampColor,
  type GisMetricId,
} from "@/lib/gis/mapMetrics";
import { matchDistrictKey, normalizeGeographicKey } from "@/lib/gis/normalizeGeographicKey";
import {
  getGisStateConfig,
  HHXR_GIS_STATES,
  INDIA_OVERVIEW_CAMERA,
  NEUTRAL_CONTEXT_GEOJSON,
} from "@/lib/gis/stateRegistry";
import {
  AWS_TERRARIUM_TILES,
  getTerrainMode,
  MAPTERHORN_TERRAIN_TILEJSON,
  resolveTerrainBaseStyle,
  TERRAIN_MODES,
  type TerrainModeId,
} from "@/lib/gis/terrainStyles";
import type {
  GisDistrictMetricNode,
  GisStateSummaryNode,
} from "@/lib/gis/mapAggregation";

// Configure MapLibre GL JS v6 worker once before creating any map instance
let workerConfigured = false;
let contourDemSource: InstanceType<typeof mlcontour.DemSource> | null = null;

function ensureMapLibreWorker() {
  if (workerConfigured || typeof window === "undefined") return;
  try {
    maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs");
    workerConfigured = true;
  } catch {
    // ignore if already configured
  }
}

function ensureContourDemSource(useAwsFallback: boolean) {
  if (typeof window === "undefined") return null;
  if (!contourDemSource) {
    contourDemSource = new mlcontour.DemSource({
      url: AWS_TERRARIUM_TILES,
      encoding: "terrarium",
      maxzoom: 12,
      worker: true,
      cacheSize: 64,
      timeoutMs: 10_000,
    });
    contourDemSource.setupMaplibre(maplibregl);
  }
  void useAwsFallback;
  return contourDemSource;
}

type VizMode = "choropleth" | "pillars" | "heatmap";

interface StateDrilldownPayload {
  ok: true;
  state: {
    code: string;
    name: string;
    center: [number, number];
    bbox: [number, number, number, number];
    geojsonFile: string;
    defaultZoom: number;
  };
  month: string | null;
  availableMonths: string[];
  totals: GisStateSummaryNode;
  districts: GisDistrictMetricNode[];
  lastSyncedAt: string | null;
}

interface SummaryResponse {
  ok: true;
  year: number;
  month: string | null;
  availableMonths: string[];
  role: "PM" | "SPM" | "ME" | null;
  scope: "ALL" | string[];
  lastSyncedAt: string | null;
  nodes: GisStateSummaryNode[];
}

interface CityEntry {
  city: string;
  state: string;
  latitude?: number | string;
  longitude?: number | string;
  lat?: number | string;
  lng?: number | string;
}

function computePolygonCentroid(geom: Geometry | null | undefined): [number, number] | null {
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

function buildCylinderPolygon(
  lng: number,
  lat: number,
  radiusDeg: number,
  sides = 14
): Polygon {
  const cosLat = Math.max(0.35, Math.cos((lat * Math.PI) / 180));
  const ring: number[][] = [];
  for (let i = 0; i <= sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    ring.push([lng + (Math.cos(a) * radiusDeg) / cosLat, lat + Math.sin(a) * radiusDeg]);
  }
  return { type: "Polygon", coordinates: [ring] };
}

function decodeTopoToGeoJson(raw: unknown): FeatureCollection {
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

function getMetricValue(
  node: Pick<
    GisStateSummaryNode,
    | "pendingFollowUp"
    | "screened"
    | "suspectedPct"
    | "diagnosedTotal"
    | "tbLinkagePct"
    | "artLinkagePct"
  >,
  metric: GisMetricId
): number {
  return Number(node[metric] ?? 0);
}

export interface GisAtlasCanvasProps {
  onScopeChange?: (scopeLabel: string) => void;
}

export default function GisAtlasCanvas({ onScopeChange }: GisAtlasCanvasProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const geoCacheRef = useRef<Map<string, FeatureCollection>>(new Map());
  const ladakhGeoRef = useRef<FeatureCollection | null>(null);
  const citiesGeoRef = useRef<FeatureCollection<Point> | null>(null);

  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [terrainMode, setTerrainMode] = useState<TerrainModeId>("topo3d");
  const [demSourceStatus, setDemSourceStatus] = useState<"mapterhorn" | "aws" | "offline">(
    "mapterhorn"
  );
  const [exaggeration, setExaggeration] = useState<number>(1.4);
  const [projection, setProjection] = useState<"globe" | "mercator">("globe");
  const [showContours, setShowContours] = useState<boolean>(true);
  const [vizMode, setVizMode] = useState<VizMode>("choropleth");
  const [activeMetric, setActiveMetric] = useState<GisMetricId>("pendingFollowUp");

  const [selectedStateCode, setSelectedStateCode] = useState<string | null>(null);
  const [drilldown, setDrilldown] = useState<StateDrilldownPayload | null>(null);
  const [drilldownLoading, setDrilldownLoading] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [controlsOpen, setControlsOpen] = useState<boolean>(true);
  const [styleRevision, setStyleRevision] = useState<number>(0);

  const [cursorInfo, setCursorInfo] = useState<{
    lng: number;
    lat: number;
    elevM: number | null;
  } | null>(null);

  const metricCfg = useMemo(() => getGisMetricConfig(activeMetric), [activeMetric]);
  const terrainCfg = useMemo(() => getTerrainMode(terrainMode), [terrainMode]);
  const isPm = summary?.role === "PM" || summary?.scope === "ALL";

  const nodes = useMemo(() => summary?.nodes || [], [summary]);
  const availableMonths = useMemo(() => summary?.availableMonths || [], [summary]);

  // Fetch authorized summary
  const fetchSummary = useCallback(async (monthVal: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const qs = monthVal ? `?month=${encodeURIComponent(monthVal)}` : "";
      const res = await fetch(`/api/v1/map/summary${qs}`, { cache: "no-store" });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Failed to load GIS summary (${res.status})`);
      }
      const data = (await res.json()) as SummaryResponse;
      setSummary(data);
      if (onScopeChange) {
        onScopeChange(
          data.scope === "ALL"
            ? "All 8 States"
            : data.nodes.map((n) => n.name).join(", ") || "Assigned Scope"
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load GIS summary");
    } finally {
      setLoading(false);
    }
  }, [onScopeChange]);

  useEffect(() => {
    void fetchSummary(selectedMonth);
  }, [fetchSummary, selectedMonth]);

  // Fetch single-state district drilldown
  const fetchStateDrilldown = useCallback(async (code: string, monthVal: string) => {
    setDrilldownLoading(true);
    try {
      const qs = monthVal ? `?month=${encodeURIComponent(monthVal)}` : "";
      const res = await fetch(`/api/v1/map/state/${encodeURIComponent(code)}${qs}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        setDrilldown(null);
        return;
      }
      const data = (await res.json()) as StateDrilldownPayload;
      setDrilldown(data);
    } catch {
      setDrilldown(null);
    } finally {
      setDrilldownLoading(false);
    }
  }, []);

  // Load state TopoJSON from local /geojson/** (cached in memory)
  const loadStateGeoJson = useCallback(async (code: string): Promise<FeatureCollection> => {
    const upper = code.toUpperCase();
    const cached = geoCacheRef.current.get(upper);
    if (cached) return cached;
    const cfg = getGisStateConfig(upper);
    if (!cfg) return { type: "FeatureCollection", features: [] };
    try {
      const res = await fetch(cfg.geojsonFile);
      if (!res.ok) return { type: "FeatureCollection", features: [] };
      const raw = await res.json();
      const fc = decodeTopoToGeoJson(raw);
      geoCacheRef.current.set(upper, fc);
      return fc;
    } catch {
      return { type: "FeatureCollection", features: [] };
    }
  }, []);

  // Load neutral Ladakh border context & cities once
  const ensureContextGeoJson = useCallback(async () => {
    if (!ladakhGeoRef.current) {
      try {
        const res = await fetch(NEUTRAL_CONTEXT_GEOJSON.ladakh);
        if (res.ok) ladakhGeoRef.current = decodeTopoToGeoJson(await res.json());
      } catch {
        ladakhGeoRef.current = null;
      }
    }
    if (!citiesGeoRef.current) {
      try {
        const res = await fetch(NEUTRAL_CONTEXT_GEOJSON.cities);
        if (res.ok) {
          const list = (await res.json()) as CityEntry[];
          if (Array.isArray(list)) {
            const feats: Array<Feature<Point>> = [];
            for (const c of list) {
              const lat = Number(c.latitude ?? c.lat);
              const lng = Number(c.longitude ?? c.lng);
              if (Number.isFinite(lat) && Number.isFinite(lng)) {
                feats.push({
                  type: "Feature",
                  properties: { city: c.city, state: c.state },
                  geometry: { type: "Point", coordinates: [lng, lat] },
                });
              }
            }
            citiesGeoRef.current = { type: "FeatureCollection", features: feats };
          }
        }
      } catch {
        citiesGeoRef.current = null;
      }
    }
  }, []);

  // Fly to a state's bounding box
  const flyToState = useCallback(
    (code: string) => {
      const cfg = getGisStateConfig(code);
      const map = mapRef.current;
      if (!cfg) return;
      setSelectedStateCode(cfg.code);
      void fetchStateDrilldown(cfg.code, selectedMonth);
      if (map) {
        map.fitBounds(
          [
            [cfg.bbox[0], cfg.bbox[1]],
            [cfg.bbox[2], cfg.bbox[3]],
          ],
          { padding: { top: 88, bottom: 110, left: 60, right: 340 }, pitch: 50, duration: 1100 }
        );
      }
    },
    [fetchStateDrilldown, selectedMonth]
  );

  // Auto-select single assigned state for SPM/M&E users once summary loads
  useEffect(() => {
    if (!summary || selectedStateCode) return;
    if (!isPm && summary.nodes.length === 1) {
      const only = summary.nodes[0];
      setSelectedStateCode(only.code);
      void fetchStateDrilldown(only.code, selectedMonth);
      const map = mapRef.current;
      if (map) {
        map.fitBounds(
          [
            [only.bbox[0], only.bbox[1]],
            [only.bbox[2], only.bbox[3]],
          ],
          { padding: { top: 88, bottom: 110, left: 60, right: 340 }, pitch: 50, duration: 900 }
        );
      }
    }
  }, [fetchStateDrilldown, isPm, selectedMonth, selectedStateCode, summary]);

  // Refetch active drilldown when month filter changes
  useEffect(() => {
    if (selectedStateCode) {
      void fetchStateDrilldown(selectedStateCode, selectedMonth);
    }
  }, [fetchStateDrilldown, selectedMonth, selectedStateCode]);

  // Sync HHXR data layers, DEM terrain, hillshade, hypsometric relief & contours onto the MapLibre map
  const syncLayers = useCallback(async () => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;

    const cfg = getTerrainMode(terrainMode);
    await ensureContextGeoJson();

    // 1. Sky, Atmosphere & Lighting
    try {
      map.setProjection({ type: projection });
      map.setSky(cfg.sky);
      map.setLight({
        anchor: "viewport",
        color: cfg.dark ? "#CBD5E1" : "#FFFBEB",
        intensity: cfg.dark ? 0.35 : 0.5,
      });
    } catch {
      // Safe fallback for environments where sky/projection APIs aren't ready
    }

    // 2. DEM Terrain (Mapterhorn primary -> AWS Terrarium fallback)
    if (cfg.external && terrainMode !== "offline") {
      if (!map.getSource("hhxr-dem")) {
        const demSpec: RasterDEMSourceSpecification =
          demSourceStatus === "aws"
            ? {
                type: "raster-dem",
                tiles: [AWS_TERRARIUM_TILES],
                encoding: "terrarium",
                tileSize: 256,
                maxzoom: 12,
                attribution: "Terrain © AWS Open Data",
              }
            : {
                type: "raster-dem",
                url: MAPTERHORN_TERRAIN_TILEJSON,
                encoding: "terrarium",
                tileSize: 512,
                maxzoom: 14,
                attribution: "Terrain © Mapterhorn",
              };
        map.addSource("hhxr-dem", demSpec);
      }

      try {
        if (exaggeration > 0) {
          map.setTerrain({ source: "hhxr-dem", exaggeration });
        } else {
          map.setTerrain(null);
        }
      } catch {
        // ignore if style doesn't allow terrain
      }

      // Hillshade
      if (cfg.enableHillshade && !map.getLayer("hhxr-hillshade")) {
        const firstSymbol = map.getStyle().layers?.find((l) => l.type === "symbol")?.id;
        map.addLayer(
          {
            id: "hhxr-hillshade",
            type: "hillshade",
            source: "hhxr-dem",
            paint: {
              "hillshade-exaggeration": cfg.dark ? 0.35 : 0.52,
              "hillshade-shadow-color": cfg.dark ? "#020617" : "#334155",
              "hillshade-highlight-color": cfg.dark ? "#475569" : "#FFFFFF",
            },
          },
          firstSymbol
        );
      }

      // Hypsometric color-relief ramp (MapLibre GL JS v6 native layer)
      if (cfg.enableColorRelief && !map.getLayer("hhxr-color-relief")) {
        try {
          map.addLayer({
            id: "hhxr-color-relief",
            type: "color-relief",
            source: "hhxr-dem",
            paint: {
              "color-relief-opacity": 0.78,
              "color-relief-color": [
                "interpolate",
                ["linear"],
                ["elevation"],
                0, "#2B7A78",
                150, "#5FA87C",
                500, "#A9CC7A",
                1000, "#E3D287",
                1800, "#D49E6A",
                2800, "#A86C4A",
                4000, "#C9B9AD",
                5500, "#F8FAFC",
              ],
            },
          });
        } catch {
          // Graceful fallback if color-relief unsupported
        }
      }

      // Contours via maplibre-contour
      if (showContours) {
        const dem = ensureContourDemSource(demSourceStatus === "aws");
        if (dem && !map.getSource("hhxr-contours")) {
          map.addSource("hhxr-contours", {
            type: "vector",
            tiles: [
              dem.contourProtocolUrl({
                thresholds: {
                  6: [500, 2000],
                  8: [250, 1000],
                  10: [100, 500],
                  12: [50, 250],
                },
                elevationKey: "ele",
                levelKey: "level",
                contourLayer: "contours",
              }),
            ],
            maxzoom: 14,
          });
        }
        if (map.getSource("hhxr-contours") && !map.getLayer("hhxr-contour-lines")) {
          map.addLayer({
            id: "hhxr-contour-lines",
            type: "line",
            source: "hhxr-contours",
            "source-layer": "contours",
            paint: {
              "line-color": cfg.dark ? "rgba(148,163,184,0.38)" : "rgba(51,65,85,0.34)",
              "line-width": ["match", ["get", "level"], 1, 1.25, 0.55],
            },
          });
        }
        if (map.getSource("hhxr-contours") && !map.getLayer("hhxr-contour-labels")) {
          map.addLayer({
            id: "hhxr-contour-labels",
            type: "symbol",
            source: "hhxr-contours",
            "source-layer": "contours",
            filter: [">=", ["get", "level"], 1],
            layout: {
              "symbol-placement": "line",
              "text-size": 10,
              "text-field": ["concat", ["to-string", ["get", "ele"]], " m"],
            },
            paint: {
              "text-color": cfg.dark ? "#CBD5E1" : "#334155",
              "text-halo-color": cfg.dark ? "#0F172A" : "#FFFFFF",
              "text-halo-width": 1.1,
            },
          });
        }
      } else {
        if (map.getLayer("hhxr-contour-labels")) map.removeLayer("hhxr-contour-labels");
        if (map.getLayer("hhxr-contour-lines")) map.removeLayer("hhxr-contour-lines");
      }
    } else {
      try {
        map.setTerrain(null);
      } catch {
        // ignore
      }
    }

    // 3. Neutral Ladakh geographic context (zero data)
    if (ladakhGeoRef.current && !map.getSource("hhxr-ladakh-context")) {
      map.addSource("hhxr-ladakh-context", {
        type: "geojson",
        data: ladakhGeoRef.current,
      });
      map.addLayer({
        id: "hhxr-ladakh-fill",
        type: "fill",
        source: "hhxr-ladakh-context",
        paint: {
          "fill-color": cfg.dark ? "#1E293B" : "#CBD5E1",
          "fill-opacity": terrainMode === "offline" ? 0.55 : 0.14,
        },
      });
      map.addLayer({
        id: "hhxr-ladakh-border",
        type: "line",
        source: "hhxr-ladakh-context",
        paint: {
          "line-color": cfg.dark ? "#64748B" : "#94A3B8",
          "line-width": 0.9,
          "line-dasharray": [3, 2],
        },
      });
    }

    // 4. Build authorized state/district polygons + pillars + heatmap points
    const stateFeatures: Array<Feature<Geometry>> = [];
    const pillarFeatures: Array<Feature<Polygon>> = [];
    const labelFeatures: Array<Feature<Point>> = [];

    const maxStateVal = Math.max(
      1,
      ...nodes.map((n) => getMetricValue(n, activeMetric))
    );

    const districtLookup = new Map<string, GisDistrictMetricNode>();
    const drillGeoKeys: string[] = [];
    let drillMaxVal = 1;

    if (drilldown && drilldown.state.code === selectedStateCode) {
      drillMaxVal = Math.max(
        1,
        ...drilldown.districts.map((d) => getMetricValue(d, activeMetric))
      );
      const fc = await loadStateGeoJson(drilldown.state.code);
      for (const f of fc.features) {
        const dName = String(f.properties?.district || f.properties?.NAME_2 || "");
        const key = normalizeGeographicKey(dName);
        if (key) drillGeoKeys.push(key);
      }
      for (const d of drilldown.districts) {
        const matched = matchDistrictKey(
          d.districtName,
          d.facilities[0]?.name,
          drillGeoKeys
        );
        if (matched) districtLookup.set(matched, d);
        districtLookup.set(d.districtKey, d);
      }
    }

    for (const node of nodes) {
      const fc = await loadStateGeoJson(node.code);
      const isDrilled = selectedStateCode === node.code && drilldown?.state.code === node.code;

      if (isDrilled && drilldown) {
        for (const f of fc.features) {
          const dName = String(f.properties?.district || f.properties?.NAME_2 || "District");
          const key = normalizeGeographicKey(dName);
          const matchedNode = districtLookup.get(key);
          const val = matchedNode ? getMetricValue(matchedNode, activeMetric) : 0;
          const fillColor = matchedNode
            ? interpolateRampColor(val, drillMaxVal, metricCfg)
            : cfg.dark
            ? "#1E293B"
            : "#E2E8F0";

          stateFeatures.push({
            type: "Feature",
            geometry: f.geometry,
            properties: {
              kind: "district",
              stateCode: node.code,
              stateName: node.name,
              name: dName,
              districtKey: key,
              value: val,
              fillColor,
              screened: matchedNode?.screened || 0,
              pendingFollowUp: matchedNode?.pendingFollowUp || 0,
              diagnosedTotal: matchedNode?.diagnosedTotal || 0,
              hasData: Boolean(matchedNode),
            },
          });

          const centroid = computePolygonCentroid(f.geometry);
          if (centroid && matchedNode && val > 0) {
            const normH = metricCfg.isPercent
              ? (val / 100) * 65_000
              : (val / drillMaxVal) * 65_000;
            pillarFeatures.push({
              type: "Feature",
              geometry: buildCylinderPolygon(centroid[0], centroid[1], 0.14),
              properties: {
                stateCode: node.code,
                name: dName,
                value: val,
                height: Math.max(4_000, normH),
                fillColor,
              },
            });
            labelFeatures.push({
              type: "Feature",
              geometry: { type: "Point", coordinates: centroid },
              properties: {
                label: `${dName}\n${formatGisMetricValue(val, metricCfg)}`,
                weight: Math.max(0.1, val / drillMaxVal),
              },
            });
          }
        }
      } else {
        const val = getMetricValue(node, activeMetric);
        const fillColor = interpolateRampColor(val, maxStateVal, metricCfg);
        for (const f of fc.features) {
          stateFeatures.push({
            type: "Feature",
            geometry: f.geometry as Polygon | MultiPolygon,
            properties: {
              kind: "state",
              stateCode: node.code,
              stateName: node.name,
              name: node.name,
              value: val,
              fillColor,
              screened: node.screened,
              pendingFollowUp: node.pendingFollowUp,
              diagnosedTotal: node.diagnosedTotal,
              hasData: true,
            },
          });
        }
        const normH = metricCfg.isPercent
          ? (val / 100) * 190_000
          : (val / maxStateVal) * 190_000;
        pillarFeatures.push({
          type: "Feature",
          geometry: buildCylinderPolygon(node.center[0], node.center[1], 0.34),
          properties: {
            stateCode: node.code,
            name: node.name,
            value: val,
            height: Math.max(12_000, normH),
            fillColor,
          },
        });
        labelFeatures.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: node.center },
          properties: {
            label: `${node.code} · ${formatGisMetricValue(val, metricCfg)}`,
            weight: Math.max(0.15, val / maxStateVal),
          },
        });
      }
    }

    const polysFC: FeatureCollection = { type: "FeatureCollection", features: stateFeatures };
    const pillarsFC: FeatureCollection<Polygon> = { type: "FeatureCollection", features: pillarFeatures };
    const labelsFC: FeatureCollection<Point> = { type: "FeatureCollection", features: labelFeatures };

    const upsertGeoSource = (id: string, data: FeatureCollection) => {
      const existing = map.getSource(id) as GeoJSONSource | undefined;
      if (existing) {
        existing.setData(data);
      } else {
        map.addSource(id, { type: "geojson", data });
      }
    };

    upsertGeoSource("hhxr-states", polysFC);
    upsertGeoSource("hhxr-pillars", pillarsFC);
    upsertGeoSource("hhxr-labels", labelsFC);

    // Choropleth fills
    if (!map.getLayer("hhxr-state-fills")) {
      map.addLayer({
        id: "hhxr-state-fills",
        type: "fill",
        source: "hhxr-states",
        paint: {
          "fill-color": ["get", "fillColor"],
          "fill-opacity": vizMode === "choropleth" ? 0.72 : vizMode === "pillars" ? 0.24 : 0.08,
        },
      });
    } else {
      map.setPaintProperty(
        "hhxr-state-fills",
        "fill-opacity",
        vizMode === "choropleth" ? 0.72 : vizMode === "pillars" ? 0.24 : 0.08
      );
    }

    // Crisp state/district borders
    if (!map.getLayer("hhxr-state-borders")) {
      map.addLayer({
        id: "hhxr-state-borders",
        type: "line",
        source: "hhxr-states",
        paint: {
          "line-color": cfg.borderColor,
          "line-width": 1.0,
          "line-opacity": cfg.dark ? 0.7 : 0.55,
        },
      });
    } else {
      map.setPaintProperty("hhxr-state-borders", "line-color", cfg.borderColor);
    }

    // 3D Pillars
    if (!map.getLayer("hhxr-pillar-extrusions")) {
      map.addLayer({
        id: "hhxr-pillar-extrusions",
        type: "fill-extrusion",
        source: "hhxr-pillars",
        layout: { visibility: vizMode === "pillars" ? "visible" : "none" },
        paint: {
          "fill-extrusion-color": ["get", "fillColor"],
          "fill-extrusion-height": ["get", "height"],
          "fill-extrusion-base": 0,
          "fill-extrusion-opacity": 0.9,
        },
      });
    } else {
      map.setLayoutProperty(
        "hhxr-pillar-extrusions",
        "visibility",
        vizMode === "pillars" ? "visible" : "none"
      );
    }

    // Heatmap layer
    if (!map.getLayer("hhxr-heatmap")) {
      map.addLayer({
        id: "hhxr-heatmap",
        type: "heatmap",
        source: "hhxr-labels",
        layout: { visibility: vizMode === "heatmap" ? "visible" : "none" },
        paint: {
          "heatmap-weight": ["get", "weight"],
          "heatmap-intensity": 1.25,
          "heatmap-radius": 42,
          "heatmap-opacity": 0.88,
          "heatmap-color": [
            "interpolate",
            ["linear"],
            ["heatmap-density"],
            0, "rgba(255,255,255,0)",
            0.25, "#DBEAFE",
            0.5, "#FDE047",
            0.75, "#F97316",
            1, "#B91C1C",
          ],
        },
      });
    } else {
      map.setLayoutProperty(
        "hhxr-heatmap",
        "visibility",
        vizMode === "heatmap" ? "visible" : "none"
      );
    }

    // Labels
    if (!map.getLayer("hhxr-metric-labels")) {
      map.addLayer({
        id: "hhxr-metric-labels",
        type: "symbol",
        source: "hhxr-labels",
        layout: {
          "text-field": ["get", "label"],
          "text-size": 11.5,
          "text-font": ["Open Sans Bold", "Arial Unicode MS Bold"],
          "text-allow-overlap": true,
        },
        paint: {
          "text-color": cfg.stateLabelColor,
          "text-halo-color": cfg.stateLabelHalo,
          "text-halo-width": 1.8,
        },
      });
    } else {
      map.setPaintProperty("hhxr-metric-labels", "text-color", cfg.stateLabelColor);
      map.setPaintProperty("hhxr-metric-labels", "text-halo-color", cfg.stateLabelHalo);
    }

    // City labels in offline/satellite/hypsometric modes
    if (
      citiesGeoRef.current &&
      (terrainMode === "satellite3d" || terrainMode === "offline" || terrainMode === "hypsometric")
    ) {
      upsertGeoSource("hhxr-cities", citiesGeoRef.current);
      if (!map.getLayer("hhxr-city-dots")) {
        map.addLayer({
          id: "hhxr-city-dots",
          type: "circle",
          source: "hhxr-cities",
          minzoom: 5.5,
          paint: {
            "circle-radius": 2.4,
            "circle-color": cfg.dark ? "#F8FAFC" : "#0F172A",
            "circle-opacity": 0.65,
          },
        });
      }
    }
  }, [
    activeMetric,
    demSourceStatus,
    drilldown,
    ensureContextGeoJson,
    exaggeration,
    loadStateGeoJson,
    metricCfg,
    nodes,
    projection,
    selectedStateCode,
    showContours,
    terrainMode,
    vizMode,
  ]);

  // Initialize MapLibre GL JS v6 map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;
    ensureMapLibreWorker();

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: resolveTerrainBaseStyle("topo3d"),
      center: INDIA_OVERVIEW_CAMERA.center,
      zoom: INDIA_OVERVIEW_CAMERA.zoom,
      pitch: INDIA_OVERVIEW_CAMERA.pitch,
      bearing: INDIA_OVERVIEW_CAMERA.bearing,
      maxPitch: 75,
      canvasContextAttributes: { preserveDrawingBuffer: true },
      attributionControl: { compact: true },
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 110, unit: "metric" }), "bottom-left");

    map.on("style.load", () => {
      setStyleRevision((r) => r + 1);
    });

    map.on("error", (e: unknown) => {
      const errObj = e as { error?: { message?: string }; sourceId?: string };
      const msg = String(errObj?.error?.message || "");
      const sourceId = errObj?.sourceId || "";
      if (sourceId === "hhxr-dem" || /mapterhorn/i.test(msg)) {
        setDemSourceStatus((prev) => (prev === "mapterhorn" ? "aws" : prev));
      } else if (/openfreemap|failed to fetch/i.test(msg)) {
        setTerrainMode((prev) => (prev === "offline" ? prev : "offline"));
        setDemSourceStatus("offline");
      }
    });

    map.on("mousemove", (ev: MapMouseEvent) => {
      let elev: number | null = null;
      try {
        const val = map.queryTerrainElevation(ev.lngLat);
        if (typeof val === "number" && Number.isFinite(val)) {
          elev = Math.round(val);
        }
      } catch {
        elev = null;
      }
      setCursorInfo({ lng: ev.lngLat.lng, lat: ev.lngLat.lat, elevM: elev });
    });

    map.on("click", "hhxr-state-fills", (ev: MapLayerMouseEvent) => {
      const code = ev.features?.[0]?.properties?.stateCode;
      if (typeof code === "string" && code) {
        flyToState(code);
      }
    });
    map.on("mouseenter", "hhxr-state-fills", () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", "hhxr-state-fills", () => {
      map.getCanvas().style.cursor = "";
    });

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-apply base style when terrain mode or DEM fallback changes
  const prevStyleKeyRef = useRef<string>("topo3d:mapterhorn");
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const key = `${terrainMode}:${demSourceStatus}`;
    if (prevStyleKeyRef.current === key) return;
    prevStyleKeyRef.current = key;
    const cfg = getTerrainMode(terrainMode);
    setExaggeration(cfg.defaultExaggeration);
    setShowContours(cfg.enableContoursDefault);
    map.setStyle(resolveTerrainBaseStyle(terrainMode));
  }, [demSourceStatus, terrainMode]);

  // Sync layers whenever state/data/controls/style change
  useEffect(() => {
    void syncLayers();
  }, [syncLayers, styleRevision]);

  // PNG Snapshot Export (title, role scope, active metric stamped cleanly)
  const handleExportPng = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    try {
      const src = map.getCanvas();
      const out = document.createElement("canvas");
      out.width = src.width;
      out.height = src.height;
      const ctx = out.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(src, 0, 0);

      // Stamp crisp Swiss header banner on bottom-left
      const pad = 20;
      const barH = 64;
      ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
      ctx.fillRect(pad, out.height - barH - pad, Math.min(640, out.width - pad * 2), barH);
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 2;
      ctx.strokeRect(pad, out.height - barH - pad, Math.min(640, out.width - pad * 2), barH);

      ctx.fillStyle = "#FFFFFF";
      ctx.font = "bold 20px Inter, sans-serif";
      const scopeTxt =
        selectedStateCode && drilldown
          ? `${drilldown.state.name} (${drilldown.state.code})`
          : isPm
          ? "All 8 HHXR States"
          : nodes.map((n) => n.name).join(", ");
      ctx.fillText(`SAMADHAAN HHXR · 3D GIS Atlas — ${metricCfg.label}`, pad + 16, out.height - barH - pad + 26);
      ctx.font = "13px Inter, sans-serif";
      ctx.fillStyle = "#CBD5E1";
      ctx.fillText(
        `Scope: ${scopeTxt}  |  Terrain: ${terrainCfg.label}  |  ${new Date().toISOString().slice(0, 10)}`,
        pad + 16,
        out.height - barH - pad + 48
      );

      const link = document.createElement("a");
      link.download = `hhxr-3d-gis-${(selectedStateCode || "india").toLowerCase()}-${activeMetric}.png`;
      link.href = out.toDataURL("image/png");
      link.click();
    } catch {
      // ignore tainted canvas errors
    }
  }, [activeMetric, drilldown, isPm, metricCfg.label, nodes, selectedStateCode, terrainCfg.label]);

  const handleResetCamera = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    if (isPm) {
      setSelectedStateCode(null);
      setDrilldown(null);
      map.flyTo({
        center: INDIA_OVERVIEW_CAMERA.center,
        zoom: INDIA_OVERVIEW_CAMERA.zoom,
        pitch: INDIA_OVERVIEW_CAMERA.pitch,
        bearing: INDIA_OVERVIEW_CAMERA.bearing,
        duration: 950,
      });
    } else if (nodes[0]) {
      flyToState(nodes[0].code);
    }
  }, [flyToState, isPm, nodes]);

  // Quick search across authorized states & active drilldown districts
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const out: Array<{ label: string; sub: string; stateCode: string }> = [];
    for (const n of nodes) {
      if (n.name.toLowerCase().includes(q) || n.code.toLowerCase().includes(q)) {
        out.push({
          label: n.name,
          sub: `${n.code} · ${formatGisMetricValue(getMetricValue(n, activeMetric), metricCfg)}`,
          stateCode: n.code,
        });
      }
    }
    if (drilldown) {
      for (const d of drilldown.districts) {
        if (d.districtName.toLowerCase().includes(q)) {
          out.push({
            label: d.districtName,
            sub: `${drilldown.state.code} District · ${formatGisMetricValue(getMetricValue(d, activeMetric), metricCfg)}`,
            stateCode: drilldown.state.code,
          });
        }
      }
    }
    return out.slice(0, 8);
  }, [activeMetric, drilldown, metricCfg, nodes, searchQuery]);

  const activeNode = useMemo(() => {
    if (!selectedStateCode) return null;
    return nodes.find((n) => n.code === selectedStateCode) || null;
  }, [nodes, selectedStateCode]);

  const maxLegendVal = useMemo(() => {
    if (metricCfg.isPercent) return 100;
    if (drilldown && drilldown.state.code === selectedStateCode && drilldown.districts.length > 0) {
      return Math.max(1, ...drilldown.districts.map((d) => getMetricValue(d, activeMetric)));
    }
    return Math.max(1, ...nodes.map((n) => getMetricValue(n, activeMetric)));
  }, [activeMetric, drilldown, metricCfg.isPercent, nodes, selectedStateCode]);

  return (
    <div className="relative w-full h-[calc(100vh-56px)] min-h-[560px] overflow-hidden bg-[#E2E8F0]">
      {/* Full-Bleed MapLibre GL JS v6 Canvas */}
      <div ref={mapContainerRef} className="w-full h-full" />

      {/* Top-Left Floating Neo-Brutalist Control Bar: Search + 6-Metric Cascade Lens + Month */}
      <div className="absolute top-3 left-3 z-20 flex flex-col gap-2 max-w-[calc(100vw-1.5rem)] sm:max-w-[720px] pointer-events-none">
        <div className="flex flex-wrap items-center gap-2 pointer-events-auto">
          {/* Quick Search */}
          <div className="relative w-52 sm:w-60">
            <Search className="w-3.5 h-3.5 text-slate-600 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isPm ? "Search state / district..." : "Search district..."}
              aria-label="Search authorized state or district"
              className="w-full h-9 pl-8 pr-3 bg-white/95 border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[2px_2px_0_#0F172A] text-[12px] font-semibold text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
            {searchResults.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1 bg-white border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[3px_3px_0_#0F172A] z-30 overflow-hidden">
                {searchResults.map((res, idx) => (
                  <button
                    key={`${res.stateCode}-${res.label}-${idx}`}
                    type="button"
                    onClick={() => {
                      flyToState(res.stateCode);
                      setSearchQuery("");
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-[#F1F5F9] flex items-center justify-between gap-2 text-[11.5px] cursor-pointer border-b last:border-b-0 border-slate-200"
                  >
                    <span className="font-bold text-[#0F172A] truncate">{res.label}</span>
                    <span className="text-[10.5px] font-mono text-slate-600 shrink-0">
                      {res.sub}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Month Filter */}
          {availableMonths.length > 0 && (
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              aria-label="Filter by screening month"
              className="h-9 px-2.5 bg-white/95 border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[2px_2px_0_#0F172A] text-[11.5px] font-bold text-[#0F172A] cursor-pointer"
            >
              <option value="">All Months</option>
              {availableMonths.map((ym) => (
                <option key={ym} value={ym}>
                  {ym}
                </option>
              ))}
            </select>
          )}

          {/* Reset Camera */}
          <button
            type="button"
            onClick={handleResetCamera}
            title={isPm ? "Reset to India Overview" : "Center on State"}
            className="inline-flex items-center gap-1.5 h-9 px-2.5 bg-white/95 border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[2px_2px_0_#0F172A] text-[11.5px] font-bold text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
          >
            <Compass className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isPm ? "India" : "Center"}</span>
          </button>

          {/* PNG Export */}
          <button
            type="button"
            onClick={handleExportPng}
            title="Export PNG snapshot"
            aria-label="Export PNG snapshot"
            className="inline-flex items-center gap-1.5 h-9 px-2.5 bg-white/95 border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[2px_2px_0_#0F172A] text-[11.5px] font-bold text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">PNG</span>
          </button>
        </div>

        {/* 6-Metric Cascade Lens Pills */}
        <div className="flex flex-wrap items-center gap-1.5 pointer-events-auto">
          {GIS_METRICS.map((m) => {
            const active = m.id === activeMetric;
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={active}
                onClick={() => setActiveMetric(m.id)}
                className={`h-7 px-2.5 rounded-[2px] border-[1.5px] border-[#0F172A] text-[11px] font-bold tracking-[0.01em] transition-colors cursor-pointer ${
                  active
                    ? "bg-[#0F172A] text-white shadow-none"
                    : "bg-white/95 text-[#0F172A] shadow-[1.5px_1.5px_0_#0F172A] hover:bg-[#F1F5F9]"
                }`}
              >
                <span
                  className="inline-block w-2 h-2 rounded-[1px] mr-1.5 align-middle"
                  style={{ backgroundColor: m.accentHex }}
                />
                {m.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom-Left Terrain & View Control Deck */}
      <div className="absolute bottom-8 left-3 z-20 max-w-[calc(100vw-1.5rem)] sm:max-w-[560px]">
        <button
          type="button"
          onClick={() => setControlsOpen((o) => !o)}
          className="mb-1.5 inline-flex items-center gap-1.5 h-7 px-2.5 bg-white/95 border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[1.5px_1.5px_0_#0F172A] text-[10.5px] font-extrabold uppercase tracking-[0.06em] text-[#0F172A] cursor-pointer"
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Terrain &amp; Layers</span>
        </button>

        {controlsOpen && (
          <div className="bg-white/95 backdrop-blur-sm border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[3px_3px_0_#0F172A] p-2.5 space-y-2">
            {/* 7 Zero-Key Terrain Modes */}
            <div className="flex flex-wrap gap-1">
              {TERRAIN_MODES.map((m) => {
                const active = m.id === terrainMode;
                return (
                  <button
                    key={m.id}
                    type="button"
                    title={m.description}
                    aria-pressed={active}
                    onClick={() => setTerrainMode(m.id)}
                    className={`h-7 px-2 rounded-[2px] border text-[10.5px] font-bold cursor-pointer transition-colors ${
                      active
                        ? "border-[#0F172A] bg-[#0F172A] text-white"
                        : "border-slate-300 bg-[#F8FAFC] text-[#0F172A] hover:border-[#0F172A]"
                    }`}
                  >
                    {m.shortLabel}
                  </button>
                );
              })}
            </div>

            {/* Second Row: Exaggeration, Globe/Mercator, Contours, Viz Mode */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1 border-t border-slate-200 text-[10.5px] font-bold text-[#0F172A]">
              <label className="inline-flex items-center gap-1.5">
                <Mountain className="w-3.5 h-3.5 text-slate-600" />
                <span>{exaggeration.toFixed(1)}×</span>
                <input
                  type="range"
                  min={0}
                  max={2.5}
                  step={0.1}
                  value={exaggeration}
                  onChange={(e) => setExaggeration(Number(e.target.value))}
                  aria-label="Terrain elevation exaggeration"
                  className="w-20 accent-[#0F172A] cursor-pointer"
                />
              </label>

              <button
                type="button"
                onClick={() => setProjection((p) => (p === "globe" ? "mercator" : "globe"))}
                className="inline-flex items-center gap-1 h-6 px-2 rounded-[2px] border border-[#0F172A] bg-[#F8FAFC] hover:bg-[#E2E8F0] cursor-pointer"
              >
                <Globe className="w-3 h-3" />
                {projection === "globe" ? "Globe" : "Mercator"}
              </button>

              <button
                type="button"
                aria-pressed={showContours}
                onClick={() => setShowContours((c) => !c)}
                className={`h-6 px-2 rounded-[2px] border cursor-pointer ${
                  showContours
                    ? "border-[#0F172A] bg-[#E0F2FE] text-[#075985]"
                    : "border-slate-300 bg-white text-slate-600"
                }`}
              >
                Contours
              </button>

              <div className="inline-flex rounded-[2px] border border-[#0F172A] overflow-hidden divide-x divide-[#0F172A]">
                {(["choropleth", "pillars", "heatmap"] as const).map((vm) => (
                  <button
                    key={vm}
                    type="button"
                    aria-pressed={vizMode === vm}
                    onClick={() => setVizMode(vm)}
                    className={`h-6 px-2 text-[10px] font-bold uppercase cursor-pointer ${
                      vizMode === vm
                        ? "bg-[#0F172A] text-white"
                        : "bg-white text-[#0F172A] hover:bg-slate-100"
                    }`}
                  >
                    {vm === "choropleth" ? "Draped" : vm === "pillars" ? "3D Bars" : "Heat"}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom-Right Legend & Live Cursor Elevation Readout */}
      <div className="hidden sm:flex flex-col items-end gap-1.5 absolute bottom-20 right-3 z-20 pointer-events-none">
        <div className="bg-white/95 border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[2px_2px_0_#0F172A] px-2.5 py-2 w-52 pointer-events-auto">
          <div className="flex items-center justify-between text-[10px] font-extrabold uppercase tracking-[0.06em] text-[#0F172A] mb-1">
            <span>{metricCfg.shortLabel}</span>
            <span className="font-mono text-slate-500">
              {demSourceStatus === "offline"
                ? "Offline"
                : demSourceStatus === "aws"
                ? "AWS DEM"
                : "Mapterhorn"}
            </span>
          </div>
          <div className="flex h-2.5 rounded-[1px] overflow-hidden border border-[#0F172A]/40">
            {metricCfg.ramp.map((c) => (
              <span key={c} className="flex-1" style={{ backgroundColor: c }} />
            ))}
          </div>
          <div className="flex justify-between text-[9.5px] font-mono font-bold text-slate-600 mt-0.5 tabular-nums">
            <span>0{metricCfg.isPercent ? "%" : ""}</span>
            <span>{formatGisMetricValue(maxLegendVal, metricCfg)}</span>
          </div>
        </div>

        {cursorInfo && (
          <div className="bg-[#0F172A]/90 text-white border border-white/25 rounded-[2px] px-2 py-1 text-[10px] font-mono tabular-nums flex items-center gap-2">
            <span>
              {cursorInfo.lat.toFixed(3)}°N, {cursorInfo.lng.toFixed(3)}°E
            </span>
            {cursorInfo.elevM !== null && (
              <span className="text-amber-300 font-bold">{cursorInfo.elevM} m</span>
            )}
          </div>
        )}
      </div>

      {/* Right-Side Cinematic State / District Drill-Down Drawer */}
      {activeNode && (
        <aside
          aria-label={`${activeNode.name} GIS details`}
          className="absolute top-3 right-3 z-30 w-[308px] max-w-[calc(100vw-1.5rem)] max-h-[calc(100vh-140px)] overflow-y-auto bg-white/95 backdrop-blur-sm border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[4px_4px_0_#0F172A] p-3.5"
        >
          <div className="flex items-start justify-between gap-2 pb-2.5 border-b-[1.5px] border-[#0F172A]">
            <div>
              <div className="inline-flex items-center gap-1.5">
                <span className="bg-[#0F172A] text-white text-[10px] font-extrabold px-1.5 py-0.5 rounded-[2px] font-mono">
                  {activeNode.code}
                </span>
                <span className="text-[10.5px] font-bold uppercase tracking-[0.06em] text-slate-500">
                  {drilldown?.districts.length || activeNode.districtCount} Districts
                </span>
              </div>
              <h2 className="text-[16px] font-extrabold text-[#0F172A] mt-1 leading-tight">
                {activeNode.name}
              </h2>
            </div>
            {isPm && (
              <button
                type="button"
                onClick={handleResetCamera}
                aria-label="Close state drawer"
                className="p-1 text-slate-500 hover:text-[#0F172A] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* 6 Cascade KPI Grid */}
          <div className="grid grid-cols-2 gap-1.5 mt-3">
            {[
              { label: "Screened", val: activeNode.screened, color: "text-[#1E3A8A]" },
              { label: "Pending", val: activeNode.pendingFollowUp, color: "text-[#DC2626]" },
              { label: "Suspected %", val: `${activeNode.suspectedPct}%`, color: "text-[#B45309]" },
              { label: "TB / HIV Dx", val: activeNode.diagnosedTotal, color: "text-[#6D28D9]" },
              { label: "TB Tx Init", val: activeNode.tbTreatment, color: "text-[#047857]" },
              { label: "ART Init", val: activeNode.artInitiated, color: "text-[#0369A1]" },
            ].map((item) => (
              <div
                key={item.label}
                className="border border-slate-300 bg-[#F8FAFC] rounded-[2px] px-2 py-1.5"
              >
                <div className="text-[9.5px] font-bold uppercase tracking-[0.06em] text-slate-500">
                  {item.label}
                </div>
                <div className={`text-[15px] font-extrabold tabular-nums ${item.color}`}>
                  {typeof item.val === "number" ? item.val.toLocaleString("en-IN") : item.val}
                </div>
              </div>
            ))}
          </div>

          {/* Linkage Progress Bars */}
          <div className="mt-3 space-y-2">
            {[
              { label: "TB Linkage", pct: activeNode.tbLinkagePct, bar: "#059669" },
              { label: "ART Linkage", pct: activeNode.artLinkagePct, bar: "#0284C7" },
            ].map((bar) => (
              <div key={bar.label}>
                <div className="flex justify-between text-[10.5px] font-bold text-[#0F172A] mb-0.5 tabular-nums">
                  <span>{bar.label}</span>
                  <span>{bar.pct}%</span>
                </div>
                <div className="h-2 bg-slate-200 border border-[#0F172A]/40 rounded-[1px] overflow-hidden">
                  <div
                    className="h-full transition-all duration-300"
                    style={{
                      width: `${Math.min(100, Math.max(0, bar.pct))}%`,
                      backgroundColor: bar.bar,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Ranked District List */}
          <div className="mt-3 pt-2.5 border-t border-slate-200">
            <div className="flex items-center justify-between text-[10px] font-extrabold uppercase tracking-[0.08em] text-slate-600 mb-1.5">
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3 h-3" />
                District Ranking
              </span>
              <span>{metricCfg.shortLabel}</span>
            </div>
            {drilldownLoading ? (
              <div className="text-[11px] text-slate-500 py-2">Loading districts…</div>
            ) : !drilldown || drilldown.districts.length === 0 ? (
              <div className="text-[11px] text-slate-500 py-2">No district rows in selected scope.</div>
            ) : (
              <div className="space-y-1 max-h-44 overflow-y-auto pr-0.5">
                {drilldown.districts.slice(0, 12).map((d) => (
                  <div
                    key={d.districtKey}
                    className="flex items-center justify-between text-[11px] px-2 py-1 rounded-[2px] bg-[#F8FAFC] border border-slate-200"
                  >
                    <span className="font-semibold text-[#0F172A] truncate pr-2">
                      {d.districtName}
                    </span>
                    <span className="font-mono font-bold tabular-nums text-[#0F172A] shrink-0">
                      {formatGisMetricValue(getMetricValue(d, activeMetric), metricCfg)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Direct State Linelist Link */}
          <Link
            href={`/dashboard/${activeNode.code}`}
            className="mt-3 w-full h-9 inline-flex items-center justify-center gap-1.5 bg-[#0F172A] text-white border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[2px_2px_0_#94A3B8] text-[11.5px] font-bold hover:bg-slate-800 transition-colors"
          >
            <span>Open State Linelist</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </aside>
      )}

      {/* Loading / Error Banner */}
      {loading && !summary && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#E2E8F0]/80 pointer-events-none">
          <div className="bg-white border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[3px_3px_0_#0F172A] px-4 py-2.5 text-[12px] font-bold text-[#0F172A]">
            Initializing 3D Multi-Terrain GIS Atlas…
          </div>
        </div>
      )}
      {errorMsg && (
        <div className="absolute top-28 left-3 z-30 bg-rose-50 border-[1.5px] border-rose-700 rounded-[2px] shadow-[2px_2px_0_#881337] px-3 py-2 text-[11.5px] font-bold text-rose-900">
          {errorMsg}
        </div>
      )}
    </div>
  );
}
