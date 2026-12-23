import { gzipSync, gunzipSync } from "node:zlib";
import { AVAILABLE_YEARS, resolveAdjacentDay } from "./monthNav";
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
  parseToIsoDate,
} from "./dateUtils";
import { buildDemoRecords, buildDemoStateManifests } from "./demoData";
import {
  discoverStateManifests,
  isMonthlyTabName,
  isSpmLinelistTabName,
} from "./driveDiscovery";
import { getEnvConfig } from "./env";
import { googleApiFetch } from "./googleAuth";

interface SheetMetadataResponse {
  sheets?: Array<{
    properties?: {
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

let memoryCache: EngineCache | null = null;
let inFlightSync: Promise<EngineCache> | null = null;

function parseGcsUri(uri: string): { bucket: string; object: string } | null {
  const match = uri.match(/^gs:\/\/([^/]+)\/(.+)$/);
  if (!match) return null;
  return { bucket: match[1], object: match[2] };
}

interface SheetTableData {
  tabName: string;
  headers: string[];
  rows: IndexedSheetRow[];
}

async function fetchTabTable(
  spreadsheetId: string,
  tabName: string
): Promise<SheetTableData> {
  const encodedRange = encodeURIComponent(`'${tabName}'!A1:AZ`);
  const data = await googleApiFetch<SheetValuesResponse>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodedRange}?valueRenderOption=FORMATTED_VALUE`
  );
  const detected = detectHeaderAndDataRows(data.values || []);
  return {
    tabName,
    headers: detected.headers,
    rows: detected.rows,
  };
}

/**
 * Reads ALL valid monthly tabs (`Jan 26`, `Feb 26`, etc.) in the PC Tracker
 * using a SINGLE `values:batchGet` request (1 quota unit instead of 17!).
 */
async function fetchAllPcTabs(spreadsheetId: string): Promise<SheetTableData | null> {
  const meta = await googleApiFetch<SheetMetadataResponse>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties(title,gridProperties.rowCount)`
  );
  const titles = (meta.sheets || [])
    .map((s) => s.properties?.title || "")
    .filter(Boolean);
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

  for (const vr of batchRes.valueRanges || []) {
    const detected = detectHeaderAndDataRows(vr.values || []);
    if (detected.headers.length > mergedHeaders.length) {
      mergedHeaders = detected.headers;
    }
    mergedRows.push(...detected.rows);
  }

  return {
    tabName: tabsToRead.join(", "),
    headers: mergedHeaders,
    rows: mergedRows,
  };
}

async function fetchSpmLinelistTab(
  spreadsheetId: string,
  preferredTab?: string
): Promise<SheetTableData> {
  const meta = await googleApiFetch<SheetMetadataResponse>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties(title,gridProperties.rowCount)`
  );

  const sheets = meta.sheets || [];
  if (sheets.length === 0) {
    return { tabName: "SPM Linelist", headers: [], rows: [] };
  }

  let tabName = preferredTab || "";
  if (!tabName) {
    const exactSpm = sheets.find((s) => isSpmLinelistTabName(s.properties?.title || ""));
    const fallback = sheets.find((s) =>
      /linelist|follow|master|tracker|data|2026/i.test(s.properties?.title || "")
    );
    tabName =
      exactSpm?.properties?.title ||
      fallback?.properties?.title ||
      sheets[0].properties?.title ||
      "Sheet1";
  }

  return fetchTabTable(spreadsheetId, tabName);
}

function joinStateSheets(
  manifest: StateManifest,
  pcData: SheetTableData | null,
  spmData: SheetTableData | null
): CachedStateData {
  const pcHeaderMap = pcData ? buildHeaderMap(pcData.headers) : new Map();
  const spmHeaderMap = spmData ? buildHeaderMap(spmData.headers) : new Map();

  // Index SPM & M&E rows by primary normalized Unique ID + secondary composite key
  const spmById = new Map<string, IndexedSheetRow>();
  const spmByComposite = new Map<string, IndexedSheetRow>();
  const matchedSpmRows = new Set<number>();

  if (spmData) {
    for (const entry of spmData.rows) {
      const id = normalizeInmateId(getCellValue(entry.row, spmHeaderMap, "inmateId"));
      if (id && !spmById.has(id)) {
        spmById.set(id, entry);
      }
      const compKey = normalizeCompositeJoinKey(
        getCellValue(entry.row, spmHeaderMap, "patientName"),
        getCellValue(entry.row, spmHeaderMap, "prisonFacility"),
        parseToIsoDate(getCellValue(entry.row, spmHeaderMap, "cxrDate"))
      );
      if (compKey && !spmByComposite.has(compKey)) {
        spmByComposite.set(compKey, entry);
      }
    }
  }

  const records: InmateRecord[] = [];
  const seenIds = new Set<string>();

  const buildFromJoined = (
    inmateId: string,
    pcRow: string[] | null,
    spmRow: string[] | null,
    spmRowIndex: number | null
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
      testResult,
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
      spmSheetRowIndex: spmRowIndex,
      spmTabName: spmData?.tabName || null,
      ...derived,
    };
  };

  if (pcData) {
    for (const entry of pcData.rows) {
      const inmateId = getCellValue(entry.row, pcHeaderMap, "inmateId");
      const norm = normalizeInmateId(inmateId);
      if (!norm || seenIds.has(norm)) continue;
      seenIds.add(norm);

      let spmMatch = spmById.get(norm);
      if (!spmMatch) {
        const compKey = normalizeCompositeJoinKey(
          getCellValue(entry.row, pcHeaderMap, "patientName"),
          getCellValue(entry.row, pcHeaderMap, "prisonFacility"),
          parseToIsoDate(getCellValue(entry.row, pcHeaderMap, "cxrDate"))
        );
        if (compKey) spmMatch = spmByComposite.get(compKey);
      }

      if (spmMatch) {
        matchedSpmRows.add(spmMatch.sheetRowIndex);
      }

      records.push(
        buildFromJoined(inmateId, entry.row, spmMatch?.row || null, spmMatch?.sheetRowIndex ?? null)
      );
    }
  }

  // Union join: retain ALL unmatched SPM Linelist rows so zero existing SPM cases are hidden
  if (spmData) {
    for (const entry of spmData.rows) {
      if (matchedSpmRows.has(entry.sheetRowIndex)) continue;
      const rawId = getCellValue(entry.row, spmHeaderMap, "inmateId");
      const fallbackId = rawId || `SPM-ROW-${entry.sheetRowIndex}`;
      const norm = normalizeInmateId(fallbackId);
      if (seenIds.has(norm)) continue;
      seenIds.add(norm);
      records.push(buildFromJoined(fallbackId, null, entry.row, entry.sheetRowIndex));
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

export async function syncLiveSheets(force = false): Promise<EngineCache> {
  const env = getEnvConfig();
  if (!force && memoryCache && memoryCache.expiresAt > Date.now()) {
    return memoryCache;
  }

  if (inFlightSync) return inFlightSync;

  inFlightSync = (async () => {
    try {
      if (!force && !memoryCache) {
        const snap = await tryLoadSnapshotFromGcs();
        if (snap && snap.states.size > 0) {
          memoryCache = snap;
          return snap;
        }
      }

      const manifests = await discoverStateManifests();
      const states = new Map<string, CachedStateData>();

      await Promise.all(
        manifests.map(async (manifest) => {
          try {
            const pcData = manifest.pcTracker
              ? await fetchAllPcTabs(manifest.pcTracker.id)
              : null;
            const spmData =
              manifest.spmTracker && manifest.spmTracker.id !== manifest.pcTracker?.id
                ? await fetchSpmLinelistTab(manifest.spmTracker.id, manifest.spmTracker.tabName)
                : pcData;
            states.set(
              manifest.code.toUpperCase(),
              joinStateSheets(manifest, pcData, spmData)
            );
          } catch (err) {
            states.set(manifest.code.toUpperCase(), {
              manifest: {
                ...manifest,
                status: "error",
                error: err instanceof Error ? err.message : "Sheet sync failed",
              },
              records: [],
              spmHeaderMap: new Map(),
              spmTabName: null,
            });
          }
        })
      );

      const next: EngineCache = {
        states,
        dataSource: "sheets",
        lastSyncedAt: new Date().toISOString(),
        expiresAt: Date.now() + env.sheetsCacheTtlMs,
      };
      memoryCache = next;
      void trySaveSnapshotToGcs(next);
      return next;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (process.env.NODE_ENV === "production") {
        console.error("[HHXR_ENGINE] Live Drive/Sheets sync failed:", msg);
      } else {
        console.warn("[HHXR_ENGINE] Local dev fallback (no GCP ADC configured):", msg);
      }
      if (memoryCache) return { ...memoryCache, lastError: msg };
      if (process.env.NODE_ENV === "production" && process.env.HHXR_ALLOW_DEMO_FALLBACK !== "true") {
        throw new Error(`Live Google Drive/Sheets sync failed: ${msg}`);
      }
      const demo = buildDemoCache();
      memoryCache = { ...demo, lastError: msg };
      return memoryCache;
    } finally {
      inFlightSync = null;
    }
  })();

  return inFlightSync;
}

export async function getEngineCache(): Promise<EngineCache> {
  if (memoryCache && memoryCache.expiresAt > Date.now()) {
    return memoryCache;
  }
  return syncLiveSheets(false);
}

export async function getPmSummary(year = 2026): Promise<PmSummaryPayload> {
  const cache = await getEngineCache();
  const allRecords: InmateRecord[] = [];
  const stateRows: StateSummaryRow[] = [];

  for (const state of cache.states.values()) {
    const yearFiltered = state.records.filter(
      (r) => !r.cxrDate || r.cxrDate.startsWith(`${year}-`)
    );
    allRecords.push(...yearFiltered);
    stateRows.push({
      code: state.manifest.code,
      name: state.manifest.name,
      folderUrl: state.manifest.folderUrl,
      pcTrackerUrl: state.manifest.pcTracker?.url || null,
      spmTrackerUrl: state.manifest.spmTracker?.url || null,
      status: state.manifest.status,
      kpis: computeCascadeKpis(yearFiltered),
      lastSyncedAt: state.manifest.lastSyncedAt,
    });
  }

  stateRows.sort((a, b) => a.name.localeCompare(b.name));

  return {
    nationalKpis: computeCascadeKpis(allRecords),
    states: stateRows,
    heatmap: computeHeatmapBuckets(allRecords, year),
    year,
    availableYears: [...AVAILABLE_YEARS],
    dataSource: cache.dataSource,
    lastSyncedAt: cache.lastSyncedAt,
  };
}

export async function getStateMonths(
  stateCode: string,
  year = 2026
): Promise<StateMonthsPayload | null> {
  const cache = await getEngineCache();
  const state = cache.states.get(stateCode.toUpperCase());
  if (!state) return null;

  const yearRecords = state.records.filter(
    (r) => !r.cxrDate || r.cxrDate.startsWith(`${year}-`)
  );

  const months: MonthSummaryCard[] = [];
  for (let m = 0; m < 12; m++) {
    const mm = String(m + 1).padStart(2, "0");
    const yearMonth = `${year}-${mm}`;
    const mRecords = yearRecords.filter((r) => r.cxrDate.startsWith(yearMonth));
    months.push({
      yearMonth,
      label: formatMonthShort(yearMonth),
      monthIndex: m,
      kpis: computeCascadeKpis(mRecords),
      hasData: mRecords.length > 0,
    });
  }

  return {
    stateCode: state.manifest.code,
    stateName: state.manifest.name,
    year,
    availableYears: [...AVAILABLE_YEARS],
    kpis: computeCascadeKpis(yearRecords),
    months,
    heatmap: computeHeatmapBuckets(yearRecords, year),
    pcTrackerUrl: state.manifest.pcTracker?.url || null,
    spmTrackerUrl: state.manifest.spmTracker?.url || null,
    dataSource: cache.dataSource,
    lastSyncedAt: cache.lastSyncedAt,
  };
}

export async function getVertexCalendar(
  stateCode: string,
  yearMonth: string
): Promise<VertexCalendarPayload | null> {
  const cache = await getEngineCache();
  const state = cache.states.get(stateCode.toUpperCase());
  if (!state) return null;

  const mRecords = state.records.filter((r) => r.cxrDate.startsWith(yearMonth));
  const daysInMonth = getDaysInMonth(yearMonth);
  const days: DayMilestoneBucket[] = [];

  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${yearMonth}-${String(d).padStart(2, "0")}`;
    const dayRecords = mRecords.filter((r) => r.cxrDate === iso);
    const dk = computeCascadeKpis(dayRecords);
    const pendingRec = dayRecords.find((r) => r.derivedStatus !== "completed");

    days.push({
      date: iso,
      day: d,
      label: formatOrdinalDate(iso),
      screened: dk.screened,
      referred: dk.referred,
      diagnosed: dk.diagnosedTotal,
      tbInitiated: dk.tbTreatmentInitiated,
      artInitiated: dk.artInitiated,
      pending: dk.pendingFollowUp,
      highlightInmate: pendingRec
        ? {
            inmateId: pendingRec.inmateId,
            patientName: pendingRec.patientName,
            statusLabel: pendingRec.derivedStatusLabel,
          }
        : undefined,
    });
  }

  const pendingActions: PendingActionItem[] = mRecords
    .filter((r) => r.derivedStatus !== "completed")
    .slice(0, 8)
    .map((r) => {
      const stepMap = {
        referral: { label: "Pending Referral", code: "Ref" as const },
        diagnosis: { label: "Pending Diagnosis", code: "Diag" as const },
        tb_treatment: { label: "TB Tx Pending", code: "TB Tx" as const },
        art_linkage: { label: "ART Pending", code: "ART" as const },
        none: { label: "Follow-Up", code: "Ref" as const },
      };
      const st = stepMap[r.nextStep];
      return {
        inmateId: r.inmateId,
        patientName: r.patientName,
        prisonFacility: r.prisonFacility || state.manifest.name,
        date: r.cxrDate,
        stepLabel: st.label,
        stepCode: st.code,
      };
    });

  const yearPrefix = yearMonth.slice(0, 4);
  const monthlySeries = Array.from({ length: 12 }, (_, idx) => {
    const ym = `${yearPrefix}-${String(idx + 1).padStart(2, "0")}`;
    const ymRecords = state.records.filter((r) => r.cxrDate.startsWith(ym));
    const mk = computeCascadeKpis(ymRecords);
    return {
      ym,
      screened: mk.screened,
      referred: mk.referred,
      diagnosed: mk.diagnosedTotal,
      tbTx: mk.tbTreatmentInitiated,
      artTx: mk.artInitiated,
    };
  });

  const facilitySet = new Set(
    mRecords
      .map((r) => (r.prisonFacility || "").trim())
      .filter((name) => name.length > 0)
  );

  return {
    stateCode: state.manifest.code,
    stateName: state.manifest.name,
    yearMonth,
    monthLabel: formatMonthFull(yearMonth),
    monthShortLabel: formatMonthShort(yearMonth),
    kpis: computeCascadeKpis(mRecords),
    facilityCount: facilitySet.size,
    days,
    monthlySeries,
    pendingActions,
    pcTrackerUrl: state.manifest.pcTracker?.url || null,
    spmTrackerUrl: state.manifest.spmTracker?.url || null,
    lastSyncedAt: cache.lastSyncedAt,
  };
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
