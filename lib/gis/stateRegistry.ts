export interface GisStateConfig {
  code: string;
  name: string;
  geojsonFile: string;
  center: [number, number]; // [lng, lat]
  bbox: [number, number, number, number]; // [minLng, minLat, maxLng, maxLat]
  defaultZoom: number;
}

export const HHXR_GIS_STATES: readonly GisStateConfig[] = [
  {
    code: "GA",
    name: "Goa",
    geojsonFile: "/geojson/goa.json",
    center: [74.08, 15.35],
    bbox: [73.68, 14.88, 74.35, 15.8],
    defaultZoom: 8.6,
  },
  {
    code: "GJ",
    name: "Gujarat",
    geojsonFile: "/geojson/gujarat.json",
    center: [71.19, 22.35],
    bbox: [68.18, 20.12, 74.48, 24.72],
    defaultZoom: 6.4,
  },
  {
    code: "JK",
    name: "Jammu and Kashmir",
    geojsonFile: "/geojson/jammu-and-kashmir.json",
    center: [74.85, 33.78],
    bbox: [73.45, 32.28, 76.95, 35.15],
    defaultZoom: 7.0,
  },
  {
    code: "MP",
    name: "Madhya Pradesh",
    geojsonFile: "/geojson/madhya-pradesh.json",
    center: [78.45, 23.45],
    bbox: [74.02, 21.08, 82.82, 26.88],
    defaultZoom: 6.0,
  },
  {
    code: "MH",
    name: "Maharashtra",
    geojsonFile: "/geojson/maharashtra.json",
    center: [75.95, 19.35],
    bbox: [72.64, 15.6, 80.9, 22.05],
    defaultZoom: 6.0,
  },
  {
    code: "MN",
    name: "Manipur",
    geojsonFile: "/geojson/manipur.json",
    center: [93.92, 24.7],
    bbox: [92.98, 23.82, 94.78, 25.68],
    defaultZoom: 7.8,
  },
  {
    code: "MZ",
    name: "Mizoram",
    geojsonFile: "/geojson/mizoram.json",
    center: [92.82, 23.25],
    bbox: [92.25, 21.95, 93.45, 24.52],
    defaultZoom: 7.6,
  },
  {
    code: "UK",
    name: "Uttarakhand",
    geojsonFile: "/geojson/uttarakhand.json",
    center: [79.15, 30.08],
    bbox: [77.57, 28.72, 81.04, 31.46],
    defaultZoom: 7.2,
  },
] as const;

export const NEUTRAL_CONTEXT_GEOJSON = {
  ladakh: "/geojson/ladakh.json",
  cities: "/geojson/cities.json",
  indiaDistricts: "/geojson/india-districts.json",
} as const;

export const INDIA_OVERVIEW_CAMERA = {
  center: [79.2, 23.1] as [number, number],
  zoom: 4.15,
  pitch: 42,
  bearing: -4,
} as const;

export function getGisStateConfig(code: string | null | undefined): GisStateConfig | null {
  if (!code) return null;
  const upper = code.trim().toUpperCase();
  return HHXR_GIS_STATES.find((s) => s.code === upper) || null;
}
