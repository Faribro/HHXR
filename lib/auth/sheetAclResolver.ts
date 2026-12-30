import { getSharedDriveAccessToken } from "../googleDriveAuth.ts";
import { inferStateCode } from "../driveDiscovery.ts";
import { extractGoogleId, getEnvConfig } from "../env.ts";
import type { StateManifest } from "../../types/hhxr.ts";
import { formatDisplayEmail, signSelectorToken } from "./crypto.ts";
import type {
  AccessTier,
  CoincidenceStatus,
  Designation,
  DriveNormalizedRole,
  EditorDropdownOption,
  ResolvedEditorAcl,
} from "./types.ts";

interface RawDrivePermission {
  type?: string;
  role?: string;
  emailAddress?: string;
  deleted?: boolean;
  expirationTime?: string;
}

interface RawPermissionsResponse {
  nextPageToken?: string;
  permissions?: RawDrivePermission[];
}

interface SheetAclCacheEntry {
  fetchedAtMs: number;
  rolesByEmail: Map<string, DriveNormalizedRole>;
}

export interface AclFetchResult {
  designation: Designation;
  state: string | null;
  acls: ResolvedEditorAcl[];
  sheetLabels: {
    sheetA: string;
    sheetB: string | null;
  };
  cachedAtMs: number;
}

export interface SheetAclResolverDeps {
  fetchFn?: typeof fetch;
  getToken?: () => Promise<string>;
  getManifests?: () => Promise<StateManifest[]>;
  getPmSheetId?: () => string;
  nowMs?: () => number;
  sleepMs?: (ms: number) => Promise<void>;
  cacheTtlMs?: number;
  staleMaxMs?: number;
  pmAllowlistEmails?: string[];
  testSpmMap?: Record<string, string[]>;
  logger?: {
    warn: (msg: string) => void;
  };
}

const DEFAULT_CACHE_TTL_MS = 120_000;
const DEFAULT_MANIFEST_TTL_MS = 600_000; // 10 minutes (folder/sheet IDs rarely change)
const DEFAULT_STALE_MAX_MS = 300_000;
const BACKOFF_BASE_MS = [250, 750, 1750] as const;

export class AclResolverError extends Error {
  errorCode: string;
  httpStatus: number;
  retryable: boolean;

  constructor(
    message: string,
    options: { errorCode: string; httpStatus: number; retryable?: boolean }
  ) {
    super(message);
    this.name = "AclResolverError";
    this.errorCode = options.errorCode;
    this.httpStatus = options.httpStatus;
    this.retryable = Boolean(options.retryable);
  }
}

const ROLE_PRIORITY: Record<DriveNormalizedRole, number> = {
  owner: 4,
  writer: 3,
  commenter: 2,
  reader: 1,
  none: 0,
};

const g = globalThis as unknown as {
  __HHXR_ACL_CACHE__?: Map<string, SheetAclCacheEntry>;
  __HHXR_ACL_INFLIGHT__?: Map<string, Promise<Map<string, DriveNormalizedRole>>>;
  __HHXR_MANIFEST_CACHE__?: { fetchedAtMs: number; manifests: StateManifest[] };
  __HHXR_MANIFEST_INFLIGHT__?: Promise<StateManifest[]> | null;
};
if (!g.__HHXR_ACL_CACHE__) g.__HHXR_ACL_CACHE__ = new Map();
if (!g.__HHXR_ACL_INFLIGHT__) g.__HHXR_ACL_INFLIGHT__ = new Map();

/**
 * Lightweight parallel Drive-only state manifest discovery (~0.6s total for all 8 states).
 * Avoids opening spreadsheets or reading tab contents (which made cold ACL lookup take 80s+).
 */
async function discoverStateManifestsFast(
  deps?: SheetAclResolverDeps
): Promise<StateManifest[]> {
  const fetchFn = deps?.fetchFn ?? fetch;
  const getToken =
    deps?.getToken ??
    (() => getSharedDriveAccessToken(["https://www.googleapis.com/auth/drive.readonly"]));
  const token = await getToken();
  const rootId = getEnvConfig().statesRootFolderId;

  const foldersQ = `'${rootId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const foldersUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
    foldersQ
  )}&supportsAllDrives=true&includeItemsFromAllDrives=true&pageSize=100&fields=files(id,name)`;

  const foldersRes = await fetchFn(foldersUrl, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!foldersRes.ok) {
    throw new AclResolverError(
      `Drive folders.list HTTP ${foldersRes.status}`,
      {
        errorCode: foldersRes.status === 403 ? "ACL_UPSTREAM_FORBIDDEN" : "ACL_UPSTREAM_UNAVAILABLE",
        httpStatus: foldersRes.status === 403 ? 502 : 503,
        retryable: foldersRes.status >= 500 || foldersRes.status === 429,
      }
    );
  }
  const foldersData = (await foldersRes.json()) as {
    files?: Array<{ id: string; name: string }>;
  };
  const folders = foldersData.files || [];

  const manifests = await Promise.all(
    folders.map(async (f): Promise<StateManifest> => {
      const { code, name } = inferStateCode(f.name);
      const q = `'${f.id}' in parents and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`;
      const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
        q
      )}&supportsAllDrives=true&includeItemsFromAllDrives=true&pageSize=50&fields=files(id,name)`;
      const res = await fetchFn(url, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (!res.ok) {
        return {
          code,
          name,
          folderId: f.id,
          folderUrl: `https://drive.google.com/drive/folders/${f.id}`,
          pcTracker: null,
          spmTracker: null,
          status: "error",
          lastSyncedAt: null,
        };
      }
      const data = (await res.json()) as { files?: Array<{ id: string; name: string }> };
      const sheets = data.files || [];

      let pcSheet: { id: string; name: string } | null = null;
      let spmSheet: { id: string; name: string } | null = null;

      for (const s of sheets) {
        const lower = s.name.toLowerCase();
        if (lower.includes("patient_linelist") || lower.includes("_pc") || /\bpc\b/.test(lower)) {
          pcSheet = s;
        } else if (!spmSheet) {
          spmSheet = s;
        }
      }
      if (!pcSheet && sheets.length >= 2) {
        pcSheet = sheets.find((s) => s.id !== spmSheet?.id) || null;
      }

      return {
        code,
        name,
        folderId: f.id,
        folderUrl: `https://drive.google.com/drive/folders/${f.id}`,
        pcTracker: pcSheet
          ? { id: pcSheet.id, name: pcSheet.name, url: `https://docs.google.com/spreadsheets/d/${pcSheet.id}` }
          : null,
        spmTracker: spmSheet
          ? { id: spmSheet.id, name: spmSheet.name, url: `https://docs.google.com/spreadsheets/d/${spmSheet.id}` }
          : null,
        status: pcSheet && spmSheet ? "connected" : "partial",
        lastSyncedAt: new Date().toISOString(),
      };
    })
  );

  return manifests;
}

async function getManifestsCached(deps?: SheetAclResolverDeps): Promise<StateManifest[]> {
  if (deps?.getManifests) {
    return deps.getManifests();
  }
  const now = (deps?.nowMs ?? (() => Date.now()))();
  const existing = g.__HHXR_MANIFEST_CACHE__;
  if (existing && now - existing.fetchedAtMs < DEFAULT_MANIFEST_TTL_MS) {
    return existing.manifests;
  }
  if (g.__HHXR_MANIFEST_INFLIGHT__) {
    return g.__HHXR_MANIFEST_INFLIGHT__;
  }
  const p = discoverStateManifestsFast(deps)
    .then((manifests) => {
      g.__HHXR_MANIFEST_CACHE__ = { fetchedAtMs: Date.now(), manifests };
      return manifests;
    })
    .finally(() => {
      g.__HHXR_MANIFEST_INFLIGHT__ = null;
    });
  g.__HHXR_MANIFEST_INFLIGHT__ = p;
  return p;
}

export function normalizeDriveRole(raw?: string | null): DriveNormalizedRole {
  const r = String(raw || "").trim().toLowerCase();
  if (r === "owner" || r === "organizer" || r === "fileorganizer") return "owner";
  if (r === "writer" || r === "editor") return "writer";
  if (r === "commenter") return "commenter";
  if (r === "reader" || r === "viewer") return "reader";
  return "none";
}

export function isEditorRole(role: DriveNormalizedRole): boolean {
  return role === "owner" || role === "writer";
}

export function isViewerRole(role: DriveNormalizedRole): boolean {
  return role === "reader" || role === "commenter";
}

/**
 * App-only exclusion filter for robot/service accounts (NEVER modifies Drive ACLs).
 */
export function isExcludedServiceAccountEmail(email: string): boolean {
  const normalized = String(email || "").trim().toLowerCase();
  if (!normalized) return true;
  if (normalized.endsWith(".iam.gserviceaccount.com") || normalized.endsWith("gserviceaccount.com")) {
    return true;
  }
  if (normalized.includes("medical-migration")) {
    return true;
  }
  const envSa = [
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    process.env.GOOGLE_CLIENT_EMAIL,
  ]
    .map((v) => String(v || "").trim().toLowerCase())
    .filter(Boolean);
  if (envSa.includes(normalized)) return true;

  const extraPatterns = (process.env.AUTH_EXCLUDED_EMAIL_PATTERNS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return extraPatterns.some((pat) => normalized.includes(pat));
}

export function defaultPmSheetId(): string {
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

function getPmAllowlist(override?: string[]): Set<string> | null {
  const list =
    override ??
    (process.env.AUTH_PM_ALLOWLIST_EMAILS || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  if (list.length === 0) return null;
  return new Set(list.map((e) => e.trim().toLowerCase()));
}

/**
 * Parses optional `AUTH_TEST_SPM_MAP_JSON` (e.g. `{"faridsayyed1010@gmail.com":["JK"]}`)
 * so designated sandbox testers can sign in under `SPM` strictly locked to mapped state(s)
 * without altering real state SPM accounts or loosening `PM` read-only security.
 */
export function parseTestSpmMap(
  rawJson?: string | null,
  override?: Record<string, string[]>
): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  if (override) {
    for (const [k, v] of Object.entries(override)) {
      const email = String(k || "").trim().toLowerCase();
      if (!email || isExcludedServiceAccountEmail(email) || !Array.isArray(v)) continue;
      const set = new Set(v.map((s) => String(s || "").trim().toUpperCase()).filter(Boolean));
      if (set.size > 0) out.set(email, set);
    }
    return out;
  }
  const raw = String(rawJson ?? process.env.AUTH_TEST_SPM_MAP_JSON ?? "").trim();
  if (!raw) return out;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return out;
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const email = String(k || "").trim().toLowerCase();
      if (!email || isExcludedServiceAccountEmail(email) || !Array.isArray(v)) continue;
      const states = v
        .map((s) => String(s || "").trim().toUpperCase())
        .filter((s) => /^[A-Z]{2}$/.test(s));
      if (states.length > 0) {
        out.set(email, new Set(states));
      }
    }
  } catch {
    // Ignore malformed JSON cleanly (fail-closed)
  }
  return out;
}

/**
 * Pure Dual-Sheet Coincidence Matrix.
 * Evaluates normalized Drive roles for Sheet A (SPM/Linelist) & Sheet B (M&E/Tracker),
 * or PM master sheet for `PM`. Excludes pure non-editors.
 */
function roleToAccessTier(role: DriveNormalizedRole): AccessTier {
  if (isEditorRole(role)) return "EDITOR";
  if (isViewerRole(role)) return "VIEWER";
  return "NONE";
}

/**
 * Dual-Sheet ACL Coincidence Matrix.
 * Pass 39: By default, explicit user access (Editor or Viewer) on EITHER Sheet A
 * OR Sheet B is OTP-eligible while surfacing a drift warning and scoping `allowedSheetIds`
 * strictly to accessible sheets. Set `AUTH_REQUIRE_DUAL_SHEET_ACL=true` for strict both-sheet mode.
 */
export function evaluateDualSheetCoincidence(params: {
  designation: Designation;
  state: string | null;
  sheetAId: string;
  sheetBId: string | null;
  rolesA: Map<string, DriveNormalizedRole>;
  rolesB: Map<string, DriveNormalizedRole>;
  pmAllowlist?: Set<string> | null;
  allowPartialOtp?: boolean;
  requireDualSheet?: boolean;
  fetchedAtMs: number;
}): ResolvedEditorAcl[] {
  const {
    designation,
    state,
    sheetAId,
    sheetBId,
    rolesA,
    rolesB,
    pmAllowlist,
    fetchedAtMs,
  } = params;
  // Strict both-sheet fail-closed mode when explicitly enabled via env/param
  const requireDualSheet =
    params.requireDualSheet ??
    (params.allowPartialOtp !== undefined
      ? !params.allowPartialOtp
      : process.env.AUTH_REQUIRE_DUAL_SHEET_ACL === "true");

  const emails = new Set<string>([...rolesA.keys(), ...rolesB.keys()]);
  const results: ResolvedEditorAcl[] = [];

  for (const email of [...emails].sort()) {
    if (isExcludedServiceAccountEmail(email)) continue;

    const roleA = rolesA.get(email) ?? "none";
    const roleB = designation === "PM" ? "none" : rolesB.get(email) ?? "none";
    const sheetAAccess = roleToAccessTier(roleA);
    const sheetBAccess = designation === "PM" ? "NONE" : roleToAccessTier(roleB);
    const isEdA = sheetAAccess === "EDITOR";
    const isEdB = sheetBAccess === "EDITOR";
    const isViewA = sheetAAccess !== "NONE";
    const isViewB = sheetBAccess !== "NONE";

    if (designation === "PM") {
      if (!isViewA) continue;
      const allowlisted = !pmAllowlist || pmAllowlist.has(email);
      const coincidenceStatus: CoincidenceStatus = !allowlisted
        ? "MISSING_ON_PM_SHEET"
        : isEdA
        ? "RECONCILED_EDITOR"
        : "RECONCILED_VIEWER";
      results.push({
        email,
        designation,
        state: null,
        rolesOnSheetA: roleA,
        rolesOnSheetB: "none",
        sheetAAccess,
        sheetBAccess: "NONE",
        accessTier: "VIEWER",
        canWriteSheets: false,
        reconciled: allowlisted,
        coincidenceStatus,
        allowedSheetIds: allowlisted ? [sheetAId] : [],
        aclFetchedAtMs: fetchedAtMs,
      });
      continue;
    }

    // SPM / M&E: must have at least viewer role on Sheet A OR Sheet B
    if (!isViewA && !isViewB) continue;

    if (isEdA && isEdB) {
      results.push({
        email,
        designation,
        state,
        rolesOnSheetA: roleA,
        rolesOnSheetB: roleB,
        sheetAAccess,
        sheetBAccess,
        accessTier: "EDITOR",
        canWriteSheets: true,
        reconciled: true,
        coincidenceStatus: "RECONCILED_EDITOR",
        allowedSheetIds: sheetBId ? [sheetAId, sheetBId] : [sheetAId],
        aclFetchedAtMs: fetchedAtMs,
      });
      continue;
    }

    if (isViewA && isViewB) {
      results.push({
        email,
        designation,
        state,
        rolesOnSheetA: roleA,
        rolesOnSheetB: roleB,
        sheetAAccess,
        sheetBAccess,
        accessTier: isEdA || isEdB ? "VIEWER" : "VIEWER",
        canWriteSheets: false,
        reconciled: true,
        coincidenceStatus: "RECONCILED_VIEWER",
        allowedSheetIds: sheetBId ? [sheetAId, sheetBId] : [sheetAId],
        aclFetchedAtMs: fetchedAtMs,
      });
      continue;
    }

    // Present on only ONE sheet (drift partial): OTP-eligible by default unless strict dual-sheet enabled
    const missingSide: CoincidenceStatus = !isViewA
      ? "MISSING_ON_SHEET_A"
      : "MISSING_ON_SHEET_B";
    const eligible = !requireDualSheet;
    const accessibleIds: string[] = [];
    if (isViewA) accessibleIds.push(sheetAId);
    if (isViewB && sheetBId) accessibleIds.push(sheetBId);

    results.push({
      email,
      designation,
      state,
      rolesOnSheetA: roleA,
      rolesOnSheetB: roleB,
      sheetAAccess,
      sheetBAccess,
      accessTier: isEdA || isEdB ? "EDITOR" : "VIEWER",
      canWriteSheets: eligible && (isEdA || isEdB),
      reconciled: eligible,
      coincidenceStatus: missingSide,
      allowedSheetIds: eligible ? accessibleIds : [],
      aclFetchedAtMs: fetchedAtMs,
    });
  }

  return results;
}

export function buildCoincidenceWarning(acl: ResolvedEditorAcl): string | null {
  switch (acl.coincidenceStatus) {
    case "RECONCILED_EDITOR":
    case "RECONCILED_VIEWER":
      return null;
    case "DRIFT_PARTIAL":
      return acl.sheetAAccess === "NONE"
        ? "Sheet B only — missing access on Sheet A"
        : "Sheet A only — missing access on Sheet B";
    case "MISSING_ON_SHEET_A":
      return "Sheet B only — missing access on Sheet A";
    case "MISSING_ON_SHEET_B":
      return "Sheet A only — missing access on Sheet B";
    case "MISSING_ON_PM_SHEET":
      return "Not authorized for National PM scope.";
  }
}

export function toEditorDropdownOptions(
  acls: readonly ResolvedEditorAcl[],
  options?: { secret?: string; nowMs?: number }
): EditorDropdownOption[] {
  return acls
    .filter((acl) => !isExcludedServiceAccountEmail(acl.email))
    .map((acl) => ({
      selectorToken: signSelectorToken(
        {
          email: acl.email,
          designation: acl.designation,
          state: acl.state,
        },
        options
      ),
      displayEmail: formatDisplayEmail(acl.email),
      rolesOnSheetA: acl.rolesOnSheetA,
      rolesOnSheetB: acl.rolesOnSheetB,
      sheetAAccess: acl.sheetAAccess,
      sheetBAccess: acl.sheetBAccess,
      accessTier: acl.accessTier,
      canWriteSheets: acl.canWriteSheets,
      reconciled: acl.reconciled,
      coincidenceStatus: acl.coincidenceStatus,
      warningMessage: buildCoincidenceWarning(acl),
    }));
}

async function fetchSheetPermissionsWithRetry(
  sheetId: string,
  deps: Required<
    Pick<SheetAclResolverDeps, "fetchFn" | "getToken" | "nowMs" | "sleepMs" | "logger">
  >
): Promise<Map<string, DriveNormalizedRole>> {
  const rolesByEmail = new Map<string, DriveNormalizedRole>();
  let pageToken: string | undefined;
  let broadWarningLogged = false;
  const token = await deps.getToken();

  do {
    const qs = new URLSearchParams({
      supportsAllDrives: "true",
      pageSize: "100",
      fields: "nextPageToken,permissions(type,role,emailAddress,deleted,expirationTime)",
    });
    if (pageToken) qs.set("pageToken", pageToken);

    const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      sheetId
    )}/permissions?${qs.toString()}`;

    let data: RawPermissionsResponse | null = null;
    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= BACKOFF_BASE_MS.length; attempt++) {
      const res = await deps.fetchFn(url, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });

      if (res.ok) {
        data = (await res.json()) as RawPermissionsResponse;
        lastError = null;
        break;
      }

      if (res.status === 429 || res.status === 503 || res.status === 500) {
        lastError = new Error(`Drive permissions.list HTTP ${res.status}`);
        if (attempt < BACKOFF_BASE_MS.length) {
          const jitter = Math.floor(Math.random() * 120);
          await deps.sleepMs(BACKOFF_BASE_MS[attempt] + jitter);
          continue;
        }
        break;
      }

      // Non-retryable (403, 404, etc.) — never fall back to stale cache
      throw new AclResolverError(
        `Drive permissions.list non-retryable HTTP ${res.status}`,
        {
          errorCode: res.status === 403 ? "ACL_UPSTREAM_FORBIDDEN" : "ACL_UPSTREAM_ERROR",
          httpStatus: res.status === 403 ? 502 : 503,
          retryable: false,
        }
      );
    }

    if (lastError || !data) {
      throw new AclResolverError(lastError?.message || "Drive permissions.list failed", {
        errorCode: "ACL_UPSTREAM_UNAVAILABLE",
        httpStatus: 503,
        retryable: true,
      });
    }

    const now = deps.nowMs();
    for (const perm of data.permissions || []) {
      const pType = String(perm.type || "").trim().toLowerCase();
      if (pType === "domain" || pType === "anyone" || pType === "group") {
        if (!broadWarningLogged) {
          const safeRole = normalizeDriveRole(perm.role);
          deps.logger.warn(
            `[HHXR_ACL_DRIFT] Broad link-sharing detected (${pType}:${safeRole}); ignored for OTP login.`
          );
          broadWarningLogged = true;
        }
        continue;
      }
      if (pType !== "user") continue;
      if (perm.deleted === true) continue;

      if (perm.expirationTime) {
        const expMs = Date.parse(perm.expirationTime);
        if (Number.isFinite(expMs) && expMs <= now) continue;
      }

      const email = String(perm.emailAddress || "").trim().toLowerCase();
      if (!email || !email.includes("@")) continue;
      // Exclude robot service accounts from human OTP login dropdowns
      if (email.endsWith("gserviceaccount.com")) continue;

      const normalized = normalizeDriveRole(perm.role);
      const prev = rolesByEmail.get(email) ?? "none";
      if (ROLE_PRIORITY[normalized] > ROLE_PRIORITY[prev]) {
        rolesByEmail.set(email, normalized);
      }
    }

    pageToken = data.nextPageToken || undefined;
  } while (pageToken);

  return rolesByEmail;
}

export async function getSheetRolesCached(
  sheetId: string,
  deps?: SheetAclResolverDeps,
  options?: { forceRefresh?: boolean }
): Promise<{ roles: Map<string, DriveNormalizedRole>; fetchedAtMs: number }> {
  const cache = g.__HHXR_ACL_CACHE__!;
  const inflight = g.__HHXR_ACL_INFLIGHT__!;
  const nowMs = deps?.nowMs ?? (() => Date.now());
  const cacheTtlMs = deps?.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
  const staleMaxMs = deps?.staleMaxMs ?? DEFAULT_STALE_MAX_MS;
  const now = nowMs();

  const existing = cache.get(sheetId);
  if (!options?.forceRefresh && existing && now - existing.fetchedAtMs < cacheTtlMs) {
    return { roles: existing.rolesByEmail, fetchedAtMs: existing.fetchedAtMs };
  }

  let promise = inflight.get(sheetId);
  if (!promise) {
    const resolvedDeps = {
      fetchFn: deps?.fetchFn ?? fetch,
      getToken:
        deps?.getToken ??
        (() => getSharedDriveAccessToken(["https://www.googleapis.com/auth/drive.readonly"])),
      nowMs,
      sleepMs:
        deps?.sleepMs ?? ((ms: number) => new Promise((r) => setTimeout(r, ms))),
      logger: deps?.logger ?? { warn: (m: string) => console.warn(m) },
    };
    promise = fetchSheetPermissionsWithRetry(sheetId, resolvedDeps);
    inflight.set(sheetId, promise);
  }

  try {
    const roles = await promise;
    const fetchedAtMs = nowMs();
    cache.set(sheetId, { fetchedAtMs, rolesByEmail: roles });
    return { roles, fetchedAtMs };
  } catch (err) {
    const retryable = Boolean((err as { retryable?: boolean })?.retryable);
    if (retryable && existing && now - existing.fetchedAtMs <= staleMaxMs) {
      (deps?.logger ?? console).warn(
        "[HHXR_ACL] Serving bounded stale ACL cache after retryable Drive error."
      );
      return { roles: existing.rolesByEmail, fetchedAtMs: existing.fetchedAtMs };
    }
    throw err;
  } finally {
    inflight.delete(sheetId);
  }
}

export function clearSheetAclCache(): void {
  g.__HHXR_ACL_CACHE__?.clear();
  g.__HHXR_ACL_INFLIGHT__?.clear();
  g.__HHXR_MANIFEST_CACHE__ = undefined;
  g.__HHXR_MANIFEST_INFLIGHT__ = null;
}

export async function resolveEditorAcls(
  designation: Designation,
  stateCode: string | null,
  deps?: SheetAclResolverDeps,
  options?: { forceRefresh?: boolean }
): Promise<AclFetchResult> {
  if (designation === "PM") {
    const pmSheetId = (deps?.getPmSheetId ?? defaultPmSheetId)();
    const allowlistSet = getPmAllowlist(deps?.pmAllowlistEmails);

    if (!pmSheetId && (!allowlistSet || allowlistSet.size === 0)) {
      throw new AclResolverError("PM master sheet ID is not configured.", {
        errorCode: "PM_SHEET_UNCONFIGURED",
        httpStatus: 503,
      });
    }

    let acls: ResolvedEditorAcl[] = [];
    let fetchedAtMs = (deps?.nowMs ?? (() => Date.now()))();

    if (pmSheetId) {
      try {
        const res = await getSheetRolesCached(pmSheetId, deps, options);
        fetchedAtMs = res.fetchedAtMs;
        acls = evaluateDualSheetCoincidence({
          designation: "PM",
          state: null,
          sheetAId: pmSheetId,
          sheetBId: null,
          rolesA: res.roles,
          rolesB: new Map(),
          pmAllowlist: allowlistSet,
          fetchedAtMs,
        });
      } catch (err) {
        if (allowlistSet && allowlistSet.size > 0) {
          (deps?.logger ?? console).warn(
            "[HHXR_ACL] PM sheet ACL unreadable by runtime identity; falling back to AUTH_PM_ALLOWLIST_EMAILS."
          );
        } else if (err instanceof AclResolverError) {
          throw new AclResolverError(
            "PM sheet is not accessible to the runtime service account and AUTH_PM_ALLOWLIST_EMAILS is unset.",
            {
              errorCode: "PM_ACL_EMPTY",
              httpStatus: 503,
              retryable: false,
            }
          );
        } else {
          throw err;
        }
      }
    }

    // Ensure any explicitly configured AUTH_PM_ALLOWLIST_EMAILS are present
    if (allowlistSet && allowlistSet.size > 0) {
      const existingEmails = new Set(acls.map((a) => a.email));
      for (const email of [...allowlistSet].sort()) {
        if (isExcludedServiceAccountEmail(email) || existingEmails.has(email)) continue;
        acls.push({
          email,
          designation: "PM",
          state: null,
          rolesOnSheetA: "reader",
          rolesOnSheetB: "none",
          sheetAAccess: "VIEWER",
          sheetBAccess: "NONE",
          accessTier: "VIEWER",
          canWriteSheets: false,
          reconciled: true,
          coincidenceStatus: "RECONCILED_VIEWER",
          allowedSheetIds: pmSheetId ? [pmSheetId] : [],
          aclFetchedAtMs: fetchedAtMs,
        });
      }
    }

    if (acls.length === 0) {
      throw new AclResolverError(
        "No authorized PM editors found. Share the PM sheet with the runtime service account or configure AUTH_PM_ALLOWLIST_EMAILS.",
        {
          errorCode: "PM_ACL_EMPTY",
          httpStatus: 503,
          retryable: false,
        }
      );
    }

    return {
      designation: "PM",
      state: null,
      acls,
      sheetLabels: {
        sheetA: "PM Master Sheet",
        sheetB: null,
      },
      cachedAtMs: fetchedAtMs,
    };
  }

  const upperState = String(stateCode || "").trim().toUpperCase();
  if (!upperState || upperState === "ALL") {
    throw new AclResolverError("State code is required for SPM / M&E ACL lookup.", {
      errorCode: "INVALID_STATE",
      httpStatus: 400,
    });
  }

  const manifests = await getManifestsCached(deps);
  const manifest = manifests.find((m) => m.code.toUpperCase() === upperState);
  if (!manifest) {
    throw new AclResolverError(`State manifest not found for ${upperState}.`, {
      errorCode: "STATE_MANIFEST_NOT_FOUND",
      httpStatus: 400,
    });
  }
  const sheetA = manifest.spmTracker;
  const sheetB = manifest.pcTracker;
  if (!sheetA?.id || !sheetB?.id) {
    throw new AclResolverError(`Dual sheets incomplete for ${upperState}.`, {
      errorCode: "DUAL_SHEETS_INCOMPLETE",
      httpStatus: 503,
    });
  }

  const [resA, resB] = await Promise.all([
    getSheetRolesCached(sheetA.id, deps, options),
    getSheetRolesCached(sheetB.id, deps, options),
  ]);

  const fetchedAtMs = Math.min(resA.fetchedAtMs, resB.fetchedAtMs);
  const acls = evaluateDualSheetCoincidence({
    designation,
    state: upperState,
    sheetAId: sheetA.id,
    sheetBId: sheetB.id,
    rolesA: resA.roles,
    rolesB: resB.roles,
    fetchedAtMs,
  });

  // Safe SPM testing access: merge `AUTH_TEST_SPM_MAP_JSON` strictly for `SPM` and mapped state(s)
  if (designation === "SPM") {
    const testSpmMap = parseTestSpmMap(undefined, deps?.testSpmMap);
    const existingEmails = new Set(acls.map((a) => a.email));
    for (const [testEmail, allowedStates] of testSpmMap.entries()) {
      if (!allowedStates.has(upperState)) continue;
      if (existingEmails.has(testEmail)) {
        const idx = acls.findIndex((a) => a.email === testEmail);
        if (idx >= 0) {
          acls[idx] = {
            ...acls[idx]!,
            accessTier: "EDITOR",
            canWriteSheets: true,
            reconciled: true,
            coincidenceStatus: "RECONCILED_EDITOR",
            allowedSheetIds: [sheetA.id, sheetB.id],
          };
        }
      } else {
        acls.push({
          email: testEmail,
          designation: "SPM",
          state: upperState,
          rolesOnSheetA: "writer",
          rolesOnSheetB: "writer",
          sheetAAccess: "EDITOR",
          sheetBAccess: "EDITOR",
          accessTier: "EDITOR",
          canWriteSheets: true,
          reconciled: true,
          coincidenceStatus: "RECONCILED_EDITOR",
          allowedSheetIds: [sheetA.id, sheetB.id],
          aclFetchedAtMs: fetchedAtMs,
        });
      }
    }
  }

  return {
    designation,
    state: upperState,
    acls,
    sheetLabels: {
      sheetA: `${upperState} SPM / Linelist Sheet`,
      sheetB: `${upperState} M&E / Tracker Sheet`,
    },
    cachedAtMs: fetchedAtMs,
  };
}
