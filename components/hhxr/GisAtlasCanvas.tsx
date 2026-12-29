"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import * as maplibregl from "maplibre-gl";
import type {
  GeoJSONSource,
  Map as MapLibreMap,
  MapLayerMouseEvent,
  RasterDEMSourceSpecification,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import mlcontour from "maplibre-contour";
import type { Feature, FeatureCollection, Geometry, MultiPolygon, Point, Polygon } from "geojson";
import {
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
  Satellite,
  Tag,
  X,
} from "lucide-react";
import {
  computeLogNormalizedWeight,
  computeP95,
  formatGisMetricValue,
  getGisMetricConfig,
  GIS_METRICS,
  interpolateRampColor,
  THERMAL_HEATMAP_RAMP,
  THERMAL_LEGEND_SWATCHES,
  type GisMetricId,
} from "@/lib/gis/mapMetrics";
import {
  computeClampedTooltipPosition,
  computePolygonCentroid,
  decodeTopoToGeoJson,
  DISTRICT_DRILLDOWN_ENTER_ZOOM,
  DISTRICT_DRILLDOWN_EXIT_ZOOM,
  hotspotsToDistrictMetricNodes,
  hydrateStateDistrictFeatures,
  pointInGeometry,
  resolveZoomDrilldownState,
  shouldClearDrilldownOnZoom,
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
  HUD_HIDE_DELAY_MS,
  HUD_INITIAL_REVEAL_MS,
  PLAYBACK_STEP_DELAY_MS,
  shouldPinBottomHud,
  shouldPinTopHud,
  TOP_EDGE_ZONE_PX,
  BOTTOM_EDGE_ZONE_PX,
} from "@/lib/gis/hudState";
import { MapTimelineControl } from "./MapTimelineControl";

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
  diagnosedTotal: number;
  pendingFollowUp: number;
  tbLinkagePct: number;
  artLinkagePct: number;
  facilityCount: number;
  value: number;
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

function getMetricValue(
  node: {
    pendingFollowUp: number;
    screened: number;
    suspectedPct: number;
    diagnosedTotal: number;
    tbLinkagePct: number;
    artLinkagePct: number;
  },
  metric: GisMetricId
): number {
  return Number(node[metric] ?? 0);
}

export interface GisAtlasCanvasProps {
  backHref: string;
  roleBadgeText: string;
  onScopeChange?: (scopeLabel: string) => void;
}

export default function GisAtlasCanvas({
  backHref,
  onScopeChange,
}: GisAtlasCanvasProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const geoCacheRef = useRef<Map<string, FeatureCollection>>(new Map());
  const drillCacheRef = useRef<Map<string, StateDrilldownPayload>>(new Map());
  const drillAbortRef = useRef<AbortController | null>(null);
  const summaryAbortRef = useRef<AbortController | null>(null);
  const summaryCacheRef = useRef<Map<string, SummaryResponse>>(new Map());
  const programMonthsRef = useRef<string[]>([]);
  const playbackCancelRef = useRef<number>(0);
  const playbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const topHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bottomHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const topHudRef = useRef<HTMLDivElement>(null);
  const topPillsRef = useRef<HTMLDivElement>(null);
  const bottomDockRef = useRef<HTMLDivElement>(null);
  const hoveredIdRef = useRef<string | number | null>(null);
  const zoomDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncRunIdRef = useRef<number>(0);
  const programmaticFlyRef = useRef<boolean>(false);
  const programmaticFlyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastZoomBandRef = useRef<"national" | "hysteresis" | "district">("national");
  const lastNonSatelliteRef = useRef<TerrainModeId>("topo3d");
  const layersDrawerRef = useRef<HTMLDivElement>(null);
  const ladakhGeoRef = useRef<FeatureCollection | null>(null);
  const citiesGeoRef = useRef<FeatureCollection<Point> | null>(null);

  const [summary, setSummary] = useState<SummaryResponse | null>(null);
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
  const [vizMode, setVizMode] = useState<VizMode>("choropleth");
  const [activeMetric, setActiveMetric] = useState<GisMetricId>("screened");

  const [selectedStateCode, setSelectedStateCode] = useState<string | null>(null);
  const [selectedDistrictKey, setSelectedDistrictKey] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [drilldown, setDrilldown] = useState<StateDrilldownPayload | null>(null);
  const [drilldownLoading, setDrilldownLoading] = useState<boolean>(false);
  const [currentZoom, setCurrentZoom] = useState<number>(INDIA_OVERVIEW_CAMERA.zoom);

  const [controlsOpen, setControlsOpen] = useState<boolean>(false);
  const [timelineOpen, setTimelineOpen] = useState<boolean>(false);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playMode, setPlayMode] = useState<"month" | "cumulative">("month");
  const [playIdx, setPlayIdx] = useState<number>(0);
  const [styleRevision, setStyleRevision] = useState<number>(0);
  const [legendRange, setLegendRange] = useState<{ min: number; max: number; isDistrict: boolean }>({
    min: 0,
    max: 1,
    isDistrict: false,
  });

  // Cinema Auto-Hide HUD states (brief reveal on mount, then edge-hover/focus triggered)
  const [topVisible, setTopVisible] = useState<boolean>(true);
  const [bottomVisible, setBottomVisible] = useState<boolean>(true);
  const [topHovered, setTopHovered] = useState<boolean>(false);
  const [bottomHovered, setBottomHovered] = useState<boolean>(false);
  const [topZoneActive, setTopZoneActive] = useState<boolean>(false);
  const [bottomZoneActive, setBottomZoneActive] = useState<boolean>(false);
  const [focusWithinTop, setFocusWithinTop] = useState<boolean>(false);
  const [focusWithinBottom, setFocusWithinBottom] = useState<boolean>(false);
  const [topManualPin, setTopManualPin] = useState<boolean>(false);
  const [bottomManualPin, setBottomManualPin] = useState<boolean>(false);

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

  // Refs for MapLibre event handlers (avoid stale closures)
  const nodesRef = useRef(nodes);
  const isPmRef = useRef(isPm);
  const selectedStateRef = useRef(selectedStateCode);
  const fromRef = useRef(fromDate);
  const toRef = useRef(toDate);
  const outliersRef = useRef(includeOutliers);
  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);
  useEffect(() => {
    isPmRef.current = isPm;
  }, [isPm]);
  useEffect(() => {
    selectedStateRef.current = selectedStateCode;
  }, [selectedStateCode]);
  useEffect(() => {
    fromRef.current = fromDate;
  }, [fromDate]);
  useEffect(() => {
    toRef.current = toDate;
  }, [toDate]);
  useEffect(() => {
    outliersRef.current = includeOutliers;
  }, [includeOutliers]);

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

  // Active timeline pill label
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

  // Cinema auto-hide timer controller (initial reveal ~2.5s, then 700ms after leaving edge zones)
  const topPinned = shouldPinTopHud({
    searchFocused: false,
    searchHasResults: false,
    topHovered,
    topZoneActive,
    focusWithinTop,
    manualPin: topManualPin,
  });
  const bottomPinned = shouldPinBottomHud({
    layersOpen: controlsOpen,
    timelineOpen,
    isPlaying,
    bottomHovered,
    bottomZoneActive,
    focusWithinBottom,
    manualPin: bottomManualPin,
  });

  useEffect(() => {
    const initialTimer = setTimeout(() => {
      setTopVisible(false);
      setBottomVisible(false);
    }, HUD_INITIAL_REVEAL_MS);

    const onMouseMove = (e: MouseEvent) => {
      const vh = window.innerHeight || 800;
      setTopZoneActive(e.clientY <= TOP_EDGE_ZONE_PX);
      setBottomZoneActive(vh - e.clientY <= BOTTOM_EDGE_ZONE_PX);
    };
    const onMouseLeave = () => {
      setTopZoneActive(false);
      setBottomZoneActive(false);
    };

    window.addEventListener("mousemove", onMouseMove, { passive: true });
    document.addEventListener("mouseleave", onMouseLeave);
    return () => {
      clearTimeout(initialTimer);
      window.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseleave", onMouseLeave);
    };
  }, []);

  useEffect(() => {
    if (topPinned) {
      if (topHideTimerRef.current) {
        clearTimeout(topHideTimerRef.current);
        topHideTimerRef.current = null;
      }
      setTopVisible(true);
      return;
    }
    if (topHideTimerRef.current) clearTimeout(topHideTimerRef.current);
    topHideTimerRef.current = setTimeout(() => {
      setTopVisible(false);
    }, HUD_HIDE_DELAY_MS);
    return () => {
      if (topHideTimerRef.current) clearTimeout(topHideTimerRef.current);
    };
  }, [topPinned]);

  useEffect(() => {
    if (bottomPinned) {
      if (bottomHideTimerRef.current) {
        clearTimeout(bottomHideTimerRef.current);
        bottomHideTimerRef.current = null;
      }
      setBottomVisible(true);
      return;
    }
    if (bottomHideTimerRef.current) clearTimeout(bottomHideTimerRef.current);
    bottomHideTimerRef.current = setTimeout(() => {
      setBottomVisible(false);
    }, HUD_HIDE_DELAY_MS);
    return () => {
      if (bottomHideTimerRef.current) clearTimeout(bottomHideTimerRef.current);
    };
  }, [bottomPinned]);

  // Clear caches when outlier toggle changes so month list & cache stay strictly accurate
  useEffect(() => {
    summaryCacheRef.current.clear();
    drillCacheRef.current.clear();
    stopPlayback();
  }, [includeOutliers, stopPlayback]);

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

  // Build query string helper
  const buildRangeQs = useCallback((f: string, t: string, incOut: boolean) => {
    const params = new URLSearchParams();
    if (f) params.set("from", f);
    if (t) params.set("to", t);
    if (incOut) params.set("includeOutliers", "true");
    const s = params.toString();
    return s ? `?${s}` : "";
  }, []);

  // Fetch authorized summary (with per-range client cache for instant playback replays)
  const fetchSummary = useCallback(
    async (f: string, t: string, incOut: boolean): Promise<SummaryResponse | null> => {
      const cacheKey = `${f}|${t}|${incOut ? "1" : "0"}`;
      const cached = summaryCacheRef.current.get(cacheKey);
      if (cached) {
        setSummary(cached);
        if (cached.availableMonths.length > 0 && !f && !t) {
          programMonthsRef.current = cached.availableMonths;
          setProgramMonths(cached.availableMonths);
        } else if (cached.availableMonths.length > programMonthsRef.current.length) {
          programMonthsRef.current = cached.availableMonths;
          setProgramMonths(cached.availableMonths);
        }
        setLoading(false);
        return cached;
      }

      if (summaryAbortRef.current) summaryAbortRef.current.abort();
      const ctrl = new AbortController();
      summaryAbortRef.current = ctrl;

      setLoading((prev) => (summary ? prev : true));
      setErrorMsg(null);
      try {
        const res = await fetch(`/api/v1/map/summary${buildRangeQs(f, t, incOut)}`, {
          cache: "no-store",
          signal: ctrl.signal,
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error || `Failed to load GIS summary (${res.status})`);
        }
        const data = (await res.json()) as SummaryResponse;
        summaryCacheRef.current.set(cacheKey, data);
        setSummary(data);
        if (data.availableMonths.length > 0 && (!f && !t || data.availableMonths.length >= programMonthsRef.current.length)) {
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
        setErrorMsg(err instanceof Error ? err.message : "Failed to load GIS summary");
        return null;
      } finally {
        setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [buildRangeQs, onScopeChange]
  );

  useEffect(() => {
    // Playback effect drives fetchSummary sequentially; avoid duplicate racing fetch
    if (isPlaying) return;
    void fetchSummary(fromDate, toDate, includeOutliers);
  }, [fetchSummary, fromDate, includeOutliers, isPlaying, toDate]);

  // Sequential month-wise playback runner (waits for fetch + 1400ms render settle per month)
  const playModeRef = useRef(playMode);
  useEffect(() => {
    playModeRef.current = playMode;
  }, [playMode]);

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
      const startYm = playModeRef.current === "cumulative" ? months[0] : ym;
      const { from: nextFrom } = getMonthDateRange(startYm);
      const { to: nextTo } = getMonthDateRange(ym);

      setPlayIdx(idx);
      setFromDate(nextFrom);
      setToDate(nextTo);

      const tasks: Array<Promise<unknown>> = [
        fetchSummary(nextFrom, nextTo, outliersRef.current),
      ];
      if (selectedStateRef.current) {
        tasks.push(
          fetchStateDrilldownRef.current(
            selectedStateRef.current,
            nextFrom,
            nextTo,
            outliersRef.current
          )
        );
      }
      await Promise.allSettled(tasks);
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

  // Ref bridge so handleTogglePlay can trigger active drilldown without circular deps
  const fetchStateDrilldownRef = useRef<
    (code: string, f: string, t: string, incOut: boolean) => Promise<void>
  >(async () => {});

  // Fetch single-state district drilldown with client-side cache + AbortController
  const fetchStateDrilldown = useCallback(
    async (code: string, f: string, t: string, incOut: boolean) => {
      const upper = code.toUpperCase();
      // Strict RBAC client guard (server also enforces 403)
      if (!isPmRef.current && !nodesRef.current.some((n) => n.code === upper)) {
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
        if (!res.ok) {
          if (res.status !== 403) setDrilldown(null);
          return;
        }
        const data = (await res.json()) as StateDrilldownPayload;
        drillCacheRef.current.set(cacheKey, data);
        if (selectedStateRef.current === upper) {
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

  useEffect(() => {
    fetchStateDrilldownRef.current = fetchStateDrilldown;
  }, [fetchStateDrilldown]);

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

  // Fly to a state's bounding box and open drawer
  const flyToState = useCallback(
    (code: string, districtKeyToFocus?: string | null) => {
      const upper = code.toUpperCase();
      if (!isPmRef.current && !nodesRef.current.some((n) => n.code === upper)) return;
      const cfg = getGisStateConfig(upper);
      const map = mapRef.current;
      if (!cfg) return;
      setSelectedStateCode(cfg.code);
      setSelectedDistrictKey(districtKeyToFocus || null);
      setDrawerOpen(true);
      void fetchStateDrilldown(cfg.code, fromRef.current, toRef.current, outliersRef.current);
      if (map) {
        programmaticFlyRef.current = true;
        if (programmaticFlyTimerRef.current) clearTimeout(programmaticFlyTimerRef.current);
        programmaticFlyTimerRef.current = setTimeout(() => {
          programmaticFlyRef.current = false;
        }, 1250);
        map.fitBounds(
          [
            [cfg.bbox[0], cfg.bbox[1]],
            [cfg.bbox[2], cfg.bbox[3]],
          ],
          {
            padding: { top: 82, bottom: 90, left: 64, right: 340 },
            pitch: 48,
            duration: 950,
            maxZoom: Math.max(DISTRICT_DRILLDOWN_ENTER_ZOOM + 0.35, cfg.defaultZoom),
          }
        );
      }
    },
    [fetchStateDrilldown]
  );

  // Semantic zoom handler: auto-detects authorized state under viewport center
  // and GUARANTEES zoom-out reset (< 5.6) clears both zoom-drilled and clicked selectedState for PM.
  const handleViewportZoomCheck = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const z = map.getZoom();
    setCurrentZoom(z);
    const center = map.getCenter();
    const authNodes = nodesRef.current;
    if (authNodes.length === 0) return;

    // Guaranteed manual zoom-out reset back to national state view for PM
    if (
      shouldClearDrilldownOnZoom({
        zoom: z,
        isProgrammaticFly: programmaticFlyRef.current,
        isPm: isPmRef.current,
      })
    ) {
      if (selectedStateRef.current !== null) {
        selectedStateRef.current = null;
        setSelectedStateCode(null);
        setSelectedDistrictKey(null);
        setDrilldown(null);
        setDrawerOpen(false);
      }
      return;
    }

    // Do not hijack state selection mid-flight during programmatic click/search flyTo
    if (programmaticFlyRef.current) return;

    // Precise point-in-polygon check against already-cached TopoJSONs
    let preciseMatch: string | null = null;
    if (z >= DISTRICT_DRILLDOWN_ENTER_ZOOM) {
      for (const n of authNodes) {
        const cached = geoCacheRef.current.get(n.code);
        if (!cached) continue;
        const hit = cached.features.some((f) => pointInGeometry(center.lng, center.lat, f.geometry));
        if (hit) {
          preciseMatch = n.code;
          break;
        }
      }
    }

    const nextCode = resolveZoomDrilldownState({
      zoom: z,
      center: [center.lng, center.lat],
      currentStateCode: selectedStateRef.current,
      authorizedStates: authNodes,
      isPm: isPmRef.current,
      preciseMatchCode: preciseMatch,
    });

    if (nextCode !== selectedStateRef.current) {
      selectedStateRef.current = nextCode;
      setSelectedStateCode(nextCode);
      setSelectedDistrictKey(null);
      if (nextCode) {
        void fetchStateDrilldown(nextCode, fromRef.current, toRef.current, outliersRef.current);
      } else {
        setDrilldown(null);
        setDrawerOpen(false);
      }
    }
  }, [fetchStateDrilldown]);

  // Auto-select single assigned state for SPM/M&E users once summary loads
  const autoFlownRef = useRef(false);
  useEffect(() => {
    if (!summary || autoFlownRef.current) return;
    if (!isPm && summary.nodes.length === 1) {
      autoFlownRef.current = true;
      const only = summary.nodes[0];
      setSelectedStateCode(only.code);
      setDrawerOpen(true);
      void fetchStateDrilldown(only.code, fromDate, toDate, includeOutliers);
      const map = mapRef.current;
      if (map) {
        map.fitBounds(
          [
            [only.bbox[0], only.bbox[1]],
            [only.bbox[2], only.bbox[3]],
          ],
          {
            padding: { top: 82, bottom: 90, left: 64, right: 340 },
            pitch: 48,
            duration: 900,
            maxZoom: Math.max(DISTRICT_DRILLDOWN_ENTER_ZOOM + 0.35, only.defaultZoom),
          }
        );
      }
    }
  }, [fetchStateDrilldown, fromDate, includeOutliers, isPm, summary, toDate]);

  // Refetch active drilldown when timeline range or outlier toggle changes
  useEffect(() => {
    if (selectedStateCode) {
      void fetchStateDrilldown(selectedStateCode, fromDate, toDate, includeOutliers);
    }
  }, [fetchStateDrilldown, fromDate, includeOutliers, selectedStateCode, toDate]);

  // Sync MapLibre layers whenever state, data, controls, or style change
  const syncLayers = useCallback(async () => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;

    const runId = ++syncRunIdRef.current;
    const cfg = getTerrainMode(terrainMode);

    // Zero-latency synchronous toggle when exiting drill-down back to state overall
    if (!selectedStateCode) {
      if (map.getLayer("hhxr-district-label-layer")) {
        map.setLayoutProperty("hhxr-district-label-layer", "visibility", "none");
      }
      const dlSrc = map.getSource("hhxr-district-labels") as GeoJSONSource | undefined;
      if (dlSrc) {
        dlSrc.setData({ type: "FeatureCollection", features: [] });
      }
    }

    await ensureContextGeoJson();
    if (syncRunIdRef.current !== runId || !map.isStyleLoaded()) return;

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
      // safe fallback
    }

    // 2. DEM Terrain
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
        map.setTerrain(exaggeration > 0 ? { source: "hhxr-dem", exaggeration } : null);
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
          // safe fallback
        }
      }

      if (showContours) {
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

    // 4. Build state/district polygons, 3D pillars, labels & thermal hotspot points
    const stateFeatures: Array<Feature<Geometry>> = [];
    const pillarFeatures: Array<Feature<Polygon>> = [];
    const stateLabelFeatures: Array<Feature<Point>> = [];
    const districtLabelFeatures: Array<Feature<Point>> = [];

    const maxStateVal = metricCfg.isPercent
      ? 100
      : Math.max(1, ...nodes.map((n) => getMetricValue(n, activeMetric)));

    let activeLegendMin = 0;
    let activeLegendMax = maxStateVal;
    let isDistrictLegend = false;
    let nextId = 1;

    for (const node of nodes) {
      const fc = await loadStateGeoJson(node.code);
      if (syncRunIdRef.current !== runId) return;
      const isDrilled = selectedStateCode === node.code;

      // Instant optimistic hydration from summary.districtHotspots while /api/v1/map/state/[code] loads
      const activeDistrictRows = isDrilled
        ? drilldown?.state.code === node.code && drilldown.districts.length > 0
          ? drilldown.districts
          : hotspotsToDistrictMetricNodes(hotspots, node.code)
        : [];

      if (isDrilled && activeDistrictRows.length > 0) {
        const hydrated = hydrateStateDistrictFeatures({
          fc,
          stateCode: node.code,
          stateName: node.name,
          districts: activeDistrictRows,
          metricId: activeMetric,
          dark: cfg.dark,
          idOffset: nextId,
        });
        nextId += hydrated.features.length + 1;

        isDistrictLegend = true;
        activeLegendMin = metricCfg.isPercent ? 0 : hydrated.drillMinVal;
        activeLegendMax = hydrated.drillMaxVal;

        for (const hf of hydrated.features) {
          stateFeatures.push(hf);
          const props = hf.properties || {};
          const hasData = Boolean(props.hasData);
          const val = Number(props.value || 0);
          const centroid = computePolygonCentroid(hf.geometry);
          if (centroid && hasData && val > 0) {
            const normH = metricCfg.isPercent
              ? (val / 100) * 65_000
              : (val / Math.max(1, hydrated.drillMaxVal)) * 65_000;
            pillarFeatures.push({
              type: "Feature",
              geometry: buildCylinderPolygon(centroid[0], centroid[1], 0.14),
              properties: {
                stateCode: node.code,
                districtKey: String(props.districtKey || ""),
                name: String(props.name || "District"),
                value: val,
                height: Math.max(4_000, normH),
                fillColor: String(props.fillColor || "#DC2626"),
              },
            });
          }
          if (centroid) {
            districtLabelFeatures.push({
              type: "Feature",
              geometry: { type: "Point", coordinates: centroid },
              properties: {
                label: hasData
                  ? `${String(props.name)}\n${formatGisMetricValue(val, metricCfg)}`
                  : String(props.name),
                hasData,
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
            id: nextId++,
            geometry: f.geometry as Polygon | MultiPolygon,
            properties: {
              kind: "state",
              stateCode: node.code,
              stateName: node.name,
              name: node.name,
              districtKey: "",
              value: val,
              fillColor,
              hasData: node.screened > 0,
              screened: node.screened,
              suspected: node.suspected,
              suspectedPct: node.suspectedPct,
              referred: node.referred,
              diagnosedTotal: node.diagnosedTotal,
              tbDiagnosed: node.tbDiagnosed,
              hivPositive: node.hivPositive,
              tbTreatment: node.tbTreatment,
              artInitiated: node.artInitiated,
              tbLinkagePct: node.tbLinkagePct,
              artLinkagePct: node.artLinkagePct,
              pendingFollowUp: node.pendingFollowUp,
              facilityCount: node.facilityCount,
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
            districtKey: "",
            name: node.name,
            value: val,
            height: Math.max(12_000, normH),
            fillColor,
          },
        });
        stateLabelFeatures.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: node.center },
          properties: {
            label: `${node.code} · ${formatGisMetricValue(val, metricCfg)}`,
            stateCode: node.code,
          },
        });
      }
    }

    setLegendRange({
      min: activeLegendMin,
      max: activeLegendMax,
      isDistrict: isDistrictLegend,
    });

    // District-resolution thermal hotspots with log-normalized p95-clamped weights
    const hotspotValues = hotspots.map((h) => getMetricValue(h, activeMetric));
    const p95 = computeP95(hotspotValues);
    const hotspotFeatures: Array<Feature<Point>> = hotspots.map((h) => {
      const val = getMetricValue(h, activeMetric);
      const weight = computeLogNormalizedWeight(val, p95, Boolean(metricCfg.isPercent));
      const color = interpolateRampColor(
        Math.min(val, metricCfg.isPercent ? 100 : p95),
        metricCfg.isPercent ? 100 : p95,
        metricCfg
      );
      return {
        type: "Feature",
        geometry: { type: "Point", coordinates: [h.lng, h.lat] },
        properties: {
          stateCode: h.stateCode,
          districtKey: h.districtKey,
          name: h.districtName,
          value: val,
          weight,
          radius: 4 + weight * 12,
          color,
          screened: h.screened,
          suspected: h.suspected,
          suspectedPct: h.suspectedPct,
          referred: h.referred,
          diagnosedTotal: h.diagnosedTotal,
          pendingFollowUp: h.pendingFollowUp,
          tbLinkagePct: h.tbLinkagePct,
          artLinkagePct: h.artLinkagePct,
          facilityCount: h.facilityCount,
        },
      };
    });

    const upsertGeoSource = (id: string, data: FeatureCollection) => {
      const existing = map.getSource(id) as GeoJSONSource | undefined;
      if (existing) {
        existing.setData(data);
      } else {
        map.addSource(id, { type: "geojson", data });
      }
    };

    upsertGeoSource("hhxr-states", { type: "FeatureCollection", features: stateFeatures });
    upsertGeoSource("hhxr-pillars", { type: "FeatureCollection", features: pillarFeatures });
    upsertGeoSource("hhxr-state-labels", { type: "FeatureCollection", features: stateLabelFeatures });
    upsertGeoSource("hhxr-district-labels", { type: "FeatureCollection", features: districtLabelFeatures });
    upsertGeoSource("hhxr-hotspots", { type: "FeatureCollection", features: hotspotFeatures });

    // Choropleth fills
    const fillOpacity = vizMode === "choropleth" ? 0.72 : vizMode === "pillars" ? 0.24 : 0.08;
    if (!map.getLayer("hhxr-state-fills")) {
      map.addLayer({
        id: "hhxr-state-fills",
        type: "fill",
        source: "hhxr-states",
        paint: {
          "fill-color": ["get", "fillColor"],
          "fill-opacity": fillOpacity,
        },
      });
    } else {
      map.setPaintProperty("hhxr-state-fills", "fill-opacity", fillOpacity);
    }

    // Subtle district/state borders (delicate white hairlines in heatmap mode)
    const lineColor =
      vizMode === "heatmap"
        ? cfg.dark
          ? "rgba(255,255,255,0.28)"
          : "rgba(15,23,42,0.26)"
        : cfg.borderColor;
    const lineWidth = vizMode === "heatmap" ? 0.75 : 1.05;
    if (!map.getLayer("hhxr-state-borders")) {
      map.addLayer({
        id: "hhxr-state-borders",
        type: "line",
        source: "hhxr-states",
        paint: {
          "line-color": lineColor,
          "line-width": lineWidth,
          "line-opacity": cfg.dark ? 0.75 : 0.6,
        },
      });
    } else {
      map.setPaintProperty("hhxr-state-borders", "line-color", lineColor);
      map.setPaintProperty("hhxr-state-borders", "line-width", lineWidth);
    }

    // Feature-state hover highlight outline
    if (!map.getLayer("hhxr-state-hover-line")) {
      map.addLayer({
        id: "hhxr-state-hover-line",
        type: "line",
        source: "hhxr-states",
        paint: {
          "line-color": cfg.dark ? "#FDE047" : "#0F172A",
          "line-width": ["case", ["boolean", ["feature-state", "hover"], false], 2.8, 0],
          "line-opacity": ["case", ["boolean", ["feature-state", "hover"], false], 1, 0],
        },
      });
    } else {
      map.setPaintProperty("hhxr-state-hover-line", "line-color", cfg.dark ? "#FDE047" : "#0F172A");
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

    // District-resolution Inferno/Plasma Thermal Heatmap
    const heatmapColorExpr: maplibregl.ExpressionSpecification = [
      "interpolate",
      ["linear"],
      ["heatmap-density"],
      ...THERMAL_HEATMAP_RAMP.flatMap(([stop, color]) => [stop, color]),
    ];

    if (!map.getLayer("hhxr-heatmap")) {
      map.addLayer({
        id: "hhxr-heatmap",
        type: "heatmap",
        source: "hhxr-hotspots",
        layout: { visibility: vizMode === "heatmap" ? "visible" : "none" },
        paint: {
          "heatmap-weight": ["get", "weight"],
          "heatmap-intensity": [
            "interpolate",
            ["linear"],
            ["zoom"],
            4, 1.15,
            6.5, 1.55,
            9, 1.15,
          ],
          "heatmap-radius": [
            "interpolate",
            ["linear"],
            ["zoom"],
            4, 24,
            6, 36,
            8, 50,
            10, 62,
          ],
          "heatmap-opacity": [
            "interpolate",
            ["linear"],
            ["zoom"],
            4, 0.92,
            6.2, 0.85,
            7.6, 0.14,
            9, 0.06,
          ],
          "heatmap-color": heatmapColorExpr,
        },
      });
    } else {
      map.setLayoutProperty(
        "hhxr-heatmap",
        "visibility",
        vizMode === "heatmap" ? "visible" : "none"
      );
    }

    // Glowing proportional district hotspot circles: strictly hidden below z=6.0 so national heatmap stays clean
    if (!map.getLayer("hhxr-hotspot-circles")) {
      map.addLayer({
        id: "hhxr-hotspot-circles",
        type: "circle",
        source: "hhxr-hotspots",
        minzoom: DISTRICT_DRILLDOWN_ENTER_ZOOM,
        layout: { visibility: vizMode === "heatmap" ? "visible" : "none" },
        paint: {
          "circle-radius": ["get", "radius"],
          "circle-color": [
            "interpolate",
            ["linear"],
            ["get", "weight"],
            0, "#2d1059",
            0.35, "#a82268",
            0.65, "#ea5a36",
            0.85, "#f9b928",
            1.0, "#fff7b2",
          ],
          "circle-stroke-color": "#FFFFFF",
          "circle-stroke-width": 1.25,
          "circle-opacity": [
            "interpolate",
            ["linear"],
            ["zoom"],
            DISTRICT_DRILLDOWN_ENTER_ZOOM, 0,
            6.1, 0,
            7.0, 0.9,
          ],
          "circle-stroke-opacity": [
            "interpolate",
            ["linear"],
            ["zoom"],
            DISTRICT_DRILLDOWN_ENTER_ZOOM, 0,
            6.1, 0,
            7.0, 0.9,
          ],
        },
      });
    } else {
      map.setLayoutProperty(
        "hhxr-hotspot-circles",
        "visibility",
        vizMode === "heatmap" ? "visible" : "none"
      );
    }

    // National State Labels (visible when !drilled & z < 5.8)
    const showStateLabelsNow = showLabels && !selectedStateCode;
    if (!map.getLayer("hhxr-state-label-layer")) {
      map.addLayer({
        id: "hhxr-state-label-layer",
        type: "symbol",
        source: "hhxr-state-labels",
        maxzoom: 6.0,
        layout: {
          visibility: showStateLabelsNow ? "visible" : "none",
          "text-field": ["get", "label"],
          "text-size": 11.5,
          "text-font": ["Open Sans Bold", "Arial Unicode MS Bold"],
          "text-allow-overlap": true,
        },
        paint: {
          "text-color": cfg.stateLabelColor,
          "text-halo-color": cfg.stateLabelHalo,
          "text-halo-width": 1.9,
          "text-opacity": [
            "interpolate",
            ["linear"],
            ["zoom"],
            5.35, 1,
            5.8, 0,
          ],
        },
      });
    } else {
      map.setLayoutProperty("hhxr-state-label-layer", "visibility", showStateLabelsNow ? "visible" : "none");
      map.setPaintProperty("hhxr-state-label-layer", "text-color", cfg.stateLabelColor);
      map.setPaintProperty("hhxr-state-label-layer", "text-halo-color", cfg.stateLabelHalo);
    }

    // District Labels (strictly hidden below z=5.5 or when no state is drilled)
    const showDistrictLabelsNow = showLabels && Boolean(selectedStateCode);
    if (!map.getLayer("hhxr-district-label-layer")) {
      map.addLayer({
        id: "hhxr-district-label-layer",
        type: "symbol",
        source: "hhxr-district-labels",
        minzoom: DISTRICT_DRILLDOWN_EXIT_ZOOM,
        layout: {
          visibility: showDistrictLabelsNow ? "visible" : "none",
          "text-field": ["get", "label"],
          "text-size": 10.5,
          "text-font": ["Open Sans Bold", "Arial Unicode MS Bold"],
          "text-allow-overlap": false,
          "text-optional": true,
        },
        paint: {
          "text-color": cfg.stateLabelColor,
          "text-halo-color": cfg.stateLabelHalo,
          "text-halo-width": 1.6,
          "text-opacity": [
            "case",
            ["boolean", ["get", "hasData"], false],
            0.96,
            0.55,
          ],
        },
      });
    } else {
      map.setLayoutProperty(
        "hhxr-district-label-layer",
        "visibility",
        showDistrictLabelsNow ? "visible" : "none"
      );
      map.setPaintProperty("hhxr-district-label-layer", "text-color", cfg.stateLabelColor);
      map.setPaintProperty("hhxr-district-label-layer", "text-halo-color", cfg.stateLabelHalo);
    }

    // Optional city dots in satellite/offline/hypsometric modes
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
    hotspots,
    loadStateGeoJson,
    metricCfg,
    nodes,
    projection,
    selectedStateCode,
    showContours,
    showLabels,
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

    const clearHover = () => {
      if (hoveredIdRef.current !== null && map.getSource("hhxr-states")) {
        try {
          map.setFeatureState({ source: "hhxr-states", id: hoveredIdRef.current }, { hover: false });
        } catch {
          // ignore
        }
        hoveredIdRef.current = null;
      }
      setTooltip(null);
      map.getCanvas().style.cursor = "";
    };

    map.on("mousemove", "hhxr-state-fills", (ev: MapLayerMouseEvent) => {
      const feat = ev.features?.[0];
      if (!feat) return;
      map.getCanvas().style.cursor = "pointer";

      const nextId = feat.id ?? null;
      if (nextId !== hoveredIdRef.current) {
        if (hoveredIdRef.current !== null && map.getSource("hhxr-states")) {
          try {
            map.setFeatureState({ source: "hhxr-states", id: hoveredIdRef.current }, { hover: false });
          } catch {
            // ignore
          }
        }
        if (nextId !== null && map.getSource("hhxr-states")) {
          try {
            map.setFeatureState({ source: "hhxr-states", id: nextId }, { hover: true });
          } catch {
            // ignore
          }
        }
        hoveredIdRef.current = nextId;
      }

      const p = feat.properties || {};
      setTooltip({
        x: ev.point.x,
        y: ev.point.y,
        kind: p.kind === "district" ? "district" : "state",
        stateCode: String(p.stateCode || ""),
        stateName: String(p.stateName || ""),
        name: String(p.name || ""),
        hasData: Boolean(p.hasData),
        screened: Number(p.screened || 0),
        suspected: Number(p.suspected || 0),
        suspectedPct: Number(p.suspectedPct || 0),
        referred: Number(p.referred || 0),
        diagnosedTotal: Number(p.diagnosedTotal || 0),
        pendingFollowUp: Number(p.pendingFollowUp || 0),
        tbLinkagePct: Number(p.tbLinkagePct || 0),
        artLinkagePct: Number(p.artLinkagePct || 0),
        facilityCount: Number(p.facilityCount || 0),
        value: Number(p.value || 0),
      });
    });
    map.on("mouseleave", "hhxr-state-fills", clearHover);

    map.on("mousemove", "hhxr-hotspot-circles", (ev: MapLayerMouseEvent) => {
      const feat = ev.features?.[0];
      if (!feat) return;
      map.getCanvas().style.cursor = "pointer";
      const p = feat.properties || {};
      setTooltip({
        x: ev.point.x,
        y: ev.point.y,
        kind: "hotspot",
        stateCode: String(p.stateCode || ""),
        stateName: String(getGisStateConfig(String(p.stateCode || ""))?.name || ""),
        name: String(p.name || ""),
        hasData: true,
        screened: Number(p.screened || 0),
        suspected: Number(p.suspected || 0),
        suspectedPct: Number(p.suspectedPct || 0),
        referred: Number(p.referred || 0),
        diagnosedTotal: Number(p.diagnosedTotal || 0),
        pendingFollowUp: Number(p.pendingFollowUp || 0),
        tbLinkagePct: Number(p.tbLinkagePct || 0),
        artLinkagePct: Number(p.artLinkagePct || 0),
        facilityCount: Number(p.facilityCount || 0),
        value: Number(p.value || 0),
      });
    });
    map.on("mouseleave", "hhxr-hotspot-circles", clearHover);

    map.on("click", "hhxr-hotspot-circles", (ev: MapLayerMouseEvent) => {
      const p = ev.features?.[0]?.properties || {};
      const code = String(p.stateCode || "");
      const distKey = String(p.districtKey || "");
      if (code) flyToState(code, distKey || null);
    });

    map.on("click", "hhxr-state-fills", (ev: MapLayerMouseEvent) => {
      const p = ev.features?.[0]?.properties || {};
      const code = String(p.stateCode || "");
      const kind = String(p.kind || "state");
      const distKey = String(p.districtKey || "");
      if (!code) return;
      if (kind === "district" && distKey) {
        setSelectedStateCode(code);
        setSelectedDistrictKey(distKey);
        setDrawerOpen(true);
      } else {
        flyToState(code, null);
      }
    });

    const scheduleZoomCheck = () => {
      if (zoomDebounceRef.current) clearTimeout(zoomDebounceRef.current);
      zoomDebounceRef.current = setTimeout(() => {
        handleViewportZoomCheck();
      }, 120);
    };
    map.on("zoom", () => {
      const z = map.getZoom();
      const band =
        z >= DISTRICT_DRILLDOWN_ENTER_ZOOM
          ? "district"
          : z < DISTRICT_DRILLDOWN_EXIT_ZOOM
          ? "national"
          : "hysteresis";
      if (band !== lastZoomBandRef.current) {
        lastZoomBandRef.current = band;
        handleViewportZoomCheck();
      }
    });
    map.on("moveend", () => {
      if (programmaticFlyTimerRef.current) {
        clearTimeout(programmaticFlyTimerRef.current);
        programmaticFlyTimerRef.current = null;
      }
      programmaticFlyRef.current = false;
      scheduleZoomCheck();
    });
    map.on("zoomend", scheduleZoomCheck);

    mapRef.current = map;
    return () => {
      playbackCancelRef.current += 1;
      if (playbackTimerRef.current) clearTimeout(playbackTimerRef.current);
      if (topHideTimerRef.current) clearTimeout(topHideTimerRef.current);
      if (bottomHideTimerRef.current) clearTimeout(bottomHideTimerRef.current);
      if (programmaticFlyTimerRef.current) clearTimeout(programmaticFlyTimerRef.current);
      if (zoomDebounceRef.current) clearTimeout(zoomDebounceRef.current);
      if (drillAbortRef.current) drillAbortRef.current.abort();
      if (summaryAbortRef.current) summaryAbortRef.current.abort();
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

  useEffect(() => {
    void syncLayers();
  }, [syncLayers, styleRevision]);

  const handleResetCamera = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    if (isPm) {
      programmaticFlyRef.current = false;
      if (programmaticFlyTimerRef.current) clearTimeout(programmaticFlyTimerRef.current);
      selectedStateRef.current = null;
      setSelectedStateCode(null);
      setSelectedDistrictKey(null);
      setDrawerOpen(false);
      setDrilldown(null);
      map.flyTo({
        center: INDIA_OVERVIEW_CAMERA.center,
        zoom: INDIA_OVERVIEW_CAMERA.zoom,
        pitch: INDIA_OVERVIEW_CAMERA.pitch,
        bearing: INDIA_OVERVIEW_CAMERA.bearing,
        duration: 900,
      });
    } else if (nodes[0]) {
      flyToState(nodes[0].code, null);
    }
  }, [flyToState, isPm, nodes]);

  const activeNode = useMemo(() => {
    if (!selectedStateCode) return null;
    return nodes.find((n) => n.code === selectedStateCode) || null;
  }, [nodes, selectedStateCode]);

  const activeDistrict = useMemo(() => {
    if (!selectedDistrictKey || !drilldown) return null;
    return drilldown.districts.find((d) => d.districtKey === selectedDistrictKey) || null;
  }, [drilldown, selectedDistrictKey]);

  const drawerTarget = activeDistrict || activeNode;
  const isHeatmap = vizMode === "heatmap";

  return (
    <div className="relative w-full h-[100dvh] overflow-hidden bg-[#E2E8F0] [&_.maplibregl-ctrl-bottom-right]:!bottom-3 [&_.maplibregl-ctrl-bottom-right]:!right-[230px] [&_.maplibregl-ctrl-attrib]:!text-[9.5px]">
      {/* Full-Bleed MapLibre GL JS v6 Canvas */}
      <div ref={mapContainerRef} className="w-full h-full" />

      {/* Subtle Top Edge Grip (shown when Top HUD is auto-hidden) */}
      {!topVisible && (
        <button
          type="button"
          onClick={() => {
            setTopManualPin((p) => !p);
            setTopVisible(true);
          }}
          aria-label="Show top map controls"
          className="absolute top-1.5 left-1/2 -translate-x-1/2 z-30 w-9 h-[5px] rounded-full bg-[#0F172A]/45 hover:bg-[#0F172A]/80 border border-white/50 transition-opacity cursor-pointer"
        />
      )}

      {/* 1. TOP HUD WRAPPER (Cinema Auto-Hide: Top-Left controls + Single-Row Top-Right Cascade Pills) */}
      <div
        ref={topHudRef}
        onMouseEnter={() => setTopHovered(true)}
        onMouseLeave={() => setTopHovered(false)}
        onFocusCapture={() => setFocusWithinTop(true)}
        onBlurCapture={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setFocusWithinTop(false);
          }
        }}
        className={`absolute top-0 left-0 right-0 z-20 px-3 pt-3 flex items-center justify-between gap-2 transition-[transform,opacity] duration-[220ms] ease-out motion-reduce:transition-opacity motion-reduce:transform-none ${
          topVisible
            ? "translate-y-0 opacity-100 pointer-events-none"
            : "-translate-y-full opacity-0 pointer-events-none"
        }`}
      >
        {/* Top-Left: Clean Back to Dashboard button only */}
        <div
          className={`flex items-center gap-1.5 min-w-0 shrink-0 ${
            topVisible ? "pointer-events-auto" : "pointer-events-none"
          }`}
        >
          <Link
            href={backHref}
            data-testid="map-back-dashboard-btn"
            className="inline-flex items-center gap-1.5 h-8 px-2.5 bg-white/95 border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[2px_2px_0_#0F172A] text-[11px] font-extrabold text-[#0F172A] hover:bg-[#F1F5F9] transition-colors shrink-0 whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Dashboard</span>
          </Link>
        </div>

        {/* Top-Right: Single-Row 6 Cascade Metric Pills (exact clinical order: Screened, Suspect %, Diagnosed, Pending, TB Link %, ART Link %) */}
        <div
          ref={topPillsRef}
          role="group"
          aria-label="Cascade metric lens"
          className={`flex flex-nowrap items-center justify-end gap-1 overflow-x-auto max-w-full scrollbar-none ${
            topVisible ? "pointer-events-auto" : "pointer-events-none"
          }`}
        >
          {GIS_METRICS.map((m) => {
            const active = m.id === activeMetric;
            return (
              <button
                key={m.id}
                type="button"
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

      {/* Subtle Bottom Edge Grip (shown when Bottom HUD is auto-hidden) */}
      {!bottomVisible && (
        <button
          type="button"
          onClick={() => {
            setBottomManualPin((p) => !p);
            setBottomVisible(true);
          }}
          aria-label="Show bottom map controls"
          className="absolute bottom-1.5 left-1/2 -translate-x-1/2 z-30 w-9 h-[5px] rounded-full bg-[#0F172A]/45 hover:bg-[#0F172A]/80 border border-white/50 transition-opacity cursor-pointer"
        />
      )}

      {/* 3. BOTTOM-LEFT: Vertical TERRAIN & LAYERS Drawer (Cinema Auto-Hide) */}
      <div
        ref={layersDrawerRef}
        onMouseEnter={() => setBottomHovered(true)}
        onMouseLeave={() => setBottomHovered(false)}
        onFocusCapture={() => setFocusWithinBottom(true)}
        onBlurCapture={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setFocusWithinBottom(false);
          }
        }}
        className={`absolute bottom-3 left-3 z-30 flex flex-col items-start transition-[transform,opacity] duration-[220ms] ease-out motion-reduce:transition-opacity motion-reduce:transform-none ${
          bottomVisible
            ? "translate-y-0 opacity-100 pointer-events-auto"
            : "translate-y-full opacity-0 pointer-events-none"
        }`}
      >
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

            {/* Section 1: Vertical List of 7 Terrain Modes */}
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

            {/* Section 2: 3D & Overlays */}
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
                  onClick={() => setShowContours((c) => !c)}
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

      {/* 4. BOTTOM-CENTER: Floating Command Dock (Cinema Auto-Hide) */}
      <div
        ref={bottomDockRef}
        onMouseEnter={() => setBottomHovered(true)}
        onMouseLeave={() => setBottomHovered(false)}
        onFocusCapture={() => setFocusWithinBottom(true)}
        onBlurCapture={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setFocusWithinBottom(false);
          }
        }}
        className={`hidden md:flex items-center gap-1.5 absolute bottom-3 left-1/2 -translate-x-1/2 z-30 bg-white/95 backdrop-blur-md border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[3px_3px_0_#0F172A] p-1 transition-[transform,opacity] duration-[220ms] ease-out motion-reduce:transition-opacity motion-reduce:transform-none ${
          bottomVisible
            ? "translate-y-0 opacity-100 pointer-events-auto"
            : "translate-y-full opacity-0 pointer-events-none"
        }`}
      >
        {/* Render Mode Segmented Control */}
        <div className="inline-flex rounded-[2px] border border-[#0F172A] overflow-hidden divide-x divide-[#0F172A]">
          {(["choropleth", "pillars", "heatmap"] as const).map((vm) => (
            <button
              key={vm}
              type="button"
              aria-pressed={vizMode === vm}
              onClick={() => setVizMode(vm)}
              className={`h-7 px-2.5 text-[10.5px] font-extrabold uppercase tracking-[0.03em] cursor-pointer transition-colors ${
                vizMode === vm
                  ? "bg-[#0F172A] text-white"
                  : "bg-white text-[#0F172A] hover:bg-slate-100"
              }`}
            >
              {vm === "choropleth" ? "Draped" : vm === "pillars" ? "3D Bars" : "Heatmap"}
            </button>
          ))}
        </div>

        {/* Quick Satellite Toggle */}
        <button
          type="button"
          aria-pressed={terrainMode === "satellite3d"}
          onClick={handleSatelliteQuickToggle}
          className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[2px] border text-[10.5px] font-extrabold cursor-pointer transition-colors ${
            terrainMode === "satellite3d"
              ? "border-[#0F172A] bg-[#1E3A5F] text-white"
              : "border-slate-300 bg-[#F8FAFC] text-[#0F172A] hover:border-[#0F172A]"
          }`}
        >
          <Satellite className="w-3.5 h-3.5" />
          <span>Satellite</span>
        </button>

        {/* Strategic Mini Timeline Trigger Pill + Quick Month-Wise Play */}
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
            <Calendar className="w-3.5 h-3.5" />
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

      {/* 5. BOTTOM-RIGHT: Flush Legend Bar in the very bottom-right corner */}
      <div className="hidden sm:block absolute bottom-3 right-3 z-20">
        <div className="bg-white/95 backdrop-blur-sm border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[2px_2px_0_#0F172A] px-2.5 py-1.5 w-52">
          <div className="flex items-center justify-between text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[#0F172A] mb-1">
            <span>
              {isHeatmap ? `Thermal · ${metricCfg.shortLabel}` : metricCfg.shortLabel}
              {legendRange.isDistrict ? " (Dist)" : ""}
            </span>
            <span className="font-mono text-slate-500">
              {demSourceStatus === "offline"
                ? "Offline"
                : demSourceStatus === "aws"
                ? "AWS DEM"
                : `z${currentZoom.toFixed(1)}`}
            </span>
          </div>
          <div className="flex h-2.5 rounded-[1px] overflow-hidden border border-[#0F172A]/40">
            {(isHeatmap ? THERMAL_LEGEND_SWATCHES : metricCfg.ramp).map((c) => (
              <span key={c} className="flex-1" style={{ backgroundColor: c }} />
            ))}
          </div>
          <div className="flex justify-between text-[9.5px] font-mono font-bold text-slate-600 mt-0.5 tabular-nums">
            <span>
              {isHeatmap ? "Low" : `${formatGisMetricValue(legendRange.min, metricCfg)}`}
            </span>
            <span>
              {isHeatmap ? "High (p95)" : formatGisMetricValue(legendRange.max, metricCfg)}
            </span>
          </div>
        </div>
      </div>

      {/* Hover Tooltip (District / State / Thermal Hotspot — viewport-clamped & auto-flipped) */}
      {tooltip && (() => {
        const vw = mapContainerRef.current?.clientWidth || (typeof window !== "undefined" ? window.innerWidth : 1200);
        const vh = mapContainerRef.current?.clientHeight || (typeof window !== "undefined" ? window.innerHeight : 800);
        const pos = computeClampedTooltipPosition(tooltip.x, tooltip.y, vw, vh, 224, 152);
        return (
        <div
          className="absolute z-40 pointer-events-none w-56 bg-white/95 backdrop-blur-sm border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[3px_3px_0_#0F172A] p-2.5 text-[10.5px]"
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
              className="px-1.5 py-0.5 rounded-[2px] text-[10px] font-mono font-extrabold text-white shrink-0"
              style={{ backgroundColor: metricCfg.accentHex }}
            >
              {formatGisMetricValue(tooltip.value, metricCfg)}
            </span>
          </div>

          {!tooltip.hasData ? (
            <div className="pt-1.5 text-[10.5px] font-semibold text-slate-500">
              0 records in selected range
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-x-2 gap-y-1 pt-1.5 font-mono text-[10px] tabular-nums">
              <div className="flex justify-between">
                <span className="text-slate-500">Scr</span>
                <span className="font-bold text-[#0F172A]">{tooltip.screened.toLocaleString("en-IN")}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Susp</span>
                <span className="font-bold text-[#B45309]">{tooltip.suspected}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Ref</span>
                <span className="font-bold text-[#0369A1]">{tooltip.referred}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Dx</span>
                <span className="font-bold text-[#6D28D9]">{tooltip.diagnosedTotal}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">TB%</span>
                <span className="font-bold text-[#047857]">{tooltip.tbLinkagePct}%</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">ART%</span>
                <span className="font-bold text-[#0284C7]">{tooltip.artLinkagePct}%</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Pend</span>
                <span className="font-bold text-[#DC2626]">{tooltip.pendingFollowUp}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Fac</span>
                <span className="font-bold text-[#0F172A]">{tooltip.facilityCount}</span>
              </div>
            </div>
          )}
        </div>
        );
      })()}

      {/* Right-Side Slide-Over Breadcrumb Drill-Down Drawer */}
      {drawerOpen && activeNode && drawerTarget && (
        <aside
          aria-label={`${activeNode.name} GIS details`}
          className="absolute top-[52px] right-3 z-30 w-[308px] max-w-[calc(100vw-24px)] max-h-[calc(100dvh-185px)] overflow-y-auto bg-white/95 backdrop-blur-md border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[4px_4px_0_#0F172A] p-3"
        >
          {/* Breadcrumb */}
          <div className="flex items-center justify-between gap-2 pb-2 border-b-[1.5px] border-[#0F172A]">
            <div className="min-w-0">
              <div className="flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-[0.04em] text-slate-500 flex-wrap">
                {isPm && (
                  <>
                    <button
                      type="button"
                      onClick={handleResetCamera}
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
                if (activeDistrict) {
                  setSelectedDistrictKey(null);
                } else if (isPm) {
                  handleResetCamera();
                } else {
                  setDrawerOpen(false);
                }
              }}
              aria-label="Close drawer"
              className="p-1 text-slate-500 hover:text-[#0F172A] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* 6 Cascade KPI Grid */}
          <div className="grid grid-cols-2 gap-1.5 mt-2.5">
            {[
              { label: "Screened", val: drawerTarget.screened, color: "text-[#1E3A8A]" },
              { label: "Pending", val: drawerTarget.pendingFollowUp, color: "text-[#DC2626]" },
              { label: "Suspected %", val: `${drawerTarget.suspectedPct}%`, color: "text-[#B45309]" },
              { label: "TB / HIV Dx", val: drawerTarget.diagnosedTotal, color: "text-[#6D28D9]" },
              { label: "TB Tx Init", val: drawerTarget.tbTreatment, color: "text-[#047857]" },
              { label: "ART Init", val: drawerTarget.artInitiated, color: "text-[#0369A1]" },
            ].map((item) => (
              <div
                key={item.label}
                className="border border-slate-300 bg-[#F8FAFC] rounded-[2px] px-2 py-1"
              >
                <div className="text-[9px] font-bold uppercase tracking-[0.06em] text-slate-500">
                  {item.label}
                </div>
                <div className={`text-[14px] font-extrabold tabular-nums ${item.color}`}>
                  {typeof item.val === "number" ? item.val.toLocaleString("en-IN") : item.val}
                </div>
              </div>
            ))}
          </div>

          {/* Linkage Progress Bars */}
          <div className="mt-2.5 space-y-1.5">
            {[
              { label: "TB Linkage", pct: drawerTarget.tbLinkagePct, bar: "#059669" },
              { label: "ART Linkage", pct: drawerTarget.artLinkagePct, bar: "#0284C7" },
            ].map((bar) => (
              <div key={bar.label}>
                <div className="flex justify-between text-[10px] font-bold text-[#0F172A] mb-0.5 tabular-nums">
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

          {/* Facilities (when District focused) OR Ranked District List (when State focused) */}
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
                  <div className="text-[11px] text-slate-500 py-2">Loading districts…</div>
                ) : !drilldown || drilldown.districts.length === 0 ? (
                  <div className="text-[11px] text-slate-500 py-2">
                    0 records in selected range.
                  </div>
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
                          {formatGisMetricValue(getMetricValue(d, activeMetric), metricCfg)}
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

      {/* Loading / Error Banner */}
      {loading && !summary && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#E2E8F0]/80 pointer-events-none">
          <div className="bg-white border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[3px_3px_0_#0F172A] px-4 py-2.5 text-[12px] font-bold text-[#0F172A]">
            Initializing 3D Multi-Terrain GIS Atlas…
          </div>
        </div>
      )}
      {errorMsg && (
        <div className="absolute top-16 left-3 z-40 bg-rose-50 border-[1.5px] border-rose-700 rounded-[2px] shadow-[2px_2px_0_#881337] px-3 py-2 text-[11.5px] font-bold text-rose-900">
          {errorMsg}
        </div>
      )}
    </div>
  );
}
