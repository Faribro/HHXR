import { createHash, timingSafeEqual } from "crypto";
import { googleApiFetch } from "./googleAuth.ts";
import { extractGoogleId } from "./env.ts";
import type { HhxrRole } from "../types/hhxr.ts";

export type AccessScope = "STATE_WORKSPACE" | "PM_CONSOLIDATED";

export interface AccessCodeRecord {
  stateCode: string;
  stateName: string;
  accessScope: AccessScope;
  secretStateCode?: string;
  codeHashSha256?: string;
  status: string;
  issuedDate?: string;
  nextRotationDate?: string;
}

export interface DesignationOption {
  code: string;
  label: string;
  defaultScope: AccessScope;
}

export interface PublicStateLockOption {
  stateCode: string;
  stateName: string;
  accessScope: AccessScope;
  inputMode: "numeric" | "alphanumeric";
  expectedLength: number;
}

export interface PublicLockOptionsPayload {
  states: PublicStateLockOption[];
  designations: DesignationOption[];
  source: "sheets" | "dev_fallback";
}

interface CacheEntry {
  fetchedAt: number;
  records: AccessCodeRecord[];
  designations: DesignationOption[];
  source: "sheets" | "dev_fallback";
}

const CACHE_TTL_MS = 60_000;
let cache: CacheEntry | null = null;

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function safeHexEqual(a: string, b: string): boolean {
  const cleanA = a.trim().toLowerCase();
  const cleanB = b.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(cleanA) || !/^[a-f0-9]{64}$/.test(cleanB)) {
    return false;
  }
  const bufA = Buffer.from(cleanA, "hex");
  const bufB = Buffer.from(cleanB, "hex");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

const ALLOWED_DESIGNATION_CODES = new Set(["PM", "SPM", "ME"]);

const DEFAULT_DESIGNATIONS: DesignationOption[] = [
  { code: "PM", label: "Project Manager (PM)", defaultScope: "PM_CONSOLIDATED" },
  { code: "SPM", label: "State Programme Manager (SPM)", defaultScope: "STATE_WORKSPACE" },
  { code: "ME", label: "M&E Officer (ME)", defaultScope: "STATE_WORKSPACE" },
];

// Localhost-only fallback codes (NEVER active when NODE_ENV === "production")
function getDevFallbackRecords(): AccessCodeRecord[] {
  return [
    {
      stateCode: "JK",
      stateName: "Jammu and Kashmir",
      accessScope: "STATE_WORKSPACE",
      codeHashSha256: sha256Hex("HHXR-JK-2026"),
      status: "ACTIVE",
    },
    {
      stateCode: "MP",
      stateName: "Madhya Pradesh",
      accessScope: "STATE_WORKSPACE",
      codeHashSha256: sha256Hex("HHXR-MP-2026"),
      status: "ACTIVE",
    },
    {
      stateCode: "MH",
      stateName: "Maharashtra",
      accessScope: "STATE_WORKSPACE",
      codeHashSha256: sha256Hex("HHXR-MH-2026"),
      status: "ACTIVE",
    },
    {
      stateCode: "ALL",
      stateName: "All States (National PM)",
      accessScope: "PM_CONSOLIDATED",
      codeHashSha256: sha256Hex("HHXR-ALL-2026"),
      status: "ACTIVE",
    },
  ];
}

function getAccessCodesSpreadsheetId(): string {
  const explicit = extractGoogleId(
    process.env.HHXR_ACCESS_CODES_SHEET_ID || process.env.HHXR_PM_TRACKER_SHEET_ID
  );
  if (explicit) return explicit;
  const firstMaster = (process.env.GOOGLE_MASTER_REGISTER_SHEET_IDS || "")
    .split(",")[0]
    ?.trim();
  return extractGoogleId(firstMaster);
}

function parseSheetRows(values: unknown[][]): {
  records: AccessCodeRecord[];
  designations: DesignationOption[];
} {
  const records: AccessCodeRecord[] = [];
  const designations: DesignationOption[] = [];

  for (const row of values) {
    const colA = String(row?.[0] ?? "").trim();
    const colB = String(row?.[1] ?? "").trim();
    const colC = String(row?.[2] ?? "").trim();
    const colD = String(row?.[3] ?? "").trim();
    const colE = String(row?.[4] ?? "").trim();
    const colF = String(row?.[5] ?? "").trim();
    const colG = String(row?.[6] ?? "").trim();
    const colH = String(row?.[7] ?? "").trim();

    if (!colA) continue;
    if (
      colA.toUpperCase() === "STATE_CODE" ||
      colA.toUpperCase() === "DESIGNATION_CODE"
    ) {
      continue;
    }

    // Detect Designation_Options sub-table rows (e.g., colC is PM_CONSOLIDATED or STATE_WORKSPACE with no hash/status)
    const upperA = colA.toUpperCase();
    const looksLikeDesignation =
      !colF &&
      !colE &&
      (colC.toUpperCase() === "PM_CONSOLIDATED" ||
        colC.toUpperCase() === "STATE_WORKSPACE") &&
      (ALLOWED_DESIGNATION_CODES.has(upperA) ||
        ["MO", "ORW", "LEAD", "OTHER"].includes(upperA));

    if (looksLikeDesignation) {
      if (ALLOWED_DESIGNATION_CODES.has(upperA)) {
        designations.push({
          code: upperA,
          label: colB || upperA,
          defaultScope:
            colC.toUpperCase() === "PM_CONSOLIDATED"
              ? "PM_CONSOLIDATED"
              : "STATE_WORKSPACE",
        });
      }
      continue;
    }

    const scope: AccessScope =
      colC.toUpperCase() === "PM_CONSOLIDATED" || upperA === "ALL"
        ? "PM_CONSOLIDATED"
        : "STATE_WORKSPACE";

    records.push({
      stateCode: upperA,
      stateName: colB || upperA,
      accessScope: scope,
      secretStateCode: colD || undefined,
      codeHashSha256: colE || undefined,
      status: (colF || "ACTIVE").toUpperCase(),
      issuedDate: colG || undefined,
      nextRotationDate: colH || undefined,
    });
  }

  return {
    records,
    designations: designations.length > 0 ? designations : DEFAULT_DESIGNATIONS,
  };
}

export async function loadAccessCodes(options?: {
  forceRefresh?: boolean;
}): Promise<CacheEntry> {
  const now = Date.now();
  if (!options?.forceRefresh && cache && now - cache.fetchedAt < CACHE_TTL_MS) {
    return cache;
  }

  const sheetId = getAccessCodesSpreadsheetId();
  if (sheetId) {
    try {
      const range = encodeURIComponent("_HHXR_Access_Codes!A4:J30");
      const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${range}`;
      const res = await googleApiFetch<{ values?: unknown[][] }>(url);
      const parsed = parseSheetRows(Array.isArray(res?.values) ? res.values : []);
      if (parsed.records.length > 0) {
        cache = {
          fetchedAt: now,
          records: parsed.records,
          designations: parsed.designations,
          source: "sheets",
        };
        return cache;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[HHXR_ACCESS_CODES] Failed to load live _HHXR_Access_Codes:", msg);
    }
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("Unable to load active access codes from _HHXR_Access_Codes sheet.");
  }

  console.warn("[HHXR_ACCESS_CODES] Using FALLBACK_DEV_CODES (localhost dev only)");
  cache = {
    fetchedAt: now,
    records: getDevFallbackRecords(),
    designations: DEFAULT_DESIGNATIONS,
    source: "dev_fallback",
  };
  return cache;
}

export function buildPublicLockOptions(
  records: readonly AccessCodeRecord[],
  designations: readonly DesignationOption[],
  source: "sheets" | "dev_fallback"
): PublicLockOptionsPayload {
  const activeStates: PublicStateLockOption[] = records
    .filter((r) => r.status.toUpperCase() === "ACTIVE")
    .map((r) => {
      const raw = (r.secretStateCode || "").trim();
      const isNumeric = raw.length > 0 && /^\d+$/.test(raw);
      return {
        stateCode: r.stateCode,
        stateName: r.stateName,
        accessScope: r.accessScope,
        inputMode: isNumeric ? "numeric" : "alphanumeric",
        expectedLength: raw.length > 0 ? raw.length : 4,
      };
    });

  const allowedDesignations = designations.filter((d) =>
    ALLOWED_DESIGNATION_CODES.has(d.code.toUpperCase())
  );

  return {
    states: activeStates,
    designations:
      allowedDesignations.length > 0 ? allowedDesignations : DEFAULT_DESIGNATIONS,
    source,
  };
}

export async function getPublicLockOptions(): Promise<PublicLockOptionsPayload> {
  const loaded = await loadAccessCodes();
  return buildPublicLockOptions(loaded.records, loaded.designations, loaded.source);
}

export function verifyAccessCodeAgainstRecords(
  records: readonly AccessCodeRecord[],
  stateCode: string,
  submittedPasscode: string
): { valid: true; record: AccessCodeRecord } | { valid: false; reason: string } {
  const normalizedState = stateCode.trim().toUpperCase();
  const normalizedCode = submittedPasscode.trim().toUpperCase();

  if (!normalizedState || !normalizedCode) {
    return { valid: false, reason: "MISSING_FIELDS" };
  }

  const record = records.find((r) => r.stateCode.toUpperCase() === normalizedState);
  if (!record) {
    return { valid: false, reason: "STATE_NOT_FOUND" };
  }

  if (record.status.toUpperCase() !== "ACTIVE") {
    return { valid: false, reason: "STATE_INACTIVE" };
  }

  const targetHash =
    record.codeHashSha256 && /^[a-fA-F0-9]{64}$/.test(record.codeHashSha256.trim())
      ? record.codeHashSha256.trim().toLowerCase()
      : record.secretStateCode
      ? sha256Hex(record.secretStateCode.trim().toUpperCase())
      : "";

  if (!targetHash) {
    return { valid: false, reason: "NO_CONFIGURED_CODE" };
  }

  const candidates = [normalizedCode];
  const prefix = `HHXR-${normalizedState}-`;
  if (!normalizedCode.startsWith(prefix)) {
    candidates.push(`${prefix}${normalizedCode}`);
  }

  for (const candidate of candidates) {
    const digest = sha256Hex(candidate);
    if (safeHexEqual(digest, targetHash)) {
      return { valid: true, record };
    }
  }

  return { valid: false, reason: "INVALID_CODE" };
}

export function resolveSessionRole(
  record: AccessCodeRecord,
  designationCode?: string
): { role: HhxrRole; states: string[]; roleLabel: string; redirectUrl: string } {
  const desig = (designationCode || "").trim().toUpperCase();

  if (record.accessScope === "PM_CONSOLIDATED" || record.stateCode === "ALL") {
    return {
      role: "PM",
      states: ["*"],
      roleLabel: "PM · NATIONAL",
      redirectUrl: "/dashboard/pm",
    };
  }

  const role: HhxrRole = desig === "ME" ? "ME" : "SPM";
  const displayDesig = desig || role;
  return {
    role,
    states: [record.stateCode],
    roleLabel: `${record.stateCode} · ${displayDesig}`,
    redirectUrl: `/dashboard/${record.stateCode}`,
  };
}
