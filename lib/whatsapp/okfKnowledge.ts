import fs from "node:fs";
import path from "node:path";

export interface OkfDocument {
  relPath: string;
  type: string;
  title: string;
  keywords: string[];
  body: string;
}

export const OKF_MAX_CHARS = 1800;
export const OKF_MAX_RESULTS = 2;

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "that",
  "this",
  "with",
  "from",
  "what",
  "when",
  "where",
  "which",
  "how",
  "why",
  "are",
  "can",
  "does",
  "not",
  "you",
  "your",
  "into",
  "about",
  "tell",
  "give",
  "explain",
  "show",
  "between",
  "difference",
]);

function walkMarkdownFiles(dir: string, root: string, out: string[]): void {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkMarkdownFiles(full, root, out);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
      out.push(path.relative(root, full).split(path.sep).join("/"));
    }
  }
}

export function parseFrontmatter(raw: string): {
  meta: Record<string, string>;
  body: string;
} {
  const normalized = raw.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    return { meta: {}, body: normalized.trim() };
  }
  const endIdx = normalized.indexOf("\n---", 4);
  if (endIdx < 0) {
    return { meta: {}, body: normalized.trim() };
  }
  const fmBlock = normalized.slice(4, endIdx);
  const body = normalized.slice(endIdx + 4).replace(/^\n+/, "").trim();
  const meta: Record<string, string> = {};
  for (const line of fmBlock.split("\n")) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();
    if (key) meta[key] = val;
  }
  return { meta, body };
}

let cachedDocs: OkfDocument[] | null = null;
let cachedDir = "";

export function loadOkfDocuments(baseDir?: string): OkfDocument[] {
  const root = path.resolve(baseDir || path.join(process.cwd(), ".okf"));
  if (cachedDocs && cachedDir === root) return cachedDocs;

  const relPaths: string[] = [];
  walkMarkdownFiles(root, root, relPaths);
  relPaths.sort();

  const docs: OkfDocument[] = [];
  for (const relPath of relPaths) {
    const full = path.join(root, relPath);
    const raw = fs.readFileSync(full, "utf8");
    const { meta, body } = parseFrontmatter(raw);
    const keywords = (meta.keywords || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    docs.push({
      relPath,
      type: meta.type || "unknown",
      title: meta.title || relPath,
      keywords,
      body,
    });
  }

  cachedDocs = docs;
  cachedDir = root;
  return docs;
}

export function clearOkfCache(): void {
  cachedDocs = null;
  cachedDir = "";
}

function tokenizeQuery(query: string): string[] {
  return String(query || "")
    .toLowerCase()
    .replace(/[^a-z0-9_+&]+/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

function scoreDoc(doc: OkfDocument, queryLower: string, tokens: string[]): number {
  if (doc.type === "index") return 0; // entry-point index is only returned on empty query
  let score = 0;
  const titleLower = doc.title.toLowerCase();
  const pathLower = doc.relPath.toLowerCase();
  const bodyLower = doc.body.toLowerCase();

  // Exact keyword phrase matches carry highest weight
  for (const kw of doc.keywords) {
    if (queryLower.includes(kw)) {
      score += kw.includes(" ") ? 12 : 7;
    } else {
      for (const tok of tokens) {
        if (kw === tok) score += 6;
        else if (kw.includes(tok) || tok.includes(kw)) score += 3;
      }
    }
  }

  for (const tok of tokens) {
    if (titleLower.includes(tok)) score += 5;
    if (pathLower.includes(tok)) score += 4;
    if (bodyLower.includes(tok)) score += 1.5;
  }

  return score;
}

export interface OkfLookupResult {
  matchedDocs: Array<{ relPath: string; type: string; title: string }>;
  content: string;
}

/**
 * Deterministic keyword/topic lookup against the HHXR .okf Markdown bundle.
 * Returns at most the top 2 matching documents trimmed cleanly to <= 1,800 chars.
 */
export function lookupProgramKnowledge(
  query: string,
  baseDir?: string
): OkfLookupResult {
  const docs = loadOkfDocuments(baseDir);
  if (docs.length === 0) {
    return {
      matchedDocs: [],
      content: "Program knowledge bundle (.okf) is not available in this environment.",
    };
  }

  const queryLower = String(query || "").toLowerCase().trim();
  const tokens = tokenizeQuery(queryLower);

  let ranked: OkfDocument[];
  if (tokens.length === 0) {
    const idx = docs.find((d) => d.type === "index") || docs[0]!;
    ranked = [idx];
  } else {
    ranked = docs
      .map((doc) => ({ doc, score: scoreDoc(doc, queryLower, tokens) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, OKF_MAX_RESULTS)
      .map((x) => x.doc);

    if (ranked.length === 0) {
      const idx = docs.find((d) => d.type === "index") || docs[0]!;
      ranked = [idx];
    }
  }

  const perDocCap = ranked.length === 2 ? Math.floor((OKF_MAX_CHARS - 20) / 2) : OKF_MAX_CHARS;
  const sections: string[] = [];
  for (const doc of ranked) {
    const cleanBody = doc.body.length > perDocCap ? `${doc.body.slice(0, perDocCap - 1).trimEnd()}…` : doc.body;
    sections.push(`[${doc.relPath} | type=${doc.type}]\n${cleanBody}`);
  }

  let content = sections.join("\n\n");
  if (content.length > OKF_MAX_CHARS) {
    content = `${content.slice(0, OKF_MAX_CHARS - 1).trimEnd()}…`;
  }

  return {
    matchedDocs: ranked.map(({ relPath, type, title }) => ({ relPath, type, title })),
    content,
  };
}
