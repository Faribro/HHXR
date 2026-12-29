import { readFileSync } from "node:fs";
import path from "node:path";
import {
  computePolygonCentroid,
  decodeTopoToGeoJson,
  extractDistrictName,
} from "./geojsonHelpers.ts";
import { normalizeGeographicKey } from "./normalizeGeographicKey.ts";
import { getGisStateConfig } from "./stateRegistry.ts";

export interface StateGeoIndexEntry {
  stateCode: string;
  geoKeys: string[];
  centroids: Map<string, [number, number]>;
  displayNames: Map<string, string>;
}

const serverGeoIndexCache = new Map<string, StateGeoIndexEntry>();

/**
 * Lazily parses bundled TopoJSON files from `public/geojson/` once per state on the server
 * to supply exact district centroids and join-coverage keys without external requests.
 */
export function getServerStateGeoIndex(stateCode: string): StateGeoIndexEntry | null {
  const cfg = getGisStateConfig(stateCode);
  if (!cfg) return null;

  const cached = serverGeoIndexCache.get(cfg.code);
  if (cached) return cached;

  try {
    const filePath = path.join(process.cwd(), "public", cfg.geojsonFile.replace(/^\//, ""));
    const raw = JSON.parse(readFileSync(filePath, "utf8")) as unknown;
    const fc = decodeTopoToGeoJson(raw);

    const geoKeys: string[] = [];
    const centroids = new Map<string, [number, number]>();
    const displayNames = new Map<string, string>();

    for (const f of fc.features) {
      const name = extractDistrictName(f.properties as Record<string, unknown> | null);
      const key = normalizeGeographicKey(name);
      if (!key) continue;
      if (!displayNames.has(key)) {
        geoKeys.push(key);
        displayNames.set(key, name);
      }
      const c = computePolygonCentroid(f.geometry);
      if (c && !centroids.has(key)) {
        centroids.set(key, c);
      }
    }

    const entry: StateGeoIndexEntry = {
      stateCode: cfg.code,
      geoKeys,
      centroids,
      displayNames,
    };
    serverGeoIndexCache.set(cfg.code, entry);
    return entry;
  } catch {
    return null;
  }
}
