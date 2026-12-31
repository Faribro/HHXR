import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { AVAILABLE_YEARS, resolveAdjacentDay } from "./monthNav";
import {
  buildCompiledDashboardIndex,
  type CompiledDashboardIndex,
} from "./compiledIndex";
import type {
  DailyLinelistPayload,
  DayMilestoneBucket,
  FollowUpUpdatePayload,
  FollowUpUpdateResult,
  InmateRecord,
  MonthSummaryCard,
  PendingActionItem,
  PmSummaryPayload,
  StateManifest,
  StateMonthsPayload,
  StateSummaryRow,
  VertexCalendarPayload,
} from "@/types/hhxr";
import {
  appendAuditStamp,
  buildHeaderMap,
  computeCascadeKpis,
  computeHeatmapBuckets,
  deriveClinicalStatus,
  detectHeaderAndDataRows,
  getCellValue,
  mapTbType,
  normalizeCompositeJoinKey,
  normalizeInmateId,
  resolveHeaderRef,
  WHITELISTED_SPM_WRITE_FIELDS,
  type FieldKey,
  type HeaderMap,
  type IndexedSheetRow,
} from "./clinicalMapper";
import {
  formatAuditTimestampIst,
  formatIstTimestamp,
  formatMonthFull,
  formatMonthShort,
  formatOrdinalDate,
  getDaysInMonth,
  normalizeClinicalDateToIST,
  parseToIsoDate,
} from "./dateUtils";
import { buildDemoRecords, buildDemoStateManifests } from "./demoData";
import {
  discoverStateManifests,
  isDummyTestRow,
  isMonthlyTabName,
  isSpmLinelistTabName,
} from "./driveDiscovery";
import { getEnvConfig } from "./env";
import {
  classifyGoogleFetchError,
  googleApiFetch,
  isRetryableGoogleError,
  type GoogleErrorCode,
} from "./googleAuth";

interface SheetMetadataResponse {
  sheets?: Array<{
    properties?: {
      sheetId?: number;
      title?: string;
      gridProperties?: { rowCount?: number };
    };
  }>;
}

interface SheetValuesResponse {
  range?: string;
  values?: string[][];
}

interface CachedStateData {
  manifest: StateManifest;
  records: InmateRecord[];
  spmHeaderMap: HeaderMap;
  spmTabName: string | null;
}

interface EngineCache {
  states: Map<string, CachedStateData>;
  dataSource: "sheets" | "snapshot" | "demo";
  lastSyncedAt: string | null;
  expiresAt: number;
  lastError?: string;
}

export type EngineReadSource = "mem" | "snapshot" | "live";

interface GlobalEngineStore {
  memoryCache: EngineCache | null;
  compiledIndex: CompiledDashboardIndex | null;
  compiledExpiresAt: number;
  lastReadSource: EngineReadSource;
  inFlightSync: Promise<EngineCache> | null;
  lastManualRefreshAt: number;
  bootWarmupStarted: boolean;
}

const SOFT_TTL_MS = 3 * 60 * 1000; // 3 minutes soft SWR TTL
const MANUAL_REFRESH_COOLDOWN_MS = 30_000;

const g = globalThis as unknown as { __HHXR_ENGINE_STORE__?: GlobalEngineStore };
if (!g.__HHXR_ENGINE_STORE__) {
  g.__HHXR_ENGINE_STORE__ = {
    memoryCache: null,
    compiledIndex: null,
    compiledExpiresAt: 0,
    lastReadSource: "live",
    inFlightSync: null,
    lastManualRefreshAt: 0,
    bootWarmupStarted: false,
  };
}
const store = g.__HHXR_ENGINE_STORE__;

function getCompiledSnapshotPath(): string {
  if (process.env.NODE_ENV === "production" || process.env.K_SERVICE) {
    return "/tmp/hhxr-compiled-index.json";
  }
  return path.join(process.cwd(), ".hhxr-cache", "compiled-index.json");
}

function tryLoadCompiledSnapshotFromDisk(): CompiledDashboardIndex | null {
  try {
    const filePath = getCompiledSnapshotPath();
    if (!existsSync(filePath)) return null;
    const raw = readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as CompiledDashboardIndex;
    if (parsed && parsed.version === 1 && parsed.pmByYear && parsed.calendarByKey) {
      return parsed;
    }
  } catch {
    // ignore corrupt/unreadable snapshot and rebuild cleanly
  }
  return null;
}

function trySaveCompiledSnapshotToDisk(index: CompiledDashboardIndex): void {
  try {
    const filePath = getCompiledSnapshotPath();
    const dir = path.dirname(filePath);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(filePath, JSON.stringify(index), "utf8");
  } catch {
    // best-effort local/tmp cache only
  }
}

export function getEngineDiagnostics(): {
  source: EngineReadSource;
  totalRecords: number;
  stateCount: number;
  compileDurationMs: number;
  lastSyncedAt: string | null;
  lastError: string | null;
  hasWarmIndex: boolean;
} {
  return {
    source: store.lastReadSource,
    totalRecords: store.compiledIndex?.totalRecords ?? 0,
    stateCount: store.compiledIndex?.stateCount ?? 0,
    compileDurationMs: store.compiledIndex?.compileDurationMs ?? 0,
    lastSyncedAt: store.compiledIndex?.lastSyncedAt ?? store.memoryCache?.lastSyncedAt ?? null,
    lastError: store.memoryCache?.lastError ?? null,
    hasWarmIndex: Boolean(store.compiledIndex),
  };
}

function parseGcsUri(uri: string): { bucket: string; object: string } | null {
  const match = uri.match(/^gs:\/\/([^/]+)\/(.+)$/);
  if (!match) return null;
  return { bucket: match[1], object: match[2] };
}

interface SheetTableData {
  tabName: string;
  headers: string[];
  rows: IndexedSheetRow[];
  /** Optional per-row source tab name when merging multiple tabs (e.g. Phase 1st + Phase 2nd SPM Linelist). */
  rowTabNames?: Map<number, string>;
  /** Map of tab title -> Google Sheets numeric gid for exact row deep-links. */
  tabGids?: Map<string, number>;
}

async function fetchTabTable(
  spreadsheetId: string,
  tabName: string,
  knownGid?: number
): Promise<SheetTableData> {
  const encodedRange = encodeURIComponent(`'${tabName}'!A1:AZ`);
  const data = await googleApiFetch<SheetValuesResponse>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodedRange}?valueRenderOption=FORMATTED_VALUE`
  );
  const detected = detectHeaderAndDataRows(data.values || []);
  const tabGids = new Map<string, number>();
  if (typeof knownGid === "number" && Number.isFinite(knownGid)) {
    tabGids.set(tabName, knownGid);
  }
  return {
    tabName,
    headers: detected.headers,
    rows: detected.rows,
    tabGids,
  };
}

/**
 * Reads ALL valid monthly tabs (`Jan 26`, `Feb 26`, etc.) in the PC Tracker
 * using a SINGLE `values:batchGet` request (1 quota unit instead of 17!).
 */
async function fetchAllPcTabs(spreadsheetId: string): Promise<SheetTableData | null> {
  const meta = await googleApiFetch<SheetMetadataResponse>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties(sheetId,title,gridProperties.rowCount)`
  );
  const sheets = meta.sheets || [];
  const tabGids = new Map<string, number>();
  const titles: string[] = [];
  for (const s of sheets) {
    const t = s.properties?.title || "";
    if (!t) continue;
    titles.push(t);
    if (typeof s.properties?.sheetId === "number") {
      tabGids.set(t, s.properties.sheetId);
    }
  }
  if (titles.length === 0) return null;

  const monthlyTabs = titles.filter((t) => isMonthlyTabName(t));
  const tabsToRead = monthlyTabs.length > 0 ? monthlyTabs : [titles[0]];

  const params = new URLSearchParams({
    valueRenderOption: "FORMATTED_VALUE",
  });
  for (const tab of tabsToRead) {
    params.append("ranges", `'${tab}'!A1:AZ`);
  }

  const batchRes = await googleApiFetch<{ valueRanges?: Array<{ range?: string; values?: string[][] }> }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchGet?${params.toString()}`
  );

  let mergedHeaders: string[] = [];
  const mergedRows: IndexedSheetRow[] = [];
  const rowTabNames = new Map<number, string>();
  const valueRanges = batchRes.valueRanges || [];

  for (let tIdx = 0; tIdx < valueRanges.length; tIdx += 1) {
    const tabTitle = tabsToRead[tIdx] || tabsToRead[0]!;
    const detected = detectHeaderAndDataRows(valueRanges[tIdx]?.values || []);
    if (detected.headers.length > mergedHeaders.length) {
      mergedHeaders = detected.headers;
    }
    for (const row of detected.rows) {
      rowTabNames.set(mergedRows.length, tabTitle);
      mergedRows.push(row);
    }
  }

  return {
    tabName: tabsToRead.join(", "),
    headers: mergedHeaders,
    rows: mergedRows,
    rowTabNames,
    tabGids,
  };
}

/**
 * Reads ALL SPM Linelist tabs in a state workbook (e.g. `Phase 1st SPM Linelist` AND
 * `Phase 2nd SPM Linelist New`) using a single `values:batchGet` call while skipping raw
 * screening tabs (`Phase 1 data` / `Phase 2 data`) and helper tabs.
 */
async function fetchSpmLinelistTab(
  spreadsheetId: string,
  preferredTab?: string
): Promise<SheetTableData> {
  const meta = await googleApiFetch<SheetMetadataResponse>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties(sheetId,title,gridProperties.rowCount)`
  );

  const sheets = meta.sheets || [];
  if (sheets.length === 0) {
    return { tabName: "SPM Linelist", headers: [], rows: [], tabGids: new Map() };
  }

  const tabGids = new Map<string, number>();
  for (const s of sheets) {
    const t = s.properties?.title || "";
    if (t && typeof s.properties?.sheetId === "number") {
      tabGids.set(t, s.properties.sheetId);
    }
  }

  const allSpmTabs = sheets
    .map((s) => s.properties?.title || "")
    .filter((t) => Boolean(t) && isSpmLinelistTabName(t));

  let tabsToRead: string[];
  if (allSpmTabs.length > 0) {
    tabsToRead = allSpmTabs;
  } else if (preferredTab) {
    tabsToRead = [preferredTab];
  } else {
    const fallback = sheets.find((s) =>
      /linelist|follow|master|tracker/i.test(s.properties?.title || "")
    );
    tabsToRead = [fallback?.properties?.title || sheets[0].properties?.title || "Sheet1"];
  }

  if (tabsToRead.length === 1) {
    const onlyTab = tabsToRead[0]!;
    const single = await fetchTabTable(spreadsheetId, onlyTab, tabGids.get(onlyTab));
    const rowTabNames = new Map<number, string>();
    for (let i = 0; i < single.rows.length; i += 1) {
      rowTabNames.set(i, onlyTab);
    }
    return { ...single, rowTabNames, tabGids };
  }

  const params = new URLSearchParams({
    valueRenderOption: "FORMATTED_VALUE",
  });
  for (const tab of tabsToRead) {
    params.append("ranges", `'${tab}'!A1:AZ`);
  }

  const batchRes = await googleApiFetch<{ valueRanges?: Array<{ range?: string; values?: string[][] }> }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchGet?${params.toString()}`
  );

  let mergedHeaders: string[] = [];
  const mergedRows: IndexedSheetRow[] = [];
  const rowTabNames = new Map<number, string>();
  const valueRanges = batchRes.valueRanges || [];

  for (let tIdx = 0; tIdx < valueRanges.length; tIdx += 1) {
    const tabTitle = tabsToRead[tIdx] || tabsToRead[0]!;
    const detected = detectHeaderAndDataRows(valueRanges[tIdx]?.values || []);
    if (detected.headers.length > mergedHeaders.length) {
      mergedHeaders = detected.headers;
    }
    for (const row of detected.rows) {
      rowTabNames.set(mergedRows.length, tabTitle);
      mergedRows.push(row);
    }
  }

  return {
    tabName: tabsToRead.join(", "),
    headers: mergedHeaders,
    rows: mergedRows,
    rowTabNames,
    tabGids,
  };
}

function joinStateSheets(
  manifest: StateManifest,
  pcData: SheetTableData | null,
  spmData: SheetTableData | null
): CachedStateData {
  const pcHeaderMap = pcData ? buildHeaderMap(pcData.headers) : new Map();
  const spmHeaderMap = spmData ? buildHeaderMap(spmData.headers) : new Map();

  // Index SPM & M&E rows by primary normalized Unique ID + secondary composite key
  const spmById = new Map<string, { entry: IndexedSheetRow; tabName: string; mergedIdx: number }>();
  const spmByComposite = new Map<string, { entry: IndexedSheetRow; tabName: string; mergedIdx: number }>();
  const matchedSpmMergedIdx = new Set<number>();

  if (spmData) {
    for (let mIdx = 0; mIdx < spmData.rows.length; mIdx += 1) {
      const entry = spmData.rows[mIdx]!;
      const pName = getCellValue(entry.row, spmHeaderMap, "patientName");
      const rawId = getCellValue(entry.row, spmHeaderMap, "inmateId");
      if (isDummyTestRow(pName, rawId)) continue;
      const tabName = spmData.rowTabNames?.get(mIdx) || spmData.tabName;
      const id = normalizeInmateId(rawId);
      if (id && !spmById.has(id)) {
        spmById.set(id, { entry, tabName, mergedIdx: mIdx });
      }
      const compKey = normalizeCompositeJoinKey(
        pName,
        getCellValue(entry.row, spmHeaderMap, "prisonFacility"),
        parseToIsoDate(getCellValue(entry.row, spmHeaderMap, "cxrDate"))
      );
      if (compKey && !spmByComposite.has(compKey)) {
        spmByComposite.set(compKey, { entry, tabName, mergedIdx: mIdx });
      }
    }
  }

  const records: InmateRecord[] = [];
  const seenIds = new Set<string>();

  const buildFromJoined = (
    inmateId: string,
    pcRow: string[] | null,
    spmRow: string[] | null,
    spmRowIndex: number | null,
    spmSourceTab: string | null,
    pcRowIndex: number | null = null,
    pcSourceTab: string | null = null
  ): InmateRecord => {
    const getPc = (field: FieldKey) => (pcRow ? getCellValue(pcRow, pcHeaderMap, field) : "");
    const getSpm = (field: FieldKey) => (spmRow ? getCellValue(spmRow, spmHeaderMap, field) : "");

    const rawDate = getPc("cxrDate") || getSpm("cxrDate");
    const cxrDate = parseToIsoDate(rawDate) || "";
    const cxrResultRaw = getPc("cxrResult") || getSpm("cxrResult");
    const cxrResult: InmateRecord["cxrResult"] =
      /suspected tb case|presumptive|suspect|abnormal|tb/i.test(cxrResultRaw)
        ? "Presumptive"
        : /normal/i.test(cxrResultRaw)
        ? "Normal"
        : cxrResultRaw
        ? "Other"
        : "Pending";

    const driveFlag = getPc("hasDriveReady") || getSpm("hasDriveReady");
    const hasDriveReady = driveFlag
      ? /yes|true|both|ready|1|verified/i.test(driveFlag)
      : true;

    const referralStatus = getSpm("referralStatus");
    const referralFacility = getSpm("referralFacility");
    const referralDate = parseToIsoDate(getSpm("referralDate")) || getSpm("referralDate");
    const testMethod = getSpm("testMethod");
    const tbDiagnosedRaw = getSpm("tbDiagnosed");
    const testResult = tbDiagnosedRaw || getSpm("testResult");
    const tbType = mapTbType(getSpm("tbType"));
    const diagnosisDate = parseToIsoDate(getSpm("diagnosisDate")) || getSpm("diagnosisDate");
    const hivStatus = getSpm("hivStatus");
    const labNumber = getSpm("labNumber");
    const tbTreatmentDate = parseToIsoDate(getSpm("tbTreatmentDate")) || getSpm("tbTreatmentDate");
    const tbTreatmentStatus =
      getSpm("tbTreatmentStatus") || (tbTreatmentDate ? "Initiated / On Treatment" : "");
    const tbTreatmentFacility = getSpm("tbTreatmentFacility");
    const tbRegimen = getSpm("tbRegimen");
    const weightBand = getSpm("weightBand");
    const dotsProvider = getSpm("dotsProvider");
    const nikshayId = getSpm("nikshayId");
    const artStatus = getSpm("artStatus");
    const artDate = parseToIsoDate(getSpm("artDate")) || getSpm("artDate");
    const artFacility = getSpm("artFacility");
    const artRegimen = getSpm("artRegimen");

    const derived = deriveClinicalStatus({
      cxrResult: cxrResultRaw || cxrResult,
      referralStatus,
      referralFacility,
      referralDate,
      testResult,
      diagnosisDate,
      nikshayId,
      hivStatus,
      tbTreatmentStatus,
      tbTreatmentDate,
      artStatus,
      artDate,
    });

    const diagParts: string[] = [];
    if (derived.isTbDiagnosed) diagParts.push(tbType ? `TB+ (${tbType})` : "TB+");
    if (derived.isHivPositive) diagParts.push("HIV+");
    const diagnosisResult = diagParts.join(" & ") || (testResult ? testResult : "");

    return {
      inmateId,
      normalizedId: normalizeInmateId(inmateId),
      stateCode: manifest.code,
      stateName: manifest.name,
      patientName: getPc("patientName") || getSpm("patientName") || inmateId,
      age: getPc("age") || getSpm("age"),
      sex: getPc("sex") || getSpm("sex"),
      prisonFacility: getPc("prisonFacility") || getSpm("prisonFacility"),
      district: getPc("district") || getSpm("district"),
      cxrDate,
      cxrDateDisplay: cxrDate ? formatOrdinalDate(cxrDate) : rawDate || "Undated",
      cxrResult,
      hasDriveReady,
      referralStatus,
      referralFacility,
      referralDate,
      testMethod,
      testResult,
      tbDiagnosed: tbDiagnosedRaw,
      tbType,
      diagnosisResult,
      diagnosisDate,
      hivStatus,
      labNumber,
      tbTreatmentStatus,
      tbTreatmentDate,
      treatmentCompletionDate: parseToIsoDate(getSpm("treatmentCompletionDate")) || getSpm("treatmentCompletionDate"),
      registrationDate: parseToIsoDate(getSpm("registrationDate")) || getSpm("registrationDate"),
      tbTreatmentFacility,
      tbRegimen,
      weightBand,
      dotsProvider,
      nikshayId,
      artStatus,
      artNumber: getSpm("artNumber"),
      artDate,
      artFacility,
      artRegimen,
      remarks: getSpm("remarks"),
      clinicalNotes: getSpm("additionalNotes") || getSpm("clinicalNotes") || getSpm("remarks"),
      updatedBy: getSpm("updatedBy"),
      updatedAt: getSpm("updatedAt"),
      inmateType: getPc("inmateType") || getSpm("inmateType"),
      pcSheetRowIndex: pcRowIndex,
      pcTabName: pcSourceTab || null,
      pcTabGid: pcSourceTab ? (pcData?.tabGids?.get(pcSourceTab) ?? null) : null,
      spmSheetRowIndex: spmRowIndex,
      spmTabName: spmSourceTab || spmData?.tabName || null,
      spmTabGid:
        (spmSourceTab ? spmData?.tabGids?.get(spmSourceTab) : undefined) ??
        (spmData?.tabName ? spmData?.tabGids?.get(spmData.tabName) : undefined) ??
        null,
      ...derived,
    };
  };

  if (pcData) {
    for (let pIdx = 0; pIdx < pcData.rows.length; pIdx += 1) {
      const entry = pcData.rows[pIdx]!;
      const inmateId = getCellValue(entry.row, pcHeaderMap, "inmateId");
      const pName = getCellValue(entry.row, pcHeaderMap, "patientName");
      if (isDummyTestRow(pName, inmateId)) continue;
      const norm = normalizeInmateId(inmateId);
      if (!norm || seenIds.has(norm)) continue;
      seenIds.add(norm);

      let spmMatch = spmById.get(norm);
      if (!spmMatch) {
        const compKey = normalizeCompositeJoinKey(
          pName,
          getCellValue(entry.row, pcHeaderMap, "prisonFacility"),
          parseToIsoDate(getCellValue(entry.row, pcHeaderMap, "cxrDate"))
        );
        if (compKey) spmMatch = spmByComposite.get(compKey);
      }

      if (spmMatch) {
        matchedSpmMergedIdx.add(spmMatch.mergedIdx);
      }

      const pcTabName = pcData.rowTabNames?.get(pIdx) || pcData.tabName;
      records.push(
        buildFromJoined(
          inmateId,
          entry.row,
          spmMatch?.entry.row || null,
          spmMatch?.entry.sheetRowIndex ?? null,
          spmMatch?.tabName ?? null,
          entry.sheetRowIndex,
          pcTabName
        )
      );
    }
  }

  // Union join: retain ALL unmatched SPM Linelist rows across Phase 1 + Phase 2 tabs
  if (spmData) {
    for (let mIdx = 0; mIdx < spmData.rows.length; mIdx += 1) {
      if (matchedSpmMergedIdx.has(mIdx)) continue;
      const entry = spmData.rows[mIdx]!;
      const pName = getCellValue(entry.row, spmHeaderMap, "patientName");
      const rawId = getCellValue(entry.row, spmHeaderMap, "inmateId");
      if (isDummyTestRow(pName, rawId)) continue;
      const tabName = spmData.rowTabNames?.get(mIdx) || spmData.tabName;
      const fallbackId = rawId || `SPM-ROW-${entry.sheetRowIndex}`;
      const norm = normalizeInmateId(fallbackId);
      if (seenIds.has(norm)) continue;
      seenIds.add(norm);
      records.push(
        buildFromJoined(fallbackId, null, entry.row, entry.sheetRowIndex, tabName)
      );
    }
  }

  return {
    manifest: {
      ...manifest,
      pcTracker: manifest.pcTracker
        ? { ...manifest.pcTracker, tabName: pcData?.tabName }
        : null,
      spmTracker: manifest.spmTracker
        ? { ...manifest.spmTracker, tabName: spmData?.tabName }
        : null,
      lastSyncedAt: new Date().toISOString(),
    },
    records,
    spmHeaderMap,
    spmTabName: spmData?.tabName || null,
  };
}

async function tryLoadSnapshotFromGcs(): Promise<EngineCache | null> {
  const env = getEnvConfig();
  const parsed = parseGcsUri(env.snapshotGcsUri);
  if (!parsed) return null;

  try {
    const url = `https://storage.googleapis.com/storage/v1/b/${parsed.bucket}/o/${encodeURIComponent(parsed.object)}?alt=media`;
    const { getAccessToken } = await import("./googleAuth");
    const token = await getAccessToken();
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    const json = JSON.parse(gunzipSync(buf).toString("utf8")) as {
      lastSyncedAt: string;
      states: Array<{
        manifest: StateManifest;
        records: InmateRecord[];
        spmTabName: string | null;
        spmHeaders: Array<[string, { colIndex: number; colLetter: string; rawHeader: string }]>;
      }>;
    };

    const states = new Map<string, CachedStateData>();
    for (const s of json.states || []) {
      states.set(s.manifest.code.toUpperCase(), {
        manifest: s.manifest,
        records: s.records,
        spmTabName: s.spmTabName,
        spmHeaderMap: new Map(s.spmHeaders || []),
      });
    }

    return {
      states,
      dataSource: "snapshot",
      lastSyncedAt: json.lastSyncedAt,
      expiresAt: Date.now() + env.sheetsCacheTtlMs,
    };
  } catch {
    return null;
  }
}

async function trySaveSnapshotToGcs(cache: EngineCache): Promise<void> {
  const env = getEnvConfig();
  const parsed = parseGcsUri(env.snapshotGcsUri);
  if (!parsed || cache.dataSource === "demo") return;

  try {
    const payload = {
      lastSyncedAt: cache.lastSyncedAt,
      states: Array.from(cache.states.values()).map((s) => ({
        manifest: s.manifest,
        records: s.records,
        spmTabName: s.spmTabName,
        spmHeaders: Array.from(s.spmHeaderMap.entries()),
      })),
    };
    const gz = gzipSync(Buffer.from(JSON.stringify(payload), "utf8"));
    const { getAccessToken } = await import("./googleAuth");
    const token = await getAccessToken();
    const url = `https://storage.googleapis.com/upload/storage/v1/b/${parsed.bucket}/o?uploadType=media&name=${encodeURIComponent(parsed.object)}`;
    await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/gzip",
      },
      body: gz,
    });
  } catch (err) {
    console.warn("[HHXR_SNAPSHOT] Failed to persist GCS snapshot:", err);
  }
}

function buildDemoCache(): EngineCache {
  const env = getEnvConfig();
  const manifests = buildDemoStateManifests();
  const demoRecords = buildDemoRecords();
  const states = new Map<string, CachedStateData>();
  const now = new Date().toISOString();

  for (const manifest of manifests) {
    states.set(manifest.code.toUpperCase(), {
      manifest,
      records: demoRecords[manifest.code] || [],
      spmHeaderMap: new Map(),
      spmTabName: "FollowUp",
    });
  }

  return {
    states,
    dataSource: "demo",
    lastSyncedAt: now,
    expiresAt: Date.now() + env.sheetsCacheTtlMs,
  };
}

export function resolveStateSyncFallback(
  prev: CachedStateData | undefined,
  manifest: StateManifest,
  err: unknown
): { state: CachedStateData; errorCode: GoogleErrorCode; staleServed: boolean } {
  const errMsg = err instanceof Error ? err.message : "Sheet sync failed";
  const errorCode = classifyGoogleFetchError(err);
  if (prev && prev.records.length > 0) {
    return {
      state: {
        ...prev,
        manifest: {
          ...prev.manifest,
          status: "partial",
          error: errMsg,
          errorCode,
          stale: true,
        },
      },
      errorCode,
      staleServed: true,
    };
  }
  return {
    state: {
      manifest: {
        ...manifest,
        status: "error",
        error: errMsg,
        errorCode,
        stale: false,
      },
      records: [],
      spmHeaderMap: new Map(),
      spmTabName: null,
    },
    errorCode,
    staleServed: false,
  };
}

export async function syncLiveSheets(force = false): Promise<EngineCache> {
  const env = getEnvConfig();
  if (!force && store.memoryCache && store.memoryCache.expiresAt > Date.now()) {
    return store.memoryCache;
  }

  if (store.inFlightSync) return store.inFlightSync;

  store.inFlightSync = (async () => {
    try {
      if (!force && !store.memoryCache) {
        const snap = await tryLoadSnapshotFromGcs();
        if (snap && snap.states.size > 0) {
          store.memoryCache = snap;
          const idx = buildCompiledDashboardIndex(snap.states.values(), snap.dataSource, snap.lastSyncedAt);
          store.compiledIndex = idx;
          store.compiledExpiresAt = Date.now() + SOFT_TTL_MS;
          store.lastReadSource = "snapshot";
          trySaveCompiledSnapshotToDisk(idx);
          return snap;
        }
      }

      const manifests = await discoverStateManifests();
      const states = new Map<string, CachedStateData>();
      let hadStateErrors = false;

      // Process 2 states at a time with exponential backoff retry on transient 429/5xx/timeout/network drops
      const CONCURRENCY = 2;
      for (let i = 0; i < manifests.length; i += CONCURRENCY) {
        const batch = manifests.slice(i, i + CONCURRENCY);
        await Promise.all(
          batch.map(async (manifest) => {
            const code = manifest.code.toUpperCase();
            let lastErr: unknown = null;
            for (let attempt = 0; attempt < 3; attempt++) {
              try {
                const pcData = manifest.pcTracker
                  ? await fetchAllPcTabs(manifest.pcTracker.id)
                  : null;
                const spmData =
                  manifest.spmTracker && manifest.spmTracker.id !== manifest.pcTracker?.id
                    ? await fetchSpmLinelistTab(manifest.spmTracker.id, manifest.spmTracker.tabName)
                    : pcData;
                states.set(code, joinStateSheets(manifest, pcData, spmData));
                lastErr = null;
                break;
              } catch (err) {
                lastErr = err;
                if (attempt < 2 && isRetryableGoogleError(err)) {
                  await new Promise((r) =>
                    setTimeout(r, 1500 * Math.pow(2, attempt) + Math.floor(Math.random() * 400))
                  );
                  continue;
                }
                break;
              }
            }
            if (lastErr) {
              hadStateErrors = true;
              const prev = store.memoryCache?.states.get(code);
              const fallback = resolveStateSyncFallback(prev, manifest, lastErr);
              states.set(code, fallback.state);
              console.warn(
                JSON.stringify({
                  event: "hhxr_state_sync_failed",
                  stateCode: code,
                  errorCode: fallback.errorCode,
                  staleServed: fallback.staleServed,
                  timestamp: new Date().toISOString(),
                })
              );
            }
          })
        );
      }

      const syncedAt = new Date().toISOString();
      const next: EngineCache = {
        states,
        dataSource: "sheets",
        lastSyncedAt: syncedAt,
        // Fast 30s retry when any state errored; full cache TTL only on clean 8/8 sync
        expiresAt: Date.now() + (hadStateErrors ? 30_000 : env.sheetsCacheTtlMs),
      };
      store.memoryCache = next;

      // Single-pass O(1) index build once per sync
      const compiled = buildCompiledDashboardIndex(states.values(), "sheets", syncedAt);
      store.compiledIndex = compiled;
      store.compiledExpiresAt = Date.now() + (hadStateErrors ? 30_000 : SOFT_TTL_MS);
      store.lastReadSource = "live";

      if (!hadStateErrors) {
        trySaveCompiledSnapshotToDisk(compiled);
        void trySaveSnapshotToGcs(next);
      }
      return next;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (process.env.NODE_ENV === "production") {
        console.error("[HHXR_ENGINE] Live Drive/Sheets sync failed:", msg);
      } else {
        console.warn("[HHXR_ENGINE] Local dev fallback (no GCP ADC configured):", msg);
      }
      if (store.memoryCache) return { ...store.memoryCache, lastError: msg };
      if (process.env.NODE_ENV === "production" && process.env.HHXR_ALLOW_DEMO_FALLBACK !== "true") {
        throw new Error(`Live Google Drive/Sheets sync failed: ${msg}`);
      }
      const demo = buildDemoCache();
      const demoIdx = buildCompiledDashboardIndex(demo.states.values(), "demo", demo.lastSyncedAt);
      store.memoryCache = { ...demo, lastError: msg };
      store.compiledIndex = demoIdx;
      store.compiledExpiresAt = Date.now() + SOFT_TTL_MS;
      store.lastReadSource = "mem";
      return store.memoryCache;
    } finally {
      store.inFlightSync = null;
    }
  })();

  return store.inFlightSync;
}

/** Fire-and-forget deduplicated background SWR refresh (never blocks user clicks). */
export function triggerBackgroundSync(force = false): void {
  if (store.inFlightSync) return;
  void syncLiveSheets(force).catch((err) => {
    console.warn("[HHXR_ENGINE] Background SWR sync failed:", err instanceof Error ? err.message : String(err));
  });
}

/** Manual force-sync gated by >= 30s cooldown. */
export async function forceRefreshWithCooldown(): Promise<{
  triggered: boolean;
  cooldownRemainingSec: number;
  diagnostics: ReturnType<typeof getEngineDiagnostics>;
}> {
  const now = Date.now();
  const elapsed = now - store.lastManualRefreshAt;
  if (elapsed < MANUAL_REFRESH_COOLDOWN_MS) {
    return {
      triggered: false,
      cooldownRemainingSec: Math.ceil((MANUAL_REFRESH_COOLDOWN_MS - elapsed) / 1000),
      diagnostics: getEngineDiagnostics(),
    };
  }
  store.lastManualRefreshAt = now;
  await syncLiveSheets(true);
  return {
    triggered: true,
    cooldownRemainingSec: 0,
    diagnostics: getEngineDiagnostics(),
  };
}

/** Non-blocking startup warmup hook (called safely from instrumentation.ts). */
export function warmupEngineOnBoot(): void {
  if (store.bootWarmupStarted) return;
  store.bootWarmupStarted = true;
  if (!store.compiledIndex) {
    const snap = tryLoadCompiledSnapshotFromDisk();
    if (snap) {
      store.compiledIndex = snap;
      store.compiledExpiresAt = 0; // trigger immediate background refresh while serving snapshot
      store.lastReadSource = "snapshot";
    }
  }
  triggerBackgroundSync(false);
}

/** Zero-blocking Stale-While-Revalidate O(1) index getter. */
export async function getCompiledIndex(): Promise<CompiledDashboardIndex> {
  if (store.compiledIndex) {
    store.lastReadSource = store.memoryCache ? "mem" : "snapshot";
    if (Date.now() > store.compiledExpiresAt) {
      triggerBackgroundSync(false);
    }
    return store.compiledIndex;
  }

  // Fast disk/tmp snapshot load (< 10ms) before ever blocking on Google Sheets
  const snap = tryLoadCompiledSnapshotFromDisk();
  if (snap) {
    store.compiledIndex = snap;
    store.compiledExpiresAt = 0;
    store.lastReadSource = "snapshot";
    triggerBackgroundSync(false);
    return snap;
  }

  // True first-ever cold boot: single-flight await
  await syncLiveSheets(false);
  return store.compiledIndex!;
}

export async function getEngineCache(): Promise<EngineCache> {
  if (store.memoryCache) {
    store.lastReadSource = "mem";
    if (store.memoryCache.expiresAt <= Date.now()) {
      triggerBackgroundSync(false);
    }
    return store.memoryCache;
  }
  return syncLiveSheets(false);
}

export async function getPmSummary(year = 2026): Promise<PmSummaryPayload> {
  const index = await getCompiledIndex();
  const cached = index.pmByYear[String(year)];
  if (cached) return cached;
  return index.pmByYear[String(index.availableYears[0] ?? 2026)];
}

export async function getStateMonths(
  stateCode: string,
  year = 2026
): Promise<StateMonthsPayload | null> {
  const index = await getCompiledIndex();
  return index.stateMonthsByKey[`${stateCode.toUpperCase()}:${year}`] ?? null;
}

export async function getVertexCalendar(
  stateCode: string,
  yearMonth: string
): Promise<VertexCalendarPayload | null> {
  const index = await getCompiledIndex();
  return index.calendarByKey[`${stateCode.toUpperCase()}:${yearMonth}`] ?? null;
}

export async function getDailyLinelist(
  stateCode: string,
  yearMonth: string,
  date: string
): Promise<DailyLinelistPayload | null> {
  const cache = await getEngineCache();
  const state = cache.states.get(stateCode.toUpperCase());
  if (!state) return null;

  const monthRecords = state.records.filter((r) => r.cxrDate.startsWith(yearMonth));
  const dayRecords = monthRecords.filter((r) => r.cxrDate === date);

  // Compute prev/next day across month & year boundaries within AVAILABLE_YEARS
  const prevDate = resolveAdjacentDay(date, -1, AVAILABLE_YEARS);
  const nextDate = resolveAdjacentDay(date, 1, AVAILABLE_YEARS);

  return {
    stateCode: state.manifest.code,
    stateName: state.manifest.name,
    yearMonth,
    monthShortLabel: formatMonthShort(yearMonth),
    date,
    dateDisplay: formatOrdinalDate(date),
    prevDate,
    nextDate,
    dayKpis: computeCascadeKpis(dayRecords),
    monthKpis: computeCascadeKpis(monthRecords),
    records: dayRecords,
    monthRecords,
    pcTrackerUrl: state.manifest.pcTracker?.url || null,
    spmTrackerUrl: state.manifest.spmTracker?.url || null,
    lastSyncedAt: cache.lastSyncedAt,
  };
}

export async function getInmateRecord(
  stateCode: string,
  inmateId: string
): Promise<{ state: StateManifest; record: InmateRecord } | null> {
  const cache = await getEngineCache();
  const state = cache.states.get(stateCode.toUpperCase());
  if (!state) return null;

  const norm = normalizeInmateId(inmateId);
  const record = state.records.find((r) => r.normalizedId === norm);
  if (!record) return null;

  return { state: state.manifest, record };
}

/**
 * Safe targeted write-back to the state's SPM & M&E Tracker.
 * - Never calls values.clear
 * - Never deletes or reorders rows
 * - Never writes to PC Tracker or non-whitelisted intake columns
 * - Verifies optimistic inmateId match before writing
 * - Stamps updatedBy + updatedAt (IST)
 */
export async function updateFollowUpRow(
  payload: FollowUpUpdatePayload,
  actorEmail: string
): Promise<FollowUpUpdateResult> {
  const cache = await getEngineCache();
  const stateKey = payload.stateCode.toUpperCase();
  const state = cache.states.get(stateKey);
  if (!state) {
    throw new Error(`State '${stateKey}' not found.`);
  }

  const normId = normalizeInmateId(payload.inmateId);
  const recordIdx = state.records.findIndex((r) => r.normalizedId === normId);
  if (recordIdx === -1) {
    throw new Error(`Inmate '${payload.inmateId}' not found in state '${stateKey}'.`);
  }

  const existing = state.records[recordIdx];
  if (
    existing.spmSheetRowIndex !== null &&
    payload.spmSheetRowIndex !== existing.spmSheetRowIndex
  ) {
    throw new Error(
      `Optimistic row mismatch for ${payload.inmateId}: expected row ${existing.spmSheetRowIndex}, got ${payload.spmSheetRowIndex}.`
    );
  }

  const updatedAtIst = formatIstTimestamp();
  const auditShortIst = formatAuditTimestampIst();
  const updatedColumns: string[] = [];

  const hasDedicatedAuditCols =
    Boolean(resolveHeaderRef(state.spmHeaderMap, "updatedBy")) ||
    Boolean(resolveHeaderRef(state.spmHeaderMap, "updatedAt"));

  const finalNotes =
    !hasDedicatedAuditCols
      ? appendAuditStamp(
          payload.clinicalNotes ?? existing.clinicalNotes,
          actorEmail,
          auditShortIst
        )
      : payload.clinicalNotes;

  const candidateFields: Partial<Record<FieldKey, string>> = {
    referralStatus: payload.referralStatus,
    referralFacility: payload.referralFacility,
    referralDate: payload.referralDate,
    testMethod: payload.testMethod,
    testResult: payload.testResult ?? payload.tbDiagnosed,
    tbDiagnosed: payload.tbDiagnosed,
    tbType: payload.tbType,
    diagnosisDate: payload.diagnosisDate,
    hivStatus: payload.hivStatus,
    labNumber: payload.labNumber,
    tbTreatmentStatus: payload.tbTreatmentStatus,
    tbTreatmentDate: payload.tbTreatmentDate,
    treatmentCompletionDate: payload.treatmentCompletionDate,
    registrationDate: payload.registrationDate,
    tbTreatmentFacility: payload.tbTreatmentFacility,
    tbRegimen: payload.tbRegimen,
    weightBand: payload.weightBand,
    dotsProvider: payload.dotsProvider,
    nikshayId: payload.nikshayId,
    artStatus: payload.artStatus,
    artNumber: payload.artNumber,
    artDate: payload.artDate,
    artFacility: payload.artFacility,
    artRegimen: payload.artRegimen,
    remarks: payload.remarks,
    clinicalNotes: finalNotes,
    additionalNotes: !hasDedicatedAuditCols ? finalNotes : undefined,
    updatedBy: hasDedicatedAuditCols ? actorEmail : undefined,
    updatedAt: hasDedicatedAuditCols ? updatedAtIst : undefined,
  };

  let mode: "sheets" | "memory" = "memory";

  if (
    cache.dataSource !== "demo" &&
    state.manifest.spmTracker &&
    state.spmTabName &&
    state.spmHeaderMap.size > 0 &&
    existing.spmSheetRowIndex
  ) {
    const batchData: Array<{ range: string; values: string[][] }> = [];
    const seenRanges = new Set<string>();
    for (const [field, value] of Object.entries(candidateFields) as Array<[FieldKey, string | undefined]>) {
      if (value === undefined) continue;
      if (!WHITELISTED_SPM_WRITE_FIELDS.has(field)) continue;
      const colRef = resolveHeaderRef(state.spmHeaderMap, field);
      if (!colRef) continue;
      const range = `'${state.spmTabName}'!${colRef.colLetter}${existing.spmSheetRowIndex}`;
      if (seenRanges.has(range)) continue;
      seenRanges.add(range);
      batchData.push({
        range,
        values: [[value]],
      });
      updatedColumns.push(colRef.rawHeader);
    }

    if (batchData.length > 0) {
      await googleApiFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${state.manifest.spmTracker.id}/values:batchUpdate`,
        {
          method: "POST",
          body: JSON.stringify({
            valueInputOption: "USER_ENTERED",
            data: batchData,
          }),
        }
      );
      mode = "sheets";
    }
  } else {
    for (const [field, value] of Object.entries(candidateFields) as Array<[FieldKey, string | undefined]>) {
      if (value !== undefined && WHITELISTED_SPM_WRITE_FIELDS.has(field)) {
        updatedColumns.push(field);
      }
    }
  }

  // Patch in-memory cache immediately in O(1)
  const merged = {
    ...existing,
    referralStatus: payload.referralStatus ?? existing.referralStatus,
    referralFacility: payload.referralFacility ?? existing.referralFacility,
    referralDate: payload.referralDate ?? existing.referralDate,
    testMethod: payload.testMethod ?? existing.testMethod,
    testResult: payload.testResult ?? payload.tbDiagnosed ?? existing.testResult,
    tbDiagnosed: payload.tbDiagnosed ?? existing.tbDiagnosed,
    tbType: payload.tbType ?? existing.tbType,
    diagnosisDate: payload.diagnosisDate ?? existing.diagnosisDate,
    hivStatus: payload.hivStatus ?? existing.hivStatus,
    labNumber: payload.labNumber ?? existing.labNumber,
    tbTreatmentStatus: payload.tbTreatmentStatus ?? existing.tbTreatmentStatus,
    tbTreatmentDate: payload.tbTreatmentDate ?? existing.tbTreatmentDate,
    treatmentCompletionDate: payload.treatmentCompletionDate ?? existing.treatmentCompletionDate,
    registrationDate: payload.registrationDate ?? existing.registrationDate,
    tbTreatmentFacility: payload.tbTreatmentFacility ?? existing.tbTreatmentFacility,
    tbRegimen: payload.tbRegimen ?? existing.tbRegimen,
    weightBand: payload.weightBand ?? existing.weightBand,
    dotsProvider: payload.dotsProvider ?? existing.dotsProvider,
    nikshayId: payload.nikshayId ?? existing.nikshayId,
    artStatus: payload.artStatus ?? existing.artStatus,
    artNumber: payload.artNumber ?? existing.artNumber,
    artDate: payload.artDate ?? existing.artDate,
    artFacility: payload.artFacility ?? existing.artFacility,
    artRegimen: payload.artRegimen ?? existing.artRegimen,
    remarks: payload.remarks ?? existing.remarks,
    clinicalNotes: finalNotes ?? existing.clinicalNotes,
    updatedBy: actorEmail,
    updatedAt: updatedAtIst,
  };

  const derived = deriveClinicalStatus({
    cxrResult: merged.cxrResult,
    referralStatus: merged.referralStatus,
    referralFacility: merged.referralFacility,
    testResult: merged.testResult,
    hivStatus: merged.hivStatus,
    tbTreatmentStatus: merged.tbTreatmentStatus,
    tbTreatmentDate: merged.tbTreatmentDate,
    artStatus: merged.artStatus,
    artDate: merged.artDate,
  });

  const diagParts: string[] = [];
  if (derived.isTbDiagnosed) diagParts.push("TB+");
  if (derived.isHivPositive) diagParts.push("HIV+");

  const updatedRecord: InmateRecord = {
    ...merged,
    ...derived,
    diagnosisResult: diagParts.join(" & ") || merged.testResult,
  };

  state.records[recordIdx] = updatedRecord;
  // Rebuild precomputed O(1) index immediately after mutation
  const rebuilt = buildCompiledDashboardIndex(
    cache.states.values(),
    cache.dataSource,
    new Date().toISOString()
  );
  store.compiledIndex = rebuilt;
  store.compiledExpiresAt = Date.now() + SOFT_TTL_MS;
  store.lastReadSource = "mem";
  trySaveCompiledSnapshotToDisk(rebuilt);
  void trySaveSnapshotToGcs(cache);

  return {
    success: true,
    stateCode: stateKey,
    inmateId: updatedRecord.inmateId,
    updatedRowIndex: existing.spmSheetRowIndex || 0,
    updatedColumns,
    updatedBy: actorEmail,
    updatedAt: updatedAtIst,
    mode,
    record: updatedRecord,
  };
}

/**
 * Promotes a PC-only suspected case into the state's `SPM Linelist` (32-column A:AF schema)
 * strictly server-side so immutable demographic fields never leave the backend or touch LLM/WhatsApp.
 */
export async function promotePcCaseToSpmRow(
  params: {
    stateCode: string;
    caseId: string;
    patch: Record<string, string>;
  },
  actorEmail: string
): Promise<{ success: true; mode: "sheets" | "memory"; rowNumber: number; stateCode: string; caseId: string }> {
  const cache = await getEngineCache();
  const stateKey = params.stateCode.toUpperCase();
  const state = cache.states.get(stateKey);
  if (!state) {
    throw new Error(`State '${stateKey}' not found.`);
  }
  const normId = normalizeInmateId(params.caseId);
  const existing = state.records.find((r) => r.normalizedId === normId);
  if (!existing) {
    throw new Error(`Case '${params.caseId}' not found in ${stateKey} PC sheet.`);
  }
  if (existing.spmSheetRowIndex) {
    // Already exists in SPM Linelist — update in place instead of creating duplicate
    const upd = await updateFollowUpRow(
      {
        stateCode: stateKey,
        inmateId: existing.inmateId,
        spmSheetRowIndex: existing.spmSheetRowIndex,
        spmTabName: existing.spmTabName || undefined,
        ...params.patch,
      },
      actorEmail
    );
    return {
      success: true,
      mode: upd.mode,
      rowNumber: upd.updatedRowIndex,
      stateCode: stateKey,
      caseId: existing.inmateId,
    };
  }

  const p = params.patch;
  const toDmy = (iso?: string) => {
    const s = String(iso || "").trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
  };
  const auditNote = `Promoted from PC via HHXR (${actorEmail}, ${formatAuditTimestampIst()})`;
  const row32: string[] = [
    existing.updatedBy || "PC Staff",
    state.manifest.name,
    existing.district || "",
    existing.prisonFacility || "",
    "Prison",
    toDmy(existing.cxrDate) || existing.cxrDateDisplay || "",
    existing.inmateId,
    existing.patientName || "", // Server-side copy only — never touches LLM or WhatsApp
    "",
    "",
    "",
    existing.age || "",
    existing.sex || "",
    "",
    "",
    existing.cxrResult === "Presumptive" ? "Suspected TB Case" : existing.cxrResult,
    "",
    "No",
    toDmy(p.referralDate || existing.referralDate),
    p.referralFacility || existing.referralFacility || "",
    p.tbDiagnosed || existing.tbDiagnosed || "",
    toDmy(p.diagnosisDate || existing.diagnosisDate),
    p.tbType || existing.tbType || "",
    toDmy(p.attStartDate || p.tbTreatmentDate || existing.tbTreatmentDate),
    toDmy(p.treatmentCompletionDate || existing.treatmentCompletionDate),
    existing.hivStatus || "",
    "",
    existing.artNumber || "",
    p.nikshayId || existing.nikshayId || "",
    toDmy(existing.registrationDate),
    p.remarks || existing.remarks || "",
    auditNote,
  ];
  while (row32.length < 32) row32.push("");

  let mode: "sheets" | "memory" = "memory";
  let rowNumber = 0;

  if (cache.dataSource !== "demo" && state.manifest.spmTracker && state.spmTabName) {
    const tab = state.spmTabName.replace(/'/g, "''");
    const exJson = (await googleApiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${state.manifest.spmTracker.id}/values/${encodeURIComponent(`'${tab}'!A1:A2000`)}`
    )) as { values?: unknown[][] };
    const nextRow = (exJson.values?.length || 3) + 1;
    const range = `'${tab}'!A${nextRow}:AF${nextRow}`;
    await googleApiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${state.manifest.spmTracker.id}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
      {
        method: "PUT",
        body: JSON.stringify({ range, values: [row32] }),
      }
    );
    mode = "sheets";
    rowNumber = nextRow;
  }

  return {
    success: true,
    mode,
    rowNumber,
    stateCode: stateKey,
    caseId: existing.inmateId,
  };
}

/**
 * Forces a fresh live read on the next request after a committed WhatsApp write/promotion.
 */
export function invalidateStateCache(stateCode?: string): void {
  if (store) {
    store.compiledExpiresAt = 0;
    if (!stateCode) {
      store.memoryCache = null;
    }
  }
}
