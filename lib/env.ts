/**
 * Environment-driven configuration for SAMADHAAN OS • HHXR.
 * Accepts either raw Google Drive/Sheets IDs or full URLs.
 */

export function extractGoogleId(raw?: string | null): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";

  // Match Drive folder URL: .../folders/<ID>
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
  if (folderMatch) return folderMatch[1];

  // Match Google Sheets / Docs URL: .../d/<ID>
  const docMatch = trimmed.match(/\/d\/([a-zA-Z0-9_-]{10,})/);
  if (docMatch) return docMatch[1];

  // Match query parameter ?folderId=<ID> or ?id=<ID>
  const queryMatch = trimmed.match(/[?&](?:folderId|id)=([a-zA-Z0-9_-]{10,})/);
  if (queryMatch) return queryMatch[1];

  return trimmed;
}

export function extractSpreadsheetIds(raw?: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((part) => extractGoogleId(part))
    .filter(Boolean);
}

export interface HhxrEnvConfig {
  statesRootFolderId: string;
  samadhaanOsBaseUrl: string;
  samadhaanHhxrFolderUrl: string;
  masterRegisterSheetIds: string[];
  sheetsCacheTtlMs: number;
  snapshotGcsUri: string;
  nextAuthSecret: string;
  nextAuthUrl: string;
}

export function getEnvConfig(): HhxrEnvConfig {
  const samadhaanBase = (
    process.env.SAMADHAAN_OS_BASE_URL ||
    "https://samadhaan-os-689729715473.asia-south1.run.app"
  ).replace(/\/+$/, "");

  const hhxrFolderUrl =
    process.env.SAMADHAAN_HHXR_FOLDER_URL ||
    `${samadhaanBase}/?folderId=16YSn61pYlR5i7vYF1UMlpXrOTZO3AJg1`;

  const parsedTtl = Number.parseInt(process.env.SHEETS_CACHE_TTL_MS || "300000", 10);

  return {
    statesRootFolderId: extractGoogleId(
      process.env.HHXR_STATES_ROOT_FOLDER_ID || "109Wv1IHHlv7tqe4ZM_wCbDWtmLs_SuYF"
    ),
    samadhaanOsBaseUrl: samadhaanBase,
    samadhaanHhxrFolderUrl: hhxrFolderUrl,
    masterRegisterSheetIds: extractSpreadsheetIds(process.env.GOOGLE_MASTER_REGISTER_SHEET_IDS),
    sheetsCacheTtlMs: Number.isFinite(parsedTtl) && parsedTtl > 0 ? parsedTtl : 300_000,
    snapshotGcsUri: (process.env.HHXR_SNAPSHOT_GCS_URI || "").trim(),
    nextAuthSecret: process.env.NEXTAUTH_SECRET || "",
    nextAuthUrl: process.env.NEXTAUTH_URL || "",
  };
}
