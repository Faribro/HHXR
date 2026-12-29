"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import * as maplibregl from "maplibre-gl";
import type {
  ExpressionSpecification,
  GeoJSONSource,
  Map as MapLibreMap,
  MapLayerMouseEvent,
  RasterDEMSourceSpecification,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import mlcontour from "maplibre-contour";
import type { Feature, FeatureCollection, Geometry, MultiPolygon, Point, Polygon } from "geojson";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  ChevronRight,
  Globe,
  Layers,
  MapPin,
  Mountain,
  Pause,
  Play,
  RefreshCw,
  Satellite,
  Tag,
  X,
} from "lucide-react";
import {
  computeLogNormalizedWeight,
  computeP95,
  fmtIn,
  formatGisMetricValue,
  formatMetricDetail,
  getGisMetricConfig,
  GIS_METRICS,
  resolveLayerVisibilityMap,
  THERMAL_HEATMAP_RAMP,
  THERMAL_LEGEND_SWATCHES,
  type GisMetricConfig,
  type GisMetricId,
  type GisRenderMode,
} from "@/lib/gis/mapMetrics";
import {
  buildBakedDistrictFeaturesForState,
  buildBakedMetricProperties,
  computeClampedTooltipPosition,
  computePolygonCentroid,
  decodeTopoToGeoJson,
  DISTRICT_MIN_ZOOM,
  hotspotsToDistrictMetricNodes,
  NATIONAL_MAX_ZOOM,
} from "@/lib/gis/geojsonHelpers";
import {
  getGisStateConfig,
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
  GisDistrictHotspot,
  GisDistrictMetricNode,
  GisStateSummaryNode,
  GisTimelineBounds,
  GisTimelineBucket,
} from "@/lib/gis/mapAggregation";
import {
  formatTimelineDockLabel,
  getMonthDateRange,
  getNextPlaybackMonthIndex,
  getPlaybackStartIndex,
  PLAYBACK_STEP_DELAY_MS,
} from "@/lib/gis/hudState";
import { MapTimelineControl } from "./MapTimelineControl";

// Module-level caches so TopoJSON decoding & worker setup run at most once per session
let workerConfigured = false;
let contourDemSource: InstanceType<typeof mlcontour.DemSource> | null = null;
const MODULE_GEO_CACHE = new Map<string, FeatureCollection>();
let MODULE_LADAKH_GEO: FeatureCollection | null = null;
let MODULE_CITIES_GEO: FeatureCollection<Point> | null = null;

function ensureMapLibreWorker() {
  if (workerConfigured || typeof window === "undefined") return;
  try {
    maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs");
    workerConfigured = true;
  } catch {
    // already configured
  }
}

function ensureContourDemSource() {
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
  return contourDemSource;
}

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
  from: string | null;
  to: string | null;
  includeOutliers: boolean;
  availableMonths: string[];
  timelineBounds: GisTimelineBounds;
  timelineBuckets: GisTimelineBucket[];
  totals: GisStateSummaryNode;
  districts: GisDistrictMetricNode[];
  joinDiagnostics?: {
    matchedDistricts: number;
    unmatchedSheetDistricts: number;
    geoDistrictCount: number;
  };
  lastSyncedAt: string | null;
}

interface SummaryResponse {
  ok: true;
  year: number;
  month: string | null;
  from: string | null;
  to: string | null;
  includeOutliers: boolean;
  availableMonths: string[];
  timelineBounds: GisTimelineBounds;
  timelineBuckets: GisTimelineBucket[];
  role: "PM" | "SPM" | "ME" | null;
  scope: "ALL" | string[];
  lastSyncedAt: string | null;
  nodes: GisStateSummaryNode[];
  districtHotspots: GisDistrictHotspot[];
}

interface CityEntry {
  city: string;
  state: string;
  latitude?: number | string;
  longitude?: number | string;
  lat?: number | string;
  lng?: number | string;
}

interface HoverTooltipState {
  x: number;
  y: number;
  kind: "state" | "district" | "hotspot";
  stateCode: string;
  stateName: string;
  name: string;
  hasData: boolean;
  screened: number;
  suspected: number;
  suspectedPct: number;
  referred: number;
  tbDiagnosed: number;
  hivPositive: number;
  diagnosedTotal: number;
  tbTreatment: number;
  artInitiated: number;
  pendingFollowUp: number;
  tbLinkagePct: number;
  artLinkagePct: number;
  facilityCount: number;
}

interface BakedDatasets {
  statesPoly: FeatureCollection;
  statesBars: FeatureCollection<Polygon>;
  statesLabels: FeatureCollection<Point>;
  districtsPoly: FeatureCollection;
  districtsBars: FeatureCollection<Polygon>;
  districtsPoints: FeatureCollection<Point>;
  stateMax: Record<GisMetricId, number>;
  districtMax: Record<GisMetricId, number>;
  districtMin: Record<GisMetricId, number>;
}

const EMPTY_FC: FeatureCollection = { type: "FeatureCollection", features: [] };

const WEIGHT_PROP_MAP: Record<GisMetricId, string> = {
  screened: "w_screened",
  suspected: "w_suspected",
  diagnosedTotal: "w_diagnosed",
  pendingFollowUp: "w_pending",
  tbLinkagePct: "w_tbLinkPct",
  artLinkagePct: "w_artLinkPct",
};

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

function buildMetricFillExpr(
  metricCfg: GisMetricConfig,
  maxVal: number,
  neutralFill: string
): ExpressionSpecification {
  const safeMax = metricCfg.isPercent ? 100 : Math.max(1, maxVal);
  const [c0, c1, c2, c3, c4] = metricCfg.ramp;
  return [
    "case",
    ["!", ["boolean", ["get", "hasData"], false]],
    neutralFill,
    [
      "step",
      ["/", ["to-number", ["get", metricCfg.valueProp], 0], safeMax],
      c0,
      0.2, c1,
      0.4, c2,
      0.6, c3,
      0.8, c4,
    ],
  ];
}

function buildMetricHeightExpr(
  metricCfg: GisMetricConfig,
  maxVal: number,
  maxHeightM: number,
  minHeightM: number
): ExpressionSpecification {
  const safeMax = metricCfg.isPercent ? 100 : Math.max(1, maxVal);
  return [
    "case",
    ["<=", ["to-number", ["get", metricCfg.valueProp], 0], 0],
    0,
    [
      "+",
      minHeightM,
      [
        "*",
        ["min", 1, ["/", ["to-number", ["get", metricCfg.valueProp], 0], safeMax]],
        maxHeightM - minHeightM,
      ],
    ],
  ];
}

function buildZeroSafeMax(): Record<GisMetricId, number> {
  return {
    screened: 1,
    suspected: 1,
    diagnosedTotal: 1,
    pendingFollowUp: 1,
    tbLinkagePct: 100,
    artLinkagePct: 100,
  };
}

function buildZeroMin(): Record<GisMetricId, number> {
  return {
    screened: 0,
    suspected: 0,
    diagnosedTotal: 0,
    pendingFollowUp: 0,
    tbLinkagePct: 0,
    artLinkagePct: 0,
  };
}

function isMapAlive(map: MapLibreMap | null): map is MapLibreMap {
  if (!map) return false;
  const raw = map as unknown as { _removed?: boolean };
  if (raw._removed) return false;
  try {
    return Boolean(map.getStyle()?.layers);
  } catch {
    return false;
  }
}

export interface GisAtlasCanvasProps {
  backHref: string;
  onScopeChange?: (scopeLabel: string) => void;
}

export default function GisAtlasCanvas({
  backHref,
  onScopeChange,
}: GisAtlasCanvasProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const summaryCacheRef = useRef<Map<string, SummaryResponse>>(new Map());
  const drillCacheRef = useRef<Map<string, StateDrilldownPayload>>(new Map());
  const summaryAbortRef = useRef<AbortController | null>(null);
  const drillAbortRef = useRef<AbortController | null>(null);
  const programMonthsRef = useRef<string[]>([]);
  const playbackCancelRef = useRef<number>(0);
  const playbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const styleSwitchSeqRef = useRef<number>(0);
  const hoverRafRef = useRef<number | null>(null);
  const hoveredFeatureRef = useRef<{ source: string; id: string | number } | null>(null);
  const lastNonSatelliteRef = useRef<TerrainModeId>("topo3d");
  const layersDrawerRef = useRef<HTMLDivElement>(null);
  const bakedDatasetsRef = useRef<BakedDatasets | null>(null);

  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [bakedVersion, setBakedVersion] = useState<number>(0);
  const [programMonths, setProgramMonths] = useState<string[]>([]);
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");
  const [includeOutliers, setIncludeOutliers] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [terrainMode, setTerrainMode] = useState<TerrainModeId>("topo3d");
  const [demSourceStatus, setDemSourceStatus] = useState<"mapterhorn" | "aws" | "offline">(
    "mapterhorn"
  );
  const [exaggeration, setExaggeration] = useState<number>(1.4);
  const [projection, setProjection] = useState<"globe" | "mercator">("globe");
  const [showContours, setShowContours] = useState<boolean>(true);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [vizMode, setVizMode] = useState<GisRenderMode>("choropleth");
  const [activeMetric, setActiveMetric] = useState<GisMetricId>("screened");
  const [styleEpoch, setStyleEpoch] = useState<number>(0);
  const [isDistrictZoom, setIsDistrictZoom] = useState<boolean>(false);
  const [webglLost, setWebglLost] = useState<boolean>(false);

  const [selectedStateCode, setSelectedStateCode] = useState<string | null>(null);
  const [selectedDistrictKey, setSelectedDistrictKey] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [drilldown, setDrilldown] = useState<StateDrilldownPayload | null>(null);
  const [drilldownLoading, setDrilldownLoading] = useState<boolean>(false);

  const [controlsOpen, setControlsOpen] = useState<boolean>(false);
  const [timelineOpen, setTimelineOpen] = useState<boolean>(false);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playMode, setPlayMode] = useState<"month" | "cumulative">("month");
  const [playIdx, setPlayIdx] = useState<number>(0);
  const [tooltip, setTooltip] = useState<HoverTooltipState | null>(null);

  const metricCfg = useMemo(() => getGisMetricConfig(activeMetric), [activeMetric]);
  const isPm = summary?.role === "PM" || summary?.scope === "ALL";
  const nodes = useMemo(() => summary?.nodes || [], [summary]);
  const hotspots = useMemo(() => summary?.districtHotspots || [], [summary]);
  const timelineBuckets = useMemo(() => summary?.timelineBuckets || [], [summary]);
  const timelineBounds = useMemo<GisTimelineBounds>(
    () => summary?.timelineBounds || { minDate: null, maxDate: null, outlierCount: 0 },
    [summary]
  );

  // Single live ref updated synchronously every render so MapLibre callbacks never read stale closures
  const liveStateRef = useRef({
    activeMetric,
    vizMode,
    terrainMode,
    demSourceStatus,
    exaggeration,
    projection,
    showContours,
    showLabels,
    isPm,
    selectedStateCode,
    fromDate,
    toDate,
    includeOutliers,
    nodes,
    playMode,
  });
  liveStateRef.current = {
    activeMetric,
    vizMode,
    terrainMode,
    demSourceStatus,
    exaggeration,
    projection,
    showContours,
    showLabels,
    isPm,
    selectedStateCode,
    fromDate,
    toDate,
    includeOutliers,
    nodes,
    playMode,
  };

  // Close vertical TERRAIN & LAYERS drawer on Escape or outside click
  useEffect(() => {
    if (!controlsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setControlsOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      if (layersDrawerRef.current && !layersDrawerRef.current.contains(e.target as Node)) {
        setControlsOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [controlsOpen]);

  // Cached TopoJSON loader (module-level cache — decoded at most once)
  const loadStateGeoJson = useCallback(async (code: string): Promise<FeatureCollection> => {
    const upper = code.toUpperCase();
    const cached = MODULE_GEO_CACHE.get(upper);
    if (cached) return cached;
    const cfg = getGisStateConfig(upper);
    if (!cfg) return EMPTY_FC;
    try {
      const res = await fetch(cfg.geojsonFile);
      if (!res.ok) return EMPTY_FC;
      const raw = await res.json();
      const fc = decodeTopoToGeoJson(raw);
      MODULE_GEO_CACHE.set(upper, fc);
      return fc;
    } catch {
      return EMPTY_FC;
    }
  }, []);

  const ensureContextGeoJson = useCallback(async () => {
    if (!MODULE_LADAKH_GEO) {
      try {
        const res = await fetch(NEUTRAL_CONTEXT_GEOJSON.ladakh);
        if (res.ok) MODULE_LADAKH_GEO = decodeTopoToGeoJson(await res.json());
      } catch {
        MODULE_LADAKH_GEO = null;
      }
    }
    if (!MODULE_CITIES_GEO) {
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
            MODULE_CITIES_GEO = { type: "FeatureCollection", features: feats };
          }
        }
      } catch {
        MODULE_CITIES_GEO = null;
      }
    }
  }, []);

  /**
   * Pre-builds ALL 5 static GPU GeoJSON sources ONCE per summary change.
   * ZERO rebuilds happen during zoom, pan, hover, metric switching, or render-mode switching!
   */
  useEffect(() => {
    if (!summary) return;
    let cancelled = false;

    const buildAll = async () => {
      await ensureContextGeoJson();
      const statesPoly: Array<Feature<Geometry>> = [];
      const statesBars: Array<Feature<Polygon>> = [];
      const statesLabels: Array<Feature<Point>> = [];
      const districtsPoly: Array<Feature<Geometry>> = [];
      const districtsBars: Array<Feature<Polygon>> = [];
      const districtsPoints: Array<Feature<Point>> = [];

      const stateMax = buildZeroSafeMax();
      const districtMax = buildZeroSafeMax();
      const districtMin = buildZeroMin();
      const distVals: Record<GisMetricId, number[]> = {
        screened: [],
        suspected: [],
        diagnosedTotal: [],
        pendingFollowUp: [],
        tbLinkagePct: [],
        artLinkagePct: [],
      };

      // Update state maxes
      for (const n of nodes) {
        if (n.screened > stateMax.screened) stateMax.screened = n.screened;
        if (n.suspected > stateMax.suspected) stateMax.suspected = n.suspected;
        if (n.diagnosedTotal > stateMax.diagnosedTotal) stateMax.diagnosedTotal = n.diagnosedTotal;
        if (n.pendingFollowUp > stateMax.pendingFollowUp) stateMax.pendingFollowUp = n.pendingFollowUp;
      }

      let stateFeatureId = 1;
      let distFeatureId = 10000;

      for (const node of nodes) {
        const fc = await loadStateGeoJson(node.code);
        if (cancelled) return;

        const bakedState = buildBakedMetricProperties(node);
        const stateProps = {
          kind: "state",
          stateCode: node.code,
          stateName: node.name,
          name: node.name,
          districtKey: "",
          hasData: node.screened > 0,
          screened: node.screened,
          suspected: node.suspected,
          suspectedPct: node.suspectedPct,
          referred: node.referred,
          tbDiagnosed: node.tbDiagnosed,
          hivPositive: node.hivPositive,
          diagnosedTotal: node.diagnosedTotal,
          tbTreatment: node.tbTreatment,
          artInitiated: node.artInitiated,
          tbLinkagePct: node.tbLinkagePct,
          artLinkagePct: node.artLinkagePct,
          pendingFollowUp: node.pendingFollowUp,
          facilityCount: node.facilityCount,
          ...bakedState,
        };

        for (const f of fc.features) {
          statesPoly.push({
            type: "Feature",
            id: stateFeatureId++,
            geometry: f.geometry as Polygon | MultiPolygon,
            properties: stateProps,
          });
        }

        statesBars.push({
          type: "Feature",
          id: stateFeatureId++,
          geometry: buildCylinderPolygon(node.center[0], node.center[1], 0.36),
          properties: stateProps,
        });

        statesLabels.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: node.center },
          properties: {
            stateCode: node.code,
            ...bakedState,
          },
        });

        // Build district features immediately from summary.districtHotspots (all 6 metrics preserved!)
        const distNodes = hotspotsToDistrictMetricNodes(hotspots, node.code);
        const hydrated = buildBakedDistrictFeaturesForState({
          fc,
          stateCode: node.code,
          stateName: node.name,
          districts: distNodes,
          idOffset: distFeatureId,
        });
        distFeatureId += hydrated.features.length + 1;

        for (const hf of hydrated.features) {
          districtsPoly.push(hf);
          const p = hf.properties || {};
          const hasData = Boolean(p.hasData);
          if (hasData) {
            distVals.screened.push(Number(p.v_screened || 0));
            distVals.suspected.push(Number(p.v_suspected || 0));
            distVals.diagnosedTotal.push(Number(p.v_diagnosed || 0));
            distVals.pendingFollowUp.push(Number(p.v_pending || 0));
            distVals.tbLinkagePct.push(Number(p.v_tbLinkPct || 0));
            distVals.artLinkagePct.push(Number(p.v_artLinkPct || 0));
          }
          const centroid = computePolygonCentroid(hf.geometry);
          if (centroid) {
            if (hasData) {
              districtsBars.push({
                type: "Feature",
                id: distFeatureId++,
                geometry: buildCylinderPolygon(centroid[0], centroid[1], 0.14),
                properties: p,
              });
            }
            districtsPoints.push({
              type: "Feature",
              id: distFeatureId++,
              geometry: { type: "Point", coordinates: centroid },
              properties: { ...p },
            });
          }
        }
      }

      // Compute district min/max & log-normalized p95 weights for ALL 6 metrics
      for (const m of GIS_METRICS) {
        const arr = distVals[m.id];
        if (!m.isPercent && arr.length > 0) {
          districtMax[m.id] = Math.max(1, ...arr);
          districtMin[m.id] = Math.min(...arr);
        }
      }

      const p95Map: Record<GisMetricId, number> = {
        screened: computeP95(distVals.screened),
        suspected: computeP95(distVals.suspected),
        diagnosedTotal: computeP95(distVals.diagnosedTotal),
        pendingFollowUp: computeP95(distVals.pendingFollowUp),
        tbLinkagePct: 100,
        artLinkagePct: 100,
      };

      for (const pt of districtsPoints) {
        const p = pt.properties || {};
        if (!p.hasData) {
          p.w_screened = 0;
          p.w_suspected = 0;
          p.w_diagnosed = 0;
          p.w_pending = 0;
          p.w_tbLinkPct = 0;
          p.w_artLinkPct = 0;
          continue;
        }
        p.w_screened = computeLogNormalizedWeight(Number(p.v_screened || 0), p95Map.screened, false);
        p.w_suspected = computeLogNormalizedWeight(Number(p.v_suspected || 0), p95Map.suspected, false);
        p.w_diagnosed = computeLogNormalizedWeight(Number(p.v_diagnosed || 0), p95Map.diagnosedTotal, false);
        p.w_pending = computeLogNormalizedWeight(Number(p.v_pending || 0), p95Map.pendingFollowUp, false);
        p.w_tbLinkPct = computeLogNormalizedWeight(Number(p.v_tbLinkPct || 0), 100, true);
        p.w_artLinkPct = computeLogNormalizedWeight(Number(p.v_artLinkPct || 0), 100, true);
      }

      if (cancelled) return;
      bakedDatasetsRef.current = {
        statesPoly: { type: "FeatureCollection", features: statesPoly },
        statesBars: { type: "FeatureCollection", features: statesBars },
        statesLabels: { type: "FeatureCollection", features: statesLabels },
        districtsPoly: { type: "FeatureCollection", features: districtsPoly },
        districtsBars: { type: "FeatureCollection", features: districtsBars },
        districtsPoints: { type: "FeatureCollection", features: districtsPoints },
        stateMax,
        districtMax,
        districtMin,
      };
      setBakedVersion((v) => v + 1);
    };

    void buildAll();
    return () => {
      cancelled = true;
    };
  }, [ensureContextGeoJson, hotspots, loadStateGeoJson, nodes, summary]);

  /**
   * Ensures all HHXR static GPU sources & layers exist on the current MapLibre style.
   * Safe to invoke repeatedly after `setStyle()` — idempotent and zero `isStyleLoaded()` bailout.
   */
  const ensureHhxrSourcesAndLayers = useCallback((map: MapLibreMap) => {
    if (!isMapAlive(map)) return;
    const s = liveStateRef.current;
    const cfg = getTerrainMode(s.terrainMode);
    const baked = bakedDatasetsRef.current;

    // 1. Sky, projection, lighting
    try {
      map.setProjection({ type: s.projection });
      map.setSky(cfg.sky);
      map.setLight({
        anchor: "viewport",
        color: cfg.dark ? "#CBD5E1" : "#FFFBEB",
        intensity: cfg.dark ? 0.35 : 0.5,
      });
    } catch {
      // safe fallback
    }

    // 2. DEM Terrain & Contours
    if (cfg.external && s.terrainMode !== "offline") {
      if (!map.getSource("hhxr-dem")) {
        const demSpec: RasterDEMSourceSpecification =
          s.demSourceStatus === "aws"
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
        map.setTerrain(s.exaggeration > 0 ? { source: "hhxr-dem", exaggeration: s.exaggeration } : null);
      } catch {
        // ignore
      }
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
          // ignore
        }
      }
      if (s.showContours) {
        const dem = ensureContourDemSource();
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

    // 3. Neutral Ladakh context (zero data)
    if (MODULE_LADAKH_GEO && !map.getSource("hhxr-ladakh-context")) {
      map.addSource("hhxr-ladakh-context", { type: "geojson", data: MODULE_LADAKH_GEO });
      map.addLayer({
        id: "hhxr-ladakh-fill",
        type: "fill",
        source: "hhxr-ladakh-context",
        paint: {
          "fill-color": cfg.dark ? "#1E293B" : "#CBD5E1",
          "fill-opacity": s.terrainMode === "offline" ? 0.55 : 0.14,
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

    // 4. Static separated GPU sources (created once per style)
    const ensureSrc = (id: string, data: FeatureCollection) => {
      if (!map.getSource(id)) {
        map.addSource(id, { type: "geojson", data });
      }
    };
    ensureSrc("hhxr-states-poly", baked?.statesPoly || EMPTY_FC);
    ensureSrc("hhxr-states-bars", baked?.statesBars || EMPTY_FC);
    ensureSrc("hhxr-states-labels", baked?.statesLabels || EMPTY_FC);
    ensureSrc("hhxr-districts-poly", baked?.districtsPoly || EMPTY_FC);
    ensureSrc("hhxr-districts-bars", baked?.districtsBars || EMPTY_FC);
    ensureSrc("hhxr-districts-points", baked?.districtsPoints || EMPTY_FC);

    const neutralFill = cfg.dark ? "#1E293B" : "#E2E8F0";
    const mCfg = getGisMetricConfig(s.activeMetric);
    const sMax = baked?.stateMax[s.activeMetric] || 1;
    const dMax = baked?.districtMax[s.activeMetric] || 1;

    // National layers (strict maxzoom: 6.0)
    if (!map.getLayer("hhxr-state-fill")) {
      map.addLayer({
        id: "hhxr-state-fill",
        type: "fill",
        source: "hhxr-states-poly",
        maxzoom: NATIONAL_MAX_ZOOM,
        paint: {
          "fill-color": buildMetricFillExpr(mCfg, sMax, neutralFill),
          "fill-opacity": 0.72,
        },
      });
    }
    if (!map.getLayer("hhxr-state-outline")) {
      map.addLayer({
        id: "hhxr-state-outline",
        type: "line",
        source: "hhxr-states-poly",
        maxzoom: NATIONAL_MAX_ZOOM,
        paint: {
          "line-color": cfg.borderColor,
          "line-width": 1.05,
          "line-opacity": cfg.dark ? 0.75 : 0.6,
        },
      });
    }
    if (!map.getLayer("hhxr-state-hover")) {
      map.addLayer({
        id: "hhxr-state-hover",
        type: "line",
        source: "hhxr-states-poly",
        maxzoom: NATIONAL_MAX_ZOOM,
        paint: {
          "line-color": cfg.dark ? "#FDE047" : "#0F172A",
          "line-width": ["case", ["boolean", ["feature-state", "hover"], false], 2.8, 0],
          "line-opacity": ["case", ["boolean", ["feature-state", "hover"], false], 1, 0],
        },
      });
    }
    if (!map.getLayer("hhxr-state-bars")) {
      map.addLayer({
        id: "hhxr-state-bars",
        type: "fill-extrusion",
        source: "hhxr-states-bars",
        maxzoom: NATIONAL_MAX_ZOOM,
        paint: {
          "fill-extrusion-color": buildMetricFillExpr(mCfg, sMax, neutralFill),
          "fill-extrusion-height": buildMetricHeightExpr(mCfg, sMax, 195_000, 14_000),
          "fill-extrusion-base": 0,
          "fill-extrusion-opacity": 0.92,
        },
      });
    }

    // District layers (strict minzoom: 6.0 for PM; 0 for single-state SPM/M&E)
    const distMinZ = s.isPm ? DISTRICT_MIN_ZOOM : 0;
    if (!map.getLayer("hhxr-district-fill")) {
      map.addLayer({
        id: "hhxr-district-fill",
        type: "fill",
        source: "hhxr-districts-poly",
        minzoom: distMinZ,
        paint: {
          "fill-color": buildMetricFillExpr(mCfg, dMax, neutralFill),
          "fill-opacity": 0.75,
        },
      });
    }
    if (!map.getLayer("hhxr-district-outline")) {
      map.addLayer({
        id: "hhxr-district-outline",
        type: "line",
        source: "hhxr-districts-poly",
        minzoom: distMinZ,
        paint: {
          "line-color": cfg.borderColor,
          "line-width": 0.9,
          "line-opacity": cfg.dark ? 0.65 : 0.5,
        },
      });
    }
    if (!map.getLayer("hhxr-district-hover")) {
      map.addLayer({
        id: "hhxr-district-hover",
        type: "line",
        source: "hhxr-districts-poly",
        minzoom: distMinZ,
        paint: {
          "line-color": cfg.dark ? "#FDE047" : "#0F172A",
          "line-width": ["case", ["boolean", ["feature-state", "hover"], false], 2.8, 0],
          "line-opacity": ["case", ["boolean", ["feature-state", "hover"], false], 1, 0],
        },
      });
    }
    if (!map.getLayer("hhxr-district-bars")) {
      map.addLayer({
        id: "hhxr-district-bars",
        type: "fill-extrusion",
        source: "hhxr-districts-bars",
        minzoom: distMinZ,
        paint: {
          "fill-extrusion-color": buildMetricFillExpr(mCfg, dMax, neutralFill),
          "fill-extrusion-height": buildMetricHeightExpr(mCfg, dMax, 75_000, 5_000),
          "fill-extrusion-base": 0,
          "fill-extrusion-opacity": 0.92,
        },
      });
    }

    // Thermal Heatmap & Proportional District Hotspot Circles
    const heatmapColorExpr: ExpressionSpecification = [
      "interpolate",
      ["linear"],
      ["heatmap-density"],
      ...THERMAL_HEATMAP_RAMP.flatMap(([stop, color]) => [stop, color]),
    ];
    if (!map.getLayer("hhxr-heatmap")) {
      map.addLayer({
        id: "hhxr-heatmap",
        type: "heatmap",
        source: "hhxr-districts-points",
        paint: {
          "heatmap-weight": ["to-number", ["get", WEIGHT_PROP_MAP[s.activeMetric]], 0],
          "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 4, 1.15, 6.5, 1.5, 9, 1.1],
          "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 4, 24, 6, 36, 8, 50, 10, 62],
          "heatmap-opacity": ["interpolate", ["linear"], ["zoom"], 4, 0.92, 6.2, 0.85, 7.6, 0.14, 9, 0.06],
          "heatmap-color": heatmapColorExpr,
        },
      });
    }
    if (!map.getLayer("hhxr-hotspot-circles")) {
      map.addLayer({
        id: "hhxr-hotspot-circles",
        type: "circle",
        source: "hhxr-districts-points",
        minzoom: distMinZ,
        filter: ["boolean", ["get", "hasData"], false],
        paint: {
          "circle-radius": ["+", 4.5, ["*", ["to-number", ["get", WEIGHT_PROP_MAP[s.activeMetric]], 0], 12]],
          "circle-color": [
            "interpolate",
            ["linear"],
            ["to-number", ["get", WEIGHT_PROP_MAP[s.activeMetric]], 0],
            0, "#2d1059",
            0.35, "#a82268",
            0.65, "#ea5a36",
            0.85, "#f9b928",
            1.0, "#fff7b2",
          ],
          "circle-stroke-color": "#FFFFFF",
          "circle-stroke-width": 1.25,
          "circle-opacity": ["interpolate", ["linear"], ["zoom"], 6.0, 0, 6.2, 0, 7.2, 0.92],
          "circle-stroke-opacity": ["interpolate", ["linear"], ["zoom"], 6.0, 0, 6.2, 0, 7.2, 0.92],
        },
      });
    }

    // Labels (separated cleanly by maxzoom / minzoom!)
    if (!map.getLayer("hhxr-state-labels")) {
      map.addLayer({
        id: "hhxr-state-labels",
        type: "symbol",
        source: "hhxr-states-labels",
        maxzoom: NATIONAL_MAX_ZOOM,
        layout: {
          "text-field": ["concat", ["get", "stateCode"], " · ", ["get", mCfg.labelProp]],
          "text-size": 11.5,
          "text-font": ["Open Sans Bold", "Arial Unicode MS Bold"],
          "text-allow-overlap": true,
        },
        paint: {
          "text-color": cfg.stateLabelColor,
          "text-halo-color": cfg.stateLabelHalo,
          "text-halo-width": 1.9,
        },
      });
    }
    if (!map.getLayer("hhxr-district-labels")) {
      map.addLayer({
        id: "hhxr-district-labels",
        type: "symbol",
        source: "hhxr-districts-points",
        minzoom: distMinZ,
        layout: {
          "text-field": [
            "case",
            ["boolean", ["get", "hasData"], false],
            ["concat", ["get", "name"], "\n", ["get", mCfg.labelProp]],
            ["get", "name"],
          ],
          "text-size": 10.5,
          "text-font": ["Open Sans Bold", "Arial Unicode MS Bold"],
          "text-allow-overlap": false,
          "text-optional": true,
        },
        paint: {
          "text-color": cfg.stateLabelColor,
          "text-halo-color": cfg.stateLabelHalo,
          "text-halo-width": 1.6,
          "text-opacity": ["case", ["boolean", ["get", "hasData"], false], 0.96, 0.55],
        },
      });
    }

    // Optional city dots in satellite/offline/hypsometric modes
    if (
      MODULE_CITIES_GEO &&
      (s.terrainMode === "satellite3d" || s.terrainMode === "offline" || s.terrainMode === "hypsometric")
    ) {
      ensureSrc("hhxr-cities", MODULE_CITIES_GEO);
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
  }, []);

  /**
   * INSTANT 0ms SYNCHRONOUS SWITCHER — ZERO `setData()` calls, ZERO `isStyleLoaded()` bailouts!
   * Updates mutually exclusive layer visibility + GPU paint/layout expressions + triggerRepaint().
   */
  const applyModeAndMetricToMap = useCallback((map: MapLibreMap | null) => {
    if (!isMapAlive(map)) return;
    ensureHhxrSourcesAndLayers(map);

    const s = liveStateRef.current;
    const cfg = getTerrainMode(s.terrainMode);
    const mCfg = getGisMetricConfig(s.activeMetric);
    const weightProp = WEIGHT_PROP_MAP[s.activeMetric];
    const neutralFill = cfg.dark ? "#1E293B" : "#E2E8F0";
    const baked = bakedDatasetsRef.current;
    const sMax = baked?.stateMax[s.activeMetric] || 1;
    const dMax = baked?.districtMax[s.activeMetric] || 1;

    // 1. Update mutually exclusive visibility across ALL National & District layers in one pass
    const vis = resolveLayerVisibilityMap(s.vizMode, { showLabels: s.showLabels, isPm: s.isPm });
    for (const [layerId, v] of Object.entries(vis)) {
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(layerId, "visibility", v);
      }
    }

    // Ensure zoom thresholds reflect role (PM: 6.0 cutover; SPM/M&E: districts always visible)
    const distMinZ = s.isPm ? DISTRICT_MIN_ZOOM : 0;
    for (const lid of [
      "hhxr-district-fill",
      "hhxr-district-outline",
      "hhxr-district-hover",
      "hhxr-district-bars",
      "hhxr-district-labels",
      "hhxr-hotspot-circles",
    ]) {
      if (map.getLayer(lid)) {
        try {
          map.setLayerZoomRange(lid, distMinZ, 24);
        } catch {
          // ignore
        }
      }
    }

    // 2. Update GPU paint & label expressions (NO setData!)
    const stateFillExpr = buildMetricFillExpr(mCfg, sMax, neutralFill);
    const distFillExpr = buildMetricFillExpr(mCfg, dMax, neutralFill);

    if (map.getLayer("hhxr-state-fill")) {
      map.setPaintProperty("hhxr-state-fill", "fill-color", stateFillExpr);
    }
    if (map.getLayer("hhxr-district-fill")) {
      map.setPaintProperty("hhxr-district-fill", "fill-color", distFillExpr);
    }
    if (map.getLayer("hhxr-state-bars")) {
      map.setPaintProperty("hhxr-state-bars", "fill-extrusion-color", stateFillExpr);
      map.setPaintProperty(
        "hhxr-state-bars",
        "fill-extrusion-height",
        buildMetricHeightExpr(mCfg, sMax, 195_000, 14_000)
      );
    }
    if (map.getLayer("hhxr-district-bars")) {
      map.setPaintProperty("hhxr-district-bars", "fill-extrusion-color", distFillExpr);
      map.setPaintProperty(
        "hhxr-district-bars",
        "fill-extrusion-height",
        buildMetricHeightExpr(mCfg, dMax, 75_000, 5_000)
      );
    }

    // Outline styling (subtle hairlines in heatmap mode)
    const borderCol =
      s.vizMode === "heatmap"
        ? cfg.dark
          ? "rgba(255,255,255,0.28)"
          : "rgba(15,23,42,0.26)"
        : cfg.borderColor;
    const borderW = s.vizMode === "heatmap" ? 0.75 : 1.0;
    for (const lid of ["hhxr-state-outline", "hhxr-district-outline"]) {
      if (map.getLayer(lid)) {
        map.setPaintProperty(lid, "line-color", borderCol);
        map.setPaintProperty(lid, "line-width", lid === "hhxr-district-outline" ? borderW * 0.85 : borderW);
      }
    }

    // Heatmap weights & hotspot circle expressions
    if (map.getLayer("hhxr-heatmap")) {
      map.setPaintProperty("hhxr-heatmap", "heatmap-weight", ["to-number", ["get", weightProp], 0]);
    }
    if (map.getLayer("hhxr-hotspot-circles")) {
      map.setPaintProperty("hhxr-hotspot-circles", "circle-radius", [
        "+",
        4.5,
        ["*", ["to-number", ["get", weightProp], 0], 12],
      ]);
      map.setPaintProperty("hhxr-hotspot-circles", "circle-color", [
        "interpolate",
        ["linear"],
        ["to-number", ["get", weightProp], 0],
        0, "#2d1059",
        0.35, "#a82268",
        0.65, "#ea5a36",
        0.85, "#f9b928",
        1.0, "#fff7b2",
      ]);
    }

    // Labels (dual count + % baked straight onto every feature!)
    if (map.getLayer("hhxr-state-labels")) {
      map.setLayoutProperty("hhxr-state-labels", "text-field", [
        "concat",
        ["get", "stateCode"],
        " · ",
        ["get", mCfg.labelProp],
      ]);
      map.setPaintProperty("hhxr-state-labels", "text-color", cfg.stateLabelColor);
      map.setPaintProperty("hhxr-state-labels", "text-halo-color", cfg.stateLabelHalo);
    }
    if (map.getLayer("hhxr-district-labels")) {
      map.setLayoutProperty("hhxr-district-labels", "text-field", [
        "case",
        ["boolean", ["get", "hasData"], false],
        ["concat", ["get", "name"], "\n", ["get", mCfg.labelProp]],
        ["get", "name"],
      ]);
      map.setPaintProperty("hhxr-district-labels", "text-color", cfg.stateLabelColor);
      map.setPaintProperty("hhxr-district-labels", "text-halo-color", cfg.stateLabelHalo);
    }

    map.triggerRepaint();
  }, [ensureHhxrSourcesAndLayers]);

  // Push baked datasets into GPU sources ONLY when `bakedVersion` (i.e. summary date range) or `styleEpoch` changes
  useEffect(() => {
    const map = mapRef.current;
    const baked = bakedDatasetsRef.current;
    if (!isMapAlive(map) || !baked) return;

    ensureHhxrSourcesAndLayers(map);
    const setDataIf = (id: string, data: FeatureCollection) => {
      const src = map.getSource(id) as GeoJSONSource | undefined;
      if (src) src.setData(data);
    };
    setDataIf("hhxr-states-poly", baked.statesPoly);
    setDataIf("hhxr-states-bars", baked.statesBars);
    setDataIf("hhxr-states-labels", baked.statesLabels);
    setDataIf("hhxr-districts-poly", baked.districtsPoly);
    setDataIf("hhxr-districts-bars", baked.districtsBars);
    setDataIf("hhxr-districts-points", baked.districtsPoints);

    applyModeAndMetricToMap(map);
  }, [applyModeAndMetricToMap, bakedVersion, ensureHhxrSourcesAndLayers, styleEpoch]);

  // Synchronous < 2ms paint/layout switch whenever metric, mode, labels, contours, or role change
  useEffect(() => {
    const map = mapRef.current;
    if (!isMapAlive(map)) return;
    applyModeAndMetricToMap(map);
  }, [activeMetric, applyModeAndMetricToMap, isPm, showContours, showLabels, vizMode]);

  // Smooth auto-pitch when switching to 3D BARS from a flat camera
  useEffect(() => {
    const map = mapRef.current;
    if (!isMapAlive(map)) return;
    if (vizMode === "pillars" && map.getPitch() < 20) {
      map.easeTo({ pitch: 48, duration: 450 });
    }
  }, [vizMode]);

  // Live terrain exaggeration & projection updates (without resetting style)
  useEffect(() => {
    const map = mapRef.current;
    if (!isMapAlive(map)) return;
    try {
      map.setProjection({ type: projection });
      if (terrainMode !== "offline" && map.getSource("hhxr-dem")) {
        map.setTerrain(exaggeration > 0 ? { source: "hhxr-dem", exaggeration } : null);
      }
      map.triggerRepaint();
    } catch {
      // ignore
    }
  }, [exaggeration, projection, terrainMode]);

  // Timeline & Data Fetching
  const activeTimelineLabel = useMemo(
    () =>
      formatTimelineDockLabel({
        from: fromDate,
        to: toDate,
        isPlaying,
        playIndex: playIdx,
        totalMonths: programMonths.length,
      }),
    [fromDate, isPlaying, playIdx, programMonths.length, toDate]
  );

  const stopPlayback = useCallback(() => {
    playbackCancelRef.current += 1;
    if (playbackTimerRef.current) {
      clearTimeout(playbackTimerRef.current);
      playbackTimerRef.current = null;
    }
    setIsPlaying(false);
  }, []);

  const buildRangeQs = useCallback((f: string, t: string, incOut: boolean) => {
    const params = new URLSearchParams();
    if (f) params.set("from", f);
    if (t) params.set("to", t);
    if (incOut) params.set("includeOutliers", "true");
    const s = params.toString();
    return s ? `?${s}` : "";
  }, []);

  const fetchSummary = useCallback(
    async (f: string, t: string, incOut: boolean): Promise<SummaryResponse | null> => {
      const cacheKey = `${f}|${t}|${incOut ? "1" : "0"}`;
      const cached = summaryCacheRef.current.get(cacheKey);
      if (cached) {
        setSummary(cached);
        if (cached.availableMonths.length > 0 && ((!f && !t) || cached.availableMonths.length > programMonthsRef.current.length)) {
          programMonthsRef.current = cached.availableMonths;
          setProgramMonths(cached.availableMonths);
        }
        setLoading(false);
        setErrorMsg(null);
        return cached;
      }

      if (summaryAbortRef.current) summaryAbortRef.current.abort();
      const ctrl = new AbortController();
      summaryAbortRef.current = ctrl;

      setErrorMsg(null);
      try {
        const res = await fetch(`/api/v1/map/summary${buildRangeQs(f, t, incOut)}`, {
          cache: "no-store",
          signal: ctrl.signal,
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error || `Failed to load map data (${res.status})`);
        }
        const data = (await res.json()) as SummaryResponse;
        summaryCacheRef.current.set(cacheKey, data);
        setSummary(data);
        if (
          data.availableMonths.length > 0 &&
          ((!f && !t) || data.availableMonths.length >= programMonthsRef.current.length)
        ) {
          programMonthsRef.current = data.availableMonths;
          setProgramMonths(data.availableMonths);
        }
        if (onScopeChange) {
          onScopeChange(
            data.scope === "ALL"
              ? "All 8 States"
              : data.nodes.map((n) => n.name).join(", ") || "Assigned Scope"
          );
        }
        return data;
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return null;
        setErrorMsg(err instanceof Error ? err.message : "Failed to load map data");
        return null;
      } finally {
        setLoading(false);
      }
    },
    [buildRangeQs, onScopeChange]
  );

  useEffect(() => {
    summaryCacheRef.current.clear();
    drillCacheRef.current.clear();
    stopPlayback();
  }, [includeOutliers, stopPlayback]);

  useEffect(() => {
    if (isPlaying) return;
    void fetchSummary(fromDate, toDate, includeOutliers);
  }, [fetchSummary, fromDate, includeOutliers, isPlaying, toDate]);

  // Lazy single-state detail fetch (ONLY invoked when user clicks a state/district to open the drawer)
  const fetchStateDetail = useCallback(
    async (code: string, f: string, t: string, incOut: boolean) => {
      const upper = code.toUpperCase();
      if (!liveStateRef.current.isPm && !liveStateRef.current.nodes.some((n) => n.code === upper)) {
        return;
      }
      const cacheKey = `${upper}|${f}|${t}|${incOut ? "1" : "0"}`;
      const cached = drillCacheRef.current.get(cacheKey);
      if (cached) {
        setDrilldown(cached);
        setDrilldownLoading(false);
        return;
      }
      if (drillAbortRef.current) drillAbortRef.current.abort();
      const ctrl = new AbortController();
      drillAbortRef.current = ctrl;
      setDrilldownLoading(true);
      try {
        const res = await fetch(
          `/api/v1/map/state/${encodeURIComponent(upper)}${buildRangeQs(f, t, incOut)}`,
          { cache: "no-store", signal: ctrl.signal }
        );
        if (!res.ok) return;
        const data = (await res.json()) as StateDrilldownPayload;
        drillCacheRef.current.set(cacheKey, data);
        if (liveStateRef.current.selectedStateCode === upper) {
          setDrilldown(data);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
      } finally {
        setDrilldownLoading(false);
      }
    },
    [buildRangeQs]
  );

  // Sequential month-wise playback runner
  const handleTogglePlay = useCallback(() => {
    const months = programMonthsRef.current;
    if (months.length < 2) return;
    if (isPlaying) {
      stopPlayback();
      return;
    }
    const startIdx = getPlaybackStartIndex(playIdx, months.length);
    const token = playbackCancelRef.current + 1;
    playbackCancelRef.current = token;
    setIsPlaying(true);

    const runStep = async (idx: number) => {
      if (playbackCancelRef.current !== token) return;
      const ym = months[idx];
      const startYm = liveStateRef.current.playMode === "cumulative" ? months[0] : ym;
      const { from: nextFrom } = getMonthDateRange(startYm);
      const { to: nextTo } = getMonthDateRange(ym);
      setPlayIdx(idx);
      setFromDate(nextFrom);
      setToDate(nextTo);

      await fetchSummary(nextFrom, nextTo, liveStateRef.current.includeOutliers);
      if (playbackCancelRef.current !== token) return;

      const { nextIdx, done } = getNextPlaybackMonthIndex(idx, months.length, false);
      playbackTimerRef.current = setTimeout(() => {
        if (playbackCancelRef.current !== token) return;
        if (done) {
          playbackCancelRef.current += 1;
          setIsPlaying(false);
          return;
        }
        void runStep(nextIdx);
      }, PLAYBACK_STEP_DELAY_MS);
    };

    void runStep(startIdx);
  }, [fetchSummary, isPlaying, playIdx, stopPlayback]);

  // Auto-center single assigned state for SPM/M&E users
  const autoFlownRef = useRef(false);
  useEffect(() => {
    if (!summary || autoFlownRef.current) return;
    if (!isPm && summary.nodes.length === 1) {
      autoFlownRef.current = true;
      const only = summary.nodes[0];
      setIsDistrictZoom(true);
      const map = mapRef.current;
      if (isMapAlive(map)) {
        map.fitBounds(
          [
            [only.bbox[0], only.bbox[1]],
            [only.bbox[2], only.bbox[3]],
          ],
          {
            padding: { top: 68, bottom: 78, left: 48, right: 48 },
            pitch: 42,
            duration: 850,
            maxZoom: Math.max(DISTRICT_MIN_ZOOM + 0.4, only.defaultZoom),
          }
        );
      }
    }
  }, [isPm, summary]);

  const handleTerrainSelect = useCallback((mode: TerrainModeId) => {
    if (mode !== "satellite3d") {
      lastNonSatelliteRef.current = mode;
    }
    setTerrainMode(mode);
  }, []);

  const handleSatelliteQuickToggle = useCallback(() => {
    setTerrainMode((prev) => {
      if (prev === "satellite3d") return lastNonSatelliteRef.current;
      lastNonSatelliteRef.current = prev;
      return "satellite3d";
    });
  }, []);

  // Re-apply base style with monotonic sequence guard (survives rapid mode switches)
  const prevStyleKeyRef = useRef<string>("topo3d:mapterhorn");
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const key = `${terrainMode}:${demSourceStatus}`;
    if (prevStyleKeyRef.current === key) return;
    prevStyleKeyRef.current = key;
    const seq = ++styleSwitchSeqRef.current;
    const cfg = getTerrainMode(terrainMode);
    setExaggeration(cfg.defaultExaggeration);
    setShowContours(cfg.enableContoursDefault);
    map.once("style.load", () => {
      if (styleSwitchSeqRef.current !== seq) return;
      setStyleEpoch((e) => e + 1);
      applyModeAndMetricToMap(map);
    });
    map.setStyle(resolveTerrainBaseStyle(terrainMode));
  }, [applyModeAndMetricToMap, demSourceStatus, terrainMode]);

  // Initialize MapLibre GL JS v6 map ONCE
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
      attributionControl: false,
    });

    // Strictly compact collapsed attribution control (never bleeds behind Command Dock)
    const attribCtrl = new maplibregl.AttributionControl({ compact: true });
    map.addControl(attribCtrl, "bottom-right");
    const collapseAttrib = () => {
      const el = mapContainerRef.current?.querySelector(".maplibregl-ctrl-attrib");
      if (el) el.classList.remove("maplibregl-compact-show");
    };
    setTimeout(collapseAttrib, 0);

    map.on("style.load", () => {
      setStyleEpoch((e) => e + 1);
      collapseAttrib();
    });
    map.on("load", () => {
      setStyleEpoch((e) => e + 1);
      collapseAttrib();
    });

    const canvas = map.getCanvas();
    const onWebglLost = (ev: Event) => {
      ev.preventDefault();
      setWebglLost(true);
    };
    const onWebglRestored = () => {
      setWebglLost(false);
      setStyleEpoch((e) => e + 1);
    };
    canvas.addEventListener("webglcontextlost", onWebglLost, false);
    canvas.addEventListener("webglcontextrestored", onWebglRestored, false);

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

    // Single boolean zoom toggle ONLY when crossing z=6.0 (zero per-frame React thrashing!)
    let prevDistZoom = map.getZoom() >= DISTRICT_MIN_ZOOM;
    map.on("zoom", () => {
      const nowDist = !liveStateRef.current.isPm || map.getZoom() >= DISTRICT_MIN_ZOOM;
      if (nowDist !== prevDistZoom) {
        prevDistZoom = nowDist;
        setIsDistrictZoom(nowDist);
      }
    });
    map.on("zoomstart", () => {
      setTooltip(null);
    });

    const clearHover = () => {
      if (hoveredFeatureRef.current && map.getSource(hoveredFeatureRef.current.source)) {
        try {
          map.setFeatureState(hoveredFeatureRef.current, { hover: false });
        } catch {
          // ignore
        }
      }
      hoveredFeatureRef.current = null;
      setTooltip(null);
      map.getCanvas().style.cursor = "";
    };

    const scheduleHover = (ev: MapLayerMouseEvent, sourceId: string, kind: "state" | "district" | "hotspot") => {
      const feat = ev.features?.[0];
      if (!feat) return;
      map.getCanvas().style.cursor = "pointer";

      const nextId = feat.id;
      if (
        nextId !== undefined &&
        (hoveredFeatureRef.current?.source !== sourceId || hoveredFeatureRef.current?.id !== nextId)
      ) {
        if (hoveredFeatureRef.current && map.getSource(hoveredFeatureRef.current.source)) {
          try {
            map.setFeatureState(hoveredFeatureRef.current, { hover: false });
          } catch {
            // ignore
          }
        }
        if (sourceId === "hhxr-states-poly" || sourceId === "hhxr-districts-poly") {
          try {
            map.setFeatureState({ source: sourceId, id: nextId }, { hover: true });
            hoveredFeatureRef.current = { source: sourceId, id: nextId };
          } catch {
            hoveredFeatureRef.current = null;
          }
        }
      }

      const p = feat.properties || {};
      const nextTip: HoverTooltipState = {
        x: ev.point.x,
        y: ev.point.y,
        kind,
        stateCode: String(p.stateCode || ""),
        stateName: String(p.stateName || getGisStateConfig(String(p.stateCode || ""))?.name || ""),
        name: String(p.name || ""),
        hasData: Boolean(p.hasData),
        screened: Number(p.screened || 0),
        suspected: Number(p.suspected || 0),
        suspectedPct: Number(p.suspectedPct || 0),
        referred: Number(p.referred || 0),
        tbDiagnosed: Number(p.tbDiagnosed || 0),
        hivPositive: Number(p.hivPositive || 0),
        diagnosedTotal: Number(p.diagnosedTotal || 0),
        tbTreatment: Number(p.tbTreatment || 0),
        artInitiated: Number(p.artInitiated || 0),
        pendingFollowUp: Number(p.pendingFollowUp || 0),
        tbLinkagePct: Number(p.tbLinkagePct || 0),
        artLinkagePct: Number(p.artLinkagePct || 0),
        facilityCount: Number(p.facilityCount || 0),
      };

      if (hoverRafRef.current !== null) cancelAnimationFrame(hoverRafRef.current);
      hoverRafRef.current = requestAnimationFrame(() => {
        setTooltip(nextTip);
        hoverRafRef.current = null;
      });
    };

    map.on("mousemove", "hhxr-state-fill", (ev) => scheduleHover(ev, "hhxr-states-poly", "state"));
    map.on("mouseleave", "hhxr-state-fill", clearHover);
    map.on("mousemove", "hhxr-district-fill", (ev) => scheduleHover(ev, "hhxr-districts-poly", "district"));
    map.on("mouseleave", "hhxr-district-fill", clearHover);
    map.on("mousemove", "hhxr-hotspot-circles", (ev) => scheduleHover(ev, "hhxr-districts-points", "hotspot"));
    map.on("mouseleave", "hhxr-hotspot-circles", clearHover);

    // Click opens drawer lazily & fetches facility breakdown in background
    const handleFeatureClick = (ev: MapLayerMouseEvent) => {
      const p = ev.features?.[0]?.properties || {};
      const code = String(p.stateCode || "").toUpperCase();
      if (!code) return;
      const layerId = ev.features?.[0]?.layer?.id;
      const distKey =
        p.kind === "district" || layerId === "hhxr-hotspot-circles"
          ? String(p.districtKey || "")
          : "";
      setSelectedStateCode(code);
      setSelectedDistrictKey(distKey || null);
      setDrawerOpen(true);
      void fetchStateDetail(code, liveStateRef.current.fromDate, liveStateRef.current.toDate, liveStateRef.current.includeOutliers);

      if (!distKey) {
        const cfg = getGisStateConfig(code);
        if (cfg) {
          map.fitBounds(
            [
              [cfg.bbox[0], cfg.bbox[1]],
              [cfg.bbox[2], cfg.bbox[3]],
            ],
            {
              padding: { top: 68, bottom: 78, left: 48, right: 332 },
              pitch: 44,
              duration: 750,
              maxZoom: Math.max(DISTRICT_MIN_ZOOM + 0.4, cfg.defaultZoom),
            }
          );
        }
      }
    };
    map.on("click", "hhxr-state-fill", handleFeatureClick);
    map.on("click", "hhxr-district-fill", handleFeatureClick);
    map.on("click", "hhxr-hotspot-circles", handleFeatureClick);

    mapRef.current = map;
    return () => {
      playbackCancelRef.current += 1;
      if (playbackTimerRef.current) clearTimeout(playbackTimerRef.current);
      if (hoverRafRef.current !== null) cancelAnimationFrame(hoverRafRef.current);
      if (drillAbortRef.current) drillAbortRef.current.abort();
      if (summaryAbortRef.current) summaryAbortRef.current.abort();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleResetToIndia = useCallback(() => {
    const map = mapRef.current;
    setSelectedStateCode(null);
    setSelectedDistrictKey(null);
    setDrawerOpen(false);
    setDrilldown(null);
    if (isMapAlive(map)) {
      map.flyTo({
        center: INDIA_OVERVIEW_CAMERA.center,
        zoom: INDIA_OVERVIEW_CAMERA.zoom,
        pitch: INDIA_OVERVIEW_CAMERA.pitch,
        bearing: INDIA_OVERVIEW_CAMERA.bearing,
        duration: 800,
      });
    }
  }, []);

  const activeNode = useMemo(() => {
    if (!selectedStateCode) return null;
    return nodes.find((n) => n.code === selectedStateCode) || null;
  }, [nodes, selectedStateCode]);

  const activeDistrict = useMemo(() => {
    if (!selectedDistrictKey) return null;
    if (drilldown && drilldown.state.code === selectedStateCode) {
      const found = drilldown.districts.find((d) => d.districtKey === selectedDistrictKey);
      if (found) return found;
    }
    if (selectedStateCode) {
      const opt = hotspotsToDistrictMetricNodes(hotspots, selectedStateCode);
      return opt.find((d) => d.districtKey === selectedDistrictKey) || null;
    }
    return null;
  }, [drilldown, hotspots, selectedDistrictKey, selectedStateCode]);

  const drawerTarget = activeDistrict || activeNode;
  const isHeatmap = vizMode === "heatmap";
  const showDistScale = isDistrictZoom || !isPm;
  const baked = bakedDatasetsRef.current;
  const legendMin = showDistScale ? baked?.districtMin[activeMetric] ?? 0 : 0;
  const legendMax = metricCfg.isPercent
    ? 100
    : showDistScale
    ? baked?.districtMax[activeMetric] ?? 1
    : baked?.stateMax[activeMetric] ?? 1;

  return (
    <div className="fixed inset-0 w-screen h-[100dvh] overflow-hidden bg-[#E2E8F0] [&_.maplibregl-ctrl-bottom-right]:!bottom-[88px] [&_.maplibregl-ctrl-bottom-right]:!right-3 [&_.maplibregl-ctrl-attrib]:!max-w-[210px] [&_.maplibregl-ctrl-attrib]:!text-[9.5px]">
      {/* Full-Bleed MapLibre GL JS v6 Canvas */}
      <div ref={mapContainerRef} className="w-full h-full" />

      {webglLost && (
        <div
          role="alert"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 backdrop-blur-[2px] p-4"
        >
          <div className="max-w-sm border-2 border-[#0F172A] bg-white px-5 py-4 shadow-[4px_4px_0_#0F172A] text-center space-y-2.5">
            <div className="text-[13px] font-extrabold uppercase tracking-[0.04em] text-[#0F172A]">
              Graphics Context Interrupted
            </div>
            <p className="text-[12px] text-[#475569]">
              Your browser reclaimed the 3D map canvas temporarily. Click below to restore the map view.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center border-[1.5px] border-[#0F172A] bg-[#0F172A] px-3.5 py-1.5 text-[11.5px] font-bold text-white cursor-pointer hover:bg-[#1E293B]"
            >
              Restore Map
            </button>
          </div>
        </div>
      )}

      {/* 1. TOP HUD (Always Sticky: Top-Left Dashboard + Single-Row Top-Right 6 Cascade Pills) */}
      <div className="fixed top-3 left-3 right-3 z-30 flex items-center justify-between gap-2 pointer-events-none">
        <Link
          href={backHref}
          data-testid="map-back-dashboard-btn"
          className="pointer-events-auto inline-flex items-center gap-1.5 h-8 px-2.5 bg-white/95 border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[2px_2px_0_#0F172A] text-[11px] font-extrabold text-[#0F172A] hover:bg-[#F1F5F9] transition-colors shrink-0 whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Dashboard</span>
        </Link>

        <div
          role="group"
          aria-label="Cascade metric lens"
          data-testid="map-metric-pills"
          className="pointer-events-auto flex flex-nowrap items-center gap-1 overflow-x-auto max-w-[calc(100vw-150px)] scrollbar-none"
        >
          {GIS_METRICS.map((m) => {
            const active = m.id === activeMetric;
            return (
              <button
                key={m.id}
                type="button"
                data-metric-id={m.id}
                aria-pressed={active}
                onClick={() => setActiveMetric(m.id)}
                className={`h-8 px-2.5 py-1.5 rounded-[2px] border-[1.5px] border-[#0F172A] text-[11px] font-bold tracking-[0.01em] transition-colors cursor-pointer shrink-0 whitespace-nowrap leading-none ${
                  active
                    ? "bg-[#0F172A] text-white shadow-none"
                    : "bg-white/95 text-[#0F172A] shadow-[1.5px_1.5px_0_#0F172A] hover:bg-[#F1F5F9]"
                }`}
              >
                <span
                  className="inline-block w-2 h-2 rounded-[1px] mr-1 align-middle"
                  style={{ backgroundColor: m.accentHex }}
                />
                {m.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. BOTTOM-LEFT: Sticky Icon-Only Hover-Expand Terrain & Layers Drawer */}
      <div ref={layersDrawerRef} className="fixed bottom-3 left-3 z-30 flex flex-col items-start">
        {controlsOpen && (
          <div
            role="dialog"
            aria-label="Terrain and Layers"
            className="mb-2 w-[272px] max-h-[70dvh] overflow-y-auto bg-white/95 backdrop-blur-md border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[4px_4px_0_#0F172A] p-2.5 space-y-3"
          >
            <div className="flex items-center justify-between pb-1.5 border-b-[1.5px] border-[#0F172A]">
              <span className="text-[10.5px] font-extrabold uppercase tracking-[0.08em] text-[#0F172A]">
                Terrain &amp; Basemap
              </span>
              <button
                type="button"
                onClick={() => setControlsOpen(false)}
                aria-label="Close layers drawer"
                className="p-0.5 text-slate-500 hover:text-[#0F172A] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex flex-col gap-1">
              {TERRAIN_MODES.map((m) => {
                const active = m.id === terrainMode;
                return (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleTerrainSelect(m.id)}
                    className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded-[2px] border text-left transition-colors cursor-pointer ${
                      active
                        ? "border-[#0F172A] bg-[#0F172A] text-white"
                        : "border-slate-200 bg-[#F8FAFC] text-[#0F172A] hover:border-[#0F172A]"
                    }`}
                  >
                    <span
                      className="w-8 h-6 rounded-[2px] border border-[#0F172A]/40 shrink-0"
                      style={{ background: m.swatch }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[11px] font-extrabold leading-tight truncate">
                        {m.label}
                      </span>
                      <span
                        className={`block text-[9.5px] leading-tight truncate ${
                          active ? "text-slate-300" : "text-slate-500"
                        }`}
                      >
                        {m.hint}
                      </span>
                    </span>
                    {active && <Check className="w-3.5 h-3.5 shrink-0 text-emerald-300" />}
                  </button>
                );
              })}
            </div>

            <div className="pt-2 border-t border-slate-200 space-y-2">
              <div className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-slate-600">
                3D &amp; Overlays
              </div>

              <label className="flex flex-col gap-1 text-[10.5px] font-bold text-[#0F172A]">
                <span className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1">
                    <Mountain className="w-3.5 h-3.5 text-slate-600" />
                    Vertical Exaggeration
                  </span>
                  <span className="font-mono tabular-nums">{exaggeration.toFixed(1)}×</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={2.5}
                  step={0.1}
                  value={exaggeration}
                  onChange={(e) => setExaggeration(Number(e.target.value))}
                  aria-label="Terrain elevation exaggeration"
                  className="w-full accent-[#0F172A] cursor-pointer"
                />
              </label>

              <div className="grid grid-cols-3 gap-1">
                <button
                  type="button"
                  aria-pressed={projection === "globe"}
                  onClick={() => setProjection((p) => (p === "globe" ? "mercator" : "globe"))}
                  className={`inline-flex items-center justify-center gap-1 h-7 px-1.5 rounded-[2px] border text-[10px] font-bold cursor-pointer ${
                    projection === "globe"
                      ? "border-[#0F172A] bg-[#0F172A] text-white"
                      : "border-slate-300 bg-white text-[#0F172A]"
                  }`}
                >
                  <Globe className="w-3 h-3" />
                  <span>{projection === "globe" ? "Globe" : "Flat"}</span>
                </button>

                <button
                  type="button"
                  aria-pressed={showContours}
                  onClick={() => {
                    setShowContours((c) => !c);
                    setStyleEpoch((e) => e + 1);
                  }}
                  className={`h-7 px-1.5 rounded-[2px] border text-[10px] font-bold cursor-pointer ${
                    showContours
                      ? "border-[#0F172A] bg-[#E0F2FE] text-[#075985]"
                      : "border-slate-300 bg-white text-slate-600"
                  }`}
                >
                  Contours
                </button>

                <button
                  type="button"
                  aria-pressed={showLabels}
                  onClick={() => setShowLabels((l) => !l)}
                  className={`inline-flex items-center justify-center gap-1 h-7 px-1.5 rounded-[2px] border text-[10px] font-bold cursor-pointer ${
                    showLabels
                      ? "border-[#0F172A] bg-[#DCFCE7] text-[#14532D]"
                      : "border-slate-300 bg-white text-slate-600"
                  }`}
                >
                  <Tag className="w-3 h-3" />
                  <span>Labels</span>
                </button>
              </div>
            </div>
          </div>
        )}

        <button
          type="button"
          data-testid="map-layers-btn"
          aria-expanded={controlsOpen}
          aria-label="Terrain and Layers"
          title="Terrain & Layers"
          onClick={() => setControlsOpen((o) => !o)}
          className={`group inline-flex items-center h-9 px-2.5 border-[1.5px] border-[#0F172A] rounded-[2px] text-[11px] font-extrabold uppercase tracking-[0.06em] cursor-pointer overflow-hidden transition-colors motion-reduce:transition-none ${
            controlsOpen
              ? "bg-[#0F172A] text-white shadow-none"
              : "bg-white/95 text-[#0F172A] shadow-[2px_2px_0_#0F172A] hover:bg-[#F1F5F9]"
          }`}
        >
          <Layers className="w-4 h-4 shrink-0" />
          <span
            className={`inline-block whitespace-nowrap overflow-hidden transition-[max-width,opacity,transform,padding] duration-[240ms] ease-out motion-reduce:transition-none motion-reduce:transform-none ${
              controlsOpen
                ? "max-w-[160px] opacity-100 translate-x-0 pl-2"
                : "max-w-0 opacity-0 -translate-x-1 pl-0 group-hover:max-w-[160px] group-hover:opacity-100 group-hover:translate-x-0 group-hover:pl-2 group-focus-visible:max-w-[160px] group-focus-visible:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:pl-2"
            }`}
          >
            Terrain &amp; Layers
          </span>
        </button>
      </div>

      {/* 3. BOTTOM-CENTER: Sticky Command Dock */}
      <div
        data-testid="map-command-dock"
        className="fixed bottom-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 bg-white/95 backdrop-blur-md border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[3px_3px_0_#0F172A] p-1 max-w-[calc(100vw-110px)]"
      >
        <div className="inline-flex rounded-[2px] border border-[#0F172A] overflow-hidden divide-x divide-[#0F172A]">
          {(["choropleth", "pillars", "heatmap"] as const).map((vm) => (
            <button
              key={vm}
              type="button"
              data-render-mode={vm}
              aria-pressed={vizMode === vm}
              onClick={() => setVizMode(vm)}
              className={`h-7 px-2.5 text-[10.5px] font-extrabold uppercase tracking-[0.03em] whitespace-nowrap cursor-pointer transition-colors ${
                vizMode === vm
                  ? "bg-[#0F172A] text-white"
                  : "bg-white text-[#0F172A] hover:bg-slate-100"
              }`}
            >
              {vm === "choropleth" ? "Draped" : vm === "pillars" ? "3D Bars" : "Heatmap"}
            </button>
          ))}
        </div>

        <button
          type="button"
          aria-pressed={terrainMode === "satellite3d"}
          onClick={handleSatelliteQuickToggle}
          className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[2px] border text-[10.5px] font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
            terrainMode === "satellite3d"
              ? "border-[#0F172A] bg-[#1E3A5F] text-white"
              : "border-slate-300 bg-[#F8FAFC] text-[#0F172A] hover:border-[#0F172A]"
          }`}
        >
          <Satellite className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">Satellite</span>
        </button>

        <div
          data-timeline-trigger="true"
          className="inline-flex items-center rounded-[2px] border border-[#0F172A] overflow-hidden divide-x divide-[#0F172A]"
        >
          <button
            type="button"
            aria-expanded={timelineOpen}
            onClick={() => setTimelineOpen((o) => !o)}
            className={`inline-flex items-center gap-1.5 h-7 px-2.5 text-[10.5px] font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
              timelineOpen || fromDate || toDate || isPlaying
                ? "bg-[#FEF9C3] text-[#713F12]"
                : "bg-white text-[#0F172A] hover:bg-slate-100"
            }`}
          >
            <Calendar className="w-3.5 h-3.5 shrink-0" />
            <span>{activeTimelineLabel}</span>
          </button>
          <button
            type="button"
            disabled={programMonths.length < 2}
            title={
              programMonths.length < 2
                ? "No multi-month data available"
                : isPlaying
                ? "Pause month-wise playback"
                : "Play month-wise timeline"
            }
            aria-label={isPlaying ? "Pause time-lapse" : "Play time-lapse"}
            onClick={handleTogglePlay}
            className={`inline-flex items-center justify-center w-7 h-7 transition-colors disabled:opacity-40 cursor-pointer ${
              isPlaying
                ? "bg-[#DC2626] text-white hover:bg-[#B91C1C]"
                : "bg-[#0F172A] text-white hover:bg-slate-800"
            }`}
          >
            {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
          </button>
        </div>
      </div>

      {/* Strategic Mini Timeline Popover */}
      <MapTimelineControl
        open={timelineOpen}
        onClose={() => setTimelineOpen(false)}
        from={fromDate}
        to={toDate}
        onRangeChange={(f, t) => {
          stopPlayback();
          setFromDate(f);
          setToDate(t);
        }}
        includeOutliers={includeOutliers}
        onToggleOutliers={setIncludeOutliers}
        timelineBounds={timelineBounds}
        timelineBuckets={timelineBuckets}
        activeMetric={activeMetric}
        metricCfg={metricCfg}
        isPlaying={isPlaying}
        playMode={playMode}
        onPlayModeChange={setPlayMode}
        onTogglePlay={handleTogglePlay}
        activeLabel={activeTimelineLabel}
      />

      {/* 4. BOTTOM-RIGHT: Flush Sticky Legend Card */}
      <div
        data-testid="map-legend-card"
        className="hidden sm:block fixed bottom-3 right-3 z-30 bg-white/95 backdrop-blur-sm border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[2px_2px_0_#0F172A] px-2.5 py-1.5 w-[220px]"
      >
        <div className="flex items-center justify-between text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[#0F172A] mb-1">
          <span className="truncate">
            {isHeatmap ? `Thermal · ${metricCfg.shortLabel}` : metricCfg.label}
            {showDistScale ? " (Dist)" : ""}
          </span>
          <span className="font-mono text-slate-500 shrink-0 ml-1">
            {demSourceStatus === "offline"
              ? "Offline"
              : demSourceStatus === "aws"
              ? "AWS"
              : metricCfg.isPercent
              ? "%"
              : "n"}
          </span>
        </div>
        <div className="flex h-2.5 rounded-[1px] overflow-hidden border border-[#0F172A]/40">
          {(isHeatmap ? THERMAL_LEGEND_SWATCHES : metricCfg.ramp).map((c) => (
            <span key={c} className="flex-1" style={{ backgroundColor: c }} />
          ))}
        </div>
        <div className="flex justify-between text-[9.5px] font-mono font-bold text-slate-600 mt-0.5 tabular-nums">
          <span>{isHeatmap ? "Low" : formatGisMetricValue(legendMin, metricCfg)}</span>
          <span>
            {isHeatmap ? "High (p95)" : formatGisMetricValue(legendMax, metricCfg)}
          </span>
        </div>
      </div>

      {/* Viewport-Clamped Hover Tooltip (shows exact count + % + TB/HIV detail) */}
      {tooltip && (() => {
        const vw = mapContainerRef.current?.clientWidth || (typeof window !== "undefined" ? window.innerWidth : 1200);
        const vh = mapContainerRef.current?.clientHeight || (typeof window !== "undefined" ? window.innerHeight : 800);
        const pos = computeClampedTooltipPosition(tooltip.x, tooltip.y, vw, vh, 240, 174);
        return (
          <div
            className="fixed z-40 pointer-events-none w-60 bg-white/95 backdrop-blur-sm border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[3px_3px_0_#0F172A] p-2.5 text-[10.5px]"
            style={{ left: pos.left, top: pos.top }}
          >
            <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-200">
              <div className="min-w-0">
                <div className="text-[9px] font-extrabold uppercase tracking-[0.06em] text-slate-500">
                  {tooltip.kind === "state" ? "State Summary" : `${tooltip.stateCode} District`}
                </div>
                <div className="font-extrabold text-[#0F172A] text-[12px] truncate">
                  {tooltip.name}
                </div>
              </div>
              <span
                className="px-1.5 py-0.5 rounded-[2px] text-[9.5px] font-mono font-extrabold text-white shrink-0 whitespace-nowrap"
                style={{ backgroundColor: metricCfg.accentHex }}
              >
                {formatMetricDetail(tooltip, activeMetric)}
              </span>
            </div>

            {!tooltip.hasData ? (
              <div className="pt-1.5 text-[10.5px] font-semibold text-slate-500">
                0 records in selected range
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-x-2 gap-y-1 pt-1.5 font-mono text-[10px] tabular-nums">
                <div className="flex justify-between gap-1">
                  <span className="text-slate-500">Scr</span>
                  <span className="font-bold text-[#0F172A]">{fmtIn(tooltip.screened)}</span>
                </div>
                <div className="flex justify-between gap-1">
                  <span className="text-slate-500">Susp</span>
                  <span className="font-bold text-[#B45309]">
                    {fmtIn(tooltip.suspected)} ({tooltip.suspectedPct}%)
                  </span>
                </div>
                <div className="flex justify-between gap-1">
                  <span className="text-slate-500">Dx</span>
                  <span className="font-bold text-[#6D28D9]">{fmtIn(tooltip.diagnosedTotal)}</span>
                </div>
                <div className="flex justify-between gap-1">
                  <span className="text-slate-500">Pend</span>
                  <span className="font-bold text-[#DC2626]">{fmtIn(tooltip.pendingFollowUp)}</span>
                </div>
                <div className="flex justify-between gap-1">
                  <span className="text-slate-500">TB Tx</span>
                  <span className="font-bold text-[#047857]">
                    {fmtIn(tooltip.tbTreatment)} ({tooltip.tbLinkagePct}%)
                  </span>
                </div>
                <div className="flex justify-between gap-1">
                  <span className="text-slate-500">ART</span>
                  <span className="font-bold text-[#0284C7]">
                    {fmtIn(tooltip.artInitiated)} ({tooltip.artLinkagePct}%)
                  </span>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* Right-Side Slide-Over Breadcrumb Drill-Down Drawer (opens on click) */}
      {drawerOpen && activeNode && drawerTarget && (
        <aside
          aria-label={`${activeNode.name} GIS details`}
          className="fixed top-[52px] right-3 z-30 w-[308px] max-w-[calc(100vw-24px)] max-h-[calc(100dvh-160px)] overflow-y-auto bg-white/95 backdrop-blur-md border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[4px_4px_0_#0F172A] p-3"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b-[1.5px] border-[#0F172A]">
            <div className="min-w-0">
              <div className="flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-[0.04em] text-slate-500 flex-wrap">
                {isPm && (
                  <>
                    <button
                      type="button"
                      onClick={handleResetToIndia}
                      className="hover:text-[#0F172A] hover:underline cursor-pointer"
                    >
                      India
                    </button>
                    <ChevronRight className="w-2.5 h-2.5" />
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedDistrictKey(null)}
                  className={`hover:text-[#0F172A] hover:underline cursor-pointer ${
                    !activeDistrict ? "text-[#0F172A] font-extrabold" : ""
                  }`}
                >
                  {activeNode.code}
                </button>
                {activeDistrict && (
                  <>
                    <ChevronRight className="w-2.5 h-2.5" />
                    <span className="text-[#0F172A] font-extrabold truncate">
                      {activeDistrict.districtName}
                    </span>
                  </>
                )}
              </div>
              <h2 className="text-[15px] font-extrabold text-[#0F172A] mt-0.5 leading-tight truncate">
                {activeDistrict ? activeDistrict.districtName : activeNode.name}
              </h2>
            </div>

            <button
              type="button"
              onClick={() => {
                if (activeDistrict) setSelectedDistrictKey(null);
                else setDrawerOpen(false);
              }}
              aria-label="Close drawer"
              className="p-1 text-slate-500 hover:text-[#0F172A] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5 mt-2.5">
            {[
              { label: "Screened", val: fmtIn(drawerTarget.screened), color: "text-[#1E3A8A]" },
              { label: "Suspected", val: `${fmtIn(drawerTarget.suspected)} (${drawerTarget.suspectedPct}%)`, color: "text-[#B45309]" },
              { label: "Diagnosed", val: formatMetricDetail(drawerTarget, "diagnosedTotal"), color: "text-[#6D28D9]" },
              { label: "Pending", val: fmtIn(drawerTarget.pendingFollowUp), color: "text-[#DC2626]" },
              { label: "TB Treated", val: formatMetricDetail(drawerTarget, "tbLinkagePct"), color: "text-[#047857]" },
              { label: "ART Initiated", val: formatMetricDetail(drawerTarget, "artLinkagePct"), color: "text-[#0369A1]" },
            ].map((item) => (
              <div
                key={item.label}
                className="border border-slate-300 bg-[#F8FAFC] rounded-[2px] px-2 py-1"
              >
                <div className="text-[9px] font-bold uppercase tracking-[0.06em] text-slate-500">
                  {item.label}
                </div>
                <div className={`text-[12px] font-extrabold tabular-nums leading-snug ${item.color}`}>
                  {item.val}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-2.5 pt-2 border-t border-slate-200">
            {activeDistrict ? (
              <>
                <div className="flex items-center justify-between text-[10px] font-extrabold uppercase tracking-[0.07em] text-slate-600 mb-1.5">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3 h-3" />
                    Facilities ({activeDistrict.facilityCount})
                  </span>
                  <span>Scr / Pend</span>
                </div>
                {drilldownLoading && activeDistrict.facilities.length === 0 ? (
                  <div className="text-[11px] text-slate-500 py-1.5">Loading facilities…</div>
                ) : activeDistrict.facilities.length === 0 ? (
                  <div className="text-[11px] text-slate-500 py-1.5">No facility breakdown in range.</div>
                ) : (
                  <div className="space-y-1 max-h-40 overflow-y-auto pr-0.5">
                    {activeDistrict.facilities.map((fac) => (
                      <div
                        key={fac.name}
                        className="flex items-center justify-between text-[10.5px] px-2 py-1 rounded-[2px] bg-[#F8FAFC] border border-slate-200"
                      >
                        <span className="font-semibold text-[#0F172A] truncate pr-2">{fac.name}</span>
                        <span className="font-mono font-bold tabular-nums shrink-0 text-[#0F172A]">
                          {fac.screened} / <span className="text-[#DC2626]">{fac.pendingFollowUp}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="flex items-center justify-between text-[10px] font-extrabold uppercase tracking-[0.07em] text-slate-600 mb-1.5">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3 h-3" />
                    Districts ({drilldown?.districts.length || activeNode.districtCount})
                  </span>
                  <span>{metricCfg.shortLabel}</span>
                </div>
                {drilldownLoading ? (
                  <div className="text-[11px] text-slate-500 py-1.5">Loading districts…</div>
                ) : !drilldown || drilldown.districts.length === 0 ? (
                  <div className="text-[11px] text-slate-500 py-1.5">0 records in selected range.</div>
                ) : (
                  <div className="space-y-1 max-h-40 overflow-y-auto pr-0.5">
                    {drilldown.districts.slice(0, 15).map((d) => (
                      <button
                        key={d.districtKey}
                        type="button"
                        onClick={() => setSelectedDistrictKey(d.districtKey)}
                        className="w-full flex items-center justify-between text-[10.5px] px-2 py-1 rounded-[2px] bg-[#F8FAFC] border border-slate-200 hover:border-[#0F172A] cursor-pointer text-left"
                      >
                        <span className="font-semibold text-[#0F172A] truncate pr-2">
                          {d.districtName}
                        </span>
                        <span className="font-mono font-bold tabular-nums text-[#0F172A] shrink-0">
                          {formatMetricDetail(d, activeMetric)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          <Link
            href={`/dashboard/${activeNode.code}`}
            className="mt-2.5 w-full h-9 inline-flex items-center justify-center gap-1.5 bg-[#0F172A] text-white border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[2px_2px_0_#94A3B8] text-[11.5px] font-bold hover:bg-slate-800 transition-colors"
          >
            <span>Open State Linelist</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </aside>
      )}

      {/* Clean Loading Overlay (reads simply "Loading Map…") */}
      {loading && !summary && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#E2E8F0]/80 pointer-events-none">
          <div className="bg-white border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[3px_3px_0_#0F172A] px-4 py-2.5 text-[12px] font-bold text-[#0F172A]">
            Loading Map…
          </div>
        </div>
      )}

      {/* Error + Retry Banner (never fails silently to zeros) */}
      {errorMsg && (
        <div className="fixed top-14 left-3 z-40 flex items-center gap-2 bg-rose-50 border-[1.5px] border-rose-700 rounded-[2px] shadow-[2px_2px_0_#881337] px-3 py-2 text-[11.5px] font-bold text-rose-900">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => void fetchSummary(fromDate, toDate, includeOutliers)}
            className="inline-flex items-center gap-1 h-6 px-2 bg-white border border-rose-700 rounded-[2px] text-[10.5px] font-extrabold hover:bg-rose-100 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            Retry
          </button>
        </div>
      )}
    </div>
  );
}
