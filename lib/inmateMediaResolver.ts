import {
  ensureVisionIndexLoaded,
  type VisionDriveIndex,
  type VisionDriveNode,
} from "./visionDriveIndex.ts";

export interface ResolvedMediaMatch {
  fileId: string;
  fileName: string;
  ext: "dcm" | "pdf";
  mimeType: string;
  sizeBytes: number;
  folderPath: string;
  partner: string;
  score: number;
}

export interface InmateMediaStatus {
  inmateId: string;
  state: string;
  dateChecked: string | null;
  dcm: {
    available: boolean;
    fileId: string | null;
    fileName: string | null;
    folderPath: string | null;
    matchCount: number;
    matches: ResolvedMediaMatch[];
  };
  pdf: {
    available: boolean;
    fileId: string | null;
    fileName: string | null;
    folderPath: string | null;
    matchCount: number;
    matches: ResolvedMediaMatch[];
  };
  source: "ram_index" | "drive_targeted" | "miss";
}

/**
 * Generates normalized candidate match keys for an inmate Unique ID:
 * - exact uppercased trimmed (AI-GJ-RA-DJ-00284)
 * - alphanumeric stripped (AIGJRADJ00284)
 * - without leading AI- / AI prefix (GJ-RA-DJ-00284, GJRADJ00284)
 * - numeric-tail zero-normalized variant (handles 00284 vs 284)
 */
export function generateInmateIdCandidates(rawId: string): string[] {
  const clean = rawId.trim().toUpperCase();
  if (!clean) return [];

  const set = new Set<string>();
  const add = (v: string) => {
    const t = v.trim();
    if (t.length >= 4) set.add(t);
  };

  add(clean);
  add(clean.replace(/[^A-Z0-9]/g, ""));

  const noAiPrefix = clean.replace(/^AI[-_\s]?/i, "");
  add(noAiPrefix);
  add(noAiPrefix.replace(/[^A-Z0-9]/g, ""));

  // Tail numeric zero-normalized variant (e.g., AI-GJ-RA-DJ-00284 -> AI-GJ-RA-DJ-284)
  const tailMatch = clean.match(/^(.*?)(\d+)$/);
  if (tailMatch) {
    const prefix = tailMatch[1];
    const num = String(parseInt(tailMatch[2], 10));
    if (num && num !== "NaN") {
      add(`${prefix}${num}`);
      add(`${prefix.replace(/^AI[-_\s]?/i, "")}${num}`);
      add(`${prefix.replace(/[^A-Z0-9]/g, "")}${num}`);
    }
  }

  return Array.from(set);
}

function buildDateTokens(dateIsoOrRaw?: string | null): string[] {
  if (!dateIsoOrRaw) return [];
  const s = dateIsoOrRaw.trim();
  const tokens: string[] = [];

  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const [, y, m, d] = iso;
    tokens.push(`${y}-${m}`, `${d}${m}${y}`, `${y}-${m}-${d}`);
  } else {
    const dmy = s.match(/^(\d{2})[./-](\d{2})[./-](\d{4})$/);
    if (dmy) {
      const [, d, m, y] = dmy;
      tokens.push(`${y}-${m}`, `${d}${m}${y}`, `${y}-${m}-${d}`);
    }
  }
  return tokens;
}

function buildFolderPath(index: VisionDriveIndex, node: VisionDriveNode): string {
  const parts: string[] = [];
  let cur = node.parentId;
  const seen = new Set<string>();
  for (let depth = 0; depth < 8 && cur && !seen.has(cur); depth += 1) {
    seen.add(cur);
    if (cur === index.rootFolderId) break;
    const p = index.nodesById.get(cur);
    if (!p) break;
    parts.push(p.name);
    cur = p.parentId;
  }
  parts.reverse();
  return parts.join("/") || node.partner || "Archive";
}

function scoreMatch(
  fileName: string,
  folderPath: string,
  exactUpper: string,
  dateTokens: string[],
  stateUpper: string
): number {
  let score = 0;
  const nameUpper = fileName.toUpperCase();
  const pathUpper = folderPath.toUpperCase();

  if (nameUpper.includes(exactUpper)) score += 100;
  else if (pathUpper.includes(exactUpper)) score += 70;
  else score += 40;

  for (const dt of dateTokens) {
    if (folderPath.includes(dt)) score += 30;
  }
  if (stateUpper && pathUpper.includes(`-${stateUpper}-`)) score += 10;
  return score;
}

/**
 * Tier 1 — Pure O(1) + encounter-folder resolution inside `VisionDriveIndex`.
 * Handles exact/normalized filenames AND generic child filenames (`IM0001.dcm`, `Report.pdf`)
 * living inside an inmate-ID-named encounter folder.
 */
export function resolveInmateMediaFromIndex(
  index: VisionDriveIndex,
  params: {
    inmateId: string;
    state?: string;
    date?: string | null;
  }
): { dcm: ResolvedMediaMatch[]; pdf: ResolvedMediaMatch[] } {
  const candidates = generateInmateIdCandidates(params.inmateId);
  if (candidates.length === 0) return { dcm: [], pdf: [] };

  const exactUpper = params.inmateId.trim().toUpperCase();
  const stateUpper = (params.state || "").trim().toUpperCase();
  const dateTokens = buildDateTokens(params.date);
  const candStripped = new Set(candidates.map((c) => c.replace(/[^A-Z0-9]/g, "")));

  const seenIds = new Set<string>();
  const dcm: ResolvedMediaMatch[] = [];
  const pdf: ResolvedMediaMatch[] = [];

  const pushNode = (node: VisionDriveNode) => {
    if (seenIds.has(node.id) || node.isFolder) return;
    if (node.ext !== "dcm" && node.ext !== "pdf") return;
    seenIds.add(node.id);
    const folderPath = buildFolderPath(index, node);
    const match: ResolvedMediaMatch = {
      fileId: node.id,
      fileName: node.name,
      ext: node.ext,
      mimeType: node.mimeType,
      sizeBytes: node.size,
      folderPath,
      partner: node.partner,
      score: scoreMatch(node.name, folderPath, exactUpper, dateTokens, stateUpper),
    };
    if (node.ext === "dcm") dcm.push(match);
    else pdf.push(match);
  };

  // 1a. Fast O(1) lookup via `byNormalizedInmateId`
  for (const cand of candidates) {
    const bucket = index.byNormalizedInmateId.get(cand);
    if (bucket) {
      for (const n of bucket.dcm) pushNode(n);
      for (const n of bucket.pdf) pushNode(n);
    }
  }

  // 1b. If nothing found via O(1) key, scan encounter folders & filenames for stripped/substring match
  if (dcm.length === 0 || pdf.length === 0) {
    for (const node of index.nodesById.values()) {
      const strippedName = node.name.toUpperCase().replace(/[^A-Z0-9]/g, "");
      let matched = false;
      for (const key of candStripped) {
        if (key.length >= 6 && strippedName.includes(key)) {
          matched = true;
          break;
        }
      }
      if (!matched) continue;

      if (node.isFolder) {
        const children = index.childrenByParentId.get(node.id) || [];
        for (const ch of children) {
          pushNode(ch);
        }
      } else {
        pushNode(node);
      }
    }
  }

  dcm.sort((a, b) => b.score - a.score || a.fileName.localeCompare(b.fileName));
  pdf.sort((a, b) => b.score - a.score || a.fileName.localeCompare(b.fileName));
  return { dcm, pdf };
}

/**
 * Prevents arbitrary Drive `fileId` enumeration: ensures any requested `fileId`
 * actually belongs to this inmate's resolved match list.
 */
export function isFileIdOwnedByInmate(
  matches: readonly ResolvedMediaMatch[],
  requestedFileId: string | null | undefined
): boolean {
  if (!requestedFileId) return true;
  return matches.some((m) => m.fileId === requestedFileId);
}

/**
 * High-level runtime resolver combining Tier 1 (RAM index) and Tier 2 (targeted live Drive search).
 */
export async function resolveInmateMediaStatus(params: {
  inmateId: string;
  state: string;
  date?: string | null;
  facility?: string | null;
  allowDriveFallback?: boolean;
}): Promise<InmateMediaStatus> {
  const store = ensureVisionIndexLoaded();
  let dcm: ResolvedMediaMatch[] = [];
  let pdf: ResolvedMediaMatch[] = [];
  let source: InmateMediaStatus["source"] = "miss";

  if (store.index) {
    const t1 = resolveInmateMediaFromIndex(store.index, params);
    dcm = t1.dcm;
    pdf = t1.pdf;
    if (dcm.length > 0 || pdf.length > 0) source = "ram_index";
  }

  return {
    inmateId: params.inmateId,
    state: params.state,
    dateChecked: params.date || null,
    dcm: {
      available: dcm.length > 0,
      fileId: dcm[0]?.fileId ?? null,
      fileName: dcm[0]?.fileName ?? null,
      folderPath: dcm[0]?.folderPath ?? null,
      matchCount: dcm.length,
      matches: dcm,
    },
    pdf: {
      available: pdf.length > 0,
      fileId: pdf[0]?.fileId ?? null,
      fileName: pdf[0]?.fileName ?? null,
      folderPath: pdf[0]?.folderPath ?? null,
      matchCount: pdf.length,
      matches: pdf,
    },
    source,
  };
}
