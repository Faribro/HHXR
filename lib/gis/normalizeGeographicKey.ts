// Ported & enhanced from Faribro/P-OCS_OCT_MAR src/lib/normalizeGeographicKey.ts
// Ensures live HHXR Google Sheets district/facility names join reliably to TopoJSON/GeoJSON features.

const GEOGRAPHIC_SUFFIXES = [
  "district",
  "city",
  "rural",
  "urban",
  "municipality",
  "corporation",
  "municipal",
  "nagar",
  "town",
  "taluk",
  "taluka",
  "tehsil",
  "block",
  "division",
  "circle",
  "centraljail",
  "districtjail",
  "subjail",
  "specialjail",
  "openjail",
  "jail",
  "prison",
] as const;

const SUFFIX_REGEXES = GEOGRAPHIC_SUFFIXES.map(
  (suffix) => new RegExp(`\\s*${suffix}\\s*$`, "gi")
);
const NON_ALPHANUMERIC_REGEX = /[^a-z0-9]/g;

/** Canonical spelling / administrative rename aliases across India's 8 HHXR states. */
const DISTRICT_ALIASES: Record<string, string> = {
  // Gujarat
  ahmadabad: "ahmedabad",
  baroda: "vadodara",
  broach: "bharuch",
  bulsar: "valsad",
  dohad: "dahod",
  kachchh: "kutch",
  kutch: "kachchh",
  mahesana: "mehsana",
  mehsana: "mahesana",
  panchmahals: "panchmahal",
  sabarkantha: "sabarkantha",
  sabarakantha: "sabarkantha",
  banaskantha: "banaskantha",
  banasakantha: "banaskantha",
  chhotaudepur: "chotaudepur",
  chotaudepur: "chotaudepur",
  devbhoomidwarka: "devbhumidwarka",
  girsomnath: "girsomnath",
  // Maharashtra
  bombay: "mumbaisuburban",
  mumbai: "mumbai",
  poona: "pune",
  aurangabad: "aurangabad",
  chhatrapatisambhajinagar: "aurangabad",
  osmanabad: "osmanabad",
  dharashiv: "osmanabad",
  ahilyanagar: "ahmadnagar",
  ahmednagar: "ahmadnagar",
  ahmadnagar: "ahmadnagar",
  gondiya: "gondia",
  gondia: "gondiya",
  buldana: "buldhana",
  buldhana: "buldana",
  raigarh: "raigad",
  raigad: "raigad",
  beed: "bid",
  bid: "bid",
  // Madhya Pradesh
  hoshangabad: "hoshangabad",
  narmadapuram: "hoshangabad",
  narsinghpur: "narsimhapur",
  narsimhapur: "narsimhapur",
  eastnimar: "khandwa",
  westnimar: "khargone",
  // Jammu & Kashmir
  baramula: "baramulla",
  baramulla: "baramulla",
  badgam: "budgam",
  budgam: "budgam",
  shupiyan: "shopian",
  shopian: "shopian",
  punch: "poonch",
  poonch: "poonch",
  bandipora: "bandipore",
  bandipore: "bandipore",
  rajouri: "rajauri",
  rajauri: "rajauri",
  // Goa
  panaji: "northgoa",
  panjim: "northgoa",
  margao: "southgoa",
  vasco: "southgoa",
  // Manipur
  imphal: "imphalwest",
  // Mizoram
  lunglei: "lunglei",
  // Uttarakhand
  garhwals: "paurigarhwal",
  pauri: "paurigarhwal",
  hardwar: "haridwar",
  haridwar: "haridwar",
  dehradoon: "dehradun",
  rudraprayag: "rudraprayag",
  udhamsinghnagar: "udhamsinghnagar",
  usnagar: "udhamsinghnagar",
  nainital: "nainital",
};

const normalizationCache = new Map<string, string>();

export function normalizeGeographicKey(input: string | null | undefined): string {
  if (!input) return "";

  const cached = normalizationCache.get(input);
  if (cached !== undefined) return cached;

  // Strip parenthetical hints (e.g. "Rajkot (Central Jail)") and inline jail/prison words
  let normalized = input
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(central|district|sub|special|open)\s+jail\b/g, " ")
    .replace(/\b(jail|prison)\b/g, " ")
    .trim();
  normalized = normalized.replace(/\b(north|south|east|west)\s+$/g, "$1");

  // Check full-string alias first so official names ending in "nagar" (e.g. Chhatrapati Sambhajinagar) resolve cleanly
  const preAlias = DISTRICT_ALIASES[normalized.replace(NON_ALPHANUMERIC_REGEX, "")];
  if (preAlias) {
    normalizationCache.set(input, preAlias);
    return preAlias;
  }

  // Run suffix pass twice to handle compound suffixes like "District Jail"
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < SUFFIX_REGEXES.length; i++) {
      normalized = normalized.replace(SUFFIX_REGEXES[i], "");
    }
  }

  // Strip ALL spaces, punctuation, and special characters
  normalized = normalized.replace(NON_ALPHANUMERIC_REGEX, "");

  // Resolve known administrative/spelling aliases
  const aliased = DISTRICT_ALIASES[normalized];
  if (aliased) {
    normalized = aliased;
  }

  normalizationCache.set(input, normalized);
  return normalized;
}

/**
 * Matches a live HHXR district (or facility fallback) string against a list of
 * normalized GeoJSON district keys, returning the best matched feature key or null.
 */
export function matchDistrictKey(
  rawDistrict: string | null | undefined,
  rawFacility: string | null | undefined,
  availableGeoKeys: readonly string[]
): string | null {
  const geoSet = new Set(availableGeoKeys);

  const tryCandidate = (val: string | null | undefined): string | null => {
    if (!val) return null;
    const norm = normalizeGeographicKey(val);
    if (!norm) return null;
    if (geoSet.has(norm)) return norm;

    // Try canonical alias match against geo keys
    const normAlpha = val.toLowerCase().replace(NON_ALPHANUMERIC_REGEX, "");
    if (geoSet.has(normAlpha)) return normAlpha;

    // Try prefix/substring containment for facilities containing district names (e.g. "Central Jail, Rajkot")
    const parts = val.split(/[,/\-|]+/).map((p) => normalizeGeographicKey(p)).filter((p) => p.length >= 3);
    for (const part of parts) {
      if (geoSet.has(part)) return part;
    }

    for (const key of availableGeoKeys) {
      if (key.length >= 4 && (norm.includes(key) || key.includes(norm))) {
        return key;
      }
    }
    return null;
  };

  return tryCandidate(rawDistrict) || tryCandidate(rawFacility) || null;
}

export function clearGeographicKeyCache(): void {
  normalizationCache.clear();
}
