import type { SheetReference, StateManifest } from "@/types/hhxr";
import { getEnvConfig } from "./env.ts";
import { googleApiFetch } from "./googleAuth.ts";

interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
}

interface DriveListResponse {
  files?: DriveFileItem[];
  nextPageToken?: string;
}

interface SheetMetadataResponse {
  sheets?: Array<{
    properties?: {
      title?: string;
    };
  }>;
}

interface SheetValuesResponse {
  values?: string[][];
}

const KNOWN_STATE_CODES: Record<string, string> = {
  "maharashtra": "MH",
  "gujarat": "GJ",
  "madhya pradesh": "MP",
  "uttarakhand": "UK",
  "jammu & kashmir": "JK",
  "jammu and kashmir": "JK",
  "manipur": "MN",
  "mizoram": "MZ",
  "goa": "GA",
  "chhattisgarh": "CG",
  "bihar": "BR",
  "uttar pradesh": "UP",
  "west bengal": "WB",
  "rajasthan": "RJ",
  "jharkhand": "JH",
  "odisha": "OD",
  "assam": "AS",
  "karnataka": "KA",
  "tamil nadu": "TN",
  "telangana": "TS",
  "andhra pradesh": "AP",
  "kerala": "KL",
  "punjab": "PB",
  "haryana": "HR",
  "himachal pradesh": "HP",
  "delhi": "DL",
  "nagaland": "NL",
  "tripura": "TR",
  "meghalaya": "ML",
  "arunachal pradesh": "AR",
  "sikkim": "SK",
};

const MONTHLY_TAB_REGEX =
  /^(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[\s'_-]*\d{2,4}\b/i;

const SKIP_TAB_REGEX =
  /\b(ref[_\s-]?symptoms|template|helper|summary|dashboard|pivot|dropdown|readme|instructions|notes|lookup)\b/i;

export function isMonthlyTabName(tabName: string): boolean {
  const cleaned = tabName.trim().toLowerCase();
  if (!cleaned || SKIP_TAB_REGEX.test(cleaned)) return false;
  return MONTHLY_TAB_REGEX.test(cleaned);
}

export function isSpmLinelistTabName(tabName: string): boolean {
  const cleaned = tabName.trim().toLowerCase();
  if (!cleaned || SKIP_TAB_REGEX.test(cleaned)) return false;
  return /\bspm\s*linelist\b|\bspm\b.*\blinelist\b/i.test(cleaned);
}

/**
 * Filters obvious dummy/placeholder rows (e.g. Inmate Name = "Test" or "Text").
 */
export function isDummyTestRow(patientName: string, inmateId?: string): boolean {
  const name = String(patientName || "").trim().toLowerCase();
  const id = String(inmateId || "").trim().toLowerCase();
  if (/^(test|text|testing|dummy|sample|xxx|n\/a)$/.test(name)) return true;
  if (/^(test|text|dummy|sample)$/.test(id)) return true;
  return false;
}

export function inferStateCode(folderName: string): { code: string; name: string } {
  const cleaned = folderName.trim();
  const parenMatch = cleaned.match(/\(([A-Z]{2,3})\)\s*$/);
  if (parenMatch) {
    return {
      code: parenMatch[1],
      name: cleaned.replace(/\s*\([A-Z]{2,3}\)\s*$/, "").trim(),
    };
  }

  const lower = cleaned.toLowerCase();
  if (KNOWN_STATE_CODES[lower]) {
    return { code: KNOWN_STATE_CODES[lower], name: cleaned };
  }

  for (const [key, code] of Object.entries(KNOWN_STATE_CODES)) {
    if (lower.includes(key)) {
      return { code, name: cleaned };
    }
  }

  const words = cleaned.replace(/[^a-zA-Z ]/g, "").trim().split(/\s+/).filter(Boolean);
  const code =
    words.length >= 2
      ? `${words[0][0]}${words[1][0]}`.toUpperCase()
      : cleaned.slice(0, 2).toUpperCase();
  return { code, name: cleaned };
}

/**
 * 3-tier twin-tracker classifier calibrated to live Drive structure:
 *   (a) Tab names (`SPM Linelist` vs monthly `MMM YY` tabs)
 *   (b) Row 1 banner text (`SPM & M&E TRACKER` vs `SCREENING & DEMOGRAPHICS`)
 *   (c) Filename heuristics (`Patient_Linelist_TB_*` = PC, `<State>` / `*SPM*` = SPM)
 */
export function classifyByMetadata(input: {
  sheetName: string;
  tabNames?: string[];
  row1Banner?: string;
  stateName?: string;
}): "pc" | "spm" | "unknown" {
  const tabs = input.tabNames || [];
  const banner = (input.row1Banner || "").toLowerCase();
  const lowerName = input.sheetName.toLowerCase().trim();
  const lowerState = (input.stateName || "").toLowerCase().trim();

  // Tier A: Tab name signatures
  if (tabs.some((t) => isSpmLinelistTabName(t))) {
    return "spm";
  }
  const monthlyCount = tabs.filter((t) => isMonthlyTabName(t)).length;
  if (monthlyCount >= 2 || (monthlyCount === 1 && !tabs.some((t) => /spm/i.test(t)))) {
    return "pc";
  }

  // Tier B: Row 1 banner text signatures
  if (banner.includes("spm & m&e tracker") || banner.includes("spm and m&e")) {
    return "spm";
  }
  if (banner.includes("screening & demographics") || banner.includes("screening and demographics")) {
    return "pc";
  }

  // Tier C: Filename heuristics
  if (/^patient_linelist_tb_/i.test(input.sheetName.trim()) || /patient[\s_-]*linelist/i.test(lowerName)) {
    return "pc";
  }
  if (/\bspm\b|\bm&e\b|m\s*&\s*e|monitoring|follow[\s-]*up|treatment|linkage/.test(lowerName)) {
    return "spm";
  }
  if (lowerState && (lowerName === lowerState || lowerName === `${lowerState} tracker`)) {
    return "spm";
  }
  if (/\bpc\b|coordinator|intake|screening|baseline/.test(lowerName)) {
    return "pc";
  }
  return "unknown";
}

export function classifyTwinTracker(sheetName: string): "pc" | "spm" | "unknown" {
  return classifyByMetadata({ sheetName });
}

async function listDriveFiles(query: string): Promise<DriveFileItem[]> {
  const all: DriveFileItem[] = [];
  let pageToken = "";

  do {
    const params = new URLSearchParams({
      q: query,
      fields: "nextPageToken,files(id,name,mimeType,webViewLink)",
      pageSize: "100",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
    });
    if (pageToken) params.set("pageToken", pageToken);

    const data = await googleApiFetch<DriveListResponse>(
      `https://www.googleapis.com/drive/v3/files?${params.toString()}`
    );

    if (Array.isArray(data.files)) {
      all.push(...data.files);
    }
    pageToken = data.nextPageToken || "";
  } while (pageToken);

  return all;
}

async function inspectSpreadsheetHints(
  spreadsheetId: string
): Promise<{ tabNames: string[]; row1Banner: string }> {
  const meta = await googleApiFetch<SheetMetadataResponse>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`
  );
  const tabNames = (meta.sheets || [])
    .map((s) => s.properties?.title || "")
    .filter(Boolean);

  let row1Banner = "";
  const probeTab =
    tabNames.find((t) => isSpmLinelistTabName(t)) ||
    tabNames.find((t) => isMonthlyTabName(t)) ||
    tabNames[0];

  if (probeTab) {
    try {
      const range = encodeURIComponent(`'${probeTab}'!A1:Z1`);
      const vals = await googleApiFetch<SheetValuesResponse>(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}`
      );
      row1Banner = (vals.values?.[0] || []).join(" ");
    } catch {
      // Non-fatal; fallback to tabNames + filename heuristics
    }
  }

  return { tabNames, row1Banner };
}

function toSheetRef(file: DriveFileItem, tabName?: string): SheetReference {
  return {
    id: file.id,
    name: file.name,
    url: file.webViewLink || `https://docs.google.com/spreadsheets/d/${file.id}/edit`,
    tabName,
  };
}

/**
 * Dynamically discovers state folders under HHXR_STATES_ROOT_FOLDER_ID
 * and classifies each state's twin trackers using the 3-tier matcher.
 * Ignores '_'-prefixed utility/quarantine folders.
 */
export async function discoverStateManifests(): Promise<StateManifest[]> {
  const env = getEnvConfig();
  if (!env.statesRootFolderId) {
    throw new Error("HHXR_STATES_ROOT_FOLDER_ID is not configured.");
  }

  const stateFolders = await listDriveFiles(
    `'${env.statesRootFolderId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );

  const validFolders = stateFolders
    .filter((f) => !f.name.trim().startsWith("_"))
    .sort((a, b) => a.name.localeCompare(b.name));

  const manifests: StateManifest[] = [];

  for (const folder of validFolders) {
    const { code, name } = inferStateCode(folder.name);
    const folderUrl =
      folder.webViewLink || `https://drive.google.com/drive/folders/${folder.id}`;

    try {
      const sheets = await listDriveFiles(
        `'${folder.id}' in parents and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`
      );

      let pcTracker: SheetReference | null = null;
      let spmTracker: SheetReference | null = null;

      for (const sheet of sheets) {
        let hints = { tabNames: [] as string[], row1Banner: "" };
        try {
          hints = await inspectSpreadsheetHints(sheet.id);
        } catch {
          // Proceed with filename heuristics if metadata probe fails
        }

        const kind = classifyByMetadata({
          sheetName: sheet.name,
          tabNames: hints.tabNames,
          row1Banner: hints.row1Banner,
          stateName: name,
        });

        const spmTab = hints.tabNames.find((t) => isSpmLinelistTabName(t));
        const pcTab = hints.tabNames.find((t) => isMonthlyTabName(t)) || hints.tabNames[0];

        if (kind === "spm" && !spmTracker) {
          spmTracker = toSheetRef(sheet, spmTab || hints.tabNames[0]);
        } else if (kind === "pc" && !pcTracker) {
          pcTracker = toSheetRef(sheet, pcTab);
        }
      }

      // If only 1 unknown sheet exists, treat it as both read/write candidate
      if (!pcTracker && !spmTracker && sheets.length === 1) {
        pcTracker = toSheetRef(sheets[0]);
        spmTracker = toSheetRef(sheets[0]);
      }

      const status: StateManifest["status"] =
        pcTracker && spmTracker
          ? "connected"
          : pcTracker || spmTracker
          ? "partial"
          : "missing_sheets";

      manifests.push({
        code,
        name,
        folderId: folder.id,
        folderUrl,
        pcTracker,
        spmTracker,
        status,
        lastSyncedAt: new Date().toISOString(),
      });
    } catch (err) {
      manifests.push({
        code,
        name,
        folderId: folder.id,
        folderUrl,
        pcTracker: null,
        spmTracker: null,
        status: "error",
        lastSyncedAt: null,
        error: err instanceof Error ? err.message : "Failed to inspect state folder",
      });
    }
  }

  return manifests;
}
