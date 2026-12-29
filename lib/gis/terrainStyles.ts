import type { StyleSpecification } from "maplibre-gl";

export type TerrainModeId =
  | "topo3d"
  | "satellite3d"
  | "daylight"
  | "tactical"
  | "hypsometric"
  | "logistics"
  | "offline";

export interface TerrainModeConfig {
  id: TerrainModeId;
  label: string;
  shortLabel: string;
  hint: string;
  swatch: string;
  description: string;
  dark: boolean;
  external: boolean;
  defaultExaggeration: number;
  styleUrl?: string;
  enableContoursDefault: boolean;
  enableHillshade: boolean;
  enableColorRelief: boolean;
  sky: {
    "sky-color": string;
    "sky-horizon-blend": number;
    "horizon-color": string;
    "horizon-fog-blend": number;
    "fog-color": string;
    "fog-ground-blend": number;
  };
  borderColor: string;
  stateLabelColor: string;
  stateLabelHalo: string;
}

export const MAPTERHORN_TERRAIN_TILEJSON = "https://tiles.mapterhorn.com/tilejson.json";
export const AWS_TERRARIUM_TILES =
  "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
export const ESRI_WORLD_IMAGERY_TILES =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";

export const TERRAIN_MODES: readonly TerrainModeConfig[] = [
  {
    id: "topo3d",
    label: "Topo 3D Relief",
    shortLabel: "Topo 3D",
    hint: "DEM + contours",
    swatch: "linear-gradient(135deg,#cbd5e1 0%,#a7d4a8 48%,#e9dec3 100%)",
    description: "OpenFreeMap Liberty + Mapterhorn 3D DEM + metric contours",
    dark: false,
    external: true,
    defaultExaggeration: 1.4,
    styleUrl: "https://tiles.openfreemap.org/styles/liberty",
    enableContoursDefault: true,
    enableHillshade: true,
    enableColorRelief: false,
    sky: {
      "sky-color": "#78A9D8",
      "sky-horizon-blend": 0.45,
      "horizon-color": "#EAF2FA",
      "horizon-fog-blend": 0.55,
      "fog-color": "#DFE8F2",
      "fog-ground-blend": 0.2,
    },
    borderColor: "#0F172A",
    stateLabelColor: "#0F172A",
    stateLabelHalo: "#FFFFFF",
  },
  {
    id: "satellite3d",
    label: "Satellite 3D Hybrid",
    shortLabel: "Satellite",
    hint: "Aerial imagery",
    swatch: "linear-gradient(135deg,#102a43 0%,#2b4c3f 55%,#5b4a33 100%)",
    description: "Esri World Imagery draped on 3D DEM with crisp boundaries",
    dark: true,
    external: true,
    defaultExaggeration: 1.5,
    enableContoursDefault: false,
    enableHillshade: false,
    enableColorRelief: false,
    sky: {
      "sky-color": "#1E3A5F",
      "sky-horizon-blend": 0.5,
      "horizon-color": "#94B4D4",
      "horizon-fog-blend": 0.5,
      "fog-color": "#7A9AB8",
      "fog-ground-blend": 0.15,
    },
    borderColor: "#FFFFFF",
    stateLabelColor: "#FFFFFF",
    stateLabelHalo: "#0F172A",
  },
  {
    id: "daylight",
    label: "Clinical Daylight",
    shortLabel: "Daylight",
    hint: "Minimalist briefing",
    swatch: "linear-gradient(135deg,#f8fafc 0%,#e2e8f0 55%,#cbd5e1 100%)",
    description: "OpenFreeMap Positron + subtle shaded relief for presentations",
    dark: false,
    external: true,
    defaultExaggeration: 1.0,
    styleUrl: "https://tiles.openfreemap.org/styles/positron",
    enableContoursDefault: false,
    enableHillshade: true,
    enableColorRelief: false,
    sky: {
      "sky-color": "#CBD5E1",
      "sky-horizon-blend": 0.35,
      "horizon-color": "#F8FAFC",
      "horizon-fog-blend": 0.5,
      "fog-color": "#F1F5F9",
      "fog-ground-blend": 0.25,
    },
    borderColor: "#0F172A",
    stateLabelColor: "#0F172A",
    stateLabelHalo: "#FFFFFF",
  },
  {
    id: "tactical",
    label: "Tactical Command Dark",
    shortLabel: "Command",
    hint: "High-contrast dark",
    swatch: "linear-gradient(135deg,#020617 0%,#0f172a 55%,#334155 100%)",
    description: "High-contrast dark vector style with glowing 3D columns",
    dark: true,
    external: true,
    defaultExaggeration: 1.5,
    styleUrl: "https://tiles.openfreemap.org/styles/dark",
    enableContoursDefault: false,
    enableHillshade: true,
    enableColorRelief: false,
    sky: {
      "sky-color": "#050A14",
      "sky-horizon-blend": 0.4,
      "horizon-color": "#1E293B",
      "horizon-fog-blend": 0.55,
      "fog-color": "#0F172A",
      "fog-ground-blend": 0.2,
    },
    borderColor: "#94A3B8",
    stateLabelColor: "#F8FAFC",
    stateLabelHalo: "#020617",
  },
  {
    id: "hypsometric",
    label: "Hypsometric Elevation",
    shortLabel: "Elevation",
    hint: "Color altitude ramp",
    swatch: "linear-gradient(135deg,#2b7a78 0%,#a9cc7a 40%,#d49e6a 75%,#f8fafc 100%)",
    description: "DEM color-relief ramp + hillshade + bold metric contour lines",
    dark: false,
    external: true,
    defaultExaggeration: 1.8,
    enableContoursDefault: true,
    enableHillshade: true,
    enableColorRelief: true,
    sky: {
      "sky-color": "#6D9EC7",
      "sky-horizon-blend": 0.4,
      "horizon-color": "#ECE9DE",
      "horizon-fog-blend": 0.5,
      "fog-color": "#E2DFD3",
      "fog-ground-blend": 0.2,
    },
    borderColor: "#0F172A",
    stateLabelColor: "#0F172A",
    stateLabelHalo: "#FFFBEB",
  },
  {
    id: "logistics",
    label: "Road & Referral Logistics",
    shortLabel: "Logistics",
    hint: "Highway corridors",
    swatch: "linear-gradient(135deg,#e0f2fe 0%,#fde68a 52%,#f8fafc 100%)",
    description: "OpenFreeMap Bright emphasizing highway & referral corridors",
    dark: false,
    external: true,
    defaultExaggeration: 0.8,
    styleUrl: "https://tiles.openfreemap.org/styles/bright",
    enableContoursDefault: false,
    enableHillshade: true,
    enableColorRelief: false,
    sky: {
      "sky-color": "#93C5FD",
      "sky-horizon-blend": 0.4,
      "horizon-color": "#F0F9FF",
      "horizon-fog-blend": 0.5,
      "fog-color": "#E0F2FE",
      "fog-ground-blend": 0.2,
    },
    borderColor: "#1E293B",
    stateLabelColor: "#0F172A",
    stateLabelHalo: "#FFFFFF",
  },
  {
    id: "offline",
    label: "Offline Sovereign Vector",
    shortLabel: "Offline",
    hint: "Local GeoJSON only",
    swatch: "linear-gradient(135deg,#dbeafe 0%,#eaf1f7 60%,#94a3b8 100%)",
    description: "Local GeoJSON/TopoJSON only — zero external tile requests",
    dark: false,
    external: false,
    defaultExaggeration: 0,
    enableContoursDefault: false,
    enableHillshade: false,
    enableColorRelief: false,
    sky: {
      "sky-color": "#DBEAFE",
      "sky-horizon-blend": 0.3,
      "horizon-color": "#F1F5F9",
      "horizon-fog-blend": 0.4,
      "fog-color": "#E2E8F0",
      "fog-ground-blend": 0.1,
    },
    borderColor: "#0F172A",
    stateLabelColor: "#0F172A",
    stateLabelHalo: "#FFFFFF",
  },
] as const;

export function getTerrainMode(id: TerrainModeId): TerrainModeConfig {
  return TERRAIN_MODES.find((m) => m.id === id) || TERRAIN_MODES[0];
}

export function buildOfflineVectorStyle(): StyleSpecification {
  return {
    version: 8,
    name: "HHXR Offline Sovereign Vector",
    sources: {},
    layers: [
      {
        id: "offline-ocean-bg",
        type: "background",
        paint: {
          "background-color": "#EAF1F7",
        },
      },
    ],
  };
}

export function buildSatelliteHybridStyle(): StyleSpecification {
  return {
    version: 8,
    name: "HHXR Satellite 3D Hybrid",
    sources: {
      "esri-world-imagery": {
        type: "raster",
        tiles: [ESRI_WORLD_IMAGERY_TILES],
        tileSize: 256,
        attribution: "Imagery © Esri",
        maxzoom: 18,
      },
    },
    layers: [
      {
        id: "satellite-base",
        type: "raster",
        source: "esri-world-imagery",
        paint: {
          "raster-saturation": -0.05,
          "raster-contrast": 0.08,
        },
      },
    ],
  };
}

export function buildHypsometricBaseStyle(): StyleSpecification {
  return {
    version: 8,
    name: "HHXR Hypsometric Elevation",
    sources: {},
    layers: [
      {
        id: "hypsometric-bg",
        type: "background",
        paint: {
          "background-color": "#CBE0F0",
        },
      },
    ],
  };
}

export function resolveTerrainBaseStyle(
  mode: TerrainModeId
): string | StyleSpecification {
  if (mode === "satellite3d") return buildSatelliteHybridStyle();
  if (mode === "hypsometric") return buildHypsometricBaseStyle();
  if (mode === "offline") return buildOfflineVectorStyle();
  const cfg = getTerrainMode(mode);
  return cfg.styleUrl || buildOfflineVectorStyle();
}
