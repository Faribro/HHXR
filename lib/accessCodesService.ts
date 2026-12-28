import { createHash, timingSafeEqual } from "crypto";
import { googleApiFetch } from "./googleAuth.ts";
import { extractGoogleId } from "./env.ts";
import type { HhxrRole } from "../types/hhxr.ts";

export type AccessScope = "STATE_WORKSPACE" | "PM_CONSOLIDATED";
export type AllowedDesignationCode = "PM" | "SPM" | "ME";

export interface AccessCodeRecord {
  stateCode: string;
  stateName: string;
  accessScope: AccessScope;
  secretStateCode?: string;
  codeHashSha256?: string;
  status: string;
  issuedDate?: string;
  nextRotationDate?: string;
  inputMode?: "numeric" | "alphanumeric";
  expectedLength?: number;
}

export interface DesignationOption {
  code: AllowedDesignationCode;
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

export const ALLOWED_DESIGNATION_CODES = new Set<string>(["PM", "SPM", "ME"]);

export const DEFAULT_DESIGNATIONS: DesignationOption[] = [
  { code: "PM", label: "Program Manager (PM)", defaultScope: "PM_CONSOLIDATED" },
  { code: "SPM", label: "State Programme Manager (SPM)", defaultScope: "STATE_WORKSPACE" },
  { code: "ME", label: "M&E Officer (ME)", defaultScope: "STATE_WORKSPACE" },
];

export function isAllowedDesignationCode(
  code: string
): code is AllowedDesignationCode {
  return ALLOWED_DESIGNATION_CODES.has(code.trim().toUpperCase());
}

export function validateRoleScope(
  designationCode: string,
  stateCode: string
): { ok: true } | { ok: false; reason: "INVALID_DESIGNATION" | "SCOPE_MISMATCH"; message: string } {
  const desig = designationCode.trim().toUpperCase();
  const state = stateCode.trim().toUpperCase();

  if (!isAllowedDesignationCode(desig)) {
    return {
      ok: false,
      reason: "INVALID_DESIGNATION",
      message: "Select a valid designation (PM, SPM, or ME).",
    };
  }

  if (desig === "PM" && state !== "ALL") {
    return {
      ok: false,
      reason: "SCOPE_MISMATCH",
      message: "Program Manager (PM) must authenticate against national scope (ALL).",
    };
  }

  if ((desig === "SPM" || desig === "ME") && state === "ALL") {
    return {
      ok: false,
      reason: "SCOPE_MISMATCH",
      message: "State-level roles (SPM / ME) must select a specific state.",
    };
  }

  return { ok: true };
}

// Localhost-only numeric 6-digit fallback fixtures (NEVER active when NODE_ENV === "production").
// Uses pre-hashed dev-only numeric PINs matching the 8 states + ALL structure.
function getDevFallbackRecords(): AccessCodeRecord[] {
  const states: Array<[string, string, AccessScope, string]> = [
    ["GA", "Goa", "STATE_WORKSPACE", "100001"],
    ["GJ", "Gujarat", "STATE_WORKSPACE", "100002"],
    ["JK", "Jammu and Kashmir", "STATE_WORKSPACE", "100003"],
    ["MP", "Madhya Pradesh", "STATE_WORKSPACE", "100004"],
    ["MH", "Maharashtra", "STATE_WORKSPACE", "100005"],
    ["MN", "Manipur", "STATE_WORKSPACE", "100006"],
    ["MZ", "Mizoram", "STATE_WORKSPACE", "100007"],
    ["UK", "Uttarakhand", "STATE_WORKSPACE", "100008"],
    ["ALL", "All States (National PM)", "PM_CONSOLIDATED", "100000"],
  ];

  return states.map(([stateCode, stateName, accessScope, devPin]) => ({
    stateCode,
    stateName,
    accessScope,
    codeHashSha256: sha256Hex(devPin),
    status: "ACTIVE",
    inputMode: "numeric",
    expectedLength: 6,
  }));
}

function getAccessCodesSpreadsheetId(): string {
  const explicit = extractGoogleId(
    process.env.HHXR_ACCESS_CODES_SHEET_ID ||
      process.env.HHXR_PM_TRACKER_SHEET_ID ||
      process.env.PM_TRACKER_SHEET_ID ||
      process.env.GOOGLE_SHEET_ID
  );
  if (explicit) return explicit;
  const firstMaster = (process.env.GOOGLE_MASTER_REGISTER_SHEET_IDS || "")
    .split(",")[0]
    ?.trim();
  return extractGoogleId(firstMaster);
}

function cell(row: unknown[] | undefined, idx: number): string {
  return String(row?.[idx] ?? "").trim();
}

/**
 * Dynamically locates the `State_Code` and `Designation_Code` header rows
 * inside `_HHXR_Access_Codes!A1:J100` so expanding states or shifting rows
 * never breaks parsing.
 */
export function parseAccessCodesSheetRows(values: unknown[][]): {
  records: AccessCodeRecord[];
  designations: DesignationOption[];
} {
  const records: AccessCodeRecord[] = [];
  const designations: DesignationOption[] = [];

  let stateHeaderIdx = -1;
  let desigHeaderIdx = -1;

  for (let i = 0; i < values.length; i++) {
    const colA = cell(values[i], 0).toUpperCase();
    if (stateHeaderIdx === -1 && colA === "STATE_CODE") {
      stateHeaderIdx = i;
      continue;
    }
    if (colA === "DESIGNATION_CODE") {
      desigHeaderIdx = i;
      break;
    }
  }

  // Parse state rows dynamically from after State_Code header until first blank row or Designation_Code header
  if (stateHeaderIdx >= 0) {
    const headerRow = values[stateHeaderIdx] || [];
    const colIndex = (names: string[], fallback: number): number => {
      const idx = headerRow.findIndex((h) =>
        names.includes(String(h ?? "").trim().toUpperCase())
      );
      return idx >= 0 ? idx : fallback;
    };

    const iCode = colIndex(["STATE_CODE"], 0);
    const iName = colIndex(["STATE_NAME"], 1);
    const iScope = colIndex(["ACCESS_SCOPE"], 2);
    const iSecret = colIndex(["SECRET_STATE_CODE"], 3);
    const iHash = colIndex(["CODE_HASH_SHA256"], 4);
    const iStatus = colIndex(["STATUS"], 5);
    const iIssued = colIndex(["ISSUED_DATE"], 6);
    const iRotate = colIndex(["NEXT_ROTATION_DATE"], 7);

    const endIdx = desigHeaderIdx >= 0 ? desigHeaderIdx : values.length;
    for (let i = stateHeaderIdx + 1; i < endIdx; i++) {
      const row = values[i];
      const upperCode = cell(row, iCode).toUpperCase();
      if (!upperCode) {
        // Stop at the first blank gap row after state records begin
        if (records.length > 0) break;
        continue;
      }
      if (upperCode === "DESIGNATION_CODE") break;

      const scopeRaw = cell(row, iScope).toUpperCase();
      const scope: AccessScope =
        scopeRaw === "PM_CONSOLIDATED" || upperCode === "ALL"
          ? "PM_CONSOLIDATED"
          : "STATE_WORKSPACE";

      const secretVal = cell(row, iSecret);
      const isNumeric = secretVal.length > 0 ? /^\d+$/.test(secretVal) : true;

      records.push({
        stateCode: upperCode,
        stateName: cell(row, iName) || upperCode,
        accessScope: scope,
        secretStateCode: secretVal || undefined,
        codeHashSha256: cell(row, iHash) || undefined,
        status: (cell(row, iStatus) || "ACTIVE").toUpperCase(),
        issuedDate: cell(row, iIssued) || undefined,
        nextRotationDate: cell(row, iRotate) || undefined,
        inputMode: isNumeric ? "numeric" : "alphanumeric",
        expectedLength: secretVal.length > 0 ? secretVal.length : 6,
      });
    }
  }

  // Parse Designation_Options rows dynamically below the Designation_Code header
  if (desigHeaderIdx >= 0) {
    const headerRow = values[desigHeaderIdx] || [];
    const colIndex = (names: string[], fallback: number): number => {
      const idx = headerRow.findIndex((h) =>
        names.includes(String(h ?? "").trim().toUpperCase())
      );
      return idx >= 0 ? idx : fallback;
    };

    const iCode = colIndex(["DESIGNATION_CODE"], 0);
    const iLabel = colIndex(["DESIGNATION_LABEL", "LABEL"], 1);
    const iScope = colIndex(["DEFAULT_SCOPE", "ACCESS_SCOPE"], 2);

    for (let i = desigHeaderIdx + 1; i < values.length; i++) {
      const row = values[i];
      const upperCode = cell(row, iCode).toUpperCase();
      if (!upperCode) {
        if (designations.length > 0) break;
        continue;
      }
      if (!isAllowedDesignationCode(upperCode)) continue;

      const scopeRaw = cell(row, iScope).toUpperCase();
      const defaultScope: AccessScope =
        scopeRaw === "PM_CONSOLIDATED" || upperCode === "PM"
          ? "PM_CONSOLIDATED"
          : "STATE_WORKSPACE";

      designations.push({
        code: upperCode,
        label: cell(row, iLabel) || upperCode,
        defaultScope,
      });
    }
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
      const range = encodeURIComponent("_HHXR_Access_Codes!A1:J100");
      const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${range}`;
      const res = await googleApiFetch<{ values?: unknown[][] }>(url);
      const parsed = parseAccessCodesSheetRows(
        Array.isArray(res?.values) ? res.values : []
      );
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
      const inputMode: "numeric" | "alphanumeric" =
        raw.length > 0
          ? /^\d+$/.test(raw)
            ? "numeric"
            : "alphanumeric"
          : r.inputMode || "numeric";
      const expectedLength = raw.length > 0 ? raw.length : r.expectedLength || 6;

      return {
        stateCode: r.stateCode,
        stateName: r.stateName,
        accessScope: r.accessScope,
        inputMode,
        expectedLength,
      };
    })
    .sort((a, b) => {
      if (a.accessScope !== b.accessScope) {
        return a.accessScope === "STATE_WORKSPACE" ? -1 : 1;
      }
      return a.stateName.localeCompare(b.stateName);
    });

  const allowedDesignations: DesignationOption[] = designations.filter((d) =>
    isAllowedDesignationCode(d.code)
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
  submittedPasscode: string,
  designationCode?: string
): { valid: true; record: AccessCodeRecord } | { valid: false; reason: string } {
  const normalizedState = stateCode.trim().toUpperCase();
  const normalizedCode = submittedPasscode.replace(/\s+/g, "").toUpperCase();

  if (!normalizedState || !normalizedCode) {
    return { valid: false, reason: "MISSING_FIELDS" };
  }

  if (designationCode) {
    const scopeCheck = validateRoleScope(designationCode, normalizedState);
    if (!scopeCheck.ok) {
      return { valid: false, reason: scopeCheck.reason };
    }
  }

  const record = records.find((r) => r.stateCode.toUpperCase() === normalizedState);
  if (!record) {
    return { valid: false, reason: "STATE_NOT_FOUND" };
  }

  if (record.status.toUpperCase() !== "ACTIVE") {
    return { valid: false, reason: "STATE_INACTIVE" };
  }

  const storedHash =
    record.codeHashSha256 && /^[a-fA-F0-9]{64}$/.test(record.codeHashSha256.trim())
      ? record.codeHashSha256.trim().toLowerCase()
      : "";
  const secretHash = record.secretStateCode
    ? sha256Hex(record.secretStateCode.replace(/\s+/g, "").toUpperCase())
    : "";

  if (!storedHash && !secretHash) {
    return { valid: false, reason: "NO_CONFIGURED_CODE" };
  }

  const digest = sha256Hex(normalizedCode);

  if (storedHash && safeHexEqual(digest, storedHash)) {
    return { valid: true, record };
  }

  // Fallback when Secret_State_Code was rotated in Sheets without refreshing Code_Hash_SHA256
  if (secretHash && safeHexEqual(digest, secretHash)) {
    if (storedHash) {
      console.warn(
        `[HHXR_ACCESS_CODES] Code_Hash_SHA256 appears stale for state=${record.stateCode}; matched Secret_State_Code hash.`
      );
    }
    return { valid: true, record };
  }

  return { valid: false, reason: "INVALID_CODE" };
}

export function resolveSessionRole(
  record: AccessCodeRecord,
  designationCode: AllowedDesignationCode | string
): { role: HhxrRole; states: string[]; roleLabel: string; redirectUrl: string } {
  const desig = designationCode.trim().toUpperCase();

  if (
    desig === "PM" ||
    record.accessScope === "PM_CONSOLIDATED" ||
    record.stateCode === "ALL"
  ) {
    return {
      role: "PM",
      states: ["*"],
      roleLabel: "PROGRAM MANAGER",
      redirectUrl: "/dashboard/pm",
    };
  }

  const role: HhxrRole = desig === "ME" ? "ME" : "SPM";
  return {
    role,
    states: [record.stateCode],
    roleLabel: `${record.stateCode} · ${role}`,
    redirectUrl: `/dashboard/${record.stateCode}`,
  };
}
